// 計算部分（画面なし）の確認。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { chainChecks, pitchDia } from '../src/core/chain.js';
import { lifeHours } from '../src/core/shaft.js';
import { keyFor } from '../src/core/tables.js';
import { hertzLine, hertzPoint, wheelChecks, wheelLoads } from '../src/core/wheel.js';
import { fitChecks } from '../src/core/fit.js';
import { fileText, newProject, normalize, parseFile, sample } from '../src/core/model.js';
import { measureList, summarize } from '../src/core/summary.js';
import { reportHtml } from '../src/core/report.js';
import { createUndo } from '../src/core/undo.js';

const near = (a, b, r = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * r + 1e-9, `${a} ≒ ${b}`);
const get = (rows, id) => rows.find(r => r.id === id);
const B = (o = {}) => ({ ...sample().b, ...o }), A = (o = {}) => ({ ...sample().a, ...o });

test('スプロケットのピッチ円径（#80 12枚は 98.14）', () => { near(pitchDia(25.4, 12), 98.138); near(pitchDia(25.4, 17), 138.23); });

test('モータの容量からの張力と安全率は、手計算と同じ', () => {
  const r = chainChecks(B()), T = 9550 * 0.75 * 0.9 / (1730 / 30), F = 2 * T / 98.138;
  near(get(r, 'b.T1').value, T); near(get(r, 'b.F').value, F); near(get(r, 'b.sf').value, 55.6 / (F * 1.3));
  assert.equal(get(r, 'b.sf').st, 'ok'); assert.equal(get(r, 'b.z').st, 'warn');
});

test('チェーンの伸び：#80 の10リンク 257.81mm は 1.5%', () => {
  const at = L => get(chainChecks(B({ eL: L })), 'b.el');
  assert.equal(at(257.81).value, 1.5); assert.equal(at(257.81).st, 'ok'); assert.equal(at(258.5).st, 'ng'); assert.equal(at(200).st, 'err');
});

test('リンク数は偶数に切り上げ、軸が当たる心間は誤り', () => {
  const at = C => get(chainChecks(B({ C })), 'b.links');
  assert.equal(at(399).value, 46); assert.equal(at(400).value, 48);   // 計算値は 46.04
  assert.equal(at(100).st, 'err');
});

test('軸：両持ちの中央と、片持ちの曲げを手計算と比べる', () => {
  const o = { mode: 'force', F0: 10, vc: 10, size: '80', z2: 17, sd: 50, sL: 200, km: 1, kt: 1, kw: 'なし' }, T = 10 * 138.23 / 2;
  const tau = m => 16000 * Math.hypot(m, T) / (Math.PI * 50 ** 3);
  const a = chainChecks(B({ ...o, sup: 'both', sa: 100 })), b = chainChecks(B({ ...o, sup: 'over', sa: 60 }));
  near(get(a, 'b.tau').value, tau(500)); near(get(a, 'b.brg').value, 5);
  near(get(b, 'b.tau').value, tau(600)); near(get(b, 'b.brg').value, 13);
  near(get(a, 'b.tau').limit, Math.min(0.3 * 345, 0.18 * 570));
  assert.equal(get(a, 'b.keyT'), undefined);
  const d = get(a, 'b.dreq').value;
  near(get(chainChecks(B({ ...o, sup: 'both', sa: 100, sd: d })), 'b.tau').value, get(a, 'b.tau').limit);
});

test('両持ちで、荷重の位置が軸受の外なら入力の誤り', () => assert.equal(get(chainChecks(B({ sL: 100, sa: 120 })), 'b.tau').st, 'err'));

test('軸受の寿命とキーの表', () => {
  near(lifeHours(35, 5, 100, 'ball'), 1e6 / 6000 * 343); near(lifeHours(10, 5, 100, 'roller'), 1e6 / 6000 * 2 ** (10 / 3));
  assert.deepEqual(keyFor(50), { b: 14, h: 9 }); assert.deepEqual(keyFor(50.1), { b: 16, h: 10 }); assert.equal(keyFor(200), null);
});

