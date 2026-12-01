// 손 따라가기를 쓴 뒤에도 클라우드 저장이 되는지 (가짜 Firebase는 진짜처럼 '배열 안의 배열'을 거부함)
// 먼저: node build.mjs, 저장소 폴더에서 python3 -m http.server 8765
// 사용법: node test/followsave.mjs 영상.mp4
import { chromium } from 'playwright-core';
const [V] = process.argv.slice(2);
const NM = new URL('../node_modules', import.meta.url).pathname;
const map = { 'react.production.min.js': NM + '/react/umd/react.production.min.js', 'react-dom.production.min.js': NM + '/react-dom/umd/react-dom.production.min.js', 'pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js', 'firebase-app-compat.js': new URL('./fake-firebase.js', import.meta.url).pathname };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.route('**/*', r => {
  const u = r.request().url(); const f = Object.keys(map).find(k => u.endsWith('/' + k));
  if (f) return r.fulfill({ path: map[f], contentType: 'application/javascript' });
  if (u.includes('firebase-') && u.endsWith('compat.js')) return r.fulfill({ body: '', contentType: 'application/javascript' });
  if (u.endsWith('/config.js')) return r.fulfill({ body: 'window.FIREBASE_CONFIG={apiKey:"t",projectId:"t",storageBucket:"t.firebasestorage.app"};window.APP_ADMINS=["*"];', contentType: 'application/javascript' });
  if (u.includes('fonts.g') || u.includes('jsdelivr')) return r.abort();
  return r.continue();
});
const page = await ctx.newPage();
const logs = []; page.on('pageerror', e => logs.push('PAGEERROR ' + e.message)); page.on('console', m => { if (m.type() === 'error' || /저장|Nested/.test(m.text())) logs.push('CONSOLE ' + m.text().slice(0, 200)); });
await page.addInitScript(() => { window.__pveHandStub = t => [{ x: 0.3 + (t > 3 ? 0.4 : 0), y: 0.45 }, { x: 0.55, y: 0.62 }]; });
await page.goto(process.env.URL || 'http://localhost:8765/deploy/video-editor/index.html');
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
await page.evaluate(() => { localStorage.clear(); }); await page.reload();
await page.evaluate(() => { window.__FAKE_LOGIN = { uid: 'u1', email: 'osp2ow@gmail.com', displayName: '오세혁', emailVerified: true }; });
await page.click('.btn.google'); await page.waitForSelector('.cloudbar');
await page.setInputFiles('#f-video', V);
await page.waitForFunction(() => /자동 감지|분석 완료|읽지 못했/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 60000 });
await page.waitForTimeout(2500);
const docs = () => page.evaluate(() => Object.values(window.__fakeDump().projects || {}));
ok('project saved before using hand follow', (await docs()).length === 1);
await page.click('text=이 영상에서 손 찾기');
for (let i = 0; i < 60; i++) { await page.waitForTimeout(1000); if (!(await page.locator('.follow-box').textContent()).includes('손 찾는 중')) break; }
await page.locator('#follow-zoom').fill('1');   // 설정도 하나 바꿈
await page.waitForTimeout(500);
await page.click('.cloudbar >> button:has-text("저장")').catch(() => {});
await page.waitForTimeout(3000);
const d = (await docs())[0];
const f = d?.project?.follow?.main;
console.log('saved follow:', f ? JSON.stringify({ on: f.on, zoom: f.zoom, ta: f.ta?.length, tb: f.tb?.length, tr: !!f.tr }) : 'none');
ok('cloud save works after hand follow (follow stored)', !!f && f.ta?.length > 10 && f.tb?.length > 10 && !f.tr);
ok('latest setting saved', f?.zoom === 1);
ok('status does not show a save failure', !/저장 실패|저장하지 못/.test(await page.locator('.cloudbar').textContent() + await page.locator('.status').textContent()));
// 다시 열면 손 따라가기 그대로
await page.reload(); await page.waitForSelector('.cloudbar');
await page.click('.cloudbar >> text=프로젝트'); await page.click('.pj-list li >> text=열기');
await page.waitForTimeout(3000);
const f2 = await page.evaluate(() => window.__pveTransport.getProject().follow?.main);
ok('reopened project keeps hand follow', !!f2 && f2.on && f2.ta?.length > 10);
console.log(logs.slice(0, 8).join('\n')); await browser.close();
