// 施工資料の読み込み：①Excel・CSV をそのまま読む ②読めない様式は、Claude に形を変えてもらって貼り付ける。どちらも、一覧で確かめてから入れる
import { h, clear, dialog, toast, pickFiles, control } from './ui.js';
import { TEMPLATES, newBody, migrateBody } from '../core/templates.js';
import { readDocSheets, docAskPrompt, readDocAnswer, docReadRows, mergeRead, shortLabels } from '../core/docread.js';
import { readTableFile } from './importer.js';
import { askDlg } from './ask.js';

const ACCEPT = '.xlsx,.xlsm,.xls,.csv';
const nameOf = tpl => TEMPLATES[tpl]?.name || '';
const PRIVATE = ['meibo'];                                                          // 生年月日などの個人情報が入る様式
const keepDefault = ['taiseichk', 'keiji'];                                          // 決まり文句が様式の一部のもの

// 新しい資料の、空の本文（ファイルに無い項目に、現場情報の内容を混ぜない）
export function emptyBody(tpl, site) {
  const b = newBody(tpl, site, {});
  if (!keepDefault.includes(tpl)) for (const f of TEMPLATES[tpl].fields) b[f.k] = f.type === 'table' || f.type === 'list' ? [] : f.k === 'keishiki' ? b[f.k] : '';
  return b;
}

// 読み取った内容の一覧。チェックした項目を入れる
function confirmRead(ctx, { tpl, cur, values, notes, all, from, isNew, done }) {
  const rows = docReadRows(tpl, cur, values, all);
  if (!rows.length) { toast(Object.keys(values).length ? '読み取った内容は、今の内容と同じでした。' : `「${from}」から、読み取れる項目がありませんでした。「Claude に頼む」を使ってください。`, Object.keys(values).length ? '' : 'err'); return; }
  const on = new Set(rows.filter(r => r.on).map(r => r.k)), got = new Set(rows.map(r => r.k));
  const lack = TEMPLATES[tpl].fields.filter(f => f.k !== 'photos' && !got.has(f.k) && !Object.hasOwn(values, f.k)).map(f => shortLabels(tpl)[f.k]);
  const all1 = h('input', { type: 'checkbox', 'aria-label': 'すべての項目', checked: on.size === rows.length, onchange: e => { rows.forEach(r => on[e.target.checked ? 'add' : 'delete'](r.k)); body.querySelectorAll('tbody input').forEach(x => { x.checked = e.target.checked; }); } });
  const body = h('div', {},
    h('p', { class: 'msg' }, `「${from}」を、${nameOf(tpl)}として読み取りました。元の資料と見比べて、入れる項目にチェックを付けてください。${isNew ? '' : all ? 'このツールで出した Excel なので、今の内容と違う項目に付けてあります（空欄に変わる項目には、付けていません）。' : 'はじめは、まだ空の項目だけに付けてあります（書いてある項目は、チェックを付けると置き換わります）。'}`),
    notes.length ? h('ul', { class: 'msg' }, notes.map(n => h('li', {}, n))) : null,
    h('div', { class: 'scroll' }, h('table', { class: 'edit view hkd', id: 'docReadList' },
      h('thead', {}, h('tr', {}, h('th', {}, all1), h('th', {}, '項目'), isNew ? null : h('th', {}, '今の内容'), h('th', {}, '読み取った内容'))),
      h('tbody', {}, rows.map(r => h('tr', { 'data-k': r.k },
        h('td', { class: 'ck' }, h('input', { type: 'checkbox', 'aria-label': `${r.label} を入れる`, checked: on.has(r.k), onchange: e => { on[e.target.checked ? 'add' : 'delete'](r.k); all1.checked = on.size === rows.length; } })),
        h('td', { class: 'nm' }, r.label), isNew ? null : h('td', { class: 'now' }, r.cur || '（空欄）'), h('td', { class: 'nx' }, r.next || '（空欄）')))))),
    lack.length ? h('details', { id: 'docReadLack', open: lack.length < 9 }, h('summary', {}, `読み取れなかった項目 ${lack.length} 件（${isNew ? '空欄のまま作ります' : '今のまま変えません'}）`), h('p', { class: 'cap' }, lack.join('、'))) : null);
  dialog({ title: `読み取った内容を確かめる（${nameOf(tpl)}）`, wide: true, body,
    buttons: [{ label: 'やめる' }, { label: isNew ? 'この内容で作る' : 'チェックした項目に入れる', primary: true, onClick: () => {
      if (!on.size) { toast('入れる項目に、チェックを付けてください。', 'err'); return false; }
      done(rows.filter(r => on.has(r.k)).map(r => r.k), values);
    } }] });
}

// 入れる先：d があれば今の資料。無ければ、新しい資料（make(tpl, body) で作る）
function target(ctx, { d, make, after }) {
  return (tpl, values, notes, from, all, close) => {
    const isNew = !d, cur = isNew ? emptyBody(tpl, ctx.site) : d.cur.body;
    values = mergeRead(tpl, cur, values, all);                                       // 下請負人・作業員は名前で突き合わせ、ファイルに無い欄は今の値を残す
    confirmRead(ctx, { tpl, cur, values, notes, all: isNew || all, from, isNew, done: (keys, v) => {
      close?.();
      if (!isNew) ctx.step();
      for (const k of keys) cur[k] = structuredClone(v[k]);
      migrateBody(tpl, cur);
      if (isNew) after(make(tpl, cur)); else { ctx.save(); after(d); }
      toast(`${keys.length} 項目を入れました。元の資料と見比べて、確かめてください。`);
    } });
  };
}

