// 帳票（HTML）を、印刷・PDF と同じ見た目の Excel にする。
//   帳票を画面の外で組んで、文字・地の色・罫線・絵（印・写真）の位置を測る → core/grid_xlsx.js が、Excel の方眼に置く。
//   文字：折り返した文は、文ごと1つのセルに入れて、Excel の側で折り返す（あとから直しやすいように。Ver1.28。前は、画面の1行ごとに分けていた）。
//     1つの欄は1つのセル。長い本文（10 行より多い、または改ページをまたぐ）だけは、改行ごとに行を分ける
//   罫線：PDF と同じく、ブラウザが実際に描いた「罫線だけの絵」から取り出す（表の罫線の重なり・消した線も、描かれたとおり）
//   改ページ：PDF と同じ位置
import { pageSlices, traceRects } from '../core/pdf.js';
import { gridSheet } from '../core/grid_xlsx.js';
import { book } from '../core/xlsx.js';
import { cutPoints, hostPicture, markCurved, canvasBytes, CSS_LINES_ONLY, MM } from './pdfout.js';
import { fitTables } from '../core/report.js';

const hex = n => '#' + (n >>> 0).toString(16).padStart(6, '0');
// 'rgb(31, 56, 100)'・'rgba(0, 0, 0, 0)' → { c: '#1f3864', a: 1 }
function colorOf(s) {
  const m = /rgba?\(([^)]+)\)/.exec(s || '');
  if (!m) return null;
  const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  return { c: hex(p[0] << 16 | p[1] << 8 | p[2]), a: p.length > 3 ? p[3] : 1 };
}
const alignOf = cs => {
  const a = cs.textAlign;
  if (/center/.test(a)) return 'center';
  if (/right|end/.test(a)) return 'right';
  return a === 'justify' && cs.textAlignLast === 'justify' ? 'justify' : 'left';
};
const isCell = el => el.tagName === 'TD' || el.tagName === 'TH';
const isPic = el => /^(svg|img|canvas)$/i.test(el.tagName);
const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim());

