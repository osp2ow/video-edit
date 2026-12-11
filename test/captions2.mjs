// 자막: 겹친 자막은 타임라인에서 위아래 칸으로 나뉘어 각각 고르기 · 자막마다 글자 크기 · 타자 속도 · 새 등장 효과들
// 사용법: node test/captions2.mjs grad.mp4 [폴더]
import { chromium } from 'playwright-core';
const [V, OUT] = process.argv.slice(2);
const NM = new URL('../node_modules', import.meta.url).pathname;
const map = { 'react.production.min.js': NM + '/react/umd/react.production.min.js', 'react-dom.production.min.js': NM + '/react-dom/umd/react-dom.production.min.js', 'pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js' };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
await page.route('**/*', r => { const u = r.request().url(); const f = Object.keys(map).find(k => u.endsWith('/' + k)); if (f) return r.fulfill({ path: map[f], contentType: 'application/javascript' }); if (u.includes('fonts.g') || u.includes('jsdelivr')) return r.abort(); return r.continue(); });
await page.goto('file://' + new URL('../dist/index.html', import.meta.url).pathname);
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
await page.setInputFiles('#f-video', V);
await page.waitForFunction(() => /자동 감지|분석 완료|읽지 못했/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 60000 });
await page.click('.seg >> text=9:16'); await page.waitForTimeout(200);
const P = () => page.evaluate(() => window.__pveTransport.getProject());
const seek = async t => { await page.evaluate(t => window.__pveTransport.seek(t), t); await page.waitForTimeout(250); };
const tlBox = () => page.locator('.tl-canvas canvas').boundingBox();
const h0 = (await tlBox()).height;
await page.evaluate(() => window.__pveSet({ captions: [
  { id: 'a', start: 1, end: 4, text: '첫 번째 자막' },
  { id: 'b', start: 2, end: 5, text: '두 번째 자막' },
  { id: 'c', start: 6, end: 8, text: '가나다라마바사아자차' },
] }));
await page.waitForTimeout(400);
const tl = await tlBox();
console.log('timeline height', h0, '→', tl.height);

// 칸 위치: 눈금(30) 아래, 앵글 줄 다음 자막 줄 — 3초 지점에서 위 칸/아래 칸을 눌러 봄
await page.click('.tl-zoom >> text=전체 보기').catch(() => {}); await page.waitForTimeout(200);
const tlNow = await tlBox();
const end = await page.evaluate(() => { const [m, s] = document.querySelector('.now-t').nextElementSibling.textContent.replace('/', '').trim().split(':'); return +m * 60 + +s; });
const pps = (tlNow.width - 2) / (end * 1.02), X = t => tlNow.x + (t + end * 0.01) * pps;
// 자막 줄 y 찾기: '자막' 이름표 높이 근처를 위에서부터 훑어 a가 골라지는 높이를 찾음
let yA = null, yB = null;
for (let y = tlNow.y + 30; y < tlNow.y + 160; y += 3) {
  await page.mouse.click(X(3), y); await page.waitForTimeout(60);
  const sel = await page.evaluate(() => document.querySelector('#cap-text')?.value || '');
  if (!yA && sel === '첫 번째 자막') yA = y;
  if (!yB && sel === '두 번째 자막') yB = y;
  if (yA && yB) break;
}
console.log('lane y', yA, yB);
if (OUT) { await page.mouse.click(X(3), yB); await page.waitForTimeout(150); await page.screenshot({ path: OUT + '/lanes.png', clip: { x: tlNow.x, y: tlNow.y, width: Math.min(900, tlNow.width), height: 140 } }); }
ok('overlapping captions split into lanes: upper picks the first, lower the second', yA !== null && yB !== null && yB - yA >= 12 && yB - yA <= 40);
// 자막마다 크기
await page.mouse.click(X(3), yA); await page.waitForTimeout(150);
const sizeOne = await page.locator('#cs-size-one').getAttribute('aria-checked');
await page.locator('#cs-size').fill('0.12'); await page.waitForTimeout(200);
let p = await P();
const A = p.captions.find(c => c.id === 'a'), B = p.captions.find(c => c.id === 'b');
console.log('sizes', A.style?.size, B.style?.size);
ok('size: 이 자막만 by default → only caption A got the size', sizeOne === 'true' && A.style?.size === 0.12 && B.style?.size === undefined);
await page.click('#cs-size-all'); await page.locator('#cs-size').fill('0.05'); await page.waitForTimeout(200);
p = await P();
ok('size: 모든 자막에 → common size, per-caption size cleared', p.captions.every(c => c.style?.size === undefined) && Math.abs((p.captionStyles?.['9:16']?.size ?? 0) - 0.05) < 1e-9);
// 타자 속도: 1초에 5글자 → 1초 뒤 10글자 중 절반쯤
await page.evaluate(() => window.__pveSet({ captions: window.__pveTransport.getProject().captions.map(c => c.id === 'c' ? { ...c, style: { anim: 'type', typeSpeed: 5 } } : c) }));
await page.waitForTimeout(200);
const inkW = async () => page.evaluate(() => { const c = document.querySelector('canvas.stage'), x = c.getContext('2d'); const W = c.width, H = c.height, d = x.getImageData(0, 0, W, H).data; let a = W, b = -1; for (let y = Math.round(H * 0.45); y < H * 0.75; y += 2) for (let i = 0; i < W; i++) { const k = (y * W + i) * 4; if (d[k] > 245 && d[k + 1] > 245 && d[k + 2] > 245) { if (i < a) a = i; if (i > b) b = i; } } return b - a; });
await seek(7.6); const full = await inkW();
await seek(6.0 + 1.0); const half = await inkW();
await seek(6.0 + 0.4); const fewer = await inkW();
console.log('typing width 0.4s / 1.0s / full', fewer, half, full);
ok('typing speed 5 chars/s: 0.4s shows little, 1s about half, later full', fewer < half && half < full * 0.75 && half > full * 0.3);
// 새 등장 효과: 시작 직후와 다 나온 뒤가 다름 · 오류 없음
const anims = ['down', 'left', 'right', 'zoom', 'bounce', 'blur', 'shake', 'flip', 'word'];
const shot = () => page.evaluate(() => { const c = document.querySelector('canvas.stage'); return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 48 === 0)); });
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 40) n++; return n; };
const res = {};
for (const an of anims) {
  await page.evaluate(an => window.__pveSet({ captions: [{ id: 'z', start: 6, end: 8, text: '가나다 라마바 사아', style: { anim: an } }] }), an);
  await seek(6.06); const s0 = await shot(); await seek(7.5); const s1 = await shot();
  res[an] = diff(s0, s1);
  if (OUT && an === 'bounce') { await seek(6.12); await page.locator('canvas.stage').screenshot({ path: OUT + '/anim_bounce.png' }); }
}
console.log(JSON.stringify(res));
ok('every new entrance effect animates', Object.values(res).every(v => v > 30));
ok('effect chips listed in the caption panel', await page.locator('.cs-group .chips button').count() >= 14);
console.log(logs.join('\n')); await browser.close();
