// 部品の交換・トレース：既設の寸法（old）と、変更後（neu。空欄は「既設のまま」）を並べ、同じ荷重（load）で両方の強さを出す
import { der, fmt, inp, isBlank, judge, val } from './calc.js';
import { BOLTS, BOLT_CLASS, KT_BEND, KT_TORSION, PART_MATS, keyFor } from './tables.js';
import { SHAPES, section, stack } from './section.js';

const OTHER = 'その他', PI = Math.PI;
const MM = 'mm', MPA = 'N/mm²';
export const MAX_SEG = 6, MAX_PARTS = 20;
const mats = [
  { k: 'mat', label: '材料', type: 'select', opts: [['', '選ぶ'], ...Object.keys(PART_MATS), OTHER], who: 'maker', grp: '材料' },
  { k: 'sy', label: '降伏点（耐力）', unit: MPA, who: 'maker', grp: '材料', show: (c, o) => o.mat === OTHER }, { k: 'sb', label: '引張強さ', unit: MPA, who: 'maker', grp: '材料', show: (c, o) => o.mat === OTHER }
];
const KSH = { k: 'ksh', label: '衝撃の係数', d: 1.5, prov: true, hint: '静かに掛かる 1.0、動く荷 1.5、ぶつかる 2 以上が目安' }, SF = { k: 'sf', label: '必要な安全率（降伏点に対して）', d: 2, prov: true };
const keyLim = show => [{ k: 'kta', label: 'キーの許容せん断応力', unit: MPA, d: 50, prov: true, show }, { k: 'kpa', label: 'キーの許容面圧', unit: MPA, d: 100, prov: true, show }];
const num = v => typeof v === 'number' && v > 0 ? v : null;
const seq = n => Array.from({ length: n }, (_, i) => i + 1);

// ── 材料と、共通の計算 ──
// caps は「既設の何倍か」の元になる値。mv＝変えた欄。長さや位置を変えたときは、同じ荷重で曲げが増える分も入れる
const NONE = new Set(), arm = 'を、同じ荷重で比べた値';
function mat(o) {
  if (isBlank(o.mat)) { const q = { v: null, need: [{ label: '材料', who: 'maker' }], err: [] }; return { sy: q, sb: q, E: q }; }
  const m = PART_MATS[o.mat];
  return m ? { sy: val(m.sy), sb: val(m.sb), E: val(m.E) } : { sy: inp(o, mats[1]), sb: inp(o, mats[2]), E: val(206000) };
}
// 空欄でよい項目は、0 とする（キーの標準は keySize が補う）
const reader = defs => { const D = Object.fromEntries(defs.map(f => [f.k, f])); return (o, k) => { const f = D[k]; return f.opt && isBlank(o[k]) ? val(0) : inp(o, f.opt ? { ...f, zero: true } : f); }; };
const all = qs => der(qs, (...v) => v);

// ── 段付き軸・ピン ──
const segs = seq(MAX_SEG), upTo = i => c => +c.n >= i, hasKey = c => !!c.kseg;
const keyD = (c, o) => num(o[`d${c.kseg}`]);
const SHAFT_DIMS = [
  ...segs.flatMap(i => [
    { k: `d${i}`, label: `${i}段目の径`, unit: MM, who: 'field', grp: '段の寸法（左の端から）', show: upTo(i), dia: true }, { k: `l${i}`, label: `${i}段目の長さ`, unit: MM, who: 'field', grp: '段の寸法（左の端から）', show: upTo(i) },
    ...(i < MAX_SEG ? [{ k: `r${i}`, label: `${i}・${i + 1}段目の間の隅の丸み`, unit: MM, who: 'field', grp: '段の寸法（左の端から）', show: upTo(i + 1), hint: '半径。角なら 0.2 と入れる' }] : [])]),
  ...[['xa', '左の軸受の中心'], ['xb', '右の軸受の中心'], ['xf', '荷重の位置'], ['xg', '荷重2の位置']].map(([k, label]) => ({ k, label, unit: MM, who: 'field', zero: true, grp: '位置（左の端からの距離）', show: k === 'xg' ? c => num(c.G) : undefined })),
  { k: 'kb', label: 'キーの幅', unit: MM, grp: 'キー', show: hasKey, opt: true, auto: (o, c) => keyFor(keyD(c, o))?.b }, { k: 'kh', label: 'キーの高さ', unit: MM, grp: 'キー', show: hasKey, opt: true, auto: (o, c) => keyFor(keyD(c, o))?.h },
  { k: 'kl', label: 'キーの有効長さ', unit: MM, who: 'field', grp: 'キー', show: hasKey, hint: '両端の丸みを除いた長さ' }, ...mats];
const SHAFT_LOAD = [
  { k: 'n', label: '段の数', type: 'select', opts: segs.map(String), d: '3' }, { k: 'rot', label: '使い方', type: 'select', opts: [['rot', '回る軸（荷重の向きは一定）'], ['fix', '回らない軸・ピン']], d: 'rot' },
  { k: 'F', label: '荷重', unit: 'kN', who: 'us', hint: '軸に直角に掛かる力' }, { k: 'G', label: '荷重2', unit: 'kN', opt: true, hint: '無ければ空欄' }, { k: 'T', label: 'トルク', unit: 'N·m', who: 'us', zero: true, hint: '伝えないときは 0' },
  { k: 'kseg', label: 'キー溝のある段', type: 'select', opts: [['', 'なし'], ...segs.map(i => [String(i), `${i}段目`])], d: '' }, KSH, SF, { k: 'sff', label: '必要な疲労の安全率', d: 1.5, prov: true },
  { k: 'kfb', label: 'キー溝の応力集中（曲げ）', d: 2.1, prov: true, show: hasKey }, { k: 'kfs', label: 'キー溝の応力集中（ねじり）', d: 3, prov: true, show: hasKey }, ...keyLim(hasKey), { k: 'dl', label: 'たわみの限度（軸受の間隔÷）', d: 3000, prov: true }];
