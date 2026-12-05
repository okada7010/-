// DWG・DXF 読み込みの改善（Ver2.3）の確認：追加した図形・バイト列のまま読む・シートを見つける。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf, parseDxfBytes, flattenDxf, readDxf, buildDraft, DXF_MAX_BYTES } from '../src/core/dxfin.js';
import { indexEntities, detectSheets, flattenSheet } from '../src/core/sheets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b}`);
const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
const HEAD = (ver = 'AC1027') => [[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, ver], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC']];
const dxf = (ents, { blocks = [], tables = [], ver } = {}) => P([...HEAD(ver),
  [0, 'SECTION'], [2, 'TABLES'], ...tables, [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'BLOCKS'], ...blocks, [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'ENTITIES'], ...ents, [0, 'ENDSEC'], [0, 'EOF']]);
const flat = (ents, extra) => flattenDxf(parseDxf(dxf(ents, extra)));
const bytesOf = text => new TextEncoder().encode(text);
// 点が多角形の中か（偶奇）
const inside = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const sq = (x0, y0, x1, y1) => [[10, x0], [20, y0], [10, x1], [20, y0], [10, x1], [20, y1], [10, x0], [20, y1]];
const hatchPoly = (verts, flag = 3) => [[92, flag], [72, 0], [73, 1], [93, verts.length / 2], ...verts, [97, 0]];
const hatch = (paths, { solid = 1, layer = '0' } = {}) => [[0, 'HATCH'], [5, 'A1'], [330, '1F'], [100, 'AcDbEntity'], [8, layer], [100, 'AcDbHatch'], [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1], [2, solid ? 'SOLID' : 'ANSI31'], [70, solid], [71, 0], [91, paths.length], ...paths.flat(), [75, 0], [76, 1], [98, 1], [10, 999], [20, 999]];

// ---------- 追加した図形 ----------
test('HATCH：塗りつぶしは塗った多角形にする。模様のハッチングは描かずに数える。種の点（98 のあと）は境界にしない', () => {
  const r = flat([...hatch([hatchPoly(sq(0, 0, 10, 5))])]);
  assert.deepEqual(r.skipped, {});
  assert.equal(r.shapes.length, 1);
  const s = r.shapes[0];
  assert.equal(s.k, 'poly'); assert.equal(s.fill, true); assert.equal(s.closed, true);
  assert.deepEqual(s.pts, [[0, 0], [10, 0], [10, 5], [0, 5]]);
  const pat = flat([...hatch([hatchPoly(sq(0, 0, 10, 5))], { solid: 0 })]);
  assert.equal(pat.shapes.length, 0);
  assert.deepEqual(pat.skipped, { HATCH: 1 });
});

test('HATCH：辺の型（線＋円弧）の境界。時計回りの円弧（73=0）も、つながる向きに並べる', () => {
  // 半円：下の線（-1,0）→（1,0）と、上の円弧（0°→180°）
  const edges = ccw => [[92, 1], [93, 2], [72, 1], [10, -1], [20, 0], [11, 1], [21, 0], [72, 2], [10, 0], [20, 0], [40, 1], ...(ccw ? [[50, 0], [51, 180], [73, 1]] : [[50, 180], [51, 360], [73, 0]]), [97, 0]];
  for (const ccw of [true, false]) {
    const r = flat([...hatch([edges(ccw)])]);
    assert.equal(r.shapes.length, 1, `ccw=${ccw}`);
    const s = r.shapes[0];
    assert.equal(s.fill, true);
    assert.ok(inside(s.pts, 0, 0.5), '半円の中は塗る');
    assert.ok(!inside(s.pts, 0, -0.5), '線の下は塗らない');
    assert.ok(s.pts.some(q => Math.abs(q[0]) < 1e-6 && Math.abs(q[1] - 1) < 1e-6), '円弧のてっぺん（0,1）を通る');
    for (const q of s.pts) assert.ok(q[1] > -1e-6, `円弧は上側だけ：${q}`);
  }
});

test('HATCH：丸（ふくらみ 1 の 2 頂点、または 1 周の円弧）は塗った円にする。ブロックの中なら倍率と位置がかかる', () => {
  const dot = [[92, 3], [72, 1], [73, 1], [93, 2], [10, -1], [20, 0], [42, 1], [10, 1], [20, 0], [42, 1], [97, 0]];
  let r = flat([...hatch([dot])]);
  assert.deepEqual(r.shapes, [{ k: 'circle', cx: 0, cy: 0, r: 1, fill: true, layer: '0' }]);
  const ring = [[92, 1], [93, 1], [72, 2], [10, 5], [20, 5], [40, 2], [50, 0], [51, 360], [73, 1], [97, 0]];
  r = flat([...hatch([ring])]);
  assert.deepEqual(r.shapes, [{ k: 'circle', cx: 5, cy: 5, r: 2, fill: true, layer: '0' }]);
  r = flat([[0, 'INSERT'], [8, '0'], [2, 'DOT'], [10, 100], [20, 50], [41, 2], [42, 2]], { blocks: [[0, 'BLOCK'], [2, 'DOT'], [10, 0], [20, 0], ...hatch([dot]), [0, 'ENDBLK']] });
  assert.deepEqual(r.shapes, [{ k: 'circle', cx: 100, cy: 50, r: 2, fill: true, layer: '0' }]);
});

test('HATCH：穴のある塗り（外側と内側の境界）は、穴を塗らない 1 つの多角形にする', () => {
  const r = flat([...hatch([hatchPoly(sq(0, 0, 10, 10), 3), hatchPoly(sq(4, 4, 6, 6), 19)])]);
  assert.equal(r.shapes.length, 1);
  const s = r.shapes[0];
  assert.equal(s.fill, true);
  assert.ok(inside(s.pts, 1, 1), '外側の中は塗る');
  assert.ok(!inside(s.pts, 5, 5), '穴は塗らない');
  assert.ok(inside(s.pts, 8, 8));
  // 離れた 2 つの塗りは、別々の多角形
  const two = flat([...hatch([hatchPoly(sq(0, 0, 2, 2)), hatchPoly(sq(5, 0, 7, 2))])]);
  assert.equal(two.shapes.length, 2);
});

test('HATCH：形が読めないものは、その図形だけ数えて先へ進む（図面全体は読める）', () => {
  const bad = [[0, 'HATCH'], [8, '0'], [70, 1], [91, 1], [92, 3], [72, 0], [73, 1], [93, 4], [10, 'x'], [20, 0], [10, 1], [20, 'y'], [75, 0]];
  const r = flat([...bad, [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 5], [21, 0]]);
  assert.equal(r.shapes.length, 1);
  assert.equal(r.shapes[0].k, 'line');
  assert.equal(r.skipped.HATCH, 1);
});

test('MULTILEADER：注記の文字と引出線を描く', () => {
  const ml = [[0, 'MULTILEADER'], [5, 'B1'], [100, 'AcDbEntity'], [8, 'CMNT'], [100, 'AcDbMLeader'], [270, 2],
    [300, 'CONTEXT_DATA{'], [40, 1], [10, 40], [20, 18], [30, 0], [41, 2.5], [140, 2], [145, 1], [290, 1], [304, '注記\\Pつづき'], [11, 0], [21, 0], [31, 1], [12, 50], [22, 20], [32, 0], [13, 1], [23, 0], [33, 0], [42, 0], [171, 1],
    [302, 'LEADER{'], [290, 1], [291, 1], [10, 40], [20, 18], [30, 0], [11, 1], [21, 0], [31, 0], [90, 0], [40, 3],
    [304, 'LEADER_LINE{'], [10, 10], [20, 5], [30, 0], [10, 30], [20, 18], [30, 0], [91, 0], [305, '}'], [271, 0], [303, '}'], [272, 9], [273, 9], [301, '}'], [340, '6D'], [90, 0]];
  const r = flat(ml);
  assert.deepEqual(r.skipped, {});
  const texts = r.shapes.filter(s => s.k === 'text');
  assert.deepEqual(texts.map(t => t.s), ['注記', 'つづき']);
  for (const t of texts) { assert.equal(t.x, 50); assert.equal(t.h, 2.5); assert.equal(t.anchor, 'start'); assert.equal(t.layer, 'CMNT'); }
  assert.ok(texts[0].y < 20 && texts[0].y > texts[1].y, '位置（12/22）は左上。2 行めは下');
  const line = r.shapes.find(s => s.k === 'poly');
  assert.deepEqual(line.pts, [[10, 5], [30, 18], [40, 18]]);
  // 文字も線も無いものは数える
  const empty = flat([[0, 'MULTILEADER'], [8, '0'], [300, 'CONTEXT_DATA{'], [290, 0], [301, '}']]);
  assert.deepEqual(empty.skipped, { MULTILEADER: 1 });
});

test('POINT：Defpoints 画層（寸法の基準点）は黙って捨てる。ほかの画層の点は数える', () => {
  const r = flat([[0, 'POINT'], [8, 'Defpoints'], [10, 1], [20, 1], [0, 'POINT'], [8, 'DEFPOINTS'], [10, 2], [20, 1], [0, 'POINT'], [8, '0'], [10, 3], [20, 1]]);
  assert.equal(r.shapes.length, 0);
  assert.deepEqual(r.skipped, { POINT: 1 });
});

test('ACAD_TABLE：表の見た目のブロック（*T…）を、位置と向きに合わせて描く。ブロックが無ければ数える', () => {
  const blocks = [[0, 'BLOCK'], [2, '*T1'], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 30], [21, 0], [0, 'TEXT'], [8, '0'], [10, 2], [20, -4], [40, 2], [1, '品名'], [0, 'ENDBLK']];
  const tbl = (name, dir) => [[0, 'ACAD_TABLE'], [5, 'C1'], [100, 'AcDbEntity'], [8, 'TBL'], [100, 'AcDbBlockReference'], [2, name], [10, 100], [20, 50], [30, 0], [100, 'AcDbTable'], [11, dir[0]], [21, dir[1]], [31, 0], [91, 2], [92, 2], [1, '中身の文字']];
  let r = flat(tbl('*T1', [1, 0]), { blocks });
  assert.deepEqual(r.skipped, {});
  const ln = r.shapes.find(s => s.k === 'line');
  assert.deepEqual([ln.x1, ln.y1, ln.x2, ln.y2, ln.layer], [100, 50, 130, 50, 'TBL']);
  assert.equal(r.shapes.find(s => s.k === 'text').s, '品名');
  r = flat(tbl('*T1', [0, 1]), { blocks });
  const up = r.shapes.find(s => s.k === 'line');
  near(up.x2, 100); near(up.y2, 80);
  r = flat(tbl('*T9', [1, 0]), { blocks });
  assert.deepEqual(r.skipped, { ACAD_TABLE: 1 });
});

