// 음량 재기 (LUFS, 방송·스트리밍 표준 ITU-R BS.1770 방식) · 소리가 찢어지지 않게 막는 리미터
// 인스타·유튜브·틱톡은 올린 영상의 음량을 대략 −14 LUFS로 맞춰 틀어 줌 → 그보다 작으면 작게 들리고, 크면 플랫폼이 줄임
export const TARGET_LUFS = -14;      // 추천 음량 (스트리밍 기준)
export const CEIL_DB = -1.5;         // 최고 높이 한계 (진짜 최고점 −1.5 dBTP: 인스타·유튜브가 다시 압축할 때도 찢어지지 않게)

/** K-가중 필터(사람 귀 기준: 저음은 덜, 고음은 조금 더) 계수 — 48kHz 외에는 표준식으로 다시 계산 */
function kCoeffs(sr: number) {
  // 1단: 고역 쉘빙 (+4dB, 1.5kHz 근처)
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const s1 = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  // 2단: 저역 차단 (38Hz)
  f0 = 38.13547087602444; Q = 0.5003270373238773;
  K = Math.tan(Math.PI * f0 / sr); a0 = 1 + K / Q + K * K;
  const s2 = { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  return [s1, s2];
}

/** 소리 전체의 음량(LUFS, 게이팅 포함)과 가장 큰 순간 높이(dB). 소리가 없으면 lufs = -Infinity */
export function measureLoudness(buf: AudioBuffer, from = 0, to = buf.duration): { lufs: number; peakDb: number } {
  const sr = buf.sampleRate, i0 = Math.max(0, Math.floor(from * sr)), i1 = Math.min(buf.length, Math.floor(to * sr));
  const n = i1 - i0;
  if (n < sr * 0.4) return { lufs: -Infinity, peakDb: -Infinity };
  const [s1, s2] = kCoeffs(sr);
  const block = Math.round(sr * 0.4), hop = Math.round(sr * 0.1);
  const nb = Math.floor((n - block) / hop) + 1;
  const pw = new Float64Array(nb);   // 400ms 블록마다 평균 제곱 (채널 합)
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const x = buf.getChannelData(ch);
    // K-가중 필터(두 단)를 거친 값의 제곱을 100ms 칸마다 모아 둠
    const step = new Float64Array(Math.ceil(n / hop) + 1);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, o1 = 0, o2 = 0;
    for (let i = 0; i < n; i++) {
      const v = x[i0 + i];
      const av = v < 0 ? -v : v; if (av > peak) peak = av;
      const y = s1.b[0] * v + s1.b[1] * x1 + s1.b[2] * x2 - s1.a[0] * y1 - s1.a[1] * y2;
      const o = s2.b[0] * y + s2.b[1] * y1 + s2.b[2] * y2 - s2.a[0] * o1 - s2.a[1] * o2;
      x2 = x1; x1 = v; y2 = y1; y1 = y; o2 = o1; o1 = o;
      step[Math.floor(i / hop)] += o * o;
    }
    for (let b = 0; b < nb; b++) { let s = 0; for (let k = 0; k < 4; k++) s += step[b + k] || 0; pw[b] += s / block; }
  }
  const lk = (m: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, m));
  // 게이팅: −70 LUFS 아래(무음) 빼고 → 그 평균보다 10LU 낮은 블록도 빼고 평균
  let sum = 0, cnt = 0;
  for (const m of pw) if (lk(m) > -70) { sum += m; cnt++; }
  if (!cnt) return { lufs: -Infinity, peakDb: 20 * Math.log10(Math.max(1e-9, peak)) };
  const rel = lk(sum / cnt) - 10;
  sum = 0; cnt = 0;
  for (const m of pw) if (lk(m) > -70 && lk(m) > rel) { sum += m; cnt++; }
  return { lufs: cnt ? lk(sum / cnt) : -Infinity, peakDb: 20 * Math.log10(Math.max(1e-9, peak)) };
}

/** 추천 볼륨: 녹음본이 −14 LUFS 쯤 되게 하는 배율 (리미터가 꼭대기만 눌러 줌 · 최대 +12dB) */
export function recommendGain(lufs: number, max = 4) {
  if (!isFinite(lufs)) return 1;
  return Math.max(0.05, Math.min(max, Math.pow(10, (TARGET_LUFS - lufs) / 20)));
}

