// DXF の読み込み（Ver2.1）の確認。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, addSheet, addItem, cleanItem, serializeProject, parseProject, History, DRAFT_MAX } from '../src/core/model.js';
import { renderSheet } from '../src/core/render.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b}`);

// ---------- Task 1：下絵（draft） ----------
const SHAPES = () => [
  { k: 'line', x1: 0, y1: 0, x2: 5, y2: 0, c: 'r', dash: true },
  { k: 'circle', cx: 10, cy: 10, r: 3 },
  { k: 'arc', cx: 20, cy: 10, r: 4, a0: 0, a1: 90 },
  { k: 'poly', pts: [[0, 0], [4, 0], [4, 4]], closed: true, fill: true, c: 'b' },
  { k: 'text', x: 1, y: 2, s: '制御電源', h: 2.5, anchor: 'middle', rot: 90 }
];

test('下絵：形の検証（合わない形は捨てる。色・寄せ・文字の長さをそろえる）', () => {
  const it = cleanItem({ id: 'i1', t: 'draft', x: 0, y: 0, name: 'a.dxf', shapes: [...SHAPES(), { k: 'line', x1: NaN, y1: 0, x2: 1, y2: 1 }, { k: 'bad' }, null, { k: 'poly', pts: [[0, 0]] }, { k: 'circle', cx: 0, cy: 0, r: -1 }] });
  assert.equal(it.shapes.length, 5);
  assert.deepEqual(it.shapes[0], { k: 'line', x1: 0, y1: 0, x2: 5, y2: 0, c: 'r', dash: true });
  assert.deepEqual(it.shapes[1], { k: 'circle', cx: 10, cy: 10, r: 3 });
  assert.deepEqual(it.shapes[4], { k: 'text', x: 1, y: 2, s: '制御電源', h: 2.5, anchor: 'middle', rot: 90 });
  assert.equal(cleanItem({ id: 'i2', t: 'draft', x: 0, y: 0, shapes: [{ k: 'bad' }] }), null);
  assert.equal(cleanItem({ id: 'i2', t: 'draft', x: 0, y: 0, shapes: 'x' }), null);
  const odd = cleanItem({ id: 'i3', t: 'draft', x: 1, y: 2, name: 5, shapes: [{ k: 'text', x: 0, y: 0, s: 'あ'.repeat(600), h: 3, anchor: 'zz', c: 'x', rot: 'q' }, { k: 'line', x1: 0, y1: 0, x2: 1, y2: 1, c: 'x', onclick: 'x' }] });
  assert.equal(odd.name, '');
  assert.equal(odd.shapes[0].s.length, 500);
  assert.deepEqual(Object.keys(odd.shapes[0]).sort(), ['h', 'k', 's', 'x', 'y']);
  assert.deepEqual(odd.shapes[1], { k: 'line', x1: 0, y1: 0, x2: 1, y2: 1 });
  assert.equal(DRAFT_MAX, 60000);
});

test('下絵：保存して読み直せる。描くときは x,y だけずらし、色・破線・文字の向きを保つ', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'aptPlain', title: '下絵', code: '05' });
  const it = addItem(p, s, { t: 'draft', x: 10, y: 20, name: 'a.dxf', shapes: SHAPES(), color: 'k' });
  const { project, dropped } = parseProject(serializeProject(p));
  assert.equal(dropped, 0);
  assert.deepEqual(project.sheets, p.sheets);
  const mine = renderSheet(p, s).filter(q => q.itemId === it.id);
  assert.equal(mine.length, 5);
  const line = mine.find(q => q.k === 'line');
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2, line.color, line.dash, line.layer], [10, 20, 15, 20, 'r', true, 'aux']);
  const arc = mine.find(q => q.k === 'arc');
  assert.deepEqual([arc.cx, arc.cy, arc.r, arc.a0, arc.a1, arc.color], [30, 30, 4, 0, 90, 'k']);
  const poly = mine.find(q => q.k === 'poly');
  assert.deepEqual(poly.pts, [[10, 20], [14, 20], [14, 24]]);
  assert.ok(poly.closed && poly.fill && poly.color === 'b');
  const text = mine.find(q => q.k === 'text');
  assert.deepEqual([text.x, text.y, text.s, text.h, text.rot, text.anchor, text.layer], [11, 22, '制御電源', 2.5, 90, 'middle', 'text']);
});

test('元に戻すの記憶：回数に加えて、合計の文字数でも古いものから捨てる', () => {
  const h = new History(200, 100);
  h.push('a'.repeat(60)); h.push('b'.repeat(60)); h.push('c'.repeat(60));
  assert.equal(h.past.length, 1);
  assert.equal(h.undo('now'), 'c'.repeat(60));
  const big = new History(200, 10);
  big.push('x'.repeat(50));
  assert.equal(big.past.length, 1, '1つは残す');
  const normal = new History(3);
  for (const v of ['1', '2', '3', '4']) normal.push(v);
  assert.deepEqual(normal.past, ['2', '3', '4']);
});

import { draftBox } from '../src/core/model.js';
test('下絵の囲み：全部の形を含み、x,y のずれも入る', () => {
  const b = draftBox({ t: 'draft', x: 10, y: 20, shapes: SHAPES() });
  assert.deepEqual([b.x0, b.y0, b.x1, b.y1], [10, 20, 34, 34]);
});

