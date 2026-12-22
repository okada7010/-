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
import { BUILTIN, makeBoxSymbol, symbolWorld, resolveSymbol, tagPrefix } from '../src/core/symbols.js';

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
  const d = { ...BUILTIN.coil, shapes: [...BUILTIN.coil.shapes, { k: 'text', x: 0, y: 0, s: '{tag}', h: 2, anchor: 'middle' }] };
  const w = symbolWorld(d, { x: 0, y: 0, rot: 0, mir: false, tag: 'CR3' });
  const texts = w.shapes.filter(s => s.k === 'text').map(s => s.s);
  assert.ok(texts.includes('CR3'), texts.join(','));
  assert.ok(!texts.some(t => t.includes('{tag}')));
});

test('JIS C 0617 の形：コイルは四角、a接点は線3本、b接点は受けの線つき、遮断器は ×', () => {
  assert.ok(BUILTIN.coil.shapes.some(s => s.k === 'rect') && !BUILTIN.coil.shapes.some(s => s.k === 'circle'));
  assert.ok(!BUILTIN.relay_a.shapes.some(s => s.k === 'circle'));
  assert.equal(BUILTIN.relay_a.shapes.length, 3);
  assert.equal(BUILTIN.relay_b.shapes.length, 4);
  // a接点の刃は線の下（動くと上へ）、b接点の刃は線の上
  assert.ok(BUILTIN.relay_a.shapes[1].y2 > 0 && BUILTIN.relay_b.shapes[1].y2 < 0);
  // 刃の支点は右（規格の縦向きの図を反時計回りに 90° 回した形）
  assert.equal(BUILTIN.relay_a.shapes[1].x1, 2);
  assert.equal(tagPrefix(BUILTIN.brake, 'iec'), 'Q');
  assert.equal(BUILTIN.nfb3.shapes.filter(s => s.k === 'line' && !s.dash).length, 3 * 5);
  assert.ok(BUILTIN.pb_a.shapes.some(s => s.dash));
  assert.ok(BUILTIN.node.shapes[0].fill);
});

test('tagPrefix：機器の記号の頭を JIS C 0452-2 の書き方に読み替える', () => {
  assert.equal(tagPrefix(BUILTIN.coil, 'jem'), 'CR');
  assert.equal(tagPrefix(BUILTIN.coil, 'iec'), 'K');
  assert.equal(tagPrefix(BUILTIN.mc_main3, 'iec'), 'Q');
  assert.equal(tagPrefix(BUILTIN.nfb3, 'iec'), 'Q');
  assert.equal(tagPrefix(BUILTIN.ls_a, 'iec'), 'B');
  assert.equal(tagPrefix(BUILTIN.ground, 'iec'), '');
  // 部品に決めた頭が図記号と同じなら読み替え、独自の頭ならそのまま
  assert.equal(tagPrefix(BUILTIN.coil, 'iec', 'CR'), 'K');
  assert.equal(tagPrefix(BUILTIN.coil, 'iec', 'RY'), 'RY');
  assert.equal(tagPrefix({ prefix: 'INV' }, 'iec'), 'INV');
  assert.equal(tagPrefix(null, 'iec', 'X'), 'X');
});

test('tagStyle：保存・読込で残り、知らない値は今までの書き方に戻る', () => {
  const p = newProject();
  assert.equal(p.info.tagStyle, 'jem');
  p.info.tagStyle = 'iec';
  assert.equal(parseProject(serializeProject(p)).project.info.tagStyle, 'iec');
  p.info.tagStyle = 'zzz';
  assert.equal(parseProject(serializeProject(p)).project.info.tagStyle, 'jem');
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

// ---------- Task 3：図枠と位置 ----------
import { SHEET, BORDER, TITLE_H, LADDER_PITCH, LADDER_Y0, locate, frameShapes, fmtDate, ladderLineY, busSegments } from '../src/core/frame.js';

const texts = prims => prims.filter(p => p.k === 'text').map(p => p.s);

test('locate：ゾーン枠の左上の区画は 1A、右下は 8E', () => {
  const s = { frame: 'zone' };
  assert.equal(locate(s, BORDER.x + 8, BORDER.y + 8), '1A');
  assert.equal(locate(s, BORDER.x + BORDER.w - 2, BORDER.y + BORDER.h - TITLE_H - 2), '8E');
  assert.equal(locate(s, 120, 120), locate(s, 121, 121));
});

test('locate：ラダー枠の左列の最初の行は 00、右列の最初は 16、行の間は近い方', () => {
  const s = { frame: 'ladder' };
  assert.equal(locate(s, 100, ladderLineY(0)), '00');
  assert.equal(locate(s, 300, ladderLineY(0)), '16');
  assert.equal(locate(s, 100, ladderLineY(7) + LADDER_PITCH * 0.4), '07');
  assert.equal(locate(s, 100, ladderLineY(7) + LADDER_PITCH * 0.6), '08');
  assert.equal(locate(s, 300, ladderLineY(15)), '31');
  assert.equal(LADDER_Y0, ladderLineY(0));
  assert.equal(locate({ frame: 'cover' }, 100, 100), '');
});

test('frameShapes：表題欄に客先・図面名称・工番・図面番号・番地の文字が出る', () => {
  const p = newProject();
  Object.assign(p.info, { customer: 'サンプル工業', jobNo: 'J-001', dwgPrefix: 'D100' });
  addSheet(p, { frame: 'zone' });
  const s = addSheet(p, { frame: 'zone', title: '昇降モータ回路' });
  s.dwgNo = 'D100-0013';
  const t = texts(frameShapes(p, s));
  for (const v of ['サンプル工業 殿', '昇降モータ回路', 'J-001', 'D100-0013', '2', '株式会社APT', 'CUSTOMER', 'SEQ. NO.']) {
    assert.ok(t.includes(v), `「${v}」がある（${t.join('|')}）`);
  }
  for (const v of ['1', '8', 'A', 'E']) assert.ok(t.includes(v), `区画の ${v}`);
  assert.ok(frameShapes(p, s).every(q => q.layer === 'frame'));
  const t2 = texts(frameShapes(p, s, { company: '○○制御', labels: { customer: '客先' } }));
  assert.ok(t2.includes('○○制御') && t2.includes('客先'));
});

test('frameShapes：改訂が5件あると、新しい順に3件だけ出る（表紙は6件まで）', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'ladder' });
  for (let i = 1; i <= 5; i++) s.revisions.push({ no: String(i), text: `改訂${i}`, date: '2026-12-0' + i, drawn: '岡田', checked: '', approved: '' });
  const t = texts(frameShapes(p, s));
  for (const v of ['改訂5', '改訂4', '改訂3']) assert.ok(t.includes(v), v);
  for (const v of ['改訂2', '改訂1']) assert.ok(!t.includes(v), v + ' は出ない');
  assert.ok(t.includes('2026年12月05日'));
  const c = addSheet(p, { frame: 'cover' });
  for (let i = 1; i <= 8; i++) c.revisions.push({ no: String(i), text: `表紙改訂${i}`, date: '', drawn: '', checked: '', approved: '' });
  const tc = texts(frameShapes(p, c));
  assert.equal(tc.filter(v => v.startsWith('表紙改訂')).length, 6);
  assert.ok(!tc.includes('表紙改訂2'));
});

