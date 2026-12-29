// 走行車輪・レール・ガイドローラー
import { G, der, fmt, inp, judge, val } from './calc.js';
import { RAILS } from './tables.js';
import { SHAFT_GROUPS, bearingChecks, shaftChecks } from './shaft.js';

const OTHER = 'その他（頭部の幅を入れる）', ON = [['off', '調べない'], ['on', '調べる']];
const guide = (g, title, hints) => ({ title, fields: [
  { k: `${g}on`, label: `${title}の確認`, type: 'select', opts: ON, d: 'off' },
  ...[{ k: 'm', label: '偏って載る質量', unit: 'kg', who: 'us', hint: hints.m }, { k: 'e', label: '偏りの距離', unit: 'mm', who: 'field', hint: hints.e }, { k: 'L', label: 'ローラーの間隔', unit: 'mm', who: 'field', hint: hints.L },
    { k: 'n', label: '力を分け合う個数', who: 'field', d: 1 }, { k: 'v', label: '速さ', unit: 'm/min', who: 'field' }, { k: 'D', label: 'ローラーの外径', unit: 'mm', who: 'field' }, { k: 'b', label: '当たる幅', unit: 'mm', who: 'field' },
    { k: 'HB', label: '硬さ HB（ローラーとレールの低い方）', who: 'maker' }, { k: 't', label: '軸受の種類', type: 'select', opts: [['roller', 'ころ（カムフォロア など）'], ['ball', '玉軸受']], d: 'roller' }, { k: 'C', label: '基本動定格荷重 C', unit: 'kN', who: 'maker' }, { k: 'C0', label: '基本静定格荷重 C0', unit: 'kN', who: 'maker' }]
    .map(f => ({ ...f, k: g + f.k, label: f.label, show: o => o[`${g}on`] === 'on', name: title }))] });

export const WHEEL_GROUPS = [
  { title: '機体と荷', fields: [
    { k: 'm1', label: '機体の質量（荷なし）', unit: 'kg', who: 'maker' }, { k: 'x1', label: '機体の重心：車輪1からの距離', unit: 'mm', who: 'maker', zero: true }, { k: 'h1', label: '機体の重心の高さ', unit: 'mm', who: 'maker', zero: true, hint: 'レールの上の面から' },
    { k: 'm2', label: '荷の質量', unit: 'kg', who: 'us', zero: true }, { k: 'x2', label: '荷の重心：車輪1からの距離', unit: 'mm', who: 'field', zero: true }, { k: 'h2', label: '荷の重心の高さ（いちばん高い段）', unit: 'mm', who: 'field', zero: true },
    { k: 'Lw', label: 'ホイールベース', unit: 'mm', who: 'field' }, { k: 'nw', label: '片側の車輪の数', d: 1, who: 'field' }] },
  { title: '走行', fields: [
    { k: 'v', label: '走行の速さ', unit: 'm/min', who: 'field' }, { k: 'ac', label: '加速度（減速も含む大きいほう）', unit: 'm/s²', who: 'field', hint: '速さ÷60÷加速にかかる秒数' },
    { k: 'dr', label: '駆動輪', type: 'select', opts: [['1', '車輪1'], ['2', '車輪2'], ['both', '両方']], d: '1' },
    { k: 'mu', label: '走行抵抗の係数', d: 0.02, prov: true }, { k: 'ad', label: '粘着係数（すべり出す限度）', d: 0.15, prov: true, hint: '油・水・粉があると下がる' }] },
  { title: '車輪・レール', fields: [
    { k: 'D', label: '車輪の踏面の径', unit: 'mm', who: 'field' }, { k: 'bw', label: '車輪の踏面の幅', unit: 'mm', who: 'field' },
    { k: 'rail', label: 'レール', type: 'select', opts: [['', '選ぶ'], ...Object.keys(RAILS), OTHER], d: '', who: 'field' }, { k: 'rb', label: 'レールの頭部の幅', unit: 'mm', who: 'field', show: o => o.rail === OTHER },
    { k: 'rr', label: '頭部の角の丸み', unit: 'mm', who: 'maker', zero: true, hint: '片側の半径。角が立っていれば 0' }, { k: 'rc', label: '頭部の上の面の丸み', unit: 'mm', who: 'maker', zero: true, d: 0, hint: '平らなら 0。丸みがあると、当たりが点になり、面圧が大きく上がる' },
    { k: 'Hw', label: '車輪の硬さ HB', who: 'maker' }, { k: 'Hr', label: 'レールの硬さ HB', who: 'maker' }, { k: 'kH', label: '許容面圧の係数（×HB）', d: 3, prov: true }] },
  ...SHAFT_GROUPS.map(g => ({ ...g, title: g.title === '軸' ? '車軸' : g.title })),
  guide('g1', '上部のガイドローラー', { m: 'フォークを出したときの、荷とフォークの質量', e: '走行レールの中心から、出した荷の重心まで', L: '下のレールから、上のガイドまでの高さ' }),
  guide('g2', '昇降台のガイドローラー', { m: '昇降台と荷の質量', e: 'マストの中心から、荷の重心まで', L: '上下のローラーの間隔' })
];
const DEF = Object.fromEntries(WHEEL_GROUPS.flatMap(g => g.fields).map(f => [f.k, f]));

