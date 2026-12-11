// 프레임 렌더러 — 미리보기와 (다음 단계의) MP4 추출이 같은 함수를 쓴다.
import { CardLayout, Project, VideoXf, Caption, CaptionStyle, Ratio, sheetPos, getXf, defaultXf, normCaptionStyle, barStart, barLen, ratioOfWH, RATIOS, getFx, bpmAt, chordPosOf } from './model';
import { chartOf, Voicing, NONE } from './chords';
import { tabViewAt, TabNote } from './tab';
import { SheetData } from './sheet';

export const FONT = '"IBM Plex Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", "Segoe UI Symbol", "Apple Symbols", sans-serif';
const HL_FILL = 'rgba(255,138,31,0.22)';
const HL_LINE = '#ff7a12';

export interface CardBox { x: number; y: number; w: number; h: number; pad: number; lineW: number; lineH: number; gap: number; footH: number }

/** 줄마다 오선 높이를 맞추기 위한 값: 오선 위·아래로 가장 많이 튀어나온 양 (가로 폭 대비) */
/** 줄 그림에서 오선에 이어진 잉크 범위: 오선 위·아래로 빈 띠가 오선 2칸 넘게 이어지면 거기서 멈춤
 *  (오선 바로 위 템포·글씨는 넣고, 멀리 떨어진 제목·작곡가·쪽 번호는 뺌) — 오선 맨 윗줄 기준 px */
const extentCache = new WeakMap<HTMLCanvasElement, { up: number; down: number }>();
function inkExtent(s: SheetData['systems'][number]): { up: number; down: number } {
  const cv = s.canvas, hit = extentCache.get(cv);
  if (hit) return hit;
  const W = cv.width, H = cv.height, sy = s.staffY ?? 0, sh = s.staffH ?? 0;
  let res = { up: sy, down: H - sy };
  if (sh > 4 && W > 0 && H > 0) {
    let a = alphaCache.get(cv);
    if (!a) { a = cv.getContext('2d')!.getImageData(0, 0, W, H).data; alphaCache.set(cv, a); }
    const sp = sh / 4, minInk = Math.max(2, W * 0.002);
    const ink = (y: number) => { let c = 0; for (let x = 0, k = y * W * 4 + 3; x < W; x++, k += 4) if (a![k] > 60 && ++c >= minInk) return true; return false; };
    // 오선에서 바깥쪽으로 잉크 덩어리(빈 띠로 나뉜 행 묶음)를 차례로 봄:
    //  - 가까운 덩어리(빈 띠 1.2칸 이하: 악센트·손 순서·높은 음표)는 계속 넣고
    //  - 그다음 한 줄짜리 글씨(빈 띠 2.5칸 이하, 높이 3칸 이하: 템포·섹션 이름)는 하나만 넣고 멈춤 — 그 위의 제목·작곡가는 뺌
    const reach = (from: number, dir: 1 | -1) => {
      let edge = from, y = from + dir, gap = 0, chunkStart = -1, usedText = false;
      const lim = dir < 0 ? -1 : H;
      for (; y !== lim; y += dir) {
        if (ink(y)) {
          if (chunkStart < 0) {
            if (gap > 2.5 * sp) break;
            if (gap > 1.2 * sp) { if (usedText) break; usedText = true; }
            chunkStart = y;
          }
          gap = 0;
        } else {
          if (chunkStart >= 0) {
            // 덩어리 하나 끝: 글씨 한 줄로 넣은 덩어리가 너무 크면(악보 다른 부분) 넣지 않음
            const hgt = Math.abs(y - chunkStart);
            if (usedText && hgt > 3 * sp && Math.abs(chunkStart - edge) > 1.2 * sp) break;
            edge = y - dir; chunkStart = -1;
          }
          gap++;
        }
      }
      if (chunkStart >= 0) edge = y - dir;
      return edge;
    };
    const top = reach(sy, -1), bot = reach(Math.round(sy + sh), 1);
    // 위·아래 여유 1칸: 연주 위치 네모 칸이 손 순서(RL)·악센트 같은 글씨를 가리지 않고 살짝 넓게 감쌀 수 있게
    res = { up: Math.min(sy, sy - top + sp), down: bot - sy + sp };
  }
  extentCache.set(cv, res);
  return res;
}

export function sheetMetrics(sheet: SheetData | null) {
  if (!sheet || !sheet.systems.length) return null;
  // 줄마다 오선 위·아래 여백 중 큰 쪽 기준 — 단, 쪽의 맨 끝 줄(아래 쪽 번호·다음 줄 조각)과 맨 첫 줄(제목)이
  // 유난히 길면 그 줄 때문에 모든 카드가 길어지지 않게 뺌 (그 줄의 넘치는 부분은 카드 안에서 잘림)
  const any = sheet as any;
  if (any._metrics) return any._metrics as { above: number; below: number; maxAbove: number; maxBelow: number; staff: number };
  const S = sheet.systems, n = S.length;
  const pick = (val: (s: typeof S[number]) => number, edge: (i: number) => boolean) => {
    const inner = S.filter((_, i) => !edge(i)).map(val);
    if (!inner.length) return Math.max(...S.map(val));
    const base = Math.max(...inner);
    return Math.max(base, ...S.filter((_, i) => edge(i)).map(val).filter(v => v <= base * 1.3));
  };
  const firstOfPage = (i: number) => i === 0 || S[i - 1].page !== S[i].page;
  const lastOfPage = (i: number) => i === n - 1 || S[i + 1].page !== S[i].page;
  any._metrics = {
    above: pick(s => inkExtent(s).up / s.canvas.width, firstOfPage),
    below: pick(s => inkExtent(s).down / s.canvas.width, lastOfPage),
    // 직접 늘릴 수 있는 한계 (줄 그림 전체) · 오선 높이 (아래를 줄여도 오선은 남게)
    maxAbove: Math.max(...S.map(s => (s.staffY ?? 0) / s.canvas.width)),
    maxBelow: Math.max(...S.map(s => (s.canvas.height - (s.staffY ?? 0)) / s.canvas.width)),
    staff: Math.max(...S.map(s => (s.staffH ?? 0) / s.canvas.width)),
  };
  return any._metrics;
}
/** 이 줄을 칸 안에 그릴 때 위쪽 여백 (오선이 모든 줄에서 같은 높이에 오게) */
/** 마디 안에서 잉크(음표·기호)가 있는 세로 범위 (줄 그림 좌표) — 한 번 계산해서 저장 */
const alphaCache = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
function barInk(sys: SheetData['systems'][number], b: SheetData['bars'][number]): { t: number; b: number } {
  const anyB = b as any;
  if (anyB._ink) return anyB._ink;
  const cv = sys.canvas, W = cv.width, H = cv.height;
  let a = alphaCache.get(cv);
  if (!a) { a = cv.getContext('2d')!.getImageData(0, 0, W, H).data; alphaCache.set(cv, a); }
  const xa = Math.max(0, Math.round(b.x0) + 3), xb = Math.min(W, Math.round(b.x1) - 3);
  const rowInk = (y: number) => { let c = 0; for (let x = xa; x < xb; x++) if (a![(y * W + x) * 4 + 3] > 60) { if (++c > 1) return true; } return false; };
  let t = 0, bo = H - 1;
  while (t < H - 1 && !rowInk(t)) t++;
  while (bo > t && !rowInk(bo)) bo--;
  // 최소한 오선은 덮게
  if (sys.staffY !== undefined && sys.staffH) { t = Math.min(t, sys.staffY); bo = Math.max(bo, sys.staffY + sys.staffH); }
  anyB._ink = { t, b: bo };
  return anyB._ink;
}
/** 카드에 쓸 악보 줄 위·아래 높이: 자동 값에서 카드 설정의 자르기(cropT·cropB)만큼 빼고, 오선은 남게 */
export function cardMetrics(sheet: SheetData | null, l?: Partial<CardLayout> | null) {
  const m = sheetMetrics(sheet);
  if (!m) return null;
  // 줄이는 건 오선까지, 늘리는 건 줄 그림 끝 + 오선 3개 높이까지 (그 너머는 흰 여백)
  const above = Math.max(0.004, Math.min(Math.max(m.maxAbove, m.above) + m.staff * 3, m.above - (l?.cropT || 0)));
  const below = Math.max(m.staff + 0.004, Math.min(Math.max(m.maxBelow, m.below) + m.staff * 3, m.below - (l?.cropB || 0)));
  return { ...m, above, below };
}
const sysOffset = (sheet: SheetData, s: SheetData['systems'][number], lineW: number, l?: CardLayout) => {
  const m = cardMetrics(sheet, l)!;
  return (m.above - (s.staffY ?? 0) / s.canvas.width) * lineW;
};