// 帳票の中の、文字の箱・地の色・絵を集める（位置は、帳票の左上からの px）
//   cutsAt：改ページの位置（px）
function measure(host, cutsAt = []) {
  const root = host.querySelector('.rp') || host, R0 = host.getBoundingClientRect();
  const box = r => ({ x: r.left - R0.left, y: r.top - R0.top, w: r.width, h: r.height });
  const texts = [], fills = [], pics = [], range = document.createRange();
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // 中が文字だけ（改行・字の飾りのほかに、箱になる子がない）
  const inlineOnly = el => {
    for (const c of el.querySelectorAll('*')) {
      if (c.tagName === 'BR') continue;
      if (isPic(c)) return false;
      const d = getComputedStyle(c).display;
      if (!/^inline/.test(d) && d !== 'contents') return false;
    }
    return true;
  };
  // 文字を、画面で折り返されたとおりの行に分ける：[{ text, top, bottom, left, right, runs: [{ text, el（その字の要素）}] }]
  //   hard：この行の前にある改行（<br>・改行の字）の数。0 なら、画面の幅で折り返しただけ
  const linesOf = nodes => {
    const out = []; let cur = null, br = 0;
    for (const n of nodes) {
      if (n.nodeType !== 3) { br++; continue; }
      const t = n.data;
      for (let i = 0; i < t.length;) {
        const ch = String.fromCodePoint(t.codePointAt(i));
        range.setStart(n, i); range.setEnd(n, i + ch.length);
        i += ch.length;
        const r = range.getClientRects()[0];
        if (!r || (/\s/.test(ch) && r.width === 0)) { if (ch === '\n' && /^pre/.test(getComputedStyle(n.parentElement).whiteSpace)) br++; else if (cur && ch === ' ') cur.sp = true; continue; }   // まとめられた空白・改行
        if (!cur || r.top >= cur.bottom - 2) { cur = { hard: out.length ? br : 0, text: '', top: r.top, bottom: r.bottom, left: r.left, right: r.right, runs: [] }; out.push(cur); br = 0; }
        cur.text += ch; cur.top = Math.min(cur.top, r.top); cur.bottom = Math.max(cur.bottom, r.bottom);
        if (ch.trim()) { cur.left = Math.min(cur.left, r.left); cur.right = Math.max(cur.right, r.right); }
        const last = cur.runs.at(-1);
        if (last && last.el === n.parentElement) last.text += ch; else cur.runs.push({ text: ch, el: n.parentElement });
      }
    }
    for (const l of out) { l.text = l.text.replace(/[ \t\u3000]+$/, ''); const u = l.runs.at(-1); if (u) u.text = u.text.replace(/[ \t\u3000]+$/, ''); }
    return out.filter(l => l.text.trim());
  };
  const textNodes = el => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), a = []; for (let n; (n = w.nextNode());) if (n.nodeType === 3 || n.tagName === 'BR') a.push(n); return a; };
  const styleOf = el => { const cs = getComputedStyle(el), c = colorOf(cs.color); return { size: parseFloat(cs.fontSize) || 12.7, bold: (+cs.fontWeight || 400) >= 600, color: c ? c.c : '#000000' }; };
  // 1行ぶんの文字の箱。字の大きさ・太さ・色が途中で変わるときは、字ごとの書式（runs）を付ける
  const lineBox = (l, b, align, valign) => {
    const us = l.runs.filter(u => u.text).map(u => ({ text: u.text, ...styleOf(u.el) }));
    const main = us.find(u => u.text.trim()) || us[0];
    const mixed = us.some(u => u.size !== main.size || u.bold !== main.bold || u.color !== main.color);
    const gap = align === 'right' ? b.x + b.w - (l.right - R0.left) : l.left - R0.left - b.x;       // 箱の端から字までの余白 → 字下げ
    return { ...b, text: l.text, size: main.size, bold: main.bold, color: main.color, align, valign, wrap: false, tw: l.right - l.left, indent: gap >= 4 ? Math.max(1, Math.round(gap / 9)) : 0, ...(mixed ? { runs: us } : {}) };
  };
  // 文字の箱を足す。b：箱（px）。折り返した文は、1行ずつの箱にする
  const addText = (nodes, b, align, valign) => {
    const ls = linesOf(nodes);
    if (!ls.length) return;
    if (ls.length === 1) { texts.push(lineBox(ls[0], b, align, valign === 'top' && b.h < 2.4 * (ls[0].bottom - ls[0].top) ? 'middle' : valign)); return; }
    const pitch = Math.min(...ls.slice(1).map((l, k) => l.top - ls[k].top).filter(d => d > 2), 1e9), used = ls.at(-1).bottom - ls[0].top;
    if (valign === 'top' && b.h - used < 1.4 * pitch) valign = 'middle';             // 欄いっぱいに入っている文は、上下のまん中（上に貼り付いて見えないように）
    // 折り返しただけの行はつなげる。改行はそのまま残す
    const join = part => {
      const l = { ...part[0], text: '', runs: [] };
      part.forEach((x, k) => {
        const gap = !k ? '' : x.hard ? '\n'.repeat(x.hard) : part[k - 1].sp ? ' ' : '';
        l.text += gap + x.text; l.left = Math.min(l.left, x.left); l.right = Math.max(l.right, x.right); l.bottom = x.bottom;
        x.runs.forEach((u, j) => { const t = (j ? '' : gap) + u.text, last = l.runs.at(-1); if (last && last.el === u.el) last.text += t; else l.runs.push({ ...u, text: t }); });
      });
      return l;
    };
    const items = []; for (const l of ls) if (l.hard || !items.length) items.push([l]); else items.at(-1).push(l);   // 改行ごとのまとまり
    const split = items.length > 1 && (ls.length > 10 || cutsAt.some(y => y > b.y + 1 && y < b.y + b.h - 1));
    if (!split) { texts.push({ ...lineBox(join(ls), b, align, valign), wrap: true }); return; }
    items.forEach((it, k) => {
      const top = k ? it[0].top - R0.top - 1 : Math.min(b.y, it[0].top - R0.top - 1), end = k + 1 < items.length ? items[k + 1][0].top - R0.top - 1 : b.y + b.h;
      const h = Math.max(1, Math.min(end - top, pitch * it.length + (k + 1 < items.length ? 0 : 4)));      // 空の行は、空の行のまま残す
      texts.push({ ...lineBox(join(it), { x: b.x, w: b.w, y: top, h }, align, 'middle'), wrap: it.length > 1 });
    });
  };
  const vOf = (el, cs, one) => {
    if (isCell(el)) return cs.verticalAlign === 'middle' ? 'middle' : cs.verticalAlign === 'bottom' ? 'bottom' : 'top';
    if (/flex/.test(cs.display)) return /center|baseline/.test(cs.alignItems) ? 'middle' : /end/.test(cs.alignItems) ? 'bottom' : 'top';
    return one ? 'middle' : 'top';
  };
  // 文字だけの要素：まわりの「入れ物」（子がこれ1つだけの箱）まで広げて、1つのセルにする
  const leaf = el => {
    let holder = el;
    while (!isCell(holder)) {
      const p = holder.parentElement;
      if (!p || p === root || p.classList.contains('sheet') || p.children.length !== 1 || ownText(p)) break;
      holder = p;
    }
    const hs = getComputedStyle(holder), r = holder.getBoundingClientRect(), b = box(r);
    let align = alignOf(getComputedStyle(el)), valign = vOf(holder, hs, r.height < 2.2 * (parseFloat(hs.fontSize) || 12.7));
    const p = holder.parentElement, ps = p && getComputedStyle(p);
    if (holder === el && !isCell(el) && ps && /flex/.test(ps.display) && !/column/.test(ps.flexDirection) && p.children.length > 1) {
      // 横に並べた箱（題と日付など）：高さは親にそろえる。幅は、次の箱の手前まで（最後の箱は、右に寄せる）
      const pr = p.getBoundingClientRect(), nx = el.nextElementSibling;
      b.y = pr.top - R0.top; b.h = pr.height; valign = 'middle';
      if (nx) b.w = Math.max(b.w, nx.getBoundingClientRect().left - r.left - 1);
      else if (/between|end/.test(ps.justifyContent)) align = 'right';
    }
    addText(textNodes(el), b, align, valign);
  };
  const walk = el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    const r = el.getBoundingClientRect();
    if (isPic(el)) { if (r.width > 1 && r.height > 1) pics.push({ el, ...box(r), fit: cs.objectFit }); return; }
    if (el.tagName === 'BR') return;
    const bg = colorOf(cs.backgroundColor);
    if (bg && bg.a > 0.5 && r.width > 0.5 && r.height > 0.5) {
      const f = { ...box(r), color: bg.c, ...(el.closest('.gf-stamp') ? { strong: true } : {}) };   // 押印欄：3つの欄の幅がそろうように、境目を優先する
      if (bg.c !== '#ffffff' || fills.some(x => x.color !== '#ffffff' && hit(x, f))) fills.push(f);   // 白は、色の上に重なるときだけ
    }
    if (el.textContent.trim() && inlineOnly(el)) { leaf(el); return; }
    // 箱の子と並べて、じかに書いた文字
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      range.selectNodeContents(n);
      addText([n], box(range.getBoundingClientRect()), alignOf(cs), 'middle');
    }
    for (const c of el.children) walk(c);
  };
  walk(root);
  return { texts, fills, pics };
}

