// 工事写真：日報・作業報告書の写真から選んで、工事写真台帳を作る
import { h, clear, once, dialog, toast, preview, foldBar } from './ui.js';
import { addPhotos, thumb, rotatePhoto, albumUrls } from './photo.js';
import { reportWorkbook } from './html_xlsx.js';
import { photoPool, addToAlbum, albumHtml, albumPageCount } from '../core/album.js';
import { albumXl } from '../core/report_xlsx.js';
import { siteLabel } from '../core/model.js';
import { safeName, fmtMD } from '../core/util.js';

const IMG_TYPES = 'image/*';

export function render(root, ctx) {
  const site = ctx.site, a = site.album, list = h('div', { id: 'albumList' }), n = h('span', { class: 'cap', id: 'albumCount' });
  const uniq = k => [...new Set([...a.items.map(x => x[k]), ...(k === 'koshu' ? [...site.daily.map(d => d.naiyo), ...site.schedules.flatMap(s => s.tasks.map(t => t.name))] : [])].map(v => String(v || '').trim()).filter(Boolean))];
  const lists = h('div', {}), blobs = new Map();
  const redraw = async () => {
    for (const x of a.items) if (!blobs.has(x.id)) blobs.set(x.id, await ctx.files.blob(x.id).catch(() => null));
    clear(lists).append(...['koshu', 'basho'].map(k => h('datalist', { id: `al-${k}` }, uniq(k).map(v => h('option', { value: v })))));
    n.textContent = a.items.length ? `${a.items.length} 枚（紙 ${albumPageCount(site)} 枚）` : '';
    const swap = (i, j) => { [a.items[i], a.items[j]] = [a.items[j], a.items[i]]; ctx.save(); redraw(); };
    const field = (x, i, k, label, type = 'text') => h('label', { class: 'fld' }, h('span', { class: 'cap' }, label), h('input', { type, value: x[k], list: type === 'text' ? `al-${k}` : null, 'aria-label': `写真${i + 1} の${label}`, oninput: e => { x[k] = e.target.value; ctx.save(); } }));
    clear(list).append(a.items.length ? h('div', { class: 'photos album' }, a.items.map((x, i) => h('figure', { 'data-photo': x.id },
      blobs.get(x.id) ? thumb(blobs.get(x.id), x.cap || x.name) : h('div', { class: 'noimg' }, '写真のファイルが見つかりません'),
      h('figcaption', {}, h('b', {}, `№ ${i + 1}`),
        field(x, i, 'date', '撮影日', 'date'), field(x, i, 'koshu', '工種'), field(x, i, 'basho', '場所'),
        h('label', { class: 'fld' }, h('span', { class: 'cap' }, '説明'), h('textarea', { rows: 2, 'aria-label': `写真${i + 1} の説明`, oninput: e => { x.cap = e.target.value; ctx.save(); } }, x.cap)),
        h('div', { class: 'bar' },
          h('button', { title: '前へ', 'aria-label': `写真${i + 1} を前へ`, disabled: i === 0, onclick: () => swap(i, i - 1) }, '←'),
          h('button', { title: '後ろへ', 'aria-label': `写真${i + 1} を後ろへ`, disabled: i === a.items.length - 1, onclick: () => swap(i, i + 1) }, '→'),
          h('button', { title: '右へ90度回す', 'aria-label': `写真${i + 1} を回す`, onclick: once(async () => { const old = await rotatePhoto(ctx, x); ctx.save(); await redraw(); await ctx.files.drop([old]); }) }, '回す'),
          h('button', { class: 'danger', 'data-act': 'albumDel', 'aria-label': `写真${i + 1} を台帳から外す`, onclick: async () => { ctx.step(); a.items.splice(i, 1); ctx.save(); redraw(); await ctx.files.drop([x.id]); } }, '外す'))))))
      : h('div', { class: 'empty' }, '台帳に入れた写真は、まだありません。「日報・報告書の写真から選ぶ」か「写真を追加」で入れてください。'));
  };
  const pick = h('input', { type: 'file', accept: IMG_TYPES, multiple: true, 'aria-label': '台帳に入れる写真を選ぶ', style: { display: 'none' }, onchange: once(async e => {
    const files = [...e.target.files], bad = [], got = [];
    e.target.value = '';
    for (const f of files) {
      const d = { photos: [] };
      try { await addPhotos(ctx, d, [f], 1); } catch { /* 下で、読めなかった写真に数える */ }
      if (!d.photos.length) { bad.push(f.name); continue; }
      const p = d.photos[0], date = (p.taken || '').slice(0, 10);
      got.push({ ...p, taken: undefined, date, koshu: (date && site.daily.find(x => x.date === date)?.naiyo) || '', key: p.taken || '9' });
    }
    got.sort((x, y) => x.key.localeCompare(y.key));
    const c = addToAlbum(site, got.map(({ key, taken, ...x }) => x));
    if (c) ctx.save();
    toast(bad.length ? `写真を ${c} 枚入れました。${bad.length} 枚は、画像として読めませんでした（iPhone の HEIC は、JPEG に直してください）：${bad.slice(0, 3).join('、')}` : `写真を ${c} 枚入れました。`, bad.length ? 'err' : undefined);
    redraw();
  }) });
  const need = f => once(async () => { if (!a.items.length) { toast('先に、台帳に写真を入れてください。', 'err'); return; } await f(await albumUrls(ctx, site)); });
  const toXlsx = need(async urls => ctx.xlsx(`工事写真台帳_${safeName(siteLabel(site))}.xlsx`, await reportWorkbook(albumXl(site, { urls }))));
  root.append(
    foldBar(h('div', { class: 'bar' }, pick,
      h('button', { 'data-act': 'albumPick', onclick: () => pickDlg(ctx, redraw) }, '日報・報告書の写真から選ぶ'),
      h('button', { 'data-act': 'albumAdd', onclick: () => pick.click() }, '写真を追加'), n,
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'albumXlsx', onclick: toXlsx }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'albumPrint', onclick: need(async urls => { preview('工事写真台帳', albumHtml(site, { urls })); }) }, '印刷・PDF')), { '[data-act=albumAdd]': '', '[data-act=albumPick]': '日報から選ぶ', '[data-act=albumPrint]': '印刷' }, { name: '工事写真の操作' }),
    h('section', { class: 'card' }, h('h3', {}, '台帳の形'),
      h('div', { class: 'bar' }, h('span', { class: 'grp' }, h('span', { class: 'cap' }, '紙1枚に'),
        h('select', { 'aria-label': '紙1枚に並べる写真の数', onchange: e => { a.per = +e.target.value; ctx.save(); redraw(); } }, [[3, '3枚（右に説明）'], [2, '2枚（大きめ。下に説明）']].map(([v, t]) => h('option', { value: v, selected: a.per === v }, t)))),
        h('label', { class: 'chk sw' }, h('input', { type: 'checkbox', 'aria-label': '黒板の欄を重ねる', checked: a.board, onchange: e => { a.board = e.target.checked; ctx.save(); } }), h('span', {}, '写真の左下に、黒板の欄（工事名・工種・場所・撮影日・施工者）を重ねる'))),
      h('p', { class: 'cap' }, '黒板の欄は、印刷・PDF・Excel に出す絵にだけ重ねます（取り込んだ写真は変わりません）。電子納品で求められる「改ざん検知つきの電子小黒板」ではないので、発注者の指定があるときは、対応した撮影アプリを使ってください。')),
    h('section', { class: 'card' }, h('h3', {}, '写真'), lists, list));
  redraw();
}

