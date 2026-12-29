// 帳票（HTML）を、印刷の画面を出さずに PDF にする（「保存」で、作った資料をまとめて出すときに使う）。
//   帳票を画像にして、1ページに1枚ずつ置く（core/pdf.js）。見た目は「印刷・PDF」と同じ。文字は選べない
//   罫線は、画像に入れず、その上に「塗りの長方形」で描く。画像の中の細い線は、PDF を見る倍率によって線ごとに太さ・濃さが変わる（縮めるときに、にじむ）ため。
//   罫線の位置は、ブラウザが実際に描いた「罫線だけの絵」から取り出す（表の罫線の重なり・太い線・色の違う線・点線も、描かれたとおりになる）
import { PRINT_CSS, fitRows, fitTables } from '../core/report.js';
import { imagesToPdf, pageSlices, traceRects, pageContent } from '../core/pdf.js';

// 画像の側：罫線を透明にする（丸い枠・回した枠は、長方形にできないので、画像に残す → data-rb の印）
const CSS_NO_LINES = '*:not([data-rb]), *:not([data-rb])::before, *:not([data-rb])::after { border-color: transparent !important; }';
// 罫線の側：罫線のほかは、全部見えなくする（地の色・文字・絵）。絵を隠す指定は、帳票の中だけに効かせる（外側の svg まで隠さない）
export const CSS_LINES_ONLY = '*, *::before, *::after { background: none !important; -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; text-shadow: none !important; box-shadow: none !important; }'
  + ' *::marker { color: transparent !important; } .host img, .host svg, .host canvas { visibility: hidden !important; } [data-rb], [data-rb]::before, [data-rb]::after { border-color: transparent !important; }';
const MAX_TRACE_PX = 24e6; // 罫線だけの絵の大きさの上限（これを超えるときは、粗くする）