// 絵（印の SVG・写真）を、Excel に貼る画像にする
async function picImage(p) {
  const el = p.el, cv = document.createElement('canvas'), g = cv.getContext('2d');
  if (/^svg$/i.test(el.tagName)) {
    const k = 4, c = el.cloneNode(true);
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', p.w * k); c.setAttribute('height', p.h * k);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c));
    await img.decode();
    cv.width = Math.round(p.w * k); cv.height = Math.round(p.h * k);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return { x: p.x, y: p.y, w: p.w, h: p.h, bytes: await canvasBytes(cv, 'image/png'), ext: 'png' };
  }
  const nw = el.naturalWidth || el.width, nh = el.naturalHeight || el.height;
  if (!nw || !nh) return null;
  let { x, y, w, h } = p;
  if (p.fit === 'contain' || p.fit === 'scale-down') {               // 枠の中に、縦横の比のまま収めた写真
    const s = Math.min(w / nw, h / nh), fw = nw * s, fh = nh * s;
    x += (w - fw) / 2; y += (h - fh) / 2; w = fw; h = fh;
  }
  const k = Math.min(1, Math.max(w * 2.5 / nw, h * 2.5 / nh));       // 大きすぎる写真は、貼る大きさの 2.5 倍まで
  cv.width = Math.max(1, Math.round(nw * k)); cv.height = Math.max(1, Math.round(nh * k));
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(el, 0, 0, cv.width, cv.height);
  return { x, y, w, h, bytes: await canvasBytes(cv, 'image/jpeg', 0.9), ext: 'jpeg' };
}

