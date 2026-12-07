// シートの見つけ方（実物の図面集に合わせた作り直し）の確認。実行： npm test
// - 図枠は用紙の形（縦横の比がおよそ 1.38〜1.50。縦置きはその逆）の長方形・ブロック
// - 1 つの図面集に、倍率の違う図枠（10 倍・4 倍・等倍など）が混ざる
// - 盤の外形（縦長の長方形）や機械のブロックが同じ大きさで並んでいても、図枠にしない
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf } from '../src/core/dxfin.js';
import { indexEntities, detectSheets, flattenSheet } from '../src/core/sheets.js';
import { openDxf } from '../src/core/dxfjob.js';

const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
const dxf = (ents, blocks = []) => P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'BLOCKS'], ...blocks, [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], ...ents, [0, 'ENDSEC'], [0, 'EOF']]);
const rect = (x, y, w, h, layer = '0') => [[0, 'LWPOLYLINE'], [8, layer], [90, 4], [70, 1], [10, x], [20, y], [10, x + w], [20, y], [10, x + w], [20, y + h], [10, x], [20, y + h]];
const lines = (x, y, n, len = 10) => Array.from({ length: n }, (_, i) => [[0, 'LINE'], [8, 'W'], [10, x + i * 0.5], [20, y], [11, x + i * 0.5], [21, y + len]]).flat();
const detect = ents => { const doc = parseDxf(dxf(ents)); const ix = indexEntities(doc); return { doc, ix, d: detectSheets(doc, ix) }; };

test('倍率の違う図枠（10 倍・4 倍・等倍）が混ざっていても、どれもシートにする。図形の多いシートが小さい枠にあってもよい', () => {
  const { doc, d } = detect([
    ...rect(0, 0, 4000, 2770), ...lines(100, 100, 5), ...rect(5000, 0, 4000, 2770), ...lines(5100, 100, 5), ...rect(10000, 0, 4000, 2770), ...lines(10100, 100, 5),
    ...rect(0, -2000, 1600, 1110), ...lines(100, -1900, 300), ...rect(3000, -2000, 400, 277), ...lines(3010, -1990, 10)]);
  assert.equal(d.method, 'rect');
  assert.equal(d.sheets.length, 5);
  assert.deepEqual(d.sheets.map(s => s.shapes).sort((a, b) => a - b), [6, 6, 6, 11, 301]);
  assert.equal(d.outside, 0);
  assert.deepEqual(d.size, [4000, 2770], '大きさは、いちばん多い図枠のもの');
  const heavy = d.sheets.find(s => s.shapes === 301);
  assert.equal(flattenSheet(doc, d, heavy).shapes.length, 301);
  assert.equal(new Set(d.sheets.map(s => s.id)).size, 5);
});

test('用紙の形でない長方形（盤の外形など）が同じ大きさで並んでいても、シートにしない', () => {
  const ents = [];
  for (let k = 0; k < 4; k++) ents.push(...rect(k * 1300, 0, 1200, 2150), ...lines(k * 1300 + 50, 100, 50));
  const { d } = detect(ents);
  assert.equal(d.method, 'none');
  assert.equal(d.sheets.length, 1);
});

test('用紙の形でないブロック（機械の部品など）が並んでいても、シートにしない', () => {
  const ents = [];
  for (let k = 0; k < 40; k++) ents.push([0, 'INSERT'], [8, '0'], [2, 'KIKAI'], [10, (k % 8) * 700], [20, Math.floor(k / 8) * 900]);
  const blk = [[0, 'BLOCK'], [2, 'KIKAI'], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 541.5], [21, 700], [0, 'LINE'], [8, '0'], [10, 0], [20, 700], [11, 541.5], [21, 0], [0, 'ENDBLK']];
  const doc = parseDxf(dxf(ents, blk));
  assert.equal(detectSheets(doc, indexEntities(doc)).method, 'none');
});

test('図枠の中の、用紙の形の長方形（小さな枠・凡例）は、別のシートにしない。図形は外側のシートに入る', () => {
  const { d } = detect([
    ...rect(0, 0, 4000, 2770), ...lines(100, 100, 5), ...rect(2000, 1000, 400, 277), ...lines(2010, 1010, 7),
    ...rect(5000, 0, 4000, 2770), ...lines(5100, 100, 5)]);
  assert.equal(d.sheets.length, 2);
  assert.deepEqual(d.sheets.map(s => s.shapes).sort((a, b) => a - b), [6, 14]);
});

test('縦置きの図枠（A3 縦など）・ブロックの図枠（縦横の比 √2）も見つける', () => {
  const ents = [];
  for (let k = 0; k < 4; k++) ents.push(...rect(k * 16000, 0, 14850, 21000), ...lines(k * 16000 + 100, 100, 20));
  assert.equal(detect(ents).d.sheets.length, 4);
  const ins = [];
  for (let k = 0; k < 6; k++) ins.push([0, 'INSERT'], [8, '0'], [2, 'A3'], [10, k * 5000], [20, 0], ...lines(k * 5000 + 100, 100, 9));
  const blk = [[0, 'BLOCK'], [2, 'A3'], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 4435.2], [21, 3137.5], [0, 'ENDBLK']];
  const doc = parseDxf(dxf(ins, blk));
  const d = detectSheets(doc, indexEntities(doc));
  assert.equal(d.method, 'block');
  assert.equal(d.sheets.length, 6);
  assert.ok(d.sheets.every(s => s.shapes === 10));
});

test('図枠が 1 つだけの図面は、全体で 1 枚（枠の外の図形を落とさない）', () => {
  const { d } = detect([...rect(0, 0, 400, 277), ...lines(10, 10, 30), ...lines(900, 10, 5)]);
  assert.equal(d.method, 'none');
  assert.equal(d.sheets[0].shapes, 36);
});

test('開いたときのまとめ：形が多すぎて 1 枚に入らないシートには印（over）が付く', () => {
  const text = dxf([...rect(0, 0, 4000, 2770), ...lines(100, 100, 5), ...rect(5000, 0, 4000, 2770), ...lines(5100, 100, 40)]);
  const job = openDxf(new TextEncoder().encode(text), { perSheet: 20 });
  assert.deepEqual(job.info.sheets.map(s => s.over), [false, true]);
  assert.equal(job.info.perSheet, 20);
});
