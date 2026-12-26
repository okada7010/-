// 帳票（HTML）を、印刷の画面を出さずに PDF にする（「保存」で、作った資料をまとめて出すときに使う）。
//   帳票を画像にして、1ページに1枚ずつ置く（core/pdf.js）。見た目は「印刷・PDF」と同じ。文字は選べない
import { PRINT_CSS } from '../core/report.js';
import { imagesToPdf, pageSlices } from '../core/pdf.js';

const MM = 96 / 25.4, PT = 72 / 25.4;
const SIZE = { A4: [210, 297], A3: [297, 420] };
const BASE = '* { box-sizing: border-box; } .host { margin: 0; background: #fff; font-variant-numeric: tabular-nums; }'; // 画面の共通の指定のうち、帳票に効くもの

// ページを分けてよい位置を集める（印刷と同じ考え方：ひとまとまりの途中では分けない）。
//   cuts：まとまりの境目（1つの欄・作業指示書の1枠・一覧の表の1行・写真の段）
//   fine：まとまりの中の境目（欄の中の表の行・文の行）。まとまりが1ページより長いときだけ使う。上のセルが下の行までまたがっている途中（rowspan）は入れない
function cutPoints(host) {
  const top0 = host.getBoundingClientRect().top, y = el => el.getBoundingClientRect().top - top0;
  const cuts = [], fine = [], forced = [];
  for (const el of host.querySelectorAll('.sec, .fm > *, .sheet > *, tbody.blk, .fs-note, .form-no')) cuts.push(y(el));
  for (const el of host.querySelectorAll('.sb > *, figure')) fine.push(y(el));
  for (const el of host.querySelectorAll('.tx br')) fine.push(el.getBoundingClientRect().bottom - top0);
  for (const tb of host.querySelectorAll('table')) {
    const to = tb.closest('.sec') || tb.querySelector('tbody.blk') ? fine : cuts; // 欄の外にある表（一覧の帳票）は、1行がひとまとまり
    let hold = 0;
    for (const tr of tb.rows) {
      if (hold <= 0 && tr.parentElement.tagName !== 'THEAD') to.push(y(tr));
      hold = Math.max(hold - 1, ...[...tr.cells].map(c => (c.rowSpan || 1) - 1));
    }
  }
  [...host.querySelectorAll('.sheet')].slice(1).forEach(s => forced.push(y(s)));
  return { cuts, fine, forced };
}

// html：帳票の HTML　landscape：横向き　paper：'A4'・'A3'　fit：1ページに収める（工程表・KYシート）
export async function htmlToPdf(html, { landscape = false, paper = 'A4', fit = false, title = '' } = {}) {
  const a3 = paper === 'A3', margin = a3 ? 14 : 10;
  const [sw, sh] = SIZE[a3 ? 'A3' : 'A4'], pw = landscape ? sh : sw, ph = landscape ? sw : sh;   // 紙（mm）
  const k0 = a3 ? 1.414 : 1;                                                                    // A3 は、A4 の版面をそのまま大きくする（印刷と同じ）
  const W = (pw - margin * 2) / k0 * MM, H = (ph - margin * 2) / k0 * MM;                       // 版面（A4 相当の px）
  const host = document.createElement('div');
  host.className = 'host';
  Object.assign(host.style, { position: 'fixed', left: '-99999px', top: '0', visibility: 'hidden', width: `${W}px` });
  host.innerHTML = html;
  document.body.append(host);
  try {
    await Promise.all([...host.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
    let z = 1;
    if (fit) {
      const hNow = () => host.scrollHeight;
      const roomy = host.querySelector('.gf.roomy');
      if (hNow() > H - 6 && roomy) roomy.classList.remove('roomy');
      if (hNow() > H - 6) {
        const hAt = v => { host.style.width = `${W / v}px`; return hNow(); };
        let lo = Math.max(0.3, (H - 6) / hNow()), hi = Math.min(1, (H - 6) / hAt(lo));
        for (let n = 0; n < 6 && hi - lo > 0.01; n++) { const mid = (lo + hi) / 2; if (hAt(mid) * mid <= H - 6) lo = mid; else hi = mid; }
        z = lo;
      }
      host.style.width = `${W / z}px`;
    }
    const lw = W / z, total = host.scrollHeight;                 // 組んだときの幅と高さ（px）
    const { cuts, fine, forced } = fit ? { cuts: [], fine: [], forced: [] } : cutPoints(host);
    const slices = fit ? [[0, total]] : pageSlices(total, H / z, cuts, forced, fine);
    // 帳票を、SVG の中の HTML として絵にする（フォントは、この PC のものが使われる）
    const body = new XMLSerializer().serializeToString(host).replace(/ style="[^"]*"/, ` style="width:${lw}px"`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lw}" height="${total}"><foreignObject x="0" y="0" width="${lw}" height="${total}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${(BASE + PRINT_CSS).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${body}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const s = (a3 ? 3 : 2) * z;                                   // 絵の細かさ（A4 で約 190dpi）
    const pages = [];
    for (const [y0, y1] of slices) {
      const cv = document.createElement('canvas');
      cv.width = Math.round(lw * s); cv.height = Math.max(1, Math.round((y1 - y0) * s));
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(s, 0, 0, s, 0, -y0 * s);
      g.drawImage(img, 0, 0);
      const blob = await new Promise((res, rej) => { try { cv.toBlob(res, 'image/jpeg', 0.9); } catch (e) { rej(e); } });
      if (!blob) throw new Error('このブラウザでは、帳票を画像にできませんでした。');
      pages.push({
        w: pw * PT, h: ph * PT, x: margin * PT, y: margin * PT, iw: (pw - margin * 2) * PT, ih: (y1 - y0) * z * k0 / MM * PT,
        jpeg: new Uint8Array(await blob.arrayBuffer()), pw: cv.width, ph: cv.height
      });
      cv.width = cv.height = 0;
    }
    return imagesToPdf(pages, { title });
  } finally { host.remove(); }
}