test('fmtDate：yyyy年MM月dd日', () => {
  assert.equal(fmtDate('2026-12-02'), '2026年12月02日');
  assert.equal(fmtDate(''), '');
  assert.equal(fmtDate('2026年12月02日'), '2026年12月02日');
});

test('busSegments：ラダー枠の母線は名前のあるものだけ、縦の線分', () => {
  const s = { frame: 'ladder', buses: ['R1', 'S1', '', ''] };
  const b = busSegments(s);
  assert.deepEqual(b.map(x => x.name), ['R1', 'S1']);
  assert.equal(b[0].a[0], b[0].b[0]);
  assert.ok(b[0].a[1] < ladderLineY(0) && b[0].b[1] > ladderLineY(15));
  assert.deepEqual(busSegments({ frame: 'zone', buses: ['R1'] }), []);
  assert.equal(SHEET.w, 420);
});

// ---------- Task 4：つながりと線番 ----------
import { sheetPins, junctions, buildNets, setWireNo, followPins, moveItems } from '../src/core/net.js';

function oneSheet(frame = 'zone') {
  const p = newProject();
  const s = addSheet(p, { frame });
  const sym = (sym, x, y, tag = '', extra = {}) => addItem(p, s, { t: 'sym', sym, x, y, rot: 0, mir: false, tag, part: null, attrs: {}, color: 'k', ...extra });
  const wire = (pts, extra = {}) => addItem(p, s, { t: 'wire', pts, no: '', size: '', style: 'solid', color: 'k', showNo: false, ...extra });
  return { p, s, sym, wire };
}
const netWith = (r, id) => r.nets.find(n => n.items.has(id));

test('buildNets：端子と線の端がつながる', () => {
  const { p, s, sym, wire } = oneSheet();
  const a = sym('relay_a', 100, 100, 'CR1');           // 端子 95,100 / 105,100
  const c = sym('coil', 130, 100, 'CR2');              // 端子 125,100 / 135,100
  const w = wire([[105, 100], [125, 100]]);
  const r = buildNets(p);
  const n = netWith(r, w.id);
  assert.ok(n.items.has(a.id) && n.items.has(c.id));
  assert.deepEqual(sheetPins(p, s).filter(q => q.itemId === a.id).map(q => [q.x, q.y]), [[95, 100], [105, 100]]);
});

test('buildNets：線の端が別の線の途中に乗るとつながり、junctions に出る', () => {
  const { p, s, wire } = oneSheet();
  const w1 = wire([[50, 50], [150, 50]]);
  const w2 = wire([[100, 50], [100, 80]]);
  const r = buildNets(p);
  assert.equal(r.netOf.get(w1.id), r.netOf.get(w2.id));
  assert.deepEqual(junctions(p, s), [[100, 50]]);
});

test('buildNets：交差しただけの線はつながらず、黒丸もない', () => {
  const { p, s, wire } = oneSheet();
  const w1 = wire([[50, 50], [150, 50]]);
  const w2 = wire([[100, 20], [100, 80]]);
  const r = buildNets(p);
  assert.notEqual(r.netOf.get(w1.id), r.netOf.get(w2.id));
  assert.deepEqual(junctions(p, s), []);
});

test('buildNets：rot 90 の relay_a の端子に引いた線がつながる', () => {
  const { p, sym, wire } = oneSheet();
  const a = sym('relay_a', 100, 100, 'CR1', { rot: 90 });   // 端子 100,95 / 100,105
  const w = wire([[100, 105], [100, 130]]);
  const w2 = wire([[100, 95], [60, 95]]);
  const r = buildNets(p);
  assert.ok(netWith(r, w.id).items.has(a.id));
  assert.ok(netWith(r, w2.id).items.has(a.id));
  assert.notEqual(r.netOf.get(w.id), r.netOf.get(w2.id), '接点の両側は別のネット');
});