async function readExcel(ctx, to, tpl, onTpl) {
  const [file] = await pickFiles(ACCEPT, false); if (!file) return;
  let sheets; try { sheets = await readTableFile(file); } catch (e) { toast(/\.xls$/i.test(file.name) ? `${e.message}「Claude に頼む」なら、古い形式のままでも頼めます。` : `「${file.name}」を読めませんでした。パスワードが付いていないか、確かめてください。`, 'err'); return; }
  let r; try { r = readDocSheets(sheets, { tpl, fileName: file.name }); } catch (e) { console.error(e); toast(`「${file.name}」は、読み取りの途中で止まりました。「Claude に頼む」を使ってください。`, 'err'); return; }
  if (tpl && r.tpl !== tpl) { onTpl?.(r.tpl); toast(`「${file.name}」は「${nameOf(r.tpl)}」の様式です。${onTpl ? '資料の種類を変えました。もう一度、ファイルを選んでください。' : `「${nameOf(r.tpl)}」の資料を開いて、読み込んでください。`}`, 'err'); return; }
  if (!r.tpl) { toast(`「${file.name}」が、どの資料か見分けられませんでした。「資料の種類」を選んで、もう一度読み込んでください。`, 'err'); return; }
  if (!r.values || !Object.keys(r.values).length) { onTpl?.(r.tpl); toast(`「${file.name}」から、読み取れる項目がありませんでした。「Claude に頼む」を使ってください。`, 'err'); return; }
  to(r.tpl, r.values, r.notes, file.name, r.how === 'own');
  return true;
}

function askClaude(ctx, to, tpl) {
  askDlg(ctx, {
    title: `Claude に、${nameOf(tpl)}の形を変えてもらう`, ph: '例：2枚目のシートは使わない。下請は3社。',
    lead: `会社の様式のファイル（Excel・PDF・写真など）を、Claude に頼む文といっしょに付けて送ってください。返ってきた答えを下に貼ると、このツールの「${nameOf(tpl)}」に入ります。${PRIVATE.includes(tpl) ? '作業員名簿には、生年月日などの個人情報が入っています。先に「Excel・CSV を選ぶ」を試し、Claude に渡す前に、会社の個人情報の決まりを確かめてください。' : ''}`,
    prompt: memo => docAskPrompt(tpl, memo),
    read: (text, close) => {
      const { values, notes } = readDocAnswer(tpl, text);
      if (!values || !Object.keys(values).length) { toast(notes[0] || '読み取れる項目がありませんでした。', 'err'); return; }
      to(tpl, values, [...notes, 'Claude が読み違えることがあります。数字・日付・名前は、元の資料と必ず見比べてください。'], 'Claude の答え', false, close);
    }
  });
}

// 編集の画面から：今の資料に読み込む
export const readInto = (ctx, d, after) => ({ excel: () => readExcel(ctx, target(ctx, { d, after }), d.tpl), ask: () => { const to = target(ctx, { d, after }); askClaude(ctx, to, d.tpl); } });

// 一覧から：様式を読み込んで、新しい資料を作る
export function readNewDlg(ctx, make, after) {
  const v = { tpl: '' }, pick = h('span', {}), dlgs = [], to = target(ctx, { make, after: d => { dlgs.forEach(x => x.close()); after(d); } });
  const draw = () => clear(pick).append(control({ type: 'select', aria: '資料の種類', opts: [['', '自動で見分ける'], ...Object.entries(TEMPLATES).map(([k, t]) => [k, t.name])] }, v.tpl, x => { v.tpl = x; }));
  draw();
  dlgs.push(dialog({ title: '様式を読み込む', body: h('div', { id: 'docReadNew' },
    h('p', { class: 'msg' }, '会社で使っている様式（施工体制台帳・施工体系図・作業員名簿・作業報告書・計画書など）を読み取って、このツールの資料にします。このツールで出した Excel を直したものも、読み戻せます。'),
    h('div', { class: 'form' }, h('label', { class: 'fld' }, h('span', { class: 'cap' }, '資料の種類'), pick)),
    h('h4', {}, '1. Excel をそのまま読む'),
    h('p', { class: 'cap' }, '見出しの文字（「工事名称」「会社名」など）を手がかりに読みます。様式の並びが違っていても、読めた項目だけを入れられます。'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'docReadExcel', onclick: () => readExcel(ctx, to, v.tpl, t => { v.tpl = t; draw(); }) }, 'Excel・CSV を選ぶ')),
    h('h4', {}, '2. うまく読めないとき・PDF や写真のとき'),
    h('p', { class: 'cap' }, 'Claude に、読み込める形へ変えてもらいます（資料の種類を選んでから押してください）。'),
    h('div', { class: 'bar' }, h('button', { 'data-act': 'docReadAsk', onclick: () => { if (!v.tpl) { toast('先に、「資料の種類」を選んでください。', 'err'); return; } askClaude(ctx, to, v.tpl); } }, 'Claude に頼む'))),
    buttons: [{ label: '閉じる' }] }));
}
