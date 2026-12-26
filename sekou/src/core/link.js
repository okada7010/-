// 工程表（1日刻みのガントチャート）と日報のつながり。
//   日報 → 工程表：その日の作業者の人数と天気が「実績人員・天候」に出る（工程表に入れた値があれば、そちらが優先）。
//                  日報で入れた進捗率が、作業の「進捗率」「実績の開始・終了」に入る（いちばん新しい日の日報が勝つ）。
//   工程表 → 日報：その日の作業（予定がかかる作業・遅れている作業）が、日報に出る。
//                  時間刻みの工程表は、その日の予定（作業の時間・入場人数）だけを日報に出す（進捗率・実績の欄がない様式のため）。
import { dailyTotals } from './daily.js';
import { validDate, tasksOnDate } from './schedule.js';
import { fmtTime } from './util.js';

const blank = v => v === '' || v == null;
const done = t => (+t.prog || 0) >= 100;

// 日付ごとの、日報の人数（同じ日の日報は合計）と天気（最初に入っているもの）
function dailyCrew(site) {
  const by = new Map();
  for (const d of site?.daily || []) {
    if (!validDate(d.date)) continue;
    const c = by.get(d.date) || { people: 0, weather: '' };
    c.people += dailyTotals(d).people;
    if (!c.weather) c.weather = d.weather || '';
    by.set(d.date, c);
  }
  return by;
}

