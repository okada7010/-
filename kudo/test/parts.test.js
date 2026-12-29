// 部品（交換・トレース）の計算の確認。教科書の式・手計算・別の解き方と突き合わせる
import test from 'node:test';
import assert from 'node:assert/strict';
import { PART_TYPES, after, beam, buckling, diffs, endurance, ktBend, ktTorsion, partChecks } from '../src/core/parts.js';
import { section, stack } from '../src/core/section.js';
import { circle3, mapper, measure, recal, tracedKeys } from '../src/core/trace.js';
import { parseDxf } from '../src/core/dxf.js';
import { copyPart, fileText, imageIds, newPart, newProject, normalize, normalizePart, parseFile, parseImages, sample } from '../src/core/model.js';
import { measureList, summarize } from '../src/core/summary.js';
import { reportHtml } from '../src/core/report.js';

const near = (a, b, r = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * r + 1e-9, `${a} ≒ ${b}`);
const get = (p, id) => partChecks(p).find(r => r.id === `p.${p.id}.${id}`);
const part = (type, old, load = {}, neu = {}) => normalizePart({ type, old, neu, load });
const P = Math.PI;

test('断面：形鋼の表の値に近い（丸みの分だけ小さい）', () => {
  const h = section('H', 200, 100, 5.5, 8); assert.ok(h.Z / 181e3 > .95 && h.Z / 181e3 <= 1, `${h.Z}`); assert.ok(h.Imin / 134e4 > .97 && h.Imin / 134e4 <= 1.001);
  const c = section('C', 100, 50, 5, 7.5); assert.ok(c.Z / 37.6e3 > .95 && c.Z / 37.6e3 <= 1.01, `${c.Z}`); assert.ok(c.Imin / 26e4 > .9 && c.Imin / 26e4 < 1.05, `${c.Imin}`);
  near(section('P', 60, 0, 30).Z, P * 60 ** 3 / 32); near(section('F', 50, 10).Z, 10 * 2500 / 6); near(section('S', 100, 100, 5).I, (100 ** 4 - 90 ** 4) / 12);
  const cut = section('H', 200, 100, 5.5, 8, { n: 2, d: 14 }); near(cut.I, h.I - 4 * 14 * 8 * 96 ** 2);
  assert.throws(() => section('H', 20, 100, 5, 12)); assert.throws(() => section('H', 200, 100, 5, 8, { n: 4, d: 30 }));
  const t = stack([[100, 10, 0], [10, 50, 10]]); near(t.y, (1000 * 5 + 500 * 35) / 1500); near(t.I, 100 * 1000 / 12 + 1000 * (t.y - 5) ** 2 + 10 * 125000 / 12 + 500 * (35 - t.y) ** 2);
});

test('梁：単純・片持ちのたわみが、公式と同じ。段付きは、細い軸と太い軸の間', () => {
  const E = 206000, I = P * 40 ** 4 / 64, at = o => beam({ d: [40], l: [500], xa: 0, xb: 500, loads: [[1000, 250]], E, ...o });
  near(at().defl, 1000 * 500 ** 3 / (48 * E * I)); near(at().M(250), 125000);
  const ov = at({ xa: 0, xb: 300, loads: [[1000, 500]] }); near(ov.defl, 1000 * 200 ** 2 * 500 / (3 * E * I), 5e-3); near(ov.M(300), -200000); near(ov.Ra, -1000 * 200 / 300);
  const st = beam({ d: [40, 60, 40], l: [100, 300, 100], xa: 0, xb: 500, loads: [[1000, 250]], E }).defl; assert.ok(st < at().defl && st > at({ d: [60] }).defl);
  // エネルギー法（カスティリアノ）で解いた値と同じ
  let u = 0; const N = 5e4; for (let i = 0; i < N; i++) { const x = (i + .5) * 500 / N, m = Math.min(x, 500 - x) / 2, d = x < 100 || x > 400 ? 40 : 60; u += 1000 * m * m / (E * P * d ** 4 / 64) * 500 / N; } near(st, u, 2e-3);
});