test('buildNets：別ページの同じ信号名のページ間接続は同じネット', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'zone' }), s2 = addSheet(p, { frame: 'zone' });
  addItem(p, s1, { t: 'conn', x: 200, y: 50, rot: 0, signal: 'R5', color: 'k' });
  const w1 = addItem(p, s1, { t: 'wire', pts: [[100, 50], [200, 50]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  addItem(p, s2, { t: 'conn', x: 30, y: 80, rot: 0, signal: 'R5', color: 'k' });
  const w2 = addItem(p, s2, { t: 'wire', pts: [[30, 80], [90, 80]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  const r = buildNets(p);
  assert.equal(r.netOf.get(w1.id), r.netOf.get(w2.id));
  assert.equal(netWith(r, w1.id).sheets.size, 2);
  assert.equal(netWith(r, w1.id).no, 'R5');
});

test('buildNets：ラダー枠の母線に触れる線は母線名の線番、同じ名前の母線は別ページでも同じネット', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'ladder' }), s2 = addSheet(p, { frame: 'ladder' });
  s1.buses = ['R1', 'S1', '', '']; s2.buses = ['R1', 'S1', '', ''];
  const w1 = addItem(p, s1, { t: 'wire', pts: [[32.5, 55], [80, 55]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  const w2 = addItem(p, s2, { t: 'wire', pts: [[32.5, 70], [80, 70]], no: '', size: '', style: 'solid', color: 'k', showNo: false });
  const r = buildNets(p);
  assert.equal(netWith(r, w1.id).no, 'R1');
  assert.equal(r.netOf.get(w1.id), r.netOf.get(w2.id));
  assert.deepEqual(r.warnings.filter(w => w.kind === 'dupNo'), []);
});

test('setWireNo：同じネットの全部の線が同じ線番になる', () => {
  const { p, wire } = oneSheet();
  const w1 = wire([[50, 50], [150, 50]]);
  const w2 = wire([[100, 50], [100, 80]]);
  const w3 = wire([[100, 80], [140, 80]]);
  setWireNo(p, w3.id, 'R1A');
  assert.deepEqual([w1.no, w2.no, w3.no], ['R1A', 'R1A', 'R1A']);
  assert.equal(netWith(buildNets(p), w1.id).no, 'R1A');
});

test('buildNets：別ネットに同じ線番があると dupNo', () => {
  const { p, wire } = oneSheet();
  wire([[50, 50], [150, 50]], { no: 'X1' });
  wire([[50, 90], [150, 90]], { no: 'X1' });
  const d = buildNets(p).warnings.filter(w => w.kind === 'dupNo');
  assert.equal(d.length, 1);
  assert.equal(d[0].no, 'X1');
});

test('followPins：部品を右に 10 動かすと、端子につながる線の端も 10 動き、線は縦横のまま', () => {
  const { p, s, sym, wire } = oneSheet();
  const a = sym('relay_a', 100, 100, 'CR1');
  const w = wire([[60, 120], [60, 100], [95, 100]]);       // 縦→横で左の端子へ
  const w2 = wire([[105, 100], [140, 100]]);               // 右の端子から横
  moveItems(p, s, new Set([a.id]), 10, 0);
  assert.equal(a.x, 110);
  assert.deepEqual(w.pts, [[60, 120], [60, 100], [105, 100]]);
  assert.deepEqual(w2.pts, [[115, 100], [140, 100]]);
  moveItems(p, s, new Set([a.id]), 0, 10);                 // 縦に動かすと横の線は折れて縦横を保つ
  const ortho = pts => pts.slice(1).every((q, i) => q[0] === pts[i][0] || q[1] === pts[i][1]);
  assert.ok(ortho(w.pts), JSON.stringify(w.pts));
  assert.ok(ortho(w2.pts), JSON.stringify(w2.pts));
  assert.deepEqual(w2.pts[0], [115, 110]);
  assert.deepEqual(w.pts[w.pts.length - 1], [105, 110]);
  assert.equal(typeof followPins, 'function');
});

// ---------- Task 5：相手先番号 ----------
import { buildXref, fmtRef } from '../src/core/xref.js';

function ladderProject() {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'ladder' }), s2 = addSheet(p, { frame: 'ladder' });
  const put = (s, sym, x, y, tag) => addItem(p, s, { t: 'sym', sym, x, y, rot: 0, mir: false, tag, part: null, attrs: {}, color: 'k' });
  return { p, s1, s2, put };
}

test('buildXref：コイル CR3 と2ページにある接点 CR3 が互いを指す', () => {
  const { p, s1, s2, put } = ladderProject();
  const coil = put(s1, 'coil', 150, ladderLineY(7), 'CR3');
  const a1 = put(s1, 'relay_a', 80, ladderLineY(2), 'CR3');
  const a2 = put(s2, 'relay_b', 300, ladderLineY(1), 'CR3');
  const x = buildXref(p);
  assert.deepEqual(x.byItem.get(coil.id).self, { page: 1, pos: '07' });
  assert.deepEqual(x.byItem.get(coil.id).refs, [{ page: 1, pos: '02' }, { page: 2, pos: '17' }]);
  assert.deepEqual(x.byItem.get(a1.id).refs, [{ page: 1, pos: '07' }]);
  assert.deepEqual(x.byItem.get(a2.id).refs, [{ page: 1, pos: '07' }]);
  assert.equal(fmtRef(x.byItem.get(a2.id).refs[0]), '1-07');
  assert.deepEqual(x.warnings, []);
});

test('buildXref：接点を別のページにコピーすると、コイル側の一覧に増える', () => {
  const { p, s1, s2, put } = ladderProject();
  const coil = put(s1, 'coil', 150, ladderLineY(3), 'CR1');
  put(s1, 'relay_a', 80, ladderLineY(1), 'CR1');
  assert.equal(buildXref(p).byItem.get(coil.id).refs.length, 1);
  const src = s1.items.find(i => i.sym === 'relay_a');
  addItem(p, s2, { ...src, id: undefined, x: 80, y: ladderLineY(9) });
  assert.deepEqual(buildXref(p).byItem.get(coil.id).refs, [{ page: 1, pos: '01' }, { page: 2, pos: '09' }]);
});

test('buildXref：ページを並べ替えると番号が付け直される', () => {
  const { p, s1, put } = ladderProject();
  const coil = put(s1, 'coil', 150, ladderLineY(3), 'CR1');
  const a = put(s1, 'relay_a', 80, ladderLineY(1), 'CR1');
  assert.equal(fmtRef(buildXref(p).byItem.get(a.id).refs[0]), '1-03');
  p.sheets.reverse();
  assert.equal(fmtRef(buildXref(p).byItem.get(a.id).refs[0]), '2-03');
  assert.deepEqual(buildXref(p).byItem.get(coil.id).self, { page: 2, pos: '03' });
});

test('buildXref：コイルのない接点は noBody、同じ記号のコイル2つは dupBody、押しボタンには何も出さない', () => {
  const { p, s1, put } = ladderProject();
  put(s1, 'relay_a', 80, ladderLineY(1), 'CR9');
  put(s1, 'coil', 150, ladderLineY(4), 'CR5');
  put(s1, 'coil', 150, ladderLineY(5), 'CR5');
  const pb = put(s1, 'pb_a', 60, ladderLineY(6), 'PB1');
  const x = buildXref(p);
  assert.deepEqual(x.warnings.map(w => [w.kind, w.tag]).sort(), [['dupBody', 'CR5'], ['noBody', 'CR9']]);
  assert.equal(x.byItem.has(pb.id), false);
});

test('buildXref：ページ間接続 R5 は相手のページ・位置を指す', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'zone' }), s2 = addSheet(p, { frame: 'zone' });
  const c1 = addItem(p, s1, { t: 'conn', x: 380, y: 200, rot: 0, signal: 'R5', color: 'k' });
  const c2 = addItem(p, s2, { t: 'conn', x: 30, y: 40, rot: 0, signal: 'R5', color: 'k' });
  const x = buildXref(p);
  assert.deepEqual(x.byItem.get(c1.id).refs, [{ page: 2, pos: '1A' }]);
  assert.deepEqual(x.byItem.get(c2.id).refs, [{ page: 1, pos: '8D' }]);
});

