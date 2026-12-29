// 画面を実際に操作して確かめる。実行： npm run build && NODE_PATH=$(npm root -g) node test/e2e.mjs [画像の出力先]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildSample } from '../src/core/sample.js';
import { serializeProject } from '../src/core/model.js';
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
// Ver2.0：「新規」は APT様式の図面一式になったので、Ver1.0 の「新規」と同じ状態（ゾーン枠1ページ）は
// Ver1.0 形式のファイルを「開く」から読ませて作る（以降の確認は Ver1.0 のときのまま）
await page.setInputFiles('#file', { name: '空_Ver1_0.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
  app: 'denkicad', version: 1, info: { name: '無題' }, parts: {}, symbols: {}, seq: 2,
  sheets: [{ id: 's1', seqNo: null, dwgNo: '', title: '', frame: 'zone', scale: 1, buses: [], revisions: [], items: [] }]
})) });
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 1 && window.__denki.S.project.sheets[0].frame === 'zone');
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
// ---------- 図記号の編集画面・機器ボックス・ライブラリ（Task 10） ----------
await page.click('#pages li:last-child');
await page.waitForFunction(() => window.__denki.S.sheetId === window.__denki.S.project.sheets.at(-1).id);
const se = p => page.evaluate(p => window.__denki.symedit.mmToClient(p[0], p[1]), p);
const seClick = async p => { const c = await se(p); await page.mouse.click(c.x, c.y); };
const seTool = t => page.click(`#symEditor [data-st="${t}"]`);
await page.click('[data-act=symedit]');
assert.equal(await page.isVisible('#symEditor'), true);
await seTool('line'); await seClick([-5, 0]); await seClick([-1, 0]);
await seTool('line'); await seClick([1, 0]); await seClick([5, 0]);
await seTool('circle'); await seClick([0, -2]); await seClick([1, -2]);
await seTool('pin'); await seClick([-5, 0]); await seClick([5, 0]);
await page.fill('#seId', 'my_relay');
await page.fill('#seName', '独自リレー接点');
await page.selectOption('#seRole', 'acc');
await page.fill('#sePrefix', 'CR');
await page.click('#symEditor [data-se=save]');
assert.equal(await page.isVisible('#symEditor'), false);
assert.ok(await page.isVisible('#palette .sym[data-sym="my_relay"]'));
const def = await st(() => window.__denki.S.lib.symbols.my_relay);
assert.equal(def.shapes.length, 3);
assert.deepEqual(def.pins.map(q => [q.name, q.x, q.y]), [['1', -5, 0], ['2', 5, 0]]);
ok('図記号の編集画面で線・円・端子を描いて登録すると、一覧に出る');
const mine = await place('my_relay', [300, Y(8)], 'CR3');
await wire([[295, Y(8)], [270, Y(8)]]);
assert.ok(await st(id => { const z = window.__denki; const r = z.core.buildNets(z.S.project); return r.nets.some(n => n.items.has(id) && [...n.items].some(i => i !== id)); }, mine.id), '独自図記号の端子に配線がつながる');
ok('独自図記号を置いて配線できる');

// 登録した独自図記号を開き直して直す（版が上がる）
await page.click('[data-act=symedit]');
await page.selectOption('#seCopy', 'edit:my_relay');
assert.equal(await page.inputValue('#seId'), 'my_relay');
await seTool('line'); await seClick([0, -3]); await seClick([0, -1]);
await page.click('#symEditor [data-se=save]');
await page.waitForFunction(() => window.__denki.S.lib.symbols.my_relay.version === 2);
assert.equal(await st(() => window.__denki.S.project.symbols.my_relay.version), 2, '図面の写しも新しい版');
ok('登録した独自図記号を開き直して直すと、版が上がる');

await page.click('[data-act=symedit]');
await seTool('line'); await seClick([-5, 0]); await seClick([5, 0]);
await seTool('pin'); await seClick([-5, 0]); await seClick([5, 0]);
await page.fill('#symEditor [data-pin="1"]', '1');
await page.fill('#seId', 'dup_pin');
await page.click('#symEditor [data-se=save]');
assert.match(await page.textContent('#seErr'), /端子名/);
assert.equal(await page.isVisible('#symEditor'), true);
await page.click('#symEditor [data-se=close]');
ok('端子名が重なると保存できず、エラー文が出る');

await page.click('[data-act=boxedit]');
await page.fill('#dlgBody [data-k=id]', 'inv_test');
await page.fill('#dlgBody [data-k=name]', 'インバータ');
await page.fill('#dlgBody [data-k=left]', 'R\nS\nT');
await page.fill('#dlgBody [data-k=right]', 'U\nV\nW');
await page.click('#dlgFoot button.primary');
await page.waitForSelector('#palette .sym[data-sym="inv_test"]');
const box = await place('inv_test', [300, Y(12)], 'INV1');
const rPin = await st(id => { const z = window.__denki; const sh = z.S.project.sheets.at(-1); const it = sh.items.find(i => i.id === id); const d = z.S.project.symbols[it.sym]; const p = d.pins.find(q => q.name === 'R'); return [it.x + p.x, it.y + p.y]; }, box.id);
await wire([rPin, [rPin[0] - 20, rPin[1]]]);
assert.ok(await st(id => { const z = window.__denki; return z.core.buildNets(z.S.project).nets.some(n => n.pins.some(q => q.itemId === id && q.pin === 'R')); }, box.id));
ok('機器ボックス（左 R S T、右 U V W）を作って置き、端子に配線できる');