test('応力集中：r/d が小さいほど大きい。段が無ければ 1。線図の読み（D/d 1.5・r/d 0.1 で約 1.7）', () => {
  assert.equal(ktBend(50, 50, 0), 1); assert.ok(ktBend(60, 50, 1) > ktBend(60, 50, 3)); near(ktBend(75, 50, 5), 1.70, .02); near(ktTorsion(100, 50, 5), 1.50, .02);
  near(endurance(570, 50), 285 * 4.51 * 570 ** -.265 * 1.24 * 50 ** -.107);
});

const S = (o = {}, l = {}, neu = {}) => part('shaft', { d1: 50, l1: 200, xa: 0, xb: 200, xf: 100, mat: 'S45C（焼ならし）', ...o }, { n: '1', F: 4, T: 100, ksh: 1, kseg: '', ...l }, neu);
test('軸：まっすぐな軸の降伏・疲労の安全率は、手計算と同じ', () => {
  const s = 32 * 200000 / (P * 125000), t = 16 * 100000 / (P * 125000); near(get(S(), 'sf').value, 345 / Math.hypot(s, Math.sqrt(3) * t));
  // 完全な両振りの曲げだけ → 疲労限度／応力
  near(get(S({}, { T: 0 }), 'fat').value, endurance(570, 50) / s);
  // 回らない軸は、曲げが片振り（グッドマン）
  near(1 / get(S({}, { T: 0, rot: 'fix' }), 'fat').value, s / 2 / endurance(570, 50) + s / 2 / 570);
  near(get(S(), 'R').value, 2); near(get(S(), 'dl').limit, 200 / 3000);
  near(get(S({ xg: 100 }, { G: 2 }), 'R').value, 3); assert.equal(get(S({}, { G: 2 }), 'R').st, 'none');
});
test('軸：段の隅が弱い。丸みを大きくすると強くなり、既設との比にも出る', () => {
  const o = { d1: 40, l1: 60, r1: .5, d2: 50, l2: 140, xf: 120 }, a = S(o, { n: '2' }), b = S(o, { n: '2' }, { r1: 4 });
  assert.match(get(a, 'fat').sub, /1・2段目の間/); assert.ok(get(b, 'fat').value > get(a, 'fat').value); near(get(b, 'fat').old, get(a, 'fat').value);
  near(get(b, 'xk').value, ktBend(50, 40, .5) / ktBend(50, 40, 4)); assert.equal(get(b, 'xz').value, 1); assert.equal(get(b, 'xz').st, 'ok');
  near(get(S(o, { n: '2' }, { d1: 38 }), 'xz').value, (38 / 40) ** 3); assert.equal(get(S(o, { n: '2' }, { d1: 38 }), 'xz').st, 'warn');
  assert.equal(get(S({ ...o, r1: '', d2: 40 }, { n: '2' }), 'fat').st, 'ok');   // 段が無ければ、丸みは要らない
});
test('軸：キー溝・入力の誤り・足りない値', () => {
  assert.ok(get(S({ kl: 40 }, { kseg: '1' }), 'fat').value < get(S(), 'fat').value); near(get(S({ kl: 40 }, { kseg: '1' }), 'keyT').value, 2000 * 100 / (50 * 14 * 40));
  assert.equal(get(S({ xb: 300 }), 'sf').st, 'err'); assert.equal(get(S({ xa: 200, xb: 0 }), 'sf').st, 'err'); assert.equal(get(S({}, { F: '' }), 'sf').st, 'none'); assert.equal(get(S({ mat: '' }), 'sf').st, 'none');
  // 荷重が無くても、既設との比は出る
  const r = get(S({}, { F: '', T: '' }, { d1: 55 }), 'xz'); assert.equal(r.st, 'ok'); near(r.value, 1.1 ** 3); assert.equal(get(S({}, { F: '' }, { d1: 55 }), 'sf').st, 'none');
});

