// TODO（課題管理表）：入力、絞り込み、取り込み、出力
import { h, once, tableEdit, toast, preview, download } from './ui.js';
import { burst } from './micro.js';
import { setNum } from './num.js';
import { importTable } from './importer.js';
import { TODO_COLS, TODO_TARGETS, newTodo, isOverdue, matchTodo, filterTodos, todoStats, importTodos, compareTodos } from '../core/todo.js';
import { TODO_STATUS, TODO_BUNRUI, siteLabel } from '../core/model.js';
import { todoHtml } from '../core/report.js';
import { todoXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { toCSV } from '../core/table.js';
import { today, safeName } from '../core/util.js';

const W = { no: 56, date: 132, place: 100, bunrui: 110, kihyo: 90, content: 280, tanto: 90, due: 132, joukyo: 220, status: 96, done: 132, memo: 160 };
const COLS = TODO_COLS.map(c => ({
  ...c, w: W[c.k],
  type: c.k === 'status' ? 'select' : c.k === 'bunrui' ? 'select' : c.k === 'no' ? 'number' : c.k === 'content' || c.k === 'joukyo' ? 'area' : c.type || 'text',
  opts: c.k === 'status' ? TODO_STATUS : c.k === 'bunrui' ? ['', ...TODO_BUNRUI] : undefined
}));

export function render(root, ctx) {
  const site = ctx.site;
  const f = ctx.ui.todoFilter = ctx.ui.todoFilter || { status: 'open', tanto: '', text: '' };
  const stats = h('span', { class: 'cap', id: 'todoStats' });
  const drawStats = () => { const s = todoStats(site.todos, today()); setNum(stats, `全 ${s.total} 件　未完了 ${s.open} 件　期限切れ ${s.overdue} 件　完了 ${s.done} 件`); };
  const shown = () => filterTodos(site.todos, f);
  const name = ext => `課題管理表_${safeName(siteLabel(site))}_${today().replace(/-/g, '')}.${ext}`;
  const tantoList = () => [...new Set(site.todos.map(t => t.tanto).filter(Boolean))];
  if (f.tanto && !tantoList().includes(f.tanto)) f.tanto = ''; // 一覧から無くなった対応者で、絞り込んだままにしない
  // 対応者の絞り込みの一覧：表で対応者を入れた・直したら、その場で作り直す（いま絞り込んでいる対応者は、選んだままにする）
  const tantoSel = h('select', { 'aria-label': '対応者で絞り込む', onchange: e => { f.tanto = e.target.value; table.redraw(); } });
  let tantoKey = null;
  const drawTantos = () => {
    const list = tantoList(); if (f.tanto && !list.includes(f.tanto)) list.push(f.tanto);
    const key = list.join('\u0000');
    if (key === tantoKey) return;
    tantoKey = key;
    tantoSel.replaceChildren(h('option', { value: '' }, '対応者：全員'), ...list.map(t => h('option', { value: t, selected: f.tanto === t }, t)));
    tantoSel.value = f.tanto;
  };
  const wasDone = new WeakMap(site.todos.map(t => [t, t.status === '完了']));
  const table = tableEdit({
    cols: COLS, rows: site.todos,
    filter: t => matchTodo(t, f),
    rowClass: t => t.status === '完了' ? 'done' : isOverdue(t, today()) ? 'overdue' : '',
    onChange: () => {
      // 状態を「完了」に変えたときだけ、完了日に今日を入れて、欄にも出す（完了日を消したあとに、勝手に戻さない）
      let filled = false, fin = false;
      for (const t of site.todos) {
        const now = t.status === '完了';
        if (now && !wasDone.get(t)) fin = true;
        if (now && !wasDone.get(t) && !t.done) { t.done = today(); filled = true; }
        if (!now && wasDone.get(t) && t.done) { t.done = ''; filled = true; }   // 完了から戻したとき：前の完了日は残さない（もう一度完了にした日が入るように）
        wasDone.set(t, now);
      }
      ctx.save(); drawStats(); drawTantos();
      if (fin) burst(document.activeElement?.closest('td'));   // 描き直す前に、その場所で
      if (filled) table.redraw();
    },
    newRow: () => newTodo(site.todos, { date: today(), kihyo: site.info.tanto || '' }),
    addLabel: 'TODO を追加', empty: 'TODO はまだありません。「TODO を追加」か「取り込み」で入れてください。'
  });
  root.append(
    h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '表示'),
      h('select', { id: 'todoStatus', 'aria-label': '状態で絞り込む', onchange: e => { f.status = e.target.value; table.redraw(); } },
        [['open', '未完了だけ'], ['', 'すべて'], ...TODO_STATUS.map(s => [s, s])].map(([v, l]) => h('option', { value: v, selected: f.status === v }, l))),
      tantoSel,
      h('input', { type: 'search', placeholder: '言葉で探す', 'aria-label': '言葉で探す', value: f.text, oninput: e => { f.text = e.target.value; table.redraw(); } }),
      stats,
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'todoImport', onclick: () => importTable({ title: 'TODO の取り込み', targets: TODO_TARGETS, countOf: recs => importTodos({ todos: [] }, recs, 'replace'), have: site.todos.length, compare: recs => compareTodos(site, recs), onDone: (recs, mode) => { const n = importTodos(site, recs, mode); f.status = ''; ctx.save(); ctx.render(); toast(n || mode !== 'new' ? `${n} 件の TODO を取り込みました。` : 'いまの一覧に無い TODO は、ありませんでした（足していません）。'); } }) }, '取り込み（Excel・CSV）'),
      h('button', { 'data-act': 'todoCsv', onclick: () => download(name('csv'), toCSV([TODO_COLS.map(c => c.label), ...shown().map(t => TODO_COLS.map(c => t[c.k] ?? ''))]), 'text/csv') }, 'CSV'),
      h('button', { 'data-act': 'todoXlsx', onclick: once(async () => ctx.xlsx(name('xlsx'), await reportWorkbook(todoXl(site, shown())))) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'todoPrint', onclick: () => preview('課題管理表（TODO）', todoHtml(site, shown()), { landscape: true }) }, '印刷・PDF')),
    h('p', { class: 'cap' }, '出力（CSV・Excel・印刷）は、いま表示している行だけを出します。期限切れは赤、完了は灰色で表示します。'),
    h('section', { class: 'card' }, table));
  drawStats(); drawTantos();
}