async function deflate(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
  w.write(u8); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

export const MM = 96 / 25.4;
const PT = 72 / 25.4;
const SIZE = { A4: [210, 297], A3: [297, 420] };
const BASE = '* { box-sizing: border-box; } .host { margin: 0; background: #fff; font-variant-numeric: tabular-nums; }'; // 画面の共通の指定のうち、帳票に効くもの

// 帳票を、画面の外で組む入れ物。パソコンの表示倍率（Windows の 125%・150%、ブラウザの拡大）に左右されない大きさで組む。
//   ブラウザは、罫線の太さを、画面の点の数に合わせて丸める（125% なら、1px の線は 0.8px になる）。一方、PDF に入れる絵は、いつも倍率 100% で組まれる。
//   そのまま測ると、行が進むほど位置がずれて、ページの下の罫線が切れる。倍率を打ち消して組めば、どのパソコンでも、絵と同じ位置になる
//   （iPhone などの Safari は、倍率がいつも整数でこのずれが出ず、縮めると文字に最小の大きさの制限がかかるので、何もしない）
export const flat = () => { const d = window.devicePixelRatio || 1; return Number.isInteger(d) && !/Chrome\//.test(navigator.userAgent) ? 1 : 1 / d; };
export function newHost(html, width) {
  const host = document.createElement('div');
  host.className = 'host';
  Object.assign(host.style, { position: 'fixed', left: '-99999px', top: '0', visibility: 'hidden', width: `${width}px`, zoom: String(flat()) });
  host.innerHTML = html;
  document.body.append(host);
  return host;
}
// 帳票の中の px で測る（getBoundingClientRect は、打ち消した分だけ縮んだ値を返す。返さない古いブラウザでは、そのまま）
export function ruler(host) {
  const k = host.getBoundingClientRect().width / parseFloat(host.style.width) || 1;
  const fix = r => ({ left: r.left / k, top: r.top / k, right: r.right / k, bottom: r.bottom / k, width: r.width / k, height: r.height / k });
  return el => fix(el.getBoundingClientRect ? el.getBoundingClientRect() : el);
}

// 文の行と行の間（1つの欄の中で上下に並ぶ、2つの行のまん中）。横に並ぶほかの欄の字・写真にかかる所は入れない（字が半分に切れるため）
function lineGaps(host, R, top0) {
  const mine = new Map(), all = [], walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT), rg = document.createRange(), size = new Map();
  for (let n; (n = walk.nextNode());) {
    const el = n.parentElement, box = n.data.trim() && el.closest('td, th, .tx');
    if (!box) continue;
    if (!size.has(el)) size.set(el, parseFloat(getComputedStyle(el).fontSize) * 0.55);
    rg.selectNodeContents(n);
    for (const q of [...rg.getClientRects()].map(R)) { const m = (q.top + q.bottom) / 2 - top0, s = [m - size.get(el), m + size.get(el)]; all.push(s); mine.has(box) ? mine.get(box).push(s) : mine.set(box, [s]); }
  }
  for (const im of host.querySelectorAll('img, svg')) { const q = R(im); all.push([q.top - top0, q.bottom - top0]); }
  const merge = L => { const o = []; for (const [a, b] of L.sort((x, y) => x[0] - y[0])) { if (o.length && a <= o.at(-1)[1]) o.at(-1)[1] = Math.max(o.at(-1)[1], b); else o.push([a, b]); } return o; };
  const ink = merge(all.map(s => [...s])), out = [];
  for (const L of mine.values()) {
    const m = merge(L);
    for (let k = 1; k < m.length; k++) {
      const lo = m[k - 1][1], hi = m[k][0];                                       // この欄の、行と行の間。ほかの欄の字の無い所を探す
      let i = 0, j = ink.length; while (i < j) { const c = (i + j) >> 1; if (ink[c][1] <= lo - 0.01) i = c + 1; else j = c; }
      for (; i < ink.length && ink[i][0] < hi; i++) { const a = Math.max(lo, ink[i][1]), b = Math.min(hi, ink[i + 1]?.[0] ?? hi); if (b - a >= 0) out.push((a + b) / 2); }
    }
  }
  return out;
}

// ページを分けてよい位置を集める（印刷と同じ考え方：ひとまとまりの途中では分けない）。
//   cuts：まとまりの境目（1つの欄・作業指示書の1枠・一覧の表の1行・写真の段）
//   fine：まとまりの中の境目（欄の中の表の行・文の行）。まとまりが1ページより長いときだけ使う。上のセルが下の行までまたがっている途中（rowspan）は入れない
export function cutPoints(host) {
  const R = ruler(host), top0 = R(host).top, y = el => R(el).top - top0;
  const cuts = [], fine = [], forced = [];
  for (const el of host.querySelectorAll('.sec, .fm > *, .sheet > *, tbody.blk, .fs-note, .form-no')) cuts.push(y(el));
  for (const el of host.querySelectorAll('.sb > *, figure')) fine.push(y(el));
  fine.push(...lineGaps(host, R, top0));
  for (const tb of host.querySelectorAll('table')) {
    const to = tb.closest('.sec') || tb.querySelector('tbody.blk') ? fine : cuts; // 欄の外にある表（一覧の帳票）は、1行がひとまとまり
    let hold = 0;
    for (const tr of tb.rows) {
      if (hold <= 0 && tr.parentElement.tagName !== 'THEAD') to.push(y(tr));
      hold = Math.max(hold - 1, ...[...tr.cells].map(c => (c.rowSpan || 1) - 1));
    }
  }
  [...host.querySelectorAll('.sheet')].slice(1).forEach(s => forced.push(y(s)));
  // shared：上の罫線を、前のまとまりと分け合っている境目（表の行と行の間・重ねて並べた欄と欄の間）。ここで切ると、前のページの下の線がなくなるので、あとで足す
  const shared = new Set();
  for (const tb of host.querySelectorAll('table')) [...tb.rows].slice(1).forEach(tr => shared.add(Math.round(y(tr))));
  for (const el of host.querySelectorAll('.sec')) {
    const pv = el.previousElementSibling;
    if (pv?.classList.contains('sec') && R(pv).bottom - R(el).top > 0.5) shared.add(Math.round(y(el)));
  }
  return { cuts, fine, forced, shared };
}

// 丸い枠・回した枠に印を付ける（罫線を長方形にできないもの。画像の側に残す）
export function markCurved(host) {
  for (const el of host.querySelectorAll('*')) {
    if (el.hasAttribute('data-rb') || el.closest('svg')) continue;
    const cs = getComputedStyle(el);
    const round = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius].some(v => parseFloat(v) > 0);
    if (cs.transform && cs.transform !== 'none') { el.setAttribute('data-rb', ''); el.querySelectorAll('*').forEach(c => c.setAttribute('data-rb', '')); }
    else if (round) el.setAttribute('data-rb', '');
  }
}