/** 표본 사이(4배 촘촘히)의 진짜 최고점을 재는 보간 필터 — 위상 1/4, 2/4, 3/4 (각 12탭, 창 씌운 sinc) */
const TP_TAPS = 12;
const TP_H = [0.25, 0.5, 0.75].map(f => {
  const h = new Float32Array(TP_TAPS); let sum = 0;
  for (let k = 0; k < TP_TAPS; k++) {
    const t = k - (TP_TAPS / 2 - 1) - f;          // 표본 i+k-5 와 위치 i+f 사이 거리
    const sinc = Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const w = 0.5 + 0.5 * Math.cos(Math.PI * t / (TP_TAPS / 2 + 0.5));
    h[k] = sinc * w; sum += h[k];
  }
  for (let k = 0; k < TP_TAPS; k++) h[k] /= sum;
  return h;
});

/** 다 섞은 소리에 리미터: 앞을 미리 보고(5ms) 진짜 최고점이 −1.5dBTP를 넘지 않게 부드럽게 누름 (지연 없음 · 추출용) */
export function limitBuffer(buf: AudioBuffer, ceilDb = CEIL_DB) {
  const ceil = Math.pow(10, ceilDb / 20), sr = buf.sampleRate, n = buf.length, chs = buf.numberOfChannels;
  const data = Array.from({ length: chs }, (_, c) => buf.getChannelData(c));
  // 필요한 줄임 (샘플마다 두 채널 중 큰 쪽 기준 · 표본 사이 최고점까지)
  const need = new Float32Array(n).fill(1);
  const half = ceil * 0.5, off = TP_TAPS / 2 - 1;
  let any = false;
  for (let c = 0; c < chs; c++) {
    const x = data[c];
    for (let i = 0; i < n; i++) {
      let a = x[i] < 0 ? -x[i] : x[i];
      const b = i + 1 < n ? Math.abs(x[i + 1]) : 0;
      // 근처가 충분히 클 때만 표본 사이를 계산 (조용한 곳은 넘을 일이 없음)
      if ((a > half || b > half) && i >= off && i + TP_TAPS - off < n) {
        for (const h of TP_H) {
          let v = 0; const j0 = i - off;
          for (let k = 0; k < TP_TAPS; k++) v += x[j0 + k] * h[k];
          if (v < 0) v = -v; if (v > a) a = v;
        }
      }
      if (a > ceil) { any = true; const g = ceil / a; if (g < need[i]) need[i] = g; }
    }
  }
  if (!any) return 0;
  // 1) 앞 5ms 안에서 가장 많이 줄여야 하는 값 (꼭대기 5ms 전부터 줄이기 시작)
  const la = Math.max(1, Math.round(sr * 0.005)), rel = 1 - Math.exp(-1 / (sr * 0.08));
  const m = new Float32Array(n);
  const dq = new Int32Array(n); let h0 = 0, h1 = 0;
  for (let i = n - 1; i >= 0; i--) {          // 뒤에서부터: m[i] = min(need[i .. i+la-1])
    while (h1 > h0 && need[dq[h1 - 1]] >= need[i]) h1--;
    dq[h1++] = i;
    while (dq[h0] > i + la - 1) h0++;
    m[i] = need[dq[h0]];
  }
  // 2) 놓을 때는 80ms에 걸쳐 천천히 돌아옴 (값을 더 줄이기만 하므로 한계는 그대로 지켜짐)
  for (let i = 1; i < n; i++) { const r = m[i - 1] + (1 - m[i - 1]) * rel; if (r < m[i]) m[i] = r; }
  // 3) 5ms 이동 평균으로 부드럽게 (꼭대기 지점에서는 평균 ≤ 필요한 값이라 넘치지 않음)
  let acc = 0, worst = 1;
  for (let i = 0; i < n; i++) {
    acc += m[i]; if (i >= la) acc -= m[i - la];
    const g = acc / Math.min(i + 1, la);
    if (g < worst) worst = g;
    for (let c = 0; c < chs; c++) data[c][i] *= g;
  }
  return 20 * Math.log10(worst);   // 가장 많이 누른 양 (dB, 음수)
}
