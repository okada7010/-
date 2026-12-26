// 帳票（画面で組んだもの）を、同じ見た目の Excel にする。
//   画面の側（ui/html_xlsx.js）で、帳票の「文字の箱・地の色・罫線・絵」の位置（px）を測る。ここでは、それを方眼（列と行）に置き直す。
//   箱の端が、列・行の境目になる。文字の箱は、かかるマスを結合して入れる。
//   あとから Excel で直しやすいように、列・行を刻みすぎない（Ver1.28）：
//     となりの境目が近いとき（列 24px・行 13px まで）は、表ごとに少しずつ違う端をそろえて、1つの境目にする（tidy）。
//     ただし、その細い列・行に入っている文字・色のマス（時間刻みの工程表の1枠など）や、表と表のあいだの空きは、なくさない
//     折り返す文（wrap）は1つのセルに入れて、Excel の側で折り返す。字の幅を多めに見積もって、足りなければ行を高くする
//     数だけのマス（人数・進捗率など）は、数として入れる
//   印刷：A4・縮尺 97%（PDF とほぼ同じ大きさ）。改ページは、PDF と同じ位置（breaks）
//     余白の指定は、左右・下を 5mm にして、まん中に寄せる。列の幅は、PC・表計算ソフトによって数 % 広く出ることがある（LibreOffice は約 6%）ので、
//     1ページの幅からはみ出さないように、ゆとりを持たせる（はみ出すと、右の端だけが別のページに出てしまう）
//   行を高くして1ページに入らなくなるときは、入る縮尺まで小さくする
// model：{ name, width, height（px）, landscape,
//          texts：[{ x, y, w, h, text, size（px）, bold, color, align（left/center/right/justify）, valign（top/middle/bottom）, wrap, tw（1行の字の幅 px）, indent（字下げ。0〜）,
//                    runs：[{ text, size, bold, color }]（1つの箱の中で、字の大きさ・太さ・色が変わるとき）}],
//          fills：[{ x, y, w, h, color }], lines：[{ x1, y1, x2, y2, style（thin/medium/dotted/dashed/double/hair）, color }],
//          images：[{ x, y, w, h, bytes, ext（png/jpeg）}], breaks：[y] }
import { book } from './xlsx.js';

const COL_MIN = 24, ROW_MIN = 13;                                               // これより狭い列・行（px）は、できるだけ作らない
const EMU = 9525, SNAP = 1.6, SPAN = 3.2;                                       // 1px。近い端をまとめる幅（px）
const RANK = ['hair', 'dotted', 'dashed', 'thin', 'double', 'medium'];
const STRONG = 1e5;                                                             // 動かさない境目（押印欄・改ページ）の重み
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