// ページの境目の罫線を整える。境目の横線は、前のページの下か、次のページの頭の、どちらかにしか入らない（または、2つのページに半分ずつ分かれる）。
//   両方のページに、同じ線を、もとの太さで引く（前のページは下の端、次のページは上の端）
function closeLines(prev, next) {
  const sB = next.sB, line = r => r[3] <= 2 * sB + 1 && r[2] >= 8 * sB;            // 横の罫線（細くて長い）
  const tops = next.rects.filter(r => line(r) && r[1] < sB);                        // 次のページの頭にある線
  const ends = prev.rects.filter(r => line(r) && r[1] + r[3] > prev.hpx - sB);      // 前のページの下の端にある線
  const same = (a, b) => a[0] === b[0] && a[2] === b[2] && a[4] === b[4];
  for (const R of tops) {
    const Q = ends.find(q => same(q, R));
    const t = Q && Q[1] + Q[3] === prev.hpx && R[1] === 0 ? Q[3] + R[3] : R[3];     // 半分ずつに分かれていたら、合わせた太さ
    if (Q) { Q[1] = prev.hpx - t; Q[3] = t; } else prev.rects.push([R[0], prev.hpx - t, R[2], t, R[4]]);
    R[1] = 0; R[3] = t;
  }
  for (const Q of ends) if (!tops.some(r => same(r, Q))) next.rects.push([Q[0], 0, Q[2], Q[3], Q[4]]);
}

// 帳票（host）を、SVG の中の HTML として絵にする関数を返す（フォントは、この PC のものが使われる）。extra：足す CSS
// canvas → 画像の中身（JPEG・PNG）。その場で作る（toDataURL）。
//   toBlob は、ブラウザの手が空いた時に回す作りのため、タブが裏にあるときなどに、1枚ごとに1秒ほど待たされることがある（資料が多い「保存」で効く）
export function canvasBytes(cv, type, q) {
  const url = cv.toDataURL(type, q);
  if (!url.startsWith(`data:${type};base64,`)) throw new Error('このブラウザでは、帳票を画像にできませんでした。');
  const bin = atob(url.slice(url.indexOf(',') + 1)), out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

export function hostPicture(host, lw, total) {
  // 目に見えない制御文字（Word などから貼った行内の改行）は、SVG に入れると絵にできないので、除く
  const body = new XMLSerializer().serializeToString(host).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/ style="[^"]*"/, ` style="width:${lw}px"`);
  return async extra => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lw}" height="${total}"><foreignObject x="0" y="0" width="${lw}" height="${total}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${(BASE + PRINT_CSS + extra).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${body}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    return img;
  };
}

// 帳票（HTML。何枚かずつに分けた配列でもよい）→ PDF
export async function htmlToPdf(html, opt = {}) { return imagesToPdf(await htmlToPages(html, opt), { title: opt.title || '' }); }

// 1つの欄が次のページへ続くとき、枠を閉じる：境目をまたぐ縦線の、左の端から右の端まで、両方のページに横線を引く
function closeFrame(prev, next) {
  const { sB } = next, tall = r => r[2] <= 2 * sB + 1 && r[3] > 4 * sB;
  const down = prev.rects.filter(r => tall(r) && r[1] + r[3] >= prev.hpx - 2 * sB), up = next.rects.filter(r => tall(r) && r[1] <= 2 * sB);
  const both = down.filter(a => up.some(b => Math.abs(a[0] - b[0]) <= 1));
  if (both.length < 2) return;
  const x0 = Math.min(...both.map(r => r[0])), x1 = Math.max(...both.map(r => r[0] + r[2])), L = both.find(r => r[0] === x0);
  prev.rects.push([x0, prev.hpx - sB, x1 - x0, sB, L[4]]); next.rects.push([x0, 0, x1 - x0, sB, L[4]]);
}