function ktOf(table, D, d, r) {
  const q = D / d;
  if (q < 1.0001) return 1;
  const x = Math.min(Math.max(q, table[0][0]), table.at(-1)[0]), i = Math.max(1, table.findIndex(t => t[0] >= x)), at = t => t[1] * Math.min(r / d, .3) ** t[2], a = table[i - 1], b = table[i];
  return Math.max(1, at(a) + (at(b) - at(a)) * (x - a[0]) / (b[0] - a[0]));
}
export const ktBend = (D, d, r) => ktOf(KT_BEND, D, d, r), ktTorsion = (D, d, r) => ktOf(KT_TORSION, D, d, r);
// 疲労限度 N/mm²：0.5σB × 表面（機械加工）× 寸法の係数（Shigley の教科書の式）
export const endurance = (sb, d) => Math.min(.5 * sb, 700) * Math.min(1, 4.51 * sb ** -.265) * Math.min(1, d <= 51 ? 1.24 * d ** -.107 : 1.51 * d ** -.157);

// 軸受2点で支えた、段付き軸の曲げ。M は N·mm、位置は mm、力は N
export function beam({ d, l, xa, xb, loads, E }) {
  const end = l.reduce((s, x) => s + x, 0), Rb = loads.reduce((s, [F, x]) => s + F * (x - xa), 0) / (xb - xa), Ra = loads.reduce((s, [F]) => s + F, 0) - Rb;
  const M = x => Ra * Math.max(0, x - xa) + Rb * Math.max(0, x - xb) - loads.reduce((s, [F, p]) => s + F * Math.max(0, x - p), 0);
  const edges = []; let e = 0; for (const x of l) edges.push(e += x);
  const dAt = x => d[Math.max(0, edges.findIndex(t => x <= t + 1e-9))], N = 600, h = end / N, cur = i => M(i * h) / (E * PI * dAt(i * h) ** 4 / 64);
  // たわみ：曲がりを2回積分し、軸受の位置で 0 になるように合わせる
  const y = [0]; let s = 0;
  for (let i = 1; i <= N; i++) { const k = (cur(i - 1) + cur(i)) / 2, s0 = s; s += k * h; y.push(y[i - 1] + (s0 + s) / 2 * h); }
  const yAt = x => { const i = Math.min(N - 1, Math.floor(x / h)); return y[i] + (y[i + 1] - y[i]) * (x / h - i); }, ya = yAt(xa), g = (yAt(xb) - ya) / (xb - xa);
  return { M, Ra, Rb, end, edges, dAt, defl: Math.max(...y.map((v, i) => Math.abs(v - ya - g * (i * h - xa)))) };
}
function shaft(o, c, mv = NONE) {
  const get = reader(SHAFT_DIMS), L = reader(SHAFT_LOAD), n = +c.n, ks = +c.kseg <= n ? +c.kseg : 0, m = mat(o);
  const d = seq(n).map(i => get(o, `d${i}`)), l = seq(n).map(i => get(o, `l${i}`)), F = L(c, 'F'), G2 = L(c, 'G'), T = L(c, 'T'), ksh = L(c, 'ksh');
  // 隅の丸みは、径の違う所だけで要る
  const r = seq(n - 1).map(i => d[i - 1].v != null && d[i - 1].v === d[i].v ? val(1) : get(o, `r${i}`));
  const xs = ['xa', 'xb', 'xf'].map(k => get(o, k)), xg = num(c.G) ? get(o, 'xg') : val(0);
  const geo = der([all(d), all(l), ...xs, xg, F, G2, m.E], (dd, ll, xa, xb, xf, x2, f, g, E) => {
    const end = ll.reduce((s, x) => s + x, 0);
    if (xb <= xa) throw new Error('軸受の中心：右は、左より大きい値を入れてください');
    for (const [t, x] of [['右の軸受の中心', xb], ['荷重の位置', xf], ...(g ? [['荷重2の位置', x2]] : [])]) if (x > end + 1e-6) throw new Error(`${t}：軸の全長 ${fmt(end)} mm を超えています`);
    return { ...beam({ d: dd, l: ll, xa, xb, loads: g ? [[f * 1000, xf], [g * 1000, x2]] : [[f * 1000, xf]], E }), d: dd, span: xb - xa, pts: g ? [xf, x2] : [xf], xa, xb };
  });
  // 調べる断面：荷重・軸受の位置、段の付け根、キー溝
  const kfb = ks ? L(c, 'kfb') : val(1), kfs = ks ? L(c, 'kfs') : val(1);
  const secs = der([geo, all(r), kfb, kfs], (g, rr, b, s) => [
    ...[...g.pts, g.xa, g.xb].map((x, i) => ({ at: i < g.pts.length ? `荷重${i ? 2 : ''}の位置` : '軸受の位置', x, d: g.dAt(x), M: Math.abs(g.M(x)), kb: 1, ks: 1 })),
    ...rr.map((q, i) => { const a = g.d[i], e = g.d[i + 1], D = Math.max(a, e), w = Math.min(a, e); return { at: `${i + 1}・${i + 2}段目の間`, x: g.edges[i], d: w, M: Math.abs(g.M(g.edges[i])), kb: ktBend(D, w, q), ks: ktTorsion(D, w, q) }; }),
    ...(ks ? [(() => { const x0 = ks > 1 ? g.edges[ks - 2] : 0, x1 = g.edges[ks - 1], x = [x0, x1, ...g.pts, g.xa, g.xb].filter(t => t >= x0 && t <= x1).reduce((a, t) => Math.abs(g.M(t)) > Math.abs(g.M(a)) ? t : a); return { at: `キー溝（${ks}段目）`, x, d: g.d[ks - 1], M: Math.abs(g.M(x)), kb: b, ks: s }; })()] : [])]);
  const worst = fn => der([secs, T, ksh, m.sy, m.sb], (ss, t, k, sy, sb) => { const w = ss.map(s => ({ ...s, n: fn(s, t * 1000 * k, s.M * k, sy, sb) })).reduce((a, b) => b.n < a.n ? b : a); if (!Number.isFinite(w.n)) throw new Error('荷重もトルクも 0 です'); return w; });
  const st = worst((s, t, M, sy) => sy / (Math.hypot(32 * M, Math.sqrt(3) * 16 * t) / (PI * s.d ** 3)));
  const rot = c.rot !== 'fix', ft = worst((s, t, M, sy, sb) => { const Ma = rot ? M : M / 2, Mm = rot ? 0 : M / 2, e = endurance(sb, s.d), q = (a, b) => Math.sqrt(4 * (s.kb * a) ** 2 + 3 * (s.ks * b) ** 2); return PI * s.d ** 3 / (16 * (q(Ma, t / 2) / e + q(Mm, t / 2) / sb)); });
  const n_ = q => der([q], w => w.n), where = q => `いちばん弱い所：${q.v.at}（左の端から ${fmt(q.v.x)} mm、φ${fmt(q.v.d)}）、曲げ ${fmt(q.v.M / 1000)} N·m、応力集中 曲げ ${fmt(q.v.kb)}・ねじり ${fmt(q.v.ks)}`;
  const rows = [
    judge({ id: 'sf', group: '軸の強さ', name: '降伏の安全率', op: '>=', q: n_(st), limit: L(c, 'sf'), formula: 'σy／√(σ²＋3τ²)　σ＝32M／(πd³)、τ＝16T／(πd³)', sub: () => where(st) }),
    judge({ id: 'fat', group: '軸の強さ', name: '疲労の安全率', op: '>=', q: n_(ft), limit: L(c, 'sff'), formula: '1／n＝16／(πd³)・{√(4(Kb・Ma)²＋3(Ks・Ta)²)／σw＋√(4(Kb・Mm)²＋3(Ks・Tm)²)／σB}', sub: () => where(ft),
      note: `${rot ? '曲げは両振り' : '曲げは片振り'}、トルクは 0 と最大の繰り返しとした。切欠きの感度は 1（安全側）。はめあい・さび・傷は含みません` }),
    judge({ id: 'dl', group: '軸の強さ', name: 'たわみ（最大）', unit: MM, q: der([geo], g => g.defl), limit: der([geo, L(c, 'dl')], (g, k) => g.span / k), formula: '段ごとの太さで、曲がりを積分した値', soft: true }),
    judge({ id: 'R', group: '軸の強さ', name: '軸受の荷重（大きいほう）', unit: 'kN', q: der([geo], g => Math.max(Math.abs(g.Ra), Math.abs(g.Rb)) / 1000), note: '寿命は「チェーン・軸」「車輪・レール」で調べられます' })];
  if (ks && T.v !== 0) rows.push(...keyRows(T, d[ks - 1], keySize(o, d[ks - 1]), get(o, 'kl'), L(c, 'kta'), L(c, 'kpa')));
  const cap = f => all(d.map(f)), moved = [...mv].some(k => /^(l\d|xa|xb|xf|xg)$/.test(k));
  // 位置を変えたとき：同じ荷重での、曲げの余裕とたわみ（荷重が1つなら、大きさは割り算で消える）
  const g1 = !moved ? null : der([all(d), all(l), ...xs, xg, num(c.G) ? F : val(1), G2, m.E, m.sy], (dd, ll, xa, xb, xf, x2, f, g, E, sy) => {
    const end = ll.reduce((s, x) => s + x, 0); if (xb <= xa || Math.max(xb, xf, g ? x2 : 0) > end + 1e-6) throw new Error('軸受と荷重の位置：軸の中に、左から順に入れてください');
    const b = beam({ d: dd, l: ll, xa, xb, loads: g ? [[f * 1000, xf], [g * 1000, x2]] : [[f * 1000, xf]], E }), at = [...[xf, ...(g ? [x2] : []), xa, xb].map(x => [b.dAt(x), x]), ...dd.slice(1).map((e, i) => [Math.min(e, dd[i]), b.edges[i]])], q = Math.min(...at.map(([e, x]) => e ** 3 * sy / Math.abs(b.M(x))));
    if (!Number.isFinite(q) || !(b.defl > 0)) throw new Error('荷重が軸受の真上にあり、曲げが出ません'); return { q, e: 1 / b.defl };
  });
  return { rows, worst: ft.v || st.v, geo: geo.v, caps: [
    { id: 'z', name: moved ? '太さごとの強さ' : '曲げの強さ', q: der([cap(x => der([x], v => v ** 3)), m.sy], (z, s) => z.map(x => x * s)), note: 'd³×降伏点を段ごとに比べ、いちばん下がる段の値' }, ...(moved ? [{ id: 'm', name: '曲げに耐える荷重', q: der([g1], g => [g.q]), note: `長さ・位置の変更も入れて、d³×降伏点÷曲げ${arm}` }] : []),
    ...(n > 1 ? [{ id: 'k', name: '段の隅の疲労の強さ', q: der([all(d), all(r), m.sb], (dd, rr, sb) => rr.map((q, i) => { const w = Math.min(dd[i], dd[i + 1]); return w ** 3 * endurance(sb, w) / ktBend(Math.max(dd[i], dd[i + 1]), w, q); })), note: `d³×疲労限度÷応力集中を、段の隅ごとに比べた値${moved ? '。長さ・位置の変更による曲げの増減は含まない' : ''}` }] : []),
    moved ? { id: 'e', name: '曲がりにくさ', q: der([g1], g => [g.e]), note: `長さ・位置の変更も入れて、たわみの少なさ${arm}` } : { id: 'e', name: '曲がりにくさ', q: der([all(d), m.E], (dd, E) => dd.map(x => x ** 4 * E)), note: 'E・I を段ごとに比べた値' }] };
}
function keySize(o, d) {
  const auto = der([d], x => { const k = keyFor(x); if (!k) throw new Error('キーの幅・高さ：この軸径の標準が表にありません。値を入れてください'); return k; });
  return ['b', 'h'].map(k => isBlank(o[`k${k}`]) ? der([auto], x => x[k]) : inp(o, { k: `k${k}`, label: k === 'b' ? 'キーの幅' : 'キーの高さ' }));
}
const keyRows = (T, d, [b, h], l, ta, pa) => [
  judge({ id: 'keyT', group: 'キー', name: 'キーのせん断応力', unit: MPA, q: der([T, d, b, l], (t, dd, bb, ll) => 2000 * t / (dd * bb * ll)), limit: ta, formula: '2T／(d・b・l)' }),
  judge({ id: 'keyP', group: 'キー', name: 'キーの面圧', unit: MPA, q: der([T, d, h, l], (t, dd, hh, ll) => 4000 * t / (dd * hh * ll)), limit: pa, formula: '4T／(d・h・l)' })];