// 部品を共通部品として登録
await clickMm([300, Y(12)]);
await page.click('#props [data-pa=regPart]');
await page.fill('#dlgBody [data-k=id]', 'inv_a1000');
await page.fill('#dlgBody [data-k=name]', 'インバータ A1000');
await page.click('#dlgFoot button.primary');
await page.waitForSelector('#palette .sym[data-part="inv_a1000"]');
await page.keyboard.press('Escape');
ok('置いた部品を共通部品として登録できる');

// ライブラリを書き出し、ライブラリのない状態で図面一式を開いても同じ形
const dlLib = page.waitForEvent('download');
await page.click('[data-act=libSave]');
const libJson = JSON.parse(readFileSync(await (await dlLib).path(), 'utf8'));
assert.ok(libJson.symbols.my_relay && libJson.symbols.inv_test && libJson.parts.inv_a1000);
const dlP = page.waitForEvent('download');
await page.click('[data-act=save]');
const projPath = await (await dlP).path();
const shapesBefore = await page.$$eval(`#paper [data-id="${mine.id}"]`, els => els.length);
await st(() => new Promise(res => { const rq = indexedDB.open('denki-cad'); rq.onsuccess = () => { const t = rq.result.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = () => { rq.result.close(); res(); }; }; }));
await page.reload();
await page.waitForFunction(() => window.__denki);
assert.equal(await st(() => Object.keys(window.__denki.S.lib.symbols).length), 0, 'ライブラリは空');
const libPath = await (await dlLib).path();
await page.setInputFiles('#file', projPath);
await page.waitForFunction(() => window.__denki.S.project.sheets.length >= 2);
await page.click('#pages li:last-child');
const shapesAfter = await page.$$eval(`#paper [data-id="${mine.id}"]`, els => els.length);
assert.equal(shapesAfter, shapesBefore);
assert.ok(!(await page.$$eval('#paper text', els => els.some(e => e.textContent.startsWith('？')))), '図記号が見つからない表示がない');
ok('ライブラリのない状態で図面一式を開いても、独自図記号が同じ形で出る');

// ライブラリを読み込んでも、手元だけの図記号は消えない
await page.click('[data-act=boxedit]');
await page.fill('#dlgBody [data-k=id]', 'local_box');
await page.fill('#dlgBody [data-k=left]', 'A');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => window.__denki.S.lib.symbols.local_box);
await page.setInputFiles('#libFile', libPath);
await page.waitForFunction(() => window.__denki.S.lib.symbols.my_relay);
assert.ok(await st(() => !!window.__denki.S.lib.symbols.local_box), '手元の図記号が残る');
ok('ライブラリを読み込んでも、手元だけの図記号は消えない');
await shot('custom');

// ---------- サンプル・出力（Task 11） ----------
// Ver2.0：「サンプル」ボタンは APT様式になったので、旧サンプルは Ver1.0 形式のファイルを「開く」から読ませる（互換の確認を兼ねる）
const v1 = JSON.parse(serializeProject(buildSample()));
v1.version = 1; delete v1.spec; delete v1.specNote; delete v1.bom; delete v1.info.dwgNo; delete v1.info.qty;
for (const s of v1.sheets) delete s.code;
await page.setInputFiles('#file', { name: '旧サンプル_Ver1_0.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) });
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 4 && window.__denki.S.project.info.name === 'サンプル_昇降インバータ更新');
assert.match(await page.textContent('#toast'), /開きました$/, '読めなかったものがない');
assert.deepEqual(await page.$$eval('#pages .list li .no', els => els.map(e => e.textContent)), ['1', '2', '3', '4']);
await page.click('#pages li:first-child');
const cover = await page.$$eval('#paper text', els => els.map(e => e.textContent));
for (const v of ['目次', '電源回路', '昇降モータ回路', '制御回路']) assert.ok(cover.includes(v), v);
assert.ok(cover.includes('REVISION') && !cover.includes('電気制御図面'), 'Ver1.0 のファイルは旧様式の図枠のまま');
assert.equal(await page.isHidden('#btnWarn'), true, 'サンプルに要確認がない');
ok('サンプルが開き、表紙の目次に3ページが並ぶ');
await shot('cover');
for (const i of [2, 3, 4]) { await page.click(`#pages li:nth-child(${i})`); await page.waitForTimeout(100); await shot('sample' + i); }

const dlD = page.waitForEvent('download');
await page.click('[data-act=dxf]');
await page.click('#dlgFoot button.primary');
const dxfA = readFileSync(await (await dlD).path());
assert.ok(dxfA.toString('latin1').includes('ENTITIES'));
assert.ok(dxfA.every(b => b < 0x80), 'AutoCAD 向けは ASCII だけ');
const dlJ = page.waitForEvent('download');
await page.click('[data-act=dxf]');
await page.check('#dlgBody [name=dxfTarget][value=jwcad]');
await page.click('#dlgFoot button.primary');
const dxfJ = readFileSync(await (await dlJ).path());
assert.ok(new TextDecoder('shift_jis').decode(dxfJ).includes('昇降モータ 15kW'), 'Jw_cad 向けは Shift_JIS で日本語が戻る');
ok('DXF（AutoCAD 向け・Jw_cad 向け）を書き出せる');

await page.click('[data-act=bom]');
assert.match(await page.textContent('#dlgBody'), /MY2N/);
const dlB = page.waitForEvent('download');
await page.click('#dlgFoot button:has-text("CSV")');
const csvB = readFileSync(await (await dlB).path(), 'utf8');
assert.equal(csvB.charCodeAt(0), 0xFEFF);
assert.match(csvB, /記号,品名,型式,メーカー,数量,ページ/);
await page.click('#dlgFoot button.primary');
ok('部品表を表で見て、CSV（BOM 付き）で保存できる');

await st(() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; });
await page.click('[data-act=print]');
await page.uncheck('#dlgBody [data-sheet]:first-of-type');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => window.__printed === 1);
assert.equal(await page.$$eval('#printArea .pg svg', els => els.length), 3);
ok('印刷用に、選んだページ数の A3 の SVG ができる');