// ---------- Task 6：描画リストと目次 ----------
import { renderSheet } from '../src/core/render.js';
import { tocRows } from '../src/core/toc.js';

test('renderSheet：コイルの右に相手先の2段の枠と、ページ番号・位置の文字', () => {
  const { p, s1, s2, put } = ladderProject();
  s1.buses = ['R1', 'S1', '', ''];
  const coil = put(s1, 'coil', 150, ladderLineY(5), 'CR3');
  put(s2, 'relay_a', 80, ladderLineY(2), 'CR3');
  put(s2, 'relay_a', 80, ladderLineY(4), 'CR3');
  const prims = renderSheet(p, s1);
  const mine = prims.filter(q => q.itemId === coil.id);
  const boxes = mine.filter(q => q.k === 'rect' && q.xref);
  assert.equal(boxes.length, 4, '2件×2段');
  const t = mine.filter(q => q.k === 'text').map(q => q.s);
  for (const v of ['CR3', '2', '02', '04']) assert.ok(t.includes(v), `${v} (${t.join(',')})`);
  assert.ok(boxes.every(b => b.x > 172), 'ラダー枠では母線の右の説明欄に出る');
});

test('renderSheet：接点の上に 13-07 形式の文字', () => {
  const { p, s1, s2, put } = ladderProject();
  put(s1, 'coil', 150, ladderLineY(7), 'CR3');
  const a = put(s2, 'relay_a', 80, ladderLineY(2), 'CR3');
  const ref = renderSheet(p, s2).filter(q => q.itemId === a.id && q.k === 'text' && q.s === '1-07');
  assert.equal(ref.length, 1);
  assert.ok(ref[0].y < a.y, '接点より上');
});

test('renderSheet：T字の分岐に黒丸が1つ、交差には出ない', () => {
  const { p, s, wire } = oneSheet();
  wire([[50, 50], [150, 50]]);
  wire([[100, 50], [100, 80]]);
  wire([[120, 20], [120, 90]]);
  const dots = renderSheet(p, s).filter(q => q.k === 'circle' && q.fill && q.layer === 'wire');
  assert.equal(dots.length, 1);
  assert.deepEqual([dots[0].cx, dots[0].cy], [100, 50]);
});

test('renderSheet：赤の線は color r の prim になる', () => {
  const { p, s, wire } = oneSheet();
  const w = wire([[50, 50], [150, 50]], { color: 'r', no: 'R1A', showNo: true, size: '2□' });
  const mine = renderSheet(p, s).filter(q => q.itemId === w.id);
  assert.ok(mine.some(q => q.k === 'poly' && q.color === 'r' && q.layer === 'wire'));
  const t = mine.filter(q => q.k === 'text').map(q => q.s);
  assert.ok(t.includes('R1A') && t.includes('2□'));
});

test('renderSheet：要確認の丸は screenOnly', () => {
  const { p, s1, put } = ladderProject();
  const a = put(s1, 'relay_a', 80, ladderLineY(1), 'CR9');
  const warn = renderSheet(p, s1).filter(q => q.screenOnly);
  assert.ok(warn.length >= 1);
  assert.ok(warn.every(q => q.color === 'r' && q.layer === 'aux'));
  assert.ok(warn.some(q => q.itemId === a.id));
});

test('tocRows：表紙を除いた並び順、最新の改訂番号', () => {
  const p = newProject();
  addSheet(p, { frame: 'cover', title: '表紙' });
  const a = addSheet(p, { frame: 'zone', title: '電源回路' });
  const b = addSheet(p, { frame: 'ladder', title: '制御回路' });
  b.dwgNo = 'D-0003';
  b.revisions.push({ no: '1', text: '', date: '', drawn: '', checked: '', approved: '' }, { no: '2', text: '', date: '', drawn: '', checked: '', approved: '' });
  assert.deepEqual(tocRows(p).map(r => [r.item, r.title, r.dwgNo, r.page, r.rev]), [[1, '電源回路', '', 2, ''], [2, '制御回路', 'D-0003', 3, '2']]);
  const cover = renderSheet(p, p.sheets[0]).filter(q => q.k === 'text').map(q => q.s);
  assert.ok(cover.includes('目次') && cover.includes('電源回路') && cover.includes('制御回路'));
  assert.ok(a);
});

// ---------- Task 7：共通ライブラリと独自図記号 ----------
import { newLibrary, parseLibrary, serializeLibrary, validateSymbol, registerSymbol, registerPartFromItem, embedUsed, outdated, updateToLatest, ensureSymbol, ensurePart } from '../src/core/library.js';

const mySym = (extra = {}) => ({
  id: 'my_relay', name: '独自リレー接点', cat: '独自', role: 'acc', prefix: 'CR',
  shapes: [{ k: 'line', x1: -5, y1: 0, x2: -1, y2: 0 }, { k: 'line', x1: 1, y1: 0, x2: 5, y2: 0 }, { k: 'circle', cx: 0, cy: -2, r: 1 }],
  pins: [{ name: '1', x: -5, y: 0 }, { name: '2', x: 5, y: 0 }],
  tagPos: { x: 0, y: -4, anchor: 'middle' }, refPos: { x: 0, y: -7, anchor: 'middle' }, ...extra
});

test('registerSymbol：同じ id で登録し直すと version が上がる', () => {
  const lib = newLibrary();
  assert.equal(registerSymbol(lib, mySym()).version, 1);
  assert.equal(registerSymbol(lib, mySym({ name: '直した' })).version, 2);
  assert.equal(lib.symbols.my_relay.name, '直した');
  assert.equal(lib.symbols.my_relay.custom, true);
  assert.equal(lib.company, '株式会社APT');
});

