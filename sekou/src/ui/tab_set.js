// 設定：画面の見た目、はじめに開く画面、報告メール。選ぶと、すぐ替わる
import { h, field, toast } from './ui.js';
import { PREFS, stdOf } from '../core/prefs.js';
import { prefs, setPrefs } from './theme.js';

const change = part => { if (!setPrefs(part)) toast('画面に反映しましたが、このブラウザは設定を覚えられません（閉じると、元に戻ります）。', 'err'); };
const row = k => {
  const d = PREFS.find(x => x.k === k), now = prefs()[k];
  return h('fieldset', { class: 'optrow' }, h('legend', {}, d.label),
    h('div', { class: 'opts' }, d.opts.map(([v, label, color]) => h('label', { class: 'opt' },
      h('input', { type: 'radio', name: k, value: v, checked: v === now, onchange: () => change({ [k]: v }) }),
      h('span', {}, color ? h('i', { style: { background: color } }) : null, label)))),
    d.note ? h('p', { class: 'cap' }, d.note) : null);
};
const card = (title, ...kids) => h('section', { class: 'card' }, h('h3', {}, title), kids);

export function render(root, ctx) {
  const mail = { sender: ctx.store.sender || '', long: ctx.store.mailLong === 'paste' ? 'paste' : 'eml' };
  root.append(h('div', { class: 'set' },
    card('画面の見た目', ['theme', 'tone', 'bg', 'size', 'motion'].map(row)),
    card('開いたとき', row('start')),
    card('報告メール',
      h('div', { class: 'form' },
        field({ k: 'sender', label: '送信者', ph: '空なら、現場情報の当社担当' }, mail, () => { ctx.store.sender = mail.sender.trim(); ctx.saveApp(); }),
        field({ k: 'long', label: '本文が長いとき', type: 'select', opts: [['eml', '下書きファイルで開く（本文も入る）'], ['paste', '宛先と件名だけ開く（本文は貼り付け）']] }, mail, () => { ctx.store.mailLong = mail.long; ctx.saveApp(); })),
      row('ask')),
    card('設定の保存', h('div', { class: 'bar' },
      h('button', { 'data-act': 'prefsReset', onclick: () => { change(Object.fromEntries(PREFS.map(d => [d.k, stdOf(d)]))); ctx.render(); toast('設定を標準に戻しました（報告メールの送信者と「本文が長いとき」は、そのままです）。'); } }, '標準に戻す'),
      h('span', { class: 'cap' }, '設定は、このブラウザだけに覚えます。印刷・PDF・Excel の見た目は、変わりません。')))));
}