// ---------- Ver2.0：APT様式（Task 8） ----------
const labels = () => page.$$eval('#pages .list li .no', els => els.map(e => e.textContent));
const svgTexts = () => page.$$eval('#paper text', els => els.map(e => e.textContent));
const tab = async sel => { await page.press(sel, 'Tab'); };
await page.click('[data-act=new]');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 5);
assert.deepEqual(await labels(), ['01', '02', '03', '10', 'BOM001']);
assert.ok((await svgTexts()).includes('電気制御図面'));
ok('新規：APT様式の図面一式（表紙・目次・配線仕様書・電源系統図・部品表）で始まる');

await page.click('#pages .list li:nth-child(4)');
await page.fill('#props [data-i=customer]', 'サンプル工業株式会社'); await tab('#props [data-i=customer]');
await page.waitForFunction(() => window.__denki.S.project.info.customer === 'サンプル工業株式会社');
await page.fill('#props [data-i=name]', 'クレーン地上盤図面'); await tab('#props [data-i=name]');
await page.waitForFunction(() => window.__denki.S.project.info.name === 'クレーン地上盤図面');
let tt = await svgTexts();
for (const w of ['サンプル工業株式会社', '殿', 'クレーン地上盤図面', '電源系統図', '10', 'A', 'F', '8']) assert.ok(tt.includes(w), w);
await page.click('#pages .list li:nth-child(1)');
tt = await svgTexts();
assert.ok(tt.includes('サンプル工業株式会社') && tt.includes('クレーン地上盤図面'), '表紙にも同じ顧客名・図面名称');
ok('図面の情報（御納入先・図面名称）を1か所に入れると、表題欄と表紙に出る');

await page.click('#props [data-pa=dwgNo]');
await page.fill('#dnYear', '26'); await page.fill('#dnCust', 'sm'); await page.fill('#dnMonth', '3'); await page.fill('#dnKind', 'SCC'); await page.fill('#dnSeq', '1');
assert.equal(await page.inputValue('#dnOut'), 'AE-26SM03-SCC0001');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => window.__denki.S.project.info.dwgNo === 'AE-26SM03-SCC0001');
ok('図面番号を、年・顧客略号・月・盤種・連番から組み立てられる');

await page.click('#pages .list li:nth-child(4)');
await page.selectOption('#newFrame', 'input');
await page.click('#pages [data-act=addSheet]');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 6);
assert.equal((await cur()).code, '21');
assert.deepEqual(await labels(), ['01', '02', '03', '10', '21', 'BOM001']);
tt = await svgTexts();
for (const w of ['カード種別', 'PIN', 'アドレス', 'コメント', 'X00', 'X0F', 'COM']) assert.ok(tt.includes(w), w);
await page.selectOption('#newFrame', 'output');
await page.click('#pages [data-act=addSheet]');
assert.equal((await cur()).code, '22');
assert.ok((await svgTexts()).includes('Y0F'));
ok('入力回路・出力回路のページを足すと、ページコードの候補（21・22）と I/O カードが入る');

await page.fill('#props [data-f=code]', '23'); await tab('#props [data-f=code]');
await page.waitForFunction(() => window.__denki.S.project.sheets.some(s => s.code === '23'));
await page.fill('#props [data-f=code]', '2-3'); await tab('#props [data-f=code]');
await page.waitForFunction(() => /英数字/.test(document.querySelector('#toast').textContent));
assert.equal((await cur()).code, '23', '形の合わないコードは入らない');
await page.fill('#props [data-f=title]', '出力回路1（Y000～Y00F）'); await tab('#props [data-f=title]');
await page.waitForFunction(() => window.__denki.S.project.sheets.some(s => s.title === '出力回路1（Y000～Y00F）'));
assert.ok((await labels()).includes('23'));
assert.equal(await page.textContent('#stPage'), 'ページ 23（6/7）');
await page.click('#pages .list li:nth-child(2)');
assert.ok((await svgTexts()).includes('出力回路1（Y000～Y00F）'), '目次に頁名が出る');
ok('ページコード・頁名を変えると、ページの一覧・目次に出る');
await shot('apt_toc');

// ---------- Ver2.0：I/O カード・表・配線仕様・部品表（Task 9） ----------
await page.click('#pages .list li:nth-child(5)'); // 21 入力回路
assert.equal((await cur()).code, '21');
const card = () => st(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId).items.find(i => i.t === 'iocard'); });
await clickMm([200, 45]);
await page.waitForSelector('#props [data-pa=editIo]');
await page.click('#props [data-pa=editIo]');
await page.fill('#ioRows', 'TB1\tx40\t【負】非常停止\nTB2\tX41\tリモート\nTB3\tX42\tオンライン');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => { const z = window.__denki; const c = z.S.project.sheets.find(s => s.id === z.S.sheetId).items.find(i => i.t === 'iocard'); return c.rows.length === 3 && c.rows[0].addr === 'X40'; });
assert.ok((await svgTexts()).includes('【負】非常停止'));
ok('I/O 表を貼り付けると、カード表に出る（アドレスは半角大文字にそろう）');

await page.click('#props [data-pa=editIo]');
await page.fill('#ioStart', 'X40'); await page.fill('#ioCount', '16'); await page.fill('#ioExtra', 'COM');
await page.click('#ioSeq');
const seqLines = (await page.inputValue('#ioRows')).split('\n');
assert.equal(seqLines.length, 17);
assert.match(seqLines[15], /X4F/);
assert.match(seqLines[0], /【負】非常停止/, '連番を振っても、同じ行のコメントは残る');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId).items.find(i => i.t === 'iocard').rows.length === 17; });
await page.fill('#props [data-f=model]', 'RX40C7'); await tab('#props [data-f=model]');
await page.waitForFunction(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId).items.find(i => i.t === 'iocard').model === 'RX40C7'; });
ok('「連番を振る」で 16 点＋COM の行を作れる');