// ---------- バイト列のまま読む ----------
const MIX = () => dxf([
  [0, 'LINE'], [5, '1A'], [330, '1F'], [100, 'AcDbEntity'], [8, 'WIRE'], [100, 'AcDbLine'], [10, 0], [20, 0], [30, 0], [11, 10], [21, 0], [31, 0], [1001, 'ACAD'], [1000, 'x'],
  [0, 'TEXT'], [5, '1B'], [8, '文字'], [10, 1], [20, 2], [40, 2.5], [1, ' 制御電源 R '], [7, 'NARROW'],
  [0, '3DSOLID'], [5, '1C'], [8, '0'], [1, 'acis data 1'], [1, 'acis data 2'], [3, 'more'],
  [0, 'OLE2FRAME'], [8, '0'], [67, 1], [310, 'FFEE'], [310, 'AABB'],
  [0, 'INSERT'], [5, '1D'], [8, '0'], [2, 'SYM'], [10, 50], [20, 50], [66, 1], [0, 'ATTRIB'], [8, '0'], [10, 51], [20, 51], [40, 2], [1, 'CR1'], [2, 'NAME'], [0, 'SEQEND'], [8, '0']
], {
  tables: [[0, 'TABLE'], [2, 'LAYER'], [0, 'LAYER'], [5, '10'], [2, 'WIRE'], [70, 0], [62, 1], [6, 'CONTINUOUS'], [0, 'LAYER'], [2, '文字'], [70, 0], [62, 5], [6, 'CONTINUOUS'], [0, 'ENDTAB'],
    [0, 'TABLE'], [2, 'STYLE'], [0, 'STYLE'], [2, 'NARROW'], [41, 0.8], [0, 'ENDTAB'], [0, 'TABLE'], [2, 'DIMSTYLE'], [0, 'DIMSTYLE'], [2, 'D1'], [41, 9], [0, 'ENDTAB']],
  blocks: [[0, 'BLOCK'], [5, '20'], [8, '0'], [2, 'SYM'], [10, 0], [20, 0], [0, 'CIRCLE'], [8, '0'], [10, 0], [20, 0], [40, 3], [0, 'ENDBLK']]
}).replace(/  0\r\nEOF\r\n$/, P([[0, 'SECTION'], [2, 'OBJECTS'], [0, 'DICTIONARY'], [5, 'C'], [3, 'ACAD_GROUP'], [350, 'D'], [0, 'LINE'], [8, 'ゴミ'], [10, 0], [20, 0], [11, 1], [21, 1], [0, 'ENDSEC'], [0, 'EOF']]));