// 近い境目を、1つにそろえる。
//   edges：もとの境目（px）、min：これより狭い列・行をなくす、items：[{ lo, hi（境目の番号）, w（重み＝辺の長さ）, keep（つぶさない）, need（要る幅 px）}]、
//   rules：境目に沿って引いた線 [{ at（境目の番号）, a, b（線の範囲 px）}]、isGap(i)：i 番めの列・行が、何もかからない空き
// → { of：もとの境目の番号 → 新しい番号, pos：新しい境目の位置 }
function tidy(edges, min, items, rules, isGap) {
  const n = edges.length, w = new Array(n).fill(0);
  for (const it of items) { w[it.lo] += it.w; w[it.hi] += it.w; }
  for (const r of rules) w[r.at] += 2 * (r.b - r.a);
  let gs = edges.map((x, i) => ({ a: i, b: i, pos: x, w: w[i] }));               // もとの境目 a〜b を、位置 pos の1つの境目にする
  const no = new Set();                                                          // そろえられないと分かった組
  const key = i => `${gs[i].a}-${gs[i].b}-${gs[i + 1].b}`;
  const fits = (i, pos) => {
    const lo = gs[i].a, hi = gs[i + 1].b, at = k => (k >= lo && k <= hi ? pos : gs.find(g => k >= g.a && k <= g.b).pos);
    return items.every(it => !it.need || !((it.lo >= lo && it.lo <= hi) || (it.hi >= lo && it.hi <= hi)) || at(it.hi) - at(it.lo) >= Math.min(it.need, edges[it.hi] - edges[it.lo]) - 0.5);
  };
  for (;;) {
    let i = -1;
    for (let k = 0; k + 1 < gs.length; k++) {
      const d = gs[k + 1].pos - gs[k].pos;
      if (d < min && !no.has(key(k)) && (i < 0 || d < gs[i + 1].pos - gs[i].pos)) i = k;
    }
    if (i < 0 || gs.length <= 2) break;
    const L = gs[i], R = gs[i + 1], d = R.pos - L.pos, lo = L.a, hi = R.b;
    const first = lo === 0, last = hi === n - 1;
    let ok = !(first && last) && !(d >= 5 && !first && !last && L.b + 1 === R.a && isGap(L.b));
    if (ok) ok = !items.some(it => it.keep && it.lo >= lo && it.hi <= hi);        // つぶれるマスがある
    if (ok && d > 4) ok = !rules.some(x => x.at >= L.a && x.at <= L.b && rules.some(y => y.at >= R.a && y.at <= R.b && Math.min(x.b, y.b) - Math.max(x.a, y.a) > 6));   // 同じ表の、となり合う罫線
    const pos = ok ? (first ? [edges[0]] : last ? [edges[n - 1]] : (L.w >= STRONG) !== (R.w >= STRONG) ? [L.w >= STRONG ? L.pos : R.pos] : L.w >= R.w ? [L.pos, R.pos] : [R.pos, L.pos]).find(p => fits(i, p)) : undefined;
    if (pos === undefined) { no.add(key(i)); continue; }
    gs.splice(i, 2, { a: lo, b: hi, pos, w: L.w + R.w });
  }
  const of = new Array(n);
  gs.forEach((g, k) => { for (let j = g.a; j <= g.b; j++) of[j] = k; });
  return { of, pos: gs.map(g => g.pos) };
}