// ── ブラケット・板物 ──
const bend = c => c.mode !== 'pull', bolt = c => c.bolt === 'on', hole = (c, o) => num(o.hn);
const PLATE_DIMS = [
  { k: 't', label: '板厚', unit: MM, who: 'field', grp: '板' }, { k: 'B', label: '板の幅', unit: MM, who: 'field', grp: '板' }, { k: 'e', label: '付け根から荷重まで', unit: MM, who: 'field', grp: '板', show: bend },
  { k: 'hn', label: '弱い断面にある穴の数', who: 'field', zero: true, d: 0, grp: '穴', hint: '付け根の近くで、幅の方向に並ぶ数' }, { k: 'hd', label: '穴の径', unit: MM, who: 'field', grp: '穴', show: hole }, { k: 'he', label: '穴の中心から板の端まで', unit: MM, who: 'field', grp: '穴', show: hole },
  { k: 'rn', label: 'リブの枚数', zero: true, d: 0, who: 'field', grp: 'リブ', show: bend }, { k: 'tr', label: 'リブの厚さ', unit: MM, who: 'field', grp: 'リブ', show: (c, o) => bend(c) && num(o.rn) }, { k: 'hr', label: 'リブの高さ（付け根）', unit: MM, who: 'field', grp: 'リブ', show: (c, o) => bend(c) && num(o.rn) },
  { k: 'bM', label: 'ボルト', type: 'select', opts: [['', '選ぶ'], ...Object.keys(BOLTS)], who: 'field', grp: 'ボルト', show: bolt }, { k: 'bc', label: '強度区分', type: 'select', opts: [['', '選ぶ'], ...Object.keys(BOLT_CLASS)], who: 'field', grp: 'ボルト', show: bolt, hint: '頭の刻印' },
  { k: 'bt', label: '全部の本数', who: 'field', grp: 'ボルト', show: bolt }, { k: 'bn', label: '引っ張られる列の本数', who: 'field', grp: 'ボルト', show: c => bolt(c) && bend(c) }, { k: 'bp', label: '引っ張られる列から、反対の端まで', unit: MM, who: 'field', grp: 'ボルト', show: c => bolt(c) && bend(c), hint: '取付面で、支点になる端までの長さ' }, ...mats];