// ---------- Task 2：DXF を読む ----------
import { decodeDxf, parseDxf, flattenDxf, placeShapes, importDxf, aciColor, cleanMtext } from '../src/core/dxfin.js';
import { toDxf } from '../src/core/dxf.js';
import { buildSampleApt } from '../src/core/sample.js';
import { encodeSjis } from '../src/core/sjis.js';

// 自作の DXF：[コード, 値] の並びから文字列を作る
const pairs = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
function dxf({ ver = 'AC1027', codepage = null, units = null, layers = [], blocks = [], ents = [] } = {}) {
  const L = [[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, ver]];
  if (codepage) L.push([9, '$DWGCODEPAGE'], [3, codepage]);
  if (units !== null) L.push([9, '$INSUNITS'], [70, units]);
  L.push([0, 'ENDSEC'], [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER']);
  for (const l of layers) L.push([0, 'LAYER'], [2, l.name], [70, l.flags || 0], [62, l.color ?? 7], [6, l.ltype || 'CONTINUOUS']);
  L.push([0, 'ENDTAB'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'BLOCKS']);
  const addAll = list => { for (const e of list) for (const q of e) L.push(q); }; // 数が多いので、展開（...）は使わない
  for (const b of blocks) { L.push([0, 'BLOCK'], [8, '0'], [2, b.name], [70, 0], [10, b.base ? b.base[0] : 0], [20, b.base ? b.base[1] : 0]); addAll(b.ents); L.push([0, 'ENDBLK']); }
  L.push([0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']); addAll(ents); L.push([0, 'ENDSEC'], [0, 'EOF']);
  return pairs(L);
}
const E = {
  line: (x1, y1, x2, y2, extra = []) => [[0, 'LINE'], [8, '0'], ...extra, [10, x1], [20, y1], [11, x2], [21, y2]],
  circle: (x, y, r, extra = []) => [[0, 'CIRCLE'], [8, '0'], ...extra, [10, x], [20, y], [40, r]],
  arc: (x, y, r, a0, a1, extra = []) => [[0, 'ARC'], [8, '0'], ...extra, [10, x], [20, y], [40, r], [50, a0], [51, a1]],
  text: (x, y, h, s, extra = []) => [[0, 'TEXT'], [8, '0'], [10, x], [20, y], [40, h], [1, s], ...extra],
  insert: (name, x, y, extra = []) => [[0, 'INSERT'], [8, '0'], [2, name], [10, x], [20, y], ...extra]
};
const flat = (text, opts) => flattenDxf(parseDxf(text), opts);
const bytesOf = s => new TextEncoder().encode(s);

test('DXF：LINE・CIRCLE・ARC・TEXT を読む', () => {
  const r = flat(dxf({ ents: [E.line(0, 0, 10, 0), E.circle(5, 5, 2), E.arc(0, 0, 4, 30, 120), E.text(1, 2, 2, '制御電源', [[72, 1], [11, 6], [21, 2]])] }));
  assert.deepEqual(r.counts, { line: 1, poly: 0, circle: 1, arc: 1, text: 1 });
  assert.deepEqual(r.shapes[0], { k: 'line', x1: 0, y1: 0, x2: 10, y2: 0, layer: '0' });
  assert.deepEqual(r.shapes[2], { k: 'arc', cx: 0, cy: 0, r: 4, a0: 30, a1: 120, layer: '0' });
  const t = r.shapes[3];
  assert.equal(t.s, '制御電源'); assert.equal(t.anchor, 'middle'); assert.equal(t.h, 2);
  near(t.x, 6); near(t.y, 3); // 基線 2 ＋ 高さの半分
});

test('DXF：LWPOLYLINE（閉じる・ふくらみ）と POLYLINE＋VERTEX', () => {
  const lw = [[0, 'LWPOLYLINE'], [8, '0'], [90, 3], [70, 1], [10, 0], [20, 0], [10, 10], [20, 0], [10, 10], [20, 5]];
  const half = [[0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 0], [10, 0], [20, 0], [42, 1], [10, 10], [20, 0]];
  const old = [[0, 'POLYLINE'], [8, '0'], [66, 1], [70, 0], [0, 'VERTEX'], [8, '0'], [10, 1], [20, 1], [0, 'VERTEX'], [8, '0'], [10, 2], [20, 2], [0, 'VERTEX'], [8, '0'], [10, 3], [20, 1], [0, 'SEQEND']];
  const two = [[0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 0], [10, 0], [20, 0], [10, 3], [20, 4]];
  const mesh = [[0, 'POLYLINE'], [8, '0'], [66, 1], [70, 64], [0, 'VERTEX'], [8, '0'], [10, 1], [20, 1], [0, 'SEQEND']];
  const r = flat(dxf({ ents: [lw, half, old, two, mesh] }));
  assert.deepEqual(r.counts, { line: 1, poly: 3, circle: 0, arc: 0, text: 0 });
  assert.deepEqual(r.shapes[0].pts, [[0, 0], [10, 0], [10, 5]]);
  assert.equal(r.shapes[0].closed, true);
  // ふくらみ 1 ＝ (0,0) から (10,0) への半円（進む向きの右側＝下にふくらむ）
  const arc = r.shapes[1].pts;
  assert.ok(arc.length > 8);
  for (const [x, y] of arc) near(Math.hypot(x - 5, y), 5, 1e-6);
  assert.ok(arc.every(q => q[1] <= 1e-9));
  assert.deepEqual(r.shapes[2].pts, [[1, 1], [2, 2], [3, 1]]);
  assert.equal(r.skipped.POLYLINE, 1);
});

test('DXF：MTEXT の書式を取り、行に分ける。記号（%%c・\\U+）を直す', () => {
  assert.equal(cleanMtext('{\\fMS Gothic|b0|i0;制御\\P電源}'), '制御\n電源');
  assert.equal(cleanMtext('\\A1;\\H2.5x;AC200V\\~50Hz \\S1/2; \\\\ \\LX\\l'), 'AC200V 50Hz 1/2 \\ X');
  const mt = [[0, 'MTEXT'], [8, '0'], [10, 10], [20, 20], [40, 2], [71, 1], [3, '{\\fMS Gothic;制御'], [1, '\\P%%c22 \\U+96FB\\U+6E90}']];
  const r = flat(dxf({ ents: [mt] }));
  assert.deepEqual(r.shapes.map(s => s.s), ['制御', 'φ22 電源']);
  near(r.shapes[0].y, 19); near(r.shapes[1].y, 19 - 2 * 1.67, 1e-6);
  assert.equal(r.shapes[0].anchor, 'start');
});

test('DXF：画層の色・線種・絞り込み', () => {
  const layers = [{ name: 'WIRE', color: 1 }, { name: 'DASH', color: 5, ltype: 'DASHED' }, { name: 'OFF', color: -7 }, { name: 'FROZEN', color: 7, flags: 1 }];
  const on = name => [[8, name]];
  const text = dxf({ layers, ents: [
    [[0, 'LINE'], [8, 'WIRE'], [10, 0], [20, 0], [11, 1], [21, 0]],
    [[0, 'LINE'], [8, 'DASH'], [10, 0], [20, 1], [11, 1], [21, 1]],
    [[0, 'LINE'], [8, 'DASH'], [62, 3], [6, 'CONTINUOUS'], [10, 0], [20, 2], [11, 1], [21, 2]],
    [[0, 'LINE'], [8, 'OFF'], [10, 0], [20, 3], [11, 1], [21, 3]]
  ] });
  const doc = parseDxf(text);
  assert.equal(doc.layers.get('OFF').off, true);
  assert.equal(doc.layers.get('FROZEN').off, true);
  assert.equal(doc.layers.get('WIRE').off, false);
  const all = flattenDxf(doc);
  assert.deepEqual(all.shapes.map(s => [s.c || 'k', !!s.dash]), [['r', false], ['b', true], ['k', false], ['k', false]]);
  assert.deepEqual([...all.byLayer], [['WIRE', 1], ['DASH', 2], ['OFF', 1]]);
  const some = flattenDxf(doc, { layers: new Set(['DASH']) });
  assert.equal(some.shapes.length, 2);
  assert.equal(all.byLayer.get('DASH'), 2, '絞っても、画層ごとの数は全部の数');
  assert.deepEqual([aciColor(1), aciColor(5), aciColor(7), aciColor(140), aciColor(30)], ['r', 'b', 'k', 'b', 'k']);
});

test('DXF：INSERT（基点・倍率・回転・入れ子・属性）。自分自身を呼ぶブロックでも止まる', () => {
  const blocks = [
    { name: 'B1', base: [1, 1], ents: [E.line(1, 1, 2, 1, [[62, 0]])] },
    { name: 'B2', ents: [E.insert('B1', 0, 0), E.circle(0, 0, 1)] },
    { name: 'LOOP', ents: [E.line(0, 0, 1, 0), E.insert('LOOP', 1, 0)] }
  ];
  const withAttr = [[0, 'INSERT'], [8, '0'], [66, 1], [2, 'B1'], [10, 0], [20, 0], [0, 'ATTRIB'], [8, '0'], [10, 5], [20, 5], [40, 2], [1, 'CR1'], [2, 'TAG'], [0, 'SEQEND']];
  const r = flat(dxf({ blocks, ents: [E.insert('B1', 10, 10, [[41, 2], [42, 2], [50, 90], [62, 1]]), E.insert('B2', 100, 0), withAttr, E.insert('LOOP', 0, 50), E.insert('NONE', 0, 0)] }));
  const a = r.shapes[0];
  near(a.x1, 10); near(a.y1, 10); near(a.x2, 10); near(a.y2, 12);
  assert.equal(a.c, 'r', 'BYBLOCK は挿入の色');
  const inB2 = r.shapes.slice(1, 3);
  near(inB2[0].x1, 100); near(inB2[0].x2, 101); assert.equal(inB2[1].k, 'circle'); near(inB2[1].cx, 100);
  assert.ok(r.shapes.some(s => s.k === 'text' && s.s === 'CR1'));
  assert.ok(r.shapes.filter(s => s.k === 'line' && s.y1 === 50).length <= 9, '入れ子は 8 段まで');
  assert.equal(r.skipped['INSERT（ブロックなし）'], 1);
});

test('DXF：左右反転・縦横で倍率の違うブロックの円・円弧は折れ線になる', () => {
  const blocks = [{ name: 'S', ents: [E.arc(0, 0, 2, 0, 90), E.circle(5, 0, 1)] }];
  const r = flat(dxf({ blocks, ents: [E.insert('S', 0, 0, [[41, -1]]), E.insert('S', 0, 20, [[41, 2], [42, 1]])] }));
  assert.deepEqual(r.shapes.map(s => s.k), ['poly', 'poly', 'poly', 'poly']);
  const arc = r.shapes[0].pts;
  near(arc[0][0], -2); near(arc[0][1], 0); near(arc.at(-1)[0], 0); near(arc.at(-1)[1], 2);
  assert.ok(r.shapes[1].closed);
  // 押し出し方向が負（鏡像）の円：x が反転する
  const m = flat(dxf({ ents: [E.circle(5, 0, 1, [[230, -1]])] })).shapes[0];
  assert.ok((m.k === 'circle' && Math.abs(m.cx + 5) < 1e-9) || (m.k === 'poly' && m.pts.every(q => Math.abs(Math.hypot(q[0] + 5, q[1]) - 1) < 1e-6)));
});

test('DXF：読まない図形は数える。ペーパー空間は数えない。ELLIPSE・SPLINE・SOLID・寸法は折れ線に', () => {
  const blocks = [{ name: '*D1', ents: [E.line(0, 0, 5, 0), E.text(2, 1, 1, '5')] }];
  const ents = [
    [[0, 'HATCH'], [8, '0']], [[0, 'POINT'], [8, '0'], [10, 0], [20, 0]], [[0, 'LINE'], [8, '0'], [67, 1], [10, 0], [20, 0], [11, 1], [21, 1]],
    [[0, 'ELLIPSE'], [8, '0'], [10, 0], [20, 0], [11, 4], [21, 0], [40, 0.5], [41, 0], [42, 6.283185307179586]],
    [[0, 'SPLINE'], [8, '0'], [10, 0], [20, 0], [10, 1], [20, 2], [10, 3], [20, 0]],
    [[0, 'SOLID'], [8, '0'], [10, 0], [20, 0], [11, 1], [21, 0], [12, 0], [22, 1], [13, 1], [23, 1]],
    [[0, 'DIMENSION'], [8, '0'], [2, '*D1'], [10, 0], [20, 0]]
  ];
  const r = flat(dxf({ blocks, ents }));
  assert.deepEqual(r.skipped, { HATCH: 1, POINT: 1 });
  assert.deepEqual(r.shapes.map(s => s.k), ['poly', 'poly', 'poly', 'line', 'text']);
  assert.ok(r.shapes[0].closed && r.shapes[0].pts.every(q => Math.abs((q[0] / 4) ** 2 + (q[1] / 2) ** 2 - 1) < 1e-6));
  assert.deepEqual(r.shapes[2].pts, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.ok(r.shapes[2].fill);
});

test('DXF：文字コード（UTF-8・Shift_JIS・\\U+XXXX）と、読めないファイルの文言', () => {
  const body = { ents: [E.text(0, 0, 2, '制御電源')] };
  assert.equal(decodeDxf(bytesOf(dxf({ ver: 'AC1027', ...body }))).encoding, 'utf-8');
  const sj = decodeDxf(encodeSjis(dxf({ ver: 'AC1015', codepage: 'ANSI_932', ...body })));
  assert.equal(sj.encoding, 'shift_jis');
  assert.equal(flat(sj.text).shapes[0].s, '制御電源');
  const noHint = decodeDxf(encodeSjis(dxf({ ver: 'AC1009', ...body })));
  assert.equal(flat(noHint.text).shapes[0].s, '制御電源', '手がかりが無ければ UTF-8、だめなら Shift_JIS');
  assert.equal(flat(dxf({ ents: [E.text(0, 0, 2, '\\U+5236\\U+5FA1 %%d %%p')] })).shapes[0].s, '制御 ° ±');
  assert.throws(() => decodeDxf(bytesOf('AutoCAD Binary DXF\r\n\x1a\0')), /バイナリ/);
  assert.throws(() => decodeDxf(new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x33, 0x32, 0, 0, 0, 3, 5, 9])), /DWG/);
  assert.throws(() => parseDxf('これは DXF ではありません\n'), /DXF/);
  assert.throws(() => decodeDxf(new Uint8Array(0)), /空/);
});

test('DXF：壊れた入力でも落ちない（途中で切れる・コードが数字でない・数値が読めない）', () => {
  const good = dxf({ ents: [E.line(0, 0, 10, 0), E.circle(5, 5, 2)] });
  const cut = good.slice(0, good.indexOf('CIRCLE') + 10);
  assert.equal(flat(cut).shapes.length, 1);
  const badCode = good.replace('  0\r\nCIRCLE', 'xx\r\nCIRCLE');
  assert.doesNotThrow(() => flat(badCode));
  const nan = flat(dxf({ ents: [E.line('abc', 0, 10, 0), E.circle(5, 5, 'x'), E.line(0, 0, 1, 1)] }));
  assert.equal(nan.shapes.length, 1);
  assert.equal(nan.skipped['数値が読めない図形'], 2);
  const none = flat(dxf({ ents: [] }));
  assert.deepEqual(none.shapes, []);
});

test('DXF：図形が 60,000 個を超えたら、分かる文言で断る', () => {
  const many = Array.from({ length: 60001 }, (_, i) => E.line(i, 0, i, 1));
  assert.throws(() => flat(dxf({ ents: many })), /多すぎ/);
  // ブロックを何度も置く形でも同じ
  const blocks = [{ name: 'M', ents: Array.from({ length: 300 }, (_, i) => E.line(i, 0, i, 1)) }];
  assert.throws(() => flat(dxf({ blocks, ents: Array.from({ length: 201 }, (_, i) => E.insert('M', 0, i)) })), /多すぎ/);
});

test('placeShapes：枠に合わせる（中央・y を反転・円弧の向き・文字の高さ）', () => {
  const src = flat(dxf({ ents: [E.line(0, 0, 800, 0), E.line(0, 0, 0, 400), E.arc(400, 200, 100, 0, 90), E.text(100, 300, 10, 'A', [[50, 30]])] })).shapes;
  const r = placeShapes(src, { mode: 'fit' });
  near(r.scale, 0.4875);
  assert.deepEqual([r.x, r.y], [15, 40]);
  const [bottom, left, arc, text] = r.shapes;
  assert.deepEqual([bottom.x1, bottom.y1, bottom.x2, bottom.y2], [0, 195, 390, 195]);
  assert.deepEqual([left.x1, left.y1, left.x2, left.y2], [0, 195, 0, 0]);
  assert.deepEqual([arc.cx, arc.cy, arc.r, arc.a0, arc.a1], [195, 97.5, 48.75, 270, 0]);
  near(text.h, 10 * 0.4875 * 1.25, 0.01); assert.equal(text.rot, 330);
  assert.ok(!('layer' in bottom));
});

test('placeShapes：原寸・インチ・倍率。大きさが 0 でも数が壊れない', () => {
  const src = flat(dxf({ ents: [E.line(100, 100, 110, 100), E.line(100, 100, 100, 105)] })).shapes;
  let r = placeShapes(src, { mode: 'scale' });
  assert.deepEqual([r.scale, r.x, r.y, r.shapes[0].x2, r.shapes[1].y1, r.shapes[1].y2], [1, 15, 15, 10, 5, 0]);
  r = placeShapes(src, { mode: 'scale', unitMm: 25.4, scale: 0.5 });
  near(r.scale, 12.7); near(r.shapes[0].x2, 127);
  const dot = placeShapes(flat(dxf({ ents: [E.text(5, 5, 2, 'x')] })).shapes, { mode: 'fit' });
  assert.ok(Number.isFinite(dot.scale) && Number.isFinite(dot.shapes[0].x) && Number.isFinite(dot.x));
  const vert = placeShapes(flat(dxf({ ents: [E.line(0, 0, 0, 100)] })).shapes, { mode: 'fit' });
  near(vert.scale, 2.45);
  assert.deepEqual(placeShapes([], { mode: 'fit' }).shapes, []);
});

test('importDxf：バイト列から、置くものの元と、画面に出す情報まで', () => {
  const r = importDxf(bytesOf(dxf({ units: 1, layers: [{ name: 'A', color: 1 }], ents: [[[0, 'LINE'], [8, 'A'], [10, 0], [20, 0], [11, 10], [21, 0]], E.circle(5, 5, 2), [[0, 'HATCH'], [8, '0']]] })), { mode: 'scale' });
  assert.equal(r.info.version, 'AC1027');
  assert.equal(r.info.unitMm, 25.4);
  assert.deepEqual(r.info.layers, [{ name: 'A', count: 1, off: false }, { name: '0', count: 1, off: false }]);
  assert.deepEqual(r.info.skipped, { HATCH: 1 });
  assert.equal(r.item.shapes.length, 2);
  const it = cleanItem({ id: 'i1', t: 'draft', name: 'x', color: 'k', ...r.item });
  assert.equal(it.shapes.length, 2);
  near(it.shapes[0].x2 - it.shapes[0].x1, 254);
  assert.throws(() => importDxf(bytesOf(dxf({ ents: [E.line(0, 0, 1, 1)] })), { layers: new Set(['なし']) }), /図形がありません/);
});

test('往復：このCADが書き出した DXF（AutoCAD 向け・Jw_cad 向け）を読み戻せる', () => {
  const p = buildSampleApt();
  const prims = renderSheet(p, p.sheets[3]);
  for (const target of ['autocad', 'jwcad']) {
    const bytes = toDxf([{ name: 'p', prims }], { target });
    const { text } = decodeDxf(bytes);
    const r = flat(text);
    const strings = r.shapes.filter(s => s.k === 'text').map(s => s.s);
    for (const w of ['電源系統図', 'サンプル工業株式会社', 'ELB1', 'クレーン地上盤図面']) assert.ok(strings.includes(w), `${target} ${w}`);
    // 2点の折れ線（配線など）は、線として読む
    const two = q => q.k === 'poly' && q.pts.length === 2 && !q.closed;
    assert.equal(r.counts.line, prims.filter(q => (q.k === 'line' || two(q)) && !q.screenOnly).length, target);
    assert.equal(r.counts.text, prims.filter(q => q.k === 'text' && !q.screenOnly).length, target);
    const placed = placeShapes(r.shapes, { mode: 'scale' });
    near(placed.scale, 1);
    // 外枠（400×277）の大きさのまま戻る
    const it = cleanItem({ id: 'i1', t: 'draft', name: 'x', color: 'k', ...placed });
    assert.ok(it.shapes.length > 100);
  }
});

// ---------- Task 3：ばらす ----------
import { explodeDraft } from '../src/core/dxfin.js';

test('explodeDraft：線・折れ線の辺・円・文字を1つずつの物にし、円弧・塗りは残す', () => {
  const it = { id: 'i1', t: 'draft', x: 100, y: 50, name: 'a', color: 'k', shapes: [
    { k: 'line', x1: 0, y1: 0, x2: 5, y2: 0, c: 'r', dash: true },
    { k: 'poly', pts: [[0, 0], [4, 0], [4, 4], [0, 4]], closed: true },
    { k: 'poly', pts: [[0, 0], [1, 0], [1, 1]], closed: true, fill: true },
    { k: 'circle', cx: 10, cy: 10, r: 3, c: 'b' },
    { k: 'arc', cx: 20, cy: 10, r: 4, a0: 0, a1: 90 },
    { k: 'text', x: 10, y: 20, s: 'ABCD', h: 2, anchor: 'middle', rot: 80 },
    { k: 'text', x: 30, y: 20, s: '電源', h: 4, anchor: 'end' }
  ] };
  const { items, rest } = explodeDraft(it);
  assert.deepEqual(items.map(i => i.t), ['line', 'line', 'line', 'line', 'line', 'circle', 'text', 'text']);
  assert.deepEqual(items[0], { t: 'line', x1: 100, y1: 50, x2: 105, y2: 50, dash: true, color: 'r' });
  assert.deepEqual(items[4], { t: 'line', x1: 100, y1: 54, x2: 100, y2: 50, dash: false, color: 'k' }, '閉じた折れ線は最後の辺も');
  assert.deepEqual(items[5], { t: 'circle', cx: 110, cy: 60, r: 3, dash: false, color: 'b' });
  assert.equal(items[6].rot, 90);
  near(items[6].x, 110); near(items[6].y, 70 - (4 * 0.55 * 2) / 2, 1e-9); // 向き 90°（下向き）に、幅の半分だけ戻る
  near(items[7].x, 130 - 2 * 4); assert.equal(items[7].rot, 0); assert.equal(items[7].text, '電源');
  assert.deepEqual(rest.map(s => s.k), ['poly', 'arc']);
  assert.deepEqual(rest[1], { k: 'arc', cx: 120, cy: 60, r: 4, a0: 0, a1: 90 });
  for (const i of items) assert.ok(cleanItem({ id: 'x1', ...i }), i.t);
});

// ---------- 最終レビューの指摘 ----------
import { hitTest } from '../src/ui/tools.js';
import { readDxf, buildDraft } from '../src/core/dxfin.js';

test('指摘1：下絵は形の近くを押したときだけ選ばれ、上に描いた線・配線の方が先に選ばれる', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'aptPlain', code: '05' });
  const d = addItem(p, s, { t: 'draft', x: 20, y: 20, name: 'a', color: 'k', shapes: [
    { k: 'line', x1: 0, y1: 0, x2: 300, y2: 0 }, { k: 'line', x1: 0, y1: 200, x2: 300, y2: 200 },
    { k: 'poly', pts: [[0, 0], [0, 200]] }, { k: 'circle', cx: 150, cy: 100, r: 30 }, { k: 'text', x: 50, y: 150, s: 'ABCD', h: 4 }
  ] });
  const line = addItem(p, s, { t: 'line', x1: 100, y1: 20, x2: 200, y2: 20, dash: false, color: 'k' }); // 下絵の線の真上
  const wire = addItem(p, s, { t: 'wire', pts: [[60, 120], [120, 120]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  const hit = (x, y) => { const h = hitTest(p, s, x, y, 1.5); return h ? h.id : null; };
  assert.equal(hit(150, 20), line.id, '重なっていれば、上に描いた線');
  assert.equal(hit(90, 120.5), wire.id);
  assert.equal(hit(250, 20.5), d.id, '下絵の線の上');
  assert.equal(hit(170, 150), d.id, '下絵の円の上（中心から 30）');
  assert.equal(hit(72, 170), d.id, '下絵の文字の上');
  assert.equal(hit(100, 80), null, '下絵の囲みの中でも、形の無い所は何も選ばない');
  assert.equal(hit(170, 120), null, '円の内側の何もない所');
});

test('指摘2：図形が 60,000 個を超えても、画層の一覧までは出せる（上限は置くときに見る）', () => {
  const ents = Array.from({ length: 60010 }, (_, i) => [[0, 'LINE'], [8, 'FROZEN'], [10, i], [20, 0], [11, i], [21, 1]]);
  ents.push([[0, 'LINE'], [8, 'WANT'], [10, 0], [20, 5], [11, 9], [21, 5]]);
  const { doc, info } = readDxf(bytesOf(dxf({ layers: [{ name: 'FROZEN', flags: 1 }, { name: 'WANT' }], ents })));
  assert.equal(info.total, 60011);
  assert.deepEqual(info.layers, [{ name: 'FROZEN', count: 60010, off: true }, { name: 'WANT', count: 1, off: false }]);
  assert.equal(buildDraft(doc, info, {}).item.shapes.length, 1);
  assert.throws(() => buildDraft(doc, info, { layers: new Set(['FROZEN', 'WANT']) }), /多すぎ/);
});

test('指摘3：見えない属性（70 の 1）・見えない図形（60=1）は読まない', () => {
  const blocks = [{ name: 'B', ents: [E.line(0, 0, 1, 0)] }];
  const ins = [[0, 'INSERT'], [8, '0'], [66, 1], [2, 'B'], [10, 0], [20, 0],
    [0, 'ATTRIB'], [8, '0'], [10, 5], [20, 5], [40, 2], [1, 'かくし'], [2, 'T1'], [70, 1],
    [0, 'ATTRIB'], [8, '0'], [10, 5], [20, 9], [40, 2], [1, 'みえる'], [2, 'T2'], [70, 0], [0, 'SEQEND']];
  const r = flat(dxf({ blocks, ents: [ins, E.line(0, 10, 5, 10, [[60, 1]]), E.text(0, 20, 2, 'かくし文字', [[60, 1]])] }));
  assert.deepEqual(r.shapes.filter(s => s.k === 'text').map(s => s.s), ['みえる']);
  assert.equal(r.counts.line, 1);
});

test('指摘4：MTEXT の段落の書式（\\\\pxqc; など）を取る。改行は大文字の \\\\P だけ', () => {
  assert.equal(cleanMtext('\\pxqc;TITLE'), 'TITLE');
  assert.equal(cleanMtext('\\pi-3,l3,t3;1.\tItem\\Pnext'), '1. Item\nnext');
  assert.equal(cleanMtext('A^IB^JC^MD'), 'A B\nCD');
  assert.equal(cleanMtext('path\\\\pump'), 'path\\pump', '\\\\\\\\ のあとの p は文字');
});

test('指摘5：小さくても展開すると膨大になる DXF は、固まらずに断る', () => {
  const blocks = [];
  for (let d = 0; d < 8; d++) blocks.push({ name: 'N' + d, ents: Array.from({ length: 30 }, (_, i) => (d === 7 ? [[0, 'POINT'], [8, '0'], [10, i], [20, 0]] : E.insert('N' + (d + 1), i, 0))) });
  const t0 = Date.now();
  assert.throws(() => flat(dxf({ blocks, ents: [E.insert('N0', 0, 0)] })), /多すぎ/);
  assert.ok(Date.now() - t0 < 5000, `すぐに止まる（${Date.now() - t0}ms）`);
  // 点の合計にも上限
  const big = [[0, 'LWPOLYLINE'], [8, '0'], [90, 20000], [70, 0]];
  for (let i = 0; i < 20000; i++) big.push([10, i], [20, i % 2], [42, 1]);
  assert.throws(() => flat(dxf({ ents: [big, big] })), /多すぎ/);
});

test('指摘6：TEXT の両端そろえ（72=3・5）は、始点から左寄せ', () => {
  const r = flat(dxf({ ents: [E.text(10, 20, 2, 'FIT', [[72, 5], [11, 50], [21, 20]]), E.text(10, 30, 2, 'ALIGNED', [[72, 3], [11, 50], [21, 30]])] }));
  assert.deepEqual(r.shapes.map(s => [s.x, s.anchor]), [[10, 'start'], [10, 'start']]);
});

test('指摘7：塗った丸（幅つきの2点の折れ線）は、塗った円として読む。このCADが書き出した接続の黒丸も戻る', () => {
  const dot = [[0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 1], [43, 1], [10, 9.5], [20, 0], [42, 1], [10, 10.5], [20, 0], [42, 1]];
  const ring = [[0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 1], [43, 0.2], [10, 5], [20, 0], [42, 1], [10, 15], [20, 0], [42, 1]];
  const r = flat(dxf({ ents: [dot, ring] }));
  assert.deepEqual(r.shapes[0], { k: 'circle', cx: 10, cy: 0, r: 1, fill: true, layer: '0' });
  assert.deepEqual([r.shapes[1].k, r.shapes[1].r, !!r.shapes[1].fill], ['circle', 5, false]);
  const p = buildSampleApt();
  const prims = renderSheet(p, p.sheets[5]); // 入力回路：T字の黒丸がある
  const dots = prims.filter(q => q.k === 'circle' && q.fill).length;
  assert.ok(dots >= 3);
  const back = flat(decodeDxf(toDxf([{ name: 'p', prims }], { target: 'autocad' })).text);
  assert.equal(back.shapes.filter(s => s.k === 'circle' && s.fill).length, dots);
  const placed = placeShapes(back.shapes, { mode: 'scale' });
  const it = cleanItem({ id: 'i1', t: 'draft', name: 'x', color: 'k', ...placed });
  assert.equal(it.shapes.filter(s => s.k === 'circle' && s.fill).length, dots);
  const sh = addSheet(p, { frame: 'aptPlain', code: '06' });
  const placedItem = addItem(p, sh, { t: 'draft', name: 'x', color: 'k', ...placed });
  assert.equal(renderSheet(p, sh).filter(q => q.itemId === placedItem.id && q.k === 'circle' && q.fill).length, dots);
  assert.ok(explodeDraft(placedItem).rest.some(s => s.k === 'circle' && s.fill), '塗った円は、ばらしても下絵のまま残す');
});

test('指摘9：途中で切れた・読めない行がある DXF は、そのことが分かる', () => {
  const good = dxf({ ents: [E.line(0, 0, 10, 0), E.circle(5, 5, 2)] });
  assert.equal(readDxf(bytesOf(good)).info.truncated, false);
  assert.equal(readDxf(bytesOf(good.slice(0, good.indexOf('CIRCLE') + 10))).info.truncated, true);
  assert.equal(readDxf(bytesOf(good.replace('  0\r\nCIRCLE', 'xx\r\nCIRCLE'))).info.truncated, true);
  // 入れ子が深すぎるブロックは、読めなかったものとして数える
  const blocks = Array.from({ length: 10 }, (_, d) => ({ name: 'D' + d, ents: [E.line(d, 0, d, 1), ...(d < 9 ? [E.insert('D' + (d + 1), 0, 0)] : [])] }));
  const r = flat(dxf({ blocks, ents: [E.insert('D0', 0, 0)] }));
  assert.equal(r.skipped['入れ子が深すぎるブロック'], 1);
});

// ---------- Ver2.2：DWG の判定、文字の幅の倍率 ----------
import { isDwg } from '../src/core/dxfin.js';
import { primToSvg } from '../src/ui/view.js';

test('isDwg：DWG のファイルを見分ける（DXF・ほかのファイルは違う）', () => {
  assert.equal(isDwg(new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x33, 0x32, 0, 0, 0, 3, 5, 9])), true);
  assert.equal(isDwg(bytesOf(dxf({ ents: [E.line(0, 0, 1, 1)] }))), false);
  assert.equal(isDwg(bytesOf('AC1032 と書いた文書。SECTION もある')), false);
  assert.equal(isDwg(new Uint8Array(0)), false);
});

test('文字の幅の倍率：TEXT の 41、無ければ文字スタイルの 41。置いても・保存しても・描いても残る', () => {
  const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
  const text = P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'STYLE'], [0, 'STYLE'], [2, 'NARROW'], [70, 0], [40, 0], [41, 0.8], [3, 'msgothic.ttc'], [0, 'STYLE'], [2, 'Standard'], [70, 0], [40, 0], [41, 1], [0, 'ENDTAB'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'TEXT'], [8, '0'], [10, 0], [20, 0], [40, 2], [1, 'A'], [41, 0.7], [7, 'NARROW'],
    [0, 'TEXT'], [8, '0'], [10, 0], [20, 5], [40, 2], [1, 'B'], [7, 'NARROW'],
    [0, 'TEXT'], [8, '0'], [10, 0], [20, 10], [40, 2], [1, 'C'], [7, 'Standard'],
    [0, 'MTEXT'], [8, '0'], [10, 0], [20, 15], [40, 2], [71, 1], [1, 'D'], [7, 'NARROW'],
    [0, 'ENDSEC'], [0, 'EOF']]);
  const shapes = flat(text).shapes;
  assert.deepEqual(shapes.map(s => [s.s, s.wf]), [['A', 0.7], ['B', 0.8], ['C', undefined], ['D', 0.8]]);
  const placed = placeShapes(shapes, { mode: 'scale' });
  assert.deepEqual(placed.shapes.map(s => s.wf), [0.7, 0.8, undefined, 0.8]);
  const it = cleanItem({ id: 'i1', t: 'draft', name: 'x', color: 'k', ...placed });
  assert.deepEqual(it.shapes.map(s => s.wf), [0.7, 0.8, undefined, 0.8]);
  assert.equal(cleanItem({ id: 'i2', t: 'draft', x: 0, y: 0, shapes: [{ k: 'text', x: 0, y: 0, s: 'x', h: 2, wf: 99 }, { k: 'text', x: 0, y: 0, s: 'y', h: 2, wf: 'a' }] }).shapes.every(s => !('wf' in s)), true, '極端な値・数でない値は使わない');
  const p = newProject();
  const sh = addSheet(p, { frame: 'aptPlain', code: '05' });
  const placedItem = addItem(p, sh, { t: 'draft', name: 'x', color: 'k', ...placed });
  const prims = renderSheet(p, sh).filter(q => q.itemId === placedItem.id);
  assert.deepEqual(prims.map(q => q.wf), [0.7, 0.8, undefined, 0.8]);
  const svg = primToSvg(prims[0]);
  assert.match(svg, /scale\(0\.7[ ,]1\)/);
  assert.ok(!/scale\(/.test(primToSvg(prims[2])));
  // DXF に書き出すと 41 が出る
  const out = new TextDecoder('latin1').decode(toDxf([{ name: 'p', prims }], { target: 'autocad' }));
  assert.equal((out.match(/\r\n 41\r\n0\.7\r\n/g) || []).length, 1);
  assert.equal((out.match(/\r\n 41\r\n0\.8\r\n/g) || []).length, 2);
});

