// 工程表：作業の表とガント、備考、入場人数、取り込み、出力
import { h, clear, tableEdit, confirmDlg, once, dialog, toast, preview, narrow, foldBar, cardsOn, cardSwitch } from './ui.js';
import { importTable } from './importer.js';
import { newSchedule, newTask, taskStatus, actualRange, noActual, actualFromPlan, fillActual, dayKind, dayName, isMilestone, validDate, scheduleDays, scheduleWarnings, scheduleFileName, importTasks, compareTasks, TASK_TARGETS, readGanttExtras, applyGanttExtras, baseDate, pickedBase, setBase, sortTasks, dragDates } from '../core/schedule.js';
import { rollNums } from './num.js';
import { ganttTable, scheduleHtml, kpiHtml, ganttLegend } from '../core/report.js';
import { scheduleWorkbook } from '../core/xlsx.js';
import { scheduleXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { sealPngs } from './seal.js';
import { scheduleSeals, STAMP_LABELS } from '../core/stamps.js';
import { stampPart } from './stamp_form.js';
import { today, clone, uid, addDays, dayDiff, fmtMD, youbi } from '../core/util.js';
import { pruneDailyProgress } from '../core/link.js';
import { slidePlan, applySlide, slideSkipDefault } from '../core/slide.js';

const TASK_COLS = [
  { k: 'kubun', label: '区分', w: 120, ph: '機械工事 など' },
  { k: 'name', label: '作業内容', w: 240 },
  { k: 'sd', label: '開始日', type: 'date', w: 132 },
  { k: 'st', label: '開始時刻', type: 'time', w: 96 },
  { k: 'ed', label: '終了日', type: 'date', w: 132 },
  { k: 'et', label: '終了時刻', type: 'time', w: 96 },
  { k: 'tanto', label: '担当', w: 110 },
  { k: 'memo', label: '備考（安全対策など）', w: 200 }
];
// 1日刻み（予定・実績のガントチャート）の列。more：ふだんは隠しておく列（ボタンで出す）
const PLAN = { grp: '予定（この表で入れる）', gcls: 'gp' }, ACT = { grp: '実績（日報から入る）', gcls: 'ga' };
const actText = t => (validDate(t.asd) ? `${fmtMD(t.asd)}${!validDate(t.aed) ? '〜' : t.aed !== t.asd ? `〜\n${fmtMD(t.aed)}` : ''}` : '');   // 幅を取らないように、2段で出す
const GANTT_COLS = [
  { k: 'kubun', label: '区分', w: 80, ph: '準備工・据付工・検査・立会 など' },
  { k: 'name', label: '作業内容', w: 150, stick: true },
  { k: 'tanto', label: '協力会社・担当', head: '会社・担当', w: 106 },
  { k: 'nin', label: '人員(人/日)', type: 'number', w: 78, more: true },
  { k: 'sd', label: '開始日', type: 'date', w: 114, ...PLAN },
  { k: 'ed', label: '終了日', type: 'date', w: 114, ...PLAN },
  { k: 'asd', label: '実績の開始', type: 'date', w: 120, more: true, ...ACT },
  { k: 'aed', label: '実績の終了', type: 'date', w: 120, more: true, ...ACT },
  { k: 'actd', label: '期間', w: 54, less: true, cls: 'actd', ...ACT, calc: t => (noActual(t) ? { text: '日付なし', warn: true } : actText(t)) },   // 見るだけ（実績の列を出したときは、隠す）
  { k: 'prog', label: '進捗率(%)', head: '進捗%', type: 'number', w: 54, ...ACT },
  { k: 'memo', label: '備考（安全対策など）', w: 180, more: true }
];
export const ST_TAG = { 完了: 'g-done', 進行中: 'g-run', 遅延: 'g-late', 未着手: 'g-yet' };
// スマホのカード：作業・日程・担当・状態・進捗
function face(s, t) {
  const day = s.unit === 'day', md = (d, x) => (validDate(d) ? `${fmtMD(d)}（${youbi(d)}）${!day && x ? ` ${x}` : ''}` : ''), st = day && taskStatus(t, baseDate(s));
  const from = md(t.sd, t.st), to = t.ed === t.sd && !(!day && t.et) ? '' : t.ed === t.sd ? t.et : md(t.ed, t.et), p = Math.min(100, Math.max(0, Math.round(+t.prog || 0)));
  return [h('b', { class: 'nm' }, t.name || '（作業内容なし）'), h('small', {}, [t.kubun, t.tanto].filter(Boolean).join('　')), h('small', {}, from ? `${from}${to ? `〜${to}` : ''}` : '日程なし'),
    st ? h('span', { class: `tag ${ST_TAG[st]}` }, st) : null, day ? h('span', { class: 'facepg' }, h('span', { class: 'meter' }, h('span', { style: { width: `${p}%` } })), h('b', {}, `${p}%`)) : null];
}
const MORE_KEY = 'sekou.schedMore';
const moreOn = () => { try { return localStorage.getItem(MORE_KEY) === '1'; } catch { return false; } };

// 作業の表の右に付ける棒：上が予定、下が実績。日付のマスは背景の線で描く（作業×日数ぶんの欄を作ると、長い工程で入力が重くなるため）
// moved(t, 日付)：予定の棒をマウスで動かしたとき（まん中＝全体、左右の端＝始まり・終わり）
function barTail(s, moved) {
  let days = [], base = '', bg = '';
  const pos = (from, to) => {   // 日付の範囲 → 左端と幅（%）。表に出ていない日は切る
    const n = days.length, a = Math.max(0, dayDiff(days[0], from)), b = Math.min(n, dayDiff(days[0], to) + 1);
    return b > a ? { left: `${(a / n * 100).toFixed(3)}%`, width: `${((b - a) / n * 100).toFixed(3)}%` } : null;
  };
  // 指では動かさない（表を横に送るときに、日程が変わってしまうため）
  const dragBar = (e, bar, box, t, mile) => {
    if (e.button || e.pointerType === 'touch') return;
    e.preventDefault();
    const r = bar.getBoundingClientRect(), dayW = box.getBoundingClientRect().width / days.length, edge = Math.min(8, r.width / 4);
    const mode = mile ? 'move' : e.clientX < r.left + edge ? 'from' : e.clientX > r.right - edge ? 'to' : 'move', x0 = e.clientX;
    const tip = h('span', { class: 'tip' }), old = pos(t.sd, validDate(t.ed) ? t.ed : t.sd), ctl = new AbortController(), on = { signal: ctl.signal };
    let next = null;
    const show = p => { if (p) Object.assign(bar.style, p); };
    const move = m => {
      next = dragDates(t, mode, Math.round((m.clientX - x0) / dayW));
      const to = next.ed || next.sd, p = pos(next.sd, to);
      show(p); bar.style.visibility = p ? '' : 'hidden';
      tip.textContent = `${fmtMD(next.sd)}（${youbi(next.sd)}）${to !== next.sd ? `〜${fmtMD(to)}（${youbi(to)}）` : ''}`;
      Object.assign(tip.style, { left: `${Math.min(80, Math.max(0, parseFloat((p || old).left)))}%` });
      if (!tip.isConnected) box.append(tip);
    };
    const end = ok => {
      ctl.abort(); tip.remove(); bar.classList.remove('drag'); bar.style.visibility = ''; show(old);
      if (ok && next && (next.sd !== t.sd || next.ed !== t.ed) && !(next.ed === next.sd && !t.ed)) moved(t, next);
    };
    bar.classList.add('drag'); bar.setPointerCapture(e.pointerId);
    bar.addEventListener('pointermove', move, on); bar.addEventListener('pointerup', () => end(true), on); bar.addEventListener('pointercancel', () => end(false), on);
    document.addEventListener('keydown', k => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); end(false); } }, { ...on, capture: true });
  };
  const wrap = (cls, kids) => h('div', { class: cls, style: { minWidth: `${days.length * 22}px` } }, kids);
  const lane = (box, names) => h('div', { class: 'lane' }, h('div', { class: 'lnm', 'aria-hidden': 'true' }, names.map(x => h('i', {}, x))), box);   // 棒の左に、段の名前（予・実）
  return {
    head() {
      days = scheduleDays(s); base = baseDate(s);
      const n = days.length;
      if (!n) return h('span', { class: 'tail-none' }, '開始日を入れると、ここに棒が出ます');
      // 休みの日・基準日の色
      const stops = days.map((d, i) => { const c = d === base ? 'var(--day-now)' : dayKind(s, d) ? 'var(--day-off)' : 'transparent'; return `${c} ${(i / n * 100).toFixed(3)}% ${((i + 1) / n * 100).toFixed(3)}%`; });
      bg = `linear-gradient(90deg, ${stops.join(', ')})`;
      const months = [...new Set(days.map(d => d.slice(0, 7)))].map(m => { const ds = days.filter(d => d.startsWith(m)); return h('em', { style: pos(ds[0], ds[ds.length - 1]) }, `${+m.slice(5)}月`); });
      return lane(wrap('gdays', [months, days.map(d => h('span', { class: `${d === base ? 'now' : dayKind(s, d) ? 'off' : ''}`, title: [`${fmtMD(d)}（${youbi(d)}）`, d === base ? '基準日' : '', dayName(s, d)].filter(Boolean).join('　') },
        h('b', {}, String(+d.slice(8))), h('i', {}, youbi(d))))]), []);
    },
    cell(t) {
      if (!days.length) return null;
      const box = wrap('gbars', []), out = lane(box, ['予', '実']);
      box.style.setProperty('--n', days.length);
      box.style.setProperty('--off', bg);
      if (!validDate(t.sd)) return out;
      const ed = validDate(t.ed) ? t.ed : t.sd, mile = isMilestone(t), late = taskStatus(t, base) === '遅延';
      const add = (cls, from, to, name) => {
        const p = to >= from && pos(from, to);
        if (p) box.append(h('span', { class: `${cls}${mile ? ' mile' : ''}`, style: p, title: `${name} ${fmtMD(from)}${to > from ? `〜${fmtMD(to)}` : ''}` }, mile ? '◆' : null));
      };
      add('bp', t.sd, ed, '予定');
      const bar = box.lastElementChild;
      if (bar) {
        bar.title += '\nつかんで横に動かすと、日程が変わります（左右の端は、始まり・終わりだけ）';
        if (mile) bar.classList.add('isday');
        bar.addEventListener('pointerdown', e => dragBar(e, bar, box, t, mile));
      }
      const a = actualRange(t, base);
      if (a) add(`ba${late ? ' late' : ''}`, a.from, a.to, '実績');
      else if (noActual(t)) {   // 進捗率だけ：いつやったかは分からないので、予定の所に、進んだぶんの長さの点線で出す
        add('bn', t.sd, addDays(t.sd, Math.max(1, Math.round((dayDiff(t.sd, ed) + 1) * Math.min(100, +t.prog) / 100)) - 1), '実績');
        if (box.lastElementChild.classList.contains('bn')) box.lastElementChild.title = `進捗 ${Math.min(100, Math.round(+t.prog))}%（実績の日付がありません。日報で進捗率を入れると、日付も入ります）`;
      }
      return out;
    }
  };
}
const IMPORT_NOTE = '「施工管理工程表」（予定・実績の2段のガントチャート）の Excel は、作業・人員・進捗率・実績に加えて、日ごとの実績人員・天候、休工日、工事件名・工期も読みます。開始・終了の列に日時（12/26 9:00 など）が入っていれば、日付と時刻の両方を読みます。';