test('バイト列のまま読む：文字列にして読むのと同じ形になる。要らない組・読まない種類の中身・要らない区画は覚えない', () => {
  const text = MIX();
  const a = parseDxf(text);
  for (const sep of ['\r\n', '\n', '\r']) {
    const { doc, encoding } = parseDxfBytes(bytesOf(text.replace(/\r\n/g, sep)));
    assert.equal(encoding, 'utf-8');
    assert.equal(doc.version, 'AC1027'); assert.equal(doc.units, 4); assert.equal(doc.truncated, false);
    assert.deepEqual(flattenDxf(doc), flattenDxf(a), `改行 ${JSON.stringify(sep)}`);
    assert.deepEqual([...doc.layers.keys()], ['WIRE', '文字']);
    assert.equal(doc.styles.get('NARROW'), 0.8);
    assert.equal(doc.ents.length, 5, 'OBJECTS の中の図形は入れない');
    const line = doc.ents[0];
    assert.equal(line.get(8), 'WIRE'); assert.equal(line.get(10), '0');
    for (const c of [5, 330, 100, 30, 31, 1001, 1000]) assert.equal(line.get(c), undefined, `コード ${c} は覚えない`);
    assert.equal(doc.ents[1].get(1), ' 制御電源 R ', '文字（1）は前後の空白も保つ');
    const solid = doc.ents.find(e => e.type === '3DSOLID');
    assert.equal(solid.get(1), undefined); assert.equal(solid.get(8), '0');
    assert.equal(doc.ents.find(e => e.type === 'OLE2FRAME').get(67), '1');
    assert.equal(doc.ents.find(e => e.type === 'INSERT').attribs.length, 1);
    assert.ok(doc.sectionBytes.ENTITIES > 0 && doc.sectionBytes.OBJECTS > 0 && doc.sectionBytes.BLOCKS > 0);
  }
  const f = flattenDxf(a);
  assert.deepEqual(f.skipped, { '3DSOLID': 1 });
  assert.equal(f.shapes.find(s => s.k === 'text' && s.s === ' 制御電源 R ').wf, 0.8);
});

