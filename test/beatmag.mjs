// 음원(녹음본)을 박에 맞추기: 자동 감지·자동 맞춤 뒤 음원 시작이 박 눈금 위 · 🧲 박에 붙이기 켜고 끄기 · 미세 조정 버튼
// 사용법: node test/beatmag.mjs 영상.mp4 음원.wav   (음원은 0초에 첫 박, 영상 소리는 같은 음원이 1.37초 늦게)
import { chromium } from 'playwright-core';
const [V, R] = process.argv.slice(2);
const NM = new URL('../node_modules', import.meta.url).pathname;
const map = { 'react.production.min.js': NM + '/react/umd/react.production.min.js', 'react-dom.production.min.js': NM + '/react-dom/umd/react-dom.production.min.js', 'pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js' };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
await page.route('**/*', r => { const u = r.request().url(); const f = Object.keys(map).find(k => u.endsWith('/' + k)); if (f) return r.fulfill({ path: map[f], contentType: 'application/javascript' }); if (u.includes('fonts.g') || u.includes('jsdelivr')) return r.abort(); return r.continue(); });
await page.addInitScript(() => { try { if (!sessionStorage.getItem('t')) { localStorage.removeItem('pve.magnet'); sessionStorage.setItem('t', '1'); } } catch {} });
await page.goto('file://' + new URL('../dist/index.html', import.meta.url).pathname);
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
const P = () => page.evaluate(() => window.__pveTransport.getProject());
// 음원 시작이 박 눈금에서 얼마나 벗어났나 (초)
const phase = p => { const bt = 60 / p.bpm, d = (p.recAt - p.anchorTime) / bt; return Math.abs(d - Math.round(d)) * bt; };
await page.click('.seg >> text=16:9').catch(() => {});
await page.setInputFiles('#f-video', V);
await page.waitForFunction(() => /자동 감지|분석 완료|읽지 못했/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 60000 });
await page.setInputFiles('#f-rec', R);
await page.waitForFunction(() => /자동 감지.*싱크/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(1200);
let p = await P();
console.log('auto:', JSON.stringify({ bpm: p.bpm, recAt: p.recAt, anchor: p.anchorTime, phaseMs: +(phase(p) * 1000).toFixed(2) }), await page.locator('.status').textContent());
ok('auto: bpm 120', Math.abs(p.bpm - 120) < 0.6);
ok('auto: recording synced to video (≈1.37s)', Math.abs((p.recAt ?? 0) - (p.clips?.[0]?.start ?? 0) - 1.37) < 0.03);
ok('auto: recording start sits on a beat (≤1ms)', phase(p) <= 0.001);
// 녹음본을 손으로 살짝 어긋나게 한 뒤 [자동 맞춤]
await page.evaluate(() => { const t = window.__pveTransport; });
await page.locator('button:has-text("자동 맞춤")').first().click(); await page.waitForTimeout(600);
p = await P();
ok('자동 맞춤: recording start still on a beat', phase(p) <= 0.001);
// 타임라인에서 녹음본 끌기
await page.click('.tl-zoom >> text=전체 보기').catch(() => {}); await page.waitForTimeout(200);
const tl = await page.locator('.tl-canvas canvas').boundingBox();
const end = await page.evaluate(() => { const [m, s] = document.querySelector('.now-t').nextElementSibling.textContent.replace('/', '').trim().split(':'); return +m * 60 + +s; });
const pps = (tl.width - 2) / (end * 1.02), X = t => tl.x + (t + end * 0.01) * pps;
const REC_Y = tl.y + 30 + 188 + 25;
const drag = async (dx, mods = []) => { p = await P(); const x0 = X(p.recAt + 5); for (const m of mods) await page.keyboard.down(m); await page.mouse.move(x0, REC_Y); await page.mouse.down(); await page.mouse.move(x0 + dx, REC_Y, { steps: 6 }); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(300); return P(); };
ok('magnet button on by default', /켬/.test(await page.locator('.tl-head button:has-text("박에 붙이기")').textContent()));
const a0 = (await P()).anchorTime;
p = await drag(37);
console.log('magnet drag recAt', p.recAt, 'phase ms', (phase(p) * 1000).toFixed(2));
ok('magnet on: dragged recording lands on the grid', phase(p) <= 0.001 && Math.abs(p.anchorTime - a0) < 1e-6);
await page.click('.tl-head button:has-text("박에 붙이기")'); await page.waitForTimeout(200);
ok('toggle → 끔', /끔/.test(await page.locator('.tl-head button:has-text("박에 붙이기")').textContent()));
p = await drag(23);
console.log('free drag recAt', p.recAt, 'phase ms', (phase(p) * 1000).toFixed(2));
ok('magnet off: free position (off the grid)', phase(p) > 0.005);
const r1 = p.recAt;
p = await drag(23, ['Shift']);
ok('magnet off + Shift: finer move (≈⅕)', Math.abs((p.recAt - r1) - 23 / pps * 0.2) < 0.02);
// 미세 조정 버튼 (녹음본을 고른 상태)
const r2 = p.recAt;
await page.click('.tl-nudge >> text=+10ms'); await page.waitForTimeout(150);
await page.click('.tl-nudge >> text=+1'); await page.waitForTimeout(150);
p = await P();
ok('nudge +10ms +1ms', Math.abs(p.recAt - r2 - 0.011) < 1e-6);
await page.click('.tl-nudge >> text=박에 맞추기'); await page.waitForTimeout(200);
p = await P();
ok('박에 맞추기 puts the recording back on a beat', phase(p) <= 0.001);
// 끔 상태는 기억됨
await page.reload(); await page.waitForTimeout(800);
ok('magnet off is remembered', /끔/.test(await page.locator('.tl-head button:has-text("박에 붙이기")').textContent()));
console.log(logs.join('\n')); await browser.close();