test('板：曲げ・リブ・穴・ボルトは、手計算と同じ', () => {
  const o = { t: 9, B: 100, e: 120, hn: 2, hd: 14, he: 25, mat: 'SS400' }, l = { W: .8, ksh: 1.5 }, a = part('plate', o, l), Z = 72 * 81 / 6;
  near(get(a, 'sf').value, 235 / (800 * 1.5 * 120 / Z)); near(get(a, 'dl').value, 800 * 120 ** 3 / (3 * 206000 * 100 * 729 / 12)); assert.equal(get(a, 'he').st, 'ok');
  const r = part('plate', o, l, { rn: 1, tr: 6, hr: 50 }); assert.ok(get(r, 'xz').value > 3); near(get(r, 'sf').value / get(a, 'sf').value, get(r, 'xz').value);
  near(get(part('plate', o, { ...l, mode: 'pull', W: 10 }), 'sf').value, 235 / (15000 / 648));
  const b = part('plate', { ...o, bM: 'M12', bc: '8.8', bt: 4, bn: 2, bp: 70 }, { ...l, bolt: 'on' }); near(get(b, 'bolt').value, 640 / Math.hypot(1200 * 120 / (70 * 2 * 84.3), Math.sqrt(3) * 1200 / (4 * 84.3)));
  assert.equal(get(part('plate', { ...o, hn: 8 }, l), 'sf').st, 'err');
});

test('架台：曲げ・たわみ・座屈・溶接', () => {
  const o = { sec: 'S', H: 100, B: 100, t1: 4.5, L: 2000, mat: 'STKR400（角パイプ）' }, l = { sup: 'ss', W: 5, ksh: 1 }, a = part('frame', o, l), I = (100 ** 4 - 91 ** 4) / 12;
  near(get(a, 'sb').value, 5000 * 2000 / 4 / (I / 50)); near(get(a, 'sb').limit, 245 / 1.5); near(get(a, 'dl').value, 5000 * 2000 ** 3 / (48 * 206000 * I)); near(get(part('frame', o, { ...l, sup: 'cn', dist: 'u' }), 'dl').value, 5000 * 2000 ** 3 / (8 * 206000 * I));
  near(buckling(235, 205000, 100), 86.2, .02); assert.ok(buckling(235, 205000, 119.7) - buckling(235, 205000, 119.9) < 1);   // 規準の表：λ＝100 で約 86
  const c = part('frame', o, { ...l, N: 50 }); assert.equal(get(c, 'sc').st, 'ok'); near(get(c, 'lam').value, 2000 / Math.sqrt(I / (100 ** 2 - 91 ** 2)));
  near(get(part('frame', { ...o, ws: 5 }, { ...l, wl: 'on' }), 'wd').value, 2500 / (2 * 3.5 * 91));
  assert.ok(get(part('frame', { ...o, sec: 'H', t2: 8, mat: 'SS400', L: 6000 }, l), 'sb').limit < 235 / 1.5);   // 長い H は、横倒れで許容が下がる
  assert.equal(get(part('frame', o, l, { hn: 1, hd: 20 }), 'xz').st, 'warn');
});

test('ローラー・スプロケット', () => {
  const a = part('rotor', { D: 60.5, ts: 3.2, bw: 800, mat: 'STK400（丸パイプ）' }, { kind: 'roller', W: 1, ksh: 1 }), I = P * (60.5 ** 4 - 54.1 ** 4) / 64;
  near(get(a, 'sf').value, 235 / (1000 * 800 / 8 / (I / 30.25))); near(get(a, 'dl').value, 5 * 1000 * 800 ** 3 / (384 * 206000 * I));
  const b = part('rotor', { D: 138, d: 45, Dh: 75, kl: 40, mat: 'SS400' }, { T: 158 }, { d: 50, D: 144 }); near(get(b, 'keyT').value, 2000 * 158 / (50 * 14 * 40)); near(get(b, 'xv').value, (144 / 138 - 1) * 100); assert.equal(get(b, 'xv').st, 'warn');
  assert.equal(get(part('rotor', { D: 100, d: 50, Dh: 40, kl: 20 }, { T: 1 }), 'wall').st, 'err');
});

test('変更後：空欄は既設のまま。同じ値は、変えた所に数えない。材料を「その他」にしたら、強さを入れ直す', () => {
  const p = S({}, {}, { d1: 50 }); assert.equal(diffs(p).length, 0); assert.ok(!get(p, 'xz')); assert.equal(get(p, 'sf').old, undefined);
  const q = S({ sy: 300, sb: 500 }, {}, { mat: 'その他' }); assert.equal(after(q).sy, ''); assert.equal(get(q, 'sf').st, 'none');
  const ng = S({ d1: 15 }, {}, { d1: 16 }); assert.match(get(ng, 'sf').note, /既設も、同じ条件で NG/);
});