await page.keyboard.press('Escape');
await wire([[120, 45], [150, 45]]);
const ioNet = await st(() => { const z = window.__denki; const sh = z.S.project.sheets.find(s => s.id === z.S.sheetId); const w = sh.items.find(i => i.t === 'wire'); const r = z.core.buildNets(z.S.project); return { no: r.nets.find(n => n.id === r.netOf.get(w.id)).no, end: w.pts.at(-1) }; });
assert.equal(ioNet.no, 'X40');
assert.deepEqual(ioNet.end, [150, 45]);
const ca = await scr([200, 45]);
await page.mouse.move(ca.x, ca.y); await page.mouse.down();
const cb = await scr([210, 45]);
await page.mouse.move(cb.x, cb.y, { steps: 6 }); await page.mouse.up();
assert.equal((await card()).x, 160);
assert.deepEqual(await st(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId).items.find(i => i.t === 'wire').pts.at(-1); }), [160, 45]);
ok('カードの端子から引いた線はアドレスが線番になり、カードを動かすと線の端も付いてくる');
await page.keyboard.press('Escape');

await page.click('[data-tool=table]');
await clickMm([40, 240]);
await page.waitForSelector('#props [data-pa=editTable]');
await page.click('#props [data-pa=editTable]');
await page.fill('#tbCols', '20,30'); await page.fill('#tbCells', '局番\t5\n通信速度\t100Mbps');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => [...document.querySelectorAll('#paper text')].some(e => e.textContent === '通信速度'));
ok('表を置いて、列の幅と中身（タブ区切り）を入れられる');
await page.keyboard.press('Escape');

await page.click('[data-act=spec]');
await page.click('#dlgBody [data-spec=mainVolt][data-n="3"]');
await page.click('#dlgBody [data-spec=ctrlVolt][data-n="5"]');
await page.click('#dlgBody [data-spec=ctrlVolt][data-n="10"]');
await page.click('#dlgBody [data-spec=mainVolt][data-n="1"]');
await page.click('#dlgFoot button.primary');
assert.deepEqual(await st(() => window.__denki.S.project.spec), { mainVolt: [1], ctrlVolt: [5, 10] });
await page.click('#pages .list li:nth-child(3)');
assert.equal(await page.$$eval('#paper circle', els => els.filter(e => e.getAttribute('r') === '2').length), 3);
ok('配線仕様：選択肢を押して選ぶと、配線仕様書のページに丸が付く（複数選べるのは決まった項目だけ）');
await shot('apt_spec');

await page.click('[data-act=bom]');
await page.click('#bomAdd');
await page.fill('#dlgBody [data-b="0"][data-k=name]', '端子台'); await page.fill('#dlgBody [data-b="0"][data-k=model]', 'T-20'); await page.fill('#dlgBody [data-b="0"][data-k=qty]', '25');
await page.click('#bomAdd');
await page.fill('#dlgBody [data-b="1"][data-k=name]', '【盤外部品】');
await page.click('#dlgBody [data-bup="1"]');
await page.click('#dlgFoot button.primary');
assert.deepEqual(await st(() => window.__denki.S.project.bom.map(r => r.name)), ['【盤外部品】', '端子台']);
await page.click('#pages .list li:last-child');
tt = await svgTexts();
for (const w of ['器具番号', '【盤外部品】', '端子台', 'T-20']) assert.ok(tt.includes(w), w);
await page.click('[data-act=bom]');
const dlC = page.waitForEvent('download');
await page.click('#dlgFoot button:has-text("CSV")');
assert.match(readFileSync(await (await dlC).path(), 'utf8'), /No\.,器具番号,部品名,型式,メーカー,数量,定格/);
await page.click('#dlgFoot button:has-text("やめる")');
ok('部品表：手入力の行を足して並べ替えると、部品表のページと CSV に出る');

// ---------- Ver2.0：出図前チェック・出力・会社情報・新しい盤（Task 10） ----------
await page.click('[data-act=sample]');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 8 && window.__denki.S.project.info.customer === 'サンプル工業株式会社');
assert.deepEqual(await labels(), ['01', '02', '03', '10', '20', '21', '22', 'BOM001']);
assert.equal(await page.isHidden('#btnWarn'), true, 'サンプルは出図前チェック 0 件');
for (const c of ['10', '21', '22', 'BOM001']) { await page.click(`#pages .list li:nth-child(${['01', '02', '03', '10', '20', '21', '22', 'BOM001'].indexOf(c) + 1})`); await page.waitForTimeout(80); await shot('apt_' + c); }
ok('サンプル（APT様式）が開き、出図前チェックは 0 件');

