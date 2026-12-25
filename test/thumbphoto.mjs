// 영상 없이 사진만으로 썸네일: 버튼이 켜져 있는지 → 안내 → 사진 올리면 배경 → 로고는 위에 얹기 → 끌어다 놓기 → PNG 저장
import { chromium } from 'playwright-core';
import { readFileSync } from 'fs';
const [PHOTO, LOGO] = process.argv.slice(2);
const NM = new URL('../node_modules', import.meta.url).pathname;
const map = { 'react.production.min.js': NM + '/react/umd/react.production.min.js', 'react-dom.production.min.js': NM + '/react-dom/umd/react-dom.production.min.js', 'pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js' };
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const logs = []; page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
await page.route('**/*', r => { const u = r.request().url(); const f = Object.keys(map).find(k => u.endsWith('/' + k)); if (f) return r.fulfill({ path: map[f], contentType: 'application/javascript' }); if (u.startsWith('file:')) return r.continue(); return r.abort(); });
await page.goto('file://' + new URL('../dist/index.html', import.meta.url).pathname);
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
await page.waitForSelector('.thumb-btn');
ok('썸네일 button enabled without video', await page.locator('.thumb-btn').isEnabled());
await page.click('.thumb-btn');
await page.waitForSelector('.thumb-modal canvas');
ok('scene slider hidden (no video)', await page.locator('#th-t').count() === 0);
ok('사진 올리기 button shown', await page.locator('#th-photo').isVisible());
// 캔버스 픽셀 읽기 (첫 번째 비율)
const px = (fx, fy) => page.evaluate(([fx, fy]) => { const c = document.querySelector('.thumb-modal canvas'); const d = c.getContext('2d').getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data; return [d[0], d[1], d[2]]; }, [fx, fy]);
await page.waitForTimeout(200);
console.log('empty center', await px(0.5, 0.3));
await page.screenshot({ path: 'test/x_thumbphoto_empty.png' });
await page.setInputFiles('#th-img', PHOTO);
await page.waitForTimeout(500);
const L = await px(0.2, 0.3), R = await px(0.8, 0.3);
console.log('after photo L', L, 'R', R);
ok('photo fills as background (left red, right blue)', L[0] > 150 && L[2] < 90 && R[2] > 150 && R[0] < 90);
ok('bg checkbox on for first photo', await page.locator('.thumb-imgs input[type=checkbox]').isChecked());
// 로고는 끌어다 놓기로 → 위에 얹힘 (배경 아님)
await page.evaluate(async b64 => {
  const bin = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
  const f = new File([bin], 'logo.png', { type: 'image/png' });
  const dt = new DataTransfer(); dt.items.add(f);
  const el = document.querySelector('.thumb-view');
  el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, readFileSync(LOGO).toString('base64'));
await page.waitForTimeout(500);
ok('dropped logo added as 2nd image', await page.locator('.thumb-imgs li').count() === 2);
const C = await px(0.5, 0.42);
console.log('logo spot', C);
ok('logo sits on top (green at its spot)', C[1] > 150 && C[0] < 100);
ok('drop did not go to the editor as a sheet', !(await page.locator('.status').textContent().catch(() => '')).includes('악보'));
await page.fill('#th-title-in', '사진 썸네일 테스트');
await page.waitForTimeout(300);
await page.screenshot({ path: 'test/x_thumbphoto.png' });
await page.evaluate(() => { delete window.showSaveFilePicker; delete window.showDirectoryPicker; });
const dlP = page.waitForEvent('download', { timeout: 15000 });
await page.click('.thumb-modal .btn.accent.wide');
const dl = await dlP; const out = '/home/claude/work/th/' + dl.suggestedFilename(); await dl.saveAs(out);
console.log('saved', dl.suggestedFilename(), out);

// 바꾸기: 배경 사진을 로고 그림으로 → 자리·배경 설정 그대로, 그림만 바뀜
await page.locator('.thumb-imgs li').first().click();
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.thumb-imgs li').first().locator('.img-swap').click()]);
await fc.setFiles(LOGO); await page.waitForTimeout(400);
const names = await page.locator('.thumb-imgs li .ell').allTextContents();
console.log('names after swap', names);
ok('바꾸기: first item now logo.png and still 배경', names[0] === 'logo.png' && await page.locator('.thumb-imgs li').first().locator('.chip').count() === 1);
ok('바꾸기: still 2 images', await page.locator('.thumb-imgs li').count() === 2);
// 미리보기 빈 곳을 누르면 배경 사진이 골라지고 → Delete 키로 빼기
const cv = page.locator('.thumb-modal canvas').first(); const bb = await cv.boundingBox();
await page.mouse.click(bb.x + bb.width * 0.15, bb.y + bb.height * 0.85);
ok('clicking background selects bg photo', await page.locator('.thumb-imgs li.on .chip').count() === 1);
await page.keyboard.press('Delete'); await page.waitForTimeout(200);
ok('Delete key removed it (1 left)', await page.locator('.thumb-imgs li').count() === 1);
ok('remaining photo became 배경', await page.locator('.thumb-imgs li .chip').count() === 1);
await page.locator('.img-del').first().click(); await page.waitForTimeout(200);
ok('✕ 빼기 removes the last one', await page.locator('.thumb-imgs li').count() === 0);
// 처음 설정으로: 한 번 더 묻고, 되돌리기
await page.click('.thumb-modal .seg button:has-text("4:5")');   // 비율 2개
await page.fill('#th-sub', 'Drum Cover · 테스트');
await page.click('text=이 설정을 기본값으로');
await page.click('#th-reset');
ok('reset asks first', await page.locator('#th-reset-yes').isVisible());
await page.click('#th-reset-yes'); await page.waitForTimeout(200);
ok('reset cleared 부제', (await page.inputValue('#th-sub')) === '');
await page.click('#th-undo'); await page.waitForTimeout(200);
ok('되돌리기 restores 부제 and saved default', (await page.inputValue('#th-sub')) === 'Drum Cover · 테스트' && (await page.evaluate(() => localStorage.getItem('pve.thumbDefaults') || '')).includes('테스트'));
await page.screenshot({ path: 'test/x_thumbphoto2.png' });
console.log(logs.join('\n'));
await browser.close();