const PLATE_LOAD = [{ k: 'mode', label: '力の掛かり方', type: 'select', opts: [['bend', '張り出しの先に掛かる（曲げ）'], ['pull', '板の面にそって引っ張る']], d: 'bend' }, { k: 'W', label: '荷重', unit: 'kN', who: 'us' }, { k: 'bolt', label: '取付ボルト', type: 'select', opts: [['off', '調べない'], ['on', '調べる']], d: 'off' }, KSH, SF,
  { k: 'eh', label: '穴の端の余裕（穴径の何倍）', d: 1.5, prov: true }, { k: 'dl', label: 'たわみの限度（張り出し÷）', d: 300, prov: true, show: bend }];
function plate(o, c, mv = NONE) {
  const get = reader(PLATE_DIMS), L = reader(PLATE_LOAD), m = mat(o), isB = bend(c), t = get(o, 't'), B = get(o, 'B'), e = isB ? get(o, 'e') : val(1), hn = get(o, 'hn'), hd = hn.v ? get(o, 'hd') : val(0), rn = isB ? get(o, 'rn') : val(0), tr = rn.v ? get(o, 'tr') : val(0), hr = rn.v ? get(o, 'hr') : val(0);
  const S = der([t, B, hn, hd, rn, tr, hr], (tt, b, n, d, q, a, h) => {
    if (n * d >= b) throw new Error('穴：並べた径の合計が、板の幅より大きくなっています');
    if (q * a > b) throw new Error('リブ：厚さの合計が、板の幅より大きくなっています');
    const rib = q ? [[q * a, h, tt]] : [];
    return { net: stack([[b - n * d, tt, 0], ...rib]), gross: stack([[b, tt, 0], ...rib]) };
  });
  const W = L(c, 'W'), ksh = L(c, 'ksh'), sf = L(c, 'sf');
  const s = der([S, W, e, ksh], (x, w, a, k) => isB ? w * 1000 * k * a / x.net.Z : w * 1000 * k / x.net.A);
  const rows = [judge({ id: 'sf', group: '板の強さ', name: `${isB ? '付け根の曲げ' : '穴の所の引張り'}の安全率`, op: '>=', q: der([m.sy, s], (y, x) => y / x), limit: sf, formula: isB ? 'σy／(W・e／Z)　Z は穴を引いた断面' : 'σy／(W／A)　A は穴を引いた断面',
    sub: () => `応力 ${fmt(s.v, MPA)}（衝撃の係数を含む）、${isB ? `Z ${fmt(S.v.net.Z)} mm³` : `A ${fmt(S.v.net.A)} mm²`}`, note: '曲げ加工の割れ、溶接部、穴のふちの応力集中（繰り返しの荷重で割れのもとになる）は含みません' })];
  if (isB) rows.push(judge({ id: 'dl', group: '板の強さ', name: '先のたわみ', unit: MM, soft: true, q: der([S, W, e, m.E], (x, w, a, E) => w * 1000 * a ** 3 / (3 * E * x.gross.I)), limit: der([e, L(c, 'dl')], (a, k) => a / k), formula: 'W・e³／(3EI)', note: '取付面の側の変形は含みません' }));
  if (hn.v) rows.push(judge({ id: 'he', group: '板の強さ', name: '穴の端の余裕', unit: MM, op: '>=', soft: true, q: get(o, 'he'), limit: der([hd, L(c, 'eh')], (d, k) => d * k), formula: '穴の中心から板の端まで ≧ 穴径×係数' }));
  if (bolt(c)) {
    const pick = (k, tb) => isBlank(o[k]) ? { v: null, need: [{ label: PLATE_DIMS.find(f => f.k === k).label, who: 'field' }], err: [] } : val(tb[o[k]]), As = pick('bM', BOLTS), pr = pick('bc', BOLT_CLASS), bt = get(o, 'bt'), bn = isB ? get(o, 'bn') : val(1), bp = isB ? get(o, 'bp') : val(1);
    const q = der([W, ksh, e, As, bt, bn, bp], (w, k, a, A, tt, n, p) => { if (n > tt) throw new Error('ボルト：引っ張られる列の本数が、全部の本数より多くなっています'); const f = w * 1000 * k; return { s: isB ? f * a / (p * n * A) : 0, t: f / (tt * A) }; });
    rows.push(judge({ id: 'bolt', group: 'ボルト', name: 'ボルトの安全率', op: '>=', q: der([pr, q], (y, x) => y / Math.hypot(x.s, Math.sqrt(3) * x.t)), limit: sf, formula: '耐力／√(σ²＋3τ²)　σ＝W・e／(p・n・As)、τ＝W／(本数・As)', sub: () => `1本の引張り ${fmt(q.v.s, MPA)}、せん断 ${fmt(q.v.t, MPA)}`, note: '締付けの力、板の変形によるてこの力、めねじの強さは含みません' }));
  }
  const len = mv.has('e') ? e : val(1);
  return { rows, caps: [{ id: 'z', name: isB ? '曲げの強さ' : '引張りの強さ', q: der([S, m.sy, len], (x, y, a) => [(isB ? x.net.Z : x.net.A) * y / a]), note: `${isB ? '断面係数' : '断面積'}（穴を引く）×降伏点${mv.has('e') && isB ? `÷張り出し${arm}` : 'の比'}` }, ...(isB ? [{ id: 'e', name: '曲がりにくさ', q: der([S, m.E, len], (x, E, a) => [x.gross.I * E / a ** 3]), note: mv.has('e') ? `E・I÷張り出し³${arm}` : 'E・I の比' }] : [])] };
}