await page.click('#pages .list li:nth-child(4)');
await page.fill('#props [data-i=dwgNo]', ''); await tab('#props [data-i=dwgNo]');
await page.waitForFunction(() => !document.querySelector('#btnWarn').hidden);
assert.equal(await page.textContent('#btnWarn'), '出図前チェック 1');
await page.click('#pages .list li:nth-child(6)');
await page.click('#btnWarn');
assert.match(await page.textContent('#dlgBody'), /図面番号が入っていません/);
await page.click('#dlgBody li[data-i="0"]');
await page.waitForSelector('#props [data-i=dwgNo]');
assert.equal((await cur()).frame, 'apt', '表題欄の項目を押すと、図面の情報が出るページへ移る');
await page.fill('#props [data-i=dwgNo]', 'AE-26SM03-SCC0001'); await tab('#props [data-i=dwgNo]');
await page.waitForFunction(() => document.querySelector('#btnWarn').hidden);
await page.click('#pages .list li:nth-child(7)');
await page.fill('#props [data-f=code]', '21'); await tab('#props [data-f=code]');
await page.waitForFunction(() => !document.querySelector('#btnWarn').hidden);
await page.click('#pages .list li:nth-child(1)');
await page.click('#btnWarn');
assert.match(await page.textContent('#dlgBody'), /ページコード 21 が重なっています/);
await page.click('#dlgBody li[data-i="0"]');
assert.equal((await cur()).title, '出力回路1（Y050～Y05F）', '押すと、そのページへ移る');
await page.fill('#props [data-f=code]', '22'); await tab('#props [data-f=code]');
await page.waitForFunction(() => document.querySelector('#btnWarn').hidden);
ok('出図前チェック：件数がボタンに出て、押すとその場所（ページ・図面の情報）へ移る');

await page.click('[data-act=dxf]');
await page.check('#dlgBody [name=dxfSplit][value=zip]');
const dlZ = page.waitForEvent('download');
await page.click('#dlgFoot button.primary');
const zd = await dlZ;
assert.match(zd.suggestedFilename(), /^\d{8}_サンプル工業株式会社_クレーン地上盤図面\.zip$/);
const zbuf = readFileSync(await zd.path());
assert.equal(zbuf.subarray(0, 2).toString('latin1'), 'PK');
assert.ok(zbuf.includes(Buffer.from('BOM001.dxf')) && zbuf.includes(Buffer.from('21.dxf')));
ok('DXF をページごとのファイル（ページコード.dxf）にして、zip で保存できる');

await st(() => { window.__printed = 0; window.__title = ''; window.print = () => { window.__printed += 1; window.__title = document.title; }; });
await page.click('[data-act=print]');
await page.check('#dlgBody [name=paper][value=A4]');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => window.__printed === 1);
assert.equal(await page.$$eval('#printArea .pg svg', els => els.length), 8);
assert.match(await page.textContent('#printPage'), /A4 landscape/);
assert.match(await st(() => window.__title), /^\d{8}_サンプル工業株式会社_クレーン地上盤図面$/);
assert.equal(await page.title(), '電気図面CAD');
const dlS = page.waitForEvent('download');
await page.click('[data-act=save]');
assert.match((await dlS).suggestedFilename(), /^\d{8}_サンプル工業株式会社_クレーン地上盤図面\.json$/);
ok('印刷は A4 横も選べ、PDF・保存の名前は「日付_顧客_図面名称」になる');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
await page.click('[data-act=company]');
await page.fill('#ciTel', 'TEL 00-0000-0000'); await page.fill('#ciAddr1', '東京都サンプル区1-2-3');
await page.setInputFiles('#ciLogo', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
await page.waitForFunction(() => /PNG か JPEG/.test(document.querySelector('#toast').textContent));
assert.equal(await page.textContent('#ciLogoState'), 'なし');
await page.setInputFiles('#ciLogo', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
await page.waitForFunction(() => document.querySelector('#ciLogoState').textContent === '登録済み');
await page.fill('#ciCodes', 'SCC,クレーン地上盤\nXYZ,試験盤');
await page.click('#dlgFoot button.primary');
await page.click('#pages .list li:nth-child(4)');
assert.equal(await page.$$eval('#paper image', els => els.length), 1, '表題欄にロゴ');
await page.click('#pages .list li:nth-child(1)');
tt = await svgTexts();
assert.ok(tt.includes('TEL 00-0000-0000') && tt.includes('東京都サンプル区1-2-3'), '表紙に住所・TEL');
assert.deepEqual(await st(() => window.__denki.S.lib.panelCodes), [{ code: 'SCC', name: 'クレーン地上盤' }, { code: 'XYZ', name: '試験盤' }]);
ok('会社情報（住所・TEL・ロゴ・盤種コード）をライブラリに入れると、表紙・表題欄に出る。PNG・JPEG 以外のロゴは入らない');
await shot('apt_cover');

await page.click('[data-act=newPanel]');
await page.fill('#npName', 'クレーン機上盤図面'); await page.fill('#npDwg', 'AE-26SM03-SCP0001');
await page.check('#dlgBody [name=npKeep][value=fixed]');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => window.__denki.S.project.info.dwgNo === 'AE-26SM03-SCP0001');
const np = await st(() => { const p = window.__denki.S.project; return { codes: p.sheets.map(s => s.code), items: p.sheets.reduce((a, s) => a + s.items.length, 0), info: p.info, bom: p.bom.length, spec: Object.keys(p.spec).length }; });
assert.deepEqual(np.codes, ['01', '02', '03', '10', 'BOM001']);
assert.equal(np.items, 0);
assert.equal(np.info.customer, 'サンプル工業株式会社');
assert.equal(np.info.name, 'クレーン機上盤図面');
assert.equal(np.info.author, 'YAMADA');
assert.deepEqual([np.info.date, np.info.checkDate, np.info.approveDate], ['', '', '']);
assert.equal(np.bom, 0);
assert.ok(np.spec > 5, '配線仕様は残る');
await page.keyboard.press('Control+z');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 8);
ok('「新しい盤」：顧客名・氏名・配線仕様を残し、図面番号・図面名称を入れ直す（元に戻せる）');