// 工程表の「実績人員・天候」に、日報の人数・天気を足したもの（工程表のデータは書き換えない）
export function crewWithDaily(site, s) {
  const out = (s.crew || []).map(c => ({ ...c }));
  if (s.unit !== 'day') return out;
  const by = dailyCrew(site), seen = new Set();
  for (const c of out) {
    const d = by.get(c.date);
    if (!d) continue;
    seen.add(c.date);
    if (blank(c.people) && d.people) c.people = d.people;
    if (blank(c.weather) && d.weather) c.weather = d.weather;
  }
  for (const [date, d] of by) if (!seen.has(date) && (d.people || d.weather)) out.push({ date, people: d.people || '', cars: '', memo: '', weather: d.weather });
  return out.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

// その日の日報に出す、工程表の作業：[{ s, t }]
//   進捗率をこの日報で入れた作業、予定か実績がその日にかかる作業、その日までに始まる予定（または着手済み）で、まだ終わっていない作業
export function linkedTasks(site, d) {
  const date = d?.date, out = [];
  if (!validDate(date)) return out;
  for (const s of site?.schedules || []) {
    if (s.unit !== 'day') continue;
    for (const t of s.tasks) {
      if (!String(t.name || '').trim()) continue;
      const sd = validDate(t.sd) ? t.sd : '', ed = sd && validDate(t.ed) ? t.ed : sd;
      const asd = validDate(t.asd) ? t.asd : '', aed = validDate(t.aed) ? t.aed : '';
      const plan = sd && sd <= date && date <= ed;
      const act = asd && aed && asd <= date && date <= aed;
      const open = !done(t) && !aed && ((sd && sd <= date) || (asd && asd <= date));
      if (d.prog?.[t.id] != null || plan || act || open) out.push({ s, t });
    }
  }
  return out;
}

// 日報の進捗率を、工程表の作業に入れ直す。
//   t.byDaily：日報から入れた値の印 { base: 日報で入れる前の進捗率, prog, asd, aed }。
//   印と同じ値のままなら「日報が入れた値」として直す。工程表でじかに直した値（印と違う値）は、書き換えない。
//   force：進捗率を、じかに直した値でも上書きする（日報で進捗率を入れたとき）
function syncTask(site, taskId, force) {
  const snaps = (site.daily || []).filter(x => validDate(x.date) && x.prog && x.prog[taskId] != null).sort((a, b) => a.date.localeCompare(b.date));
  for (const s of site.schedules || []) for (const t of s.tasks || []) {
    if (t.id !== taskId) continue;
    const b = t.byDaily;
    if (!snaps.length) {                                             // 日報の値がなくなったら、日報で入れる前に戻す
      if (!b) continue;
      if ((+t.prog || 0) === b.prog) t.prog = b.base;
      if (b.asd && t.asd === b.asd) t.asd = '';
      if (b.aed && t.aed === b.aed) t.aed = '';
      delete t.byDaily;
      continue;
    }
    const m = b || (t.byDaily = { base: +t.prog || 0, prog: null, asd: '', aed: '' });
    const val = x => x.prog[taskId], last = val(snaps[snaps.length - 1]);
    if (force || m.prog == null || (+t.prog || 0) === m.prog) { t.prog = last; m.prog = last; }
    // 実績の開始：進捗率が 0 より大きい、最初の日
    const first = snaps.find(x => val(x) > 0), asd = first ? first.date : '';
    if (!validDate(t.asd) || t.asd === m.asd) { t.asd = asd; m.asd = asd; }
    // 実績の終了：100% になった最初の日（その後の日報も 100% のとき）
    let k = snaps.length; while (k > 0 && val(snaps[k - 1]) >= 100) k--;
    const aed = k < snaps.length ? snaps[k].date : '';
    if (!validDate(t.aed) || t.aed === m.aed) { t.aed = aed; m.aed = aed; }
  }
}

// 日報で、作業の進捗率を入れる（'' で消す）。工程表の作業に、いちばん新しい日の値を入れる
export function setDailyProgress(site, d, taskId, value) {
  if (!d.prog || typeof d.prog !== 'object' || Array.isArray(d.prog)) d.prog = {};
  const v = Number(value);
  if (blank(value) || String(value).trim() === '' || !Number.isFinite(v)) delete d.prog[taskId];
  else d.prog[taskId] = Math.min(100, Math.max(0, Math.round(v)));
  syncTask(site, taskId, true);
}

// 日報の作業日を直した・日報を削除したあとに呼ぶ。その日報で進捗率を入れていた作業を、残りの日報から入れ直す
export function syncDaily(site, d) {
  for (const id of Object.keys(d?.prog || {})) syncTask(site, id, false);
}

// その日報で進捗率を入れた作業（帳票用）：[{ s, t, prog }]
export function dailyProgress(site, d) {
  const out = [];
  for (const s of site?.schedules || []) {
    if (s.unit !== 'day') continue;
    for (const t of s.tasks || []) if (d?.prog?.[t.id] != null && String(t.name || '').trim()) out.push({ s, t, prog: d.prog[t.id] });
  }
  return out;
}

// 時間刻みの工程表の、その日の予定：[{ s, rows: [{ t, time }], crew: { people, cars, memo } | null }]
export function plannedOnDate(site, d) {
  const date = d?.date, out = [];
  if (!validDate(date)) return out;
  for (const s of site?.schedules || []) {
    if (s.unit === 'day') continue;
    const rows = tasksOnDate(s, date).filter(t => String(t.name || '').trim()).map(t => {
      const from = t.sd === date ? fmtTime(t.st) : '', to = (t.ed || t.sd) === date ? fmtTime(t.et) : '';
      return { t, time: from || to ? `${from}〜${to}` : '' };
    });
    const crew = (s.crew || []).find(c => c.date === date && [c.people, c.cars, c.memo].some(v => !blank(v))) || null;
    if (rows.length || crew) out.push({ s, rows, crew });
  }
  return out;
}

// 印（byDaily）のない版で日報から入れた進捗率に、印を付ける（読み込んだあとに1回。何度呼んでも同じ）。
//   進捗率を入れる前の値は分からない。実績の開始日が日報から入っていれば（＝日報で始まった作業）、入れる前は空（未着手）とする。
//   それ以外（開始日を工程表でじかに入れてある）は、いまの値を「入れる前の値」とする。
export function adoptDailyMarks(site) {
  for (const s of site?.schedules || []) for (const t of s.tasks || []) {
    if (!t || t.byDaily) continue;
    const snaps = (site.daily || []).filter(x => validDate(x.date) && x.prog && x.prog[t.id] != null).sort((a, b) => a.date.localeCompare(b.date));
    if (!snaps.length) continue;
    const val = x => x.prog[t.id], first = snaps.find(x => val(x) > 0);
    t.byDaily = {
      base: first && t.asd === first.date ? '' : +t.prog || 0,
      prog: val(snaps[snaps.length - 1]),                             // いまの値と違えば、工程表でじかに直した値として扱う
      asd: first && t.asd === first.date ? t.asd : '',
      aed: snaps.some(x => x.date === t.aed && val(x) >= 100) ? t.aed : '',
    };
  }
}


// 工程表から消えた作業（作業の削除・工程表の削除・取り込みでの置き換え）の進捗率を、日報から消す。消した数を返す
export function pruneDailyProgress(site) {
  const ids = new Set((site?.schedules || []).flatMap(s => (s.tasks || []).map(t => String(t?.id))));
  let n = 0;
  for (const d of site?.daily || []) for (const id of Object.keys(d?.prog || {})) if (!ids.has(id)) { delete d.prog[id]; n++; }
  return n;
}
