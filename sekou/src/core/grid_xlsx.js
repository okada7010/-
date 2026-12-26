// 帳票（画面で組んだもの）を、同じ見た目の Excel にする。
//   画面の側（ui/html_xlsx.js）で、帳票の「文字の箱・地の色・罫線・絵」の位置（px）を測る。ここでは、それを方眼（列と行）に置き直す。
//   箱の端が、列・行の境目になる（近い端は1つにまとめる）。文字の箱は、かかるマスを結合して入れる。
//   印刷：A4・縮尺 97%（PDF とほぼ同じ大きさ）。改ページは、PDF と同じ位置（breaks）
//     余白の指定は、左右・下を 5mm にして、まん中に寄せる。列の幅は、PC・表計算ソフトによって数 % 広く出ることがある（LibreOffice は約 6%）ので、
//     1ページの幅からはみ出さないように、ゆとりを持たせる（はみ出すと、右の端だけが別のページに出てしまう）
// model：{ name, width, height（px）, landscape,
//          texts：[{ x, y, w, h, text, size（px）, bold, color, align（left/center/right/justify）, valign（top/middle/bottom）, wrap, indent（字下げ。0〜）,
//                    runs：[{ text, size, bold, color }]（1つの箱の中で、字の大きさ・太さ・色が変わるとき）}],
//          fills：[{ x, y, w, h, color }], lines：[{ x1, y1, x2, y2, style（thin/medium/dotted/dashed/double/hair）, color }],
//          images：[{ x, y, w, h, bytes, ext（png/jpeg）}], breaks：[y] }
import { book } from './xlsx.js';

const EMU = 9525, SNAP = 1.6, SPAN = 3.2;                                       // 1px。近い端をまとめる幅（px）
const RANK = ['hair', 'dotted', 'dashed', 'thin', 'double', 'medium'];
const ROW_MAX = 500;                                                            // 1行の高さの上限（px）。Excel は 409pt（545px）まで。高い行は、いくつかに分ける
const MM = 1 / 25.4;
export const GRID_FONT = 'Meiryo UI';
const argb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); return 'FF' + (m ? m[1] : '000000').toUpperCase(); };

const fontOf = t => ({ name: GRID_FONT, size: Math.max(5, Math.round((t.size || 12.7) * 0.75 * 2) / 2), bold: !!t.bold, color: { argb: argb(t.color) } });

// 端をまとめて、境目の並びにする。
//   近い端（となりとの差が SNAP まで。ひとかたまりの幅は SPAN まで）は、1つの境目にする。位置は、その中でいちばん多く使われている端。
//   罫線のまん中・セルの端・中身の端は、1px ほどずつずれて並ぶ。これを別々の境目にすると、細いすき間の列ができて、塗り・結合がずれる
function edgesOf(values, max) {
  const v = values.filter(x => Number.isFinite(x)).map(x => Math.min(max, Math.max(0, x))).sort((a, b) => a - b), out = [];
  let grp = [];
  const close = () => {
    if (!grp.length) return;
    const n = new Map(); let best = grp[0];
    for (const x of grp) { const k = Math.round(x * 10); n.set(k, (n.get(k) || 0) + 1); }
    for (const x of grp) if (n.get(Math.round(x * 10)) > n.get(Math.round(best * 10))) best = x;
    out.push(best); grp = [];
  };
  for (const x of v) { if (grp.length && (x - grp.at(-1) > SNAP || x - grp[0] > SPAN)) close(); grp.push(x); }
  close();
  if (out[0] <= SNAP) out[0] = 0; else out.unshift(0);
  if (max - out.at(-1) > SNAP) out.push(max); else out[out.length - 1] = max;
  return out;
}
// 位置 → いちばん近い境目の番号
const nearest = (edges, x) => { let b = 0; for (let i = 1; i < edges.length; i++) if (Math.abs(edges[i] - x) < Math.abs(edges[b] - x)) b = i; return b; };
// 列の幅（px → ファイルに書く幅）。Excel は、書いた幅 × 7 が px（標準の字＝Calibri 11 のとき。印の位置の計算（seal.js）と同じ）
export const colWidth = px => +(px / 7).toFixed(2);

