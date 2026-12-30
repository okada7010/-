// 台帳・体系図・名簿など、国の様式の入力画面：区分ごとの見出し、会社・作業員は1件ずつ開いて書く
import { h, clear, formGrid, tableEdit, confirmDlg } from './ui.js';

const S = v => String(v ?? '').trim();
const blankOf = (f, prev) => Object.fromEntries(f.fields.map(x => [x.k, x.k === 'jisu' ? S(prev?.jisu) || '1' : '']));

// 並んだ項目：下請負人・作業員など。見出しを押すと開く（中の欄は、開いたときに作る）
function listPart(ctx, f, b, save) {
  b[f.k] = Array.isArray(b[f.k]) ? b[f.k] : [];
  const rows = b[f.k], box = h('div', { class: 'cards', 'data-list': f.k }), open = new Set(rows.length === 1 ? [rows[0]] : []);
  const name = r => `${r.jisu ? `${r.jisu}次　` : ''}${S(r.name) || '（名前なし）'}${S(r.koji || r.shoku) ? `　${S(r.koji || r.shoku).split('\n')[0]}` : ''}`;
  const draw = () => clear(box).append(...rows.map((r, n) => {
    const title = h('span', { class: 'ttl' }), body = h('div', {}), say = () => { title.textContent = `${n + 1}. ${name(r)}`; };
    const fill = () => { if (!body.firstChild) body.append(formGrid(f.fields.map(x => (x.type === 'area' ? { ...x, rows: 2 } : x)), r, () => { say(); save(); })); };
    const move = m => { [rows[n], rows[m]] = [rows[m], rows[n]]; save(); draw(); };
    say(); if (open.has(r)) fill();
    const card = h('details', { open: open.has(r), ontoggle: e => { if (e.target.open) { open.add(r); fill(); } else open.delete(r); } }, h('summary', {}, title), body,
      h('div', { class: 'bar' },
        h('button', { type: 'button', disabled: n === 0, 'aria-label': `${n + 1}件目を上へ`, onclick: () => move(n - 1) }, '↑ 上へ'),
        h('button', { type: 'button', disabled: n === rows.length - 1, 'aria-label': `${n + 1}件目を下へ`, onclick: () => move(n + 1) }, '↓ 下へ'),
        h('button', { type: 'button', class: 'danger', 'data-act': 'cardDel', onclick: async () => { if (!f.fields.some(x => x.k !== 'jisu' && S(r[x.k])) || await confirmDlg(`${n + 1}件目「${name(r)}」を削除しますか？`, '削除する', true)) { ctx.step(); rows.splice(n, 1); save(); draw(); } } }, '削除')));
    return card;
  }), h('div', { class: 'bar' }, h('button', { type: 'button', 'data-act': 'cardAdd', 'data-k': f.k, onclick: () => { const r = blankOf(f, rows.at(-1)); rows.push(r); open.clear(); open.add(r); save(); draw(); box.querySelector('details[open] input')?.focus(); } }, f.add || '追加'), h('span', { class: 'cap' }, `${rows.length} 件`)));
  draw();
  return box;
}

// 型の項目の並びのまま、画面にする（sec：見出し）
export function fieldsPart(ctx, fields, b, save) {
  const out = []; let run = [];
  const flush = () => { if (run.length) out.push(formGrid(run, b, save)); run = []; };
  for (const f of fields) {
    if (f.sec) { flush(); out.push(h('h4', {}, f.sec)); }
    if (f.type === 'list') { flush(); out.push(h('h4', {}, f.label), listPart(ctx, f, b, save)); }
    else if (f.type === 'table') {
      flush(); b[f.k] = Array.isArray(b[f.k]) ? b[f.k] : [];
      out.push(h('h4', {}, f.label), tableEdit({ cols: f.cols, rows: b[f.k], onChange: save, newRow: () => Object.fromEntries(f.cols.map(c => [c.k, ''])), addLabel: '行を追加' }));
    } else run.push(f.type === 'area' ? { ...f, rows: 3 } : f);
  }
  flush();
  return out;
}

// 渡す前の確認。make()：[{ lv, text }]
export function checkPart(make) {
  const box = h('div', { class: 'hkcheck', id: 'docCheck' }), MARK = { err: '未記入', warn: '確認', info: 'お知らせ' }; let t = 0;
  const draw = () => { const list = make(); box.hidden = !list.length; clear(box).append(h('h4', {}, '渡す前の確認'), h('ul', {}, list.map(x => h('li', { class: x.lv }, h('span', { class: 'mk' }, MARK[x.lv]), x.text)))); };
  draw();
  return { box, draw: () => { clearTimeout(t); t = setTimeout(draw, 300); } };
}