// 帳票 → PDF のページ（core/pdf.js の imagesToPdf に渡す形）。ほかの帳票のページとつなげて、1つの PDF にできる
export async function htmlToPages(html, opt = {}) {
  if (!Array.isArray(html)) return pagesOf(html, opt);
  const out = [];
  for (const x of html) out.push(...await pagesOf(x, opt));
  return out;
}
async function pagesOf(html, { landscape = false, paper = 'A4', fit = false } = {}) {
  const a3 = paper === 'A3', margin = a3 ? 14 : 10;
  const [sw, sh] = SIZE[a3 ? 'A3' : 'A4'], pw = landscape ? sh : sw, ph = landscape ? sw : sh;   // 紙（mm）
  const k0 = a3 ? 1.414 : 1;                                                                    // A3 は、A4 の版面をそのまま大きくする（印刷と同じ）
  const W = (pw - margin * 2) / k0 * MM, H = (ph - margin * 2) / k0 * MM;                       // 版面（A4 相当の px）
  const host = newHost(html, W);
  try {
    await Promise.all([...host.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
    fitTables(host);
    let z = 1;
    if (fit) {
      const hNow = () => host.scrollHeight;
      fitRows(host, () => hNow() > H - 6);
      if (hNow() > H - 6) {
        const hAt = v => { host.style.width = `${W / v}px`; return hNow(); };
        let lo = Math.max(0.3, (H - 6) / hNow()), hi = Math.min(1, (H - 6) / hAt(lo));
        for (let n = 0; n < 6 && hi - lo > 0.01; n++) { const mid = (lo + hi) / 2; if (hAt(mid) * mid <= H - 6) lo = mid; else hi = mid; }
        z = lo;
      }
      host.style.width = `${W / z}px`;
    }
    const lw = W / z, total = host.scrollHeight;                 // 組んだときの幅と高さ（px）
    const { cuts, fine, forced, shared } = fit ? { cuts: [], fine: [], forced: [], shared: new Set() } : cutPoints(host);
    const slices = fit ? [[0, total]] : pageSlices(total, H / z, cuts, forced, fine);
    markCurved(host);
    const picture = hostPicture(host, lw, total);
    const s = (a3 ? 3 : 2) * z;                                   // 絵の細かさ（A4 で約 190dpi）
    const jpegOf = async (img, y0, y1) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(lw * s); cv.height = Math.max(1, Math.round((y1 - y0) * s));
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(s, 0, 0, s, 0, -y0 * s);
      g.drawImage(img, 0, 0);
      const out = { jpeg: canvasBytes(cv, 'image/jpeg', 0.9), pw: cv.width, ph: cv.height };
      cv.width = cv.height = 0;
      return out;
    };
    // 罫線だけの絵から、罫線の長方形を取り出す（倍率は 2 倍。1px の罫線が、ちょうど 2 ピクセルになる）。できなかったら null
    const maxH = Math.max(...slices.map(([a, b]) => b - a));
    const sB = lw * 2 * maxH * 2 <= MAX_TRACE_PX ? 2 : 1;
    const linesOf = (img, y0, y1) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(lw * sB); cv.height = Math.max(1, Math.round((y1 - y0) * sB));
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.setTransform(sB, 0, 0, sB, 0, -y0 * sB);
      g.drawImage(img, 0, 0);
      const rects = traceRects(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
      const out = rects && { rects, sB, hpx: cv.height };
      cv.width = cv.height = 0;
      return out;
    };
    let lines = null;
    try {
      const only = await picture(CSS_LINES_ONLY);
      lines = slices.map(([y0, y1]) => linesOf(only, y0, y1));
      if (lines.some(l => !l)) lines = null;
    } catch { lines = null; }
    if (lines) slices.forEach(([y0], k) => { if (k && shared.has(Math.round(y0))) closeLines(lines[k - 1], lines[k]); if (k) closeFrame(lines[k - 1], lines[k]); });
    const img = await picture(lines ? CSS_NO_LINES : '');           // 罫線を取り出せなかったときは、これまでどおり、罫線も絵の中に入れる
    const f = z * k0 / MM * PT, M = margin * PT;                    // 帳票の 1px → 紙の pt
    const pages = [];
    for (const [k, [y0, y1]] of slices.entries()) {
      const p = { w: pw * PT, h: ph * PT, x: M, y: M, iw: (pw - margin * 2) * PT, ih: (y1 - y0) * z * k0 / MM * PT, ...await jpegOf(img, y0, y1) };
      if (lines) {
        const q = f / lines[k].sB;
        const raw = new TextEncoder().encode(pageContent(p, lines[k].rects.map(([x, y, w, h, c]) => [M + x * q, M + y * q, w * q, h * q, c])));
        const packed = await deflate(raw).catch(() => null);
        p.content = packed || raw; p.flate = !!packed;
      }
      pages.push(p);
    }
    return pages;
  } finally { host.remove(); }
}
