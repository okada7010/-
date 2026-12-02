// 計算部分（画面なし）の確認。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, addSheet, addItem, sheetNo, serializeProject, parseProject, History } from '../src/core/model.js';
import { xform, bboxOf, distPointSeg, onSegment } from '../src/core/geom.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b}`);
const nearPt = (a, b, eps = 1e-6) => { near(a[0], b[0], eps); near(a[1], b[1], eps); };

// ---------- Task 1：model・geom ----------
test('newProject と addSheet：ページの番号は並び順、seqNo で上書きできる', () => {
  const p = newProject();
  const s = [addSheet(p, { frame: 'zone' }), addSheet(p, { frame: 'ladder' }), addSheet(p, { frame: 'zone' })];
  assert.deepEqual(s.map(x => sheetNo(p, x)), [1, 2, 3]);
  s[1].seqNo = 11;
  assert.equal(sheetNo(p, s[1]), 11);
  assert.equal(s[0].scale, 1);
  assert.deepEqual(s[0].items, []);
});

test('addItem：id が重複しない', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  const a = addItem(p, s, { t: 'text', x: 1, y: 1, text: 'A', h: 3.5 });
  const b = addItem(p, s, { t: 'text', x: 1, y: 1, text: 'B', h: 3.5 });
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.id, s.id);
});

test('serialize→parse で同じ内容', () => {
  const p = newProject();
  p.info.name = '試し';
  const s = addSheet(p, { frame: 'ladder', title: '制御回路' });
  addItem(p, s, { t: 'sym', sym: 'coil', x: 100, y: 50, rot: 0, mir: false, tag: 'CR3', part: null, attrs: { 型式: 'MY2N' }, color: 'k' });
  addItem(p, s, { t: 'wire', pts: [[10, 10], [20, 10]], no: 'R1', size: '2□', style: 'solid', color: 'r', showNo: true });
  const { project, dropped } = parseProject(serializeProject(p));
  assert.equal(dropped, 0);
  assert.deepEqual(project.sheets, p.sheets);
  assert.deepEqual(project.info, p.info);
});

test('parseProject：別アプリは読まない', () => {
  assert.throws(() => parseProject('{"app":"zosaku3dcad","sheets":[]}'), /電気図面CADのファイルではありません/);
  assert.throws(() => parseProject('壊れた'), /電気図面CADのファイルではありません|読めません/);
});

test('parseProject：座標が数値でない item は捨てて dropped に数える', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  addItem(p, s, { t: 'text', x: 1, y: 1, text: 'OK', h: 3.5 });
  const raw = JSON.parse(serializeProject(p));
  raw.sheets[0].items.push({ id: 'ix', t: 'text', x: 'a', y: 1, text: 'NG' });
  raw.sheets[0].items.push({ id: 'iy', t: 'unknown', x: 1, y: 1 });
  raw.sheets[0].items.push({ id: 'iz', t: 'wire', pts: [[1, 2], [3]] });
  const { project, dropped } = parseProject(JSON.stringify(raw));
  assert.equal(project.sheets[0].items.length, 1);
  assert.equal(dropped, 3);
});

test('parseProject：seq は既存の id より大きくなる', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  addItem(p, s, { t: 'text', x: 1, y: 1, text: 'A', h: 3.5 });
  const raw = JSON.parse(serializeProject(p));
  raw.sheets[0].items[0].id = 'i900';
  raw.seq = 2;
  const { project } = parseProject(JSON.stringify(raw));
  const it = addItem(project, project.sheets[0], { t: 'text', x: 2, y: 2, text: 'B', h: 3.5 });
  assert.ok(Number(it.id.slice(1)) > 900);
});

test('History：元に戻す・やり直し・新しい操作でやり直しが消える', () => {
  const h = new History();
  h.push('A'); h.push('B');
  assert.equal(h.undo('C'), 'B');
  assert.equal(h.redo('B'), 'C');
  h.undo('C'); h.push('X');
  assert.equal(h.redo('Y'), null);
  assert.equal(h.canUndo, true);
});

test('xform：rot 90 で [10,0] が [0,10]', () => {
  nearPt(xform({ x: 0, y: 0, rot: 90, mir: false }, [10, 0]), [0, 10]);
  nearPt(xform({ x: 100, y: 50, rot: 180, mir: false }, [10, 0]), [90, 50]);
});

test('xform：mir で x が反転してから回る（mir+rot 90 で [10,0] → [0,-10]）', () => {
  nearPt(xform({ x: 0, y: 0, rot: 90, mir: true }, [10, 0]), [0, -10]);
  nearPt(xform({ x: 0, y: 0, rot: 0, mir: true }, [10, 5]), [-10, 5]);
});

test('onSegment：線分の途中・端・外', () => {
  assert.equal(onSegment([5, 0], [0, 0], [10, 0]), true);
  assert.equal(onSegment([10, 0], [0, 0], [10, 0]), true);
  assert.equal(onSegment([11, 0], [0, 0], [10, 0]), false);
  assert.equal(onSegment([5, 0.5], [0, 0], [10, 0]), false);
  near(distPointSeg([5, 3], [0, 0], [10, 0]), 3);
  assert.deepEqual(bboxOf([[1, 5], [3, 2]]), { x0: 1, y0: 2, x1: 3, y1: 5 });
});
