// 現場ファイルとの照合：いまの現場に無いものだけを、一覧で確かめて足す（消えた日報を、保存したファイルから戻すときにも使う）
import { h, dialog, toast } from './ui.js';
import * as db from './db.js';
import { mergePlan, applyMerge } from '../core/merge.js';
import { fileRefs } from '../core/docs.js';
import { siteLabel } from '../core/model.js';

// from：ファイルの中の現場　files：ファイルの中の添付 [{ id, data }]　kinds：この種類だけを見る（無ければ全部）　done(n)：足したあと
export function mergeDlg(ctx, site, from, files, { kinds, what = 'もの', done }) {
  const { rows, kept } = mergePlan(site, from, kinds);
  if (!rows.length) { toast(`照合しました。いまの現場に無い${what}は、ファイルにありませんでした（何も変えていません）。`); return; }
  const on = new Set(rows.filter(r => r.on)), groups = [...new Set(rows.map(r => r.group))], other = from.id !== site.id && siteLabel(from) !== siteLabel(site);
  const count = h('p', { class: 'msg', id: 'mergeCount' }), draw = () => { count.textContent = `足すもの：${on.size} 件（見つかった、いまの現場に無い${what} ${rows.length} 件のうち）`; };
  const line = r => h('label', { class: 'mergerow' }, h('input', { type: 'checkbox', checked: on.has(r), onchange: e => { e.target.checked ? on.add(r) : on.delete(r); draw(); } }), h('span', {}, r.label, r.note ? h('small', { class: 'warnline' }, r.note) : null));
  draw();
  dialog({
    title: '照合して、無いものだけを足す', wide: true,
    body: h('div', { id: 'mergeBox' },
      other ? h('p', { class: 'warnline' }, `⚠ ファイルの現場は「${siteLabel(from)}」です。いまの現場「${siteLabel(site)}」と名前が違います。同じ現場か、確かめてください。`) : null,
      h('p', { class: 'msg' }, `いまの内容は、変えません・消しません。${kept ? `内容が違うもの（${kept} 件）も、いまの内容のまま残します。` : ''}`), count,
      ...groups.map(g => h('section', {}, h('h4', {}, `${g}（${rows.filter(r => r.group === g).length} 件）`), h('div', { class: 'matchbox' }, rows.filter(r => r.group === g).map(line))))),
    buttons: [{ label: 'やめる' }, { label: '足す', primary: true, onClick: async () => {
      if (!on.size) { toast('足すものに、チェックを付けてください。', 'err'); return false; }
      // 先に、写真・図面のファイルを書く（足すものが使っている分だけ。もうあるファイルは、そのまま）
      const need = new Set(fileRefs({ docs: [...on].filter(r => r.kind === 'doc').map(r => r.item), daily: [...on].filter(r => r.kind === 'daily').map(r => r.item), album: { items: [...on].filter(r => r.kind === 'photo').flatMap(r => r.item) } }).map(f => f.id));
      let lost = 0;
      for (const id of need) { if (await db.getFile(id)) continue; const f = files.find(x => x.id === id); if (f) await db.putFile(id, new Blob([f.data])); else lost++; }
      ctx.step();
      const days = [...on].filter(r => r.kind === 'daily').length;
      applyMerge(site, from, [...on]);
      ctx.save(); done?.([...on]);
      toast(`${on.size} 件を足しました${days ? `（うち日報 ${days} 件）` : ''}。まちがえたときは「元に戻す」で戻せます。${lost ? `写真・図面のファイル ${lost} 件は、読んだファイルに入っていませんでした。` : ''}`, lost ? 'err' : undefined);
    } }]
  });
}