/** 따라가기 모드 확대 배율: 한 화면에 보이는 마디 수에 맞춤 */
export function sheetZoom(sheet: SheetData | null, p?: Project | null) {
  const fx = p ? getFx(p) : null;
  if (!fx?.sheetFollow || !sheet || !sheet.bars.length) return 1;
  const ws = sheet.bars.map(b => b.x1 - b.x0).sort((a, b) => a - b);
  const bw = ws[Math.floor(ws.length / 2)] || 1;
  const sysW = Math.max(...sheet.systems.map(s => s.canvas.width));
  return Math.max(1, Math.min(4, sysW / (bw * Math.max(1, fx.sheetFollowBars))));
}
// 음표 진하게: 음표·기둥·빔만 1px 번지게 (오선은 그대로)
// 오선 줄(가로로 길게 꽉 찬 행)과 그 바로 위아래 행은 세로로 번지지 않게 해서 오선이 굵어지지 않음
// 오선에 닿지 않고 따로 떨어진 글씨(가사·손 순서·Ride 같은 글자)는 진하게 하지 않음 — 번져서 글자가 뭉개지지 않게
const boldCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function boldOf(src: HTMLCanvasElement, staffY?: number, staffH?: number) {
  let c = boldCache.get(src);
  if (!c) {
    const W = src.width, H = src.height;
    const sd = src.getContext('2d')!.getImageData(0, 0, W, H), a = sd.data;
    // 오선(과 오선에 붙은 음표·기둥·빔)에 이어진 잉크만 진하게: 이어진 덩어리를 찾아 오선 높이에 걸치는지 봄
    const keep = new Uint8Array(W * H);
    if (staffY !== undefined && staffH) {
      const sp = staffH / 4, y0 = staffY - sp * 0.5, y1 = staffY + staffH + sp * 0.5;
      const lab = new Int32Array(W * H), st: number[] = [];
      let id = 0;
      const bandOf: boolean[] = [false];
      for (let i = 0; i < W * H; i++) {
        if (lab[i] || a[i * 4 + 3] <= 40) continue;
        id++; lab[i] = id; st.push(i);
        let top = H, bot = -1;
        while (st.length) {
          const k = st.pop()!, ky = (k / W) | 0, kx = k - ky * W;
          if (ky < top) top = ky; if (ky > bot) bot = ky;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const ny = ky + dy, nx = kx + dx;
            if (ny < 0 || ny >= H || nx < 0 || nx >= W) continue;
            const j = ny * W + nx;
            if (!lab[j] && a[j * 4 + 3] > 40) { lab[j] = id; st.push(j); }
          }
        }
        bandOf.push(bot >= y0 && top <= y1);
      }
      for (let i = 0; i < W * H; i++) if (lab[i] && bandOf[lab[i]]) keep[i] = 1;
    } else keep.fill(1);
    const A = (x: number, y: number) => (x < W && y < H && keep[y * W + x]) ? a[(y * W + x) * 4 + 3] : 0;
    // 오선 행 찾기: 진한 픽셀이 가로 폭의 50% 넘게 이어진 행
    const line = new Uint8Array(H);
    for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 120) n++; if (n > W * 0.5) line[y] = 1; }
    const near = (y: number) => line[y] || (y > 0 && line[y - 1]) || (y + 1 < H && line[y + 1]);
    const out = new ImageData(W, H), o = out.data;
    for (let y = 0; y < H; y++) {
      const nl = near(y);
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        let v = Math.max(a[k + 3], A(x + 1, y));
        if (!nl) v = Math.max(v, A(x, y + 1), A(x + 1, y + 1));
        if (!line[y] && keep[y * W + x]) v = Math.min(255, v * 1.2);    // 오선이 아닌 곳은 살짝 더 진하게 (따로 떨어진 글씨는 그대로)
        o[k] = a[k]; o[k + 1] = a[k + 1]; o[k + 2] = a[k + 2]; o[k + 3] = v;
        if (!a[k + 3] && v) { o[k] = 20; o[k + 1] = 18; o[k + 2] = 16; }
      }
    }
    c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d')!.putImageData(out, 0, 0);
    boldCache.set(src, c);
  }
  return c;
}

export function cardBox(l: CardLayout, W: number, H: number, sheet: SheetData | null, p?: Project | null): CardBox {
  const z = sheetZoom(sheet, p);
  if (z > 1) l = { ...l, lines: 1 };   // 따라가기는 한 줄만 크게
  const w = l.w * W;
  const pad = w * 0.025;
  const lineW = w - pad * 2;
  const m = cardMetrics(sheet, l);
  const lineH = lineW * (m ? m.above + m.below : 0.155) * z;
  const gap = w * 0.008;
  const footH = w * 0.085;
  const h = pad + l.lines * lineH + (l.lines - 1) * gap + footH + pad * 0.4;
  return { x: l.x * W, y: l.y * H, w, h, pad, lineW, lineH, gap, footH };
}