// ── 架台・フレーム（梁・柱） ──
const isF = (...s) => (c, o) => s.includes(o.sec), weld = c => c.wl === 'on';
const FRAME_DIMS = [
  { k: 'sec', label: '形', type: 'select', opts: [['', '選ぶ'], ...SHAPES], who: 'field', grp: '断面' }, { k: 'H', label: '高さ（丸は外径）', unit: MM, who: 'field', grp: '断面', hint: '力の向きの寸法' }, { k: 'B', label: '幅', unit: MM, who: 'field', grp: '断面', show: (c, o) => o.sec !== 'P' },
  { k: 't1', label: 'ウェブの厚さ（パイプは肉厚）', unit: MM, who: 'field', grp: '断面', show: (c, o) => o.sec !== 'F' }, { k: 't2', label: 'フランジの厚さ', unit: MM, who: 'field', grp: '断面', show: isF('H', 'C') },
  { k: 'hn', label: 'フランジの穴の数（1枚あたり）', zero: true, d: 0, who: 'field', grp: '穴', show: isF('H', 'C', 'S'), hint: '同じ断面に並ぶ数' }, { k: 'hd', label: '穴の径', unit: MM, who: 'field', grp: '穴', show: (c, o) => isF('H', 'C', 'S')(c, o) && num(o.hn) },
  { k: 'L', label: '長さ（支えの間隔）', unit: MM, who: 'field', grp: '長さ', hint: '片持ちは、張り出しの長さ' }, { k: 'ws', label: '溶接の脚長', unit: MM, who: 'field', grp: '溶接', show: weld }, ...mats];
