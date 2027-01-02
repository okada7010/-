// 様式の帳票（施工体制台帳など、国土交通省の作成例の割り付け）を、印刷・PDF（SVG）と Excel に、同じ欄から作る。
// 欄は mm で置く（x・y・w・h）。Excel の列と行は、欄の端の位置から作るので、必要な数だけになる（細かい方眼にしない）。
//   box の o：k 値の名前（取り込みで使う。例 subs.0.name）　t 値の種類（text・date・pick・seal）　opts 選ぶ言葉　lab 見出し（均等に割り付ける）
//             al 左右（l・c・r・j 均等割り付け）　va 上下（t・m・b）　pt 字の大きさ（A4 に置いたとき）　b 線（既定は四方。'' 無し、'TRBL' の一部）　vert 縦書き　diag 斜線　bold
import { esc, fmtDate } from './util.js';
import { zenWidth, wrapZen } from './houkoku.js';
import { sealSvg } from './seal.js';
import { termSpans } from './nobreak.js';

const S = v => String(v ?? '');
export const r1 = n => Math.round(n * 10) / 10;
export const PT = 0.35278, LINE = 1.18;
const MIN = 3.2, PAD = 0.7;                             // pt → mm、行の高さ、これより小さくしない字、欄の左右の余白（mm）
export const PAPER = { A3: { W: 277, H: 188, scale: Math.SQRT2 }, A4: { W: 277, H: 188, scale: 1 }, A4T: { W: 190, H: 272, scale: 1 } };   // A3 は、A4 の割り付けを √2 倍して刷る
const RANK = 'DtM';
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
export const NO_DATE = '　　年　　月　　日';                                      // 日付が空欄のとき（手で書けるように）