/** 영상이 놓이는 전체 사각형(자르기 전) — 기본은 비율이 비슷하면 꽉 채우기, 다르면 전체 보이기 */
export function videoRect(W: number, H: number, vw: number, vh: number, xf: VideoXf) {
  const va = vw / vh, ca = W / H;
  // 비율이 거의 같으면 꽉 채움 · 4:5 피드는 세로 영상이면 꽉 채움(위아래만 잘림) · 그 외엔 전체가 보이게
  const cover = Math.abs(va - ca) / ca < 0.08 || (ca > 0.7 && ca < 0.9 && va < 1);
  const base = cover ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
  const s = base * xf.scale;
  const w = vw * s, h = vh * s;
  return { x: (W - w) / 2 + xf.x * W, y: (H - h) / 2 + xf.y * H, w, h, s };
}

/** 자른 뒤 실제로 보이는 사각형 */
export function croppedRect(W: number, H: number, vw: number, vh: number, xf: VideoXf) {
  const r = videoRect(W, H, vw, vh, xf), c = xf.crop;
  return { x: r.x + c.l * r.w, y: r.y + c.t * r.h, w: r.w * (1 - c.l - c.r), h: r.h * (1 - c.t - c.b), full: r };
}

export function drawVideo(ctx: CanvasRenderingContext2D, W: number, H: number, video: HTMLVideoElement | null, xf: VideoXf = defaultXf(), inner = false) {
  if (!inner) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
  if (!video || !video.videoWidth) return;
  const vw = video.videoWidth, vh = video.videoHeight, c = xf.crop;
  const d = croppedRect(W, H, vw, vh, xf);
  if (d.w <= 1 || d.h <= 1) return;
  // 좌우·상하 반전: 영상 사각형 가운데를 기준으로 뒤집어서 그림 (위치·크기·자르기는 그대로)
  if (xf.flipX || xf.flipY) {
    const f = d.full, cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(xf.flipX ? -1 : 1, xf.flipY ? -1 : 1); ctx.translate(-cx, -cy);
    drawVideo(ctx, W, H, video, { ...xf, flipX: false, flipY: false, crop: xf.flipX || xf.flipY ? { l: xf.flipX ? c.r : c.l, r: xf.flipX ? c.l : c.r, t: xf.flipY ? c.b : c.t, b: xf.flipY ? c.t : c.b } : c }, true);
    ctx.restore();
    return;
  }
  if (xf.bg === 'blur') {
    // 빈 곳: 같은 장면을 화면 가득 키워 흐리고 어둡게 (세로 화면에 가로 영상을 덜 확대해 넣을 때)
    const s = Math.max(W / vw, H / vh) * 1.08, bw = vw * s, bh = vh * s;
    const prev = ctx.filter;
    ctx.filter = `${prev && prev !== 'none' ? prev + ' ' : ''}blur(${Math.round(W * 0.035)}px) brightness(0.55)`;
    ctx.drawImage(video, (W - bw) / 2, (H - bh) / 2, bw, bh);
    ctx.filter = prev;
  }
  const rot = xf.rot || 0;
  if (Math.abs(rot) < 0.01) { ctx.drawImage(video, c.l * vw, c.t * vh, vw * (1 - c.l - c.r), vh * (1 - c.t - c.b), d.x, d.y, d.w, d.h); return; }
  // 수평 맞추기: 보이는 사각형 가운데를 중심으로 돌림. 빈 모서리 채우기면 그 사각형을 꽉 채우게 확대하고 바깥은 잘라냄
  const th = Math.abs(rot) * Math.PI / 180, fill = xf.rotFill !== false;
  const k = fill ? Math.cos(th) + Math.max(d.w / d.h, d.h / d.w) * Math.sin(th) : 1;
  ctx.save();
  if (fill) { ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.clip(); }
  ctx.translate(d.x + d.w / 2, d.y + d.h / 2); ctx.rotate(rot * Math.PI / 180); ctx.scale(k, k);
  ctx.drawImage(video, c.l * vw, c.t * vh, vw * (1 - c.l - c.r), vh * (1 - c.t - c.b), -d.w / 2, -d.h / 2, d.w, d.h);
  ctx.restore();
}

