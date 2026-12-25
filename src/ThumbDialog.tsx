// 썸네일 만들기: 기준 영상 한 장면(또는 사진만) + 추가 이미지(로고·사진) + 제목 글자 → PNG
import { Project, Ratio, getFx, fmtTime, RATIO_ASCII, RATIOS, RATIO_LABEL, NEUTRAL_FILTER } from './model';
import { filterCss } from './effects';
import { retouchFaces } from './face';
import { saveBlob } from './exporter';
import { CAPTION_FONTS } from './CaptionStudio';

const { useState, useRef, useEffect } = React;

interface Props {
  cloud?: { getPref(k: string): Promise<any>; setPref(k: string, v: any): Promise<void> } | null;
  onClose: () => void;
  src?: string;           // 기준 영상 주소 (없으면 사진만으로 만들기)
  time: number;           // 처음 고를 장면 (지금 위치)
  duration: number;
  project: Project;
  ratio: Ratio;
  videoName: string;
  projectTitle?: string;
  /** 영상 화면 반전 (편집 화면의 '좌우·상하 반전'과 같게) */
  flipOf?: (r: Ratio) => { x: boolean; y: boolean };
  /** 그 장면(기준 영상 시간 s)의 악보 카드·코드표를 영상과 같은 자리에 그려 줌 */
  overlay?: (ctx: CanvasRenderingContext2D, W: number, H: number, r: Ratio, s: number, show: { sheet: boolean; chord: boolean }) => void;
  hasSheet?: boolean;
  hasChord?: boolean;
}

const SIZE: Record<Ratio, [number, number]> = { '16:9': [1280, 720], '4:5': [1080, 1350], '9:16': [1080, 1920] };
const COLORS = ['#ffffff', '#ffe14d', '#ff8a1f', '#ff5c7a', '#56c2b4', '#111111'];
type Pos = 'top' | 'center' | 'bottom';
/** 썸네일이 실제로 보이는 곳 (글자는 이 안에만)
 *  릴스 9:16: 프로필 격자는 가운데 3:4만 보여서 위아래 12.5%씩 잘림 + 릴스 화면 위 UI(14%)·아래 계정명·캡션(20%)
 *  피드 4:5: 프로필 격자 3:4에서 좌우가 조금 잘림
 *  유튜브 16:9: 오른쪽 아래 영상 길이 표시 */
function thumbSafe(ratio: Ratio, W: number, H: number) {
  if (ratio === '9:16') return {
    l: W * 0.07, r: W * 0.93, t: H * 0.15, b: H * 0.79,
    cuts: [
      { x: 0, y: 0, w: W, h: H * 0.125, label: '프로필 격자에서 잘림' },
      { x: 0, y: H * 0.875, w: W, h: H * 0.125, label: '프로필 격자에서 잘림' },
      { x: 0, y: H * 0.125, w: W, h: H * 0.015, label: '' , soft: true },
      { x: 0, y: H * 0.80, w: W, h: H * 0.075, label: '릴스 계정명 · 캡션', soft: true },
    ],
  };
  if (ratio === '4:5') {
    const cut = (W - H * 0.75) / 2;
    return { l: cut + W * 0.05, r: W - cut - W * 0.05, t: H * 0.05, b: H * 0.95,
      cuts: [{ x: 0, y: 0, w: cut, h: H, label: '' }, { x: W - cut, y: 0, w: cut, h: H, label: '' }] };
  }
  return { l: W * 0.05, r: W * 0.95, t: H * 0.06, b: H * 0.86,
    cuts: [{ x: W * 0.84, y: H * 0.87, w: W * 0.14, h: H * 0.1, label: '영상 길이' }] };
}
const FACTORY = { sub: '', font: 'Pretendard', color: '#ffffff', size: 0.11, pos: 'bottom' as Pos, shade: true, tw: 700, sw: 700, showSheet: false, showChord: false, ratio: null as Ratio | null, ratios: null as Ratio[] | null };
type Defaults = typeof FACTORY;
const DKEY = 'pve.thumbDefaults';
function loadDefaults(): Defaults {
  try { return { ...FACTORY, ...(JSON.parse(localStorage.getItem(DKEY) || '{}')) }; } catch { return { ...FACTORY }; }
}
/** 썸네일에 얹는 이미지: 가운데 위치(x·y = 화면 비율 0~1) · 폭 w(짧은 변 대비) · 투명도 a · bg = 영상 대신 화면 가득 */
interface ThumbImg { id: string; name: string; el: HTMLImageElement; x: number; y: number; w: number; a: number; bg: boolean }
const last = { title: '', imgs: [] as ThumbImg[], ...loadDefaults() };
const WEIGHTS: [number, string][] = [[400, '보통'], [700, '굵게'], [900, '아주 굵게']];
/** 얹은 이미지의 자리 (픽셀) */
function imgBox(m: ThumbImg, W: number, H: number) {
  const w = Math.min(W, H) * m.w, h = w * (m.el.naturalHeight / Math.max(1, m.el.naturalWidth));
  return { x: m.x * W - w / 2, y: m.y * H - h / 2, w, h };
}