const E = 206000, NU = 0.3, ES = E / (2 * (1 - NU * NU));   // 鋼どうし
// 線接触の最大面圧 N/mm²。F：N、b：幅、R：車輪の半径
export const hertzLine = (F, b, R) => Math.sqrt(F * ES / (Math.PI * b * R));
// 点接触（丸みのあるレール）の最大面圧。だ円の近似式（Hamrock・Brewe）
export function hertzPoint(F, R1, R2) {
  const lo = Math.min(R1, R2), al = Math.max(R1, R2) / lo, k = al ** (2 / Math.PI), ep = 1 + (Math.PI / 2 - 1) / al, R = 1 / (1 / R1 + 1 / R2);
  const w = Math.cbrt(6 * ep * F * R / (Math.PI * k * 2 * ES));   // だ円の短いほうの半分
  return 1.5 * F / (Math.PI * w * w * k);
}

// 輪重 kN。荷あり・荷なしの両方について、静止の値と、加減速の増減
export function wheelLoads(o) {
  const q = k => inp(o, DEF[k]), base = [q('m1'), q('x1'), q('h1'), q('Lw'), q('ac')], load = [q('m2'), q('x2'), q('h2')];
  const one = (m1, x1, h1, L, a, m2 = 0, x2 = 0, h2 = 0) => { const W = (m1 + m2) * G / 1000, R2 = (m1 * x1 + m2 * x2) * G / 1000 / L; return { m: m1 + m2, R1: W - R2, R2, dR: (m1 * h1 + m2 * h2) * a / 1000 / L }; };
  return { empty: der(base, one), full: der([...base, ...load], one) };
}