export const pickText = (opts, v, sep = '　') => opts.map(o => (o === v ? '■' : '□') + o).join(sep);
// 長い文の折り返し：行の端まで入れる。行の頭に置けない字（）。、など）と、数字・英字の途中では切らない
const NOHEAD = /^[）」』】〕〉》、。，．・：；？！ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ)\],.:;?!%％]/, NOTAIL = /[（「『【〔〈《(\[]$/;
function flow(t, max) {
  const out = [], unit = [], parts = x => unit.push(...(x.match(/[A-Za-z0-9_.,:/\-]+|[０-９]+|[\s\S]/gu) || []));
  let at = 0;
  for (const [a, b] of termSpans(t, x => zenWidth(x) <= max)) { parts(t.slice(at, a)); unit.push(t.slice(a, b)); at = b; }   // 日付・期間・時刻は、ひとまとまり
  parts(t.slice(at));
  let cur = [];
  for (const u of unit) {
    if (cur.length && zenWidth(cur.join('') + u) > max) {
      let k = cur.length; while (k > 1 && (NOHEAD.test([...cur, u][k]) || NOTAIL.test(cur[k - 1]))) k--;
      if (k <= 1 && cur.length > 1) k = cur.length;
      out.push(cur.slice(0, k).join('')); cur = cur.slice(k);
    }
    cur.push(u);
    while (zenWidth(cur.join('')) > max && cur.length === 1 && u.length > 1) { let k = u.length; while (k > 1 && zenWidth(cur[0].slice(0, k)) > max) k--; if (k >= cur[0].length) break; out.push(cur[0].slice(0, k)); cur = [cur[0].slice(k)]; }
  }
  if (cur.length) out.push(cur.join(''));
  return out;
}
const wrap = (t, max) => { const w = wrapZen(t, max); return w.length <= 2 && !w.some(l => NOHEAD.test(l)) ? w : flow(t, max); };
// 日付・時刻が、行の途中で分かれていないか（分かれるなら、字を小さくする）
const whole = (text, lines) => termSpans(S(text), () => false).every(([a, b]) => { const t = S(text).slice(a, b).trim(); return lines.some(l => l.includes(t)); });
// 欄に入る字の大きさと、行の分け方。入りきらなければ over
export function fitText(text, w, h, pt) {
  const paras = S(text).split('\n'), room = w - PAD * 2;
  for (let p = pt; ; p = Math.max(MIN, p - 0.25)) {
    const max = Math.floor(room / (p * PT) * 2) / 2, lines = max < 1 ? paras : paras.flatMap(t => (t.trim() ? (zenWidth(t) <= max ? [t] : wrap(t, max)) : ['']));
    if (max >= 1 && lines.length * p * PT * LINE <= h + 0.2 && lines.every(t => zenWidth(t) <= max + 0.51) && (p <= MIN || whole(text, lines))) return { pt: p, lines, over: false };
    if (p <= MIN) return { pt: MIN, lines, over: true };
  }
}

// 欄の字の大きさを決める。縦書きは、1行（字の数だけ下へ並べる）
function fit(b) {
  if (b.t === 'seal') return;
  if (b.vert) { const n = [...b.v.replace(/\n/g, '')].length || 1, most = Math.min((b.h - 2) / n, b.w - 0.6) / PT, pt = Math.max(MIN, Math.min(b.pt0, most)); Object.assign(b, { pt, lines: [b.v], over: most < MIN - 0.01 }); return; }
  Object.assign(b, fitText(b.v, b.w, b.h, b.pt0));
}
export function page(name, paper = 'A3', { n = 1, foot = '' } = {}) {
  const { W, H, scale } = PAPER[paper], sh = { name, paper, W, H, scale, land: paper !== 'A4T', n, foot, boxes: [], lines: [] };
  sh.box = (x, y, w, h, v = '', o = {}) => {
    const b = { x: r1(x), y: r1(y), w: r1(r1(x + w) - r1(x)), h: r1(r1(y + h) - r1(y)), b: 'TRBL', pt: 6.6, al: o.lab ? 'j' : 'c', va: 'm', t: 'text', ...o };
    b.v = b.t === 'date' ? (isYmd(v) ? fmtDate(v) : S(v) || NO_DATE) : b.t === 'pick' ? pickText(b.opts, S(v), b.sep) : S(v);
    b.pt0 = b.pt; fit(b);
    sh.boxes.push(b); return b;
  };
  sh.line = (x1, y1, x2, y2, s = 't') => sh.lines.push({ x1: r1(Math.min(x1, x2)), y1: r1(Math.min(y1, y2)), x2: r1(Math.max(x1, x2)), y2: r1(Math.max(y1, y2)), s });
  sh.frame = (x, y, w, h, s = 'M') => { sh.line(x, y, x + w, y, s); sh.line(x, y + h, x + w, y + h, s); sh.line(x, y, x, y + h, s); sh.line(x + w, y, x + w, y + h, s); };
  return sh;
}

// 1.2mm より近い区切りは、1つにそろえる（Excel の列・行が、細かくなりすぎないように）
export function snap(sh, near = 1.2) {
  const near1 = (list, end) => { const m = new Map(); let base = null; for (const v of [...new Set([0, ...list])].sort((p, q) => p - q)) { if (base == null || v - base >= near) base = v; m.set(v, end - v < near ? end : base); } return m; };
  const far = b => [r1(b.x + b.w), r1(b.y + b.h)];
  const mx = near1([...sh.boxes.flatMap(b => [b.x, far(b)[0]]), ...sh.lines.flatMap(l => [l.x1, l.x2])], sh.W), my = near1([...sh.boxes.flatMap(b => [b.y, far(b)[1]]), ...sh.lines.flatMap(l => [l.y1, l.y2])], sh.H);
  for (const b of sh.boxes) { const [r, e] = far(b); b.x = mx.get(b.x); b.y = my.get(b.y); b.w = r1(mx.get(r) - b.x); b.h = r1(my.get(e) - b.y); fit(b); }
  for (const l of sh.lines) { l.x1 = mx.get(l.x1); l.x2 = mx.get(l.x2); l.y1 = my.get(l.y1); l.y2 = my.get(l.y2); }
  return sh;
}
// 欄の端から、列・行の区切りと、区切りごとの線を求める（H：横の線 [y の番号][x の番号]、V：縦の線 [x の番号][y の番号]）
export function lattice(sh) {
  const uniq = a => [...new Set(a)].sort((p, q) => p - q);
  const xs = uniq([0, sh.W, ...sh.boxes.flatMap(b => [b.x, r1(b.x + b.w)]), ...sh.lines.flatMap(l => [l.x1, l.x2])]);
  const ys = uniq([0, ...sh.boxes.flatMap(b => [b.y, r1(b.y + b.h)]), ...sh.lines.flatMap(l => [l.y1, l.y2])]);
  const X = new Map(xs.map((v, n) => [v, n])), Y = new Map(ys.map((v, n) => [v, n])), H = {}, V = {};
  const set = (o, a, b, s) => { const k = `${a},${b}`; if (!o[k] || RANK.indexOf(s) > RANK.indexOf(o[k])) o[k] = s; };
  const hor = (y, a, b, s) => { for (let c = X.get(a); c < X.get(b); c++) set(H, Y.get(y), c, s); }, ver = (x, a, b, s) => { for (let r = Y.get(a); r < Y.get(b); r++) set(V, X.get(x), r, s); };
  for (const b of sh.boxes) {
    const r = r1(b.x + b.w), e = r1(b.y + b.h);
    if (b.b.includes('T')) hor(b.y, b.x, r, 't'); if (b.b.includes('B')) hor(e, b.x, r, 't'); if (b.b.includes('L')) ver(b.x, b.y, e, 't'); if (b.b.includes('R')) ver(r, b.y, e, 't');
  }
  for (const l of sh.lines) { if (l.y1 === l.y2) hor(l.y1, l.x1, l.x2, l.s); else ver(l.x1, l.y1, l.y2, l.s); }
  return { xs, ys, X, Y, H, V };
}

// ── 印刷・PDF ──
// 文字の指定は、様式の文字だけに当てる（印の絵の字は、印の側の朱色・明朝のまま）
export const GRID_CSS = `
.rp .grs { display: block; margin: 0 auto; background: #fff; }
.rp .grs > g > text { font-family: "ＭＳ ゴシック", "MS Gothic", "IPAGothic", "Osaka-Mono", "Noto Sans Mono CJK JP", monospace; fill: #000; white-space: pre; }
.rp .grs > g > text.b { font-weight: 700; }
`;
const f2 = n => +n.toFixed(2);
function textSvg(b) {
  if (!b.v) return '';
  const fs = b.pt * PT, lh = fs * LINE, cls = b.bold ? ' class="b"' : '';
  const el = (x, y, t, anchor, dx) => `<text${cls} x="${dx || f2(x)}" y="${f2(y)}" font-size="${f2(fs)}"${anchor ? ` text-anchor="${anchor}"` : ''}>${esc(t)}</text>`;
  if (b.vert) {
    const ch = [...b.v.replace(/\n/g, '')], step = Math.min(b.h / ch.length, fs * 1.25), top = b.y + (b.h - step * ch.length) / 2;
    return ch.map((c, k) => el(b.x + b.w / 2, top + step * (k + 0.5) + fs * 0.36, c === 'ー' ? '｜' : c, 'middle')).join('');
  }
  const total = lh * b.lines.length, top = b.va === 't' ? b.y + 0.4 : b.va === 'b' ? b.y + b.h - total - 0.3 : b.y + (b.h - total) / 2;
  return b.lines.map((t, k) => {
    const y = top + lh * k + fs * 0.96;
    if (b.al === 'j' && b.lines.length === b.v.split('\n').length && [...t].length > 1) {      // 均等割り付け：字の間をそろえて広げる
      const ch = [...t.replace(/[\s　]/g, '')], ws = ch.map(c => zenWidth(c) * fs), free = b.w - 2.4 - ws.reduce((p, q) => p + q, 0), gap = Math.max(0, Math.min(free / (ch.length - 1), fs * 3));
      let x = b.x + (b.w - ws.reduce((p, q) => p + q, 0) - gap * (ch.length - 1)) / 2;
      return el(0, y, ch.join(''), '', ch.map((_, n) => { const at = f2(x); x += ws[n] + gap; return at; }).join(' '));
    }
    return b.al === 'l' ? el(b.x + PAD, y, t) : b.al === 'r' ? el(b.x + b.w - PAD, y, t, 'end') : el(b.x + b.w / 2, y, t, 'middle');
  }).join('');
}
const STROKE = { t: 'stroke-width=".22"', M: 'stroke-width=".45"', D: 'stroke-width=".22" stroke-dasharray="1 .8"' };
export function pageSvg(sh) {
  const { xs, ys, H, V } = lattice(sh), seg = [];
  const run = (o, i, len, put) => { for (let a = 0; a < len;) { const s = o[`${i},${a}`]; let e = a + 1; while (e < len && o[`${i},${e}`] === s) e++; if (s) put(a, e, s); a = e; } };
  ys.forEach((y, r) => run(H, r, xs.length - 1, (a, e, s) => seg.push(`<line x1="${xs[a]}" y1="${y}" x2="${xs[e]}" y2="${y}" ${STROKE[s]}/>`)));
  xs.forEach((x, c) => run(V, c, ys.length - 1, (a, e, s) => seg.push(`<line x1="${x}" y1="${ys[a]}" x2="${x}" y2="${ys[e]}" ${STROKE[s]}/>`)));
  const body = sh.boxes.map(b => {
    if (b.t === 'seal') { const z = Math.min(b.w, b.h) - 1; return b.v ? sealSvg(b.v).replace(/^<svg /, `<svg x="${f2(b.x + (b.w - z) / 2)}" y="${f2(b.y + (b.h - z) / 2)}" width="${f2(z)}" height="${f2(z)}" `) : ''; }
    return textSvg(b) + (b.diag ? `<line x1="${b.x}" y1="${b.y}" x2="${f2(b.x + b.w)}" y2="${f2(b.y + b.h)}" stroke-width=".15"/>` : '');
  }).join('');
  const foot = sh.foot ? textSvg({ x: 0, y: sh.H - 3, w: sh.W, h: 3, al: 'r', va: 'm', pt: 5, v: sh.foot, lines: [sh.foot] }) : '';
  return `<svg class="grs" xmlns="http://www.w3.org/2000/svg" viewBox="-0.3 -0.3 ${f2(sh.W + 0.6)} ${f2(sh.H + 0.6)}" style="width:${sh.W}mm;height:${sh.H}mm" stroke="#000" fill="none"><g stroke-linecap="square">${seg.join('')}</g><g stroke="none">${body.replace(/<line /g, '<line stroke="#000" ')}</g>${foot ? `<g stroke="none">${foot}</g>` : ''}</svg>`;
}
export const pagesHtml = pages => `<div class="rp" lang="ja">${pages.map(sh => `<div class="sheet">${pageSvg(sh)}</div>`).join('')}</div>`;

// 欄に入りきらない（いちばん小さい字でもはみ出す）もの
export const gridOver = pages => pages.flatMap(sh => sh.boxes.filter(b => b.over && b.k).map(b => ({ page: sh.n, k: b.k, v: b.v })));