export function ThumbDialog(p: Props) {
  // 여러 비율을 골라 한 번에 저장 (릴스 / 피드 / 유튜브)
  const [ratios, setRatiosS] = useState<Ratio[]>(last.ratios || [last.ratio || p.ratio]);
  const sel = RATIOS.filter(r => ratios.includes(r));
  const [focus, setFocus] = useState<Ratio>(sel[0]);
  const setRatios = (rs: Ratio[]) => { setRatiosS(rs); if (!rs.includes(focus)) setFocus(RATIOS.filter(r => rs.includes(r))[0]); };
  const toggleRatio = (r: Ratio) => {
    if (ratios.includes(r)) { if (ratios.length > 1) setRatios(ratios.filter(x => x !== r)); }
    else { setRatios([...ratios, r]); setFocus(r); }
  };
  const [t, setT] = useState(p.time);
  type View = { zoom: number; pan: { x: number; y: number } };   // 비율마다 따로: 확대 · 위치(-1..1)
  const [views, setViews] = useState<Record<Ratio, View>>(() => ({ '9:16': { zoom: 1, pan: { x: 0, y: 0 } }, '4:5': { zoom: 1, pan: { x: 0, y: 0 } }, '16:9': { zoom: 1, pan: { x: 0, y: 0 } } }));
  const setView = (r: Ratio, v: Partial<View>) => setViews(vs => ({ ...vs, [r]: { ...vs[r], ...v } }));
  const zoom = views[focus].zoom;
  const [title, setTitle] = useState(last.title);
  const [sub, setSub] = useState(last.sub);
  const [font, setFont] = useState(last.font);
  const [color, setColor] = useState(last.color);
  const [size, setSize] = useState(last.size);
  const [pos, setPos] = useState(last.pos);
  const [shade, setShade] = useState(last.shade);
  const [showSheet, setShowSheet] = useState(!!last.showSheet);   // 악보 카드 같이
  const [showChord, setShowChord] = useState(!!last.showChord);   // 코드표(타브 지판) 같이
  const [tw, setTw] = useState(last.tw);
  const [sw, setSw] = useState(last.sw);
  const [fontsOpen, setFontsOpen] = useState(false);
  const [imgs, setImgs] = useState<ThumbImg[]>(last.imgs);
  const [selImg, setSelImg] = useState<string | null>(null);
  const setImg = (id: string, patch: Partial<ThumbImg>) => setImgs(xs => xs.map(x => x.id === id ? { ...x, ...patch } : x));
  const addImages = (files: FileList | null) => {
    for (const f of Array.from(files || [])) {
      if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|gif|svg)$/i.test(f.name)) continue;
      const el = new Image();
      el.onload = () => {
        const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        // 영상 없이 만들 때 첫 사진은 배경(화면 가득)으로
        setImgs(xs => [...xs, { id, name: f.name, el, x: 0.5, y: 0.42 + (xs.length % 3) * 0.08, w: 0.35, a: 1, bg: !hasVid && !xs.some(x => x.bg) }]);
        setSelImg(id);
      };
      el.onerror = () => setMsg(`${f.name}을(를) 그림으로 읽지 못했어요.`);
      el.src = URL.createObjectURL(f);
    }
  };
  const [msg, setMsg] = useState('');
  const hasVid = !!p.src;
  /** 사진 빼기 — 사진만으로 만들 때 배경을 빼면 남은 첫 장이 배경 */
  const removeImg = (id: string) => {
    setImgs(xs => {
      const m = xs.find(x => x.id === id), rest = xs.filter(x => x.id !== id);
      return !hasVid && m?.bg && rest.length && !rest.some(x => x.bg) ? rest.map((x, i) => i === 0 ? { ...x, bg: true } : x) : rest;
    });
    setSelImg(s => s === id ? null : s);
  };
  /** 사진 바꾸기 — 자리·크기·투명도·배경 설정은 그대로, 그림만 새 파일로 */
  const swapRef = useRef<string | null>(null);
  const swapImg = (id: string, f: File | undefined) => {
    if (!f) return;
    const el = new Image();
    el.onload = () => { setImgs(xs => xs.map(x => x.id === id ? { ...x, el, name: f.name } : x)); setSelImg(id); setMsg(`${f.name}(으)로 바꿨어요.`); };
    el.onerror = () => setMsg(`${f.name}을(를) 그림으로 읽지 못했어요.`);
    el.src = URL.createObjectURL(f);
  };
  const [dropOn, setDropOn] = useState(false);
  const cvs = useRef<Partial<Record<Ratio, HTMLCanvasElement | null>>>({});
  const vid = useRef<HTMLVideoElement | null>(null);
  const [guide, setGuide] = useState(true);
  const savingRef = useRef(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !savingRef.current) { e.stopPropagation(); p.onClose(); return; }
      const tg = e.target as HTMLElement | null;
      const typing = !!tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) && !/^(range|checkbox|button)$/.test((tg as HTMLInputElement).type || '')) || !!tg?.isContentEditable;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && st.current.selImg) { e.preventDefault(); e.stopPropagation(); removeImg(st.current.selImg); }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
  const st = useRef({ sel, views, title, sub, font, color, size, pos, shade, tw, sw, guide, imgs, selImg, showSheet, showChord, t });
  st.current = { sel, views, title, sub, font, color, size, pos, shade, tw, sw, guide, imgs, selImg, showSheet, showChord, t };
  Object.assign(last, { title, sub, font, color, size, pos, shade, tw, sw, ratios: sel, imgs, showSheet, showChord });
  const touched = useRef(false);
  const apply = (d: Defaults) => { setSub(d.sub); setFont(d.font); setColor(d.color); setSize(d.size); setPos(d.pos); setShade(d.shade); setShowSheet(!!d.showSheet); setShowChord(!!d.showChord); setTw(d.tw); setSw(d.sw); if (d.ratios?.length) setRatios(d.ratios); else if (d.ratio) setRatios([d.ratio]); };
  // 다른 PC에서 저장한 기본값이 있으면 불러오기 (아직 아무것도 안 바꿨을 때만)
  useEffect(() => {
    p.cloud?.getPref('thumbDefaults').then(v => {
      if (!v || touched.current) return;
      const d = { ...FACTORY, ...v }; try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch {}
      apply(d);
    }).catch(() => {});
  }, []);
  const saveDefaults = async () => {
    const d: Defaults = { sub, font, color, size, pos, shade, tw, sw, showSheet, showChord, ratio: sel[0], ratios: sel };
    try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch {}
    try { await p.cloud?.setPref('thumbDefaults', d); } catch {}
    setMsg('지금 설정을 기본값으로 저장했어요. 다음에 썸네일을 열면 이 설정으로 시작해요.');
  };
  const [askReset, setAskReset] = useState(false);
  const [undo, setUndo] = useState<Defaults | null>(null);
  const curDefaults = (): Defaults => ({ sub, font, color, size, pos, shade, tw, sw, showSheet, showChord, ratio: sel[0], ratios: sel });
  const resetDefaults = async () => {
    setAskReset(false);
    // 지우기 전에 지금 화면 설정을 백업 (되돌리기 · 다른 PC에서도 '되돌리기' 가능)
    const bak = curDefaults();
    try { localStorage.setItem(DKEY + '.bak', JSON.stringify(bak)); } catch {}
    try { await p.cloud?.setPref('thumbDefaultsBak', bak); } catch {}
    try { localStorage.removeItem(DKEY); } catch {}
    try { await p.cloud?.setPref('thumbDefaults', null); } catch {}
    apply(FACTORY); setRatios([p.ratio]); setUndo(bak);
    setMsg('처음 기본값으로 되돌렸어요. 실수였다면 [되돌리기]를 누르세요.');
  };
  const undoReset = async (d: Defaults) => {
    apply(d);
    try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch {}
    try { await p.cloud?.setPref('thumbDefaults', d); } catch {}
    setUndo(null); setMsg('예전 기본값을 다시 살렸어요.');
  };
  // 예전에 '처음 설정으로'를 누른 적이 있으면 그때 백업을 찾아 둠
  const [lastBak, setLastBak] = useState<Defaults | null>(() => { try { const v = localStorage.getItem(DKEY + '.bak'); return v ? { ...FACTORY, ...JSON.parse(v) } : null; } catch { return null; } });
  useEffect(() => { p.cloud?.getPref('thumbDefaultsBak').then(v => { if (v) setLastBak({ ...FACTORY, ...v }); }).catch(() => {}); }, []);

  // 장면 고르기용 영상 (편집 화면 재생에는 영향 없음)
  useEffect(() => {
    if (!p.src) return;
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = p.src;
    v.addEventListener('loadeddata', () => { v.currentTime = p.time; });
    vid.current = v;
    return () => { v.removeAttribute('src'); v.load(); };
  }, []);
  useEffect(() => { const v = vid.current; if (v && v.readyState >= 1) v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.05)); }, [t]);
  useEffect(() => { for (const w of [tw, sw]) document.fonts?.load(`${w} 40px "${font}"`).catch(() => {}); }, [font, tw, sw]);
  useEffect(() => { if (fontsOpen) for (const [f, n] of CAPTION_FONTS) document.fonts?.load(`400 16px "${f}"`, n).catch(() => {}); }, [fontsOpen]);

  // 그리기
  useEffect(() => {
    let raf = 0;
    const loop = () => { draw(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const draw = () => { for (const r of st.current.sel) { const c = cvs.current[r]; if (c) drawTo(c, r); } };
  const drawTo = (c: HTMLCanvasElement, ratio: Ratio) => {
    const v = vid.current;
    const s = { ...st.current, ...st.current.views[ratio], ratio }, [W, H] = SIZE[ratio];
    if (c.width !== W) c.width = W; if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const fx = getFx(p.project);
    const bgImg = [...s.imgs].reverse().find(m => m.bg);
    if (bgImg) {   // 배경 이미지: 영상 장면 대신 화면 가득 (확대·위치 옮기기 그대로)
      const el = bgImg.el, k = Math.max(W / el.naturalWidth, H / el.naturalHeight) * s.zoom;
      const dw = el.naturalWidth * k, dh = el.naturalHeight * k;
      ctx.globalAlpha = bgImg.a; ctx.drawImage(el, (W - dw) / 2 + s.pan.x * Math.max(0, dw - W) / 2, (H - dh) / 2 + s.pan.y * Math.max(0, dh - H) / 2, dw, dh); ctx.globalAlpha = 1;
    } else if (v && v.videoWidth) {
      const k = Math.max(W / v.videoWidth, H / v.videoHeight) * s.zoom;
      const dw = v.videoWidth * k, dh = v.videoHeight * k;
      // 편집 화면에서 좌우·상하 반전한 영상이면 썸네일도 똑같이 (위치 옮기기 방향은 화면 그대로 느껴지게)
      const fl = p.flipOf?.(ratio) || { x: false, y: false };
      const px = fl.x ? -s.pan.x : s.pan.x, py = fl.y ? -s.pan.y : s.pan.y;
      const x = (W - dw) / 2 + px * Math.max(0, dw - W) / 2, y = (H - dh) / 2 + py * Math.max(0, dh - H) / 2;
      ctx.save();
      if (fl.x || fl.y) { ctx.translate(W / 2, H / 2); ctx.scale(fl.x ? -1 : 1, fl.y ? -1 : 1); ctx.translate(-W / 2, -H / 2); }
      ctx.filter = filterCss(fx.filterOn === false ? NEUTRAL_FILTER : fx.filter); ctx.drawImage(v, x, y, dw, dh); ctx.filter = 'none';
      ctx.restore();
      retouchFaces(ctx, W, H, fx.face);
    } else if (!hasVid && !savingRef.current) {   // 사진만으로 만들 때, 아직 배경 사진이 없으면 안내
      ctx.fillStyle = '#17150f'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const b0 = Math.min(W, H);
      ctx.font = `700 ${b0 * 0.05}px sans-serif`; ctx.fillText('사진을 올려 주세요', W / 2, H / 2 - b0 * 0.04);
      ctx.font = `500 ${b0 * 0.03}px sans-serif`; ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.fillText('여기로 끌어다 놓거나 오른쪽 「사진 올리기」', W / 2, H / 2 + b0 * 0.04);
    }
    if (s.shade && (s.title || s.sub)) {
      const g = s.pos === 'top' ? ctx.createLinearGradient(0, 0, 0, H * 0.55) : s.pos === 'bottom' ? ctx.createLinearGradient(0, H, 0, H * 0.45) : null;
      if (g) { g.addColorStop(0, 'rgba(0,0,0,0.72)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      else { ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.fillRect(0, 0, W, H); }
    }
    // 악보 카드 · 코드표: 고른 장면 시간 그대로, 영상과 같은 자리·크기로 (글자 어둡게 한 막 위, 이미지·글자 아래)
    if ((s.showSheet || s.showChord) && p.overlay) { ctx.save(); p.overlay(ctx, W, H, ratio, vid.current?.currentTime ?? s.t, { sheet: s.showSheet, chord: s.showChord }); ctx.restore(); }
    const base = Math.min(W, H), S = thumbSafe(ratio, W, H), maxW = S.r - S.l, cx = (S.l + S.r) / 2;
    // 얹은 이미지 (로고·사진): 글자 아래, 어둡게 한 막 위
    for (const m of s.imgs) {
      if (m.bg) continue;
      const b = imgBox(m, W, H);
      ctx.globalAlpha = m.a; ctx.drawImage(m.el, b.x, b.y, b.w, b.h); ctx.globalAlpha = 1;
      if (s.selImg === m.id && !savingRef.current) {   // 고른 이미지 테두리 + 크기 손잡이 (저장 그림엔 안 들어감)
        ctx.save(); ctx.setLineDash([base * 0.012, base * 0.008]); ctx.strokeStyle = '#ff8a1f'; ctx.lineWidth = Math.max(2, base * 0.004);
        ctx.strokeRect(b.x, b.y, b.w, b.h); ctx.setLineDash([]); ctx.fillStyle = '#ff8a1f';
        const hs = base * 0.03; ctx.fillRect(b.x + b.w - hs / 2, b.y + b.h - hs / 2, hs, hs); ctx.restore();
      }
    }
    // 보이는 곳 폭에 맞춰 줄바꿈 → 그래도 넘치면(긴 단어 · 높이 초과) 글자를 줄임
    const wrap = (text: string, font: string) => {
      ctx.font = font; const out: string[] = [];
      for (const para of text.split('\n')) {
        let line = '';
        for (const w of para.split(/(\s+)/).filter(x => x.length)) {
          const tryL = line + w;
          if (line.trim() && ctx.measureText(tryL.trimEnd()).width > maxW) { out.push(line.trimEnd()); line = w.trimStart(); } else line = tryL;
        }
        out.push(line.trimEnd());
      }
      return out;
    };
    let kf = 1, fs = 0, fs2 = 0, lines: string[] = [], subs: string[] = [], lh = 0, total = 0;
    for (let i = 0; i < 16; i++) {
      fs = base * s.size * kf; fs2 = fs * 0.42; lh = fs * 1.12;
      lines = s.title ? wrap(s.title, `${s.tw} ${fs}px "${s.font}", sans-serif`).filter((l, j, a) => l || a.length === 1) : [];
      subs = s.sub ? wrap(s.sub, `${s.sw} ${fs2}px "${s.font}", sans-serif`) : [];
      total = lines.length * lh + subs.length * fs2 * 1.3 + (subs.length ? fs2 * 0.3 : 0);
      ctx.font = `${s.tw} ${fs}px "${s.font}", sans-serif`; const w1 = Math.max(0, ...lines.map(l => ctx.measureText(l).width));
      ctx.font = `${s.sw} ${fs2}px "${s.font}", sans-serif`; const w2 = Math.max(0, ...subs.map(l => ctx.measureText(l).width));
      if (total <= S.b - S.t && w1 <= maxW + 0.5 && w2 <= maxW + 0.5) break;
      kf *= 0.92;
    }
    let y = s.pos === 'top' ? S.t : s.pos === 'center' ? (S.t + S.b - total) / 2 : S.b - total;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const dark = s.color === '#111111';
    if (s.title) {
      ctx.font = `${s.tw} ${fs}px "${s.font}", sans-serif`;
      for (const l of lines) {
        ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.12; ctx.strokeStyle = dark ? '#fff' : 'rgba(0,0,0,0.85)';
        ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = fs * 0.25; ctx.strokeText(l, cx, y);
        ctx.shadowBlur = 0; ctx.fillStyle = s.color; ctx.fillText(l, cx, y);
        y += lh;
      }
    }
    if (subs.length) {
      ctx.font = `${s.sw} ${fs2}px "${s.font}", sans-serif`;
      ctx.lineWidth = fs2 * 0.14; ctx.strokeStyle = dark ? '#fff' : 'rgba(0,0,0,0.8)';
      y += fs2 * 0.3;
      for (const l of subs) { ctx.strokeText(l, cx, y); ctx.fillStyle = dark ? '#111' : '#fff'; ctx.fillText(l, cx, y); y += fs2 * 1.3; }
    }
    // 잘리는 곳 표시 (편집할 때만 — 저장하는 그림에는 안 들어감)
    if (st.current.guide && !savingRef.current) {
      ctx.save();
      for (const z of S.cuts) {
        ctx.fillStyle = (z as any).soft ? 'rgba(255,90,60,0.16)' : 'rgba(255,60,40,0.30)'; ctx.fillRect(z.x, z.y, z.w, z.h);
        if (z.label) { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `600 ${base * 0.028}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(z.label, z.x + z.w / 2, z.y + z.h / 2); }
      }
      ctx.setLineDash([base * 0.015, base * 0.01]); ctx.strokeStyle = 'rgba(127,178,255,0.9)'; ctx.lineWidth = Math.max(2, base * 0.003);
      ctx.strokeRect(S.l, S.t, S.r - S.l, S.b - S.t);
      ctx.restore();
    }
  };

  // 미리보기를 끌어서 화면 위치 옮기기
  const drag = useRef<{ r: Ratio; x: number; y: number; pan: { x: number; y: number } } | null>(null);
  // 얹은 이미지 끌기: 가운데를 잡으면 옮기기, 오른쪽 아래 모서리를 잡으면 크기
  const imgDrag = useRef<{ id: string; mode: 'move' | 'size'; x: number; y: number; m0: ThumbImg; r: Ratio } | null>(null);
  const onDown = (r: Ratio) => (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId); setFocus(r);
    const rc = e.currentTarget.getBoundingClientRect(), [W, H] = SIZE[r];
    const px = (e.clientX - rc.left) / rc.width * W, py = (e.clientY - rc.top) / rc.height * H, hs = Math.min(W, H) * 0.045;
    for (const m of [...imgs].reverse()) {
      if (m.bg) continue;
      const b = imgBox(m, W, H);
      const corner = Math.abs(px - (b.x + b.w)) < hs && Math.abs(py - (b.y + b.h)) < hs;
      if (corner || (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h)) {
        setSelImg(m.id); imgDrag.current = { id: m.id, mode: corner ? 'size' : 'move', x: e.clientX, y: e.clientY, m0: m, r }; return;
      }
    }
    setSelImg([...imgs].reverse().find(m => m.bg)?.id || null);
    drag.current = { r, x: e.clientX, y: e.clientY, pan: views[r].pan };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = imgDrag.current;
    if (g) {
      const rc = e.currentTarget.getBoundingClientRect(), [W, H] = SIZE[g.r], dx = (e.clientX - g.x) / rc.width, dy = (e.clientY - g.y) / rc.height;
      if (g.mode === 'move') setImg(g.id, { x: Math.max(0, Math.min(1, g.m0.x + dx)), y: Math.max(0, Math.min(1, g.m0.y + dy)) });
      else { const b = imgBox(g.m0, W, H), nw = Math.max(Math.min(W, H) * 0.04, b.w + dx * W * 2); setImg(g.id, { w: Math.min(2, nw / Math.min(W, H)) }); }   // 가운데 기준으로 커짐
      return;
    }
    const d = drag.current; if (!d) return;
    const rc = e.currentTarget.getBoundingClientRect();
    const k = 2.2 / Math.max(0.2, views[d.r].zoom - 0.95);
    setView(d.r, { pan: { x: Math.max(-1, Math.min(1, d.pan.x + (e.clientX - d.x) / rc.width * k)), y: Math.max(-1, Math.min(1, d.pan.y + (e.clientY - d.y) / rc.height * k)) } });
  };

  const save = async () => {
    if (!hasVid && !imgs.length) { setMsg('먼저 사진을 올려 주세요.'); return; }
    savingRef.current = true;   // 저장할 그림에는 잘리는 곳 표시를 빼고 그림
    draw();
    const base = (p.projectTitle?.trim() || p.videoName.replace(/\.[^.]+$/, '')).replace(/[\\/:*?"<>|]+/g, ' ').trim() || '썸네일';
    const ab = base.replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_|_$/g, '') || 'thumbnail';
    let n = 0;
    for (const r of sel) {
      const c = cvs.current[r]; if (!c) continue;
      savingRef.current = true; drawTo(c, r);
      const b = await new Promise<Blob | null>(res => c.toBlob(res, 'image/png'));
      savingRef.current = false;
      if (!b) continue;
      await saveBlob(b, `${base}_썸네일_${RATIO_LABEL[r]}.png`, `${ab}_thumb_${RATIO_ASCII[r]}.png`, true);
      n++;
      await new Promise(res => setTimeout(res, 350));   // 연속 다운로드 사이 잠깐 쉬기
    }
    savingRef.current = false;
    setMsg(n > 1 ? `썸네일 ${n}장을 저장했어요. 브라우저가 "여러 파일 다운로드"를 물으면 허용을 눌러주세요.` : '썸네일을 저장했어요. 다운로드 목록을 확인하세요.');
  };

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="th-title">
      <div className="modal thumb-modal">
        <div className="modal-head">
          <h2 id="th-title">썸네일 만들기</h2>
          <button type="button" className="btn ghost sm" onClick={p.onClose}>닫기</button>
        </div>
        <div className="thumb-body">
          <div className={`thumb-view ${dropOn ? 'drop-on' : ''}`}
            onDragOver={e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); e.stopPropagation(); setDropOn(true); } }}
            onDragLeave={() => setDropOn(false)}
            onDrop={e => { e.preventDefault(); e.stopPropagation(); setDropOn(false); addImages(e.dataTransfer.files); }}>
            {sel.map(r => (
              <figure key={r} className={`thumb-item ${focus === r && sel.length > 1 ? 'focus' : ''}`}>
                <canvas ref={el => { cvs.current[r] = el; }} onPointerDown={onDown(r)} onPointerMove={onMove} onPointerUp={() => { drag.current = null; imgDrag.current = null; }} aria-label={`${RATIO_LABEL[r]} 썸네일 미리보기 (끌어서 위치 옮기기)`} />
                {sel.length > 1 && <figcaption>{r} {RATIO_LABEL[r]}</figcaption>}
              </figure>
            ))}
          </div>
          <div className="thumb-side" onClickCapture={() => { touched.current = true; }} onInputCapture={() => { touched.current = true; }}>
            <div className="field">
              <label>비율 <span className="dim small">여러 개 고르면 한 번에 저장</span></label>
              <div className="seg small">
                {RATIOS.map(r => (
                  <button key={r} type="button" aria-pressed={ratios.includes(r)} className={ratios.includes(r) ? 'on' : ''} onClick={() => toggleRatio(r)}>
                    {ratios.includes(r) && sel.length > 1 && <span className="ck" aria-hidden="true">✓</span>}{r} {RATIO_LABEL[r]}
                  </button>
                ))}
              </div>
            </div>
            {hasVid ? (
              <div className="field">
                <label htmlFor="th-t">장면 <span className="mono dim">{fmtTime(t)}</span></label>
                <input id="th-t" type="range" min={0} max={Math.max(0.1, p.duration - 0.05)} step={0.04} value={t} onChange={e => setT(parseFloat(e.target.value))} />
              </div>
            ) : (
              <div className="field photo-only">
                <label>사진으로 만들기 <span className="dim small">영상 없이 사진 한 장으로</span></label>
                <label className="btn accent" htmlFor="th-img" id="th-photo">📷 사진 올리기</label>
                <span className="dim small">첫 사진이 배경(화면 가득)이 되고, 더 올린 사진·로고는 위에 얹혀요. 끌어서 위치, 확대로 크기를 맞추세요.</span>
              </div>
            )}
            <div className="field">
              <label htmlFor="th-z">확대{sel.length > 1 ? ` · ${RATIO_LABEL[focus]}` : ''} <span className="mono dim">{Math.round(zoom * 100)}%</span></label>
              <input id="th-z" type="range" min={1} max={3} step={0.01} value={zoom} onChange={e => setView(focus, { zoom: parseFloat(e.target.value) })} />
            </div>
            <div className="field">
              <label><span style={{ whiteSpace: 'nowrap' }}>이미지</span> <span className="dim small">끌어서 옮기기 · 모서리로 크기 · 고르고 Delete로 빼기</span></label>
              <label className="btn sm" htmlFor="th-img">+ 이미지 추가</label>
              <input id="th-img" type="file" accept="image/*" multiple hidden onChange={e => { addImages(e.target.files); e.target.value = ''; }} />
              <input id="th-swap" type="file" accept="image/*" hidden onChange={e => { if (swapRef.current) swapImg(swapRef.current, e.target.files?.[0]); e.target.value = ''; }} />
              {imgs.length > 0 && (
                <ul className="thumb-imgs">
                  {imgs.map(m => (
                    <li key={m.id} className={selImg === m.id ? 'on' : ''} onClick={() => setSelImg(m.id)}>
                      <div className="row tight">
                        <img src={m.el.src} alt="" />
                        <span className="small ell" title={m.name}>{m.name}</span>
                        {m.bg && <span className="chip tiny">배경</span>}
                        <button type="button" className="btn sm img-swap" title="다른 사진으로 바꾸기 (자리·크기는 그대로)" onClick={e => { e.stopPropagation(); swapRef.current = m.id; (document.getElementById('th-swap') as HTMLInputElement | null)?.click(); }}>바꾸기</button>
                        <button type="button" className="btn sm danger img-del" title="이 사진 빼기 (사진을 고르고 Delete 키로도 돼요)" onClick={e => { e.stopPropagation(); removeImg(m.id); }}>✕ 빼기</button>
                      </div>
                      {selImg === m.id && <>
                        {!m.bg && <label className="small">크기 <input type="range" min={0.04} max={1.2} step={0.005} value={m.w} onChange={e => setImg(m.id, { w: parseFloat(e.target.value) })} /></label>}
                        <label className="small">투명도 <input type="range" min={0.1} max={1} step={0.01} value={m.a} onChange={e => setImg(m.id, { a: parseFloat(e.target.value) })} /></label>
                        <label className="switch small"><input type="checkbox" checked={m.bg} onChange={e => setImg(m.id, { bg: e.target.checked })} /><span>{hasVid ? '배경으로 (영상 장면 대신 화면 가득)' : '배경으로 (화면 가득)'}</span></label>
                      </>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="field">
              <label htmlFor="th-title-in">제목 <span className="dim small">Shift+Enter 줄바꿈</span></label>
              <textarea id="th-title-in" rows={2} value={title} placeholder="예: Nord - Live" onChange={e => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="th-sub">부제</label>
              <input id="th-sub" type="text" value={sub} placeholder="예: Drum Cover · 오세혁" onChange={e => setSub(e.target.value)} />
            </div>
            <div className="field">
              <label>글꼴</label>
              <button type="button" className={`font-pick ${fontsOpen ? 'open' : ''}`} aria-expanded={fontsOpen} onClick={() => setFontsOpen(o => !o)}>
                <span className="fp-name" style={{ fontFamily: `"${font}", sans-serif` }}>{(CAPTION_FONTS.find(([f]) => f === font) || [font, font])[1]}</span><span className="fp-arr" aria-hidden="true">▾</span>
              </button>
              {fontsOpen && (
                <ul className="font-list" role="listbox" aria-label="글꼴">
                  {CAPTION_FONTS.map(([f, n]) => (
                    <li key={f}>
                      <button type="button" role="option" aria-selected={font === f} className={font === f ? 'on' : ''} style={{ fontFamily: `"${f}", sans-serif` }} onClick={() => { setFont(f); setFontsOpen(false); }}>{n}</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="field">
              <label>제목 굵기</label>
              <div className="seg small">{WEIGHTS.map(([w, n]) => <button key={w} type="button" className={tw === w ? 'on' : ''} onClick={() => setTw(w)}>{n}</button>)}</div>
            </div>
            <div className="field">
              <label>부제 굵기</label>
              <div className="seg small">{WEIGHTS.map(([w, n]) => <button key={w} type="button" className={sw === w ? 'on' : ''} onClick={() => setSw(w)}>{n}</button>)}</div>
            </div>
            <div className="field">
              <label>글자색</label>
              <div className="row tight">
                {COLORS.map(c => <button key={c} type="button" className={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setColor(c)} />)}
                <input className="color-in" type="color" value={color} onChange={e => setColor(e.target.value)} aria-label="글자색 직접 고르기" />
              </div>
            </div>
            <div className="field">
              <label htmlFor="th-size">글자 크기 <span className="mono dim">{Math.round(size * 1000)}</span></label>
              <input id="th-size" type="range" min={0.05} max={0.2} step={0.002} value={size} onChange={e => setSize(parseFloat(e.target.value))} />
            </div>
            <div className="field">
              <label>위치</label>
              <div className="seg small">
                {([['top', '위'], ['center', '가운데'], ['bottom', '아래']] as const).map(([k, n]) => <button key={k} type="button" className={pos === k ? 'on' : ''} onClick={() => setPos(k)}>{n}</button>)}
              </div>
            </div>
            <label className="switch"><input id="th-shade" type="checkbox" checked={shade} onChange={e => setShade(e.target.checked)} /><span>글자 뒤 어둡게</span></label>
            {p.overlay && (<>
              <label className="switch"><input id="th-sheet" type="checkbox" checked={showSheet} disabled={!p.hasSheet} onChange={e => setShowSheet(e.target.checked)} /><span>악보 카드 같이 {!p.hasSheet && <span className="dim small">(악보 없음)</span>}</span></label>
              <label className="switch"><input id="th-chord" type="checkbox" checked={showChord} disabled={!p.hasChord} onChange={e => setShowChord(e.target.checked)} /><span>코드표 같이 <span className="dim small">{p.hasChord ? '(고른 장면의 코드표 · 타브 지판)' : '(코드표 없음)'}</span></span></label>
            </>)}
            <label className="switch"><input id="th-guide" type="checkbox" checked={guide} onChange={e => setGuide(e.target.checked)} /><span>잘리는 곳 보기 <span className="dim small">(저장 그림엔 안 들어가요)</span></span></label>
            <button type="button" className="btn accent wide" onClick={save}>{sel.length > 1 ? `PNG ${sel.length}장 저장` : 'PNG 저장'}</button>
            <div className="row tight">
              <button type="button" className="btn sm" onClick={saveDefaults} title="제목을 뺀 지금 설정(비율·부제·글꼴·굵기·색·크기·위치)을 기본값으로">이 설정을 기본값으로</button>
              {askReset ? (
                <span className="row tight reset-ask">
                  <span className="small">저장한 기본값이 지워져요. 정말요?</span>
                  <button type="button" className="btn sm danger" id="th-reset-yes" onClick={resetDefaults}>지우기</button>
                  <button type="button" className="btn sm" onClick={() => setAskReset(false)}>취소</button>
                </span>
              ) : <button type="button" className="link small" id="th-reset" onClick={() => setAskReset(true)}>처음 설정으로</button>}
            </div>
            {(undo || lastBak) && !askReset && (
              <button type="button" className="btn sm" id="th-undo" onClick={() => undoReset((undo || lastBak)!)} title="'처음 설정으로' 누르기 전 설정으로">↩ 지우기 전 기본값으로 되돌리기</button>
            )}
            {msg && <p className="note">{msg}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