export function wheelChecks(o) {
  const q = k => inp(o, DEF[k]), W = wheelLoads(o), A = '輪重', B = '車輪とレール', out = [], both = [W.full, W.empty];
  const nw = der([q('nw')], n => { if (!Number.isInteger(n)) throw new Error('片側の車輪の数：整数を入れてください'); return n; });
  const each = f => der([...both, nw], (a, b, n) => f(a, b) / n);
  const Rmax = each((a, b) => Math.max(...[a, b].flatMap(c => [c.R1, c.R2].map(r => r + c.dR))));
  const Rmin = each((a, b) => Math.min(...[a, b].flatMap(c => [c.R1, c.R2].map(r => r - c.dR))));
  out.push(judge({ id: 'a.Rmax', group: A, name: '最大の輪重（1輪）', unit: 'kN', q: Rmax, formula: '静止の輪重＋Σ(m・h)・加速度／ホイールベース', sub: () => `荷あり・静止：車輪1側 ${fmt(W.full.v.R1)}、車輪2側 ${fmt(W.full.v.R2)} kN、加減速の増減 ±${fmt(W.full.v.dR)} kN` }),
    judge({ id: 'a.Rmin', group: A, name: '最小の輪重（浮き上がり）', unit: 'kN', op: '>', q: Rmin, limit: val(0), formula: '静止の輪重−加減速の増減（荷あり・荷なしの小さいほう）', note: '0 kN に近いときも、地震・急停止での浮き上がりを別に確かめてください' }));
  // 空滑り：荷があると重くなるが、荷の位置で駆動輪が軽くなることもあるので、両方を見る
  const mu = q('mu'), ad = q('ad'), ac = q('ac');
  const need = (c, a, m) => c.m * (a + m * G) / 1000, grip = (c, k) => k * (o.dr === 'both' ? c.R1 + c.R2 : Math.max(0, (o.dr === '2' ? c.R2 : c.R1) - c.dR));
  out.push(judge({ id: 'a.slip', group: A, name: '空滑りの余裕', unit: '倍', op: '>=', q: der([...both, ac, mu, ad], (f, e, a, m, k) => Math.min(...[f, e].map(c => grip(c, k) / need(c, a, m)))), limit: val(1), formula: '粘着係数×駆動輪の最小輪重／(加速の力＋走行抵抗)',
    sub: () => [['荷あり', W.full.v], ['荷なし', W.empty.v]].map(([n, c]) => `${n}：つかむ力 ${fmt(grip(c, ad.v))} kN、要る力 ${fmt(need(c, ac.v, mu.v))} kN`).join('／') }));
  // 接触面圧
  const D = q('D'), rail = RAILS[o.rail], head = rail ? val(rail) : o.rail === OTHER ? q('rb') : { v: null, need: [{ label: 'レールの種類', who: 'field' }], err: [] };
  const b = der([q('bw'), head, q('rr')], (w, h, r) => { const x = Math.min(w, h - 2 * r); if (x <= 0) throw new Error('頭部の角の丸み：レールの幅に対して大きすぎます'); return x; }), rc = q('rc');
  const kH = q('kH'), HB = der([q('Hw'), q('Hr')], Math.min);
  out.push(judge({ id: 'a.p', group: B, name: '接触面圧', unit: 'N/mm²', q: der([Rmax, D, b, rc], (r, d, w, c) => c > 0 ? hertzPoint(r * 1000, d / 2, c) : hertzLine(r * 1000, w, d / 2)), limit: der([HB, kH], (h, k) => h * k),
    formula: rc.v > 0 ? 'ヘルツの点接触（車輪の半径と、レールの上の面の丸み）。許容＝係数×HB' : 'ヘルツの線接触 0.418√(F・E／(b・R))。許容＝係数×HB', sub: () => `F ${fmt(Rmax.v)} kN、車輪の径 ${fmt(D.v)} mm、${rc.v > 0 ? `上の面の丸み R${fmt(rc.v)}` : `当たる幅 ${fmt(b.v)}`} mm、HB ${fmt(HB.v)}（低いほう）` }));
  // 車軸：駆動の力は、荷ありの加速のとき。駆動輪で分ける
  const n = der([q('v'), D], (v, d) => v * 1000 / (Math.PI * d));
  const T = der([W.full, ac, mu, D, nw], (c, a, m, d, k) => need(c, a, m) * d / 2 / (k * (o.dr === 'both' ? 2 : 1)));
  out.push(judge({ id: 'a.T', group: '軸', name: '車軸のトルク（駆動輪1つ）', unit: 'N·m', q: T, formula: '(加速の力＋走行抵抗)・D／2／駆動輪の数' }), ...shaftChecks(o, { T, F: Rmax, n, id: 'a', what: '車軸の軸受1個の荷重（大きいほう）' }).map(c => c.group === '軸' ? { ...c, note: [c.note, 'チェーンで引く力は含みません'].filter(Boolean).join('。') } : c));
  for (const [g, title] of [['g1', '上部のガイドローラー'], ['g2', '昇降台のガイドローラー']]) {
    if (o[`${g}on`] !== 'on') continue;
    const x = k => { const r = q(g + k); return { ...r, need: r.need.map(y => ({ ...y, label: `${title}：${y.label}` })), err: r.err.map(y => `${title}・${y}`) }; };
    const m = x('m'), e = x('e'), L = x('L'), cnt = x('n'), F = der([m, e, L, cnt], (mm, ee, l, c) => mm * G * ee / l / c / 1000);
    out.push(judge({ id: `a.${g}.p`, group: title, name: 'ローラーの接触面圧', unit: 'N/mm²', q: der([F, x('b'), x('D')], (f, w, d) => hertzLine(f * 1000, w, d / 2)), limit: der([x('HB'), kH], (h, k) => h * k), formula: '荷重 m・g・e／(間隔・個数)、ヘルツの線接触', sub: () => `荷重 ${fmt(F.v)} kN（1個）` }),
      ...bearingChecks({ id: `a.${g}`, group: title, type: o[`${g}t`], F, n: der([x('v'), x('D')], (v, d) => v * 1000 / (Math.PI * d)), C: x('C'), C0: x('C0'), fw: q('bfw'), Lh: q('bLh'), fs: q('bfs'), what: 'ローラー1個の荷重' }));
  }
  return out;
}