test('なぞり：2点の縮尺、斜めの写真（四角4点）、円', () => {
  const two = { t: '2', p: [[0, 0], [200, 0]], L: 100 }; assert.equal(measure({ t: 'len', p: [[10, 10], [10, 70]] }, two), 30); assert.equal(measure({ t: 'cir', p: [[0, 0], [40, 0], [20, 20]] }, two), 20); assert.equal(measure({ t: 'rad', p: [[0, 0], [40, 0], [20, 20]] }, two), 10);
  // 斜めから見た写真を作り、元の寸法に戻ることを確かめる
  const cam = ([x, y]) => { const w = 1 + .0011 * x + .0004 * y; return [(900 * (x / 300) + 80 * (y / 200) + 60) / w, (90 * (x / 300) + 620 * (y / 200) + 40) / w]; };
  const four = { t: '4', p: [[0, 0], [300, 0], [300, 200], [0, 200]].map(cam), W: 300, H: 200 }, f = mapper(four);
  for (const q of [[0, 0], [150, 100], [37, 181], [340, -20]]) { const g = f(cam(q)); near(g[0] + 1000, q[0] + 1000, 1e-9); near(g[1] + 1000, q[1] + 1000, 1e-9); }
  assert.equal(measure({ t: 'len', p: [cam([50, 50]), cam([250, 50])] }, four), 200); assert.equal(measure({ t: 'cir', p: [[180, 100], [120, 100], [150, 130]].map(cam) }, four), 60);
  assert.equal(mapper({ ...four, p: [four.p[0], four.p[2], four.p[1], four.p[3]] }), null); assert.equal(circle3([[0, 0], [1, 1], [2, 2]]), null); assert.equal(measure({ t: 'len', p: [[0, 0], [1, 1]] }, null), null);
});
test('なぞり：縮尺を直すと、なぞりで入れた値だけが変わる', () => {
  const p = newPart('shaft'), t = { img: 'a', w: 10, h: 10, cal: { t: '2', p: [[0, 0], [100, 0]], L: 100 }, marks: [{ f: 'd1', t: 'len', p: [[0, 0], [0, 50]] }, { f: 'l1', t: 'len', p: [[0, 0], [80, 0]] }] }; p.traces = [t]; p.old.d1 = 50; p.old.l1 = 81;
  assert.deepEqual([...tracedKeys(p)], ['d1']); recal(p, t, { ...t.cal, L: 200 }); assert.equal(p.old.d1, 100); assert.equal(p.old.l1, 81);
});

const dxf = (ents, head = '', blocks = '') => ['0\nSECTION\n2\nHEADER', head, '0\nENDSEC\n0\nSECTION\n2\nBLOCKS', blocks, '0\nENDSEC\n0\nSECTION\n2\nENTITIES', ents, '0\nENDSEC\n0\nEOF'].filter(Boolean).join('\n');
test('DXF：線・円・円弧・折れ線・ブロック・単位', () => {
  const a = parseDxf(dxf('0\nLINE\n8\n0\n10\n100\n20\n50\n11\n180\n21\n50\n0\nCIRCLE\n10\n120\n20\n80\n40\n10', '9\n$INSUNITS\n70\n1')); assert.equal(a.unit, 25.4); assert.deepEqual(a.prims, [['l', 0, 40, 80, 40], ['c', 20, 10, 10]]); assert.deepEqual([a.w, a.h], [80, 40]);
  const b = parseDxf(dxf('0\nLWPOLYLINE\n90\n2\n70\n1\n10\n0\n20\n0\n42\n1\n10\n20\n20\n0\n42\n1')); assert.equal(b.prims.length, 2); near(b.prims[0][3], 10); near(b.w, 20); near(b.h, 20);   // ふくらみ1が2つ＝円
  const c = parseDxf(dxf('0\nINSERT\n2\nB\n10\n5\n20\n5\n41\n2\n42\n2\n50\n90', '', '0\nBLOCK\n2\nB\n10\n0\n20\n0\n0\nLINE\n10\n0\n20\n0\n11\n10\n21\n0\n0\nCIRCLE\n10\n0\n20\n0\n40\n3\n0\nENDBLK')); assert.equal(c.prims.length, 2); near(c.prims[1][3], 6); near(Math.abs(c.prims[0][4] - c.prims[0][2]), 20);
  const d = parseDxf(dxf('0\nARC\n10\n0\n20\n0\n40\n10\n50\n0\n51\n90')).prims[0]; near(d[3], 10); near(circle3([[d[4], d[5]], [d[6], d[7]], [d[8], d[9]]]).r, 10);
  const e = parseDxf(dxf('0\nPOLYLINE\n70\n0\n0\nVERTEX\n10\n0\n20\n0\n0\nVERTEX\n10\n30\n20\n40\n0\nSEQEND').replace(/\n/g, '\r\n')); assert.deepEqual(e.prims, [['l', 0, 40, 30, 0]]);
  assert.throws(() => parseDxf('AC1027xxx'), /DWG/); assert.throws(() => parseDxf('AutoCAD Binary DXF'), /バイナリ/); assert.throws(() => parseDxf('こんにちは'), /読み取れません/);
});