export function gridSheet(wb, m) {
  const W = Math.max(1, m.width), H = Math.max(1, m.height);
  const texts = m.texts || [], fills = m.fills || [], lines = m.lines || [], images = m.images || [];
  const xs = edgesOf([0, W, ...texts.flatMap(t => [t.x, t.x + t.w]), ...fills.flatMap(f => [f.x, f.x + f.w]), ...lines.flatMap(l => [l.x1, l.x2])], W);
  const ys = edgesOf([0, H, ...texts.flatMap(t => [t.y, t.y + t.h]), ...fills.flatMap(f => [f.y, f.y + f.h]), ...lines.flatMap(l => [l.y1, l.y2]), ...(m.breaks || [])], H);
  for (let k = ys.length - 1; k > 0; k--) {
    const a = ys[k - 1], b = ys[k], n = Math.ceil((b - a) / ROW_MAX);
    for (let j = n - 1; j > 0; j--) ys.splice(k, 0, a + (b - a) * j / n);
  }
  const nc = xs.length - 1, nr = ys.length - 1;
  const ws = wb.addWorksheet(String(m.name || '帳票').replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || '帳票', {
    pageSetup: {
      paperSize: 9, orientation: m.landscape ? 'landscape' : 'portrait', fitToPage: false, scale: 97, horizontalCentered: true,
      margins: { left: 5 * MM, right: 5 * MM, top: 10 * MM, bottom: 5 * MM, header: 0.1, footer: 0.1 }
    },
    views: [{ showGridLines: false }]                                           // 目盛線を出さない（PDF と同じ見た目）
  });
  for (let c = 0; c < nc; c++) ws.getColumn(c + 1).width = colWidth(xs[c + 1] - xs[c]);
  for (let r = 0; r < nr; r++) ws.getRow(r + 1).height = +Math.min(409, (ys[r + 1] - ys[r]) * 0.75).toFixed(2);

  // マスごとの見た目（r, c は 0 始まり）
  const cells = new Map(), at = (r, c) => { const k = r * 100000 + c; let v = cells.get(k); if (!v) cells.set(k, v = {}); return v; };
  const span = (a0, a1, edges) => { const i = nearest(edges, a0), j = Math.max(i + 1, nearest(edges, a1)); return [i, Math.min(j, edges.length - 1)]; };
  for (const f of fills) {
    const [c1, c2] = span(f.x, f.x + f.w, xs), [r1, r2] = span(f.y, f.y + f.h, ys);
    for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) at(r, c).fill = f.color;
  }
  const stronger = (a, b) => (!a || RANK.indexOf(b.style) >= RANK.indexOf(a.style) ? b : a);
  for (const l of lines) {
    const side = { style: RANK.includes(l.style) ? l.style : 'thin', color: l.color };
    if (Math.abs(l.y1 - l.y2) <= Math.abs(l.x1 - l.x2)) {                       // 横の線：上のマスの下・下のマスの上
      const y = nearest(ys, (l.y1 + l.y2) / 2), [c1, c2] = span(Math.min(l.x1, l.x2), Math.max(l.x1, l.x2), xs);
      for (let c = c1; c < c2; c++) { if (y > 0) { const v = at(y - 1, c); v.bottom = stronger(v.bottom, side); } if (y < nr) { const v = at(y, c); v.top = stronger(v.top, side); } }
    } else {
      const x = nearest(xs, (l.x1 + l.x2) / 2), [r1, r2] = span(Math.min(l.y1, l.y2), Math.max(l.y1, l.y2), ys);
      for (let r = r1; r < r2; r++) { if (x > 0) { const v = at(r, x - 1); v.right = stronger(v.right, side); } if (x < nc) { const v = at(r, x); v.left = stronger(v.left, side); } }
    }
  }
  // 文字：かかるマスを結合して入れる（先に入った箱と重なるときは、左上のマスだけに入れる）
  const taken = new Set();
  for (const t of texts) {
    if (!String(t.text ?? '').trim()) continue;
    const [c1, c2] = span(t.x, t.x + t.w, xs), [r1, r2] = span(t.y, t.y + t.h, ys);
    let free = true;
    for (let r = r1; r < r2 && free; r++) for (let c = c1; c < c2; c++) if (taken.has(r * 100000 + c)) { free = false; break; }
    if (!free && taken.has(r1 * 100000 + c1)) continue;
    const R2 = free ? r2 : r1 + 1, C2 = free ? c2 : c1 + 1;
    for (let r = r1; r < R2; r++) for (let c = c1; c < C2; c++) { taken.add(r * 100000 + c); at(r, c).text = t; }
    if (R2 - r1 > 1 || C2 - c1 > 1) ws.mergeCells(r1 + 1, c1 + 1, R2, C2);
    ws.getCell(r1 + 1, c1 + 1).value = t.runs && t.runs.length > 1 ? { richText: t.runs.map(u => ({ text: String(u.text), font: fontOf(u) })) } : String(t.text);
  }
  const border = v => { const b = {}; for (const k of ['top', 'bottom', 'left', 'right']) if (v[k]) b[k] = { style: v[k].style, color: { argb: argb(v[k].color) } }; return b; };
  for (const [k, v] of cells) {
    const r = Math.floor(k / 100000), c = k % 100000, t = v.text, st = { border: border(v) };
    if (v.fill) st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(v.fill) } };
    if (t) {
      st.font = fontOf(t);
      st.alignment = { horizontal: t.align === 'justify' ? 'distributed' : t.align || 'left', vertical: t.valign || 'middle', ...(t.wrap ? { wrapText: true } : { shrinkToFit: true }), ...(t.indent > 0 && t.align !== 'center' ? { indent: Math.min(3, Math.round(t.indent)) } : {}) };
    }
    ws.getCell(r + 1, c + 1).style = st;                                        // 結合したマスも、1つずつ（まわりの線を、端のマスに持たせる）
  }
  // 絵：位置（px）に置く
  const place = (edges, v) => { let i = 0; while (i < edges.length - 2 && edges[i + 1] <= v) i++; return [i, Math.max(0, Math.round(v - edges[i])) * EMU]; };
  for (const im of images) {
    if (!im.bytes || !im.bytes.length) continue;
    const [col, colOff] = place(xs, im.x), [row, rowOff] = place(ys, im.y);
    ws.addImage(wb.addImage({ buffer: im.bytes, extension: im.ext === 'png' ? 'png' : 'jpeg' }), { tl: { nativeCol: col, nativeColOff: colOff, nativeRow: row, nativeRowOff: rowOff }, ext: { width: Math.round(im.w), height: Math.round(im.h) }, editAs: 'oneCell' });
  }
  for (const y of m.breaks || []) { const i = nearest(ys, y); if (i > 0 && i < nr) ws.getRow(i).addPageBreak(); }
  ws.pageSetup.printArea = `A$1:${ws.getColumn(nc).letter}$${nr}`;                  // ブックには $A$1:$Z$98 の形で入る
  return ws;
}

// models：帳票（1枚ずつ）。wb：足す先のブック
export function gridWorkbook(models, wb = book()) {
  for (const m of [].concat(models)) gridSheet(wb, m);
  return wb;
}