// ---------- 最終レビューの指摘（行の上限を知らせる・複製したページのコード） ----------
await page.click('#pages .list li:nth-child(6)'); // 21 入力回路
await clickMm([200, 45]);
await page.waitForSelector('#props [data-pa=editIo]');
await page.click('#props [data-pa=editIo]');
const before = (await card()).rows.length;
await page.fill('#ioRows', Array.from({ length: 32 }, (_, i) => 'X' + (0x40 + i).toString(16).toUpperCase()).join('\n'));
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => /24 行まで/.test(document.querySelector('#toast').textContent));
assert.ok(await st(() => document.querySelector('#dlg').open), '入りきらないときは、画面を閉じない');
assert.equal((await card()).rows.length, before, '黙って切らない');
await page.fill('#ioCount', '32');
await page.click('#ioSeq');
assert.equal((await page.inputValue('#ioRows')).split('\n').length, 32, '連番も、入りきらないときは振らない');
await page.click('#dlgFoot button:has-text("やめる")');
await page.keyboard.press('Escape');
await page.click('#pages [data-act=dupSheet]');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 9);
assert.equal((await cur()).code, '23', '複製したページは、次の空きコード');
await page.keyboard.press('Control+z');
ok('I/O 表が 24 行を超えると知らせて止まる。ページの複製は次の空きコードになる');

// ---------- Ver2.1：DXF の読み込み ----------
const dxfText = (() => {
  const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
  return P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [0, 'LAYER'], [2, '回路<b>'], [70, 0], [62, 1], [6, 'CONTINUOUS'], [0, 'LAYER'], [2, 'WAKU'], [70, 0], [62, 7], [6, 'CONTINUOUS'], [0, 'ENDTAB'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'LINE'], [8, '回路<b>'], [10, 0], [20, 0], [11, 200], [21, 0],
    [0, 'CIRCLE'], [8, '回路<b>'], [10, 100], [20, 50], [40, 20],
    [0, 'TEXT'], [8, '回路<b>'], [10, 10], [20, 80], [40, 10], [1, '制御電源<i>x</i>'],
    [0, 'ARC'], [8, '回路<b>'], [10, 150], [20, 50], [40, 10], [50, 0], [51, 90],
    [0, 'LINE'], [8, 'WAKU'], [10, -50], [20, -50], [11, 400], [21, -50],
    [0, 'HATCH'], [8, 'WAKU'],
    [0, 'ENDSEC'], [0, 'EOF']]);
})();
const sheetsBefore = await st(() => window.__denki.S.project.sheets.length);
await page.setInputFiles('#dxfFile', { name: '既設_電源.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxfText) });
await page.waitForSelector('#dxLayers');
const dxBody = await page.textContent('#dlgBody');
assert.match(dxBody, /既設_電源\.dxf/); assert.match(dxBody, /HATCH/); assert.match(dxBody, /回路<b>/);
assert.equal(await page.$$eval('#dxLayers [data-layer]', els => els.length), 2);
assert.equal(await page.$$eval('#dlgBody b, #dlgBody i', els => els.filter(e => e.textContent === 'x').length), 0, '画層名・文字が HTML として入らない');
await page.uncheck('#dxLayers [data-layer="WAKU"]');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n + 1, sheetsBefore);
const dr = await cur();
assert.equal(dr.frame, 'aptPlain'); assert.equal(dr.title, '既設_電源');
assert.equal(dr.items.length, 1); assert.equal(dr.items[0].t, 'draft'); assert.equal(dr.items[0].shapes.length, 4);
tt = await svgTexts();
assert.ok(tt.includes('制御電源<i>x</i>'), '文字はそのまま文字として出る');
assert.equal(await page.$$eval('#paper [data-id] ', els => els.filter(e => e.getAttribute('stroke') === '#d6201b').length >= 3, ''), true, '画層の色（赤）');
ok('DXF を選ぶと、画層を選んで、新しいページに下絵として置ける');
await shot('dxf_in');

const d0 = dr.items[0];
const da = await scr([d0.x + 5, d0.y + (await st(() => { const z = window.__denki; const it = z.S.project.sheets.find(s => s.id === z.S.sheetId).items[0]; return Math.max(...it.shapes.filter(s => s.k === 'line').map(s => s.y1)); }))]);
await page.mouse.move(da.x, da.y); await page.mouse.down();
await page.mouse.move(da.x + 60, da.y + 30, { steps: 6 }); await page.mouse.up();
const moved2 = (await cur()).items[0];
assert.ok(moved2.x > d0.x && moved2.y > d0.y, '下絵をドラッグで動かせる');
await page.waitForSelector('#props [data-pa=explode]');
await page.click('#props [data-pa=explode]');
await page.waitForFunction(() => { const z = window.__denki; return z.S.project.sheets.find(s => s.id === z.S.sheetId).items.length === 4; });
const parts = (await cur()).items;
assert.deepEqual(parts.map(i => i.t).sort(), ['circle', 'draft', 'line', 'text']);
assert.equal(parts.find(i => i.t === 'draft').shapes[0].k, 'arc', '円弧は下絵のまま残る');
assert.equal(parts.find(i => i.t === 'text').text, '制御電源<i>x</i>');
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n, sheetsBefore);
ok('下絵を動かし、「ばらす」で線・円・文字にできる。元に戻すで読み込む前に戻る');

