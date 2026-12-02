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

// ---------- Task 2：内蔵の図記号 ----------
import { BUILTIN, makeBoxSymbol, symbolWorld, resolveSymbol } from '../src/core/symbols.js';

const onGrid = v => Math.abs(v / 2.5 - Math.round(v / 2.5)) < 1e-9;

test('BUILTIN：全部の図記号の端子が 2.5mm の刻みに乗る', () => {
  const ids = Object.keys(BUILTIN);
  assert.ok(ids.length >= 32, `図記号 ${ids.length}個`);
  for (const id of ids) {
    const d = BUILTIN[id];
    assert.ok(d.shapes.length > 0, id + ' に形がある');
    assert.ok(d.pins.length > 0, id + ' に端子がある');
    for (const p of d.pins) assert.ok(onGrid(p.x) && onGrid(p.y), `${id} の端子 ${p.name} (${p.x},${p.y})`);
    assert.equal(new Set(d.pins.map(p => p.name)).size, d.pins.length, id + ' の端子名が重ならない');
  }
});

test('BUILTIN：role と prefix が上の表どおり', () => {
  const expect = {
    relay_a: ['acc', 'CR'], relay_b: ['acc', 'CR'], mc_main1: ['acc', 'MC'], mc_main3: ['acc', 'MC'],
    pb_a: ['solo', 'PB'], pb_b: ['solo', 'PB'], sel_sw: ['solo', 'SS'], ls_a: ['solo', 'LS'], ls_b: ['solo', 'LS'],
    timer_a: ['acc', 'TR'], thr_b: ['acc', 'THR'], coil: ['body', 'CR'], mc_coil: ['body', 'MC'], timer_coil: ['body', 'TR'],
    thr_heater: ['body', 'THR'], brake: ['solo', 'BR'], lamp: ['solo', 'PL'], buzzer: ['solo', 'BZ'], fan: ['solo', 'FAN'],
    nfb2: ['solo', 'NFB'], nfb3: ['solo', 'NFB'], cp: ['solo', 'CP'], fuse: ['solo', 'F'], trans: ['solo', 'TR'],
    ground: ['solo', ''], motor3: ['solo', 'M'], resistor: ['solo', 'R'], diode: ['solo', 'D'], capacitor: ['solo', 'C'],
    surge: ['solo', 'SK'], terminal: ['solo', ''], node: ['solo', '']
  };
  for (const [id, [role, prefix]] of Object.entries(expect)) {
    assert.ok(BUILTIN[id], id + ' がある');
    assert.equal(BUILTIN[id].role, role, id + ' の role');
    assert.equal(BUILTIN[id].prefix, prefix, id + ' の prefix');
  }
  assert.equal(BUILTIN.mc_main3.pins.length, 6);
  assert.equal(BUILTIN.thr_heater.pins.length, 6);
  assert.deepEqual(BUILTIN.motor3.pins.map(p => p.name), ['U', 'V', 'W', 'E']);
  assert.equal(BUILTIN.terminal.pins.length, 1);
});

test('symbolWorld：relay_a を rot 90 で置くと端子が縦に並ぶ', () => {
  const w = symbolWorld(BUILTIN.relay_a, { x: 100, y: 100, rot: 90, mir: false, tag: 'CR1' });
  assert.equal(w.pins.length, 2);
  near(w.pins[0].x, w.pins[1].x);
  near(Math.abs(w.pins[0].y - w.pins[1].y), 10);
});

test('symbolWorld：{tag} が記号に置き換わる', () => {
  const w = symbolWorld(BUILTIN.coil, { x: 0, y: 0, rot: 0, mir: false, tag: 'CR3' });
  const texts = w.shapes.filter(s => s.k === 'text').map(s => s.s);
  assert.ok(texts.includes('CR3'), texts.join(','));
  assert.ok(!texts.some(t => t.includes('{tag}')));
});

test('makeBoxSymbol：左3・右3の端子名と位置、箱が端子名を全部囲む', () => {
  const d = makeBoxSymbol({ id: 'inv', name: 'インバータ', left: ['R', 'S', 'T'], right: ['U', 'V', 'W'] });
  assert.deepEqual(d.pins.map(p => p.name), ['R', 'S', 'T', 'U', 'V', 'W']);
  for (const p of d.pins) assert.ok(onGrid(p.x) && onGrid(p.y), `${p.name} (${p.x},${p.y})`);
  const L = d.pins.slice(0, 3), R = d.pins.slice(3);
  assert.ok(L.every(p => p.x < 0) && R.every(p => p.x > 0));
  near(L[1].y - L[0].y, 5);
  const box = d.shapes.find(s => s.k === 'rect');
  for (const t of d.shapes.filter(s => s.k === 'text' && ['R', 'S', 'T', 'U', 'V', 'W'].includes(s.s))) {
    assert.ok(t.x > box.x && t.x < box.x + box.w && t.y > box.y && t.y < box.y + box.h, `端子名 ${t.s} が箱の中`);
  }
  assert.equal(d.role, 'solo');
});

test('resolveSymbol：図面の独自図記号 → 内蔵 の順', () => {
  const p = newProject();
  assert.equal(resolveSymbol(p, 'coil'), BUILTIN.coil);
  p.symbols.my = { ...BUILTIN.coil, id: 'my', custom: true };
  assert.equal(resolveSymbol(p, 'my').id, 'my');
  assert.equal(resolveSymbol(p, 'nothing'), null);
});