test('validateSymbol：shapes なし・端子名の重複はエラー', () => {
  assert.deepEqual(validateSymbol(mySym()), []);
  assert.ok(validateSymbol(mySym({ shapes: [] })).length > 0);
  assert.ok(validateSymbol(mySym({ pins: [{ name: '1', x: -5, y: 0 }, { name: '1', x: 5, y: 0 }] })).some(e => e.includes('端子名')));
  assert.ok(validateSymbol(mySym({ id: '' })).length > 0);
  assert.ok(validateSymbol(mySym({ shapes: [{ k: 'line', x1: 'a', y1: 0, x2: 1, y2: 0 }] })).length > 0);
  assert.ok(validateSymbol(mySym({ role: 'xxx' })).length > 0);
});

test('embedUsed→serialize→parse：ライブラリのない状態でも独自図記号の形と端子が同じ', () => {
  const lib = newLibrary();
  registerSymbol(lib, mySym());
  const p = newProject();
  const s = addSheet(p, { frame: 'ladder' });
  const it = addItem(p, s, { t: 'sym', sym: 'my_relay', x: 100, y: ladderLineY(2), rot: 0, mir: false, tag: 'CR1', part: null, attrs: {}, color: 'k' });
  embedUsed(p, lib);
  const { project } = parseProject(serializeProject(p));
  const before = renderSheet(p, s).filter(q => q.itemId === it.id && q.k !== 'text');
  const after = renderSheet(project, project.sheets[0]).filter(q => q.itemId === it.id && q.k !== 'text');
  assert.ok(before.length >= 3);
  assert.deepEqual(after, before);
  assert.deepEqual(sheetPins(project, project.sheets[0]).map(q => [q.x, q.y]), [[95, ladderLineY(2)], [105, ladderLineY(2)]]);
});

test('outdated と updateToLatest：新しい版を選んだときだけ置き換わる。置いた部品の attrs の手直しは残る', () => {
  const lib = newLibrary();
  registerSymbol(lib, mySym());
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  const it = addItem(p, s, { t: 'sym', sym: 'my_relay', x: 100, y: 100, rot: 0, mir: false, tag: 'CR1', part: null, attrs: { 型式: 'MY2' }, color: 'k' });
  const part = registerPartFromItem(lib, p, it, { id: 'relay_my2', name: 'リレー MY2' });
  assert.equal(part.prefix, 'CR');
  assert.equal(part.attrs['型式'], 'MY2');
  it.part = part.id;
  ensureSymbol(p, lib, 'my_relay');
  embedUsed(p, lib);
  assert.deepEqual(outdated(p, lib), []);
  registerSymbol(lib, mySym({ name: '新しい形', shapes: [...mySym().shapes, { k: 'line', x1: 0, y1: -3, x2: 0, y2: -1 }] }));
  registerPartFromItem(lib, p, { ...it, attrs: { 型式: 'MY4' } }, { id: 'relay_my2', name: 'リレー MY4' });
  embedUsed(p, lib);
  assert.equal(p.symbols.my_relay.version, 1, '勝手には変わらない');
  const od = outdated(p, lib);
  assert.deepEqual(od.map(o => [o.kind, o.id, o.have, o.latest]).sort(), [['part', 'relay_my2', 1, 2], ['symbol', 'my_relay', 1, 2]]);
  it.attrs['型式'] = 'MY2-手直し';
  updateToLatest(p, lib, ['my_relay']);
  assert.equal(p.symbols.my_relay.version, 2);
  assert.equal(p.parts.relay_my2.version, 1, '選ばなかった部品はそのまま');
  assert.equal(it.attrs['型式'], 'MY2-手直し');
});

test('parseLibrary：別アプリ・壊れた JSON はエラー、形の崩れた部品は捨てて数える', () => {
  assert.throws(() => parseLibrary('{"app":"denkicad","sheets":[]}'), /ライブラリ/);
  assert.throws(() => parseLibrary('壊れた'), /ライブラリ/);
  const lib = newLibrary();
  registerSymbol(lib, mySym());
  const raw = JSON.parse(serializeLibrary(lib));
  raw.symbols.bad = { id: 'bad', shapes: [] };
  raw.parts.badpart = { id: 'badpart' };
  raw.parts.ok = { id: 'ok', version: 1, name: 'OK', sym: 'coil', prefix: 'CR', attrs: {} };
  const { lib: back, dropped } = parseLibrary(JSON.stringify(raw));
  assert.equal(dropped, 2);
  assert.ok(back.symbols.my_relay && back.parts.ok);
  assert.ok(!back.symbols.bad && !back.parts.badpart);
});

// ---------- Task 8：出力（DXF・部品表） ----------
import { toDxf } from '../src/core/dxf.js';
import { encodeSjis } from '../src/core/sjis.js';
import { bomRows, bomCsv } from '../src/core/bom.js';

const ascii = u8 => String.fromCharCode(...u8);
const dxfText = u8 => new TextDecoder('latin1').decode(u8);
const countEnt = (s, name) => (s.match(new RegExp(`\\r\\n  0\\r\\n${name}\\r\\n`, 'g')) || []).length;
const samplePrims = () => [
  { k: 'line', x1: 0, y1: 10, x2: 50, y2: 10, layer: 'wire', color: 'k' },
  { k: 'line', x1: 0, y1: 20, x2: 50, y2: 20, layer: 'wire', color: 'r', dash: true },
  { k: 'line', x1: 0, y1: 30, x2: 50, y2: 30, layer: 'frame', color: 'b' },
  { k: 'poly', pts: [[0, 0], [10, 0], [10, 10]], closed: false, layer: 'wire', color: 'k' },
  { k: 'text', x: 20, y: 40, s: '昇降', h: 2.5, rot: 0, anchor: 'middle', layer: 'text', color: 'k' },
  { k: 'circle', cx: 5, cy: 5, r: 2, layer: 'symbol', color: 'k' },
  { k: 'circle', cx: 9, cy: 9, r: 6, layer: 'aux', color: 'r', dash: true, screenOnly: true }
];

test('toDxf：SECTION/ENTITIES/EOF があり、線の数が prim の数と合う', () => {
  const s = dxfText(toDxf([{ name: 'p1', prims: samplePrims() }], { target: 'autocad' }));
  assert.match(s, /SECTION\r\n  2\r\nHEADER/);
  assert.match(s, /AC1009/);
  assert.match(s, /SECTION\r\n  2\r\nENTITIES/);
  assert.match(s, /EOF\r\n$/);
  assert.equal(countEnt(s, 'LINE'), 3);
  assert.equal(countEnt(s, 'POLYLINE'), 1);
  assert.equal(countEnt(s, 'VERTEX'), 3);
  assert.equal(countEnt(s, 'TEXT'), 1);
  assert.match(s, /DASHED/);
  for (const L of ['FRAME', 'SYMBOL', 'WIRE', 'TEXT', 'AUX', 'REV']) assert.match(s, new RegExp(`LAYER\\r\\n  2\\r\\n${L}\\r\\n`));
});

