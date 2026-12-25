// 工程表：作業の表とガント、備考、入場人数、取り込み、出力
import { h, clear, tableEdit, confirmDlg, toast, preview } from './ui.js';
import { importTable } from './importer.js';
import { newSchedule, newTask, scheduleDays, scheduleWarnings, scheduleFileName, importTasks, TASK_TARGETS } from '../core/schedule.js';
import { ganttTable, scheduleHtml } from '../core/report.js';
import { scheduleWorkbook } from '../core/xlsx.js';
import { today, clone, uid } from '../core/util.js';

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

export function render(root, ctx) {
  const site = ctx.site;
  let s = site.schedules.find(x => x.id === ctx.ui.schedId) || site.schedules[0];
  if (!s) {
    root.append(h('div', { class: 'welcome' }, h('h2', {}, '工程表'),
      h('p', {}, '短い工事（数日・時間刻み）と、長い工事（1日刻み）のどちらかを選んで作ります。あとから切り替えられます。'),
      h('div', { class: 'bar' },
        h('button', { class: 'primary', 'data-act': 'schedNewHour', onclick: () => add('hour') }, '時間刻みの工程表を作る'),
        h('button', { 'data-act': 'schedNewDay', onclick: () => add('day') }, '1日刻みの工程表を作る'))));
    return;
  }
  ctx.ui.schedId = s.id;
  function add(unit, from) {
    const n = from ? { ...clone(from), id: uid(), name: `${from.name}（写し）`, created: today(), updated: today() } : newSchedule(site.schedules.length ? `工程表${site.schedules.length + 1}` : '工程表', unit);
    if (from) n.tasks.forEach(t => { t.id = uid(); });
    site.schedules.push(n); ctx.ui.schedId = n.id; ctx.save(); ctx.render();
  }
  const touch = () => { s.updated = today(); ctx.save(); };
  const gantt = h('div', { class: 'paper land rp', id: 'gantt' });
  const warn = h('div', { class: 'warns' });
  const drawGantt = () => {
    gantt.innerHTML = ganttTable(s);
    const w = scheduleWarnings(s);
    clear(warn).append(...w.map(x => h('div', { class: 'warnline' }, '⚠ ' + x)));
  };
  // 始まりは 0〜23 時、終わりは「始まりの次の時刻」〜24 時だけを選べる（終わりが始まり以前にならないように）
  if (!(s.hourFrom >= 0 && s.hourFrom <= 23)) s.hourFrom = 9;
  if (!(s.hourTo > s.hourFrom && s.hourTo <= 24)) s.hourTo = Math.min(24, Math.max(s.hourFrom + 1, 18));
  const hourOpt = (v, on, lo, hi) => h('select', { 'aria-label': on, onchange: e => { s[on === '表示を始める時刻' ? 'hourFrom' : 'hourTo'] = +e.target.value; if (s.hourTo <= s.hourFrom) s.hourTo = s.hourFrom + 1; touch(); ctx.render(); } },
    Array.from({ length: hi - lo + 1 }, (_, n) => lo + n).map(i => h('option', { value: i, selected: i === v }, `${i}時`)));

  root.append(
    h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '工程表'),
      h('select', { id: 'schedSel', 'aria-label': '工程表を選ぶ', onchange: e => { ctx.ui.schedId = e.target.value; ctx.render(); } }, site.schedules.map(x => h('option', { value: x.id, selected: x.id === s.id }, x.name))),
      h('input', { type: 'text', value: s.name, 'aria-label': '工程表の名前', style: { width: '160px' }, oninput: e => { s.name = e.target.value; touch(); const o = document.querySelector('#schedSel option:checked'); if (o) o.textContent = s.name; } }),
      h('button', { 'data-act': 'schedAdd', onclick: () => add(s.unit) }, '追加'),
      h('button', { 'data-act': 'schedDup', onclick: () => add(s.unit, s) }, '複製'),
      h('button', { class: 'danger', 'data-act': 'schedDel', onclick: async () => { if (await confirmDlg(`工程表「${s.name}」を削除します。`, '削除する', true)) { site.schedules = site.schedules.filter(x => x.id !== s.id); ctx.ui.schedId = null; ctx.save(); ctx.render(); } } }, '削除'),
      h('span', { class: 'cap' }, '刻み'),
      h('select', { id: 'schedUnit', 'aria-label': '刻み', onchange: e => { s.unit = e.target.value; touch(); ctx.render(); } },
        h('option', { value: 'hour', selected: s.unit === 'hour' }, '時間（短い工事）'), h('option', { value: 'day', selected: s.unit === 'day' }, '1日（長い工事）')),
      s.unit === 'hour' ? [h('span', { class: 'cap' }, '時間帯'), hourOpt(s.hourFrom, '表示を始める時刻', 0, 23), '〜', hourOpt(s.hourTo, '表示を終える時刻', s.hourFrom + 1, 24)] : null,
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'schedImport', onclick: () => importTable({ title: '工程表の取り込み', targets: TASK_TARGETS, note: '開始・終了の列に日時（12/26 9:00 など）が入っていれば、日付と時刻の両方を読みます。作業内容だけの行は、区分の見出しとして読みます。', countOf: recs => importTasks(newSchedule(), recs, 'replace'), onDone: (recs, mode) => { const n = importTasks(s, recs, mode); ctx.save(); ctx.render(); toast(`${n} 件の作業を取り込みました。`); } }) }, '取り込み（Excel・CSV）'),
      h('button', { 'data-act': 'schedXlsx', onclick: () => ctx.xlsx(scheduleFileName(site, s), scheduleWorkbook(site, s)) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'schedPrint', onclick: () => preview('工程表', scheduleHtml(site, s), { landscape: true, buttons: [{ label: 'Excel', onClick: () => ctx.xlsx(scheduleFileName(site, s), scheduleWorkbook(site, s)) }] }) }, '印刷・PDF')),
    h('section', { class: 'card' }, h('h3', {}, '作業'),
      tableEdit({
        cols: s.unit === 'hour' ? TASK_COLS : TASK_COLS.filter(c => c.k !== 'st' && c.k !== 'et'), rows: s.tasks,
        onChange: () => { touch(); drawGantt(); },
        newRow: () => { const last = s.tasks[s.tasks.length - 1]; return newTask({ kubun: last?.kubun || '', sd: last?.ed || last?.sd || site.info.from || '', st: last?.et || '', ed: last?.ed || last?.sd || site.info.from || '' }); },
        addLabel: '作業を追加', empty: '作業はまだありません。「作業を追加」か「取り込み」で入れてください。'
      }), warn),
    h('section', { class: 'card' }, h('h3', {}, '工程（ガント）'), h('div', { class: 'scroll' }, gantt)),
    h('section', { class: 'card' }, h('h3', {}, '備考欄（客先へのお願い・注意）'),
      tableEdit({ cols: [{ k: 'text', label: '備考', w: 600 }], rows: noteRows(s), onChange: () => { s.notes = noteRows(s).map(r => r.text); touch(); }, newRow: () => ({ text: '' }), addLabel: '備考を追加', empty: '備考はありません。' })),
    h('section', { class: 'card' }, h('h3', {}, '入場人数・車両台数（日別）'),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'crewFill', onclick: () => { const have = new Set(s.crew.map(c => c.date)); for (const d of scheduleDays(s)) if (!have.has(d)) s.crew.push({ date: d, people: '', cars: '', memo: '' }); s.crew.sort((a, b) => (a.date || '').localeCompare(b.date || '')); touch(); ctx.render(); } }, '工程の日付を入れる')),
      tableEdit({ cols: [{ k: 'date', label: '日付', type: 'date', w: 140 }, { k: 'people', label: '入場人数', w: 90, ph: '未定は「要確認」' }, { k: 'cars', label: '車両台数', w: 90 }, { k: 'memo', label: '備考', w: 300 }], rows: s.crew, onChange: () => { touch(); drawGantt(); }, newRow: () => ({ date: '', people: '', cars: '', memo: '' }), addLabel: '日を追加', empty: '入場人数はまだありません。' })));
  drawGantt();
}

// 備考は文字の配列で持つ。表で編集するために、行の形（{text}）を工程表に付けておく
const noteCache = new WeakMap();
function noteRows(s) {
  if (!noteCache.has(s)) noteCache.set(s, (s.notes || []).map(text => ({ text })));
  return noteCache.get(s);
}
