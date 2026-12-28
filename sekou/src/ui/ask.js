// Claude に頼む画面：①頼む文をコピーして Claude に貼る ②答えを貼り付けて読み取る。このツールからは何も送らない
import { h, dialog, toast } from './ui.js';
import { fmtDate } from '../core/util.js';
import { hkDraftRows, hkApplyDraft } from '../core/houkoku_draft.js';

const CLAUDE = 'https://claude.ai/new';

// 「頼む文をコピー」「Claude を開く」と、頼む文の中身。make()：コピーする直前に文を作る（まだ作れないときは、理由を throw する）
export function copyPart(ctx, id, make) {
  const see = h('textarea', { class: 'hkmemo', id: `${id}Prompt`, rows: 10, readonly: true, 'aria-label': 'Claude に頼む文' });
  const more = h('details', { ontoggle: () => { if (more.open) try { see.value = make(); } catch (e) { see.value = e.message; } } }, h('summary', {}, '頼む文の中身を見る'), see);
  const el = h('div', {}, h('div', { class: 'bar' },
    h('button', { 'data-act': `${id}Copy`, class: 'primary', onclick: async () => {
      try { see.value = make(); } catch (e) { toast(e.message, 'err'); return; }
      if (await ctx.copy(see.value)) toast('頼む文をコピーしました。Claude に貼り付けて送ってください。');
      else { more.open = true; see.focus(); see.select(); toast('コピーできませんでした。下の文を選んで、コピーしてください。', 'err'); }
    } }, '頼む文をコピー'),
    h('a', { class: 'btn', href: CLAUDE, target: '_blank', rel: 'noopener noreferrer' }, 'Claude を開く')), more);
  el.refresh = () => { if (more.open) see.value = make(); };
  return el;
}

// prompt(メモ)：頼む文　read(貼った文, 閉じる)：読み取って次へ進む
export function askDlg(ctx, { title, lead, ph, prompt, read }) {
  const memo = h('textarea', { id: 'askMemo', rows: 4, 'aria-label': 'メモ（分かっていること・希望）', placeholder: ph, oninput: () => part.refresh() });
  const part = copyPart(ctx, 'ask', () => prompt(memo.value));
  const ta = h('textarea', { class: 'hkmemo', id: 'askText', rows: 9, 'aria-label': 'Claude の答え', placeholder: 'ここに、Claude の答えを貼り付けます。' });
  const dlg = dialog({
    title, wide: true,
    body: h('div', { class: 'inbox' },
      h('h4', {}, '1. Claude に頼む'), h('p', { class: 'msg' }, lead),
      h('label', { class: 'cap', for: 'askMemo' }, 'メモ（書き足してほしいこと・書き方の希望。空でもよい）'), memo, part,
      h('p', { class: 'cap' }, '頼む文には、客先名・作業者名などが入ります。会社の Claude に貼り付けてください。このツールから、Claude へ自動で送られるものはありません。'),
      h('h4', {}, '2. 答えを貼り付ける'), ta),
    buttons: [{ label: 'やめる' }, { label: '読み取る', primary: true, onClick: () => {
      if (!ta.value.trim()) { toast('Claude の答えを、貼り付けてください。', 'err'); return false; }
      return read(ta.value, () => dlg.close()) === true;                              // 入れるまで、貼った文は残す
    } }]
  });
}

// 下書きの一覧（今の内容と並べて見せる）。チェックした項目にだけ入れる。
//   fields：項目の並び　target：入れる先　none：入れるものが無いときの知らせ　rewrite：文の欄（area）は、書いてあってもはじめからチェックを付ける
export function draftDlg(ctx, { fields, target, values, notes = [], title, none, rewrite, done }) {
  const rows = hkDraftRows(fields, target, values);
  if (!rows.length) { const any = Object.keys(values).length; toast(any ? '入れられる下書きは、今の内容と同じでした。' : none, any ? '' : 'err'); return; }
  const on = new Set(rows.filter(r => r.on || (rewrite && r.type === 'area')).map(r => r.k));
  const show = r => v => (r.type === 'date' ? fmtDate(v) : v) || '（空欄）';
  const all = h('input', { type: 'checkbox', 'aria-label': 'すべての項目', checked: on.size === rows.length, onchange: e => { rows.forEach(r => (e.target.checked ? on.add(r.k) : on.delete(r.k))); body.querySelectorAll('tbody input[type=checkbox]').forEach(c => { c.checked = e.target.checked; }); } });
  const body = h('div', {},
    h('p', { class: 'msg' }, rewrite ? 'チェックの付いた項目を、答えの内容に置き換えます。今の内容と見比べて、置き換えない項目はチェックを外してください。'
      : '入れる項目に、チェックを付けてください。はじめは、まだ何も入っていない項目だけに付けてあります（入っている項目は、チェックを付けると置き換わります）。'),
    notes.length ? h('ul', { class: 'msg' }, notes.map(n => h('li', {}, n))) : null,
    h('table', { class: 'edit view hkd', id: 'hkDraftList' },
      h('thead', {}, h('tr', {}, h('th', {}, all), h('th', {}, '項目'), h('th', {}, '今の内容'), h('th', {}, rewrite ? '答え' : '下書き'))),
      h('tbody', {}, rows.map(r => h('tr', { 'data-k': r.k },
        h('td', { class: 'ck' }, h('input', { type: 'checkbox', 'aria-label': `${r.label} に下書きを入れる`, checked: on.has(r.k), onchange: e => { e.target.checked ? on.add(r.k) : on.delete(r.k); all.checked = on.size === rows.length; } })),
        h('td', { class: 'nm' }, r.label), h('td', { class: 'now' }, show(r)(r.cur)), h('td', {}, show(r)(r.next)))))),
    h('p', { class: 'cap' }, rewrite ? 'Claude の文には、間違いが混じることがあります。していない作業・確かめていない結果が書かれていないか、必ず確かめてください。'
      : '書いていないこと（原因・型式・数量・時刻・試運転をしたか）は、下書きにも入れません。入れたあと、画面で確かめて直してください。'));
  dialog({
    title, wide: true, body,
    buttons: [{ label: 'やめる' }, {
      label: 'チェックした項目に入れる', primary: true, onClick: () => {
        if (!on.size) { toast('入れる項目に、チェックを付けてください。', 'err'); return false; }
        const n = hkApplyDraft(target, values, rows.map(r => r.k).filter(k => on.has(k)));
        ctx.save(); toast(`${n} 項目に、${rewrite ? '答え' : '下書き'}を入れました。`); done();
      }
    }]
  });
}
