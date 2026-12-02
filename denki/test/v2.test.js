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