test('バイト列のまま読む：Shift_JIS（古い版）・BOM つき UTF-8・途中で切れたファイル', () => {
  // 「制御」の Shift_JIS は 90 A7 8C E4
  const head = bytesOf(P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1015'], [9, '$DWGCODEPAGE'], [3, 'ANSI_932'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], [0, 'TEXT'], [8, '0'], [10, 0], [20, 0], [40, 2]]) + '  1\r\n');
  const tail = bytesOf('\r\n' + P([[0, 'ENDSEC'], [0, 'EOF']]));
  const sjis = new Uint8Array([...head, 0x90, 0xa7, 0x8c, 0xe4, ...tail]);
  let r = readDxf(sjis);
  assert.equal(r.info.encoding, 'shift_jis');
  assert.equal(flattenDxf(r.doc).shapes[0].s, '制御');
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytesOf(dxf([[0, 'TEXT'], [8, '0'], [10, 0], [20, 0], [40, 2], [1, '盤']]))]);
  r = readDxf(bom);
  assert.equal(flattenDxf(r.doc).shapes[0].s, '盤');
  // 版の手がかりが無いとき：UTF-8 として正しければ UTF-8、そうでなければ Shift_JIS
  const noVer = t => bytesOf(P([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'TEXT'], [8, '0'], [10, 0], [20, 0], [40, 2]]) + '  1\r\n' + t);
  assert.equal(readDxf(new Uint8Array([...noVer(''), ...bytesOf('盤'), ...tail])).info.encoding, 'utf-8');
  assert.equal(readDxf(new Uint8Array([...noVer(''), 0x90, 0xa7, ...tail])).info.encoding, 'shift_jis');
  // EOF まで無い → 読めた所まで読み、印を付ける
  const cut = bytesOf(dxf([[0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 1], [21, 1]]).replace(/  0\r\nENDSEC\r\n  0\r\nEOF\r\n$/, '  0\r\nLINE\r\n  8\r\n0\r\n 10\r\n'));
  r = readDxf(cut);
  assert.equal(r.info.truncated, true);
  assert.equal(r.info.total, 1);
  assert.throws(() => readDxf(bytesOf('これは DXF ではありません')), /DXF ではありません/);
});