const FRAME_LOAD = [
  { k: 'sup', label: '支え方', type: 'select', opts: [['ss', '両端を載せる・ボルト留め（単純）'], ['ff', '両端を固める（溶接など）'], ['cn', '片持ち']], d: 'ss' }, { k: 'dist', label: '荷重の掛かり方', type: 'select', opts: [['p', '1か所（中央。片持ちは先）'], ['u', '全長に均等']], d: 'p' },
  { k: 'W', label: '荷重（全部で）', unit: 'kN', who: 'us', hint: '自重も足す' }, { k: 'N', label: '縦に押す力', unit: 'kN', opt: true, hint: '柱のとき。無ければ空欄' }, { k: 'lb', label: '横を押さえていない長さ', unit: MM, opt: true, hint: '空欄は、全長' },
  { k: 'wl', label: '端の溶接', type: 'select', opts: [['off', '調べない'], ['on', '全周すみ肉で調べる']], d: 'off' }, KSH, { k: 'dl', label: 'たわみの限度（長さ÷）', d: 300, prov: true }];
// 圧縮の許容応力 N/mm²（鋼構造設計規準の座屈の式、長期）
export function buckling(F, E, lam) { const L = PI * Math.sqrt(E / (.6 * F)), q = lam / L; return q <= 1 ? (1 - .4 * q * q) * F / (1.5 + 2 / 3 * q * q) : .277 * F / (q * q); }
function frame(o, c, mv = NONE) {
  const get = reader(FRAME_DIMS), Q = reader(FRAME_LOAD), m = mat(o), sh = isBlank(o.sec) ? { v: null, need: [{ label: '形', who: 'field' }], err: [] } : val(o.sec), s = o.sec, hol = ['H', 'C', 'S'].includes(s), H = get(o, 'H'), B = s === 'P' ? val(1) : get(o, 'B'), t1 = s === 'F' ? val(1) : get(o, 't1'), t2 = s === 'H' || s === 'C' ? get(o, 't2') : val(1), hn = hol ? get(o, 'hn') : val(0), hd = hn.v ? get(o, 'hd') : val(0), L = get(o, 'L');
  const S = der([sh, H, B, t1, t2, hn, hd], (x, h, b, a, f, n, d) => section(x, h, b, a, f, { n, d })), F = der([m.sy, m.sb], (y, b) => Math.min(y, .7 * b)), W = Q(c, 'W'), N = Q(c, 'N'), ksh = Q(c, 'ksh'), lb = der([L, Q(c, 'lb')], (l, x) => x || l), cn = c.sup === 'cn', u = c.dist === 'u';
  const km = { ss: [1 / 4, 1 / 8], ff: [1 / 8, 1 / 12], cn: [1, 1 / 2] }[c.sup][+u], kd = { ss: [1 / 48, 5 / 384], ff: [1 / 192, 1 / 384], cn: [1 / 3, 1 / 8] }[c.sup][+u];
  const M = der([W, L, ksh], (w, l, k) => km * w * 1000 * k * l), sb = der([M, S], (x, q) => x / q.Z), V = der([W, ksh], (w, k) => w * 1000 * k * (cn ? 1 : .5));
  const fb = der([F, lb, H, B, t2], (f, l, h, b, t) => s === 'H' || s === 'C' ? Math.min(f / 1.5, 89000 * b * t / (l * h)) : f / 1.5), fs = der([F], f => f / (1.5 * Math.sqrt(3)));
  const rows = [
    judge({ id: 'sb', group: '梁の強さ', name: '曲げ応力', unit: MPA, q: sb, limit: fb, formula: `M／Z　M＝${{ ss: ['W・L／4', 'W・L／8'], ff: ['W・L／8', 'W・L／12'], cn: ['W・L', 'W・L／2'] }[c.sup][+u]}`, sub: () => `M ${fmt(M.v / 1e6)} kN·m、Z ${fmt(S.v.Z / 1000)} cm³（穴を引く）`, note: s === 'H' || s === 'C' ? '許容は、横倒れ（横座屈）を含めた長期の値' : '許容は、長期の値（F／1.5）' }),
    judge({ id: 'ts', group: '梁の強さ', name: 'せん断応力', unit: MPA, q: der([V, S], (v, q) => v / q.Aw), limit: fs, formula: 'Q／ウェブの断面積　許容 F／(1.5√3)' }),
    judge({ id: 'dl', group: '梁の強さ', name: 'たわみ', unit: MM, q: der([W, L, S, m.E], (w, l, q, E) => kd * w * 1000 * l ** 3 / (E * q.I)), limit: der([L, Q(c, 'dl')], (l, k) => l / k), formula: '単純・固定・片持ちの梁の式', note: '衝撃の係数は含みません' })];
  if (num(c.N) || N.err.length) {
    const K = cn ? 2.1 : 1, lam = der([S, L], (q, l) => K * l / Math.sqrt(q.Imin / q.A)), fc = der([F, m.E, lam], buckling), sc = der([N, ksh, S], (n, k, q) => n * 1000 * k / q.A);
    rows.push(judge({ id: 'lam', group: '柱の強さ', name: '細長比', q: lam, limit: val(200), formula: '座屈長さ／断面二次半径', sub: () => `座屈長さは、長さ×${K}` }), judge({ id: 'sc', group: '柱の強さ', name: '縦の力と曲げの組み合わせ', q: der([sc, fc, sb, fb], (a, b, x, y) => a / b + x / y), limit: val(1), formula: 'σc／fc＋σb／fb ≦ 1', sub: () => `σc ${fmt(sc.v, MPA)}、fc ${fmt(fc.v, MPA)}` }));
  }
  if (weld(c)) {
    const g = der([S, H, B, t1, t2, get(o, 'ws'), M, V], (q, h, b, a, f, ws, mm, v) => { const w = .7 * ws, me = c.sup === 'ss' ? 0 : mm, tf = s === 'S' ? a : f; if (s === 'P') return Math.hypot(me / (PI * h * h * w / 4), v / (PI * h * w / 2)); if (s === 'F') return Math.hypot(me / (2 * w * h * h / 6), v / (2 * w * h)); return Math.hypot(me / (h * b * w), v / (2 * w * (h - 2 * tf))); });
    rows.push(judge({ id: 'wd', group: '溶接', name: 'すみ肉溶接の応力', unit: MPA, q: g, limit: fs, formula: 'のど厚 0.7×脚長。曲げはフランジ、せん断はウェブの溶接で受ける', note: '繰り返しの荷重による疲労と、溶接の出来は含みません' }));
  }
  const len = mv.has('L') ? L : val(1);
  return { rows, caps: [{ id: 'z', name: '曲げの強さ', q: der([S, F, len], (q, f, a) => [q.Z * f / a]), note: `断面係数（穴を引く）×基準強さ${mv.has('L') ? `÷長さ${arm}` : 'の比'}` }, { id: 'e', name: '曲がりにくさ', q: der([S, m.E, len], (q, E, a) => [q.I * E / a ** 3]), note: mv.has('L') ? `E・I÷長さ³${arm}` : 'E・I の比' }] };
}