test('空欄・0・負・文字は、OK にも NaN にもならない', () => {
  for (const [rows, keys] of [[chainChecks, ['P', 'nm', 'i', 'z1', 'z2', 'sd', 'sL', 'bC', 'size', 'ks', 'eta']], [wheelChecks, ['m1', 'Lw', 'D', 'Hw', 'ac', 'nw', 'v']]]) {
    const src = rows === chainChecks ? B() : A({ Hr: 230 });
    for (const k of keys) for (const bad of ['', 0, -1, 'abc']) {
      const out = rows({ ...src, [k]: bad });
      for (const c of out) { assert.ok(c.value === null || Number.isFinite(c.value), `${k}=${bad} ${c.id}`); if (c.st === 'none') assert.ok(c.need.length); if (c.st === 'err') assert.ok(c.err.length); }
      assert.ok(out.some(c => c.st === 'none' || c.st === 'err'), `${k}=${bad}`);
    }
  }
});

test('何も入れていない案件は、OK が1つも無い', () => {
  const { total } = summarize(newProject());
  assert.equal(total.err, 0); assert.ok(total.none > 10); assert.equal(total.ok, 0);
});

test('輪重：前後の和は全部の重さ、加減速で増減する', () => {
  const w = wheelLoads(A()).full.v;
  near(w.R1 + w.R2, 5200 * 9.80665 / 1000); near(w.R2, (4200 * 1300 + 1000 * 1400) * 9.80665 / 1000 / 2800); near(w.dR, (4200 * 3500 + 1000 * 9000) * 0.3 / 1000 / 2800);
  assert.equal(get(wheelChecks(A({ ac: 5 })), 'a.Rmin').st, 'ng');
});

test('空滑り：荷なしのほうが不利なら、荷なしの値を使う', () => {
  const o = A({ dr: '1', x1: 2000, x2: 0, m2: 3000, h2: 0 }), w = wheelLoads(o), r = get(wheelChecks(o), 'a.slip').value;
  const s = c => 0.15 * (c.R1 - c.dR) / (c.m * (0.3 + 0.02 * 9.80665) / 1000);
  assert.ok(s(w.empty.v) < s(w.full.v)); near(r, s(w.empty.v));
});

test('接触面圧：線接触の係数 0.418、点接触は球の厳密解', () => {
  near(hertzLine(20000, 40, 125), 0.418 * Math.sqrt(20000 * 206000 / (40 * 125)), 2e-3);
  const F = 5000, r = 100, Es = 206000 / (2 * 0.91), a = Math.cbrt(3 * F * r / (4 * Es));
  near(hertzPoint(F, r, r), 1.5 * F / (Math.PI * a * a));   // 同じ半径の直交する円筒は、球と平面と同じ
});

test('接触面圧：丸みのあるレールは、平らより大きい', () => {
  const p = rc => get(wheelChecks(A({ Hr: 230, rc })), 'a.p');
  assert.ok(p(300).value > p(0).value); assert.equal(p(0).limit, 690);
});

test('取り合い：一致・差・空き・質量・未確認', () => {
  const [a, b] = fitChecks(sample().c), g = (x, k, i) => get(x.rows, `c.${k}.${i}`);
  assert.equal(g(a, 'd', 0).st, 'ok');
  assert.equal(g(a, 'H', 0).st, 'ng'); assert.match(g(a, 'H', 0).note, /ライナー.*10 mm/);
  assert.equal(g(a, 'L', 0).st, 'ok'); assert.match(g(a, 'L', 0).note, /空き/);
  assert.equal(g(b, 'd', 1).st, 'ng'); assert.equal(g(b, 'm', 1).st, 'warn'); assert.equal(g(b, 'tb', 1).st, 'warn');
  assert.equal(g(b, 'W', 1).st, 'none'); assert.equal(g(b, 'W', 1).need[0].who, 'field');
  assert.equal(g(b, 'T', 1).need[0].who, 'maker');
});

test('取り合い：取付方式が違えば要改造で、取付の寸法は比べない', () => {
  const c = sample().c; c.cands[0].mount = 'flange';
  const r = fitChecks(c)[0].rows;
  assert.equal(r[0].st, 'ng'); assert.ok(!r.some(x => x.id.startsWith('c.H.') || x.id.startsWith('c.d.'))); assert.ok(r.some(x => x.id === 'c.L.0'));
});

test('確かめる項目は、同じものを重ねない。使わない機能は数えない', () => {
  const p = newProject(), l = measureList(p), all = Object.values(l).flat().map(x => x.k + x.label);
  assert.equal(new Set(all).size, all.length);
  p.use = { c: false, b: false, a: false };
  assert.deepEqual(measureList(p), { field: [], maker: [], us: [] }); assert.equal(summarize(p).total.all, 0);
});

