// 計算の土台。値は「数・足りない項目・入力の誤り」の組（Q）で持ち回る。
// 足りない項目があれば、それを使う計算はすべて「未確認」になる（値が無いのに OK と出さないため）
export const G = 9.80665;
export const ST = { ok: 'OK', warn: '注意', ng: 'NG', none: '未確認', err: '入力の誤り', info: '値' };

export const isBlank = v => v == null || String(v).trim() === '';

export function fmt(v, unit = '') {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v), d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : 3;
  const s = v.toLocaleString('ja-JP', { maximumFractionDigits: d });
  return unit ? `${s} ${unit}` : s;
}

// 決まった数
export const val = v => ({ v, need: [], err: [] });

// 入力欄の値を Q にする。def：{ k, label, who, zero }　zero：0 も正しい値
export function inp(obj, def) {
  const raw = obj[def.k];
  if (isBlank(raw)) return { v: null, need: [{ label: def.label, who: def.who || 'us' }], err: [] };
  const v = Number(raw);
  if (!Number.isFinite(v)) return { v: null, need: [], err: [`${def.label}：数字で入れてください`] };
  if (def.zero ? v < 0 : v <= 0) return { v: null, need: [], err: [`${def.label}：${def.zero ? '0 以上' : '0 より大きい値'}を入れてください`] };
  return val(v);
}

const uniq = (list, key) => [...new Map(list.map(x => [key(x), x])).values()];

// いくつかの Q から計算する。fn が Error を投げたら、その文を入力の誤りにする
export function der(qs, fn) {
  const need = uniq(qs.flatMap(q => q.need), n => `${n.who}|${n.label}`), err = [...new Set(qs.flatMap(q => q.err))];
  if (need.length || err.length) return { v: null, need, err };
  try {
    const v = fn(...qs.map(q => q.v));
    if (typeof v === 'number' && !Number.isFinite(v)) return { v: null, need: [], err: ['計算できない値の組み合わせです'] };
    return { v, need: [], err: [] };
  } catch (e) { return { v: null, need: [], err: [e.message] }; }
}

// 確かめる前の仮の値のままか（はじめの値から変えたら、確かめたものとして扱う）
export const isProv = (f, o) => !!f.prov && Number(o[f.k]) === f.d;

// 判定を1つ作る。op：'>='（値が許容以上なら OK）、'>'（許容ちょうどは外れ）、'<='。limit が無ければ「値」だけを見せる
// soft：外れても NG ではなく「注意」にする。sub：式に数を入れた文を返す関数（値がそろったときだけ呼ぶ）
export function judge({ id, group, name, unit = '', q, limit, op = '<=', formula = '', sub, note = '', soft }) {
  const all = der(limit ? [q, limit] : [q], (...v) => v);
  const base = { id, group, name, unit, op, formula, note, value: q.v, limit: limit ? limit.v : null, sub: '', need: all.need, err: all.err };
  if (all.err.length) return { ...base, st: 'err' };
  if (all.need.length) return { ...base, st: 'none' };
  const good = !limit || (op === '>=' ? q.v >= limit.v : op === '>' ? q.v > limit.v : q.v <= limit.v);
  return { ...base, st: !limit ? 'info' : good ? 'ok' : soft ? 'warn' : 'ng', sub: sub ? sub() : '' };
}
