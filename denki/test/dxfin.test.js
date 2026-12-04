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
