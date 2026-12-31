// 照合：いまあるものと、取り込むものを見比べて、無いものだけを足す（表の取り込み・現場ファイルを開くとき）
import { clone, fmtDate, youbi } from './util.js';
import { INFO_FIELDS, siteLabel } from './model.js';
import { validDate } from './schedule.js';
import { autoDocNo, fileRefs } from './docs.js';
import { nextTodoNo } from './todo.js';
import { adoptDailyMarks, syncDaily } from './link.js';
import { splitRows, taskSame, todoSame, taskText, norm } from './same.js';
export { splitRows, taskSame, todoSame };

const J = x => JSON.stringify(x), S = v => String(v ?? '').trim();
const daySay = d => (validDate(d) ? `${fmtDate(d)}（${youbi(d)}）` : '（日付なし）');
const head = t => S(t).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, 60);
const root = p => p.src || p.id;
const wrote = m => [m?.shoken, m?.yotei].some(S);                       // 月報に、書いたものがあるか（押印の名前は数えない）

// ファイルの中の現場から、いまの現場にあたるものを選ぶ：同じ現場（id）→ 同じ名前 → 1つだけなら、それ。決められなければ null
export function pickSite(site, list) {
  return list.find(x => x.id === site.id) || list.find(x => siteLabel(x) === siteLabel(site)) || (list.length === 1 ? list[0] : null);
}

// 工程表の対応：id → 名前と刻み → 1つずつしか無ければ、それ
const mateOf = (site, from) => sc => site.schedules.find(x => x.id === sc.id) || site.schedules.find(x => x.unit === sc.unit && norm(x.name) === norm(sc.name))
  || (site.schedules.length === 1 && from.schedules.length === 1 && site.schedules[0].unit === sc.unit ? site.schedules[0] : null);
// 作業の対応：[無いもの], Map(読んだ側の作業の id → いまの作業の id)
function taskMates(cur, sc) {
  const ids = new Set(cur.tasks.map(t => t.id)), r = splitRows(cur.tasks.filter(t => !sc.tasks.some(x => x.id === t.id)), sc.tasks.filter(t => !ids.has(t.id)), taskSame);
  return { fresh: r.fresh, map: new Map([...sc.tasks.filter(t => ids.has(t.id)).map(t => [t.id, t.id]), ...r.pairs.map(x => [x.row.id, x.cur.id])]) };
}

// from（読んだ現場）にあって、site（いまの現場）に無いもの。kinds を渡すと、その種類だけ
//   返す値：{ rows: [{ kind, group, label, note, on, item, to }], kept: 内容が違うが、いまの内容を残すものの数 }
export function mergePlan(site, from, kinds) {
  const rows = [], want = k => !kinds || kinds.includes(k); let kept = 0;
  const add = (kind, group, label, item, o = {}) => rows.push({ kind, group, label, note: '', on: true, item, ...o });
  if (want('daily')) for (const d of [...from.daily].sort((a, b) => S(b.date).localeCompare(S(a.date)))) {
    const bare = x => J({ ...x, id: '', prog: 0, photos: (x.photos || []).map(p => p.cap || '') });
    const cur = site.daily.find(x => x.id === d.id) || site.daily.find(x => S(x.date) === S(d.date) && bare(x) === bare(d));
    if (cur) { if (bare(cur) !== bare(d)) kept++; continue; }
    const twin = validDate(d.date) && site.daily.some(x => x.date === d.date);
    add('daily', '日報', `${daySay(d.date)}　${head(d.naiyo || d.work) || '（内容なし）'}`, d, twin ? { on: false, note: `この日の日報は、もうあります（内容が違います）。ファイルの作業内容：${head(d.work) || '（空欄）'}` } : {});
  }
  if (want('sched')) for (const sc of from.schedules) {
    const cur = mateOf(site, from)(sc), n = sc.tasks.filter(t => S(t.name)).length;
    if (!cur) { if (n) add('sched', '工程表', `${S(sc.name) || '工程表'}（作業 ${n} 件）`, sc); continue; }
    for (const t of taskMates(cur, sc).fresh) if (S(t.name)) add('task', '工程表の作業', taskText(t), t, { to: cur.id });
    const days = (sc.crew || []).filter(c => validDate(c.date) && !(cur.crew || []).some(x => x.date === c.date)), off = (sc.holidays || []).filter(c => !(cur.holidays || []).some(x => x.date === c.date));
    if (days.length || off.length) add('crew', '工程表の作業', `人員・天候・休工日（${days.length + off.length} 日）`, { days, off }, { to: cur.id });
  }
  if (want('todo')) {
    const ids = new Set(site.todos.map(t => t.id)), mine = site.todos.filter(t => !from.todos.some(x => x.id === t.id));
    for (const t of splitRows(mine, from.todos.filter(x => !ids.has(x.id)), todoSame).fresh) if (S(t.content)) add('todo', 'TODO', [head(t.content), S(t.place), t.status].filter(Boolean).join('　'), t);
    for (const t of from.todos) { const c = site.todos.find(x => x.id === t.id); if (c && J(c) !== J(t)) kept++; }
  }
  if (want('doc')) for (const d of from.docs) {
    const f = d.cur.file, cur = site.docs.find(x => x.id === d.id) || site.docs.find(x => x.group === d.group && x.type === d.type && norm(x.title) === norm(d.title) && (x.tpl || '') === (d.tpl || '') && J(x.cur.body) === J(d.cur.body) && (f ? x.cur.file?.name === f.name && x.cur.file?.size === f.size : !x.cur.file));
    if (cur) { if (J(cur.cur) !== J(d.cur)) kept++; continue; }
    add('doc', '図面・資料', [d.type, d.no, d.title].filter(Boolean).join('　'), d);
  }
  if (want('issue')) for (const x of from.issues) if (!site.issues.some(y => y.id === x.id)) add('issue', '発行の記録', [x.no, fmtDate(x.date), x.to].filter(Boolean).join('　'), x);
  if (want('photo')) {
    const free = (from.album?.items || []).filter(p => !(site.album?.items || []).some(x => root(x) === root(p)));
    if (free.length) add('photo', '工事写真', `写真台帳の写真 ${free.length} 枚`, free);
  }
  if (want('info')) {
    for (const f of INFO_FIELDS) if (S(from.info[f.k]) && !S(site.info[f.k])) add('info', '現場情報', `${f.label}：${f.type === 'date' ? fmtDate(from.info[f.k]) : head(from.info[f.k])}`, { k: f.k, v: from.info[f.k] }); else if (S(from.info[f.k]) !== S(site.info[f.k]) && S(from.info[f.k])) kept++;
    if (from.info.equip.length && !site.info.equip.length) add('info', '現場情報', `設備概要（${from.info.equip.length} 行）`, { k: 'equip', v: from.info.equip });
    const keika = from.info.keika.filter(x => !site.info.keika.some(y => y.date === x.date && norm(y.text) === norm(x.text)));
    if (keika.length) add('keika', '現場情報', `これまでの経過（${keika.length} 件）`, keika);
  }
  if (want('month')) for (const [ym, m] of Object.entries(from.monthly || {})) if (wrote(m) && !wrote(site.monthly?.[ym])) add('month', '月報', `${ym.replace('-', '年')}月の所見・予定`, { ym, m });
  return { rows, kept };
}

