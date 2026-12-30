// 日報の時間計算、工事の月報、工程表からの下書き
import { uid, toMin, num, round2, fmtTime, fmtMD, youbi, addDays } from './util.js';
import { sekoshaOf } from './model.js';
import { tasksOnDate, validDate, restOn } from './schedule.js';

export const WORKER_COLS = [
  { k: 'company', label: '会社', w: 130 },
  { k: 'name', label: '氏名', w: 110 },
  { k: 'from', label: '開始', type: 'time', w: 88 },
  { k: 'to', label: '終了', type: 'time', w: 88 },
  { k: 'rest', label: '休憩(h)', type: 'number', w: 66 },
  { k: 'overtime', label: '時間外(h)', type: 'number', w: 72 },
  { k: 'route', label: '通勤経路', w: 170 },
  { k: 'fare', label: '交通費', type: 'number', w: 80 },
  { k: 'stay', label: '宿泊', w: 90 },
  { k: 'allowance', label: '出張手当', type: 'number', w: 80 }
];

export function newWorker(init) {
  return { company: '', name: '', from: '09:00', to: '18:00', rest: 1, overtime: 0, route: '', fare: 0, stay: '', allowance: 0, ...init };
}

// 日報に貼れる写真の数（帳票では、2枚ずつ横に並べる）
export const PHOTO_MAX = 4;

// photos：[{ id（ファイル置き場の id）, name, cap（写真の説明）, w, h }]
export function newDaily(date) {
  return { id: uid(), date: date || '', weather: '', setsubi: '', naiyo: '', work: '', next: '', issues: '', workers: [], prog: {}, photos: [] }; // prog：その日に入れた、工程表の作業の進捗率（作業の id → %）
}

// 天気：1回で選べる候補
export const WEATHER = ['晴', '曇', '雨', '雪', '晴のち曇', '曇のち晴', '晴のち雨', '曇のち雨', '雨のち晴'];
// 工程表の「天候」の欄（1日のマスがせまい）に出す字：「○のち○」なら、作業への影響が重いほうの1字。ほかは、そのまま
export const skyMark = w => (/のち|時々|一時/.test(w || '') ? [...'雪雨曇晴'].find(c => w.includes(c)) || w : w || '');

// 作業者の会社・氏名の候補（入力欄に出す）：これまでの日報に入れたもの、現場情報、工程表の担当。重なりは除く
export function workerLists(site) {
  const i = site.info || {}, ws = (site.daily || []).flatMap(d => d.workers || []);
  const uniq = xs => [...new Set(xs.map(x => String(x || '').trim()).filter(Boolean))];
  return {
    company: uniq([...ws.map(w => w.company), sekoshaOf(i), ...String(i.kyoryoku || '').split(/\r?\n/), ...(site.schedules || []).flatMap(s => (s.tasks || []).map(t => t.tanto))]),
    name: uniq([...ws.map(w => w.name), i.sekinin, i.tanto])
  };
}

// 作業時間（h）＝ 終了 − 開始 − 休憩。終了が開始より前なら、日をまたぐ勤務（夜間工事）とみなす。読めない・マイナスは 0
export function workerHours(w) {
  const a = toMin(w.from);
  let b = toMin(w.to);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  if (b < a) b += 24 * 60;
  return Math.max(0, round2((b - a) / 60 - num(w.rest)));
}

// 終了が開始より前（日をまたぐ勤務）か
export function isOvernight(w) {
  const a = toMin(w?.from), b = toMin(w?.to);
  return !Number.isNaN(a) && !Number.isNaN(b) && b < a;
}

