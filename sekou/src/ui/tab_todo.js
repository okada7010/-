// TODO（課題管理表）：入力、絞り込み、取り込み、出力
import { h, once, tableEdit, toast, preview, download, narrow, foldBar, cardsOn, cardSwitch } from './ui.js';
import { burst } from './micro.js';
import { setNum } from './num.js';
import { importTable } from './importer.js';
import { TODO_COLS, TODO_TARGETS, newTodo, isOverdue, matchTodo, filterTodos, todoStats, importTodos, compareTodos } from '../core/todo.js';
import { TODO_STATUS, TODO_BUNRUI, siteLabel } from '../core/model.js';
import { todoHtml } from '../core/report.js';
import { todoXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { toCSV } from '../core/table.js';
import { today, safeName, fmtMD, youbi, dayDiff } from '../core/util.js';

const W = { no: 44, date: 116, place: 78, bunrui: 92, kihyo: 78, content: 190, tanto: 78, due: 116, joukyo: 150, status: 84, done: 116, memo: 120 };
const FOLD = ['date', 'kihyo', 'done', 'memo'];   // 画面の幅が足りないときは、たたんでおく列
const COLS = TODO_COLS.map(c => ({
  ...c, w: W[c.k], fold: FOLD.includes(c.k), gcls: c.k === 'content' ? 'g1' : c.k === 'joukyo' ? 'g2' : '',
  type: c.k === 'status' ? 'select' : c.k === 'bunrui' ? 'select' : c.k === 'no' ? 'number' : c.k === 'content' || c.k === 'joukyo' ? 'area' : c.type || 'text',
  opts: c.k === 'status' ? TODO_STATUS : c.k === 'bunrui' ? ['', ...TODO_BUNRUI] : undefined
}));

// カードを押したときの欄の順：よく書くものから
const CARD_COLS = ['content', 'joukyo', 'status', 'due', 'tanto', 'place', 'bunrui', 'kihyo', 'date', 'done', 'memo', 'no'].map(k => COLS.find(c => c.k === k));
// スマホのカード：内容と、場所・対応者・期限
function face(t) {
  const now = today(), late = isOverdue(t, now), day = t.due === now && t.status !== '完了';
  return [h('b', { class: 'nm' }, t.content || '（内容なし）'),
    h('small', {}, [t.place, t.tanto, t.due ? `期限 ${fmtMD(t.due)}（${youbi(t.due)}）` : '期限なし'].filter(Boolean).join('　')),
    t.joukyo ? h('small', { class: 'say' }, t.joukyo) : null,
    h('span', { class: `tag ${late ? 'g-late' : day ? 'g-run' : t.status === '完了' ? 'g-done' : 'g-yet'}` }, late ? `期限切れ ${dayDiff(t.due, now)}日` : day ? '今日まで' : t.status)];
}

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
  // カードの左の丸：押すと完了。間違えて押したときのために、知らせから戻せるようにする
  const lead = (t, redraw) => h('input', { type: 'checkbox', 'aria-label': `${t.content || 'TODO'} を完了にする`, checked: t.status === '完了', onchange: e => {
    const was = [t.status, t.done], set = (s, d) => { t.status = s; t.done = d; wasDone.set(t, s === '完了'); ctx.save(); drawStats(); redraw(); };
    if (!e.target.checked) { set('未着手', ''); return; }
    burst(e.target); set('完了', t.done || today());
    toast('完了にしました。', '', { label: '元に戻す', onClick: () => {
      const x = ctx.site?.todos.find(x => x.id === t.id);   // そのあいだに、画面や現場が替わっていることがある
      if (x) { [x.status, x.done] = was; ctx.save(); ctx.render(); }
    } });
  } });
  const table = tableEdit({
    cols: COLS, rows: site.todos, card: { face, lead, title: t => t.content, cols: CARD_COLS },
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
      if (fin) burst(document.activeElement?.closest('td, .fld'));   // 描き直す前に、その場所で
      if (filled) table.redraw();
    },
    newRow: () => newTodo(site.todos, { date: today(), kihyo: site.info.tanto || '' }),
    addLabel: 'TODO を追加', empty: 'TODO はまだありません。「TODO を追加」か「取り込み」で入れてください。'
  });
  const find = h('input', { type: 'search', placeholder: '言葉で探す', 'aria-label': '言葉で探す', value: f.text, oninput: e => { f.text = e.target.value; table.redraw(); } });
  const note = h('p', { class: 'cap' }, '出力（CSV・Excel・印刷）は、いま表示している行だけを出します。期限切れは赤、完了は灰色で表示します。');
  root.append(...[
    foldBar(h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '表示'),
      h('select', { id: 'todoStatus', 'aria-label': '状態で絞り込む', onchange: e => { f.status = e.target.value; table.redraw(); } },
        [['open', '未完了だけ'], ['', 'すべて'], ...TODO_STATUS.map(s => [s, s])].map(([v, l]) => h('option', { value: v, selected: f.status === v }, l))),
      tantoSel,
      find,
      stats,
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'todoImport', onclick: () => importTable({ title: 'TODO の取り込み', targets: TODO_TARGETS, countOf: recs => importTodos({ todos: [] }, recs, 'replace'), have: site.todos.length, compare: recs => compareTodos(site, recs), onDone: (recs, mode) => { const n = importTodos(site, recs, mode); f.status = ''; ctx.save(); ctx.render(); toast(n || mode !== 'new' ? `${n} 件の TODO を取り込みました。` : 'いまの一覧に無い TODO は、ありませんでした（足していません）。'); } }) }, '取り込み（Excel・CSV）'),
      h('button', { 'data-act': 'todoCsv', onclick: () => download(name('csv'), toCSV([TODO_COLS.map(c => c.label), ...shown().map(t => TODO_COLS.map(c => t[c.k] ?? ''))]), 'text/csv') }, 'CSV'),
      h('button', { 'data-act': 'todoXlsx', onclick: once(async () => ctx.xlsx(name('xlsx'), await reportWorkbook(todoXl(site, shown())))) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'todoPrint', onclick: () => preview('課題管理表（TODO）', todoHtml(site, shown()), { landscape: true }) }, '印刷・PDF')), { '#todoStatus': '', '[aria-label="対応者で絞り込む"]': '', '[data-act=todoPrint]': '印刷' }, { name: 'TODO の操作', extra: [note], drop: ':scope > .cap:not(#todoStats), input[type=search]' }),
    narrow.matches ? h('div', { class: 'bar find' }, find, stats) : note,
    h('section', { class: `card tcard${ctx.ui.todoMore ? ' all' : ''}` }, h('div', { class: 'h3sub' },
      cardsOn() ? null : h('button', { 'data-act': 'todoMore', 'aria-pressed': ctx.ui.todoMore ? 'true' : 'false', onclick: () => { ctx.ui.todoMore = !ctx.ui.todoMore; ctx.render(); } }, ctx.ui.todoMore ? '起票・完了日・備考の列を隠す' : '起票・完了日・備考の列も出す'), cardSwitch(ctx.render)), table)].filter(Boolean));
  drawStats(); drawTantos();
}
