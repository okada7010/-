// 工事写真台帳：日報・作業報告書の写真から選んで（または台帳だけの写真を足して）、1枚の紙に2〜3枚ずつ並べる
//   site.album = { per（1枚の紙に並べる数 2・3）, board（写真の隅に、黒板の欄を重ねて出す）, items: [{ id（写真のファイルの id）, name, w, h, date（撮影日）, koshu（工種）, basho（場所）, cap（説明）}] }
//   写真のファイルは、日報・作業報告書と同じもの（id）を指す。日報から外しても、台帳が使っている間は消えない（docs.js の fileRefs）
import { esc, nl2br, fmtDate } from './util.js';
import { keepWhole } from './nobreak.js';
import { zenWidth } from './houkoku.js';
import { sekoshaOf } from './model.js';

const day = t => (/^\d{4}-\d{2}-\d{2}/.test(t || '') ? t.slice(0, 10) : '');
const S = v => String(v ?? '').trim();
const root = x => x.src || x.id;   // もとの写真（回すと、ファイルは新しくなる。src に、もとの id が残る）

export function normalizeAlbum(a) {
  const o = a && typeof a === 'object' ? a : {}, items = (Array.isArray(o.items) ? o.items : []).filter(x => x && x.id);
  return { per: o.per === 2 ? 2 : 3, board: o.board === true, items: items.map(x => ({ id: String(x.id), ...(x.src ? { src: String(x.src) } : {}), name: S(x.name) || '写真.jpg', w: +x.w || 0, h: +x.h || 0, date: day(x.date), koshu: S(x.koshu), basho: S(x.basho), cap: typeof x.cap === 'string' ? x.cap : '' })) };
}

// 台帳に選べる写真（撮った順。撮影日時が無い写真は、日報・作業の日）。used：もう台帳に入っている
export function photoPool(site) {
  const out = [], seen = new Set(), used = new Set((site.album?.items || []).map(root));
  const add = (p, date, koshu, from) => { if (!p?.id || seen.has(root(p))) return; seen.add(root(p)); out.push({ id: p.id, ...(p.src ? { src: p.src } : {}), name: p.name || '写真.jpg', w: p.w || 0, h: p.h || 0, date: day(p.taken) || day(date), koshu: S(koshu), basho: '', cap: S(p.cap), from, used: used.has(root(p)), key: p.taken || `${day(date) || '9999'}T00` }); };
  for (const d of [...(site.daily || [])].sort((a, b) => S(a.date).localeCompare(S(b.date)))) for (const p of d.photos || []) add(p, d.date, d.naiyo, `日報 ${fmtDate(d.date)}`);
  for (const d of site.docs || []) for (const p of d.cur?.body?.photos || []) add(p, d.cur.body.date1, d.cur.body.naiyo, `${d.type || '施工資料'} ${d.no || ''}`.trim());
  return out.sort((a, b) => a.key.localeCompare(b.key)).map(({ key, ...x }) => x);
}
// 台帳に足す（撮影日の順の所に入れる。もう入っている写真は足さない）。返す値：足した枚数
export function addToAlbum(site, picks) {
  const items = site.album.items, has = new Set(items.map(root));
  let n = 0;
  for (const p of picks) {
    if (has.has(root(p))) continue;
    has.add(root(p)); n++;
    const { from: _f, used: _u, ...x } = p, at = x.date ? items.findIndex(y => y.date && y.date > x.date) : -1;
    items.splice(at < 0 ? items.length : at, 0, { basho: '', ...x });
  }
  return n;
}

// 黒板の欄に出す行
export const boardLines = (site, x) => [['工事名', S(site.info?.koji)], ['工種', x.koshu], ['場所', x.basho], ['撮影日', fmtDate(x.date)], ['施工者', sekoshaOf(site.info || {})]].filter(r => r[1]);

// 黒板の欄の割り付け。measure(字の大きさ, 文) → 幅。長い文は欄の幅で折り返し、写真の高さの 45% を超えるなら、字を小さくする。まだ超えるなら、長い項目の終わりを「…」にする
export function boardLayout(measure, W, H, lines) {
  const f0 = Math.max(11, Math.round(Math.min(W, H) * 0.03)), bw = Math.round(Math.min(W * 0.7, f0 * 26)), max = H * 0.45;
  const at = f => {
    const lh = Math.round(f * 1.75), step = Math.round(f * 1.3), lab = Math.round(f * 4.6), pad = Math.round(f * 0.6), m = Math.round(f * 0.7), wide = bw - lab - pad * 2;
    const rows = lines.map(([k, v]) => { const out = ['']; for (const ch of String(v)) { if (out.at(-1) && measure(f, out.at(-1) + ch) > wide) out.push(''); out[out.length - 1] += ch; } return [k, out]; });
    const fit = () => { const hs = rows.map(r => lh + (r[1].length - 1) * step), bh = hs.reduce((a, b) => a + b, 0); return { f, lab, pad, lh, step, bw, m, rows, hs, bh, x: m, y: Math.max(0, H - bh - m) }; };
    return { rows, fit, wide };
  };
  const min = Math.max(8, Math.round(f0 * 0.65));
  let f = f0, r = at(f), b = r.fit();
  while (b.bh > max && f > min) { f--; r = at(f); b = r.fit(); }
  while (b.bh > max) {
    const long = r.rows.reduce((a, x) => (x[1].length > a[1].length ? x : a)); if (long[1].length < 2) break;
    long[1].pop(); let t = long[1].at(-1).replace(/…$/, ''); while (t && measure(f, `${t}…`) > r.wide) t = t.slice(0, -1);
    long[1][long[1].length - 1] = `${t}…`; b = r.fit();
  }
  return b;
}

