// 工程表：作業の表とガント、備考、入場人数、取り込み、出力
import { h, clear, tableEdit, confirmDlg, toast, preview } from './ui.js';
import { importTable } from './importer.js';
import { newSchedule, newTask, scheduleDays, scheduleWarnings, scheduleFileName, importTasks, TASK_TARGETS, readGanttExtras, applyGanttExtras, baseDate } from '../core/schedule.js';
import { ganttTable, scheduleHtml, kpiHtml, ganttLegend } from '../core/report.js';
import { scheduleWorkbook } from '../core/xlsx.js';
import { scheduleXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { sealPng } from './seal.js';
import { today, clone, uid } from '../core/util.js';
import { pruneDailyProgress } from '../core/link.js';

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
// 1日刻み（予定・実績のガントチャート）の列
const GANTT_COLS = [
  { k: 'kubun', label: '区分', w: 110, ph: '準備工・据付工・検査・立会 など' },
  { k: 'name', label: '作業内容', w: 220 },
  { k: 'tanto', label: '協力会社・担当', w: 130 },
  { k: 'nin', label: '人員(人/日)', type: 'number', w: 78 },
  { k: 'sd', label: '開始日', type: 'date', w: 132 },
  { k: 'ed', label: '終了日', type: 'date', w: 132 },
  { k: 'asd', label: '実績の開始', type: 'date', w: 132 },
  { k: 'aed', label: '実績の終了', type: 'date', w: 132 },
  { k: 'prog', label: '進捗率(%)', type: 'number', w: 78 },
  { k: 'memo', label: '備考（安全対策など）', w: 180 }
];
const IMPORT_NOTE = '「施工管理工程表」（予定・実績の2段のガントチャート）の Excel は、作業・人員・進捗率・実績に加えて、日ごとの実績人員・天候、休工日、工事件名・工期も読みます。開始・終了の列に日時（12/26 9:00 など）が入っていれば、日付と時刻の両方を読みます。';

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
    if (from) n.tasks.forEach(t => { t.id = uid(); delete t.byDaily; }); // 写しは、日報とつながっていない
    site.schedules.push(n); ctx.ui.schedId = n.id; ctx.save(); ctx.render();
  }
  const touch = () => { s.updated = today(); ctx.save(); };
  const day = s.unit === 'day';
  // Excel：1日刻みは「施工管理工程表」の様式（作成者の印つき）。時間刻みは、印刷・PDF と同じ見た目（2枚目に、取り込み用の表）
  const toXlsx = async () => { const xl = scheduleXl(site, s); return ctx.xlsx(scheduleFileName(site, s), xl ? await reportWorkbook(xl) : scheduleWorkbook(site, s, { seal: await sealPng(String(s.author || '').trim() || site.info.tanto) })); };
  const doImport = () => importTable({
    title: '工程表の取り込み', targets: TASK_TARGETS, note: IMPORT_NOTE,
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
      toast(x.isGantt ? `${n} 件の作業を取り込みました（実績人員・天候 ${x.crew.length} 日、休工日 ${x.holidays.length} 日）。` : `${n} 件の作業を取り込みました。`);
    }
  });
  const gantt = h('div', { class: 'paper land rp', id: 'gantt' });
  const kpi = h('div', { class: 'rp', id: 'schedKpi' });
  const warn = h('div', { class: 'warns' });
  const drawGantt = () => {
    gantt.innerHTML = ganttTable(s, { site }) + (day ? ganttLegend() : '');
    // 画面では、1日の幅を見やすい大きさにして、横にスクロールする（印刷は紙の幅に合わせる）
    gantt.style.minWidth = day ? `${640 + scheduleDays(s).length * 20}px` : '';
    if (day) kpi.innerHTML = kpiHtml(site, s);
    const w = scheduleWarnings(s);
    clear(warn).append(...w.map(x => h('div', { class: 'warnline' }, '⚠ ' + x)));
  };
  // 始まりは 0〜23 時、終わりは「始まりの次の時刻」〜24 時だけを選べる（終わりが始まり以前にならないように）
  if (!(s.hourFrom >= 0 && s.hourFrom <= 23)) s.hourFrom = 9;
  if (!(s.hourTo > s.hourFrom && s.hourTo <= 24)) s.hourTo = Math.min(24, Math.max(s.hourFrom + 1, 18));
  const hourOpt = (v, on, lo, hi) => h('select', { 'aria-label': on, onchange: e => { s[on === '表示を始める時刻' ? 'hourFrom' : 'hourTo'] = +e.target.value; if (s.hourTo <= s.hourFrom) s.hourTo = s.hourFrom + 1; touch(); ctx.render(); } },
    Array.from({ length: hi - lo + 1 }, (_, n) => lo + n).map(i => h('option', { value: i, selected: i === v }, `${i}時`)));

  const hint = () => (s.base ? '' : `（空欄＝今日 ${baseDate(s).slice(5).replace('-', '/')}）`);
  const baseHint = h('span', { class: 'cap', id: 'schedBaseHint' }, hint());
  // 1日刻みだけの部品は、時間刻みのとき null になる。append は null を「null」という文字にしてしまうので、除いてから足す
  root.append(...[
    h('div', { class: 'bar' },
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
        h('input', { type: 'date', id: 'schedBase', 'aria-label': '基準日', value: s.base || '', title: '進み具合を見る日。空欄なら今日', onchange: e => { s.base = e.target.value; touch(); drawGantt(); baseHint.textContent = hint(); } }),
        baseHint),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '改訂'),
        h('input', { type: 'text', id: 'schedRev', 'aria-label': '改訂', value: s.rev || '', placeholder: '第1版', style: { width: '70px' }, oninput: e => { s.rev = e.target.value; touch(); } })),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '作成者'),
        h('input', { type: 'text', id: 'schedAuthor', 'aria-label': '作成者', value: s.author || '', placeholder: site.info.tanto || '部署・氏名', title: '空欄なら、現場情報の担当者', style: { width: '120px' }, oninput: e => { s.author = e.target.value; touch(); } }))] : null,
      s.unit === 'hour' ? h('span', { class: 'grp' }, h('span', { class: 'cap' }, '時間帯'), hourOpt(s.hourFrom, '表示を始める時刻', 0, 23), '〜', hourOpt(s.hourTo, '表示を終える時刻', s.hourFrom + 1, 24)) : null,
      h('div', { class: 'grp', style: { marginLeft: 'auto' } },
      h('button', { 'data-act': 'schedImport', onclick: doImport }, '取り込み（Excel・CSV）'),
      h('button', { 'data-act': 'schedXlsx', onclick: toXlsx }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'schedPrint', onclick: () => preview('工程表', scheduleHtml(site, s), { landscape: true, papers: day ? ['A3', 'A4'] : undefined, fit: day, buttons: [{ label: 'Excel', onClick: toXlsx }] }) }, '印刷・PDF'))),
    h('section', { class: 'card' }, h('h3', {}, '作業'),
      tableEdit({
        cols: day ? GANTT_COLS : TASK_COLS, rows: s.tasks,
        onChange: kind => { if (kind === 'rows') pruneDailyProgress(site); touch(); drawGantt(); },
        newRow: () => { const last = s.tasks[s.tasks.length - 1]; return newTask({ kubun: last?.kubun || '', sd: last?.ed || last?.sd || site.info.from || '', st: last?.et || '', ed: last?.ed || last?.sd || site.info.from || '' }); },
        addLabel: '作業を追加', empty: '作業はまだありません。「作業を追加」か「取り込み」で入れてください。'
      }), warn),
    h('section', { class: 'card' }, h('h3', {}, day ? 'ガントチャート（上段：予定　下段：実績）' : '工程（ガント）'), day ? kpi : null, h('div', { class: 'scroll' }, gantt)),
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