test('toDxf：y が反転する（y=10 の線が 287 になる）', () => {
  const s = dxfText(toDxf([{ name: 'p1', prims: [{ k: 'line', x1: 0, y1: 10, x2: 50, y2: 10, layer: 'wire', color: 'k' }] }], { target: 'autocad' }));
  assert.match(s, /\r\n 20\r\n287(\.0+)?\r\n/);
  const two = dxfText(toDxf([{ name: 'a', prims: [] }, { name: 'b', prims: [{ k: 'line', x1: 0, y1: 10, x2: 1, y2: 10, layer: 'wire', color: 'k' }] }], { target: 'autocad' }));
  assert.match(two, /\r\n 10\r\n440(\.0+)?\r\n/, '2ページ目は x に 440 ずらす');
});

test('toDxf autocad：日本語「昇降」が \\U+6607\\U+964D になり、ファイルが ASCII だけ', () => {
  const u8 = toDxf([{ name: 'p1', prims: samplePrims() }], { target: 'autocad' });
  assert.ok(u8.every(b => b < 0x80));
  assert.ok(ascii(u8).includes('\\U+6607\\U+964D'));
});

test('toDxf jwcad：「昇降」「ｱｲ」「㎜」が Shift_JIS のバイトになり、TextDecoder で戻すと同じ文字', () => {
  const prims = [{ k: 'text', x: 20, y: 40, s: '昇降ｱｲ㎜（全角）', h: 2.5, rot: 0, anchor: 'start', layer: 'text', color: 'k' }];
  const u8 = toDxf([{ name: 'p1', prims }], { target: 'jwcad' });
  const back = new TextDecoder('shift_jis').decode(u8);
  assert.ok(back.includes('昇降ｱｲ㎜（全角）'), back.slice(-200));
  assert.match(back, /ANSI_932/);
  assert.deepEqual([...encodeSjis('昇')], [0x8f, 0xb8]);
  assert.deepEqual([...encodeSjis('A')], [0x41]);
});

test('toDxf：screenOnly は出ない', () => {
  const s = dxfText(toDxf([{ name: 'p1', prims: samplePrims() }], { target: 'autocad' }));
  assert.equal(countEnt(s, 'CIRCLE'), 1);
});

test('bomRows：同じ記号は1行、接点は数えない、使っているページの一覧', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'ladder' }), s2 = addSheet(p, { frame: 'ladder' });
  const put = (s, sym, tag, attrs = {}) => addItem(p, s, { t: 'sym', sym, x: 100, y: 52, rot: 0, mir: false, tag, part: null, attrs, color: 'k' });
  put(s1, 'coil', 'CR1', { 型式: 'MY2N', メーカー: 'オムロン' });
  put(s1, 'relay_a', 'CR1');
  put(s2, 'relay_b', 'CR1');
  put(s1, 'coil', 'CR2', { 型式: 'MY2N', メーカー: 'オムロン' });
  put(s2, 'pb_a', 'PB1', { 型式: 'AR22' });
  put(s1, 'terminal', '');
  const rows = bomRows(p);
  assert.deepEqual(rows.map(r => [r.tag, r.model, r.qty, r.pages]), [['CR1, CR2', 'MY2N', 2, '1'], ['PB1', 'AR22', 1, '2']]);
  assert.equal(rows[0].name, 'リレー コイル');
  assert.equal(rows[0].maker, 'オムロン');
});

test('bomCsv：BOM 付き・CRLF・=で始まる値に \' を付ける', () => {
  const csv = bomCsv([{ tag: 'CR1', name: '=CMD()', model: 'MY2N', maker: '', qty: 1, pages: '1' }]);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('\r\n'));
  assert.ok(csv.includes("'=CMD()"));
  assert.match(csv, /記号,品名,型式,メーカー,数量,ページ/);
});

test('ラダー枠の行と母線は 2.5mm の刻みに乗る（部品・配線を行に置ける）', () => {
  for (let i = 0; i < 16; i++) assert.ok(onGrid(ladderLineY(i)), `行 ${i} の y ${ladderLineY(i)}`);
  for (const b of busSegments({ frame: 'ladder', buses: ['a', 'b', 'c', 'd'] })) assert.ok(onGrid(b.a[0]), `母線 x ${b.a[0]}`);
});

test('図枠の線の太さは lw で持ち、四角の幅 w と混ざらない', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  for (const q of frameShapes(p, s)) if (q.k !== 'text') assert.ok(q.lw > 0 && q.lw <= 1, `${q.k} lw=${q.lw}`);
});

// ---------- Task 11：サンプル・行き先と母線 ----------
import { buildSample } from '../src/core/sample.js';

test('buildXref：行き先は、同じ名前のラダー枠の母線も相手として指す', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'zone' }), s2 = addSheet(p, { frame: 'ladder' });
  s2.buses = ['R2', 'S2', '', ''];
  const c = addItem(p, s1, { t: 'conn', x: 200, y: 90, rot: 0, signal: 'S2', color: 'k' });
  assert.deepEqual(buildXref(p).byItem.get(c.id).refs, [{ page: 2, pos: '00' }]);
});

test('buildSample：要確認が出ない', () => {
  const p = buildSample();
  assert.equal(p.sheets.length, 4);
  assert.deepEqual(p.sheets.map(s => s.frame), ['cover', 'zone', 'zone', 'ladder']);
  assert.deepEqual(buildXref(p).warnings, []);
  assert.deepEqual(buildNets(p).warnings, []);
  const xr = buildXref(p);
  const coil = p.sheets[3].items.find(i => i.t === 'sym' && i.sym === 'coil' && i.tag === 'CR1');
  assert.ok(xr.byItem.get(coil.id).refs.length >= 3, 'CR1 の接点が3つ以上');
  const mc = p.sheets[2].items.find(i => i.t === 'sym' && i.sym === 'mc_main3');
  assert.equal(fmtRef(xr.byItem.get(mc.id).refs[0]).startsWith('4-'), true, '主接点はコイルのある4ページを指す');
  assert.equal(p.info.customer, 'サンプル工業', 'サンプルは一般名');
});