// 実績の日付が無い作業に、予定の日付を入れる前に、入れる日付を見せる
function fillDlg(list, ok) {
  const md = d => `${fmtMD(d)}（${youbi(d)}）`;
  dialog({
    title: '予定の日付で、実績を入れる',
    body: h('div', {}, h('p', { class: 'msg' }, '予定どおりに作業したときだけ使ってください。違う日の作業は、入れたあとに「人員・実績・備考の列も出す」で直せます。'),
      h('div', { class: 'scroll' }, h('table', { class: 'edit view' }, h('thead', {}, h('tr', {}, ['作業内容', '進捗率', '入れる実績'].map(x => h('th', {}, x)))),
        h('tbody', {}, list.map(x => h('tr', {}, h('td', {}, x.t.name), h('td', {}, `${Math.round(+x.t.prog)}%`), h('td', { class: 'nw' }, `${md(x.asd)}〜${x.aed ? (x.aed !== x.asd ? md(x.aed) : '').replace(/^$/, '同じ日') : '（続いている）'}`))))))),
    buttons: [{ label: 'やめる' }, { label: `${list.length} 件に入れる`, primary: true, onClick: ok }]
  });
}

// 日程をまとめてずらす：動かしたあとの日付を一覧で見せて、選んだ作業だけに入れる
function slideDlg(site, s, done) {
  const v = { from: today(), days: 1, dir: 1, skip: slideSkipDefault(s, today()) }, off = new Set();   // off：外した作業
  const list = h('div', { id: 'slideList' }), md = d => (d ? `${fmtMD(d)}（${youbi(d)}）` : ''), range = (a, b) => (b && b !== a ? [`${md(a)}〜`, h('wbr'), md(b)] : md(a));
  let plan = [];
  const draw = () => {
    plan = slidePlan(s, { from: v.from, days: v.days * v.dir, skip: v.skip });
    const over = validDate(site.info.to) ? plan.filter(x => !off.has(x.t.id) && (x.ed || x.sd) > site.info.to).length : 0;
    clear(list).append(...[plan.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' }, h('thead', {}, h('tr', {}, ['', '作業内容', 'いまの日程', 'ずらしたあと'].map(x => h('th', {}, x)))),
      h('tbody', {}, plan.map(x => h('tr', {}, h('td', {}, h('input', { type: 'checkbox', 'aria-label': `${x.t.name} をずらす`, checked: !off.has(x.t.id), onchange: e => { off[e.target.checked ? 'delete' : 'add'](x.t.id); draw(); } })),
        h('td', {}, x.t.name), h('td', { class: 'nw' }, range(x.t.sd, x.t.ed)), h('td', { class: 'nw' }, h('b', {}, range(x.sd, x.ed)), x.started ? h('small', {}, '　始まっているので、終わりだけ') : null)))))) : h('div', { class: 'empty' }, v.from && v.days ? 'この日から後に、終わっていない作業はありません。' : 'ずらしはじめる日と、日数を入れてください。'),
    over ? h('p', { class: 'warnline' }, `⚠ 工期の終わり（${md(site.info.to)}）を過ぎる作業が ${over} 件あります。工期が変わるときは、現場情報も直してください。`) : null].filter(Boolean));
  };
  const crew = s.unit === 'hour' && s.crew.some(c => c.date);
  draw();
  dialog({
    title: '日程をまとめてずらす', wide: true,
    body: h('div', {},
      h('div', { class: 'bar' },
        h('span', { class: 'grp' }, h('input', { type: 'date', 'aria-label': 'ずらしはじめる日', value: v.from, onchange: e => { v.from = e.target.value; draw(); } }), 'から後の、終わっていない作業を'),
        h('span', { class: 'grp' }, h('input', { type: 'number', min: 1, max: 365, 'aria-label': 'ずらす日数', value: v.days, style: { width: '72px' }, oninput: e => { v.days = Math.min(365, Math.max(0, Math.trunc(+e.target.value) || 0)); draw(); } }), '日',
          h('select', { 'aria-label': 'ずらす向き', onchange: e => { v.dir = +e.target.value; draw(); } }, h('option', { value: 1 }, 'あとにずらす'), h('option', { value: -1 }, '前にずらす')))),
      h('label', { class: 'chk sw' }, h('input', { type: 'checkbox', 'aria-label': '休みを飛ばす', checked: v.skip, onchange: e => { v.skip = e.target.checked; draw(); } }), h('span', {}, '土日・祝日・休工日を飛ばす', h('small', {}, '休みの日には作業を置かず、作業日の数を変えません。'))),
      list, crew ? h('p', { class: 'cap' }, '入場人数・車両台数（日別）の日付は、動きません。下の表で直してください。') : null),
    buttons: [{ label: 'やめる' }, { label: 'ずらす', primary: true, onClick: () => {
      const n = applySlide(plan, new Set(plan.filter(x => !off.has(x.t.id)).map(x => x.t.id)));
      if (!n) { toast('ずらす作業がありません。', 'err'); return false; }
      done(); toast(`${n} 件の作業の日程をずらしました。`);
    } }]
  });
}

