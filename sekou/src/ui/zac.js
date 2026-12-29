// ZAC の案件との紐づけ（現場情報の画面）：案件一覧を読んで選ぶ。ZAC へは、つながない・送らない
import { h, dialog, toast, pickFiles } from './ui.js';
import { readTableFile } from './importer.js';
import { copyPart } from './ask.js';
import { noteChange } from '../core/backup.js';
import { siteLabel } from '../core/model.js';
import { fmtDate } from '../core/util.js';
import { readZac, zacText, zacFound, zacOf, zacRows, unlinkZac, refreshZac, searchZac, stageName, zacPrompt, zacUrl } from '../core/zac.js';

const SHOW = 50;                                                                    // 一度に並べる案件の数

// 現場情報の「ZAC の案件」。pick(ctx, 読んだ内容, 閉じる)：入れる項目を選ぶ画面（tab_info）
export function zacCard(ctx, pick) {
  const box = h('section', { class: 'card', id: 'infoZac' });
  box.redraw = () => {
    const site = ctx.site, no = site.info.jobNo.trim(), z = zacOf(site), url = zacUrl(ctx.store.zacUrl);
    const open = (label, primary) => h('button', { 'data-act': 'zacLink', class: primary ? 'primary' : '', onclick: () => zacDlg(ctx, pick) }, label);
    box.replaceChildren(h('h3', {}, 'ZAC の案件'), ...(!no ? [
      h('p', { class: 'msg' }, 'ZAC の案件一覧から選ぶと、JOBNo.・客先名・現場名・工事名称が入り、進捗と受注日などを、ここで見られます。'),
      h('div', { class: 'bar' }, open('ZAC の案件と紐づける', true))
    ] : [
      z ? h('dl', { class: 'zac' }, [['JOBNo.', z.no], ...zacRows(site)].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
        : h('p', { class: 'msg' }, `JOBNo. ${no} の内容は、まだ読んでいません。案件一覧を読むと、進捗と受注日などが出ます。`),
      h('div', { class: 'bar' }, open('案件一覧を読む', !z),
        h('button', { 'data-act': 'zacNo', onclick: async () => toast(await ctx.copy(no) ? `JOBNo. ${no} をコピーしました。${url ? '' : 'ZAC の「JOBNo./案件名」の欄に貼ると、案件が開けます。'}` : 'コピーできませんでした。', '') }, 'JOBNo. をコピー'),
        url ? h('a', { class: 'btn', 'data-act': 'zacOpen', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'ZAC を開く') : null,
        h('button', { 'data-act': 'zacUnlink', onclick: () => { ctx.step(); unlinkZac(site); ctx.save(); ctx.render(); toast('紐づけをはずしました。客先名・工事名称などは、そのままです。'); } }, '紐づけをはずす')),
      z ? h('p', { class: 'cap' }, `${fmtDate(z.at)} に読んだ内容です。ZAC で変わっても、自動では変わりません。`) : null
    ].filter(Boolean)));
  };
  box.redraw();
  return box;
}

// 案件一覧を読む：ファイルか、貼り付け
function zacDlg(ctx, pick) {
  const i = ctx.site.info, v = { words: [i.jobNo, i.kyaku, i.koji].map(x => x.trim()).find(Boolean) || '' };
  const part = copyPart(ctx, 'zac', () => { if (!v.words.trim()) throw new Error('探す言葉を入れてください。'); return zacPrompt({ words: v.words, url: ctx.store.zacUrl }); });
  const ta = h('textarea', { class: 'hkmemo', id: 'zacText', rows: 6, 'aria-label': '貼り付ける一覧', placeholder: 'JOBNo.,案件名,エンドユーザー名,…' });
  const next = (list, from) => {
    if (!list) { toast('JOBNo. と案件名の列が見つかりませんでした。ZAC の案件一覧か、確かめてください。', 'err'); return; }
    if (!list.length) { toast('見出しだけで、案件がありませんでした。', 'err'); return; }
    const moved = refreshZac(ctx.store.sites, list);                                // もう紐づいている現場は、内容を新しくする
    if (moved.length) { for (const m of moved) noteChange(ctx.store, m.site.id); ctx.saveApp(); ctx.render(); }
    pickZac(ctx, pick, list, moved, from, () => dlg.close());
  };
  const dlg = dialog({
    title: 'ZAC の案件一覧を読む', wide: true,
    body: h('div', { class: 'inbox' },
      h('h4', {}, 'ファイルから'),
      h('p', { class: 'msg' }, 'ZAC から出した案件の CSV か、Excel（.xlsx）を選びます。JOBNo. と案件名の列があれば読めます。'),
      h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'zacFile', onclick: async () => {
        const [file] = await pickFiles('.csv,.xlsx'); if (!file) return;
        try { const sheets = (await readTableFile(file)).map(s => readZac(s.rows)); next(sheets.find(l => l?.length) || sheets.find(Boolean), file.name); }
        catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); }
      } }, '案件一覧のファイルを選ぶ')),
      h('h4', {}, 'CSV を出せないとき'),
      h('p', { class: 'msg' }, 'Chrome を操作できる Claude に、ZAC の案件検索の画面を読んでもらい、答えを下に貼り付けます。ZAC へのログインは、自分で行います。'),
      h('label', { class: 'fld' }, h('span', { class: 'cap' }, '探す言葉（JOBNo.・客先名・工事名など）'), h('input', { type: 'text', id: 'zacWords', value: v.words, oninput: e => { v.words = e.target.value; try { part.refresh(); } catch { /* 言葉が空のあいだは、前の文のまま */ } } })),
      part, ta,
      h('div', { class: 'bar' }, h('button', { 'data-act': 'zacRead', onclick: () => next(readZac(zacText(ta.value)), '') }, '貼り付けた一覧を読む')),
      h('p', { class: 'cap' }, '金額（売上・原価・粗利）とメモの列は、読みません。選ばなかった案件は、どこにも残しません。このツールから、ZAC へ送るものはありません。')),
    buttons: [{ label: 'やめる' }]
  });
}