test('buildSample：保存→読込で同じ', () => {
  const p = buildSample();
  const { project, dropped } = parseProject(serializeProject(p));
  assert.equal(dropped, 0);
  assert.deepEqual(project.sheets, p.sheets);
  assert.deepEqual(project.symbols, p.symbols);
});

test('buildSample：全部のページの描画リストが作れて、DXF（両方）が作れる', () => {
  const p = buildSample();
  const pages = p.sheets.map(s => ({ name: s.title, prims: renderSheet(p, s) }));
  assert.ok(pages.every(x => x.prims.length > 50));
  assert.ok(!pages.some(x => x.prims.some(q => q.k === 'text' && String(q.s).startsWith('？'))), '見つからない図記号がない');
  for (const target of ['autocad', 'jwcad']) {
    const u8 = toDxf(pages, { target });
    assert.ok(u8.length > 10000);
  }
  const t0 = pages[0].prims.filter(q => q.k === 'text').map(q => q.s);
  for (const v of ['目次', '電源回路', '昇降モータ回路', '制御回路']) assert.ok(t0.includes(v), v);
});

test('renderSheet：図記号の中に記号を書く図記号（コイル）は、上に記号を二重に出さない', () => {
  const { p, s1, put } = ladderProject();
  const c = put(s1, 'coil', 150, ladderLineY(2), 'CR7');
  const n = renderSheet(p, s1).filter(q => q.itemId === c.id && q.k === 'text' && q.s === 'CR7').length;
  assert.equal(n, 1);
  const a = put(s1, 'relay_a', 60, ladderLineY(2), 'CR7');
  assert.equal(renderSheet(p, s1).filter(q => q.itemId === a.id && q.k === 'text' && q.s === 'CR7').length, 1, '接点は上に記号');
});

test('renderSheet：5mm 間隔に並べた行き先の枠が重ならない', () => {
  const p = newProject();
  const s1 = addSheet(p, { frame: 'zone' }), s2 = addSheet(p, { frame: 'zone' });
  const cs = [60, 65, 70].map((y, i) => addItem(p, s1, { t: 'conn', x: 40, y, rot: 180, signal: 'X' + i, color: 'k' }));
  [60, 65, 70].forEach((y, i) => addItem(p, s2, { t: 'conn', x: 300, y, rot: 0, signal: 'X' + i, color: 'k' }));
  const boxes = renderSheet(p, s1).filter(q => q.k === 'rect' && q.xref && cs.some(c => c.id === q.itemId));
  assert.equal(boxes.length, 3);
  for (let i = 1; i < 3; i++) assert.ok(boxes[i].y >= boxes[i - 1].y + boxes[i - 1].h - 1e-9, '重ならない');
  assert.ok(renderSheet(p, s1).some(q => q.k === 'text' && q.s === '2-6A'));
});

test('makeBoxSymbol：名前は箱の下に出し、端子名と重ならない', () => {
  const d = makeBoxSymbol({ id: 'x', name: '入力リアクトル', left: ['U', 'V', 'W'], right: ['X', 'Y', 'Z'] });
  const box = d.shapes.find(s => s.k === 'rect');
  const nm = d.shapes.find(s => s.k === 'text' && s.s === '入力リアクトル');
  assert.ok(nm.y > box.y + box.h);
});

// ---------- 最終レビューの指摘（修正） ----------
import { primToSvg } from '../src/ui/view.js';
import { mergeLibrary } from '../src/core/library.js';

test('指摘1 followPins：両端とも動かす部品につながる線は、両端とも付いてくる', () => {
  const { p, s, sym, wire } = oneSheet();
  const a = sym('relay_a', 100, 100, 'CR1'), b = sym('relay_a', 120, 100, 'CR2');
  const w = wire([[105, 100], [115, 100]]);
  moveItems(p, s, new Set([a.id, b.id]), 0, 5);
  assert.deepEqual([w.pts[0], w.pts.at(-1)], [[105, 105], [115, 105]]);
  assert.ok(buildNets(p).nets.find(n => n.items.has(w.id)).items.has(b.id));
});

test('指摘2 parseProject：同梱の図記号・部品が壊れていても落ちず、捨てて数える', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  addItem(p, s, { t: 'sym', sym: 'bad', x: 50, y: 50, rot: 0, mir: false, tag: 'X1', part: null, attrs: {}, color: 'k' });
  const raw = JSON.parse(serializeProject(p));
  raw.symbols = { bad: { id: 'bad', role: 'solo', shapes: 'x', pins: [] }, coil: { ...BUILTIN.coil }, good: { ...mySym(), id: 'good' } };
  raw.parts = { pp: { id: 'pp' } };
  const { project, dropped } = parseProject(JSON.stringify(raw));
  assert.equal(dropped, 3);
  assert.deepEqual(Object.keys(project.symbols), ['good']);
  assert.deepEqual(project.parts, {});
  assert.doesNotThrow(() => { buildNets(project); renderSheet(project, project.sheets[0]); });
});

test('指摘2 parseLibrary：tagPos のない古い図記号は既定の位置を補い、置いても落ちない', () => {
  const lib = newLibrary();
  const d = mySym({ id: 'old_one' });
  delete d.tagPos; delete d.refPos;
  lib.symbols.old_one = { ...d, version: 1, custom: true };
  const { lib: back } = parseLibrary(JSON.stringify(lib));
  assert.ok(back.symbols.old_one.tagPos && back.symbols.old_one.refPos);
  const p = newProject();
  const s = addSheet(p, { frame: 'ladder' });
  addItem(p, s, { t: 'sym', sym: 'old_one', x: 100, y: 55, rot: 0, mir: false, tag: 'CR1', part: null, attrs: {}, color: 'k' });
  ensureSymbol(p, back, 'old_one');
  assert.doesNotThrow(() => renderSheet(p, s));
  assert.ok(validateSymbol(mySym({ tagPos: { x: 0, y: 0, anchor: 'x" onload="y' } })).length > 0, '寄せ方は3種類だけ');
});