// ---------- Ver2.2 レビューの指摘 ----------
test('指摘5：DWG の中に「SECTION」という文字があっても、DWG と見分ける', () => {
  const dwg = new Uint8Array([...bytesOf('AC1015'), 0, 0, 0, 0, 0, 1, ...bytesOf('SECTION A-A'), 0, 9]);
  assert.equal(isDwg(dwg), true);
  assert.throws(() => decodeDxf(dwg), /DWG/);
  assert.equal(isDwg(bytesOf('AC1032\r\nSECTION')), false);
});

test('指摘6：埋め込みの図形（101 のあと）の値を、文字の幅の倍率と取り違えない', () => {
  const attr = [[0, 'INSERT'], [8, '0'], [66, 1], [2, 'B'], [10, 0], [20, 0],
    [0, 'ATTRIB'], [8, '0'], [10, 5], [20, 5], [40, 2], [1, 'CR1'], [2, 'TAG'], [70, 0], [101, 'Embedded Object'], [10, 99], [20, 99], [40, 9], [41, 5.0], [1, 'うめこみ'],
    [0, 'SEQEND']];
  const r = flat(dxf({ blocks: [{ name: 'B', ents: [E.line(0, 0, 1, 0)] }], ents: [attr] }));
  const t = r.shapes.find(s => s.k === 'text');
  assert.equal(t.s, 'CR1'); assert.equal(t.wf, undefined); near(t.x, 5); assert.equal(t.h, 2);
});

test('指摘7：ばらした文字は幅の倍率を持たないので、寄せの基準は倍率なしの幅で決める', () => {
  const { items } = explodeDraft({ id: 'i1', t: 'draft', x: 0, y: 0, name: 'a', color: 'k', shapes: [{ k: 'text', x: 100, y: 10, s: 'ABCD', h: 2, anchor: 'end', wf: 1.5 }] });
  near(items[0].x, 100 - 4 * 0.55 * 2);
});