// 罫線：ブラウザが描いた「罫線だけの絵」から、線（位置・太さ・色）を取り出す
async function traceLines(host, lw, total) {
  const img = await hostPicture(host, lw, total)(CSS_LINES_ONLY);
  const s = lw * 2 * total * 2 <= 24e6 ? 2 : 1;
  const cv = document.createElement('canvas');
  cv.width = Math.round(lw * s); cv.height = Math.max(1, Math.round(total * s));
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.setTransform(s, 0, 0, s, 0, 0);
  g.drawImage(img, 0, 0);
  const rects = traceRects(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
  cv.width = cv.height = 0;
  if (!rects) throw new Error('罫線を取り出せませんでした。');
  const T = 3.2, lines = [], style = t => (t >= 1.75 ? 'medium' : 'thin');
  for (const [x0, y0, w0, h0, c] of rects) {
    const x = x0 / s, y = y0 / s, w = w0 / s, h = h0 / s, color = hex(c);
    if (h <= T && w > T) lines.push({ x1: x, y1: y + h / 2, x2: x + w, y2: y + h / 2, style: style(h), color });
    else if (w <= T && h > T) lines.push({ x1: x + w / 2, y1: y, x2: x + w / 2, y2: y + h, style: style(w), color });
  }
  return lines;
}

// 帳票（HTML）→ 方眼に置く前の形（core/grid_xlsx.js の model）
export async function htmlToGrid(html, { landscape = false, name = '帳票' } = {}) {
  const W = ((landscape ? 297 : 210) - 20) * MM, H = ((landscape ? 210 : 297) - 20) * MM;   // 版面（A4・余白 10mm。PDF と同じ）
  const host = document.createElement('div');
  host.className = 'host';
  Object.assign(host.style, { position: 'fixed', left: '-99999px', top: '0', visibility: 'hidden', width: `${W}px` });
  host.innerHTML = html;
  document.body.append(host);
  try {
    await Promise.all([...host.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
    fitTables(host);
    const total = host.scrollHeight;
    const { cuts, fine, forced } = cutPoints(host);
    const breaks = pageSlices(total, H, cuts, forced, fine).slice(1).map(x => x[0]);
    const m = measure(host, breaks);
    const images = [];
    for (const p of m.pics) { const im = await picImage(p).catch(() => null); if (im) images.push(im); }
    markCurved(host);
    const lines = await traceLines(host, W, total);
    return { name, width: W, height: total, landscape, texts: m.texts, fills: m.fills, lines, images, breaks };
  } finally { host.remove(); }
}

// 資料の決まり（core/report_xlsx.js）から、Excel のブックを作る。
//   帳票を絵にできないブラウザでは、表だけの Excel（plain）で出す
export async function reportWorkbook(xl) {
  try {
    const wb = book();
    for (const s of xl.sheets) gridSheet(wb, await htmlToGrid(s.html, s));
    if (xl.data) xl.data(wb);
    return wb;
  } catch (e) {
    if (xl.plain) return xl.plain();
    throw e;
  }
}