test('指摘3 cleanItem・primToSvg：id と寄せ方に記号を混ぜた JSON を受け付けない', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  addItem(p, s, { t: 'text', x: 1, y: 1, text: 'OK', h: 3.5 });
  const raw = JSON.parse(serializeProject(p));
  raw.sheets[0].items.push({ id: 'i9"><image href=x onerror=alert(1)>', t: 'text', x: 1, y: 1, text: 'NG', h: 3 });
  raw.sheets[0].id = 's1"><img>';
  const r = parseProject(JSON.stringify(raw));
  assert.equal(r.project.sheets.length, 0, '壊れたページ id は捨てる');
  const svg = primToSvg({ k: 'text', x: 1, y: 1, s: '<b>', h: 2, anchor: 'x" onload="alert(1)', itemId: 'a"b', layer: 'text', color: 'k' });
  assert.ok(!svg.includes('onload') && !svg.includes('a"b') && svg.includes('&lt;b&gt;'), svg);
});

test('指摘4 文字の改行：行ごとの文字になり、DXF の値に改行が入らない', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  const t = addItem(p, s, { t: 'text', x: 50, y: 50, text: '1行目\n2行目', h: 3.5 });
  const prims = renderSheet(p, s).filter(q => q.itemId === t.id && q.k === 'text');
  assert.deepEqual(prims.map(q => q.s), ['1行目', '2行目']);
  assert.ok(prims[1].y > prims[0].y);
  const dx = dxfText(toDxf([{ name: 'a', prims }], { target: 'autocad' }));
  assert.ok(dx.split('\r\n').every(line => !line.includes('\n')));
  assert.equal(countEnt(dx, 'TEXT'), 2);
});

test('指摘5 updateToLatest：共通部品の新しい版の属性が、置いた部品に入る（手で直した属性は残す）', () => {
  const lib = newLibrary();
  const p = newProject();
  const s = addSheet(p, { frame: 'ladder' });
  const src = addItem(p, s, { t: 'sym', sym: 'mc_coil', x: 150, y: 55, rot: 0, mir: false, tag: 'MC1', part: null, attrs: { 型式: 'SC-0', メーカー: 'A社' }, color: 'k' });
  registerPartFromItem(lib, p, src, { id: 'mc_sc', name: '電磁接触器' });
  ensurePart(p, lib, 'mc_sc');
  const a = addItem(p, s, { t: 'sym', sym: 'mc_coil', x: 150, y: 70, rot: 0, mir: false, tag: 'MC2', part: 'mc_sc', attrs: { 型式: 'SC-0', メーカー: 'A社' }, color: 'k' });
  const b = addItem(p, s, { t: 'sym', sym: 'mc_coil', x: 150, y: 85, rot: 0, mir: false, tag: 'MC3', part: 'mc_sc', attrs: { 型式: 'SC-0（手直し）', メーカー: 'A社' }, color: 'k' });
  registerPartFromItem(lib, p, { ...src, attrs: { 型式: 'SC-03', メーカー: 'A社' } }, { id: 'mc_sc', name: '電磁接触器' });
  updateToLatest(p, lib, ['mc_sc']);
  assert.equal(a.attrs['型式'], 'SC-03');
  assert.equal(b.attrs['型式'], 'SC-0（手直し）');
  assert.equal(p.parts.mc_sc.version, 2);
});

test('指摘6 mergeLibrary：読み込むライブラリと手元のものを、版の新しい方で合わせる', () => {
  const mine = newLibrary(), theirs = newLibrary();
  registerSymbol(mine, mySym({ id: 'only_mine' }));
  registerSymbol(mine, mySym({ id: 'both', name: '手元v1' }));
  registerSymbol(theirs, mySym({ id: 'both', name: '共有v1' }));
  registerSymbol(theirs, mySym({ id: 'both', name: '共有v2' }));
  theirs.company = '共有の会社名';
  const r = mergeLibrary(mine, theirs);
  assert.ok(r.symbols.only_mine, '手元だけのものは消えない');
  assert.equal(r.symbols.both.name, '共有v2');
  assert.equal(r.company, '共有の会社名');
});

test('指摘7 buildSample：トランス・電源ユニット・ブレーキ・ブレーカ3つ・コイル CR1〜CR3 がある', () => {
  const p = buildSample();
  const syms = p.sheets.flatMap(s => s.items.filter(i => i.t === 'sym'));
  assert.ok(syms.some(i => i.sym === 'trans'));
  assert.ok(syms.some(i => i.sym === 'smp_psu'));
  assert.ok(syms.some(i => i.sym === 'brake'));
  assert.ok(syms.filter(i => i.sym === 'nfb3' || i.sym === 'nfb2').length >= 4, 'ELB＋NFB×3');
  for (const t of ['CR1', 'CR2', 'CR3']) assert.ok(syms.some(i => i.sym === 'coil' && i.tag === t), t);
  assert.deepEqual(buildXref(p).warnings, []);
  assert.deepEqual(buildNets(p).warnings, []);
});

test('ブレーカなど単独の部品も、型式（AF/AT）を図に出す', () => {
  const p = newProject();
  const s = addSheet(p, { frame: 'zone' });
  const n = addItem(p, s, { t: 'sym', sym: 'nfb3', x: 100, y: 100, rot: 0, mir: false, tag: 'NFB1', part: null, attrs: { 型式: '100AF/75AT' }, color: 'k' });
  assert.ok(renderSheet(p, s).some(q => q.itemId === n.id && q.k === 'text' && q.s === '100AF/75AT'));
});

test('Shift_JIS：〜 − ‖ ¥ ‾ — も ? にならない（Windows と同じ置き換え）', () => {
  const back = new TextDecoder('shift_jis').decode(encodeSjis('1750〜88 −5 ‖ ¥ ‾ —'));
  assert.ok(!back.includes('?'), back);
  assert.equal(back, '1750～88 －5 ∥ ￥ ￣ ―');
});

test('目次：30行を超えたら、2枚目の表紙に続きを出す', () => {
  const p = newProject();
  addSheet(p, { frame: 'cover', title: '表紙1' });
  addSheet(p, { frame: 'cover', title: '表紙2' });
  for (let i = 1; i <= 35; i++) addSheet(p, { frame: 'zone', title: `ページ${i}` });
  const t1 = renderSheet(p, p.sheets[0]).filter(q => q.k === 'text').map(q => q.s);
  const t2 = renderSheet(p, p.sheets[1]).filter(q => q.k === 'text').map(q => q.s);
  assert.ok(t1.includes('ページ30') && !t1.includes('ページ31'));
  assert.ok(t2.includes('ページ31') && t2.includes('ページ35'));
});