// ── ローラー・スプロケット・車輪 ──
const isR = c => c.kind === 'roller', isK = c => c.kind !== 'roller';
const ROTOR_DIMS = [
  { k: 'D', label: '外径（スプロケットはピッチ円径）', unit: MM, who: 'field', grp: '外側' }, { k: 'bw', label: '幅（ローラーは支えの間隔）', unit: MM, who: 'field', grp: '外側' }, { k: 'ts', label: '筒の肉厚', unit: MM, who: 'field', grp: '外側', show: isR },
  { k: 'd', label: '軸穴の径', unit: MM, who: 'field', grp: 'ボス', show: isK, dia: true }, { k: 'Dh', label: 'ボスの外径', unit: MM, who: 'field', grp: 'ボス', show: isK, hint: 'ボスが無いものは、いちばん薄い所の外径' }, { k: 'kb', label: 'キーの幅', unit: MM, grp: 'ボス', show: isK, opt: true, auto: o => keyFor(num(o.d))?.b }, { k: 'kh', label: 'キーの高さ', unit: MM, grp: 'ボス', show: isK, opt: true, auto: o => keyFor(num(o.d))?.h },
  { k: 'kl', label: 'キーの有効長さ', unit: MM, who: 'field', grp: 'ボス', show: isK }, ...mats];
const ROTOR_LOAD = [{ k: 'kind', label: '種類', type: 'select', opts: [['roller', 'ローラー（筒）'], ['disk', 'スプロケット・車輪・プーリー']], d: 'disk' }, { k: 'W', label: '荷重（1本に掛かる全部）', unit: 'kN', who: 'us', show: isR }, { k: 'T', label: 'トルク', unit: 'N·m', who: 'us', show: isK }, { ...KSH, show: isR }, { ...SF, show: isR }, { k: 'dl', label: 'たわみの限度（間隔÷）', d: 1000, prov: true, show: isR },
  ...keyLim(isK), { k: 'kw', label: 'キー溝の上の肉（軸穴の何倍）', d: .2, prov: true, show: isK }, { k: 'dv', label: '速さの変わりの限度', unit: '%', d: 1, prov: true }];