test('案件：前の版のファイルも開ける。部品・画像の往復。壊れたデータは落とす', () => {
  const old = JSON.parse(fileText([sample()])); delete old.projects[0].p; delete old.projects[0].use.p; delete old.images; old.ver = 1; const o = parseFile(JSON.stringify(old))[0]; assert.deepEqual(o.p, []); assert.equal(o.use.p, true); assert.equal(o.b.P, .75); assert.deepEqual(parseImages(JSON.stringify(old)), {});
  const p = sample(); p.p[0].traces = [{ img: 'x1', kind: 'img', name: 'a.jpg', w: 10, h: 10, cal: null, marks: [{ f: 'd1', t: 'len', p: [[0, 0], [1, 1]] }] }]; const img = { x1: 'data:image/png;base64,AAAA' }, t = fileText([p], img); assert.deepEqual(parseFile(t)[0], p); assert.deepEqual(parseImages(t), img); assert.deepEqual(imageIds([p]), ['x1']);
  assert.deepEqual(parseImages(fileText([], { y: 'javascript:alert(1)', 'z"<': 'data:image/png;base64,AA' })), {});
  const bad = normalize({ p: [{ type: '__proto__', id: '"><b>', traces: [{ img: 'a', w: 5, h: 5, cal: { t: '2', p: [[0, 0]], L: 1 }, marks: [{ f: 'zz', t: 'len', p: [] }] }, { img: '<' }] }, 5, null] }); assert.equal(bad.p.length, 1); assert.equal(bad.p[0].type, 'shaft'); assert.match(bad.p[0].id, /^[a-z0-9]+$/); assert.equal(bad.p[0].traces[0].cal, null); assert.deepEqual(bad.p[0].traces[0].marks, []);
  const s = sample().p[0], c = copyPart(s); assert.notEqual(c.id, s.id); assert.deepEqual(c.old, s.old);
});

test('新しい部品は、すべて未確認。サンプルと計算書に、NaN を出さない', () => {
  for (const t of Object.keys(PART_TYPES)) { const p = newProject(); p.p = [newPart(t)]; const r = partChecks(p.p[0]); assert.ok(r.length && r.every(x => x.st === 'none'), t + JSON.stringify(r.filter(x => x.st !== 'none'))); assert.ok(Object.values(measureList(p)).flat().some(x => x.k === 'p')); assert.doesNotMatch(reportHtml(p), /NaN|undefined|Infinity|null/); }
  const s = sample(); s.p[0].name = '<b>x</b>'; const h = reportHtml(s, () => '<svg></svg>'); assert.doesNotMatch(h, /NaN|undefined|Infinity|null|<b>x/); assert.match(h, /部品の交換・トレース/);
});

