// ホーム画面に出すもの：現場の様子（工期・進捗・今日の作業）と「今日やること」（日報・TODO・工程表の遅れ・近い検査）、最近の資料。
//   ここは計算だけ（画面は ui/tab_home.js）。日付 iso は「今日」（試験のために、外から渡せる）
import { today, addDays, dayDiff, fmtMD, fmtTime, youbi } from './util.js';
import { validDate, tasksOnDate, restOn, scheduleKpi, taskStatus, planDays } from './schedule.js';
import { nextFromSchedule } from './daily.js';
import { isOverdue } from './todo.js';
import { siteLabel } from './model.js';

export const HOME_SOON_DAYS = 3;   // TODO：「もうすぐ期限」とみなす日数
export const HOME_BACK_DAYS = 7;   // 日報の無い作業日を、さかのぼって探す日数（近い検査・立会を知らせる日数も同じ）
export const HOME_LIST_MAX = 5;    // TODO・資料の一覧に出す件数

const named = t => !!t && String(t.name || '').trim() !== '';
const md = iso => `${fmtMD(iso)}（${youbi(iso)}）`;
const endOf = t => (validDate(t.ed) && t.ed >= t.sd ? t.ed : t.sd);

// 工期：現場情報の工期。入っていないほうは、工程表の最初・最後の日
function periodOf(site, iso) {
  const i = site.info || {}, ds = [];
  for (const s of site.schedules || []) for (const t of s.tasks || []) if (named(t) && validDate(t.sd)) ds.push(t.sd, endOf(t));
  ds.sort();
  const from = validDate(i.from) ? i.from : ds[0] || '', to = validDate(i.to) ? i.to : ds[ds.length - 1] || '';
  const p = { from, to, total: 0, elapsed: 0, remain: 0, state: 'none', pos: 0, startsIn: 0, overBy: 0 };
  if (!from || !to || to < from) return { ...p, from: from && to && to < from ? '' : from, to: from && to && to < from ? '' : to };
  p.total = dayDiff(from, to) + 1;
  if (iso < from) Object.assign(p, { state: 'before', remain: p.total, startsIn: dayDiff(iso, from) });
  else if (iso > to) Object.assign(p, { state: 'after', elapsed: p.total, pos: 1, overBy: dayDiff(to, iso) });
  else Object.assign(p, { state: 'during', elapsed: dayDiff(from, iso) + 1, remain: dayDiff(iso, to), pos: (dayDiff(from, iso) + 0.5) / p.total });   // 今日のマスのまん中
  return p;
}

// 進捗に使う工程表：1日刻み（日報とつながるほう）のうち、作業のいちばん多いもの。無ければ、時間刻み
function mainSchedule(site) {
  const n = s => (s.tasks || []).filter(t => named(t) && planDays(t)).length;
  const pick = unit => (site.schedules || []).filter(s => s.unit === unit && n(s)).sort((a, b) => n(b) - n(a))[0];
  return pick('day') || pick('hour') || null;
}

// 今日の作業：どの工程表にあっても、同じ名前の作業は1行。時刻は、時間刻みの工程表から
function todayTasks(site, iso) {
  const map = new Map();
  for (const s of site.schedules || []) {
    for (const t of tasksOnDate(s, iso)) {
      if (!named(t) || !validDate(t.sd)) continue;
      const name = String(t.name).trim();
      const time = s.unit === 'hour' && t.st && t.sd === iso ? `${fmtTime(t.st)}〜${t.et && endOf(t) === iso ? fmtTime(t.et) : ''}`
        : s.unit === 'hour' && t.et && t.sd < iso && endOf(t) === iso ? `〜${fmtTime(t.et)}` : '';
      const x = map.get(name) || { name, kubun: '', time: '', cont: false, key: '' };
      x.kubun = x.kubun || String(t.kubun || '').trim();
      x.cont = x.cont || t.sd < iso;
      if (time && !x.time) x.time = time;
      const key = t.sd + (t.st || '');
      if (!x.key || (t.st && key.length > x.key.length) || (key.length === x.key.length && key < x.key)) x.key = key;
      map.set(name, x);
    }
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).map(({ key, ...x }) => x);
}

