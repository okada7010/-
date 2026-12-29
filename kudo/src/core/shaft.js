// 軸・キー・軸受（スプロケットの軸と、車輪の軸で同じ計算を使う）
import { der, fmt, inp, isBlank, judge, val } from './calc.js';
import { MATERIALS, keyFor } from './tables.js';

const OTHER = 'その他';
export const SHAFT_GROUPS = [
  { title: '軸', fields: [
    { k: 'sd', label: '軸径', unit: 'mm', who: 'field', hint: '荷重が掛かる所の、いちばん細い径' },
    { k: 'mat', label: '材料', type: 'select', opts: [...Object.keys(MATERIALS), OTHER], d: 'S45C（焼ならし）' },
    { k: 'sy', label: '降伏点', unit: 'N/mm²', who: 'maker', show: o => o.mat === OTHER },
    { k: 'sb', label: '引張強さ', unit: 'N/mm²', who: 'maker', show: o => o.mat === OTHER },
    { k: 'sup', label: '支え方', type: 'select', opts: [['both', '両持ち（軸受の間に荷重）'], ['over', '片持ち（軸受の外に荷重）']], d: 'both' },
    { k: 'sL', label: '軸受の間隔', unit: 'mm', who: 'field' },
    { k: 'sa', label: '軸受から荷重までの距離', unit: 'mm', who: 'field', hint: '軸受の中心から、スプロケット・車輪の中心まで' },
    { k: 'kw', label: 'キー溝', type: 'select', opts: ['あり', 'なし'], d: 'あり' },
    { k: 'km', label: '曲げの衝撃係数 Km', d: 2, prov: true }, { k: 'kt', label: 'ねじりの衝撃係数 Kt', d: 1.5, prov: true }] },
  { title: 'キー', show: o => o.kw === 'あり', fields: [
    { k: 'kb', label: 'キーの幅', unit: 'mm', auto: o => keyFor(+o.sd)?.b, opt: true }, { k: 'kh', label: 'キーの高さ', unit: 'mm', auto: o => keyFor(+o.sd)?.h, opt: true },
    { k: 'kl', label: 'キーの有効長さ', unit: 'mm', who: 'field', hint: '両端の丸みを除いた長さ' },
    { k: 'kta', label: '許容せん断応力', unit: 'N/mm²', d: 50, prov: true }, { k: 'kpa', label: '許容面圧', unit: 'N/mm²', d: 100, prov: true }] },
  { title: '軸受', fields: [
    { k: 'bt', label: '軸受の種類', type: 'select', opts: [['ball', '玉軸受'], ['roller', 'ころ軸受']], d: 'ball' },
    { k: 'bC', label: '基本動定格荷重 C', unit: 'kN', who: 'maker', hint: '軸受の型番から、カタログで調べる' },
    { k: 'bC0', label: '基本静定格荷重 C0', unit: 'kN', who: 'maker' },
    { k: 'bfw', label: '荷重係数 fw', d: 1.2, prov: true }, { k: 'bLh', label: '必要寿命', unit: 'h', d: 20000, prov: true }, { k: 'bfs', label: '必要な静的安全係数', d: 2, prov: true }] }
];
const DEF = Object.fromEntries(SHAFT_GROUPS.flatMap(g => g.fields).map(f => [f.k, f]));

// L10h（時間）。荷重と C は kN、n は min⁻¹
export const lifeHours = (C, P, n, type) => 1e6 / (60 * n) * (C / P) ** (type === 'roller' ? 10 / 3 : 3);

export function strengthOf(o) {
  const m = MATERIALS[o.mat];
  return m ? [val(m.sy), val(m.sb)] : [inp(o, DEF.sy), inp(o, DEF.sb)];
}

// 荷重 F（kN）を受ける軸の、曲げモーメント N·m と、大きいほうの軸受の荷重 kN
export function supportOf(o, F) {
  const L = inp(o, DEF.sL), a = inp(o, DEF.sa), over = o.sup === 'over';
  const chk = (l, x) => { if (!over && x >= l) throw new Error('軸受から荷重までの距離：両持ちでは、軸受の間隔より小さい値を入れてください'); };
  return {
    L, a, over,
    M: der([F, L, a], (f, l, x) => { chk(l, x); return over ? f * x : f * x * (l - x) / l; }),
    R: der([F, L, a], (f, l, x) => { chk(l, x); return over ? f * (l + x) / l : f * Math.max(x, l - x) / l; })
  };
}