function rotor(o, c, mv = NONE) {
  const get = reader(ROTOR_DIMS), Q = reader(ROTOR_LOAD), D = get(o, 'D');
  if (isR(c)) {
    const m = mat(o), S = der([D, get(o, 'ts')], (a, t) => section('P', a, 0, t)), l = get(o, 'bw'), len = mv.has('bw') ? l : val(1), W = Q(c, 'W'), s = der([W, l, S, Q(c, 'ksh')], (w, x, q, k) => w * 1000 * k * x / 8 / q.Z);
    return { D, rows: [judge({ id: 'sf', group: '筒の強さ', name: '曲げの安全率', op: '>=', q: der([m.sy, s], (y, x) => y / x), limit: Q(c, 'sf'), formula: 'σy／(W・L／8／Z)', sub: () => `応力 ${fmt(s.v, MPA)}（均等な荷重、衝撃の係数を含む）`, note: '荷重が1点に集まるときの、筒のへこみは含みません' }), judge({ id: 'dl', group: '筒の強さ', name: 'たわみ', unit: MM, soft: true, q: der([W, l, S, m.E], (w, x, q, E) => 5 * w * 1000 * x ** 3 / (384 * E * q.I)), limit: der([l, Q(c, 'dl')], (x, k) => x / k), formula: '5W・L³／(384EI)' })],
      caps: [{ id: 'z', name: '曲げの強さ', q: der([S, m.sy, len], (q, y, a) => [q.Z * y / a]), note: `断面係数×降伏点${mv.has('bw') ? `÷幅${arm}` : 'の比'}` }, { id: 'e', name: '曲がりにくさ', q: der([S, m.E, len], (q, E, a) => [q.I * E / a ** 3]), note: mv.has('bw') ? `E・I÷幅³${arm}` : 'E・I の比' }] };
  }
  const d = get(o, 'd'), [b, h] = keySize(o, d), l = get(o, 'kl'), Dh = get(o, 'Dh');
  return { D, rows: [...keyRows(Q(c, 'T'), d, [b, h], l, Q(c, 'kta'), Q(c, 'kpa')), judge({ id: 'wall', group: 'ボス', name: 'キー溝の上の肉', unit: MM, op: '>=', soft: true, q: der([Dh, d, h], (a, x, k) => { if (a <= x) throw new Error('ボスの外径：軸穴より大きい値を入れてください'); return (a - x) / 2 - k * .45; }), limit: der([d, Q(c, 'kw')], (x, k) => x * k), formula: '(ボス径−軸穴)／2−溝の深さ（キー高さ×0.45）', note: '目安の確認です。歯の強さは「チェーン・軸」、踏面の面圧は「車輪・レール」で調べます' })],
    caps: [{ id: 'k', name: 'キーの強さ', q: der([d, h, l], (x, k, y) => [x * k * y]), note: '軸穴×キー高さ×長さの比' }] };
}

export const PART_TYPES = {
  shaft: { label: '軸・ピン', dims: SHAFT_DIMS, load: SHAFT_LOAD, calc: shaft }, plate: { label: 'ブラケット・板物', dims: PLATE_DIMS, load: PLATE_LOAD, calc: plate },
  frame: { label: '架台・フレーム', dims: FRAME_DIMS, load: FRAME_LOAD, calc: frame }, rotor: { label: 'ローラー・スプロケット・車輪', dims: ROTOR_DIMS, load: ROTOR_LOAD, calc: rotor }
};
export const partName = p => p.name.trim() || PART_TYPES[p.type].label;
// 変更後の寸法：空欄は、既設のまま
export function after(p) {
  const other = !isBlank(p.neu.mat) && p.neu.mat !== p.old.mat;
  return Object.fromEntries(PART_TYPES[p.type].dims.map(f => [f.k, isBlank(p.neu[f.k]) && !(other && (f.k === 'sy' || f.k === 'sb')) ? p.old[f.k] : p.neu[f.k]]));
}
export const dimsOf = p => { const n = after(p); return PART_TYPES[p.type].dims.filter(f => !f.show || f.show(p.load, p.old) || f.show(p.load, n)); };
export const loadOf = p => PART_TYPES[p.type].load.filter(f => !f.show || f.show(p.load));
// 変えた所：[{ f, a, b }]
export function diffs(p) {
  const n = after(p);
  return dimsOf(p).filter(f => !isBlank(p.neu[f.k]) && n[f.k] !== p.old[f.k]).map(f => ({ f, a: p.old[f.k], b: n[f.k] }));
}
export function partChecks(p) {
  const T = PART_TYPES[p.type], mv = new Set(diffs(p).map(x => x.f.k)), ch = mv.size > 0, a = T.calc(p.old, p.load, mv), b = ch ? T.calc(after(p), p.load, mv) : a, wrap = r => ({ ...r, id: `p.${p.id}.${r.id}`, part: partName(p) });
  const rows = b.rows.map(r => {
    const o = a.rows.find(x => x.id === r.id), both = ch && r.st === 'ng' && o?.st === 'ng';
    return wrap({ ...r, old: ch ? o?.value ?? null : undefined, oldSt: o?.st, note: [r.note, both ? '既設も、同じ条件で NG です。荷重の見積りと「仮値」を確かめてください' : ''].filter(Boolean).join('。') });
  });
  if (!ch) return rows;
  // 材料が分からないときも、同じ材料のままなら比は決まる（仮の材料は、割り算で消える）
  const same = isBlank(p.old.mat) && isBlank(p.neu.mat), one = o => T.calc({ ...o, mat: Object.keys(PART_MATS)[0] }, p.load, mv).caps, ca = same ? one(p.old) : a.caps, cb = same ? one(after(p)) : b.caps;
  const rel = cb.map(x => { const y = ca.find(t => t.id === x.id); return y && judge({ id: `x${x.id}`, group: '既設との比較（荷重が分からなくても出ます）', name: `${x.name}（既設の何倍）`, unit: '倍', op: '>=', soft: true, q: der([x.q, y.q], (n, o) => Math.round(Math.min(...n.map((v, i) => v / o[i])) * 1e6) / 1e6), limit: val(1), formula: '変更後／既設', note: `${x.note}${same ? '。材料は、既設と同じものとした' : ''}` }); }).filter(Boolean);
  if (a.D && b.D.v !== a.D.v) rel.push(judge({ id: 'xv', group: '既設との比較（荷重が分からなくても出ます）', name: '速さの変わり（回転数が同じとき）', unit: '%', soft: true, q: der([b.D, a.D], (x, y) => Math.abs(x / y - 1) * 100), limit: inp(p.load, ROTOR_LOAD.find(f => f.k === 'dv')), formula: '外径の比' }));
  return [...rel.map(wrap), ...rows];
}
export const solve = (p, which) => PART_TYPES[p.type].calc(which === 'old' ? p.old : after(p), p.load);
