// チェーン・スプロケットと、その軸
import { der, fmt, inp, judge, val } from './calc.js';
import { CHAINS } from './tables.js';
import { SHAFT_GROUPS, shaftChecks } from './shaft.js';

const power = o => o.mode !== 'force';
const ON = [['off', '調べない'], ['on', '調べる']];
export const CHAIN_GROUPS = [
  { title: '力の求め方', fields: [
    { k: 'mode', label: '求め方', type: 'select', opts: [['power', 'モータの容量から'], ['force', 'チェーンの張力を直接入れる（昇降など）']], d: 'power' },
    { k: 'P', label: 'モータ容量', unit: 'kW', who: 'field', show: power, hint: '銘板の値' },
    { k: 'nm', label: 'モータ回転数', unit: 'min⁻¹', who: 'field', show: power, hint: '銘板の値。インバータのときは、使う周波数での値' },
    { k: 'i', label: '減速比（1／いくつ）', who: 'field', show: power, hint: '1/30 なら 30' },
    { k: 'eta', label: '減速機の効率', d: 0.9, prov: true, show: power },
    { k: 'F0', label: 'チェーン1本の張力', unit: 'kN', who: 'us', show: o => !power(o), hint: '吊り荷の質量×9.8÷1000÷本数。加速の分も足す' },
    { k: 'vc', label: 'チェーンの速さ', unit: 'm/min', who: 'field', show: o => !power(o) }] },
  { title: 'チェーン・スプロケット', fields: [
    { k: 'size', label: 'チェーンの番手', type: 'select', opts: [['', '選ぶ'], ...Object.keys(CHAINS).map(k => [k, `#${k}（ピッチ ${CHAINS[k].p}）`])], d: '', who: 'field' },
    { k: 'rows', label: '列数', type: 'select', opts: ['1', '2', '3'], d: '1' },
    { k: 'z1', label: '駆動側の歯数 Z1', who: 'field', show: power }, { k: 'z2', label: '従動側の歯数 Z2', who: 'field' },
    { k: 'ks', label: '使用係数', d: 1.3, prov: true, hint: '衝撃が小さい 1.0、多少ある 1.3、大きい 1.5 が目安' }, { k: 'sf', label: '必要な安全率', d: 7, prov: true, hint: '人が乗る・吊り荷の昇降は、関係する規則と社内の基準で決める' }] },
  { title: 'リンク数', fields: [{ k: 'lk', label: 'リンク数の計算', type: 'select', opts: ON, d: 'off' }, { k: 'C', label: '軸の心間距離', unit: 'mm', who: 'field', show: o => o.lk === 'on' }], show: power },
  { title: '伸び（使用中のチェーン）', fields: [{ k: 'el', label: '伸びの確認', type: 'select', opts: ON, d: 'off' },
    { k: 'eN', label: '測ったリンク数', who: 'field', show: o => o.el === 'on' }, { k: 'eL', label: '測った長さ', unit: 'mm', who: 'field', show: o => o.el === 'on' }, { k: 'eM', label: '伸びの限度', unit: '%', d: 1.5, prov: true, show: o => o.el === 'on' }] },
  { title: '調べる軸', show: power, fields: [{ k: 'side', label: 'どちらの軸か', type: 'select', opts: [['2', '従動側（Z2 の軸）'], ['1', '駆動側（Z1 の軸）']], d: '2' }] },
  ...SHAFT_GROUPS
];
const DEF = Object.fromEntries(CHAIN_GROUPS.flatMap(g => g.fields).map(f => [f.k, f]));

export const pitchDia = (p, z) => p / Math.sin(Math.PI / z);
const teeth = (o, k) => der([inp(o, DEF[k])], z => { if (!Number.isInteger(z) || z < 6) throw new Error(`${DEF[k].label}：6 以上の整数を入れてください`); return z; });

