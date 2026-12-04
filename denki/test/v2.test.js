// Ver2.0（APT様式）の計算部分の確認。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, addSheet, addItem, serializeProject, parseProject, CODE_RE } from '../src/core/model.js';
import { isApt, pageLabel, suggestCode, aptTocRows, newAptProject, defaultTitle, PAGE_KINDS } from '../src/core/pages.js';

// ---------- Task 1：データ（version 2）とページの呼び名 ----------
test('newProject は version 2、図面番号・製作台数・配線仕様・部品表の入れ物を持つ', () => {
  const p = newProject();
  assert.equal(p.version, 2);
  assert.equal(p.info.dwgNo, '');
  assert.equal(p.info.qty, '');
  assert.deepEqual(p.spec, {});
  assert.deepEqual(p.specNote, {});
  assert.deepEqual(p.bom, []);
});

test('Ver1.0 形式のファイルはそのまま読め、ページの呼び名は連番', () => {
  const v1 = {
    app: 'denkicad', version: 1, info: { name: '旧', customer: 'サンプル工業' }, seq: 5, parts: {}, symbols: {},
    sheets: [
      { id: 's1', seqNo: null, dwgNo: '', title: '表紙', frame: 'cover', scale: 1, buses: [], revisions: [], items: [] },
      { id: 's2', seqNo: null, dwgNo: '', title: '回路', frame: 'zone', scale: 1, buses: [], revisions: [], items: [{ id: 'i3', t: 'text', x: 1, y: 1, text: 'A', h: 3 }] }
    ]
  };
  const { project, dropped } = parseProject(JSON.stringify(v1));
  assert.equal(dropped, 0);
  assert.deepEqual(project.sheets.map(s => pageLabel(project, s)), ['1', '2']);
  assert.equal(project.sheets[1].code, '');
  assert.equal(isApt(project.sheets[1]), false);
});

test('新しい版（version 3）のファイルは、分かる文言で断る', () => {
  assert.throws(() => parseProject(JSON.stringify({ app: 'denkicad', version: 3, sheets: [] })), /新しい版の電気図面CAD/);
});

test('I/Oカード・表・ページコードの検証', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'apt', title: '入力回路1', code: '21' });
  const rows = Array.from({ length: 45 }, (_, i) => ({ pin: `TB${i + 1}`, addr: `X${i}`, comment: 3 }));
  const card = addItem(p, s, { t: 'iocard', x: 60, y: 30, dir: 'x', model: 'RX40C7', volt: 'DC24V', slot: '2', rows });
  assert.equal(card.rows.length, 24);
  assert.equal(card.dir, 'in');
  assert.equal(card.rows[0].comment, '');
  const tb = addItem(p, s, { t: 'table', x: 10, y: 10, cols: [20, 30], rowH: 6, h: 2.5, cells: [['a', 'b', 'c'], ['d']] });
  assert.deepEqual(tb.cells, [['a', 'b'], ['d', '']]);
  assert.throws(() => addItem(p, s, { t: 'table', x: 10, y: 10, cols: [], cells: [] }));
  const raw = JSON.parse(serializeProject(p));
  raw.sheets[0].items.push({ id: 'i900', t: 'table', x: 0, y: 0, cols: [], cells: [] });
  raw.sheets.push({ id: 's901', title: 'x', frame: 'aptBom', code: 'BOM001', items: [] }, { id: 's902', title: 'y', frame: 'apt', code: '01-2', items: [] });
  const r = parseProject(JSON.stringify(raw));
  assert.equal(r.dropped, 1);
  assert.deepEqual(r.project.sheets.map(x => x.code), ['21', 'BOM001', '']);
  assert.ok(CODE_RE.test('BOM001') && !CODE_RE.test('') && !CODE_RE.test('123456789'));
});

test('配線仕様・部品表の手入力は、形の合わないものを捨てて数える', () => {
  const raw = JSON.parse(serializeProject(newProject()));
  raw.sheets = [];
  raw.spec = { mainVolt: [3], bad: 'x', ctrlVolt: [5, 10, 99, 'a'] };
  raw.specNote = { mainVolt: '指定', n: 5 };
  raw.bom = [{ tag: 'TB1', name: '端子台', model: 'T-20', maker: 'サンプル', qty: '25', rating: '' }, 'x', { name: 7 }];
  const { project, dropped } = parseProject(JSON.stringify(raw));
  assert.deepEqual(project.spec, { mainVolt: [3], ctrlVolt: [5, 10] });
  assert.deepEqual(project.specNote, { mainVolt: '指定' });
  assert.equal(project.bom.length, 2);
  assert.deepEqual(project.bom[1], { tag: '', name: '', model: '', maker: '', qty: '', rating: '' });
  assert.equal(dropped, 3);
});

test('suggestCode：種類ごとに、使われていないいちばん小さいコード', () => {
  const p = newAptProject();
  assert.deepEqual(p.sheets.map(s => s.code), ['01', '02', '03', '10', 'BOM001']);
  assert.deepEqual(p.sheets.map(s => s.frame), ['aptCover', 'aptToc', 'aptSpec', 'apt', 'aptBom']);
  assert.equal(suggestCode(p, 'circuit'), '11');
  assert.equal(suggestCode(p, 'input'), '21');
  assert.equal(suggestCode(p, 'output'), '21');
  assert.equal(suggestCode(p, 'toc'), '04');
  assert.equal(suggestCode(p, 'cover'), '04');
  assert.equal(suggestCode(p, 'plain'), '05');
  assert.equal(suggestCode(p, 'bom'), 'BOM002');
  assert.equal(suggestCode(p, 'zone'), '');
  assert.equal(suggestCode(newProject(), 'bom'), 'BOM001');
  assert.ok(PAGE_KINDS.some(k => k.id === 'oldCover' && k.frame === 'cover'));
});