export function render(root, ctx) {
  const site = ctx.site;
  let s = site.schedules.find(x => x.id === ctx.ui.schedId) || site.schedules[0];
  if (!s) {
    root.append(h('div', { class: 'welcome' }, h('h2', {}, '工程表'),
      h('p', {}, '1日刻みのガントチャート（予定・実績・進捗率・人員・天候つき）と、短い工事向けの時間刻みの工程表のどちらかを選んで作ります。あとから切り替えられます。'),
      h('div', { class: 'bar' },
        h('button', { class: 'primary', 'data-act': 'schedNewDay', onclick: () => add('day') }, 'ガントチャート（1日刻み）を作る'),
        h('button', { 'data-act': 'schedNewHour', onclick: () => add('hour') }, '時間刻みの工程表を作る'),
        h('button', { 'data-act': 'schedNewImport', onclick: () => { ctx.ui.schedImportNow = true; add('day'); } }, 'Excel・CSV から取り込んで作る'))));
    return;
  }
  ctx.ui.schedId = s.id;
  if (!Array.isArray(s.holidays)) s.holidays = [];
  function add(unit, from) {
    const n = from ? { ...clone(from), id: uid(), name: `${from.name}（写し）`, created: today(), updated: today() } : newSchedule(site.schedules.length ? `工程表${site.schedules.length + 1}` : '工程表', unit);
    if (n.stamps) n.stamps = n.stamps.作成 ? { 作成: n.stamps.作成 } : {};                 // 写しは、あらためて承認・確認する
    if (from) n.tasks.forEach(t => { t.id = uid(); delete t.byDaily; delete t.byPlan; }); // 写しは、日報とつながっていない
    site.schedules.push(n); ctx.ui.schedId = n.id; ctx.save(); ctx.render();
  }
  const touch = () => { s.updated = today(); ctx.save(); };
  const day = s.unit === 'day';
  const more = ctx.ui.schedMore ?? moreOn();   // 人員・実績・備考の列も出すか
  // Excel：1日刻みは「施工管理工程表」の様式（作成者の印つき）。時間刻みは、印刷・PDF と同じ見た目（2枚目に、取り込み用の表）
  const toXlsx = async () => { const xl = scheduleXl(site, s); return ctx.xlsx(scheduleFileName(site, s), xl ? await reportWorkbook(xl) : scheduleWorkbook(site, s, { seals: await sealPngs(scheduleSeals(site, s)) })); };
  const doImport = () => importTable({
    title: '工程表の取り込み', targets: TASK_TARGETS, note: IMPORT_NOTE, have: s.tasks.length, compare: recs => compareTasks(s, recs),
    countOf: recs => { const t = newSchedule('', s.unit); return importTasks(t, recs, 'replace'); },
    onDone: (recs, mode, src) => {
      // 作業が1件も読めない表（シート・列の対応の選び間違い）は取り込まない。置き換えると、いまの作業と、日報に入れた進捗率が消えてしまう
      if (!importTasks(newSchedule('', s.unit), recs, 'replace')) { toast('取り込める作業が 0 件です（作業内容の列が読めていません）。工程表は、そのままです。シートと列の対応を確かめてください。', 'err'); return false; }
      const fresh = !s.tasks.length; // 空の工程表への取り込みは、改訂・作成者・作成日も、読んだ内容にする
      const n = importTasks(s, recs, mode);
      pruneDailyProgress(site); // 置き換えで消えた作業の進捗率を、日報からも消す
      const x = readGanttExtras(src.sheets, src.si, src.head);
      applyGanttExtras(site, s, x, fresh ? 'replace' : mode);
      touch(); ctx.refreshTop?.(); ctx.render();
      if (mode === 'new' && !n) toast('いまの工程表に無い作業は、ありませんでした（作業は足していません）。');
      else toast(x.isGantt ? `${n} 件の作業を取り込みました（実績人員・天候 ${x.crew.length} 日、休工日 ${x.holidays.length} 日）。` : `${n} 件の作業を取り込みました。`);
    }
  });
  const gantt = h('div', { class: 'paper land rp', id: 'gantt' });
  const kpi = h('div', { class: 'rp', id: 'schedKpi', 'data-scope': s.id });
  const warn = h('div', { class: 'warns' });
  const slide = h('button', { 'data-act': 'schedSlide', title: '雨天順延・着工のずれなど、まだ終わっていない作業の日付を、まとめて前後に動かす', disabled: !s.tasks.length, onclick: () => slideDlg(site, s, () => { touch(); ctx.render(); }) }, '日程をまとめてずらす');
  const sort = h('button', { 'data-act': 'schedSort', title: '開始日の早い順に、作業の行を並べ替える', onclick: () => {
    ctx.step();
    if (!sortTasks(s)) { toast('もう、日付の順に並んでいます。'); return; }
    touch(); grid.redraw(); drawGantt(); toast('開始日の順に並べ替えました（日付の無い作業は最後）。元の並びには「元に戻す」で戻せます。');
  } }, '日付順に並べる');
  let grid = null;   // 作業の表（右に棒が付く）
  // 進捗率だけで、実績の日付が無い作業があるとき：知らせて、予定の日付で入れられるようにする
  const noact = h('div', {});
  const drawNoAct = () => {
    const n = day ? s.tasks.filter(noActual).length : 0, list = n ? actualFromPlan(s) : [];
    clear(noact).append(...(!n ? [] : [h('div', { class: 'warnline', id: 'noActual' }, `⚠ 進捗率だけが入っていて、実績の日付が無い作業が ${n} 件あります（緑の点線。印刷・Excel には、実績の棒が出ません）。日報で進捗率を入れると、日付も入ります。`,
      list.length ? h('button', { 'data-act': 'actFill', onclick: () => fillDlg(list, () => { ctx.step(); fillActual(list); touch(); grid.redraw(); drawGantt(); toast(`${list.length} 件に、実績の日付を入れました。`); }) }, '予定の日付で入れる') : null)]));
  };
  const drawGantt = () => {
    grid?.redrawTail(); drawNoAct();
    gantt.innerHTML = ganttTable(s, { site }) + (day ? ganttLegend() : '');
    // 画面では、1日の幅を見やすい大きさにして、横にスクロールする（印刷は紙の幅に合わせる）
    gantt.style.minWidth = day ? `${640 + scheduleDays(s).length * 20}px` : '';
    if (day) { kpi.innerHTML = kpiHtml(site, s); if (kpi.isConnected) rollNums(kpi, [site.id, 'sched'].join()); }
    const w = scheduleWarnings(s);
    clear(warn).append(...w.map(x => h('div', { class: 'warnline' }, '⚠ ' + x)));
  };
  // 始まりは 0〜23 時、終わりは「始まりの次の時刻」〜24 時だけを選べる（終わりが始まり以前にならないように）
  if (!(s.hourFrom >= 0 && s.hourFrom <= 23)) s.hourFrom = 9;
  if (!(s.hourTo > s.hourFrom && s.hourTo <= 24)) s.hourTo = Math.min(24, Math.max(s.hourFrom + 1, 18));
  const hourOpt = (v, on, lo, hi) => h('select', { 'aria-label': on, onchange: e => { s[on === '表示を始める時刻' ? 'hourFrom' : 'hourTo'] = +e.target.value; if (s.hourTo <= s.hourFrom) s.hourTo = s.hourFrom + 1; touch(); ctx.render(); } },
    Array.from({ length: hi - lo + 1 }, (_, n) => lo + n).map(i => h('option', { value: i, selected: i === v }, `${i}時`)));

  // 基準日は、いつも今日。別の日を選んだときは、下の数がその日の時点になる（左メニューの「遅れ」は今日の時点）ので、気づけるように出す
  const baseHint = h('span', { class: 'cap', id: 'schedBaseHint' });
  const drawHint = () => {
    clear(baseHint).append(...(!pickedBase(s) ? (narrow.matches ? [] : ['（今日）']) : [`${narrow.matches ? `基準日 ${fmtMD(baseDate(s))}。` : ''}${day ? '下の数は、この日の時点（メニューの「遅れ」は今日）。' : ''}今日は ${fmtMD(today())} `, h('button', { 'data-act': 'schedBaseToday', title: '今日の時点に戻す', onclick: () => { setBase(s, ''); ctx.render(); } }, '今日にする')]));
  };
  drawHint();
  const stamps = stampPart(ctx, { labels: STAMP_LABELS.schedule, holder: s, author: String(s.author || '').trim() || site.info.tanto || '', onChange: touch });
  // 1日刻みだけの部品は、時間刻みのとき null になる。append は null を「null」という文字にしてしまうので、除いてから足す
  root.append(...[
    foldBar(h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '工程表'),
      h('select', { id: 'schedSel', 'aria-label': '工程表を選ぶ', onchange: e => { ctx.ui.schedId = e.target.value; ctx.render(); } }, site.schedules.map(x => h('option', { value: x.id, selected: x.id === s.id }, x.name))),
      h('input', { type: 'text', value: s.name, 'aria-label': '工程表の名前', style: { width: '160px' }, oninput: e => { s.name = e.target.value; touch(); const o = document.querySelector('#schedSel option:checked'); if (o) o.textContent = s.name; } }),
      h('button', { 'data-act': 'schedAdd', onclick: () => add(s.unit) }, '追加'),
      h('button', { 'data-act': 'schedDup', onclick: () => add(s.unit, s) }, '複製'),
      h('button', { class: 'danger', 'data-act': 'schedDel', onclick: async () => { if (await confirmDlg(`工程表「${s.name}」を削除します。`, '削除する', true)) { site.schedules = site.schedules.filter(x => x.id !== s.id); pruneDailyProgress(site); ctx.ui.schedId = null; ctx.save(); ctx.render(); } } }, '削除'),
      h('span', { class: 'grp' }, h('span', { class: 'cap' }, '刻み'),
      h('select', { id: 'schedUnit', 'aria-label': '刻み', onchange: e => { s.unit = e.target.value; touch(); ctx.render(); } },
        h('option', { value: 'day', selected: s.unit === 'day' }, '1日（ガントチャート）'), h('option', { value: 'hour', selected: s.unit === 'hour' }, '時間（短い工事）'))),
      // ラベルと欄を組にする（画面の幅で折り返すときに、ラベルだけが前の行に残らないように）
      day ? [h('span', { class: 'grp' }, h('span', { class: 'cap' }, '基準日'),
        h('input', { type: 'date', id: 'schedBase', 'aria-label': '基準日', value: baseDate(s), title: '進み具合を見る日。いつも今日です。別の日を選べるのは見るあいだだけで、画面を開き直すと今日に戻ります', onchange: e => { setBase(s, e.target.value); e.target.value = baseDate(s); drawGantt(); drawHint(); } }),
        baseHint),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '改訂'),
        h('input', { type: 'text', id: 'schedRev', 'aria-label': '改訂', value: s.rev || '', placeholder: '第1版', style: { width: '70px' }, onfocus: e => { e.target.dataset.was = s.rev || ''; }, oninput: e => { s.rev = e.target.value; touch(); },
          // 改訂を変えたら、前の版の承認・確認の印は外す（あらためて承認・確認する）
          onchange: e => { const v = x => String(x || '').trim() || '第1版', st = s.stamps || {}; if (v(e.target.dataset.was) === v(s.rev) || !Object.keys(st).some(k => k !== '作成')) return; if (st.作成) s.stamps = { 作成: st.作成 }; else delete s.stamps; touch(); ctx.render(); toast('改訂を変えたので、承認・確認の印を外しました。あらためて名前を入れてください。'); } })),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '作成者'),
        h('input', { type: 'text', id: 'schedAuthor', 'aria-label': '作成者', value: s.author || '', placeholder: site.info.tanto || '部署・氏名', title: '空欄なら、現場情報の担当者', style: { width: '120px' }, oninput: e => { s.author = e.target.value; touch(); } }))] : null,
      s.unit === 'hour' ? h('span', { class: 'grp' }, h('span', { class: 'cap' }, '時間帯'), hourOpt(s.hourFrom, '表示を始める時刻', 0, 23), '〜', hourOpt(s.hourTo, '表示を終える時刻', s.hourFrom + 1, 24)) : null,
      h('div', { class: 'grp', style: { marginLeft: 'auto' } },
      h('button', { 'data-act': 'schedImport', onclick: doImport }, '取り込み（Excel・CSV）'),
      h('button', { 'data-act': 'schedXlsx', onclick: once(toXlsx) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'schedPrint', onclick: () => preview('工程表', scheduleHtml(site, s), { landscape: true, papers: day ? ['A3', 'A4'] : undefined, fit: day, buttons: [{ label: 'Excel', onClick: toXlsx }] }) }, '印刷・PDF'))), { '#schedSel': '', '#schedBaseHint': '', '[data-act=schedPrint]': '印刷' }, { name: '工程表の操作', extra: [stamps] }),
    narrow.matches ? null : stamps,
    day ? kpi : null,
    h('section', { class: `card ${day ? 'gcard' : 'hcard'}` }, h('h3', {}, '作業'), day ? h('div', { class: 'h3sub' }, cardsOn() ? null : [h('span', { class: 'lg bp' }), '予定', h('span', { class: 'lg ba' }), '実績'],
      cardSwitch(ctx.render), sort, slide, cardsOn() ? null : h('button', { 'data-act': 'schedMore', 'aria-pressed': more ? 'true' : 'false', onclick: () => { try { localStorage.setItem(MORE_KEY, more ? '' : '1'); } catch { /* 覚えられなくても切り替える */ } ctx.ui.schedMore = !more; ctx.render(); } }, more ? '人員・実績・備考の列を隠す' : '人員・実績・備考の列も出す')) : h('div', { class: 'h3sub' }, cardSwitch(ctx.render), sort, slide),
      grid = tableEdit({
        cols: day ? [...GANTT_COLS.filter(c => (more ? !c.less : !c.more)), { k: 'state', label: '状態', w: 58, calc: t => { const st = taskStatus(t, baseDate(s)); return st ? { text: st, tag: ST_TAG[st] } : ''; } }] : TASK_COLS,
        tail: day ? barTail(s, (t, d) => { ctx.step(); Object.assign(t, d); touch(); grid.redraw(); drawGantt(); }) : null, rows: s.tasks, drag: () => ctx.step(),
        card: { face: t => face(s, t), title: t => t.name, cols: day ? GANTT_COLS.filter(c => !c.calc) : TASK_COLS },
        onChange: kind => { if (kind === 'rows') pruneDailyProgress(site); touch(); drawGantt(); },
        newRow: () => { const last = s.tasks[s.tasks.length - 1]; return newTask({ kubun: last?.kubun || '', sd: last?.ed || last?.sd || site.info.from || '', st: last?.et || '', ed: last?.ed || last?.sd || site.info.from || '' }); },
        addLabel: '作業を追加', empty: '作業はまだありません。「作業を追加」か「取り込み」で入れてください。'
      }), noact, warn),
    h('section', { class: 'card' }, h('h3', {}, day ? 'できあがり（印刷・Excel と同じ形。上段：予定　下段：実績）' : '工程（ガント）'), h('div', { class: 'scroll' }, gantt)),
    h('section', { class: 'card' }, h('h3', {}, '備考欄（客先へのお願い・注意）'),
      tableEdit({ cols: [{ k: 'text', label: '備考', w: 600 }], rows: noteRows(s), onChange: () => { s.notes = noteRows(s).map(r => r.text); touch(); }, newRow: () => ({ text: '' }), addLabel: '備考を追加', empty: '備考はありません。' })),
    h('section', { class: 'card' }, h('h3', {}, day ? '実績人員・天候（日別）' : '入場人数・車両台数（日別）'),
      day ? h('p', { class: 'msg' }, '予定人員は、作業の「人員(人/日)」から自動で数えます。ここには、実際に入った人数（出面）と天候を入れます。空欄の日は、日報（その日の作業者の人数・天気）から自動で出ます。') : null,
      h('div', { class: 'bar' }, h('button', { 'data-act': 'crewFill', onclick: () => { const have = new Set(s.crew.map(c => c.date)); for (const d of scheduleDays(s)) if (!have.has(d)) s.crew.push({ date: d, people: '', cars: '', memo: '', weather: '' }); s.crew.sort((a, b) => (a.date || '').localeCompare(b.date || '')); touch(); ctx.render(); } }, '工程の日付を入れる')),
      tableEdit({
        cols: day
          ? [{ k: 'date', label: '日付', type: 'date', w: 140 }, { k: 'people', label: '実績人員', w: 90 }, { k: 'weather', label: '天候', type: 'select', opts: ['', '晴', '曇', '雨', '雪'], w: 80 }, { k: 'cars', label: '車両台数', w: 90 }, { k: 'memo', label: '備考', w: 280 }]
          : [{ k: 'date', label: '日付', type: 'date', w: 140 }, { k: 'people', label: '入場人数', w: 90, ph: '未定は「要確認」' }, { k: 'cars', label: '車両台数', w: 90 }, { k: 'memo', label: '備考', w: 300 }],
        rows: s.crew, onChange: () => { touch(); drawGantt(); }, newRow: () => ({ date: '', people: '', cars: '', memo: '', weather: '' }), addLabel: '日を追加', empty: day ? '実績人員・天候はまだありません。' : '入場人数はまだありません。'
      })),
    day ? h('section', { class: 'card' }, h('h3', {}, '休工日（会社休日・現場の休工日）'),
      h('p', { class: 'msg' }, '土曜・日曜と国民の祝日は、自動で休みの色になります。年末年始・夏季休暇・現場の休工日などを、ここに足します。'),
      tableEdit({ cols: [{ k: 'date', label: '日付', type: 'date', w: 140 }, { k: 'name', label: '名称', w: 260, ph: '年末年始休暇 など' }], rows: s.holidays, onChange: () => { touch(); drawGantt(); }, newRow: () => ({ date: '', name: '' }), addLabel: '休工日を追加', empty: '休工日はまだありません。' })) : null
  ].filter(Boolean));
  drawGantt();
  if (ctx.ui.schedImportNow) { ctx.ui.schedImportNow = false; doImport(); }
}

// 備考は文字の配列で持つ。表で編集するために、行の形（{text}）を工程表に付けておく
const noteCache = new WeakMap();
function noteRows(s) {
  if (!noteCache.has(s)) noteCache.set(s, (s.notes || []).map(text => ({ text })));
  return noteCache.get(s);
}