// T：トルク N·m、F：軸に直角の荷重 kN、n：回転数 min⁻¹（どれも Q）
export function shaftChecks(o, { T, F, n, id, what }) {
  const d = inp(o, DEF.sd), km = inp(o, DEF.km), kt = inp(o, DEF.kt), [sy, sb] = strengthOf(o), S = supportOf(o, F), key = o.kw !== 'なし';
  const ta = der([sy, sb], (y, b) => Math.min(0.3 * y, 0.18 * b) * (key ? 0.75 : 1));
  const tau = der([S.M, T, d, km, kt], (m, t, dd, a, b) => 16000 * Math.hypot(a * m, b * t) / (Math.PI * dd ** 3));
  const out = [
    judge({ id: `${id}.tau`, group: '軸', name: '軸のせん断応力', unit: 'N/mm²', q: tau, limit: ta, formula: `τ＝16√((Km・M)²＋(Kt・T)²)／(πd³)　許容 min(0.30σy, 0.18σB)${key ? '×0.75（キー溝）' : ''}`,
      sub: () => `M ${fmt(S.M.v)} N·m（${S.over ? 'F・a' : 'F・a(L−a)／L'}）、T ${fmt(T.v)} N·m、d ${fmt(d.v)} mm、Km ${fmt(km.v)}、Kt ${fmt(kt.v)}`,
      note: '段付き部の応力集中・疲労・たわみは含みません' }),
    judge({ id: `${id}.dreq`, group: '軸', name: '必要な軸径', unit: 'mm', q: der([S.M, T, km, kt, ta], (m, t, a, b, s) => Math.cbrt(16000 * Math.hypot(a * m, b * t) / (Math.PI * s))),
      formula: '上の式を、d について解いた値' })
  ];
  if (key) {
    const auto = der([d], x => { const k = keyFor(x); if (!k) throw new Error('キーの幅・高さ：この軸径の標準が表にありません。値を入れてください'); return k; });
    const pick = k => isBlank(o[k]) ? der([auto], x => x[k === 'kb' ? 'b' : 'h']) : inp(o, DEF[k]);
    const b = pick('kb'), h = pick('kh'), l = inp(o, DEF.kl), tx = () => `T ${fmt(T.v)} N·m、d ${fmt(d.v)}、b×h ${fmt(b.v)}×${fmt(h.v)}、l ${fmt(l.v)} mm`;
    out.push(
      judge({ id: `${id}.keyT`, group: 'キー', name: 'キーのせん断応力', unit: 'N/mm²', q: der([T, d, b, l], (t, dd, bb, ll) => 2000 * t / (dd * bb * ll)), limit: inp(o, DEF.kta), formula: '2T／(d・b・l)', sub: tx }),
      judge({ id: `${id}.keyP`, group: 'キー', name: 'キーの面圧', unit: 'N/mm²', q: der([T, d, h, l], (t, dd, hh, ll) => 4000 * t / (dd * hh * ll)), limit: inp(o, DEF.kpa), formula: '4T／(d・h・l)', sub: tx }));
  }
  return [...out, ...bearingChecks({ id, group: '軸受', type: o.bt, F: S.R, n, C: inp(o, DEF.bC), C0: inp(o, DEF.bC0), fw: inp(o, DEF.bfw), Lh: inp(o, DEF.bLh), fs: inp(o, DEF.bfs), what: what || '軸受1個の荷重（大きいほう）' })];
}

export function bearingChecks({ id, group, type, F, n, C, C0, fw, Lh, fs, what }) {
  return [
    judge({ id: `${id}.brg`, group, name: what, unit: 'kN', q: F }),
    judge({ id: `${id}.life`, group, name: '軸受の寿命 L10h', unit: 'h', op: '>=', q: der([C, F, fw, n], (c, f, w, r) => lifeHours(c, w * f, r, type)), limit: Lh,
      formula: `10⁶／(60n)・(C／(fw・P))^${type === 'roller' ? '10/3' : '3'}`, sub: () => `C ${fmt(C.v)} kN、P ${fmt(F.v)} kN、fw ${fmt(fw.v)}、n ${fmt(n.v)} min⁻¹`, note: '推力荷重は含みません。最大の荷重が続くとした値です' }),
    judge({ id: `${id}.fs`, group, name: '軸受の静的安全係数', op: '>=', q: der([C0, F], (c, f) => c / f), limit: fs, formula: 'C0／P', sub: () => `C0 ${fmt(C0.v)} kN、P ${fmt(F.v)} kN` })
  ];
}