export function drawCard(ctx: CanvasRenderingContext2D, W: number, H: number, t: number,
  p: Project, sheet: SheetData | null, l: CardLayout) {
  const g = cardBox(l, W, H, sheet, p);
  const z = sheetZoom(sheet, p), fxs = getFx(p);
  if (z > 1) l = { ...l, lines: 1 };
  ctx.save();
  ctx.fillStyle = `rgba(255,255,255,${l.opacity})`;
  ctx.beginPath(); ctx.roundRect(g.x, g.y, g.w, g.h, g.w * 0.028); ctx.fill();
  const fs = g.w * 0.036;
  const footY = g.y + g.pad + l.lines * g.lineH + (l.lines - 1) * g.gap + g.footH * 0.5;

  if (!sheet || !sheet.bars.length) {
    ctx.fillStyle = 'rgba(40,36,30,0.55)';
    ctx.font = `500 ${fs}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const my = g.y + (g.h - g.footH) / 2 + g.pad / 2;
    ctx.fillText('악보를 불러오면 여기에 표시돼요', g.x + g.w / 2, my - fs * 0.7);
    ctx.font = `400 ${fs * 0.78}px ${FONT}`; ctx.fillStyle = 'rgba(40,36,30,0.42)';
    ctx.fillText('악보 없이 쓰려면 타임라인의 [악보 카드] 버튼으로 꺼 두세요', g.x + g.w / 2, my + fs * 0.75);
    ctx.restore();
    return;
  }

  const N = sheet.bars.length;
  // 악보 위치 (악보 이동·박 단위 이동 포함)
  const sp = sheetPos(p, t, sheet.bars.length), idx = sp.idx, beat = sp.beat;
  let sysIdx = 0, hl = -1, activeBeat = -1;
  if (idx < 0) { sysIdx = 0; activeBeat = beat; }
  else if (idx >= N) { sysIdx = sheet.systems.length - 1; }
  else { sysIdx = sheet.bars[idx].sys; hl = idx; activeBeat = beat; }
  // x/8 박자: 6/8·9/8·12/8은 ♩. = (♪ BPM ÷ 3), 그 밖(5/8·7/8·3/8)은 ♪ = BPM
  const comp = p.beatUnit === 8 && p.beatsPerBar % 3 === 0 && p.beatsPerBar >= 6, eighth = p.beatUnit === 8 && !comp;
  const bv = (sp.clip?.bpm ?? bpmAt(p, t)) / (comp ? 3 : 1);
  const bpm = Math.abs(bv - Math.round(bv)) < 0.05 ? String(Math.round(bv)) : bv.toFixed(1);
  const label = `= ${bpm}`;

  const lx = g.x + g.pad, ly = g.y + g.pad;
  const sys = sheet.systems[sysIdx];
  const img = (c: HTMLCanvasElement) => { if (!fxs.sheetBold) return c; const sy = sheet.systems.find(x => x.canvas === c); return boldOf(c, sy?.staffY, sy?.staffH); };
  // 따라가기: 연주 위치가 창의 40% 지점에 오도록 가로로 흘러감
  const winW = sys.canvas.width / z;
  let winX = 0;
  if (z > 1) {
    let xNow = sys.barXs[0];
    if (hl >= 0) { const b = sheet.bars[hl]; xNow = b.x0 + (b.x1 - b.x0) * Math.max(0, Math.min(1, sp.frac)); }
    else if (idx >= N) xNow = sys.canvas.width;
    winX = Math.max(0, Math.min(sys.canvas.width - winW, xNow - winW * 0.4));
  }
  const sc = g.lineW / winW;
  const oy = sysOffset(sheet, sys, g.lineW, l) * z;
  ctx.save();
  // 악보는 줄마다 그 줄 칸 안에만 (잘라낸 위·아래 여백과 유난히 긴 줄이 옆 줄·템포 표시를 덮지 않게)
  const two = l.lines === 2 && sysIdx + 1 < sheet.systems.length;
  ctx.save();
  ctx.beginPath(); ctx.rect(lx - 1, ly - g.pad * 0.3, g.lineW + 2, g.lineH + g.pad * 0.3 + (two ? g.gap / 2 : g.pad * 0.3)); ctx.clip();
  ctx.drawImage(img(sys.canvas), winX, 0, winW, sys.canvas.height, lx, ly + oy, g.lineW, sys.canvas.height * sc);
  ctx.restore();
  if (two) {
    const nx = sheet.systems[sysIdx + 1];
    ctx.save();
    ctx.beginPath(); ctx.rect(lx - 1, ly + g.lineH + g.gap / 2, g.lineW + 2, g.lineH + g.gap / 2 + g.pad * 0.3); ctx.clip();
    ctx.globalAlpha = 0.35;
    ctx.drawImage(img(nx.canvas), lx, ly + g.lineH + g.gap + sysOffset(sheet, nx, g.lineW, l), g.lineW, nx.canvas.height * (g.lineW / nx.canvas.width));
    ctx.restore();
  }
  if (hl >= 0) {
    const b = sheet.bars[hl];
    const x0 = lx + (b.x0 - winX) * sc, x1 = lx + (b.x1 - winX) * sc;
    // 네모 칸: 그 마디의 음표·기호가 실제로 그려진 높이 전체 + 여유 (음표를 가로지르지 않게)
    // 여유는 오선 한 칸의 0.6배: 마디 맨 위·아래 글씨(손 순서 RL·악센트)보다 살짝 넓게 감쌈
    const ink = barInk(sys, b), spPx = ((sys.staffH || 0) / 4) * sc, pad = Math.max(g.w * 0.006, spPx * 0.6);
    const y0 = Math.max(g.y + 2, ly - g.pad * 0.6, ly + oy + ink.t * sc - pad), y1 = Math.min(g.y + g.h - g.footH * 0.55, ly + g.lineH + g.footH * 0.2, ly + oy + ink.b * sc + pad);
    ctx.fillStyle = HL_FILL; ctx.strokeStyle = HL_LINE; ctx.lineWidth = g.w * 0.0045;
    ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, y1 - y0, g.w * 0.012); ctx.fill(); ctx.stroke();
    // 진행 커서: 마디 안에서 박자에 맞춰 흐르는 세로선
    if ((p as any).fx?.sheetCursor) {
      const k = Math.max(0, Math.min(1, sp.frac));
      const pad = (x1 - x0) * 0.04, cx = x0 + pad + (x1 - x0 - pad * 2) * k;
      ctx.save();
      ctx.strokeStyle = 'rgba(232,72,48,0.95)'; ctx.lineWidth = Math.max(2, g.w * 0.006); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, y0 + (y1 - y0) * 0.06); ctx.lineTo(cx, y1 - (y1 - y0) * 0.06); ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
  // 템포 표시는 작고 가늘게 (악보를 방해하지 않게)
  const tf = fs * 0.78;
  ctx.fillStyle = 'rgba(30,27,23,0.78)';
  ctx.font = `500 ${tf}px ${FONT}`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  // 4분음표 모양을 직접 그리고 옆에 "= 템포"
  {
    const hx = lx + g.pad * 0.5 + tf * 0.32, hy = footY + tf * 0.28;
    ctx.save();
    ctx.translate(hx, hy); ctx.rotate(-0.35);
    ctx.beginPath(); ctx.ellipse(0, 0, tf * 0.27, tf * 0.19, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillRect(hx + tf * 0.22, hy - tf * 0.92, tf * 0.06, tf * 0.9);
    if (comp) { ctx.beginPath(); ctx.arc(hx + tf * 0.46, hy + tf * 0.02, tf * 0.075, 0, Math.PI * 2); ctx.fill(); }   // 점4분음표의 점
    if (eighth) {   // 8분음표 꼬리
      ctx.beginPath(); ctx.moveTo(hx + tf * 0.28, hy - tf * 0.92);
      ctx.quadraticCurveTo(hx + tf * 0.62, hy - tf * 0.55, hx + tf * 0.5, hy - tf * 0.2);
      ctx.lineWidth = tf * 0.07; ctx.strokeStyle = ctx.fillStyle as string; ctx.stroke();
    }
  }
  ctx.fillText(label, lx + g.pad * 0.5 + tf * 0.95, footY);
  ctx.fillStyle = '#1e1b17';
  // 박 점: 6/8 등은 ♪ 3개씩 묶음 사이를 살짝 띄움
  const nb = p.beatsPerBar, r = g.w * (nb > 7 ? 0.008 : 0.0105), stepX = r * 3.3, gap = comp ? r * 1.6 : 0;
  const gi = (k: number) => comp ? Math.floor(k / 3) : 0;
  for (let k = 0; k < nb; k++) {
    const cx = g.x + g.w - g.pad * 1.5 - (nb - 1 - k) * stepX - (gi(nb - 1) - gi(k)) * gap;
    ctx.fillStyle = k === activeBeat ? HL_LINE : 'rgba(30,27,23,0.18)';
    ctx.beginPath(); ctx.arc(cx, footY, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function renderFrame(ctx: CanvasRenderingContext2D, W: number, H: number, video: HTMLVideoElement | null,
  t: number, p: Project, sheet: SheetData | null, l: CardLayout, angleId = 'main') {
  drawVideo(ctx, W, H, video, getXf(p, ratioOfWH(W, H), angleId));
  drawCard(ctx, W, H, t, p, sheet, l);
  drawCaptions(ctx, W, H, t, p);
}

export const captionStyleOf = (p: Project, ratio: Ratio): CaptionStyle => normCaptionStyle(p.captionStyles?.[ratio] ?? (ratio === '4:5' ? p.captionStyles?.['9:16'] : undefined), ratio);
/** 자막 하나에 실제로 쓰이는 스타일 (자막별 설정이 있으면 덮어씀) */
/** 글꼴(폰트·굵기·크기·자간·줄 간격·정렬)과 위치는 모든 자막 공통 */
export const CAP_SHARED: (keyof CaptionStyle)[] = ['font', 'weight', 'letter', 'lineH', 'align', 'x', 'y'];   // 크기(size)는 자막마다 따로 정할 수 있음
/** 이 자막만의 꾸미기 (글꼴 항목은 빼고) — 없으면 null */
export function ownLook(c: Caption): Partial<CaptionStyle> | null {
  if (!c.style) return null;
  const o: any = { ...c.style };
  for (const k of CAP_SHARED) delete o[k];
  return Object.keys(o).length ? o : null;
}
/** 이 자막만의 위치 (4:5는 따로 정하지 않았으면 9:16 것을 따름) */
export const ownPos = (c: Caption, ratio: Ratio) => c.pos?.[ratio] || (ratio === '4:5' ? c.pos?.['9:16'] : undefined) || null;
export const styleFor = (p: Project, ratio: Ratio, c: Caption): CaptionStyle => {
  // 코드표: 위치·크기는 모든 코드표 공통 (끌어 옮기면 다 같이), 나타날 때는 살짝 흐려졌다 보임
  if (c.chord) { const cp = chordPosOf(p, ratio); return { ...captionStyleOf(p, ratio), x: cp.x, y: cp.y, size: cp.size, anim: 'fade' }; }
  return { ...captionStyleOf(p, ratio), ...(ownLook(c) || {}), ...(ownPos(c, ratio) || {}) };
};

// ---------- 기타 코드표 ----------
/** 코드표 배치 (화면 px): 왼쪽에 코드 이름, 오른쪽에 가로 코드표 (위 = 1번줄, 왼쪽 = 줄받침) */
/** 코드표 자리. 영상 위(기본)는 코드 이름 길이·'n fr' 표시와 상관없이 지판 칸이 늘 같은 자리에 오게(이름은 그 왼쪽으로 늘어남).
 *  centerBox = 이름까지 합친 전체를 가운데에 (코드표 편집 칸의 작은 그림용) */
export function chordGeom(W: number, H: number, st: { x: number; y: number; size: number }, v: Voicing | null, name: string, centerBox = false) {
  const base = Math.min(W, H);
  const gw = base * 0.42 * st.size, gh = gw * 0.62;          // 코드표 칸 (4프렛 × 5칸)
  const fr = v ? v.frets.filter(x => x > 0) : [];
  const nFret = Math.max(v?.span || 4, v && fr.length ? Math.max(...fr) - v.base + 1 : 4);
  const nameFs = gh * 0.46, gap = gh * 0.16, xoW = gh * 0.17;
  const nameW = name ? Math.max(gh * 0.4, measureName(name, nameFs)) : 0;   // 이름 없는 표(타브 지판)는 이름 칸 없이
  const footH = v && v.base > 1 ? gh * 0.22 : gh * 0.06;
  const w = (name ? nameW + gap : 0) + xoW + gw, h = gh + footH + gh * 0.06;
  if (centerBox) { const x = st.x * W - w / 2, y = st.y * H - h / 2; return { x, y, w, h, gx: x + (name ? nameW + gap : 0) + xoW, gy: y + gh * 0.06, gw, gh, nFret, nameFs, nameW, xoW, gap }; }
  // 기준 모양(이름 칸 고정 폭 · 'n fr' 칸 포함)으로 자리를 잡고 → 지판 칸 위치는 그대로, 실제 이름 폭만큼 왼쪽으로
  const refW = gh * 1.25 + gap + xoW + gw, refH = gh + gh * 0.22 + gh * 0.06;
  const gx = st.x * W - refW / 2 + gh * 1.25 + gap + xoW, y = st.y * H - refH / 2;
  // 이름이 길어서 화면 왼쪽 밖으로 나가면 글자만 줄임 (지판 자리는 그대로)
  const room = gx - xoW - gap - W * 0.03;
  const k = name && nameW > room && room > gh * 0.4 ? room / nameW : 1;
  const nW = nameW * k, x = gx - xoW - (name ? nW + gap : 0);
  return { x, y, w: gx + gw - x, h, gx, gy: y + gh * 0.06, gw, gh, nFret, nameFs: nameFs * k, nameW: nW, xoW, gap };
}
let measureCtx: CanvasRenderingContext2D | null = null;
function measureName(name: string, fs: number) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx!.font = `800 ${fs}px ${FONT}`;
  return measureCtx!.measureText(name).width;
}
export const chordVoicing = (c: Caption): Voicing | null => c.chord ? chartOf(c.chord) : null;
/** 코드표 그리기 (투명 배경, 흰 선·점, 은은한 그림자로 밝은 화면에서도 보이게) */
export function paintChord(ctx: CanvasRenderingContext2D, W: number, H: number, st: { x: number; y: number; size: number }, name: string, v: Voicing | null, centerBox = false) {
  const g = chordGeom(W, H, st, v, name, centerBox);
  const rowGap = g.gh / 5, cell = g.gw / g.nFret, lw = Math.max(2, g.gw * 0.012);
  const rowY = (s: number) => g.gy + (5 - s) * rowGap;   // s: 0 = 6번줄(맨 아래) … 5 = 1번줄(맨 위)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = g.gw * 0.025; ctx.shadowOffsetY = g.gw * 0.004;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineCap = 'butt';
  // 코드 이름
  ctx.font = `800 ${g.nameFs}px ${FONT}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(name, g.gx - g.xoW - g.gap, g.gy + g.gh / 2);   // 지판 바로 왼쪽에 붙여서 (이름이 길면 왼쪽으로 늘어남)
  // 줄 (가로선 6개) · 프렛 (세로선)
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (let s = 0; s < 6; s++) { ctx.moveTo(g.gx, rowY(s)); ctx.lineTo(g.gx + g.gw, rowY(s)); }
  for (let k = 0; k <= g.nFret; k++) { const x = g.gx + k * cell; ctx.moveTo(x, g.gy - lw / 2); ctx.lineTo(x, g.gy + g.gh + lw / 2); }
  ctx.stroke();
  if (v && v.base === 1) { ctx.lineWidth = lw * 3; ctx.beginPath(); ctx.moveTo(g.gx, g.gy - lw / 2); ctx.lineTo(g.gx, g.gy + g.gh + lw / 2); ctx.stroke(); }   // 줄받침
  if (v) {
    const r = rowGap * 0.36, cx = (f: number) => g.gx + (f - v.base + 0.5) * cell;
    // 바레
    if (v.barre && v.barre.fret >= v.base && v.barre.fret < v.base + g.nFret) {
      const b = v.barre, y0 = rowY(b.to), y1 = rowY(b.from);
      ctx.beginPath(); ctx.roundRect(cx(b.fret) - r, Math.min(y0, y1) - r, r * 2, Math.abs(y1 - y0) + r * 2, r); ctx.fill();
    }
    for (let s = 0; s < 6; s++) {
      const f = v.frets[s];
      const inWin = f >= v.base && f < v.base + g.nFret;   // 표 칸 밖 프렛은 안 그림 (시작 프렛을 바꿨을 때)
      if (f > 0 && inWin && !(v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to)) { ctx.beginPath(); ctx.arc(cx(f), rowY(s), r, 0, Math.PI * 2); ctx.fill(); }
      // 개방현 O · 안 치는 줄 X (줄받침 왼쪽)
      const mx = g.gx - g.xoW * 0.55, my = rowY(s), m = rowGap * 0.26;
      ctx.lineWidth = lw * 0.9;
      if (f === 0) { ctx.beginPath(); ctx.arc(mx, my, m, 0, Math.PI * 2); ctx.stroke(); }
      else if (f === -1) { ctx.beginPath(); ctx.moveTo(mx - m, my - m); ctx.lineTo(mx + m, my + m); ctx.moveTo(mx + m, my - m); ctx.lineTo(mx - m, my + m); ctx.stroke(); }
    }
    // 타브 지판: 그 구간 음들은 테두리 점(스케일 모양), 지금 치는 음은 꽉 찬 점
    for (const d of v.dots || []) {
      const y = rowY(d.s);
      if (d.f === 0) {   // 개방현: 줄받침 왼쪽 O
        const mx = g.gx - g.xoW * 0.55, m = rowGap * 0.3;
        ctx.lineWidth = lw * 1.1; ctx.beginPath(); ctx.arc(mx, y, m, 0, Math.PI * 2);
        if (d.on) ctx.fill(); else { ctx.globalAlpha = 0.75; ctx.stroke(); ctx.globalAlpha = 1; }
        continue;
      }
      if (d.f < v.base || d.f >= v.base + g.nFret) continue;
      ctx.beginPath(); ctx.arc(cx(d.f), y, d.on ? r * 1.08 : r * 0.86, 0, Math.PI * 2);
      if (d.on) ctx.fill();
      else { ctx.save(); ctx.shadowBlur = 0; ctx.globalAlpha = 0.8; ctx.lineWidth = lw * 1.3; ctx.stroke(); ctx.restore(); }
    }
    // 몇 번 프렛부터인지
    if (v.base > 1) { ctx.font = `700 ${g.gh * 0.17}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(`${v.base}fr`, g.gx + cell / 2, g.gy + g.gh + g.gh * 0.05); }
  }
  ctx.restore();
  return g;
}

export const capFont = (st: CaptionStyle, px: number) => `${st.weight} ${px}px "${st.font}", ${FONT}`;

function setLetter(ctx: CanvasRenderingContext2D, px: number) {
  try { (ctx as any).letterSpacing = `${px}px`; } catch { /* 지원 안 하는 브라우저 */ }
}

/** 자막 줄바꿈: 직접 넣은 줄바꿈 + 폭을 넘으면 띄어쓰기(없으면 글자)에서 */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of Array.from(para)) {
      if (line && ctx.measureText(line + ch).width > maxW) {
        const sp = line.lastIndexOf(' ');
        if (sp > 0 && sp > line.length * 0.5) { out.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; }
        else { out.push(line); line = ch; }
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

/** 자막 하나가 차지하는 상자 (미리보기에서 끌기용) */
export function captionBox(ctx: CanvasRenderingContext2D, W: number, H: number, c: Caption, st: CaptionStyle) {
  if (c.chord) { const g = chordGeom(W, H, st, chordVoicing(c), c.chord.name); return { x: g.x, y: g.y, w: g.w, h: g.h, lines: [] as string[], fs: g.nameFs, lh: g.nameFs, pad: 0, textW: g.w }; }
  const fs = st.size * W;
  ctx.font = capFont(st, fs);
  setLetter(ctx, st.letter * fs);
  const lines = wrapLines(ctx, c.text || ' ', W * 0.86);
  const lh = fs * st.lineH;
  const pad = fs * st.boxPad;
  const textW = Math.max(...lines.map(l => ctx.measureText(l).width));
  const w = textW + pad * 2;
  const h = lines.length * lh + pad * 0.9;
  setLetter(ctx, 0);
  return { x: st.x * W - w / 2, y: st.y * H - h / 2, w, h, lines, fs, lh, pad, textW };
}

export function activeCaptions(p: Project, t: number) {
  const list = (p.captions || []).filter(c => t >= c.start && t < c.end && c.text.trim());
  // 기타 타브 지판: 코드표 자리에 (그 시간에 코드표가 없을 때만)
  if (tabSrc && !getFx(p).tabBoardOff && !list.some(c => c.chord)) { const tc = tabCaption(p, t); if (tc) list.push(tc); }
  return list;
}

// ---------- 기타 타브 → 지판 ----------
export const TAB_ID = '__tab';
let tabSrc: { notes: TabNote[]; nBars: number } | null = null;
/** 악보를 바꿀 때 불러옴 (타브 음이 없으면 null) */
export function setTabSource(notes: TabNote[] | null | undefined, nBars: number) { tabSrc = notes && notes.length ? { notes, nBars } : null; }
export const hasTab = () => !!tabSrc;
/** t에서 보여줄 지판을 코드표 자막 모양으로 (위치·크기는 코드표와 같이) */
export function tabCaption(p: Project, t: number): Caption | null {
  if (!tabSrc) return null;
  const sp = sheetPos(p, t, tabSrc.nBars);
  if (sp.idx < 0 || sp.idx >= tabSrc.nBars) return null;
  const v = tabViewAt(tabSrc.notes, sp.idx, sp.frac);
  if (!v) return null;
  return { id: TAB_ID, start: t - 1, end: t + 1, text: ' ', chord: { name: '', frets: [NONE, NONE, NONE, NONE, NONE, NONE], base: v.base, span: v.span, barre: false, dots: v.dots } };
}

const hexA = (hex: string, a: number) => {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.split('').map(x => x + x).join('') : m, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** 자막 한 줄 묶음을 (cx, cy) 가운데에 그리기 — 상자 · 테두리 · 그림자 · 글자 */
function paintCaption(ctx: CanvasRenderingContext2D, cx: number, cy: number, b: ReturnType<typeof captionBox>, st: CaptionStyle, lines: string[]) {
  const bx = cx - b.w / 2, by = cy - b.h / 2;
  if (st.box) {
    ctx.fillStyle = hexA(st.boxColor, st.boxOpacity);
    ctx.beginPath(); ctx.roundRect(bx, by, b.w, b.h, b.fs * st.boxRadius); ctx.fill();
  }
  ctx.font = capFont(st, b.fs);
  setLetter(ctx, st.letter * b.fs);
  ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.textAlign = st.align;
  const tx = st.align === 'left' ? bx + b.pad : st.align === 'right' ? bx + b.w - b.pad : cx;
  lines.forEach((ln, i) => {
    const y = by + b.pad * 0.45 + b.lh * (i + 0.5);
    if (st.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = b.fs * st.shadowBlur; ctx.shadowOffsetY = b.fs * 0.04; }
    if (st.outline && st.outlineW > 0) {
      ctx.strokeStyle = st.outlineColor; ctx.lineWidth = b.fs * st.outlineW;
      ctx.strokeText(ln, tx, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = st.color;
    ctx.fillText(ln, tx, y);
    ctx.shadowColor = 'transparent';
  });
  setLetter(ctx, 0);
}

/** 자막 그림 캐시: 그림자·테두리가 들어간 글자는 매 프레임 새로 그리면 아주 느려서(추출 때 영상이 뚝뚝 끊기는 원인)
 *  한 번 그린 그림을 저장해두고 프레임마다 붙여넣기만 함. 글꼴이 아직 안 받아졌으면 저장하지 않음 */
const capSprites = new Map<string, { cv: HTMLCanvasElement; m: number; b: ReturnType<typeof captionBox>; lines: string[] }>();
const capBoxes = new Map<string, ReturnType<typeof captionBox>>();
function capKey(W: number, H: number, text: string, st: CaptionStyle) { return `${W}x${H}|${text}|${JSON.stringify(st)}`; }
function fontReady(font: string) { try { return (document as any).fonts?.check ? (document as any).fonts.check(font, '가A') : true; } catch { return true; } }
function cachedBox(ctx: CanvasRenderingContext2D, W: number, H: number, c: Caption, st: CaptionStyle) {
  const key = capKey(W, H, c.text, st);
  let b = capBoxes.get(key);
  if (!b) {
    b = captionBox(ctx, W, H, c, st);
    if (fontReady(capFont(st, b.fs))) { capBoxes.set(key, b); if (capBoxes.size > 400) capBoxes.delete(capBoxes.keys().next().value as string); }
  }
  return b;
}
function captionSprite(ctx: CanvasRenderingContext2D, W: number, H: number, c: Caption, st: CaptionStyle, text: string, b: ReturnType<typeof captionBox>) {
  const key = capKey(W, H, c.text, st) + '|' + text;
  const hit = capSprites.get(key);
  if (hit) { capSprites.delete(key); capSprites.set(key, hit); return hit; }   // 최근 쓴 것으로
  if (!fontReady(capFont(st, b.fs))) return null;
  const lines = text === c.text ? b.lines : wrapLines((ctx.font = capFont(st, b.fs), setLetter(ctx, st.letter * b.fs), ctx), text, W * 0.86);
  setLetter(ctx, 0);
  const m = Math.ceil(b.fs * (st.outlineW + st.shadowBlur * 1.6 + 0.3)) + 4;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(b.w + m * 2); cv.height = Math.ceil(b.h + m * 2);
  const g = cv.getContext('2d')!;
  paintCaption(g, m + b.w / 2, m + b.h / 2, b, st, lines);
  const sp = { cv, m, b, lines };
  capSprites.set(key, sp);
  if (capSprites.size > 120) capSprites.delete(capSprites.keys().next().value as string);
  return sp;
}

const chordSprites = new Map<string, { cv: HTMLCanvasElement; ox: number; oy: number }>();
export function drawCaption(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, c: Caption, st: CaptionStyle) {
  if (c.chord) {
    // 코드표: 한 번 그린 그림을 저장해 두고 붙여넣기 (그림자 때문에 매 프레임 그리면 느림)
    const a = Math.max(0, Math.min(1, (t - c.start) / 0.15, (c.end - t) / 0.12));
    if (a <= 0) return;
    const key = `${W}x${H}|${JSON.stringify(c.chord)}|${st.x.toFixed(4)}|${st.y.toFixed(4)}|${st.size}`;   // 점·이름을 바꾸면 새로 그림
    let sp = chordSprites.get(key);
    if (!sp) {
      const v = chordVoicing(c), g = chordGeom(W, H, st, v, c.chord.name), m = Math.ceil(g.gw * 0.08);
      const cv = document.createElement('canvas'); cv.width = Math.ceil(g.w + m * 2); cv.height = Math.ceil(g.h + m * 2);
      const cx = cv.getContext('2d')!; cx.translate(m - g.x, m - g.y);
      paintChord(cx, W, H, st, c.chord.name, v);
      sp = { cv, ox: g.x - m, oy: g.y - m };
      chordSprites.set(key, sp); if (chordSprites.size > 200) chordSprites.delete(chordSprites.keys().next().value as string);
    }
    ctx.save(); ctx.globalAlpha *= a; ctx.drawImage(sp.cv, sp.ox, sp.oy); ctx.restore();
    return;
  }
  const b = cachedBox(ctx, W, H, c, st);
  const dt = t - c.start, left = c.end - t;
  let alpha = 1, scale = 1, sy = 1, dx = 0, dy = 0, blur = 0, text = c.text;
  const easeOut = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
  const fadeOut = Math.min(1, left / 0.18);
  switch (st.anim) {
    case 'fade': alpha = Math.max(0, Math.min(1, dt / 0.2, left / 0.2)); break;
    case 'pop': {
      const k = Math.min(1, dt / 0.28), c1 = 1.70158, c3 = c1 + 1;
      scale = 0.6 + 0.4 * (1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2)); // 살짝 튀어나왔다 자리잡기
      alpha = Math.min(1, dt / 0.08, left / 0.15); break;
    }
    case 'up': dy = (1 - easeOut(dt / 0.3)) * H * 0.03; alpha = Math.min(1, dt / 0.25, left / 0.2); break;
    case 'down': dy = -(1 - easeOut(dt / 0.3)) * H * 0.03; alpha = Math.min(1, dt / 0.25, left / 0.2); break;   // 위에서 내려옴
    case 'left': dx = -(1 - easeOut(dt / 0.35)) * W * 0.12; alpha = Math.min(1, dt / 0.2, fadeOut); break;   // 왼쪽에서 밀려 들어옴
    case 'right': dx = (1 - easeOut(dt / 0.35)) * W * 0.12; alpha = Math.min(1, dt / 0.2, fadeOut); break;
    case 'zoom': scale = 1 + 0.7 * (1 - easeOut(dt / 0.32)); alpha = Math.min(1, dt / 0.18, fadeOut); break;   // 크게 있다가 제자리로
    case 'bounce': {   // 위에서 떨어져 통통 튐
      const k = Math.min(1, dt / 0.6);
      const bo = (x: number) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; };
      dy = -(1 - bo(k)) * H * 0.08; alpha = Math.min(1, dt / 0.1, fadeOut); break;
    }
    case 'blur': blur = (1 - easeOut(dt / 0.4)) * H * 0.012; alpha = Math.min(1, dt / 0.25, fadeOut); break;   // 흐릿했다 또렷하게
    case 'shake': { const k = Math.min(1, dt / 0.45); dx = Math.sin(dt * 55) * (1 - k) * W * 0.012; alpha = Math.min(1, dt / 0.06, fadeOut); break; }   // 나오면서 좌우로 흔들림
    case 'flip': sy = Math.max(0.02, easeOut(dt / 0.28)); alpha = Math.min(1, dt / 0.1, fadeOut); break;   // 위아래로 펼쳐짐
    case 'type': case 'word': {
      // 속도: 1초에 typeSpeed 글자 (없으면 예전처럼 글자당 0.05초, 최대 1.2초)
      const chars = Array.from(c.text);
      const dur = st.typeSpeed ? chars.length / st.typeSpeed : Math.min(1.2, chars.length * 0.05);
      const k = Math.min(1, dt / Math.max(0.01, dur));
      if (st.anim === 'type') text = chars.slice(0, Math.max(1, Math.ceil(chars.length * k))).join('');
      else {   // 단어씩: 그 단어 첫 글자 차례가 오면 단어째로
        const n = Math.max(1, Math.ceil(chars.length * k));
        let out = '', i = 0;
        for (const w of c.text.split(/(\s+)/)) { if (i >= n) break; out += w; i += Array.from(w).length; }
        text = out.trimEnd() || c.text.trim().split(/\s+/)[0] || '';
      }
      alpha = fadeOut; break;
    }
  }
  if (alpha <= 0) return;
  const cx = st.x * W + dx, cy = st.y * H + dy;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(1)}px)`;
  if (scale !== 1 || sy !== 1) { ctx.translate(cx, cy); ctx.scale(scale, scale * sy); ctx.translate(-cx, -cy); }
  const sp = captionSprite(ctx, W, H, c, st, text, b);
  if (sp) ctx.drawImage(sp.cv, cx - b.w / 2 - sp.m, cy - b.h / 2 - sp.m);
  else {
    const lines = text === c.text ? b.lines : wrapLines((ctx.font = capFont(st, b.fs), ctx), text, W * 0.86);
    paintCaption(ctx, cx, cy, b, st, lines);
  }
  ctx.restore();
}

export function drawCaptions(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, p: Project) {
  const ratio: Ratio = ratioOfWH(W, H);
  for (const c of activeCaptions(p, t)) {
    const st = styleFor(p, ratio, c);
    drawCaption(ctx, W, H, t, c, st);
    if (c.chord && c.id !== TAB_ID && !getFx(p).chordNextOff) {
      const n = nextChord(p, c);
      if (n) drawChordNext(ctx, W, H, t, c, n, st);
    }
  }
}

/** c 다음에 나오는 코드표 (c가 끝날 즈음이나 그 뒤에 시작하는 것 중 가장 먼저) */
export function nextChord(p: Project, c: Caption): Caption | null {
  let best: Caption | null = null;
  for (const x of p.captions || []) {
    if (!x.chord || x.id === c.id || x.start < c.end - 0.05 || !x.text.trim()) continue;
    if (!best || x.start < best.start) best = x;
  }
  return best;
}

/** 다음 코드 미리 보기: 지금 코드표 오른쪽 위에 작게 ('다음' 표시) — 지금 코드표와 같이 나타나고 사라짐 · 오른쪽에 자리가 없으면 아래에 */
export const NEXT_K = 0.42;
export function nextChordGeom(W: number, H: number, c: Caption, n: Caption, st: CaptionStyle) {
  const g = chordGeom(W, H, st, chordVoicing(c), c.chord!.name);
  const nst0 = { x: 0, y: 0, size: st.size * NEXT_K };
  const g0 = chordGeom(W, H, nst0, chordVoicing(n), n.chord!.name);
  const gap = g.gh * 0.2;
  let bx = g.x + g.w + gap, by = g.gy - (g0.gy - g0.y);   // 지판 윗선을 맞춤
  if (bx + g0.w > W * 0.98) { bx = g.gx - (g0.gx - g0.x); by = g.y + g.h + gap * 0.6; }   // 오른쪽이 모자라면 아래로
  return { st: { ...st, x: (bx - g0.x) / W, y: (by - g0.y) / H, size: nst0.size }, box: { x: bx, y: by, w: g0.w, h: g0.h }, gh: g0.gh };
}
function drawChordNext(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, c: Caption, n: Caption, st: CaptionStyle) {
  const q = nextChordGeom(W, H, c, n, st);
  ctx.save();
  ctx.globalAlpha *= 0.85;
  // 지금 코드표와 같이 나타나고 사라지게 (시작·끝은 지금 코드표 것)
  drawCaption(ctx, W, H, t, { ...n, id: n.id + '·next', start: c.start, end: c.end }, q.st);
  // '다음' 표시
  const a = Math.max(0, Math.min(1, (t - c.start) / 0.15, (c.end - t) / 0.12));
  if (a > 0) {
    const fs = Math.max(10, q.gh * 0.3);
    ctx.globalAlpha = 0.85 * a;
    ctx.font = `700 ${fs}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = fs * 0.4;
    ctx.fillStyle = '#fff';
    ctx.fillText('다음 ›', q.box.x, q.box.y - fs * 0.15);
  }
  ctx.restore();
}

/** 추출 전에 자막 폰트를 미리 받아두기 */
export async function preloadCaptionFonts(p: Project) {
  const fonts = (document as any).fonts;
  if (!fonts?.load) return;
  const set = new Set<string>();
  for (const r of RATIOS) { const g = captionStyleOf(p, r); set.add(`${g.weight}|${g.font}`); }
  for (const c of p.captions || []) if (c.style?.font || c.style?.weight) { const g = { ...captionStyleOf(p, '9:16'), ...c.style }; set.add(`${g.weight}|${g.font}`); }
  await Promise.all(Array.from(set).map(k => { const [w, f] = k.split('|'); return fonts.load(`${w} 40px "${f}"`, '가나다ABC').catch(() => null); }));
}

export interface Zone { x: number; y: number; w: number; h: number; label: string; soft?: boolean }
/** 인스타 릴스 기준(1080×1920): 상단 14%, 하단 최소 20% · 권장 35%, 오른쪽 버튼 줄, 좌우 6% */
export function safeZones(ratio: Ratio, W: number, H: number) {
  if (ratio === '9:16') {
    return {
      top: H * 0.14, bottom: H * 0.80, bottomSoft: H * 0.65, side: W * 0.06,
      zones: [
        { x: 0, y: 0, w: W, h: H * 0.14, label: '인스타 상단 UI' },
        { x: 0, y: H * 0.80, w: W, h: H * 0.20, label: '계정명 · 캡션 (최소 여백 20%)' },
        { x: 0, y: H * 0.65, w: W * 0.85, h: H * 0.15, label: '긴 캡션 · 음악 정보 (권장 여백 35%)', soft: true },
        { x: W * 0.85, y: H * 0.50, w: W * 0.15, h: H * 0.30, label: '좋아요 · 댓글 버튼' },
      ] as Zone[],
    };
  }
  if (ratio === '4:5') {
    // 프로필 격자는 3:4로 보여줘서 4:5 게시물은 좌우가 조금 잘림
    const cut = (W - H * 0.75) / 2;
    return { top: H * 0.03, bottom: H * 0.97, bottomSoft: H * 0.97, side: cut, zones: [
      { x: 0, y: 0, w: cut, h: H, label: '프로필 격자에서 잘림', soft: true },
      { x: W - cut, y: 0, w: cut, h: H, label: '프로필 격자에서 잘림', soft: true },
    ] as Zone[] };
  }
  return { top: H * 0.05, bottom: H * 0.95, bottomSoft: H * 0.95, side: W * 0.05, zones: [] as Zone[] };
}