// 日付から日報を開く・足すための一覧：[{ date, ids: その日の日報の id }]（古い順）。
//   出すのは、工程表に作業のある日（休みを除く。日報の無い日も）・日報のある日・今日。今日より先は、日報のある日だけ
export function dailyDaysOf(site, iso) {
  const by = new Map([[iso, []]]);
  for (const d of site?.daily || []) if (validDate(d.date)) by.set(d.date, [...(by.get(d.date) || []), d.id]);
  const named = s => (s.tasks || []).filter(t => String(t.name || '').trim() && validDate(t.sd));
  const from = (site?.schedules || []).flatMap(s => named(s).map(t => t.sd)).sort()[0];
  if (from) for (let n = 0, d = iso; n < 400 && d >= from; n++, d = addDays(d, -1)) if (!by.has(d) && site.schedules.some(s => tasksOnDate(s, d).some(t => String(t.name || '').trim() && !restOn(s, t, d)))) by.set(d, []);
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([date, ids]) => ({ date, ids }));
}
// 日報の画面の一覧：作った日報（全部。新しい日から。日付の無いものは最後）と、まだ日報の無い日（今日と、工程表に作業がある過去の日）
export function dailyBook(site, iso) {
  return { made: [...(site?.daily || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '')), yet: dailyDaysOf(site, iso).filter(x => !x.ids.length).map(x => x.date).reverse() };
}
// 左から古い順に並べ替える（同じ日は、いまの順のまま。日付の無いものは最後）
export const oldFirst = (xs, dateOf) => [...xs].sort((a, b) => (dateOf(a) || '9999').localeCompare(dateOf(b) || '9999'));
// その日の日報を作るときの、引き継ぎ元：その日以前で、いちばん近い日報。無ければ、その後の、いちばん近い日報
export function nearestDaily(list, date) {
  const xs = (list || []).filter(d => validDate(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  return xs.filter(d => d.date <= date).pop() || xs[0] || null;
}

// 前の日報から作業者を引き継いで、新しい日報を作る。
//   引き継ぐ：設備名称、作業者（会社・氏名・時間・通勤経路・交通費・宿泊・出張手当）
//   引き継がない：内容（「…（1日目）」のような、その日だけの題が残るのを防ぐ）、時間外（日ごとに違う）、作業の文、天気、進捗率
export function carryDaily(from, date) {
  const n = newDaily(date);
  n.setsubi = from?.setsubi || '';
  n.workers = (from?.workers || []).map(w => ({ ...w, overtime: 0 }));
  return n;
}

const isWorker = w => String(w.name || '').trim() !== '' || String(w.company || '').trim() !== '';

export function dailyTotals(d) {
  const ws = (d.workers || []).filter(isWorker);
  const byCompany = {};
  let hours = 0, overtime = 0, fare = 0, allowance = 0;
  for (const w of ws) {
    const c = String(w.company || '').trim() || '（会社名なし）';
    byCompany[c] = (byCompany[c] || 0) + 1;
    hours += workerHours(w); overtime += num(w.overtime); fare += num(w.fare); allowance += num(w.allowance);
  }
  return { people: ws.length, hours: round2(hours), overtime: round2(overtime), fare, allowance, byCompany };
}

// 工程表のその日の作業を、日報の下書きにする
export function draftFromSchedule(site, date) {
  const lines = [];
  for (const s of site.schedules || []) {
    for (const t of tasksOnDate(s, date)) {
      if (!String(t.name || '').trim()) continue;
      const time = s.unit === 'hour' && t.sd === date && t.st ? `${fmtTime(t.st)}〜${t.et && (t.ed || t.sd) === date ? fmtTime(t.et) : ''} ` : '';
      lines.push(`・${time}${t.name}`);
    }
  }
  return lines.join('\n');
}

// 次回の作業：その日より後で、工程表に作業が入っている、いちばん近い日（休みの日は飛ばす）と、その日の作業。
//   同じ作業が2つの工程表（1日刻み・時間刻み）に入っていても、1行にする。その日から続く作業には「（続き）」を付ける
//   返す値：{ date, names, text }。text は「12/27（日）」の行と、作業を1行ずつ。次の作業がなければ null
export function nextFromSchedule(site, date) {
  if (!validDate(date)) return null;
  const end = t => (validDate(t.ed) && t.ed >= t.sd ? t.ed : t.sd);
  let next = '';
  for (const s of site.schedules || []) {
    for (const t of s.tasks || []) {
      if (!t || !validDate(t.sd) || !String(t.name || '').trim() || end(t) <= date) continue;
      let c = t.sd > date ? t.sd : addDays(date, 1);
      while (c <= end(t) && restOn(s, t, c)) c = addDays(c, 1);
      if (c > end(t)) continue;
      if (!next || c < next) next = c;
    }
  }
  if (!next) return null;
  const names = [];
  for (const s of site.schedules || []) {
    const on = (s.tasks || []).filter(t => t && validDate(t.sd) && t.sd <= next && end(t) >= next && !restOn(s, t, next))
      .sort((x, y) => (x.sd + (x.st || '')).localeCompare(y.sd + (y.st || '')));
    for (const t of on) {
      const n = String(t.name || '').trim();
      if (!n) continue;
      const line = t.sd <= date ? `${n}（続き）` : n;
      const at = names.findIndex(x => x === n || x === `${n}（続き）`);
      if (at < 0) names.push(line);
      else if (line.length > names[at].length) names[at] = line; // どちらかの工程表で続きなら、「（続き）」のほうにする
    }
  }
  return { date: next, names, text: [`${fmtMD(next)}（${youbi(next)}）`, ...names.map(n => `・${n}`)].join('\n') };
}

// 「次回作業」の先頭の「12/29（火）」の行が、日報の日付以前（＝もう次回ではない日）なら、次の作業日に直す。ほかの行はそのまま
export function freshNextHead(text, date, nx) {
  const s = String(text || ''), m = /^\s*(\d{1,2})\/(\d{1,2})（[日月火水木金土]）[ \t]*(?=\r?\n|$)/.exec(s);
  if (!m || !nx || !validDate(date)) return s;
  const [, mo, da] = date.split('-').map(Number), gap = ((+m[1] - mo) * 31 + (+m[2] - da) + 372) % 372;   // 年の行は無いので、半年より先なら前の年の日とみなす
  return gap > 0 && gap < 186 ? s : `${fmtMD(nx.date)}（${youbi(nx.date)}）${s.slice(m[0].length)}`;
}

// 文に、まだ入っていない行だけを足す（同じボタンを2回押しても、同じ行が重ならない）。返す値：[足したあとの文, 足した行の数]
export function addLines(text, more) {
  const have = new Set(String(text || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean));
  const add = String(more || '').split(/\r?\n/).filter(x => x.trim() && !have.has(x.trim()));
  if (!add.length) return [String(text || ''), 0];
  return [String(text || '').trim() ? `${String(text).replace(/\s+$/, '')}\n${add.join('\n')}` : add.join('\n'), add.length];
}

// 工事の月報：その現場の、その月（'yyyy-MM'）の日報を集計する
export function monthlyReport(site, ym) {
  const ds = (site.daily || []).filter(d => (d.date || '').startsWith(ym)).sort((a, b) => a.date.localeCompare(b.date));
  const byCompany = {}, person = new Map(), dates = new Set();
  let manDays = 0, hours = 0, overtime = 0;
  const rows = [];
  for (const d of ds) {
    const t = dailyTotals(d);
    if (t.people > 0 || (d.work || '').trim()) dates.add(d.date);
    manDays += t.people; hours += t.hours; overtime += t.overtime;
    for (const [c, n] of Object.entries(t.byCompany)) byCompany[c] = (byCompany[c] || 0) + n;
    for (const w of (d.workers || []).filter(isWorker)) {
      const key = `${String(w.company || '').trim()}\u0000${String(w.name || '').trim()}`;
      const p = person.get(key) || { company: String(w.company || '').trim(), name: String(w.name || '').trim(), days: 0, hours: 0, overtime: 0, fare: 0 };
      p.days += 1; p.hours = round2(p.hours + workerHours(w)); p.overtime = round2(p.overtime + num(w.overtime)); p.fare += num(w.fare);
      person.set(key, p);
    }
    rows.push({ date: d.date, weather: d.weather || '', people: t.people, hours: t.hours, work: d.work || '', issues: d.issues || '' });
  }
  return { ym, workDays: dates.size, manDays, hours: round2(hours), overtime: round2(overtime), byCompany, byPerson: [...person.values()], rows };
}

