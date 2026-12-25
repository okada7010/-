// 工程表（1日刻みのガントチャート）と日報のつながり。
//   日報 → 工程表：その日の作業者の人数と天気が「実績人員・天候」に出る（工程表に入れた値があれば、そちらが優先）。
//                  日報で入れた進捗率が、作業の「進捗率」「実績の開始・終了」に入る（いちばん新しい日の日報が勝つ）。
//   工程表 → 日報：その日の作業（予定がかかる作業・遅れている作業）が、日報に出る。
import { dailyTotals } from './daily.js';
import { validDate } from './schedule.js';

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

// 日報で、作業の進捗率を入れる（'' で消す）。工程表の作業に、いちばん新しい日の値を入れる
export function setDailyProgress(site, d, taskId, value) {
  if (!d.prog || typeof d.prog !== 'object' || Array.isArray(d.prog)) d.prog = {};
  const v = Number(value);
  if (blank(value) || String(value).trim() === '' || !Number.isFinite(v)) delete d.prog[taskId];
  else d.prog[taskId] = Math.min(100, Math.max(0, Math.round(v)));
  const snaps = (site.daily || []).filter(x => validDate(x.date) && x.prog && x.prog[taskId] != null).sort((a, b) => a.date.localeCompare(b.date));
  const dates = new Set(snaps.map(x => x.date));
  for (const s of site.schedules || []) for (const t of s.tasks) {
    if (t.id !== taskId) continue;
    if (!snaps.length) continue;                                   // 日報の値がなくなったら、工程表の値はそのまま
    const last = snaps[snaps.length - 1], first = snaps.find(x => x.prog[taskId] > 0);
    t.prog = last.prog[taskId];
    if (first && (!validDate(t.asd) || (dates.has(t.asd) && first.date < t.asd))) t.asd = first.date; // 工程表でじかに入れた開始日は、上書きしない
    if (t.prog >= 100) { if (!validDate(t.aed)) t.aed = last.date; }
    else if (dates.has(t.aed)) t.aed = '';                         // 100% から戻したら、日報で入った終了日を消す
  }
}
