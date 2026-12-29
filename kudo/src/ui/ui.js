// 画面の部品（施工管理資料ツールの ui.js から、使う分だけにしたもの）
import { leave } from './motion.js';

function add(el, kids) { for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k); }
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (['checked', 'disabled', 'selected', 'hidden', 'value'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
export const clear = el => { el.replaceChildren(); return el; };

const options = (def, value) => def.opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o || '選ぶ']; return h('option', { value: v, selected: v === value }, t); });
// 全角の数字・カンマも、そのまま入れられるようにする
const toNum = s => { const t = s.normalize('NFKC').replace(/,/g, '').trim(); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : t; };
// 入力の欄。text：文字の欄（ほかは数字）
export function control(def, value, onInput, attrs = {}) {
  const base = { 'aria-label': def.label, ...attrs };
  if (def.type === 'select') return h('select', { ...base, onchange: e => onInput(e.target.value) }, options(def, value));
  if (def.type === 'area') return h('textarea', { ...base, rows: 3, value, oninput: e => onInput(e.target.value) });
  if (def.type === 'date') return h('input', { ...base, type: 'date', value, oninput: e => onInput(e.target.value) });
  if (def.text) return h('input', { ...base, type: 'text', value, oninput: e => onInput(e.target.value) });
  return h('input', { ...base, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(value ?? ''), oninput: e => onInput(toNum(e.target.value)) });
}

export function dialog({ title, body, buttons }) {
  const prev = document.activeElement;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); prev?.focus?.(); };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Tab') {   // 後ろの画面へ、フォーカスを出さない
      const f = [...wrap.querySelectorAll('button, input')], i = f.indexOf(document.activeElement);
      e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  };
  const foot = h('div', { class: 'foot' }, buttons.map(b => h('button', { class: b.primary ? 'primary' : b.danger ? 'danger' : '', onclick: () => { close(); b.onClick?.(); } }, b.label)));
  const wrap = h('div', { class: 'modal' }, h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'head' }, h('b', {}, title), h('button', { class: 'x', 'aria-label': '閉じる', onclick: close }, '×')), h('div', { class: 'body' }, body), foot));
  document.body.append(wrap);
  document.addEventListener('keydown', onKey, true);
  foot.querySelector('button').focus();
}

export function toast(msg, kind, action) {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: 'toast' + (kind === 'err' ? ' err' : ''), style: action ? 'pointer-events:auto' : null }, msg, action ? h('button', { style: 'margin-left:12px;color:#17202e;background:#fff', onclick: () => { t.remove(); action.onClick(); } }, action.label) : null);
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => leave(t), kind === 'err' || action ? 8000 : 3500);
}

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const pickFile = accept => new Promise(res => {
  const inp = h('input', { type: 'file', accept, style: 'display:none' });
  inp.addEventListener('change', () => { res(inp.files[0]); inp.remove(); });
  inp.addEventListener('cancel', () => { res(null); inp.remove(); });
  document.body.append(inp); inp.click();
});

// 印刷・PDF。name：「PDF に保存」のファイル名（印刷のあいだだけ、ページの題にする）
export function printHtml(html, name) {
  let area = document.getElementById('printArea');
  if (!area) { area = h('div', { id: 'printArea' }); document.body.append(area); document.head.append(h('style', {}, '@page { size: A4 portrait; margin: 10mm; }')); }
  area.innerHTML = html;
  const title = document.title;
  document.title = name;
  addEventListener('afterprint', () => { document.title = title; }, { once: true });
  window.print();
}
