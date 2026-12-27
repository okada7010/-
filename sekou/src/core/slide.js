// 日程をまとめてずらす（雨天順延・着工のずれ）：指定日から後の、終わっていない作業を、○日あと／前へ動かす
import { addDays, dayDiff } from './util.js';
import { validDate, dayKind, taskStatus, baseDate } from './schedule.js';

const LIMIT = 800;   // 休みを飛ばして探す日数の上限（休工日が続いても止まるように）
const isRest = (s, d) => !!dayKind(s, d);
// d から n 日動かす。skip：休み（土日・祝日・休工日）は数えない
function move(s, d, n, skip) {
  if (!skip) return addDays(d, n);
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n), k = 0; left > 0 && k < LIMIT; k++) { d = addDays(d, step); if (!isRest(s, d)) left--; }
  return d;
}
function workdays(s, a, b) { let n = 0; for (let d = a, k = 0; d <= b && k < LIMIT; d = addDays(d, 1), k++) if (!isRest(s, d)) n++; return n; }
const endOf = t => (validDate(t.ed) && t.ed >= t.sd ? t.ed : t.sd);
const progress = t => +t.prog || 0;
// 動かす対象か：名前と開始日があり、終わっておらず、指定日より後にかかる
const targets = (s, from, base) => (validDate(from) ? s.tasks.filter(t => String(t.name || '').trim() && validDate(t.sd) && endOf(t) >= from && taskStatus(t, base) !== '完了') : []);

// 動かしたあとの日付の一覧：[{ t, sd, ed, started }]（まだ書き換えない）。動かないものは入れない
//   始まっている作業（実績の開始・進捗がある、または開始日が指定日より前）は、開始日はそのままで、終わりだけを動かす
//   skip のときは、作業日の数（休みを除いた日数）が変わらないようにする
export function slidePlan(s, { from, days, skip = false, base = baseDate(s) }) {
  const n = Math.trunc(+days) || 0;
  if (!n) return [];
  return targets(s, from, base).map(t => {
    const end = endOf(t), started = t.sd < from || validDate(t.asd) || progress(t) > 0;
    if (started) { const e = move(s, end, n, skip); return { t, sd: t.sd, ed: e < t.sd ? t.sd : e, started }; }
    const sd = move(s, t.sd, n, skip), w = skip ? workdays(s, t.sd, end) : 0;
    const ed = w ? move(s, sd, w - 1, true) : addDays(sd, dayDiff(t.sd, end));
    return { t, sd, ed: validDate(t.ed) ? ed : '', started };
  }).filter(x => x.sd !== x.t.sd || x.ed !== (x.t.ed || ''));
}
// 一覧のうち、選んだ作業（ids）に入れる。返す値：入れた件数
export function applySlide(plan, ids) {
  const on = plan.filter(x => !ids || ids.has(x.t.id));
  for (const x of on) { x.t.sd = x.sd; x.t.ed = x.ed; }
  return on.length;
}
// 「休みを飛ばす」の、はじめの値：休みの日に始まる・終わる作業がある現場（工場の休みに工事をする）では、飛ばさない
export const slideSkipDefault = (s, from) => !targets(s, from, baseDate(s)).some(t => isRest(s, t.sd) || isRest(s, endOf(t)));
