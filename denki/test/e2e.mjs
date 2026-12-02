// 画面を実際に操作して確かめる。実行： npm run build && NODE_PATH=$(npm root -g) node test/e2e.mjs [画像の出力先]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || null;
const url = 'file://' + join(here, '..', 'index.html');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('dialog', d => d.accept());
let n = 0;
const shot = async name => { if (out) await page.screenshot({ path: join(out, `${String(++n).padStart(2, '0')}_${name}.png`) }); };
const st = (fn, arg) => page.evaluate(fn, arg);
const ok = msg => console.log('  ok  ' + msg);
const scr = p => page.evaluate(p => window.__denki.view.mmToClient(p[0], p[1]), p);
const clickMm = async (p, opt) => { const s = await scr(p); await page.mouse.move(s.x, s.y); await page.mouse.click(s.x, s.y, opt); };
const cur = () => st(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId); });
const Y = i => 25 + i * 15; // ラダー枠の行の y（core/frame.js と同じ）

await page.goto(url);
await page.waitForFunction(() => window.__denki);

// ---------- 作図の基本 ----------
await page.click('[data-act=new]');
await page.selectOption('#newFrame', 'ladder');
await page.click('#pages [data-act=addSheet]');
assert.equal((await cur()).frame, 'ladder');
await page.fill('#props [data-f=bus0]', 'R1');
await page.press('#props [data-f=bus0]', 'Tab');
await page.fill('#props [data-f=bus1]', 'S1');
await page.press('#props [data-f=bus1]', 'Tab');
await page.waitForFunction(() => window.__denki.S.project.sheets.at(-1).buses[1] === 'S1');
ok('新規 → ラダー枠のページを足し、母線 R1／S1 を付ける');

const place = async (sym, p, tag, keys = []) => {
  await page.click(`#palette .sym[data-sym="${sym}"]`);
  for (const k of keys) await page.keyboard.press(k);
  await clickMm(p);
  await page.keyboard.press('Escape');
  const it = await st(([x, y]) => window.__denki.S.project.sheets.find(s => s.id === window.__denki.S.sheetId).items.find(i => i.t === 'sym' && i.x === x && i.y === y), p);
  assert.ok(it, `${sym} を置けた`);
  await clickMm(p);
  await page.fill('#props [data-f=tag]', tag);
  await page.press('#props [data-f=tag]', 'Tab');
  await page.waitForFunction(([id, tag]) => window.__denki.S.project.sheets.some(s => s.items.some(i => i.id === id && i.tag === tag)), [it.id, tag]);
  await page.keyboard.press('Escape');
  return it;
};
const coil = await place('coil', [150, Y(3)], 'CR3');
const contact = await place('relay_a', [80, Y(3)], 'CR3');
ok('コイル CR3 と接点 CR3 を置き、記号を付ける');

const wire = async pts => {
  await page.keyboard.press('w');
  for (const p of pts) await clickMm(p);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
};
await wire([[32.5, Y(3)], [75, Y(3)]]);
await wire([[85, Y(3)], [145, Y(3)]]);
await wire([[155, Y(3)], [172.5, Y(3)]]);
let s = await cur();
assert.equal(s.items.filter(i => i.t === 'wire').length, 3);
const texts = await page.$$eval('#paper text', els => els.map(e => e.textContent));
assert.ok(texts.includes('2-03'), '接点の上に相手先 2-03');
assert.ok(texts.includes('03'), 'コイルの相手先の枠に 03');
ok('母線から接点・コイルへ配線すると、相手先の番号が付く');
await shot('ladder');

// 回転して置いた接点に配線、線番
await place('relay_a', [250, Y(5)], 'CR3', ['r']);
await wire([[250, Y(5) + 5], [250, Y(5) + 20]]);
await wire([[250, Y(5) + 20], [280, Y(5) + 20]]);
const nets = await st(() => {
  const z = window.__denki;
  const r = z.core.buildNets(z.S.project);
  const sh = z.S.project.sheets.at(-1);
  const sym = sh.items.find(i => i.t === 'sym' && i.x === 250);
  const ws = sh.items.filter(i => i.t === 'wire' && i.pts.some(p => p[0] === 250 || p[0] === 280));
  return { rot: sym.rot, same: ws.every(w => r.nets.find(n => n.id === r.netOf.get(w.id)).items.has(sym.id)), ids: ws.map(w => w.id) };
});
assert.equal(nets.rot, 90);
assert.ok(nets.same, '回転した接点の端子に線がつながる');
await clickMm([250, Y(5) + 12]);
await page.fill('#props [data-f=no]', 'X1');
await page.press('#props [data-f=no]', 'Tab');
await page.check('#props [data-f=showNo]');
const nos = await st(ids => window.__denki.S.project.sheets.at(-1).items.filter(i => ids.includes(i.id)).map(i => i.no), nets.ids);
assert.deepEqual(nos, ['X1', 'X1']);
ok('回転して置いた接点に配線がつながり、線番がネット全体に付く');
await page.keyboard.press('Escape');

// ドラッグで動かすと線が付いてくる
const a = await scr([80, Y(3)]);
await page.mouse.move(a.x, a.y);
await page.mouse.down();
const b = await scr([90, Y(3)]);
await page.mouse.move(b.x, b.y, { steps: 6 });
await page.mouse.up();
s = await cur();
const moved = s.items.find(i => i.id === contact.id);
assert.equal(moved.x, 90);
const w1 = s.items.find(i => i.t === 'wire' && i.pts[0][0] === 32.5);
assert.deepEqual(w1.pts.at(-1), [85, Y(3)]);
ok('部品をドラッグで動かすと、つながる線の端も付いてくる');

await page.keyboard.press('Control+z');
s = await cur();
assert.equal(s.items.find(i => i.id === contact.id).x, 80);
ok('Ctrl+Z で元に戻る');

// 保存 → 開き直し
const dl = page.waitForEvent('download');
await page.click('[data-act=save]');
const saved = JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
assert.equal(saved.app, 'denkicad');
const count = await st(() => window.__denki.S.project.sheets.map(s => s.items.length));
assert.deepEqual(saved.sheets.map(s => s.items.length), count);
await page.waitForTimeout(900);
await page.reload();
await page.waitForFunction(() => window.__denki);
assert.deepEqual(await st(() => window.__denki.S.project.sheets.map(s => s.items.length)), count);
ok('保存し、開き直すと自動保存から続きが開く');
assert.ok(coil.id);

// ---------- 以降の段（Task 10・11）はこの下に追記 ----------
//__MORE__

assert.deepEqual(errors, [], 'コンソールにエラーが出ていない');
ok('コンソールのエラーなし');
await browser.close();
console.log('e2e: すべて確認できました');