export function chainChecks(o) {
  const ch = CHAINS[o.size], none = { v: null, need: [{ label: DEF.size.label, who: 'field' }], err: [] };
  const p = ch ? val(ch.p) : none, fu = ch ? val(ch.fu * (+o.rows || 1)) : none, G1 = 'チェーン', pw = power(o);
  const z1 = pw ? teeth(o, 'z1') : null, z2 = teeth(o, 'z2'), d2 = der([p, z2], pitchDia), out = [];
  let F, n1, n2, T1;
  if (pw) {
    const P = inp(o, DEF.P), nm = inp(o, DEF.nm), i = inp(o, DEF.i), eta = inp(o, DEF.eta), d1 = der([p, z1], pitchDia);
    n1 = der([nm, i], (n, r) => n / r);
    T1 = der([P, eta, n1], (kw, e, n) => { if (e > 1) throw new Error('減速機の効率：1 以下の値を入れてください'); return 9550 * kw * e / n; });
    F = der([T1, d1], (t, d) => 2 * t / d);
    n2 = der([n1, z1, z2], (n, a, b) => n * a / b);
    out.push(judge({ id: 'b.T1', group: G1, name: '駆動側のトルク', unit: 'N·m', q: T1, formula: '9550・P・η／n1', sub: () => `P ${fmt(P.v)} kW、η ${fmt(eta.v)}、n1 ${fmt(n1.v)} min⁻¹` }),
      judge({ id: 'b.F', group: G1, name: 'チェーンの張力', unit: 'kN', q: F, formula: '2・T1／d1　d1＝p／sin(180°／Z1)', sub: () => `d1 ${fmt(d1.v)} mm` }));
  } else {
    F = inp(o, DEF.F0);
    n2 = der([inp(o, DEF.vc), p, z2], (v, pp, z) => v * 1000 / (pp * z));
  }
  const ks = inp(o, DEF.ks), speed = pw ? der([n1, z1, p], (n, z, pp) => n * z * pp / 1000) : inp(o, DEF.vc);
  out.push(judge({ id: 'b.sf', group: G1, name: 'チェーンの安全率', op: '>=', q: der([fu, F, ks], (u, f, k) => u / (f * k)), limit: inp(o, DEF.sf), formula: '引張強さ×列数／(張力×使用係数)', sub: () => `引張強さ ${fmt(fu.v)} kN、張力 ${fmt(F.v)} kN、使用係数 ${fmt(ks.v)}`, note: pw ? 'モータの定格から求めた張力です。起動・急停止の力は、使用係数で見込みます' : '' }),
    judge({ id: 'b.v', group: G1, name: 'チェーンの速さ', unit: 'm/min', q: speed, limit: val(50), soft: true, note: '50 m/min を超えるときは、安全率だけでなく、メーカーの伝動能力の表でも選びます' }));
  if (pw) out.push(judge({ id: 'b.z', group: G1, name: '小さいほうの歯数', op: '>=', soft: true, q: der([z1, z2], Math.min), limit: val(17), note: '17 歯より少ないと、速さのむらと摩耗が大きくなります。既設と同じ歯数のときも、摩耗を確かめてください' }));
  if (pw && o.lk === 'on') {
    const raw = der([inp(o, DEF.C), p, z1, z2, der([p, z1], pitchDia), d2], (c, pp, a, b, da, db) => { if (c <= (da + db) / 2) throw new Error('軸の心間距離：スプロケットどうしが当たる値です'); return 2 * c / pp + (a + b) / 2 + ((b - a) / (2 * Math.PI)) ** 2 * pp / c; });
    out.push(judge({ id: 'b.links', group: G1, name: '必要なリンク数', unit: 'リンク', q: der([raw], x => 2 * Math.ceil((x - 1e-9) / 2)), formula: '2C／p＋(Z1＋Z2)／2＋((Z2−Z1)／2π)²・p／C を、偶数に切り上げ', sub: () => `計算値 ${fmt(raw.v)} リンク` }));
  }
  if (o.el === 'on') {
    const N = inp(o, DEF.eN), L = inp(o, DEF.eL);
    out.push(judge({ id: 'b.el', group: G1, name: 'チェーンの伸び', unit: '%', q: der([N, L, p], (n, l, pp) => { const e = (l / (n * pp) - 1) * 100; if (e < -1) throw new Error('測った長さ：新品より短い値です。リンク数と番手を確かめてください'); return Math.round(e * 100) / 100; }), limit: inp(o, DEF.eM), formula: '測った長さ／(リンク数×ピッチ)−1', sub: () => `新品の長さ ${fmt(N.v * p.v)} mm、測った長さ ${fmt(L.v)} mm` }));
  }
  const own = pw && o.side === '1', T = own ? T1 : der([F, d2], (f, d) => f * d / 2);
  if (!own) out.push(judge({ id: 'b.T2', group: '軸', name: '軸のトルク', unit: 'N·m', q: T, formula: 'F・d2／2　d2＝p／sin(180°／Z2)', sub: () => `d2 ${fmt(d2.v)} mm` }));
  return [...out, ...shaftChecks(o, { T, F, n: own ? n1 : n2, id: 'b' })];
}
