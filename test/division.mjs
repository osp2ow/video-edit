// 타임라인 격자(1/8·1/12 셋잇단·1/16·1/24): 잘게 나눈 선이 보이고 · 새 코드표가 그 칸에 맞춰 시작 (싱코페이션)
// 사용법: node test/division.mjs 영상.mp4 [폴더]
import { chromium } from 'playwright-core';
const [V, OUT] = process.argv.slice(2);
const NM = new URL('../node_modules', import.meta.url).pathname;
const map = { 'react.production.min.js': NM + '/react/umd/react.production.min.js', 'react-dom.production.min.js': NM + '/react-dom/umd/react-dom.production.min.js', 'pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js' };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
await page.route('**/*', r => { const u = r.request().url(); const f = Object.keys(map).find(k => u.endsWith('/' + k)); if (f) return r.fulfill({ path: map[f], contentType: 'application/javascript' }); if (u.includes('fonts.g') || u.includes('jsdelivr')) return r.abort(); return r.continue(); });
await page.addInitScript(() => { try { if (!sessionStorage.getItem('t')) { localStorage.removeItem('pve.division'); sessionStorage.setItem('t', '1'); } } catch {} });
await page.goto('file://' + new URL('../dist/index.html', import.meta.url).pathname);
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
await page.setInputFiles('#f-video', V);
await page.waitForFunction(() => /자동 감지|분석 완료|읽지 못했/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 60000 });
await page.click('.seg >> text=9:16'); await page.waitForTimeout(200);
if (await page.locator('.chord-fold').count()) await page.click('.chord-fold');
if (await page.locator('.chord-tab').count()) await page.click('.chord-tab');
const P = () => page.evaluate(() => window.__pveTransport.getProject());
const p0 = await P();
console.log('bpm', p0.bpm, 'meter', p0.beatsPerBar + '/' + p0.beatUnit);
ok('division select present, default 자동', await page.locator('.tl-div select').inputValue() === '0');
// 2마디를 화면 가득 확대해서 선 세기
const zoomTo = async () => { await page.evaluate(() => { const p = window.__pveTransport.getProject(); window.__pveTransport.seek(p.anchorTime + 60 / p.bpm * p.beatsPerBar * 2); }); for (let i = 0; i < +(process.env.ZC || 6); i++) await page.click('.tl-zoom button:has-text("+")'); await page.waitForTimeout(300); };
await zoomTo();
// 빈 줄(자막 줄 높이)에서 옆보다 밝은 세로줄 세기
const lines = () => page.evaluate(() => { const c = document.querySelector('.tl-canvas canvas'); const x = c.getContext('2d'); const y = Math.round(c.height * 0.27); const d = x.getImageData(0, y, c.width, 1).data; const L = i => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]; let n = 0; for (let i = 2; i < c.width - 2; i++) if (L(i) > L(i - 2) + 6 && L(i) > L(i + 2) + 6 && L(i) >= L(i - 1) && L(i) >= L(i + 1)) n++; return n; });
await page.selectOption('.tl-div select', '4'); await page.waitForTimeout(300);
const L0 = await lines();
await page.selectOption('.tl-div select', '16'); await page.waitForTimeout(300);
const L16 = await lines();
if (OUT) await page.locator('.tl-canvas canvas').screenshot({ path: OUT + '/div16.png' });
console.log('vertical lines 1/4 / 1/16', L0, L16);
ok('1/16 shows more lines', L16 > L0 * 1.5);
const place = async (beats, d, name) => {
  await page.selectOption('.tl-div select', String(d)); await page.waitForTimeout(100);
  const t = await page.evaluate(b => { const p = window.__pveTransport.getProject(); return p.anchorTime + 60 / p.bpm * (p.beatsPerBar * 2 + b); }, beats);
  await page.evaluate(t => window.__pveTransport.seek(t + 0.012), t); await page.waitForTimeout(200);
  await page.click('#chord-panel >> text=+ 새 코드표'); await page.fill('#chord-name', name); await page.waitForTimeout(150);
  const p = await P(); const c = p.captions.find(c => c.text === name);
  return { want: t, got: c?.start };
};
let r = await place(1.5, 8, 'C'); console.log('1/8 at 2.5 beat', JSON.stringify(r));
ok('1/8: chord starts exactly on the "and" (2박 반)', r.got !== undefined && Math.abs(r.got - r.want) < 0.002);
r = await place(2.75, 16, 'Dm'); console.log('1/16', JSON.stringify(r));
ok('1/16: chord starts on the 16th', Math.abs(r.got - r.want) < 0.002);
r = await place(3 + 2 / 3, 12, 'G'); console.log('1/12', JSON.stringify(r));
ok('1/12 triplet: chord starts on the triplet', Math.abs(r.got - r.want) < 0.002);
const caps = (await P()).captions.filter(c => c.chord).sort((a, b) => a.start - b.start);
console.log(JSON.stringify(caps.map(c => [c.text, +c.start.toFixed(3), +c.end.toFixed(3)])));
ok('chords split cleanly (each ends where the next starts)', caps.every((c, i) => i === caps.length - 1 || c.end <= caps[i + 1].start + 1e-6));
await page.reload(); await page.waitForTimeout(800);
const rv = await page.locator('.tl-div select').inputValue(); console.log('after reload', rv);
ok('division remembered', rv === '12');
console.log(logs.join('\n')); await browser.close();