test('aptTocRows：番号が飛ぶ所と、数字でないコードの前に空行', () => {
  const p = newProject();
  for (const c of ['01', '02', '03', '05', '06', '10', '20', '21', '22', '50', 'BOM001']) addSheet(p, { frame: 'apt', title: 'T' + c, code: c });
  const rows = aptTocRows(p);
  assert.deepEqual(rows.map((r, i) => (r === null ? i : -1)).filter(i => i >= 0), [3, 6, 8, 12, 14]);
  assert.deepEqual(rows[4], { code: '05', title: 'T05', rev: '' });
  // コードが空・重複していても落ちない
  addSheet(p, { frame: 'zone', title: '旧' });
  addSheet(p, { frame: 'apt', title: 'だぶり', code: '01' });
  assert.ok(aptTocRows(p).length > 12);
});

test('defaultTitle：頁名が空の定型ページの名前', () => {
  assert.equal(defaultTitle({ frame: 'aptCover', title: '' }), '表紙');
  assert.equal(defaultTitle({ frame: 'aptToc', title: '' }), '目次');
  assert.equal(defaultTitle({ frame: 'aptSpec', title: '' }), '配線仕様書');
  assert.equal(defaultTitle({ frame: 'aptBom', title: '' }), '部品表');
  assert.equal(defaultTitle({ frame: 'apt', title: '電源' }), '電源');
});

// ---------- Task 2：APT様式の図枠・表題欄・表紙、会社情報 ----------
import { aptLocate, aptFrameShapes, fmtDots } from '../src/core/aptframe.js';
import { locate, frameShapes } from '../src/core/frame.js';
import { newLibrary, parseLibrary, serializeLibrary, mergeLibrary, cleanLogo } from '../src/core/library.js';

const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const texts = prims => prims.filter(q => q.k === 'text').map(q => q.s);
function aptDemo() {
  const p = newAptProject();
  Object.assign(p.info, { name: 'クレーン地上盤図面', customer: 'サンプル工業株式会社', dwgNo: 'AE-26SM03-SCC0001', qty: '4', author: 'YAMADA', date: '2026-03-01', checker: 'SATO', checkDate: '2026-03-02', approver: 'SUZUKI', approveDate: '2026-03-05' });
  return p;
}

test('aptLocate：段（A〜F）＋列（1〜8）', () => {
  assert.equal(aptLocate(310, 170), 'D7');
  assert.equal(aptLocate(10, 10), 'A1');
  assert.equal(aptLocate(409, 286), 'F8');
  assert.equal(aptLocate(-5, 999), 'F1');
  assert.equal(locate({ frame: 'apt' }, 60, 60), 'B2');
  assert.equal(locate({ frame: 'zone' }, 20, 20), '1A');
  assert.equal(fmtDots('2026-03-01'), '2026・03・01');
  assert.equal(fmtDots('3月'), '3月');
});

test('表題欄：顧客名・殿・図面名称・頁名・図番・ページコード・サインが出る', () => {
  const p = aptDemo();
  const s = p.sheets[3];
  const t = texts(frameShapes(p, s, {}));
  for (const w of ['サンプル工業株式会社', '殿', 'クレーン地上盤図面', '電源系統図', 'AE-26SM03-SCC0001', '10', 'YAMADA', 'SATO', 'SUZUKI', '2026・03・01', '2026・03・05']) assert.ok(t.includes(w), w);
  for (const w of ['A', 'F', '1', '8']) assert.ok(t.includes(w), w);
  const toc = texts(aptFrameShapes(p, p.sheets[1], {}));
  assert.ok(!toc.includes('A') && !toc.includes('8'));
  assert.ok(toc.includes('目次') && toc.includes('02'));
});

test('表題欄：改訂は新しい4件、尺度は 1 以外のときだけ', () => {
  const p = aptDemo();
  const s = p.sheets[3];
  for (let i = 1; i <= 5; i++) s.revisions.push({ no: String(i), text: '変更' + i, date: '2026-04-0' + i, drawn: '', checked: '', approved: '' });
  let t = texts(frameShapes(p, s, {}));
  assert.ok(!t.includes('変更1') && t.includes('変更2') && t.includes('変更5'));
  assert.ok(!t.some(x => /^1\/\d+$/.test(x)));
  s.scale = 0.1;
  t = texts(frameShapes(p, s, {}));
  assert.ok(t.includes('1/10'));
});

test('表紙：電気制御図面・御納入先・製作台数・会社情報・REV.MARK', () => {
  const p = aptDemo();
  const opts = { company: '株式会社サンプル', companyInfo: { zip: '〒000-0000', addr1: '東京都サンプル区1-2-3', addr2: 'サンプルビル', tel: 'TEL 00-0000-0000', fax: 'FAX 00-0000-0001' } };
  let t = texts(frameShapes(p, p.sheets[0], opts));
  for (const w of ['電気制御図面', '御納入先', 'サンプル工業株式会社', '殿', '図面名称', 'クレーン地上盤図面', '製作台数', '4', '台', 'AE-26SM03-SCC0001', '東京都サンプル区1-2-3', 'TEL 00-0000-0000', '株式会社サンプル', '00']) assert.ok(t.includes(w), w);
  p.sheets[3].revisions.push({ no: '2', text: '', date: '', drawn: '', checked: '', approved: '' });
  p.sheets[4].revisions.push({ no: '11', text: '', date: '', drawn: '', checked: '', approved: '' }, { no: 'A', text: '', date: '', drawn: '', checked: '', approved: '' });
  t = texts(frameShapes(p, p.sheets[0], opts));
  assert.ok(t.includes('11') && !t.includes('00'));
});

test('ロゴ：あれば画像と DXF 用の会社名、なければ会社名の文字だけ', () => {
  const p = aptDemo();
  const withLogo = frameShapes(p, p.sheets[3], { company: '株式会社サンプル', logo: PNG1 });
  assert.equal(withLogo.filter(q => q.k === 'image').length, 1);
  assert.ok(withLogo.some(q => q.k === 'text' && q.s === '株式会社サンプル' && q.dxfOnly === true));
  const noLogo = frameShapes(p, p.sheets[3], { company: '株式会社サンプル' });
  assert.equal(noLogo.filter(q => q.k === 'image').length, 0);
  assert.ok(noLogo.some(q => q.k === 'text' && q.s === '株式会社サンプル' && !q.dxfOnly));
  // 形の合わないロゴは使わない
  assert.equal(frameShapes(p, p.sheets[3], { logo: 'javascript:alert(1)' }).filter(q => q.k === 'image').length, 0);
});

