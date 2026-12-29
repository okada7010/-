// 画面の確認（ビルドした index.html を、ブラウザで動かす）。実行： npm run build のあと node test/e2e.mjs [スクリーンショットの保存先]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(join(execSync('npm root -g').toString().trim(), 'x.js'));
const { chromium } = require('playwright');

const shots = process.argv[2], url = new URL('../index.html', import.meta.url).href, dir = mkdtempSync(join(tmpdir(), 'kudo-'));
const browser = await chromium.launch(), errors = [];
const open = async (opt = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true, ...opt }), page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); page.on('request', r => /^https?:/.test(r.url()) && errors.push(`外への通信 ${r.url()}`));
  await page.goto(url);
  return page;
};
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const go = (page, k) => page.click(`#tabs [data-tab=${k}]`);
const menu = async (page, a) => { await page.click('#menuBtn'); await page.click(`[data-act=${a}]`); };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const st = (page, id) => page.textContent(`[data-id="${id}"] .lamp`);
let n = 0;
const step = async (name, f) => { await f(); n++; console.log(`ok ${name}`); };

// PC・スマホ・暗い画面は、互いに関わらないので、同時に動かす
const pc = async () => {
const page = await open();
await step('はじめに → 新しい案件は「部品」だけで始まり、OK は 0', async () => {
  assert.match(await page.textContent('#view'), /写して、直して、確かめる/); await shot(page, 'pc_0welcome');
  await page.click('[data-act=start]');
  assert.equal(await page.textContent('[data-st=ok] b'), '0'); assert.ok(await page.isChecked('[data-use=p]')); assert.ok(!await page.isChecked('[data-use=b]'));
});
await step('名前を入れると、メニューとカードも変わる', async () => {
  await page.fill('[data-k="info.name"]', '<b>試験</b>');
  assert.equal(await page.textContent('#siteName'), '<b>試験</b>'); assert.equal(await page.textContent('.plate h1'), '<b>試験</b>');
});
await step('入力で判定が変わる（全角の数字も）。元に戻す・やり直す', async () => {
  await go(page, 'b');
  assert.equal(await st(page, 'b.sf'), '未確認'); assert.ok(await page.isVisible('.offbar'));
  for (const [k, v] of [['P', '０．７５'], ['nm', '1,730'], ['i', '30'], ['z1', '12'], ['z2', '17']]) await page.fill(`[data-k="b.${k}"]`, v);
  await page.selectOption('[data-k="b.size"]', '80');
  assert.equal(await st(page, 'b.sf'), 'OK'); assert.match(await page.textContent('[data-id="b.sf"] .vl'), /18\.77/); assert.equal(await page.locator('.offbar').count(), 0); assert.ok(await page.isVisible('#tabs [data-tab=b] .mark'));
  await page.selectOption('[data-k="b.size"]', '25'); assert.equal(await st(page, 'b.sf'), 'NG');
  await page.keyboard.press('Control+z'); assert.equal(await st(page, 'b.sf'), 'OK');
  await page.keyboard.press('Control+y'); assert.equal(await st(page, 'b.sf'), 'NG'); await page.click('#undoBtn');
  await page.fill('[data-k="b.i"]', '0'); assert.equal(await st(page, 'b.sf'), '入力の誤り'); await page.fill('[data-k="b.i"]', '30');
});
const saved = page => page.waitForFunction(() => new Promise(res => { const q = indexedDB.open('kudobu-kentou', 1); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('store'); g.onsuccess = () => { q.result.close(); res(g.result?.projects[0]?.b.i === 30); }; }; }));
await step('読み込み直しても残る（5回）', async () => { await saved(page); for (let i = 0; i < 5; i++) { await page.reload(); await page.waitForSelector('.plate'); } await go(page, 'b'); assert.equal(await page.inputValue('[data-k="b.P"]'), '0.75'); });
await step('保存したファイルを開くと、別の案件として足される。壊れたファイルは断る', async () => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]), f = join(dir, 'a.json');
  await d.saveAs(f); assert.match(d.suggestedFilename(), /^駆動部検討_.*\d{4}年\d{2}月\d{2}日\.json$/);
  const pick = async file => { const [c] = await Promise.all([page.waitForEvent('filechooser'), menu(page, 'open')]); await c.setFiles(file); };
  await pick(f); await page.waitForSelector('#swap'); assert.equal(await page.locator('#swap option').count(), 2);
  writeFileSync(join(dir, 'b.json'), '{"x":'); await pick(join(dir, 'b.json')); await page.waitForSelector('.toast.err'); assert.equal(await page.locator('#swap option').count(), 2);
});
await step('削除と、元に戻す', async () => {
  await menu(page, 'del'); await page.click('.dlg button.danger'); assert.equal(await page.locator('#swap').count(), 0);
  await page.click('.toast button'); assert.equal(await page.locator('#swap option').count(), 2);
});
await step('サンプル：各画面', async () => {
  await menu(page, 'sample'); await go(page, 'home');
  assert.equal(await page.textContent('[data-st=ng] b'), '6'); await shot(page, 'pc_1home');
  for (const k of ['p', 'c', 'b', 'a', 'report', 'help']) { await go(page, k); assert.ok(await wide(page) <= 0, k); await shot(page, `pc_2${k}`); }
});
await step('取り合い：直すと判定が変わる。候補を足す・消す。取付方式の違い', async () => {
  await go(page, 'c');
  const cell = page.locator('td:has([data-k="c.0.H"])'); assert.match(await cell.textContent(), /要改造.*ライナー/);
  await page.fill('[data-k="c.0.H"]', '110'); assert.match(await cell.textContent(), /OK/);
  await page.click('[data-act=addCand]'); assert.equal(await page.locator('th.cd').count(), 3); assert.ok(await page.isDisabled('[data-act=addCand]'));
  await page.selectOption('[data-k="c.cmount.0"]', 'flange'); assert.match(await page.textContent('th.cd >> nth=0'), /取付方式が違う/);
  await page.click('[data-act=delCand2]'); assert.equal(await page.locator('th.cd').count(), 2);
});
await step('図：入れた値で変わり、寸法を押すと欄に移る。入力中の欄に合わせて図が替わる', async () => {
  await go(page, 'b'); const links = () => page.getAttribute('.dwg .chain', 'd'), a = await links();
  await page.fill('[data-k="b.z2"]', '30'); assert.notEqual(await links(), a); await page.fill('[data-k="b.z2"]', ''); assert.match(await page.textContent('[data-f="b.z2"]'), /？/);
  await page.click('[data-f="b.C"] .hit'); assert.equal(await page.evaluate(() => document.activeElement.dataset.k), 'b.C');
  await page.focus('[data-k="b.sL"]'); assert.ok(await page.isVisible('[aria-label="軸の図"]')); await shot(page, 'pc_3shaft');
  for (const k of ['c', 'b', 'a']) { await go(page, k); assert.ok(!/NaN|undefined|Infinity/.test(await page.innerHTML('.fig .sheet')), k); }
});
await step('使わない機能は、数えない・計算書に出ない', async () => {
  await go(page, 'home'); await page.uncheck('[data-use=a]'); assert.ok(await page.isHidden('#tabs [data-tab=a] .mark'));
  await go(page, 'report'); assert.ok(!/ホイールベース/.test(await page.textContent('.paper'))); await page.click('#undoBtn'); assert.match(await page.textContent('.paper'), /ホイールベース/);
});
await step('計算書の印刷（PDF）', async () => {
  await page.evaluate(() => { window.print = () => {}; }); await page.click('[data-act=print]');
  const pdf = await page.pdf({ preferCSSPageSize: true, path: shots ? join(shots, 'report.pdf') : undefined }); assert.ok(pdf.length > 20000);
});
await step('別のタブの変更に合わせる', async () => {
  const p2 = await page.context().newPage(); await p2.goto(url); await p2.fill('[data-k="info.machine"]', '別タブ号機');
  await go(page, 'home'); await page.waitForFunction(() => document.querySelector('[data-k="info.machine"]').value === '別タブ号機'); await p2.close();
});
};
const phone = async () => {
await step('スマホの幅で、横にはみ出さない', async () => {
  const sp = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await sp.click('[data-act=startSample]');
  for (const k of ['home', 'p', 'c', 'b', 'a', 'report', 'help']) { await go(sp, k); assert.ok(await wide(sp) <= 0, k); await shot(sp, `sp_${k}`); }
  await sp.click('#menuBtn'); assert.ok(await sp.isVisible('[data-act=open]')); await sp.tap('.plate, .panel'); assert.ok(!await sp.isVisible('[data-act=open]')); await sp.click('#menuBtn');
  for (const m of ['flange', 'hollow']) { await sp.keyboard.press('Escape'); await go(sp, 'c'); await sp.selectOption('[data-k="c.mount"]', m); await sp.selectOption('[data-k="c.cmount.0"]', m); if (shots) await sp.locator('.fig').screenshot({ path: join(shots, `fit_${m}.png`) }); };
});
};
const night = () => step('暗い画面', async () => { const d = await open({ colorScheme: 'dark' }); await d.click('[data-act=startSample]'); await shot(d, 'dark_home'); await go(d, 'a'); await shot(d, 'dark_a'); await go(d, 'p'); await shot(d, 'dark_p'); });
// 部品：採寸・比較・なぞり
const parts = async () => {
const page = await open(), K = (w, k) => `[data-k="p.${w}.${k}"]`, val = (w, k) => page.inputValue(K(w, k));
// なぞりの図の上の点（図の座標）を押す
const xy = q => page.evaluate(([x, y]) => { const s = document.querySelector('.tb'), p = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [p.x, p.y]; }, q);
const tap = async (...l) => { for (const q of l) await page.mouse.click(...await xy(q)); };
const near = (a, b, t) => assert.ok(Math.abs(+a - b) <= t, `${a} ≒ ${b}`);
const load = async f => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=openTrace]')]); await c.setFiles(f); };
const png = async (name, w, h, draw) => { const u = await page.evaluate(([w, h, d]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 3; for (const p of d) { g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.stroke(); } return c.toDataURL(); }, [w, h, draw]); const f = join(dir, name); writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); return f; };
await page.click('[data-act=start]'); await go(page, 'p');
await step('部品：荷重なしでも、既設との比較が出る。荷重を入れると強度が出る', async () => {
  await page.click('[data-add=plate]'); assert.match(await page.textContent('.meters'), /未確認/);
  for (const [k, v] of [['t', '9'], ['B', '100'], ['e', '120'], ['hn', '0']]) await page.fill(K('old', k), v);
  await page.fill(K('neu', 't'), '18'); assert.equal(await st(page, await page.getAttribute('.meters [data-id$=".xz"]', 'data-id')), 'OK'); assert.match(await page.textContent('.meters [data-id$=".xz"] .vl'), /^4/);
  assert.equal(await page.textContent(`tr:has(${K('neu', 't')}) .df`), '＋9');
  await page.fill(K('neu', 't'), '6'); assert.match(await page.textContent('.meters [data-id$=".xz"]'), /注意/);
  await page.fill(K('neu', 't'), ''); await page.fill(K('load', 'W'), '１．０'); assert.match(await page.textContent('.meters [data-id$=".sf"] .vl'), /\d/); assert.equal(await page.locator('.meters .was').count() > 0, false);
});
const shaftImg = await png('shaft.png', 1000, 600, [[[100, 260], [300, 260], [300, 340], [100, 340]], [[300, 240], [700, 240], [700, 360], [300, 360]]]);
await step('写真：縮尺を合わせて2点を押すと、寸法が入り、次の欄へ進む。点を動かすと直る。元に戻せる', async () => {
  await page.click('[data-add=shaft]'); await page.click('[data-face=trace]'); await load(shaftImg); await page.waitForSelector('.tb image');
  await tap([100, 500], [600, 500]); await page.fill('[data-ask=L]', '250'); await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('[data-act=target]'), 'd1');
  await tap([200, 260], [200, 340]); near(await val('old', 'd1'), 40, .5); assert.notEqual(await page.inputValue('[data-act=target]'), 'd1'); assert.ok(await page.isVisible(`tr:has(${K('old', 'd1')}) .src`));
  await page.selectOption('[data-act=target]', 'd2'); await tap([500, 240], [500, 360]); near(await val('old', 'd2'), 60, .5); await shot(page, 'trace_img');
  const a = await xy([500, 360]), b = await xy([500, 400]); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await page.mouse.move(...b); await page.mouse.up(); near(await val('old', 'd2'), 80, .7);
  await page.click('#undoBtn'); near(await val('old', 'd2'), 60, .5);
  await page.fill(K('old', 'd2'), '61'); assert.ok(await page.isHidden(`tr:has(${K('old', 'd2')}) .src`));
});
await step('斜めの写真：四角の4点で傾きを直す', async () => {
  // 200×100 mm の板を斜めから見た形。まん中の縦の線は、100 mm
  const P = [[200, 150], [800, 220], [800, 420], [200, 500]]; await page.click('[data-add=plate]'); await page.click('[data-face=trace]'); await load(await png('tilt.png', 1000, 600, [P])); await page.waitForSelector('.tb image');
  await page.click('[data-tool=cal4]'); await tap(...P); await page.fill('[data-ask=W]', '200'); await page.fill('[data-ask=H]', '100'); await page.keyboard.press('Enter');
  await page.selectOption('[data-act=target]', 'B'); const m = 400; await tap([m, 150 + 70 * (m - 200) / 600], [m, 500 - 80 * (m - 200) / 600]); near(await val('old', 'B'), 100, 1); await shot(page, 'trace_tilt');
});
await step('DXF：縮尺は図面のまま。端に吸い付き、円は1回押すだけ', async () => {
  const f = join(dir, 'a.dxf'), ent = (t, o) => ['0', t, ...o.flat()], E = [...ent('LINE', [[10, 0], [20, 0], [11, 300], [21, 0]]), ...ent('LINE', [[10, 300], [20, 0], [11, 300], [21, 120]]), ...ent('CIRCLE', [[10, 100], [20, 60], [40, 22.5]])];
  writeFileSync(f, ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...E, '0', 'ENDSEC', '0', 'EOF'].join('\n'));
  await page.click('[data-add=shaft]'); await page.click('[data-face=trace]'); await load(f); await page.waitForSelector('.tb .dx');
  await page.click('[data-tool=cir]'); const [x0, y0] = await page.evaluate(() => { const b = document.querySelector('.tb .dx').getBBox(); return [b.x, b.y]; }); await tap([x0 + 122.5, y0 + 60]); assert.equal(await val('old', 'd1'), '45');
  await page.selectOption('[data-act=target]', 'l1'); await tap([x0 + 1.5, y0 + 121], [x0 + 298.6, y0 + 118.8]); assert.equal(await val('old', 'l1'), '300'); await shot(page, 'trace_dxf');
  writeFileSync(join(dir, 'x.dwg'), 'AC1032'); await load(join(dir, 'x.dwg')).catch(() => {}); assert.match(await page.textContent('.toast.err'), /DWG/);
});
await step('保存したファイルに画像も入り、別のブラウザで開ける', async () => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]), f = join(dir, 'p.json'); await d.saveAs(f); assert.equal(Object.keys(JSON.parse(readFileSync(f, 'utf8')).images).length, 3);
  const q = await open(); const [c] = await Promise.all([q.waitForEvent('filechooser'), q.click('[data-act=startOpen]')]); await c.setFiles(f); await go(q, 'p'); await q.click('.parts button >> nth=1'); await q.click('[data-face=trace]'); await q.waitForSelector('.tb image'); near(await q.inputValue(K('old', 'd1')), 40, .5); await q.click('.parts button >> nth=0'); await q.fill(K('neu', 't'), '12');
  await go(q, 'report'); assert.match(await q.textContent('.paper'), /曲げの強さ（既設の何倍）1.78 倍/); assert.ok(await q.locator('.paper .dwg').count() >= 4); assert.doesNotMatch(await q.innerHTML('.paper'), /NaN|undefined/);
});
await step('部品を消して、元に戻す。写しを作る', async () => {
  const n = () => page.locator('.parts button').count(), a = await n(); await page.click('[data-act=copyPart]'); assert.equal(await n(), a + 1); await page.click('[data-act=delPart]'); assert.equal(await n(), a); await page.click('#undoBtn'); assert.equal(await n(), a + 1);
});
};
const t0 = Date.now();
await Promise.all([pc(), phone(), night(), parts()]);
await browser.close();
assert.deepEqual(errors, []);
assert.ok(!/undefined|__VER__/.test(readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<title>.*?<\/title>/)[0]));
console.log(`# pass ${n}（${((Date.now() - t0) / 1000).toFixed(0)}秒）　画面のエラー・外への通信 0`);