test('大きさの上限は呼ぶ側が決める（画面は 20MB のまま。道具は上限なしで調べる）', () => {
  const b = bytesOf(dxf([[0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 1], [21, 1]]));
  assert.equal(DXF_MAX_BYTES, 20 * 1024 * 1024);
  assert.throws(() => readDxf(b, { maxBytes: 100 }), /大きすぎ/);
  assert.equal(readDxf(b, { maxBytes: Infinity }).info.total, 1);
  // 形の数の上限も、呼ぶ側で変えられる
  const many = parseDxf(dxf(Array.from({ length: 30 }, (_, i) => [[0, 'LINE'], [8, '0'], [10, i], [20, 0], [11, i], [21, 5]]).flat()));
  assert.throws(() => flattenDxf(many, { maxShapes: 10 }), /多すぎ/);
  assert.equal(flattenDxf(many, { maxShapes: 100 }).shapes.length, 30);
});

test('図形ごとに選ぶ：only は展開の前に、pick は展開したあとの範囲で選ぶ。捨てた図形は数に入れない', () => {
  const doc = parseDxf(dxf([[0, 'LINE'], [8, 'A'], [10, 0], [20, 0], [11, 10], [21, 0], [0, 'INSERT'], [8, 'B'], [2, 'SYM'], [10, 100], [20, 50], [0, 'TEXT'], [8, 'C'], [10, 200], [20, 9], [40, 2], [1, 'x']],
    { blocks: [[0, 'BLOCK'], [2, 'SYM'], [10, 0], [20, 0], [0, 'CIRCLE'], [8, '0'], [10, 0], [20, 0], [40, 3], [0, 'LINE'], [8, '0'], [10, -5], [20, 0], [11, 5], [21, 0], [0, 'ENDBLK']] }));
  const seen = [];
  const r = flattenDxf(doc, { pick: (i, box, n) => { seen.push([i, box, n]); return i === 1; } });
  assert.deepEqual(seen, [[0, [0, 0, 10, 0], 1], [1, [95, 47, 105, 53], 2], [2, [200, 10, 200, 10], 1]]);
  assert.equal(r.shapes.length, 2);
  assert.deepEqual(r.counts, { line: 1, poly: 0, circle: 1, arc: 0, text: 0 });
  assert.deepEqual([...r.byLayer], [['A', 1], ['B', 2], ['C', 1]], '画層ごとの数は、選ぶ前の全部');
  const o = flattenDxf(doc, { only: i => i !== 1 });
  assert.deepEqual(o.shapes.map(s => s.k), ['line', 'text']);
});