await page.setInputFiles('#dxfFile', { name: '03.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from([0x41, 0x43, 0x31, 0x30, 0x33, 0x32, 0, 0, 0, 3, 5, 9, 0, 1]) });
await page.waitForFunction(() => document.querySelector('#dlg').open && /DWG は直接読めません/.test(document.querySelector('#dlgTitle').textContent));
const dwgHelp = await page.textContent('#dlgBody');
for (const w of ['03.dwg', 'AutoCAD', '名前を付けて保存', 'ODA File Converter', 'DXF読込']) assert.ok(dwgHelp.includes(w), w);
await page.click('#dlgFoot button.primary');
await page.setInputFiles('#dxfFile', { name: 'こわれた.dxf', mimeType: 'application/dxf', buffer: Buffer.from('これは DXF ではありません') });
await page.waitForFunction(() => /DXF ではありません/.test(document.querySelector('#toast').textContent));
assert.equal(await st(() => window.__denki.S.project.sheets.length), sheetsBefore, '読めないファイルでは、図面は変わらない');
assert.equal(await st(() => document.querySelector('#dlg').open), false);
ok('DWG を選ぶと、DXF に変換する手順を出す。DXF でないファイルは、文言を出して断る');

// ---------- Ver2.3：図面集をシートごとに読む・大きな DXF ----------
const PP = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
const bookText = (() => {
  const ents = [];
  ['41', '42', '43', '44', '45', '46'].forEach((pg, k) => {
    const ox = (k % 3) * 450, oy = (1 - Math.floor(k / 3)) * 320;
    ents.push([0, 'LWPOLYLINE'], [8, 'AUX'], [90, 4], [70, 1], [10, ox + 10], [20, oy + 10], [10, ox + 410], [20, oy + 10], [10, ox + 410], [20, oy + 287], [10, ox + 10], [20, oy + 287]);
    ents.push([0, 'INSERT'], [8, 'TITLE'], [2, 'TITLE'], [10, ox], [20, oy], [66, 1], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 395], [20, oy + 14], [40, 3], [1, pg], [2, 'PAGE'], [0, 'SEQEND'], [8, '0']);
    for (let i = 0; i < 10 + k; i++) ents.push([0, 'LINE'], [8, 'WIRE'], [10, ox + 30 + i * 10], [20, oy + 60], [11, ox + 30 + i * 10], [21, oy + 200]);
  });
  ents.push([0, 'LINE'], [8, '0'], [10, -200], [20, -200], [11, -150], [21, -200]);
  return PP([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [2, 'TITLE'], [10, 0], [20, 0], [0, 'ATTDEF'], [8, '0'], [10, 395], [20, 14], [40, 3], [1, ''], [2, 'PAGE'], [0, 'ENDBLK'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'], ...ents, [0, 'ENDSEC'], [0, 'EOF']]);
})();
const sheetsB = await st(() => window.__denki.S.project.sheets.length);
await page.setInputFiles('#dxfFile', { name: '図面集.dxf', mimeType: 'application/dxf', buffer: Buffer.from(bookText) });
await page.waitForSelector('#dxSheets');
const bkBody = await page.textContent('#dlgBody');
assert.match(bkBody, /6 枚 見つかりました/); assert.match(bkBody, /400×277 など/); assert.match(bkBody, /枠の外の図形（1 個）/);
assert.doesNotMatch(bkBody, /この開き方では、20MB/, '画面とは別の処理で読めている');
assert.equal(await page.$$eval('#dxSheets [data-sheet]:checked', els => els.length), 6, 'はじめは全部を選んである');
assert.match(await page.textContent('#dxSheetSum'), /選んだシート 6 枚・形 87 個/);
assert.equal(await page.isDisabled('[name=dxDest][value=cur]'), true, '2 枚以上は新しいページに置く');
await page.click('[data-dxsheets="0"]');
for (const id of await page.$$eval('#dxSheets label', els => els.filter(e => /^\s*(42|44|45)/.test(e.textContent)).map(e => e.querySelector('input').dataset.sheet))) await page.check(`#dxSheets [data-sheet="${id}"]`);
assert.match(await page.textContent('#dxSheetSum'), /選んだシート 3 枚/);
await page.click('#dlgFoot button.primary');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n + 3, sheetsB);
await page.waitForFunction(() => !document.querySelector('#dlg').open);
const bk = await st(() => { const z = window.__denki, p = z.S.project, i = p.sheets.findIndex(s => s.id === z.S.sheetId); return p.sheets.slice(i, i + 3).map(s => ({ code: s.code, title: s.title, frame: s.frame, n: s.items.length, shapes: s.items[0].shapes.length, t: s.items[0].t })); });
assert.deepEqual(bk.map(s => s.code), ['42', '44', '45'], '札をページコードにする');
assert.deepEqual(bk.map(s => s.title), ['図面集 42', '図面集 44', '図面集 45']);
assert.deepEqual(bk.map(s => s.shapes), [2 + 11, 2 + 13, 2 + 14], 'そのシートの図形だけ');
assert.ok(bk.every(s => s.frame === 'aptPlain' && s.n === 1 && s.t === 'draft'));
assert.match(await page.textContent('#toast'), /下絵を 3 ページに置きました/);
await shot('dxf_sheets');
await page.keyboard.press('Control+z');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n, sheetsB);
ok('図面集（同じ枠が並ぶ DXF）は、シートを選んで 1 枚ずつページにできる。札がページコードになり、1 回の「元に戻す」で戻る');

await page.setInputFiles('#dxfFile', { name: '図面集.dxf', mimeType: 'application/dxf', buffer: Buffer.from(bookText) });
await page.waitForSelector('#dxSheets');
await page.check('#dxWhole');
assert.match(await page.textContent('#dxSheetSum'), /全体を 1 枚として/);
await page.click('#dlgFoot button.primary');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n + 1, sheetsB);
assert.equal((await cur()).items[0].shapes.length, 6 * 2 + 75 + 1, '分けずに全体を 1 枚');
assert.equal((await cur()).title, '図面集', '全体を 1 枚にしたときの頁名に、シートの札を付けない');
await page.keyboard.press('Control+z');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n, sheetsB);
ok('シートに分けずに、全体を 1 枚として読むこともできる');