export function homeSummary(site, iso = today()) {
  const period = periodOf(site, iso);
  const ms = mainSchedule(site);
  const k = ms ? scheduleKpi(site, ms, iso) : null;
  const progress = ms ? {
    name: ms.name || '工程表', plan: Math.round(k.plan * 100), actual: Math.round(k.actual * 100),
    done: ms.tasks.filter(t => named(t) && taskStatus(t, iso) === '完了').length, count: ms.tasks.filter(t => named(t) && planDays(t)).length, late: k.late
  } : null;

  const todayList = todayTasks(site, iso);
  const nx = todayList.length ? null : nextFromSchedule(site, iso);
  const next = nx ? { date: nx.date, names: nx.names.map(n => n.replace(/（続き）$/, '')) } : null;

  // 日報
  const dates = new Set((site.daily || []).map(d => d.date).filter(validDate));
  const mine = (site.daily || []).find(d => d.date === iso);
  const hasWork = d => (site.schedules || []).some(s => tasksOnDate(s, d).some(t => named(t) && !restOn(s, t, d)));
  const missing = [];
  for (let n = HOME_BACK_DAYS; n >= 1; n--) {
    const d = addDays(iso, -n);
    if (!dates.has(d) && hasWork(d) && (!period.from || d >= period.from)) missing.push(d);
  }
  const daily = { has: !!mine, id: mine ? mine.id : '', count: (site.daily || []).length, last: [...dates].sort().pop() || '', missing };
  const hasSched = (site.schedules || []).some(s => (s.tasks || []).some(named));
  const dailyDue = !mine && (todayList.length > 0 || (!hasSched && period.state === 'during'));

  // TODO
  const open = (site.todos || []).filter(t => t.status !== '完了');
  const soonTo = addDays(iso, HOME_SOON_DAYS);
  const kindOf = t => (isOverdue(t, iso) ? 'overdue' : t.due === iso ? 'today' : validDate(t.due) && t.due > iso && t.due <= soonTo ? 'soon' : '');
  const marked = open.map(t => ({ t, kind: kindOf(t) })).filter(x => x.kind).sort((a, b) => a.t.due.localeCompare(b.t.due));
  const cnt = kind => marked.filter(x => x.kind === kind).length;
  const todo = {
    open: open.length, overdue: cnt('overdue'), today: cnt('today'), soon: cnt('soon'),
    list: marked.slice(0, HOME_LIST_MAX).map(({ t, kind }) => ({ id: t.id, no: t.no, content: String(t.content || ''), due: t.due, tanto: String(t.tanto || ''), kind }))
  };

  // 最近の資料（図面・仕様書、施工資料）：いまの版の日付の新しい順
  const docs = (site.docs || []).map((d, n) => ({ d, n })).filter(x => x.d && x.d.cur)
    .sort((a, b) => String(b.d.cur.date || '').localeCompare(String(a.d.cur.date || '')) || b.n - a.n).slice(0, HOME_LIST_MAX)
    .map(({ d }) => ({ id: d.id, group: d.group === 'zumen' ? 'zumen' : 'shiryo', type: d.type || '', no: d.no || '', title: d.title || '', rev: d.cur.rev, date: d.cur.date || '', status: d.status || '' }));

  // 今日やること（急ぐものから）
  const tasks = [];
  const add = (level, kind, text, tab) => tasks.push({ level, kind, text, tab });
  const i = site.info || {};
  if (!String(i.kyaku || '').trim() && !String(i.koji || '').trim()) add('do', 'info', '現場情報（客先名称・工事名称・工期）を入れる', 'info');
  if (!hasSched) add('do', 'sched', '工程表を作る（Excel・CSV からも取り込めます）', 'sched');
  if (dailyDue) add('do', 'daily', `今日 ${md(iso)}の日報を書く`, 'daily');
  if (missing.length) add('warn', 'dailyMissing', `日報がまだ無い作業日：${missing.map(md).join('、')}`, 'daily');
  if (todo.overdue) add('warn', 'overdue', `期限を過ぎた TODO が ${todo.overdue} 件あります（いちばん古い期限 ${fmtMD(marked[0].t.due)}）`, 'todo');
  if (todo.today) add('do', 'due', `今日が期限の TODO が ${todo.today} 件あります`, 'todo');
  if (todo.soon) add('info', 'soon', `${HOME_SOON_DAYS}日以内に期限の TODO が ${todo.soon} 件あります`, 'todo');
  if (k && k.late) add('warn', 'late', `工程表で、遅れている作業が ${k.late} 件あります`, 'sched');
  if (k && k.next && dayDiff(iso, k.next.date) <= HOME_BACK_DAYS) add('info', 'next', k.next.date === iso ? `今日は「${k.next.name}」があります` : `${md(k.next.date)}に「${k.next.name}」があります`, 'sched');

  return { date: iso, period, progress, today: todayList, next, daily, todo, docs, tasks, flow: dayFlow(site, iso) };
}