test('保存と読み込み。壊れたファイル・別のファイルは断る', () => {
  const p = sample();
  assert.deepEqual(parseFile(fileText([p])), [p]);
  for (const t of ['{', '[]', '{"app":"x","projects":[{}]}', 'null']) assert.throws(() => parseFile(t));
  assert.equal(normalize({ b: { size: '999', P: { x: 1 } }, c: { cands: [null, 5] } }).b.size, '');
});

test('計算書：利用者の文字はエスケープし、NaN を出さない', () => {
  const p = sample(); p.info.name = '<script>alert(1)</script>'; p.c.cands[0].name = '<b>x</b>'; p.b.P = '<i>';
  for (const h of [reportHtml(p), reportHtml(newProject())]) { assert.ok(!/<script|<b>x|<i>/.test(h)); assert.ok(!/NaN|Infinity|undefined|null/.test(h)); }
  assert.match(reportHtml(newProject()), /未確認/);
});

test('元に戻す：同じ欄の続きは1回分', () => {
  const u = createUndo(), p = newProject(); u.open(p);
  p.info.name = 'あ'; u.note(p, 1); p.info.name = 'あい'; u.note(p, 2); p.b.P = 1; u.note(p, 3);
  assert.equal(u.undo(p.id).info.name, 'あい'); assert.equal(u.undo(p.id).info.name, ''); assert.equal(u.undo(p.id), null);
  assert.equal(u.redo(p.id).info.name, 'あい');
  const q = newProject(); u.open(q); q.b.size = '80'; u.note(q, 1, true); q.b.size = '25'; u.note(q, 2, true); assert.equal(u.undo(q.id).b.size, '80');
});

test('最小の輪重がちょうど 0 は NG。仮値の印は、はじめの値のままのときだけ', async () => {
  const { isProv, judge, val } = await import('../src/core/calc.js');
  assert.equal(judge({ q: val(0), limit: val(0), op: '>' }).st, 'ng');
  assert.ok(isProv({ k: 'sf', d: 7, prov: true }, { sf: 7 })); assert.ok(!isProv({ k: 'sf', d: 7, prov: true }, { sf: 8 }));
});

// 図面：どんな値でも、壊れた図（NaN など）にしない
test('図面：空・極端な値・取付方式の組み合わせでも、壊れない', async () => {
  const { chainDrawing, craneDrawing, fitDrawing, shaftDrawing } = await import('../src/ui/draw.js');
  const { checksOf } = await import('../src/core/summary.js');
  const { newProject, sample } = await import('../src/core/model.js');
  const { newCand } = await import('../src/core/fit.js');
  const ok = (svg, at) => { assert.doesNotMatch(svg, /NaN|undefined|Infinity|null/, at); assert.match(svg, /^<svg .*<\/svg>$/s, at); for (const m of svg.matchAll(/ (?:width|height|r)="(-[\d.]+)"/g)) assert.fail(`${at} 負の大きさ ${m[0]}`); };
  const all = (p, at) => { ok(chainDrawing(p.b, checksOf(p, 'b')), `${at} チェーン`); for (const k of ['a', 'b']) ok(shaftDrawing(p[k], checksOf(p, k), k), `${at} 軸${k}`); ok(craneDrawing(p.a, checksOf(p, 'a')), `${at} 走行部`); };
  for (const make of [newProject, sample]) for (const v of [undefined, null, 0, -5, NaN, .001, 1, 1e7]) {
    const p = make(); if (v !== undefined) for (const k of ['a', 'b']) for (const f of Object.keys(p[k])) if (typeof p[k][f] === 'number' || p[k][f] == null) p[k][f] = v;
    for (const mode of ['power', 'force']) for (const sup of ['both', 'over']) { p.b.mode = mode; p.a.sup = p.b.sup = sup; all(p, `${make.name} ${v} ${mode} ${sup}`); }
    for (const a of ['foot', 'flange', 'hollow']) for (const b of ['foot', 'flange', 'hollow']) { const q = make(); q.c.mount = a; const c = { ...newCand(''), mount: b }; if (v !== undefined) for (const k of ['d', 'd2', 'sl', 'H', 'e', 'pa', 'pb', 'sp', 'pcd', 'hd', 'hn', 'hl', 'ta', 'L', 'W', 'T']) { q.c.old[k] = v; c.v[k] = v; } ok(fitDrawing(q.c, c), `${a}→${b} ${v}`); }
  }
});