// 20MB を超える DXF（いままでは選んだ時点で断っていた）。画層で絞れば読める。絞らなければ、多すぎると知らせて画面は開いたまま
const bigBuf = (() => {
  const one = PP([[0, 'LINE'], [8, 'BIG'], [10, 0], [20, 0], [11, 1], [21, 1]]);
  const keep = PP(Array.from({ length: 10 }, (_, i) => [[0, 'LINE'], [8, 'KEEP'], [10, i * 10], [20, 0], [11, i * 10], [21, 100]]).flat());
  return Buffer.concat([Buffer.from(PP([[0, 'SECTION'], [2, 'ENTITIES']])), Buffer.from(one.repeat(Math.ceil(22 * 1024 * 1024 / one.length))), Buffer.from(keep), Buffer.from(PP([[0, 'ENDSEC'], [0, 'EOF']]))]);
})();
assert.ok(bigBuf.length > 20 * 1024 * 1024);
await page.setInputFiles('#dxfFile', { name: '大きい.dxf', mimeType: 'application/dxf', buffer: bigBuf });
await page.waitForSelector('#dxLayers', { timeout: 120000 });
assert.equal(await page.$('#dxSheets'), null, '枠が並んでいなければ、シートの欄は出さない');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(() => /図形が多すぎます/.test(document.querySelector('#toast').textContent), null, { timeout: 120000 });
assert.ok(await st(() => document.querySelector('#dlg').open), '多すぎるときは、画面を閉じない');
await page.waitForFunction(() => !document.querySelector('#dlgFoot button.primary').disabled);
await page.uncheck('#dxLayers [data-layer="BIG"]');
await page.click('#dlgFoot button.primary');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n + 1, sheetsB, { timeout: 120000 });
assert.equal((await cur()).items[0].shapes.length, 10);
await page.keyboard.press('Control+z');
await page.waitForFunction(n => window.__denki.S.project.sheets.length === n, sheetsB);
ok('20MB を超える DXF も選べる。図形が多すぎるときは知らせ、画層で絞れば読める');

// 途中でやめる：読み込みの処理ごと止まる（始めてすぐ・読んでいる途中のどちらでも）
const cancelled = await page.evaluate(async b64 => {
  const bin = atob(b64), bytes = () => { const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const out = [];
  const a = window.__denki.startImport(bytes());
  a.cancel();
  try { await a.opened; out.push('opened'); } catch (err) { out.push(err.code); }
  let b = null;
  b = window.__denki.startImport(bytes(), { onStage: v => { if (v === 'parse') b.cancel(); } });
  try { await b.opened; out.push('opened'); } catch (err) { out.push(err.code); }
  try { await b.build({}); out.push('built'); } catch (err) { out.push(err.code); }
  return out;
}, Buffer.from(bookText).toString('base64'));
assert.deepEqual(cancelled, ['cancelled', 'cancelled', 'cancelled']);
ok('読み込みは途中でやめられる');

// ---------- Ver2.1：書き出しの形式を選ぶ（JSON・DXF・DWG） ----------
await page.click('[data-act=sample]');
await page.waitForFunction(() => window.__denki.S.project.sheets.length === 8);
await page.click('[data-act=dxf]');
assert.equal(await page.$$eval('#dlgBody [name=outFmt]', els => els.map(e => e.value).join(',')), 'json,dxf,dwg');
await page.check('#dlgBody [name=outFmt][value=json]');
const dlJs = page.waitForEvent('download');
await page.click('#dlgFoot button.primary');
const djs = await dlJs;
assert.match(djs.suggestedFilename(), /^\d{8}_サンプル工業株式会社_クレーン地上盤図面\.json$/);
assert.equal(JSON.parse(readFileSync(await djs.path(), 'utf8')).app, 'denkicad');
await page.click('[data-act=dxf]');
await page.check('#dlgBody [name=outFmt][value=dwg]');
assert.ok(await page.isVisible('#outDwgNote'));
assert.match(await page.textContent('#outDwgNote'), /ODA File Converter/);
const dlW = page.waitForEvent('download');
await page.click('#dlgFoot button.primary');
const dw = await dlW;
assert.match(dw.suggestedFilename(), /^\d{8}_サンプル工業株式会社_クレーン地上盤図面_DWG変換用\.zip$/);
const wz = readFileSync(await dw.path());
assert.ok(wz.includes(Buffer.from('21.dxf')) && wz.includes(Buffer.from('BOM001.dxf')) && wz.includes(Buffer.from('DWGにする手順.txt')));
assert.ok(wz.includes(Buffer.from('ODA File Converter')), '手順の文が入っている');
assert.ok(wz.includes(Buffer.from('\\U+')), 'AutoCAD 向け（日本語は \\U+XXXX）');
await page.click('[data-act=dxf]');
assert.equal(await page.isChecked('#dlgBody [name=outFmt][value=dxf]'), true, '既定は DXF');
assert.equal(await page.isVisible('#outDwgNote'), false);
await page.click('#dlgFoot button:has-text("やめる")');
ok('書き出し：JSON・DXF・DWG（DXF の zip ＋ 変換の手順）を選べる');

// 自動保存に入りきらないとき（下絵で図面が大きくなったとき）は、1度だけ知らせる
await st(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (k === 'autosave') throw new DOMException('quota', 'QuotaExceededError'); return window.__put.apply(this, arguments); }; });
await page.click('#pages [data-act=dupSheet]');
await page.waitForFunction(() => /自動保存/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
assert.match(await page.textContent('#toast'), /「保存」/);
await st(() => { IDBObjectStore.prototype.put = window.__put; });
await page.keyboard.press('Control+z');
ok('自動保存に入りきらないときは、「保存」でファイルにするよう知らせる');

await page.click('[data-act=help]');
await shot('help');
await page.click('#dlgFoot button.primary');

assert.deepEqual(errors, [], 'コンソールにエラーが出ていない');
ok('コンソールのエラーなし');
await browser.close();
console.log('e2e: すべて確認できました');
