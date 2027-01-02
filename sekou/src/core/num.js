// 数の動きの、計算だけの所（画面の部品は ui/num.js）。字は変えず、「どの桁が、どの数字を通って、いまの数字になるか」だけを決める
const NUM = /[-+−]?\d[\d,]*(?:\.\d+)?/g, HEAD = /^([-+−]?\d{1,5}(?:\.\d+)?)(%|日|件|人日?|h|／\d+件)$/;
const val = t => +t.replace(/,/g, '').replace('−', '-');
const turn = (a, b, up) => { const o = [a]; for (let n = +a; String(n) !== b;) { n = (n + (up ? 1 : 9)) % 10; o.push(String(n)); } return o; };
// 桁：整数部は右から、小数部は左から数えた番号（1の位 0、10の位 1、小数第1位 -1）→ 字の位置
const places = (t, at) => { const dot = t.includes('.') ? t.indexOf('.') : t.length, ds = [...t].map((c, i) => [c, i]).filter(([c]) => /\d/.test(c)), ints = ds.filter(([, i]) => i < dot).length; return ds.map(([c, i], n) => ({ c, i: at + i, p: ints - 1 - n })); };

// was から now へ変わるとき、回る桁 [{ i：now の中の位置, seq：通る数字（'' は、無かった桁）, up：上へ送る（増えた）}]。数のまわりの字が違うときは、回さない
export function rollPlan(was, now) {
  const a = String(was ?? ''), b = String(now ?? '');
  if (a.replace(NUM, '0') !== b.replace(NUM, '0')) return [];
  const A = [...a.matchAll(NUM)], B = [...b.matchAll(NUM)];
  return B.flatMap((m, k) => step(A[k], m));
}
function step(x, y) {
  if (x[0] === y[0]) return [];
  const up = val(y[0]) > val(x[0]), old = new Map(places(x[0], 0).map(d => [d.p, d.c]));
  return places(y[0], y.index).filter(d => old.get(d.p) !== d.c).map(d => ({ i: d.i, seq: old.has(d.p) ? turn(old.get(d.p), d.c, up) : ['', d.c], up }));
}
// はじめに出すとき：数と単位だけの字なら、5つ前の数字から回す（0 と、日付・名前は回さない）
export function spinPlan(now) {
  const m = HEAD.exec(String(now ?? ''));
  return !m || !val(m[1]) ? [] : places(m[1], 0).map(d => ({ i: d.i, seq: turn(String((+d.c + 5) % 10), d.c, true), up: true }));
}
// 増えた・減った の札。色は、項目の意味で決める（遅れが減れば good、進捗が減れば bad、残りの日数などは付けない）
const LESS = /遅れ|遅延|期限切れ|時間外/, MORE = /^(実績)?進捗|完了|差異/;
export function deltaOf(label, was, now) {
  const a = HEAD.exec(String(was ?? '')), b = HEAD.exec(String(now ?? ''));
  if (!a || !b || a[2].replace(/\d+/, '') !== b[2].replace(/\d+/, '')) return null;
  const d = Math.round((val(b[1]) - val(a[1])) * 10) / 10, side = LESS.test(label) ? -1 : MORE.test(label) ? 1 : 0;
  return d ? { text: `${d > 0 ? '▲' : '▼'}${Math.abs(d)}`, tone: !side ? '' : d * side > 0 ? 'good' : 'bad' } : null;
}