// 案件を選ぶ
function pickZac(ctx, pick, list, moved, from, done) {
  const i = ctx.site.info, first = [i.jobNo, i.kyaku].map(x => x.trim()).find(x => x && searchZac(list, x).length) || '';
  const q = h('input', { type: 'text', id: 'zacQ', value: first, 'aria-label': '案件を探す', placeholder: 'JOBNo.・客先名・工事名・担当', oninput: () => draw() });
  const count = h('p', { class: 'cap' }), tb = h('tbody', {});
  const draw = () => {
    const hit = searchZac(list, q.value);
    count.textContent = `${list.length} 件のうち ${hit.length} 件${hit.length > SHOW ? `（番号の新しい ${SHOW} 件を出しています。言葉を足すと、しぼれます）` : ''}`;
    tb.replaceChildren(...hit.slice(0, SHOW).map(p => h('tr', { 'data-no': p.no, class: p.no === zacOf(ctx.site)?.no ? 'on' : '' },
      h('td', { class: 'nw' }, p.no), h('td', {}, p.name, h('small', {}, [...new Set([p.user, p.kyaku])].filter(Boolean).join('／'))),
      h('td', { class: 'nw' }, stageName(p.stage)), h('td', { class: 'nw' }, p.tanto), h('td', { class: 'nw' }, p.juchu ? fmtDate(p.juchu) : ''),
      h('td', {}, h('button', { 'aria-label': `JOBNo. ${p.no} を選ぶ`, onclick: () => choose(p) }, '選ぶ')))));
  };
  const choose = p => {
    const same = ctx.store.sites.filter(s => s !== ctx.site && s.info.jobNo.trim() === p.no).map(siteLabel);
    pick(ctx, { found: zacFound(p), equip: [], tasks: [], keika: [], todos: [], docs: [], sources: [], notes: [], zac: p,
      checks: ['工期は、ZAC の売上日・完了日とは違うので、入れません。工期の欄に、手で入れてください。', ...(same.length ? [`この案件は、ほかの現場にも紐づいています：${same.join('、')}`] : [])] }, () => { dlg.close(); done(); });
  };
  draw();
  const dlg = dialog({
    title: '案件を選ぶ', wide: true,
    body: h('div', { class: 'zacpick' },
      from ? h('p', { class: 'cap' }, `読んだファイル：${from}`) : null,
      moved.length ? h('div', { class: 'zacmoved', id: 'zacMoved' }, h('b', {}, `紐づいている ${moved.length} 現場の、案件の内容を新しくしました。`),
        h('ul', {}, moved.map(m => h('li', {}, `${siteLabel(m.site)}：${m.diffs.map(d => `${d.label} ${d.from || '（空）'} → ${d.to || '（空）'}`).join('、') || '変わった所はありません'}`)))) : null,
      q, count, h('div', { class: 'scroll' }, h('table', { class: 'edit view', id: 'zacList' },
        h('thead', {}, h('tr', {}, ['JOBNo.', '案件名', '進捗', '営業担当', '受注日', ''].map(t => h('th', {}, t)))), tb))),
    buttons: [{ label: '戻る' }, ...(moved.some(m => m.site === ctx.site) ? [{ label: '更新だけで終わる', primary: true, onClick: done }] : [])]
  });
}