test('cleanLogo：PNG・JPEG の data URL だけ、大きすぎるものは断る', () => {
  assert.equal(cleanLogo(PNG1), PNG1);
  assert.equal(cleanLogo('data:image/svg+xml;base64,AAAA'), '');
  assert.equal(cleanLogo('javascript:alert(1)'), '');
  assert.equal(cleanLogo('data:image/png;base64,AAAA" onload="x'), '');
  assert.equal(cleanLogo('data:image/jpeg;base64,' + 'A'.repeat(550001)), '');
  assert.equal(cleanLogo(5), '');
});

test('ライブラリ：会社情報・ロゴ・盤種コードの読み書きと合流', () => {
  const lib = newLibrary();
  assert.equal(lib.logo, '');
  assert.deepEqual(Object.keys(lib.companyInfo), ['zip', 'addr1', 'addr2', 'tel', 'fax']);
  assert.ok(lib.panelCodes.some(c => c.code === 'SCC'));
  const raw = JSON.parse(serializeLibrary(lib));
  raw.companyInfo = { zip: '〒000-0000', addr1: 5, tel: 'TEL 00' };
  raw.logo = 'data:image/svg+xml;base64,AAAA';
  raw.panelCodes = [{ code: 'XX', name: '試験盤' }, { code: 'bad code', name: 'x' }, 'x'];
  const r = parseLibrary(JSON.stringify(raw)).lib;
  assert.deepEqual(r.companyInfo, { zip: '〒000-0000', addr1: '', addr2: '', tel: 'TEL 00', fax: '' });
  assert.equal(r.logo, '');
  assert.deepEqual(r.panelCodes, [{ code: 'XX', name: '試験盤' }]);
  const inc = newLibrary(); inc.logo = PNG1; inc.companyInfo.tel = 'TEL 99'; inc.panelCodes = [{ code: 'ZZ', name: 'z' }];
  const m = mergeLibrary(r, inc);
  assert.equal(m.logo, PNG1);
  assert.equal(m.companyInfo.tel, 'TEL 99');
  assert.equal(m.companyInfo.zip, '〒000-0000');
  assert.deepEqual(m.panelCodes, [{ code: 'ZZ', name: 'z' }]);
});

// ---------- Task 3：I/O カードと表 ----------
import { toHalf, parseAddr, normAddr, seqRows, parseRowsTsv, rowsToTsv, cardPins, cardShapes, cardBox } from '../src/core/iocard.js';
import { buildNets, sheetPins } from '../src/core/net.js';
import { renderSheet } from '../src/core/render.js';

test('アドレス：全角・小文字をそろえ、0 を取って比べる', () => {
  assert.equal(toHalf(' ｘ４０ '), 'X40');
  assert.equal(normAddr('Ｘ０４０'), 'X40');
  assert.equal(normAddr('x4f'), 'X4F');
  assert.equal(normAddr('Y000'), 'Y0');
  assert.equal(parseAddr('Y0551').n, 0x551);
  assert.equal(parseAddr('COM'), null);
  assert.equal(parseAddr('X4'), null);
  assert.equal(normAddr('P24'), null);
});

test('seqRows：先頭アドレスから 16進で連番、後ろに COM などを足す', () => {
  const r = seqRows({ start: 'X40', count: 16, extra: ['COM', 'NC'] });
  assert.equal(r.length, 18);
  assert.deepEqual(r[0], { pin: 'TB1', addr: 'X40', comment: '' });
  assert.equal(r[15].addr, 'X4F');
  assert.deepEqual(r[16], { pin: 'TB17', addr: 'COM', comment: '' });
  assert.deepEqual(seqRows({ start: 'Y9E', count: 4 }).map(x => x.addr), ['Y9E', 'Y9F', 'YA0', 'YA1']);
  assert.deepEqual(seqRows({ start: 'X040', count: 2, pinPrefix: 'CN' }).map(x => [x.pin, x.addr]), [['CN1', 'X040'], ['CN2', 'X041']]);
  assert.deepEqual(seqRows({ start: 'ABC', count: 4 }), []);
  assert.equal(seqRows({ start: 'X00', count: 99 }).length, 24);
});

test('parseRowsTsv：Excel からの貼り付け（3列・2列・1列）、24 行まで', () => {
  const r = parseRowsTsv('TB1\tｘ40\t【負】非常停止\r\nx41\tリモート\n\nX43\n\n');
  assert.deepEqual(r, [
    { pin: 'TB1', addr: 'X40', comment: '【負】非常停止' },
    { pin: '', addr: 'X41', comment: 'リモート' },
    { pin: '', addr: '', comment: '' },
    { pin: '', addr: 'X43', comment: '' }
  ]);
  assert.equal(parseRowsTsv(Array.from({ length: 30 }, (_, i) => `X${i}0`).join('\n')).length, 24);
  assert.deepEqual(parseRowsTsv('TB17\tCOM\t'), [{ pin: 'TB17', addr: 'COM', comment: '' }]);
  assert.deepEqual(parseRowsTsv(rowsToTsv(r)), r);
});

function ioDemo(dir = 'in') {
  const p = newAptProject();
  const s = addSheet(p, { frame: 'apt', title: '入力回路1（X040～X04F）', code: '21' }, 4);
  const rows = seqRows({ start: dir === 'in' ? 'X40' : 'Y50', count: 16, extra: ['COM'] });
  rows[0].comment = '【負】非常停止';
  rows[3] = { pin: '', addr: '', comment: '' };
  const card = addItem(p, s, { t: 'iocard', x: dir === 'in' ? 60 : 360, y: 30, dir, model: 'RX40C7', volt: 'DC24V', slot: '2', rows });
  return { p, s, card };
}