test('部品の図：空・極端な値でも、壊れない', async () => {
  const { partDrawing } = await import('../src/ui/partdraw.js');
  for (const base of [...Object.keys(PART_TYPES).map(newPart), ...sample().p]) for (const v of [undefined, '', 0, -5, 'あ', .001, 1, 1e6]) for (const w of ['old', 'neu']) {
    const p = normalizePart(JSON.parse(JSON.stringify(base))); if (v !== undefined) for (const f of PART_TYPES[p.type].dims) if (f.type !== 'select') p[w][f.k] = v;
    const forms = p.type === 'rotor' ? [['kind', 'roller'], ['kind', 'disk']] : p.type === 'plate' ? [['mode', 'bend'], ['mode', 'pull']] : p.type === 'frame' ? [['sup', 'ss'], ['sup', 'ff'], ['sup', 'cn']] : [['n', '1'], ['n', '6']];
    for (const [k, x] of forms) for (const sec of p.type === 'frame' ? ['', 'H', 'C', 'S', 'P', 'F'] : ['']) { p.load[k] = x; if (sec) p.old.sec = sec; const s = partDrawing(p), at = `${p.type} ${w} ${v} ${x} ${sec}`; assert.doesNotMatch(s, /NaN|undefined|Infinity|null/, at); assert.doesNotMatch(s, / (width|height|r)="-/, at); for (const r of partChecks(p)) assert.ok(r.value == null || Number.isFinite(r.value), at); }
  }
});

test('既設との比較：材料が分からなくても、同じ材料なら出る', () => {
  for (const base of sample().p) {
    const rel = p => partChecks(p).filter(r => /\.x[zke]$/.test(r.id)).map(r => r.value), a = JSON.parse(JSON.stringify(base)); a.neu.mat = ''; if (!a.old.mat) a.old.mat = 'S45C（焼ならし）';
    const b = JSON.parse(JSON.stringify(a)); b.old.mat = ''; assert.deepEqual(rel(b), rel(a));
  }
  const c = JSON.parse(JSON.stringify(sample().p[0])); c.old.mat = ''; c.neu.mat = 'SCM435'; assert.ok(partChecks(c).filter(r => /\.xz$/.test(r.id)).every(r => r.st === 'none'));   // 変更後だけ分かるときは、比べられない
});

test('既設との比較：長さ・位置を変えたら、同じ荷重で増える曲げも入る', () => {
  const rel = (p, k) => partChecks(p).find(r => r.id.endsWith(`.x${k}`)), mk = (t, old, neu, load = {}) => { const p = newPart(t); Object.assign(p.old, old); Object.assign(p.neu, neu); Object.assign(p.load, load); return p; };
  const pl = { t: 9, B: 100, e: 120, hn: 0 }, fr = { sec: 'H', H: 200, B: 100, t1: 5.5, t2: 8, L: 1000 }, ro = { D: 60, bw: 600, ts: 3 };
  for (const p of [mk('plate', pl, { e: 240 }), mk('frame', fr, { L: 2000 }), mk('rotor', ro, { bw: 1200 }, { kind: 'roller' })]) { near(rel(p, 'z').value, .5); near(rel(p, 'e').value, 1 / 8); assert.equal(rel(p, 'z').st, 'warn'); }
  near(rel(mk('plate', { ...pl, e: '' }, { t: 18 }), 'z').value, 4);   // 張り出しを変えないなら、寸法が無くても出る
  // 軸：同じ太さで、間隔だけ2倍（まん中の荷重）→ 曲げは2倍。たわみの最大は、前は張り出した端 P・L²／16×400、後はまん中 P・(2L)³／48
  const sh = { d1: 40, l1: 400, d2: 40, l2: 400, d3: 40, l3: 400, xa: 400, xb: 800, xf: 600 }, w = mk('shaft', sh, { xa: 200, xb: 1000 });
  near(rel(w, 'm').value, .5); near(rel(w, 'e').value, (400 ** 2 / 16 * 400) / (800 ** 3 / 48), 1e-3); near(rel(w, 'z').value, 1);
  assert.equal(rel(mk('shaft', sh, { d1: 50, d2: 50, d3: 50 }), 'm'), undefined);
  // 出た比は、荷重を入れたときの安全率の比と同じ
  const q = mk('plate', { ...pl, mat: 'SS400' }, { e: 150, t: 12 }, { W: 1 }), sf = partChecks(q).find(r => r.id.endsWith('.sf')); near(rel(q, 'z').value, sf.value / sf.old, 1e-5);
});