// 今日の流れ：1日の仕事を、する順に4つに分けて、できた物・まだの物を出す
//   items：{ kind, name, state: 'done'（できた）／'doing'（書きかけ）／'yet'（まだ）／'opt'（無くてもよい）, note, id（あれば、開く資料）, date }
//   state（段）：'done'／'now'（つぎにする段）／'yet'。つぎにする段＝いちばん後のできた段より後ろの、最初の段（指示書や KYシートを使わない現場で、朝の段に止まらないように）
export function dayFlow(site, iso = today()) {
  const mine = (site.daily || []).filter(d => d.date === iso);   // 昼・夜で2件以上あるときは、合わせて見る
  const docOf = (tpl, date) => [...(site.docs || [])].reverse().find(d => d && d.tpl === tpl && d.status !== '廃止' && d.cur && d.cur.body && d.cur.body.date === date);
  const doc = (kind, tpl, name, date) => { const d = docOf(tpl, date); return { kind, name, state: d ? 'done' : 'yet', note: '', id: d ? d.id : '', date }; };
  const photos = mine.reduce((n, d) => n + (d.photos || []).length, 0), prog = new Set(mine.flatMap(d => Object.keys(d.prog || {}))).size;
  // 進捗を入れる作業が無い日（1日刻みの工程表が無い、その日の作業が無い）は、進捗は無くてよい
  const hasProg = (site.schedules || []).some(s => s.unit === 'day' && tasksOnDate(s, iso).some(named));
  const nx = nextFromSchedule(site, iso);
  const mailed = mine.map(d => d.mailed || '').sort().pop(), at = mailed ? new Date(mailed) : null;
  const stages = [
    { name: '朝礼まで', items: [doc('shiji', 'shiji', '作業指示書', iso), doc('ky', 'ky', 'KYシート', iso)] },
    { name: '作業中', items: [{ kind: 'photo', name: '写真', state: photos ? 'done' : 'opt', note: `${photos}枚` }, { kind: 'progress', name: '作業の進捗', state: prog ? 'done' : hasProg ? 'yet' : 'opt', note: prog ? `${prog}件` : hasProg ? '' : '対象なし' }] },
    { name: '作業が終わったら', items: [{ kind: 'daily', name: '日報', state: !mine.length ? 'yet' : mine.every(d => String(d.work || '').trim()) ? 'done' : 'doing', note: '' }] },
    { name: '帰る前に', items: [{ kind: 'report', name: '報告メール', state: at ? 'done' : 'yet', note: at && !Number.isNaN(+at) ? `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}` : '' },
      ...(nx ? [doc('nextShiji', 'shiji', `${md(nx.date)}の作業指示書`, nx.date)] : [])] }
  ];
  const need = g => g.items.filter(i => i.state !== 'opt');
  const active = mine.length > 0 || stages[0].items.some(i => i.id) || (site.schedules || []).some(s => tasksOnDate(s, iso).some(named));
  let last = -1;
  stages.forEach((g, n) => { g.state = (need(g).length ? need(g) : g.items).every(i => i.state === 'done') ? 'done' : 'yet'; if (need(g).some(i => i.state !== 'yet')) last = n; });
  const from = last < 0 ? 0 : stages[last].state === 'done' ? last + 1 : last;
  const now = active ? stages.find((g, n) => n >= from && g.state !== 'done' && need(g).length) : null;
  if (now) now.state = 'now';
  return { active, stages };
}

// 全現場の一覧（1現場1件）：工期中 → 着工前 → 工期なし → 完工後 の順。同じ中では、完工の近い順
//   daily：今日の日報が 'done'（ある）／'due'（工程表に今日の作業があるのに、まだ）／''（作業が無い）。draft：作りかけ（発行していない）の資料の数
export function boardRows(sites, iso = today()) {
  const ORDER = ['during', 'before', 'none', 'after'];
  return sites.map(site => {
    const h = homeSummary(site, iso);
    return {
      id: site.id, label: siteLabel(site), genba: String(site.info?.genba || ''), period: h.period, progress: h.progress, late: h.progress?.late || 0,
      overdue: h.todo.overdue, open: h.todo.open, daily: h.daily.has ? 'done' : h.tasks.some(t => t.kind === 'daily') ? 'due' : '', missing: h.daily.missing.length,
      draft: (site.docs || []).filter(d => ['作成中', '改訂中'].includes(d.status)).length
    };
  }).sort((a, b) => ORDER.indexOf(a.period.state) - ORDER.indexOf(b.period.state) || String(a.period.to).localeCompare(String(b.period.to)));
}

// 左メニューの、項目の横に出す印：{ 画面の名前: { text, level, title } }。level：'bad'（赤）／'now'（黄）／''（件数だけ）
export function navMarks(site, iso = today()) {
  const m = {};
  if (!site) return m;
  const h = homeSummary(site, iso);
  const put = (k, text, level, title) => { m[k] = { text, level, title }; };
  if (h.progress && h.progress.late) put('sched', `遅れ ${h.progress.late}`, 'bad', `遅れている作業が ${h.progress.late} 件あります`);
  if (h.tasks.some(t => t.kind === 'daily')) put('daily', '今日 まだ', 'now', '今日の日報が、まだありません');
  else if (h.daily.missing.length) put('daily', `未作成 ${h.daily.missing.length}日`, 'bad', `日報がまだ無い作業日：${h.daily.missing.map(md).join('、')}`);
  if (h.todo.overdue) put('todo', `期限切れ ${h.todo.overdue}`, 'bad', `期限を過ぎた TODO が ${h.todo.overdue} 件あります`);
  else if (h.todo.today) put('todo', `今日まで ${h.todo.today}`, 'now', `今日が期限の TODO が ${h.todo.today} 件あります`);
  else if (h.todo.open) put('todo', String(h.todo.open), '', `未完了の TODO が ${h.todo.open} 件あります`);
  for (const [k, name] of [['shiryo', '施工資料'], ['zumen', '図面・仕様書']]) {
    const n = (site.docs || []).filter(d => (d.group === 'zumen') === (k === 'zumen')).length;
    if (n) put(k, String(n), '', `${name} ${n} 件`);
  }
  return m;
}
