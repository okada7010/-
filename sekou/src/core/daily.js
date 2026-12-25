// 日報の時間計算、工事の月報、AL月報（氏名ごと）、工程表からの下書き
import { uid, toMin, num, round2, fmtTime } from './util.js';
import { siteLabel } from './model.js';
import { tasksOnDate } from './schedule.js';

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

export function newDaily(date) {
  return { id: uid(), date: date || '', weather: '', setsubi: '', naiyo: '', work: '', next: '', issues: '', workers: [], prog: {} }; // prog：その日に入れた、工程表の作業の進捗率（作業の id → %）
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
      const time = s.unit === 'hour' && t.sd === date && t.st ? `${fmtTime(t.st)}〜${t.et && (t.ed || t.sd) === date ? fmtTime(t.et) : ''} ` : '';
      lines.push(`・${time}${t.name}`);
    }
  }
  return lines.join('\n');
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

// AL月報：氏名を指定して、全現場のその月の日報から、日別の行を集める
export function alMonthly(sites, name, ym) {
  const want = String(name || '').trim();
  const rows = [];
  for (const site of sites || []) {
    for (const d of site.daily || []) {
      if (!(d.date || '').startsWith(ym)) continue;
      for (const w of d.workers || []) {
        if (!want || String(w.name || '').trim() !== want) continue;
        rows.push({
          date: d.date, genba: siteLabel(site), ankenNo: site.info?.ankenNo || '', from: w.from || '', to: w.to || '',
          hours: workerHours(w), overtime: num(w.overtime), route: w.route || '', fare: num(w.fare), stay: w.stay || '', allowance: num(w.allowance)
        });
      }
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
  const totals = { days: new Set(rows.map(r => r.date)).size, hours: 0, overtime: 0, fare: 0, allowance: 0, stays: 0 };
  for (const r of rows) {
    totals.hours = round2(totals.hours + r.hours); totals.overtime = round2(totals.overtime + r.overtime);
    totals.fare += r.fare; totals.allowance += r.allowance; if (String(r.stay).trim()) totals.stays += 1;
  }
  return { name: want, ym, rows, totals };
}

export function personNames(sites) {
  const set = new Set();
  for (const site of sites || []) for (const d of site.daily || []) for (const w of d.workers || []) {
    const n = String(w.name || '').trim();
    if (n) set.add(n);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
}