// 選んだものを足す。返す値：足したもののファイル（写真・図面）の id。ファイルの中身は、呼ぶ側が先に書いておく
export function applyMerge(site, from, picks) {
  const of = k => picks.filter(r => r.kind === k).map(r => ({ to: r.to, item: clone(r.item) })), part = { docs: [], daily: [], album: { items: [] } };
  for (const { item } of of('info')) site.info[item.k] = item.v;
  for (const { item } of of('keika')) { site.info.keika.push(...item); site.info.keika.sort((a, b) => S(a.date).localeCompare(S(b.date))); }
  for (const { item } of of('month')) { const st = { ...item.m.stamps, ...Object.fromEntries(Object.entries(site.monthly?.[item.ym]?.stamps || {}).filter(([, v]) => S(v))) }; (site.monthly ||= {})[item.ym] = { ...item.m, ...(Object.keys(st).length ? { stamps: st } : {}) }; }   // いまの押印は残す
  // 作業の対応は、足す前に決める（いまの作業と、名前で合うもの）
  const maps = from.schedules.map(sc => [sc, mateOf(site, from)(sc)]).filter(([, cur]) => cur).map(([sc, cur]) => ({ sc, cur, map: taskMates(cur, sc).map })), map = new Map(maps.flatMap(x => [...x.map]));
  for (const { item } of of('sched')) site.schedules.push(item);
  for (const { sc, cur, map: m } of maps) {
    let at = -1;                                                       // 読んだ側の並びの所（前の作業の次）に入れる
    const mine = new Map(of('task').filter(x => x.to === cur.id).map(x => [x.item.id, x.item]));
    for (const t of sc.tasks) { if (m.has(t.id)) at = cur.tasks.findIndex(x => x.id === m.get(t.id)); else if (mine.has(t.id)) { at = at < 0 ? cur.tasks.length : at + 1; cur.tasks.splice(at, 0, mine.get(t.id)); } }
    for (const { item } of of('crew').filter(x => x.to === cur.id)) { (cur.crew ||= []).push(...item.days); (cur.holidays ||= []).push(...item.off); for (const k of ['crew', 'holidays']) cur[k].sort((a, b) => S(a.date).localeCompare(S(b.date))); }
  }
  for (const { item } of of('todo')) { if (site.todos.some(t => String(t.no) === String(item.no))) item.no = nextTodoNo(site.todos); site.todos.push(item); }
  for (const { item } of of('doc')) { if (site.docs.some(d => d.no && d.no === item.no)) item.no = autoDocNo(site.docs, item.type); site.docs.push(item); part.docs.push(item); }
  for (const { item } of of('issue')) site.issues.push(item);
  for (const { item } of of('photo')) { site.album.items.push(...item); part.album.items.push(...item); }
  // 日報：進捗率は、いまの工程表の作業につなぐ（相手の作業が無ければ、付けない）。工程表でじかに直した進捗率は、変えない
  const tasks = new Map(site.schedules.flatMap(s => s.tasks).map(t => [t.id, t]));
  adoptDailyMarks(site);
  for (const { item: d } of of('daily')) {
    d.prog = Object.fromEntries(Object.entries(d.prog || {}).map(([id, v]) => [map.get(id) || id, v]).filter(([id]) => tasks.has(id)));
    for (const id of Object.keys(d.prog)) { const t = tasks.get(id); if (!t.byDaily && +t.prog > 0) t.byDaily = { base: +t.prog, prog: -1, asd: '', aed: '' }; }
    site.daily.push(d); part.daily.push(d);
  }
  for (const d of part.daily) syncDaily(site, d);
  return [...new Set(fileRefs(part).map(f => f.id))];
}