export const ALBUM_CSS = `
.rp .al-t { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 1.5mm; }
.rp .al-t b { font-size: 14pt; letter-spacing: .06em; line-height: 1.2; } .rp .al-t span { font-size: 9pt; }
.rp table.al-h { margin-bottom: 2mm; } .rp table.al-h th { width: 22mm; } .rp table.al-h td { vertical-align: middle; }
.rp table.al { table-layout: fixed; } .rp table.al th, .rp table.al td { vertical-align: middle; }
.rp table.al td.pic { padding: 1mm; text-align: center; } .rp table.al td.pic img, .rp table.al td.pic .noimg { display: block; width: 100%; object-fit: contain; background: #fff; }
.rp table.al td.pic .noimg { display: flex; align-items: center; justify-content: center; color: #595959; font-size: 8.5pt; }
.rp .al3 td.pic img, .rp .al3 td.pic .noimg { height: 79mm; } .rp .al3 tr.f td, .rp .al3 tr.f th { height: 7.5mm; }
.rp .al2 td.pic img, .rp .al2 td.pic .noimg { height: 98mm; } .rp .al2 tr.f td, .rp .al2 tr.f th { height: 7mm; } .rp .al2 tr.g td, .rp .al2 tr.g th { height: 14mm; }
`;

// 説明の字の大きさ（pt）。1枚の紙に写真がきちんと並ぶように、欄に入りきらない長さなら、字を小さくする（5pt まで）
//   wide・high：欄の内のり（mm）。1行に入る字の数は、文節で折り返す分を見て、少なめに取る
const PT = 25.4 / 72, CAP = { 2: [115, 18], 3: [58, 50] };
export function capSize(cap, per) {
  const [wide, high] = CAP[per], rows = String(cap || '').split('\n').map(zenWidth);
  let f = 9.5;
  while (f > 5 && rows.reduce((n, w) => n + Math.max(1, Math.ceil(w * 1.12 * f * PT / wide)), 0) * f * PT * 1.45 > high) f -= 0.5;
  return f;
}

// 帳票（印刷・PDF 用の HTML）。opt.urls：{ 写真の id: 画像の URL（data URL。黒板の欄を重ねるときは、重ねた絵）}
//   opt.pages：[何枚目から, 何枚目の手前まで]（長い台帳を、分けて組むとき）
export const albumPageCount = site => Math.max(1, Math.ceil(site.album.items.length / site.album.per));
export const albumRanges = (site, n) => Array.from({ length: Math.ceil(albumPageCount(site) / n) }, (_, k) => [k * n, (k + 1) * n]);
export function albumHtml(site, opt = {}) {
  const a = site.album, i = site.info, per = a.per === 2 ? 2 : 3, pages = [];
  for (let k = 0; k < a.items.length; k += per) pages.push(a.items.slice(k, k + per));
  const th = t => `<th>${t}</th>`, pic = x => (opt.urls?.[x.id] ? `<img src="${esc(opt.urls[x.id])}" alt="">` : '<div class="noimg">（写真のファイルが見つかりません）</div>');
  const capCell = (x, at = '') => { const f = capSize(x.cap, per); return `<td class="al-c"${at}${f < 9.5 ? ` style="font-size:${f}pt"` : ''}>${nl2br(x.cap)}</td>`; };
  const three = (x, n) => `<tr class="f"><td class="pic" rowspan="5">${pic(x)}</td>${th('写真№')}<td>${n}</td></tr><tr class="f">${th('撮影日')}<td>${esc(fmtDate(x.date))}</td></tr><tr class="f">${th('工種')}<td>${esc(x.koshu)}</td></tr><tr class="f">${th('場所')}<td>${esc(x.basho)}</td></tr><tr>${th('説明')}${capCell(x)}</tr>`;
  const two = (x, n) => `<tr><td class="pic" colspan="6">${pic(x)}</td></tr><tr class="f">${th('写真№')}<td>${n}</td>${th('撮影日')}<td>${esc(fmtDate(x.date))}</td>${th('工種')}<td>${esc(x.koshu)}</td></tr><tr class="g">${th('場所')}<td>${esc(x.basho)}</td>${th('説明')}${capCell(x, ' colspan="3"')}</tr>`;
  const cols = per === 3 ? '<colgroup><col style="width:112mm"><col style="width:16mm"><col></colgroup>' : '<colgroup><col style="width:16mm"><col style="width:40mm"><col style="width:16mm"><col style="width:40mm"><col style="width:14mm"><col></colgroup>';
  return keepWhole(`<div class="rp" lang="ja">${(pages.length ? pages : [[]]).map((xs, p) => (opt.pages && (p < opt.pages[0] || p >= opt.pages[1]) ? '' : `<div class="sheet"><div class="al-t"><b>工事写真台帳</b><span>${p + 1}／${pages.length || 1}</span></div>`
    + `<table class="al-h"><tr>${th('工事名称')}<td>${esc(i.koji)}</td>${th('施工者')}<td style="width:48mm">${esc(sekoshaOf(i))}</td></tr></table>`
    + (xs.length ? `<table class="al al${per}">${cols}<tbody>${xs.map((x, k) => (per === 3 ? three : two)(x, p * per + k + 1)).join('')}</tbody></table>` : '<p>写真はありません。</p>') + '</div>')).join('')}</div>`);
}