test('cardPins：空の行を飛ばし、10mm 刻み。アドレスが線番になる', () => {
  const { card } = ioDemo();
  const pins = cardPins(card);
  assert.equal(pins.length, 16);
  assert.deepEqual(pins[0], { name: '0', x: 60, y: 30, no: 'X40' });
  assert.deepEqual(pins[3], { name: '4', x: 60, y: 70, no: 'X44' });
  assert.equal(pins[15].no, null); // COM
  const b = cardBox(card);
  assert.ok(b.x === 60 && b.w === 105 && b.y < 30 && b.y + b.h > 190);
  const o = cardBox(ioDemo('out').card);
  assert.ok(o.x === 255 && o.w === 105);
});

test('ネット：カードの端子につないだ線は、アドレスが線番になる', () => {
  const { p, s, card } = ioDemo();
  assert.ok(sheetPins(p, s).some(q => q.itemId === card.id && q.pin === '0' && q.x === 60 && q.y === 30));
  const w = addItem(p, s, { t: 'wire', pts: [[30, 30], [60, 30]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  let r = buildNets(p);
  assert.equal(r.nets.find(n => n.id === r.netOf.get(w.id)).no, 'X40');
  assert.equal(r.warnings.filter(x => x.kind === 'conflict').length, 0);
  w.no = 'X040';
  r = buildNets(p);
  assert.equal(r.warnings.filter(x => x.kind === 'conflict').length, 0);
  w.no = 'X41';
  r = buildNets(p);
  assert.equal(r.warnings.filter(x => x.kind === 'conflict').length, 1);
});

test('描画：カード表（カード種別・PIN・アドレス・コメント）と線番', () => {
  const { p, s, card } = ioDemo();
  const prims = renderSheet(p, s);
  const mine = prims.filter(q => q.itemId === card.id);
  const t = mine.filter(q => q.k === 'text').map(q => q.s);
  for (const w of ['カード種別', 'RX40C7', 'DC24V', '2', 'PIN', 'アドレス', 'コメント', '【負】非常停止', 'TB1', 'X40', 'COM']) assert.ok(t.includes(w), w);
  assert.equal(t.filter(x => x === 'X40').length, 2); // 表の中と、引き出し線の上
  assert.equal(t.filter(x => x === 'COM').length, 1);
  // 引き出し線：端子から表まで
  assert.ok(cardShapes(card).some(q => q.k === 'line' && q.x1 === 60 && q.y1 === 30 && q.x2 === 75 && q.y2 === 30));
  const out = ioDemo('out');
  assert.ok(cardShapes(out.card).some(q => q.k === 'line' && q.x1 === 345 && q.x2 === 360 && q.y1 === 30));
});

test('描画：表（列の幅・行の高さ・中身）', () => {
  const p = newAptProject();
  const s = p.sheets[3];
  const tb = addItem(p, s, { t: 'table', x: 100, y: 50, cols: [20, 30], rowH: 6, h: 2.5, cells: [['局番', '5'], ['通信速度', '100Mbps']] });
  const mine = renderSheet(p, s).filter(q => q.itemId === tb.id);
  assert.deepEqual(mine.filter(q => q.k === 'text').map(q => q.s), ['局番', '5', '通信速度', '100Mbps']);
  assert.ok(mine.some(q => q.k === 'rect' && q.x === 100 && q.y === 50 && q.w === 50 && q.h === 12));
});

// ---------- Task 4：行き先・接点の参照（APT様式） ----------
import { buildXref, fmtRef, contactKind } from '../src/core/xref.js';

const symAt = (p, s, sym, x, y, tag, extra = {}) => addItem(p, s, { t: 'sym', sym, x, y, rot: 0, mir: false, tag, part: null, attrs: {}, color: 'k', ...extra });
const connAt = (p, s, x, y, signal, rot) => addItem(p, s, { t: 'conn', x, y, rot, signal, color: 'k' });

test('行き先：入ってくる側は手前のページ、出ていく側は次のページを指す', () => {
  const p = newProject();
  const s10 = addSheet(p, { frame: 'apt', code: '10' }), s20 = addSheet(p, { frame: 'apt', code: '20' }), s21 = addSheet(p, { frame: 'apt', code: '21' });
  connAt(p, s10, 230, 240, 'P24', 90);
  const top = connAt(p, s20, 30, 20, 'P24', 270), bottom = connAt(p, s20, 30, 262, 'P24', 90);
  const last = connAt(p, s21, 30, 20, 'P24', 270);
  const x = buildXref(p);
  assert.equal(fmtRef(x.byItem.get(top.id).refs[0]), '10-E5');
  assert.equal(fmtRef(x.byItem.get(bottom.id).refs[0]), '21-A1');
  assert.equal(fmtRef(x.byItem.get(last.id).refs[0]), '20-F1'); // 手前のページのいちばん近いもの（20 の下端）
  assert.equal(x.byItem.get(top.id).refs.length, 3);
});

test('接点の参照：APT様式は「ページ-段列」、旧様式は今までどおり。混在は相手のページの書き方', () => {
  const p = newProject();
  const a = addSheet(p, { frame: 'apt', code: '10' }), z = addSheet(p, { frame: 'zone' });
  const coil = symAt(p, a, 'coil', 110, 130, 'CR1');
  const acc = symAt(p, z, 'relay_b', 180, 20, 'CR1');
  const x = buildXref(p);
  assert.equal(fmtRef(x.byItem.get(coil.id).refs[0]), '2-4A');
  assert.equal(x.byItem.get(coil.id).refs[0].kind, 'b');
  assert.equal(fmtRef(x.byItem.get(acc.id).refs[0]), '10-C3');
});

test('contactKind：a・b・A（主接点）', () => {
  assert.equal(contactKind({ id: 'relay_a' }), 'a');
  assert.equal(contactKind({ id: 'relay_b' }), 'b');
  assert.equal(contactKind({ id: 'mc_main3' }), 'A');
  assert.equal(contactKind({ id: 'x', contact: 'b' }), 'b');
  assert.equal(contactKind({ id: 'x', contact: 'zz' }), 'a');
});

test('描画：APT様式のコイルの下に接点の表、行き先は矢印と相手の位置、相手なしは赤の ?', () => {
  const p = newProject();
  const a = addSheet(p, { frame: 'apt', code: '22' }), b = addSheet(p, { frame: 'apt', code: '23' });
  const coil = symAt(p, a, 'coil', 110, 130, 'CR1');
  symAt(p, a, 'relay_a', 310, 180, 'CR1');
  symAt(p, b, 'relay_b', 60, 60, 'CR1');
  const c1 = connAt(p, a, 200, 100, 'L+', 0), c2 = connAt(p, b, 50, 100, 'L+', 180), lone = connAt(p, b, 50, 200, 'M', 180);
  const prims = renderSheet(p, a);
  const coilT = prims.filter(q => q.itemId === coil.id && q.k === 'text').map(q => q.s);
  assert.ok(coilT.includes('a') && coilT.includes('22-D7') && coilT.includes('b') && coilT.includes('23-B2'), coilT.join(','));
  const c1p = prims.filter(q => q.itemId === c1.id);
  assert.ok(c1p.some(q => q.k === 'text' && q.s === '23-B1'));
  assert.ok(c1p.some(q => q.k === 'poly' && q.closed && q.fill));
  assert.ok(c1p.some(q => q.k === 'text' && q.s === 'L+'));
  assert.ok(!c1p.some(q => q.k === 'rect'), '枠は出さない');
  const pb = renderSheet(p, b);
  assert.ok(pb.filter(q => q.itemId === c2.id).some(q => q.k === 'text' && q.s === '22-B4' && q.anchor === 'end'));
  assert.ok(pb.filter(q => q.itemId === lone.id).some(q => q.k === 'text' && q.s === '?' && q.color === 'r'));
});

// ---------- Task 5：目次・配線仕様書・部品表のページ ----------
import { SPEC_ITEMS, specShapes } from '../src/core/spec.js';
import { aptBomRows, aptBomCsv, BOM_PER_PAGE } from '../src/core/bom.js';

test('配線仕様：項目の ID は重ならない。選んだ番号だけ丸で囲む', () => {
  assert.ok(SPEC_ITEMS.length >= 20);
  assert.equal(new Set(SPEC_ITEMS.map(i => i.id)).size, SPEC_ITEMS.length);
  assert.ok(SPEC_ITEMS.every(i => /^[A-Za-z]+$/.test(i.id) && i.options.length >= 2 && i.options.length <= 20));
  assert.deepEqual(SPEC_ITEMS.filter(i => i.multi).map(i => i.id).sort(), ['ctrlVolt', 'wireCtrl']);
  const p = newAptProject();
  assert.equal(specShapes(p).filter(q => q.k === 'circle').length, 0);
  p.spec = { mainVolt: [3], ctrlVolt: [5, 10], unknownItem: [1] };
  p.specNote = { tbCap: '主回路は容量あわせ' };
  const prims = specShapes(p);
  assert.equal(prims.filter(q => q.k === 'circle').length, 3);
  const t = prims.filter(q => q.k === 'text').map(q => q.s);
  for (const w of ['配線仕様', '主回路の電圧', 'AC220V50Hz', 'DC24V', '主回路は容量あわせ', '東洋技研']) assert.ok(t.includes(w), w);
  // 図枠（x30〜390、y〜262）からはみ出さない
  for (const q of prims) if (q.k === 'text') assert.ok(q.x >= 29 && q.x <= 391 && q.y < 262, `${q.s} ${q.x},${q.y}`);
});

function bomDemo() {
  const p = newAptProject();
  const s = p.sheets[3];
  symAt(p, s, 'nfb2', 100, 100, 'ELB2', { attrs: { 型式: 'NV32-CVF', メーカー: 'サンプル電機', 定格: '2P 30AF/10AT 30mA' } });
  symAt(p, s, 'coil', 150, 100, 'CR1', { attrs: { 型式: 'MY2N' } });
  symAt(p, s, 'relay_a', 200, 100, 'CR1');
  symAt(p, s, 'coil', 150, 150, '');
  p.bom = [{ tag: '', name: '【盤外部品】', model: '', maker: '', qty: '', rating: '' }, { tag: 'TB1', name: '端子台', model: 'T-20', maker: 'サンプル技研', qty: '25', rating: '' }];
  return p;
}

test('部品表（APT様式）：器具番号ごとに1行（接点は数えない）＋手入力の行。No. は行の番号', () => {
  const rows = aptBomRows(bomDemo());
  assert.deepEqual(rows.map(r => [r.no, r.tag, r.name, r.model, r.qty, r.auto]), [
    [1, 'ELB2', 'ブレーカ 2P', 'NV32-CVF', '1', true],
    [2, 'CR1', 'リレー コイル', 'MY2N', '1', true],
    [3, '', '【盤外部品】', '', '', false],
    [4, 'TB1', '端子台', 'T-20', '25', false]
  ]);
  assert.equal(rows[0].rating, '2P 30AF/10AT 30mA');
  assert.equal(rows[0].maker, 'サンプル電機');
  assert.equal(BOM_PER_PAGE, 56);
});

test('部品表 CSV：列は部品表のページと同じ。式で始まる値は無害にする', () => {
  const p = bomDemo();
  p.bom.push({ tag: '=1+1', name: '@x', model: '', maker: '', qty: '', rating: '' });
  const csv = aptBomCsv(aptBomRows(p), ['部品表', 'クレーン地上盤図面']);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes('No.,器具番号,部品名,型式,メーカー,数量,定格'));
  assert.ok(csv.includes("'=1+1,'@x"));
  assert.ok(csv.includes('1,ELB2,ブレーカ 2P,NV32-CVF,サンプル電機,1,2P 30AF/10AT 30mA'));
});

test('描画：目次（ページから自動。図番はどの行も盤の図番。53 行目からは次の目次へ）', () => {
  const p = aptDemo();
  let t = texts(renderSheet(p, p.sheets[1]));
  for (const w of ['ページ', '名　　称', '図　　番', '備　　考', '01', '表紙', '10', '電源系統図', 'BOM001', '部品表']) assert.ok(t.includes(w), w);
  assert.equal(t.filter(x => x === 'AE-26SM03-SCC0001').length, 5 + 1); // 5 行＋表題欄
  // ページを 60 枚にして、目次を 2 枚にする
  for (let i = 0; i < 55; i++) addSheet(p, { frame: 'apt', title: '回路' + i, code: String(11 + i).padStart(2, '0') }, 4 + i);
  const toc2 = addSheet(p, { frame: 'aptToc', title: '目次2', code: '04' }, 2);
  t = texts(renderSheet(p, p.sheets[1]));
  assert.ok(t.includes('回路0') && !t.includes('回路54'));
  t = texts(renderSheet(p, toc2));
  assert.ok(t.includes('回路54') && !t.includes('回路0'));
});

test('描画：配線仕様書・部品表のページ', () => {
  const p = bomDemo();
  p.spec = { mainVolt: [1] };
  const spec = renderSheet(p, p.sheets[2]);
  assert.ok(texts(spec).includes('配線仕様'));
  assert.equal(spec.filter(q => q.k === 'circle' && q.r === 2).length, 1);
  const bom = texts(renderSheet(p, p.sheets[4]));
  for (const w of ['No.', '器具番号', '部品名', '型式', 'メーカー', '数量', '定格', 'ELB2', 'NV32-CVF', '【盤外部品】', '端子台', '56']) assert.ok(bom.includes(w), w);
});

// ---------- Task 6：出図前チェック ----------
import { runChecks } from '../src/core/check.js';
import { buildSample } from '../src/core/sample.js';

const kinds = (p, k) => runChecks(p).filter(r => r.kind === k);
function cleanDemo() {
  const p = aptDemo();
  return p;
}

test('チェック：表題欄の空欄、日付の順、図面番号の形', () => {
  const empty = newAptProject();
  assert.ok(kinds(empty, 'title').length >= 5);
  const p = cleanDemo();
  assert.deepEqual(runChecks(p), []);
  p.info.approveDate = '2026-02-20';
  assert.equal(kinds(p, 'date').length, 1);
  p.info.approveDate = '2026-12-19';
  assert.equal(kinds(p, 'date').length, 1, '設計から承認まで 90 日を超える');
  p.info.approveDate = '2026-03-05';
  p.info.dwgNo = 'AE-26SM03-SCC-0001';
  assert.equal(kinds(p, 'dwgNo').length, 1);
  p.info.dwgNo = 'AE-22SMP12-ID0001L';
  assert.equal(kinds(p, 'dwgNo').length, 0);
});

test('チェック：ページコードの重複・空、表紙・目次が無い、目次・部品表が足りない', () => {
  const p = cleanDemo();
  addSheet(p, { frame: 'apt', title: 'だぶり', code: '10' });
  addSheet(p, { frame: 'apt', title: 'コードなし' });
  const pc = kinds(p, 'pageCode');
  assert.equal(pc.length, 2);
  assert.ok(pc.some(r => /10/.test(r.text)) && pc.every(r => r.sheetId));
  const q = cleanDemo();
  q.sheets.splice(0, 2);
  assert.equal(kinds(q, 'pages').length, 2);
  const big = cleanDemo();
  for (let i = 0; i < 55; i++) addSheet(big, { frame: 'apt', title: '回路', code: String(11 + i).padStart(2, '0') }, 4 + i);
  assert.ok(kinds(big, 'pages').some(r => /目次/.test(r.text)));
  const manyParts = cleanDemo();
  for (let i = 0; i < 57; i++) manyParts.bom.push({ tag: 'T' + i, name: '端子', model: 'x', maker: '', qty: '1', rating: '' });
  assert.ok(kinds(manyParts, 'pages').some(r => /部品表/.test(r.text)));
});

test('チェック：行き先（相手なし・信号名なし）は APT様式のページだけ', () => {
  const p = cleanDemo();
  const s = p.sheets[3];
  connAt(p, s, 50, 50, 'P24', 90);
  connAt(p, s, 80, 50, '', 90);
  const c = kinds(p, 'conn');
  assert.equal(c.length, 2);
  assert.ok(c.every(r => r.sheetId === s.id && r.itemId));
  const old = newProject();
  const z = addSheet(old, { frame: 'zone' });
  connAt(old, z, 50, 50, 'R1', 0);
  assert.deepEqual(runChecks(old), []);
});

test('チェック：I/O（X と Y の取り違え・同じアドレス・連番でない行・はみ出し）', () => {
  const mk = rowsText => {
    const p = cleanDemo();
    const s = addSheet(p, { frame: 'apt', title: '入力回路1', code: '21' }, 4);
    const card = addItem(p, s, { t: 'iocard', x: 60, y: 45, dir: 'in', model: 'RX40C7', volt: 'DC24V', slot: '2', rows: parseRowsTsv(rowsText) });
    return { p, s, card };
  };
  assert.equal(kinds(mk('X40\nX41\nX42\nCOM').p, 'io').length, 0);
  let r = kinds(mk('X40\nY41\nX42').p, 'io');
  assert.ok(r.some(x => /Y41/.test(x.text)), '入力カードに Y');
  r = kinds(mk('X40\nX41\nX43').p, 'io');
  assert.equal(r.length, 1);
  assert.ok(/X43/.test(r[0].text));
  r = kinds(mk('X40\nX41\nX040').p, 'io');
  assert.ok(r.some(x => /同じアドレス/.test(x.text)));
  const big = mk(Array.from({ length: 24 }, (_, i) => 'X' + (0x40 + i).toString(16).toUpperCase()).join('\n'));
  big.card.y = 40;
  assert.ok(kinds(big.p, 'io').some(x => /はみ出/.test(x.text)));
});

test('チェック：頁名のアドレス範囲とカードの中身', () => {
  const mk = title => {
    const p = cleanDemo();
    const s = addSheet(p, { frame: 'apt', title, code: '21' }, 4);
    addItem(p, s, { t: 'iocard', x: 60, y: 30, dir: 'in', model: '', volt: '', slot: '', rows: seqRows({ start: 'X40', count: 16, extra: ['COM'] }) });
    return p;
  };
  assert.equal(kinds(mk('入力回路1（X040～X04F）'), 'ioTitle').length, 0);
  assert.equal(kinds(mk('入力回路1(X40-X4F)'), 'ioTitle').length, 0);
  assert.equal(kinds(mk('入力回路1'), 'ioTitle').length, 0);
  assert.equal(kinds(mk('入力回路1（X040～X05F）'), 'ioTitle').length, 1);
  const r = kinds(mk('出力回路1（Y160～X17F）'), 'ioTitle');
  assert.ok(r.length >= 1 && r.some(x => /英字/.test(x.text)));
});

test('チェック：部品表（型式なし・手入力と重なる）、文字の @', () => {
  const p = cleanDemo();
  const s = p.sheets[3];
  symAt(p, s, 'coil', 150, 100, 'CR1');
  p.bom.push({ tag: 'CR1', name: 'リレー', model: 'MY2N', maker: '', qty: '1', rating: '' });
  addItem(p, s, { t: 'text', x: 100, y: 200, text: '@NXDISP', h: 2.5, rot: 0, color: 'k', box: false });
  const b = kinds(p, 'bom');
  assert.equal(b.length, 2);
  assert.ok(b.some(r => /型式/.test(r.text)) && b.some(r => /重な/.test(r.text)));
  const t = kinds(p, 'text');
  assert.equal(t.length, 1);
  assert.ok(t[0].itemId && t[0].sheetId === s.id);
});

test('チェック：接点・線番は今までどおり。旧様式だけのファイルは Ver1.0 と同じ項目だけ', () => {
  const old = buildSample();
  const r = runChecks(old);
  assert.ok(r.every(x => ['contact', 'wireNo'].includes(x.kind)), r.map(x => x.kind).join(','));
  const x = buildXref(old), n = buildNets(old);
  assert.equal(r.length, x.warnings.length + n.warnings.length);
  const p = cleanDemo();
  symAt(p, p.sheets[3], 'relay_a', 100, 100, 'CR9');
  const c = kinds(p, 'contact');
  assert.equal(c.length, 1);
  assert.ok(/CR9/.test(c[0].text) && c[0].itemId);
  // コードが空のページ・BOM001 が混ざっても落ちない
  addSheet(p, { frame: 'zone', title: '旧' });
  assert.ok(Array.isArray(runChecks(p)));
});

// ---------- Task 7：zip・DXF・サンプル ----------
import { zipStore, crc32 } from '../src/core/zip.js';
import { toDxf } from '../src/core/dxf.js';
import { buildSampleApt } from '../src/core/sample.js';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('crc32 と zipStore（圧縮なし・日本語の名前）', () => {
  const enc = new TextEncoder();
  assert.equal(crc32(enc.encode('123456789')), 0xCBF43926);
  const z = zipStore([{ name: '01.dxf', data: enc.encode('AAA') }, { name: 'BOM001.dxf', data: enc.encode('部品表') }, { name: '目次.txt', data: new Uint8Array(0) }]);
  assert.deepEqual([...z.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const dv = new DataView(z.buffer, z.byteLength - 22);
  assert.equal(dv.getUint32(0, true), 0x06054b50);
  assert.equal(dv.getUint16(10, true), 3);
  let listing = null;
  try {
    const f = join(mkdtempSync(join(tmpdir(), 'dk-')), 't.zip');
    writeFileSync(f, z);
    // 別の道具（Python の zipfile）で開けること・CRC が合うこと・名前が読めることを確かめる
    listing = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; sys.stdout.buffer.write(chr(10).join(z.namelist()).encode("utf-8"))', f], { encoding: 'utf8' });
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (listing !== null) assert.deepEqual(listing.trim().split('\n'), ['01.dxf', 'BOM001.dxf', '目次.txt']);
});

test('DXF：画像は出さない。DXF 用の文字（会社名）は出す', () => {
  const p = aptDemo();
  const prims = renderSheet(p, p.sheets[3], { frame: { company: 'SAMPLE-CO', logo: PNG1 } });
  const s = new TextDecoder('latin1').decode(toDxf([{ name: 'p', prims }], { target: 'autocad' }));
  assert.ok(!/IMAGE/.test(s) && !s.includes('base64'));
  assert.ok(s.includes('SAMPLE-CO'));
});

test('サンプル（APT様式）：出図前チェック 0 件、保存して読み直せる、全ページが描ける', () => {
  const p = buildSampleApt();
  assert.deepEqual(p.sheets.map(s => s.code), ['01', '02', '03', '10', '20', '21', '22', 'BOM001']);
  assert.deepEqual(runChecks(p).map(r => r.text), []);
  const { project, dropped } = parseProject(serializeProject(p));
  assert.equal(dropped, 0);
  assert.deepEqual(project.sheets, p.sheets);
  for (const s of p.sheets) assert.ok(renderSheet(p, s).length > 10, s.code);
  const nets = buildNets(p);
  assert.ok(nets.nets.some(n => n.no === 'X40') && nets.nets.some(n => n.no === 'Y50'));
  const t21 = texts(renderSheet(p, p.sheets[5]));
  assert.ok(t21.includes('10-B6') && t21.includes('22-A6'), '母線の上は前のページ、下は次のページ');
  const t22 = texts(renderSheet(p, p.sheets[6]));
  assert.ok(t22.includes('a') && t22.includes('22-B7'), 'コイルの下に接点の場所');
  assert.ok(aptBomRows(p).length >= 10);
  // 客先名は架空のものだけ
  const src = readFileSync(new URL('../src/core/sample.js', import.meta.url), 'utf8');
  assert.ok(src.includes('サンプル工業株式会社'));
});

// ---------- Task 11：仕上げ ----------
test('入出力回路のページ（I/O カードがあるページ）では、型式を部品の横に出さない（行の間隔が 10mm で重なるため）', () => {
  const p = buildSampleApt();
  const t21 = texts(renderSheet(p, p.sheets[5])), t22 = texts(renderSheet(p, p.sheets[6])), t10 = texts(renderSheet(p, p.sheets[3]));
  assert.ok(!t21.includes('HW1B-V402R') && t21.includes('ESX40'));
  assert.ok(!t22.includes('G2R-2-SND') && t22.includes('RY5F'));
  assert.ok(t10.includes('NV63-CVF'), '電源系統図では型式を出す');
  assert.ok(aptBomRows(p).some(r => r.tag === 'ESX40' && r.model === 'HW1B-V402R'), '部品表には出る');
});

// ---------- 最終レビューの指摘 ----------
import { nextCodeAfter } from '../src/core/pages.js';
import { mergeParsedLibrary } from '../src/core/library.js';
import { rowsOverflow } from '../src/core/iocard.js';

test('指摘1：旧様式のページの相手先は、Ver1.0 と同じく番地（ページ番号）の順に並ぶ（並び順ではない）', () => {
  const p = newProject();
  const s = [3, 1, 2].map(n => { const sh = addSheet(p, { frame: 'zone' }); sh.seqNo = n; return sh; });
  const c = s.map(sh => connAt(p, sh, 180, 60, 'P24', 0));
  const x = buildXref(p);
  assert.deepEqual(x.byItem.get(c[0].id).refs.map(r => r.page), [1, 2]);
  assert.deepEqual(x.byItem.get(c[2].id).refs.map(r => r.page), [1, 3]);
  // 番地が重なる（別々の盤をまとめた描き直し）：同じ番地・同じ位置は1つにまとめる（Ver1.0 と同じ）
  const q = newProject();
  const t = [1, 2, 1, 2].map(n => { const sh = addSheet(q, { frame: 'zone' }); sh.seqNo = n; return sh; });
  const coil = symAt(q, t[1], 'coil', 110, 130, 'CR1');
  for (const i of [0, 2, 3]) symAt(q, t[i], 'relay_a', 180, 20, 'CR1');
  assert.deepEqual(buildXref(q).byItem.get(coil.id).refs.map(r => `${r.page}-${r.pos}`), ['1-4A', '1-4A', '2-4A']);
  const d = [connAt(q, t[0], 180, 60, 'R', 0), connAt(q, t[2], 180, 60, 'R', 0), connAt(q, t[3], 180, 60, 'R', 0)];
  assert.deepEqual(buildXref(q).byItem.get(d[2].id).refs.map(r => `${r.page}-${r.pos}`), ['1-4A']);
});

test('指摘2：日付が yyyy-MM-dd の形でないと知らせる。桁をそろえていなくても順番は比べる', () => {
  const p = cleanDemo();
  p.info.date = '2026-3-10';
  let d = kinds(p, 'date');
  assert.ok(d.some(r => /順/.test(r.text)), '設計 3/10 ＞ 検図 3/2');
  assert.ok(d.some(r => /yyyy-MM-dd/.test(r.text) && /設計/.test(r.text)));
  p.info.date = '2026-03-01'; p.info.approveDate = '2026/03/05';
  d = kinds(p, 'date');
  assert.equal(d.length, 1);
  assert.ok(/承認/.test(d[0].text) && /yyyy-MM-dd/.test(d[0].text));
  p.info.approveDate = '2026-02-30';
  assert.equal(kinds(p, 'date').length, 1, 'ない日付');
});

test('指摘3：行が上限を超える貼り付けは、切る前に分かる', () => {
  assert.equal(rowsOverflow(Array.from({ length: 24 }, (_, i) => 'X' + i).join('\n') + '\n\n'), 0);
  assert.equal(rowsOverflow(Array.from({ length: 32 }, (_, i) => 'X' + i).join('\n')), 8);
});

test('指摘4：盤種コードの入っていないライブラリを読み込んでも、手元の盤種コードは変わらない', () => {
  const mine = newLibrary();
  mine.panelCodes = [{ code: 'ABC', name: '試験盤' }];
  const old = JSON.parse(serializeLibrary(newLibrary()));
  delete old.panelCodes; delete old.companyInfo; delete old.logo;
  let m = mergeParsedLibrary(mine, parseLibrary(JSON.stringify(old)));
  assert.deepEqual(m.panelCodes, [{ code: 'ABC', name: '試験盤' }]);
  old.panelCodes = [{ code: 'ZZ', name: 'z' }];
  m = mergeParsedLibrary(mine, parseLibrary(JSON.stringify(old)));
  assert.deepEqual(m.panelCodes, [{ code: 'ZZ', name: 'z' }]);
  assert.ok(parseLibrary(JSON.stringify({ app: 'denkicad-lib' })).lib.panelCodes.length >= 5, '手元に何も無いときの既定は残す');
});

test('指摘6：行き先は、まず別のページのいちばん近いものを指す（同じページは、ほかに相手がいないときだけ）', () => {
  const p = newProject();
  const s = ['20', '21', '22'].map(c => addSheet(p, { frame: 'apt', code: c }));
  const top = s.map(sh => connAt(p, sh, 30, 20, 'P24', 270)), bottom = s.map(sh => connAt(p, sh, 30, 262, 'P24', 90));
  const x = buildXref(p);
  assert.equal(fmtRef(x.byItem.get(top[0].id).refs[0]), '21-A1', '手前のページが無ければ、次のページ');
  assert.equal(fmtRef(x.byItem.get(bottom[2].id).refs[0]), '21-F1', '次のページが無ければ、手前のページ');
  assert.equal(fmtRef(x.byItem.get(top[1].id).refs[0]), '20-F1');
  // 相手が同じページにしかいないときは、同じページを指す
  const q = newProject();
  const one = addSheet(q, { frame: 'apt', code: '22' });
  const a = connAt(q, one, 200, 100, 'L+', 0); connAt(q, one, 300, 100, 'L+', 180);
  assert.equal(fmtRef(buildXref(q).byItem.get(a.id).refs[0]), '22-B6');
});

test('指摘8：複製したページのコードは、元のコードの次の空き番号', () => {
  const p = newAptProject();
  addSheet(p, { frame: 'apt', code: '21' }); addSheet(p, { frame: 'apt', code: '22' });
  assert.equal(nextCodeAfter(p, '21'), '23');
  assert.equal(nextCodeAfter(p, '10'), '11');
  assert.equal(nextCodeAfter(p, 'BOM001'), 'BOM002');
  assert.equal(nextCodeAfter(p, ''), '');
  assert.equal(nextCodeAfter(p, 'A1'), '');
});