// 折り返す文に要る行数（多めに見積もる：全角は字の大きさ、半角はその 0.6 倍）
const textPx = (t, size) => [...t].reduce((n, c) => n + (/[ -~｡-ﾟ]/.test(c) ? 0.6 : 1), 0) * size;
//   英数字のつながった語（ファイル名など）は、入りきらなければ語ごと次の行へ送る。1行より長い語は、途中で折れる
const wrapped = (l, size, w) => {
  let n = 1, x = 0;
  for (const k of l.match(/[!-~]+?(?:-|(?![!-~]))|[^!-~]/g) || []) {
    const d = textPx(k, size);
    if (x + d <= w + 0.01) { x += d; continue; }
    if (x > 0) n++;
    const more = Math.max(0, Math.ceil(d / w - 0.001) - 1); n += more; x = d - more * w;
  }
  return n;
};
export const gridLines = (text, size, width) => String(text).split('\n').reduce((n, l) => n + wrapped(l, size, Math.max(size, width)), 0);
// 数だけの文字 → 数と表示形式（番号の「001」や、桁の多い番号は、文字のまま）
function numberOf(text) {
  const m = /^([-−+]?)(0|[1-9]\d{0,7})(\.\d{1,3})?(%?)$/.exec(String(text).trim());
  if (!m || m[1] === '+') return null;
  const v = +`${m[1] ? '-' : ''}${m[2]}${m[3] || ''}`, f = '0' + (m[3] ? '.' + '0'.repeat(m[3].length - 1) : '');
  return m[4] ? { v: Math.round(v * 1e6) / 1e8, f: f + '%' } : { v, f };
}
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
  // もとの境目（px）での場所を決めてから、近い境目をそろえる
  const cut = (a0, a1, edges) => { const i = nearest(edges, a0), j = Math.max(i + 1, nearest(edges, a1)); return [Math.min(i, edges.length - 2), Math.min(j, edges.length - 1)]; };
  const T = texts.filter(t => String(t.text ?? '').trim()).map(t => ({ t, x: cut(t.x, t.x + t.w, xs), y: cut(t.y, t.y + t.h, ys) }));
  const F = fills.map(f => ({ f, x: cut(f.x, f.x + f.w, xs), y: cut(f.y, f.y + f.h, ys) }));
  const Hs = [], Vs = [];                                                         // 横の線・縦の線
  for (const l of lines) {
    const [x1, x2] = [Math.min(l.x1, l.x2), Math.max(l.x1, l.x2)], [y1, y2] = [Math.min(l.y1, l.y2), Math.max(l.y1, l.y2)];
    if (y2 - y1 <= x2 - x1) Hs.push({ l, at: nearest(ys, (y1 + y2) / 2), a: x1, b: x2 }); else Vs.push({ l, at: nearest(xs, (x1 + x2) / 2), a: y1, b: y2 });
  }
  const size = t => t.size || 12.7;
  const over = (list, edges, i) => list.some(v => v.a < edges[i + 1] - 1 && v.b > edges[i] + 1);
  const gx = tidy(xs, COL_MIN, [
    ...T.map(({ t, x }) => ({ lo: x[0], hi: x[1], w: t.h, keep: true, need: t.wrap ? t.w * 0.85 : (t.tw || 0) + (t.tw ? 6 + (t.align === 'center' ? 0 : 9 * (t.indent || 0)) : 0) })),
    ...F.map(({ f, x }) => ({ lo: x[0], hi: x[1], w: f.strong ? STRONG : f.h, keep: f.w > 5 }))   // strong（押印欄）：近い境目は、こちらにそろえる
  ], Vs, () => false);
  const gy = tidy(ys, ROW_MIN, [
    ...T.map(({ t, y }) => ({ lo: y[0], hi: y[1], w: t.w, keep: true, need: t.wrap ? 0 : size(t) * 1.3 })),
    ...F.map(({ f, y }) => ({ lo: y[0], hi: y[1], w: f.w, keep: f.h > 5 })),
    ...(m.breaks || []).map(v => ({ lo: nearest(ys, v), hi: nearest(ys, v), w: 1e6 }))
  ], Hs, i => !over(Vs, ys, i) && !T.some(o => o.y[0] <= i && o.y[1] > i) && !F.some(o => o.y[0] <= i && o.y[1] > i) && !images.some(o => o.y < ys[i + 1] - 1 && o.y + o.h > ys[i] + 1));
  const X = gx.pos, Y = gy.pos.slice(), nc = X.length - 1, nr = Y.length - 1;
  const cols = ([a, b]) => { const i = Math.min(gx.of[a], nc - 1); return [i, Math.max(i + 1, gx.of[b])]; };
  const rows = ([a, b]) => { const i = Math.min(gy.of[a], nr - 1); return [i, Math.max(i + 1, gy.of[b])]; };
  // 折り返す文が入りきらない行は、高くする
  for (const { t, x, y } of T.filter(o => o.t.wrap).sort((p, q) => p.y[1] - q.y[1])) {
    const [c1, c2] = cols(x), [r1, r2] = rows(y), fs = fontOf(t).size / 0.75;
    const more = gridLines(t.text, fs, X[c2] - X[c1] - 8 - 9 * (t.indent || 0)) * fs * 1.4 + 2 - (Y[r2] - Y[r1]);
    if (more > 0) for (let r = r2; r <= nr; r++) Y[r] += more;
  }
  // 1ページに入る縮尺（ふつうは 97%）
  const cutRows = (m.breaks || []).map(v => gy.of[nearest(ys, v)]);
  const pageH = Math.max(...[0, ...cutRows.filter(i => i > 0 && i < nr)].map((r, k, all) => Y[all[k + 1] ?? nr] - Y[r]));
  const scale = Math.max(50, Math.min(97, Math.floor(100 * ((m.landscape ? 210 : 297) - 16) / 25.4 * 96 / pageH)));
  const ws = wb.addWorksheet(String(m.name || '帳票').replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || '帳票', {
    pageSetup: {
      paperSize: 9, orientation: m.landscape ? 'landscape' : 'portrait', fitToPage: false, scale, horizontalCentered: true,
      margins: { left: 5 * MM, right: 5 * MM, top: 10 * MM, bottom: 5 * MM, header: 0.1, footer: 0.1 }
    },
    views: [{ showGridLines: false }]                                           // 目盛線を出さない（PDF と同じ見た目）
  });
  for (let c = 0; c < nc; c++) ws.getColumn(c + 1).width = colWidth(X[c + 1] - X[c]);
  for (let r = 0; r < nr; r++) ws.getRow(r + 1).height = +Math.min(409, (Y[r + 1] - Y[r]) * 0.75).toFixed(2);

  // マスごとの見た目（r, c は 0 始まり）
  const cells = new Map(), at = (r, c) => { const k = r * 100000 + c; let v = cells.get(k); if (!v) cells.set(k, v = {}); return v; };
  const gone = (i, of) => of[i[0]] === of[i[1]];                                   // そろえて、なくなった細い所（余白の帯など）
  for (const { f, x, y } of F) {
    if (gone(x, gx.of) || gone(y, gy.of)) continue;
    const [c1, c2] = cols(x), [r1, r2] = rows(y);
    for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) at(r, c).fill = f.color;
  }
  const stronger = (a, b) => (!a || RANK.indexOf(b.style) >= RANK.indexOf(a.style) ? b : a);
  const sideOf = l => ({ style: RANK.includes(l.style) ? l.style : 'thin', color: l.color });
  for (const { l, at: e, a, b } of Hs) {                                          // 横の線：上のマスの下・下のマスの上
    const y = gy.of[e], ends = cut(a, b, xs), side = sideOf(l);
    if (gone(ends, gx.of)) continue;
    const [c1, c2] = cols(ends), brk = cutRows.includes(y);                     // 改ページの所の線は、その線で閉じる箱がある側（縦の線がのびている側）だけに引く
    const ly = (l.y1 + l.y2) / 2, side2 = f => !brk || Vs.some(v => (v.l.x1 + v.l.x2) / 2 > a - 3 && (v.l.x1 + v.l.x2) / 2 < b + 3 && f(v));
    let up = side2(v => v.a < ly - 5 && Math.abs(v.b - ly) < 4), down = side2(v => v.b > ly + 5 && Math.abs(v.a - ly) < 4);
    if (!up && !down) up = down = true;
    up &&= y > 0; down &&= y < nr;
    for (let c = c1; c < c2; c++) { if (up) { const v = at(y - 1, c); v.bottom = stronger(v.bottom, side); } if (down) { const v = at(y, c); v.top = stronger(v.top, side); } }
  }
  for (const { l, at: e, a, b } of Vs) {
    const x = gx.of[e], ends = cut(a, b, ys), side = sideOf(l);
    if (gone(ends, gy.of)) continue;
    const [r1, r2] = rows(ends);
    for (let r = r1; r < r2; r++) { if (x > 0) { const v = at(r, x - 1); v.right = stronger(v.right, side); } if (x < nc) { const v = at(r, x); v.left = stronger(v.left, side); } }
  }
  // 文字：かかるマスを結合して入れる（先に入った箱と重なるときは、左上のマスだけに入れる）
  const taken = new Set();
  for (const { t, x, y } of T) {
    const [c1, c2] = cols(x), [r1, r2] = rows(y);
    let free = true;
    for (let r = r1; r < r2 && free; r++) for (let c = c1; c < c2; c++) if (taken.has(r * 100000 + c)) { free = false; break; }
    if (!free && taken.has(r1 * 100000 + c1)) continue;
    const R2 = free ? r2 : r1 + 1, C2 = free ? c2 : c1 + 1;
    for (let r = r1; r < R2; r++) for (let c = c1; c < C2; c++) { taken.add(r * 100000 + c); at(r, c).text = t; }
    const moved = t.align === 'right' ? X[C2] - (t.x + t.w) - (X[nc] - W) : t.x - X[c1];       // 端をそろえて、字の箱が広がったぶんは、字下げにする
    const wide = X[C2] - X[c1];
    t.in = t.align === 'center' ? 0 : t.align === 'justify' ? (wide > 60 ? 1 : 0) : Math.min(3, Math.round(t.indent || 0) + (moved >= 3 && !(t.indent > 0) ? 1 : 0));
    if (R2 - r1 > 1 || C2 - c1 > 1) ws.mergeCells(r1 + 1, c1 + 1, R2, C2);
    const num = t.runs && t.runs.length > 1 ? null : numberOf(t.text);
    if (num) t.fmt = num.f;
    ws.getCell(r1 + 1, c1 + 1).value = num ? num.v : t.runs && t.runs.length > 1 ? { richText: t.runs.map(u => ({ text: String(u.text), font: fontOf(u) })) } : String(t.text);
  }
  const border = v => { const b = {}; for (const k of ['top', 'bottom', 'left', 'right']) if (v[k]) b[k] = { style: v[k].style, color: { argb: argb(v[k].color) } }; return b; };
  for (const [k, v] of cells) {
    const r = Math.floor(k / 100000), c = k % 100000, t = v.text, st = { border: border(v) };
    if (v.fill) st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(v.fill) } };
    if (t) {
      st.font = fontOf(t);
      st.alignment = { horizontal: t.align === 'justify' ? 'distributed' : t.align || 'left', vertical: t.valign || 'middle', ...(t.wrap ? { wrapText: true } : { shrinkToFit: true }), ...(t.in ? { indent: t.in } : {}) };
    }
    if (t && t.fmt) st.numFmt = t.fmt;
    ws.getCell(r + 1, c + 1).style = st;                                        // 結合したマスも、1つずつ（まわりの線を、端のマスに持たせる）
  }
  // 絵：位置（px）に置く。境目をそろえて動いたぶんは、絵のまん中の動きに合わせる
  const warp = (v, from, of, to) => { let i = 0; while (i < from.length - 2 && from[i + 1] <= v) i++; const p = to[of[i]], q = to[of[i + 1]], d = from[i + 1] - from[i]; return p + (d > 0 ? (v - from[i]) / d : 0) * (q - p); };
  const place = (edges, v) => { let i = 0; while (i < edges.length - 2 && edges[i + 1] <= v) i++; return [i, Math.max(0, Math.round(v - edges[i])) * EMU]; };
  const within = (edges, a, b) => { let i = 0, j = edges.length - 1; while (i < edges.length - 2 && edges[i + 1] <= a + 2) i++; while (j > i + 1 && edges[j - 1] >= b - 2) j--; return [i, j]; };
  for (const im of images) {
    if (!im.bytes || !im.bytes.length) continue;
    // 入っている枠からはみ出さない（枠が狭くなったら、縦横の比のまま小さくする）
    const [i1, i2] = within(xs, im.x, im.x + im.w), [j1, j2] = within(ys, im.y, im.y + im.h);
    const [L, R, U, D] = [X[gx.of[i1]], X[gx.of[i2]], Y[gy.of[j1]], Y[gy.of[j2]]];
    const k = Math.min(1, (R - L - 2) / im.w, (D - U - 2) / im.h), iw = im.w * k, ih = im.h * k;
    const into = (v, len, a, b) => Math.max(a + 1, Math.min(b - 1 - len, v - len / 2));
    const [col, colOff] = place(X, into(warp(im.x + im.w / 2, xs, gx.of, X), iw, L, R)), [row, rowOff] = place(Y, into(warp(im.y + im.h / 2, ys, gy.of, Y), ih, U, D));
    ws.addImage(wb.addImage({ buffer: im.bytes, extension: im.ext === 'png' ? 'png' : 'jpeg' }), { tl: { nativeCol: col, nativeColOff: colOff, nativeRow: row, nativeRowOff: rowOff }, ext: { width: Math.round(iw), height: Math.round(ih) }, editAs: 'oneCell' });
  }
  for (const i of cutRows) if (i > 0 && i < nr) ws.getRow(i).addPageBreak();
  ws.pageSetup.printArea = `A$1:${ws.getColumn(nc).letter}$${nr}`;                  // ブックには $A$1:$Z$98 の形で入る
  return ws;
}

// models：帳票（1枚ずつ）。wb：足す先のブック
export function gridWorkbook(models, wb = book()) {
  for (const m of [].concat(models)) gridSheet(wb, m);
  return wb;
}