// 日報・作業報告書に貼った写真を並べて、台帳に入れるものを選ぶ
async function pickDlg(ctx, done) {
  const site = ctx.site, pool = photoPool(site).filter(p => !p.used), on = new Set(pool.map(p => p.id));
  if (!pool.length) { toast(photoPool(site).length ? '日報・作業報告書の写真は、もう全部入っています。' : '日報・作業報告書に、写真がまだありません。「写真を追加」で入れてください。'); return; }
  const cells = [];
  for (const p of pool) {
    const b = await ctx.files.blob(p.id).catch(() => null);
    cells.push(h('label', { class: 'pickcell' }, h('input', { type: 'checkbox', checked: true, 'aria-label': `${p.from} ${p.cap || p.name}`, onchange: e => on[e.target.checked ? 'add' : 'delete'](p.id) }),
      b ? thumb(b, p.cap || p.name) : h('div', { class: 'nofile' }, 'ファイルなし'), h('span', { class: 'cap' }, [p.date ? fmtMD(p.date) : '', p.koshu, p.cap].filter(Boolean).join('　') || p.from)));
  }
  const all = v => { for (const c of cells) { const i = c.querySelector('input'); if (i.checked !== v) i.click(); } };
  dialog({
    title: '台帳に入れる写真を選ぶ', wide: true,
    body: h('div', {}, h('div', { class: 'bar' }, h('button', { onclick: () => all(true) }, '全部選ぶ'), h('button', { onclick: () => all(false) }, '全部外す')), h('div', { class: 'pickgrid' }, cells)),
    buttons: [{ label: 'やめる' }, { label: '台帳に入れる', primary: true, onClick: () => { const c = addToAlbum(site, pool.filter(p => on.has(p.id))); if (c) { ctx.save(); toast(`写真を ${c} 枚、台帳に入れました。`); } done(); } }]
  });
}