// ---------- シートを見つける ----------
// 3 列 × 2 行の図面集。1 枚は 400×277 の枠（閉じた折れ線）、札は TITLE ブロックの属性 PAGE。上の行が先
const PITCH = [450, 320];
const book = ({ frame = 'rect', pages = ['01', '02', '03', '04', '05', '06'], perSheet = 20, title = true } = {}) => {
  const ents = [];
  pages.forEach((pg, k) => {
    const ox = (k % 3) * PITCH[0], oy = (1 - Math.floor(k / 3)) * PITCH[1];
    if (frame === 'rect') ents.push([0, 'LWPOLYLINE'], [8, 'AUX'], [90, 4], [70, 1], [10, ox + 10], [20, oy + 10], [10, ox + 410], [20, oy + 10], [10, ox + 410], [20, oy + 287], [10, ox + 10], [20, oy + 287]);
    else if (frame === 'block') ents.push([0, 'INSERT'], [8, 'AUX'], [2, 'WAKU'], [10, ox], [20, oy]);
    if (title) ents.push([0, 'INSERT'], [8, 'TITLE'], [2, 'TITLE'], [10, ox], [20, oy], [66, 1], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 395], [20, oy + 14], [40, 3], [1, pg], [2, 'PAGE'], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 200], [20, oy + 14], [40, 3], [1, `図面 ${pg}`], [2, 'ZITEM1'], [0, 'SEQEND'], [8, '0']);
    for (let i = 0; i < perSheet; i++) ents.push([0, 'LINE'], [8, 'WIRE'], [10, ox + 30 + i * 10], [20, oy + 60], [11, ox + 30 + i * 10], [21, oy + 200]);
    // 小さな長方形（端子の記号）：数は多いが、囲む図形は少ない
    for (let i = 0; i < 8; i++) ents.push([0, 'LWPOLYLINE'], [8, '0'], [90, 4], [70, 1], [10, ox + 50 + i * 20], [20, oy + 220], [10, ox + 60 + i * 20], [20, oy + 220], [10, ox + 60 + i * 20], [20, oy + 225], [10, ox + 50 + i * 20], [20, oy + 225]);
  });
  // 枠の外のメモ
  ents.push([0, 'LINE'], [8, '0'], [10, -200], [20, -200], [11, -150], [21, -200], [0, 'TEXT'], [8, '0'], [10, -200], [20, -190], [40, 5], [1, 'メモ']);
  return parseDxf(dxf(ents, { blocks: [[0, 'BLOCK'], [2, 'TITLE'], [10, 0], [20, 0], [0, 'ATTDEF'], [8, '0'], [10, 395], [20, 14], [40, 3], [1, ''], [2, 'PAGE'], [0, 'ENDBLK'],
    [0, 'BLOCK'], [2, 'WAKU'], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 10], [20, 10], [11, 410], [21, 10], [0, 'LINE'], [8, '0'], [10, 410], [20, 10], [11, 410], [21, 287], [0, 'LINE'], [8, '0'], [10, 410], [20, 287], [11, 10], [21, 287], [0, 'LINE'], [8, '0'], [10, 10], [20, 287], [11, 10], [21, 10], [0, 'ENDBLK']] }));
};

test('シート：図形ごとの範囲と形の数を調べる（形は持たない）', () => {
  const doc = book();
  const ix = indexEntities(doc);
  assert.equal(ix.n, doc.ents.length);
  assert.equal(ix.total, 6 * (1 + 2 + 20 + 8) + 2);
  assert.deepEqual([...ix.boxes.slice(0, 4)], [10, 330, 410, 607]);
  assert.equal(ix.shapes[0], 1);
  assert.deepEqual(ix.extents, [-200, -200, 1310, 607]);
  assert.equal(ix.byLayer.get('WIRE'), 120);
});

test('シート：同じ大きさの枠（閉じた長方形）が並んでいれば、1 枚ずつに分ける。札は属性 PAGE、並びは札の順', () => {
  const doc = book({ pages: ['10', '02', '03', '04', '05', '06'] });
  const ix = indexEntities(doc);
  const d = detectSheets(doc, ix);
  assert.equal(d.method, 'rect');
  assert.equal(d.sheets.length, 6);
  assert.deepEqual(d.size, [400, 277]);
  assert.deepEqual([d.cols, d.rows], [3, 2]);
  assert.deepEqual(d.sheets.map(s => s.label), ['02', '03', '04', '05', '06', '10']);
  assert.deepEqual(d.sheets[0].box, [460, 330, 860, 607]);
  for (const s of d.sheets) assert.equal(s.shapes, 31);
  assert.equal(d.outside, 2);
  near(d.covered, 186 / 188);
  assert.equal(d.sheets[0].attrs.ZITEM1, '図面 02');
  // 選んだシートに入る図形だけを形にする
  const f = flattenSheet(doc, ix, d.sheets[5]);
  assert.equal(f.shapes.length, 31);
  for (const s of f.shapes) { const x = s.x1 ?? s.x ?? s.pts[0][0], y = s.y1 ?? s.y ?? s.pts[0][1]; assert.ok(x >= 0 && x <= 420 && y >= 320 && y <= 620, `左上のシートの中：${x},${y}`); }
  assert.equal(flattenSheet(doc, ix, d.sheets[5], { layers: new Set(['WIRE']) }).shapes.length, 20);
});

test('シート：札が無ければ、上の行から・左から右の順に通し番号。枠がブロックでも分けられる', () => {
  const doc = book({ frame: 'block', title: false });
  const ix = indexEntities(doc);
  const d = detectSheets(doc, ix);
  assert.equal(d.method, 'block');
  assert.equal(d.sheets.length, 6);
  assert.deepEqual(d.sheets.map(s => s.label), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(d.sheets.map(s => s.box[0]), [10, 460, 910, 10, 460, 910]);
  assert.deepEqual(d.sheets.map(s => s.box[1]), [330, 330, 330, 10, 10, 10]);
  for (const s of d.sheets) assert.equal(s.shapes, 4 + 20 + 8);
});

test('シート：枠が並んでいない図面は、全体で 1 枚', () => {
  const one = book({ pages: ['03'] });
  let d = detectSheets(one, indexEntities(one));
  assert.equal(d.method, 'none');
  assert.equal(d.sheets.length, 1);
  assert.equal(d.sheets[0].shapes, 33);
  assert.equal(d.outside, 0);
  const empty = parseDxf(dxf([]));
  d = detectSheets(empty, indexEntities(empty));
  assert.equal(d.sheets.length, 0);
});

test('読み込みのまとめ（readDxf・buildDraft）は、追加した図形も数える', () => {
  const b = bytesOf(dxf([...hatch([hatchPoly(sq(0, 0, 10, 5))]), [0, 'POINT'], [8, 'Defpoints'], [10, 1], [20, 1], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 10], [21, 0]]));
  const { doc, info } = readDxf(b);
  assert.equal(info.total, 2);
  assert.deepEqual(info.skipped, {});
  const built = buildDraft(doc, info, {});
  assert.equal(built.item.shapes.filter(s => s.fill).length, 1);
});
