// APT様式の図枠（A3横の座標）：列 1〜8 × 段 A〜F、表題欄、表紙。
import { pageLabel, defaultTitle } from './pages.js';

export const APT = { x0: 10, y0: 10, x1: 410, y1: 287, col: 50, row: 50, cols: 8, titleY: 265, xs: [10, 16, 100, 116, 140, 165, 190, 275, 350, 410], pageX: 395 };
const ROWS = 'ABCDEF';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LOGO_OK = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

export function aptLocate(x, y) {
  const c = clamp(Math.floor((x - APT.x0) / APT.col), 0, APT.cols - 1) + 1;
  const r = clamp(Math.floor((y - APT.y0) / APT.row), 0, ROWS.length - 1);
  return `${ROWS[r]}${c}`;
}

// 2026-03-01 → 2026・03・01
export function fmtDots(v) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v || '').trim());
  return m ? `${m[1]}・${m[2].padStart(2, '0')}・${m[3].padStart(2, '0')}` : String(v || '');
}

// 欄の幅に入る文字の高さ
export const fitH = (s, width, h, min = 1.2) => Math.max(min, Math.min(h, width / (Math.max(1, String(s).length) * 0.95)));

// 全ページの改訂記号のうち数字として最大のもの（2桁）。無ければ 00
export function latestRevMark(project) {
  let max = -1;
  for (const s of project.sheets) for (const r of s.revisions || []) if (/^\d+$/.test(String(r.no))) max = Math.max(max, Number(r.no));
  return max < 0 ? '00' : String(max).padStart(2, '0');
}

export function aptFrameShapes(project, sheet, opts = {}) {
  const company = opts.company ?? '株式会社APT';
  const logo = typeof opts.logo === 'string' && LOGO_OK.test(opts.logo) ? opts.logo : '';
  const info = project.info;
  const P = [];
  const line = (x1, y1, x2, y2, lw = 0.25, dash = false) => P.push({ k: 'line', x1, y1, x2, y2, lw, layer: 'frame', color: 'k', ...(dash ? { dash: true } : {}) });
  const text = (x, y, s, h = 2.5, anchor = 'middle', extra = {}) => { if (s !== '' && s != null) P.push({ k: 'text', x, y, s: String(s), h, rot: 0, anchor, layer: 'frame', color: 'k', ...extra }); };
  const brand = (x, y, w, h, cx, cy, th) => {
    if (logo) {
      P.push({ k: 'image', x, y, w, h, href: logo, layer: 'frame', color: 'k' });
      text(cx, cy, company, th, 'middle', { dxfOnly: true });
    } else text(cx, cy, company, th);
  };

  P.push({ k: 'rect', x: APT.x0, y: APT.y0, w: APT.x1 - APT.x0, h: APT.y1 - APT.y0, lw: 0.5, layer: 'frame', color: 'k' });
  const TY = APT.titleY, B = APT.y1;
  line(APT.x0, TY, APT.x1, TY, 0.35);

  if (sheet.frame === 'aptCover') {
    text(210, 55, '電気制御図面', 14);
    line(140, 66, 280, 66, 0.35);
    const rows = [['御納入先', info.customer, '殿', 'start'], ['図面名称', info.name, '', 'start'], ['製作台数', info.qty, '台', 'middle']];
    rows.forEach(([label, value, tail, anchor], i) => {
      const y = 100 + i * 20;
      text(107, y, label, 5, 'start');
      text(anchor === 'middle' ? 215 : 145, y, value, fitH(value, 150, 6.5), anchor);
      text(308, y, tail, 5);
      line(105, y + 8, 315, y + 8, 0.25);
    });
    if (logo) { P.push({ k: 'image', x: 14, y: 268, w: 70, h: 16, href: logo, layer: 'frame', color: 'k' }); text(16, 276, company, 6, 'start', { dxfOnly: true }); }
    else text(16, 276, company, 6, 'start');
    const ci = opts.companyInfo || {};
    text(95, 270, ci.zip, 2, 'start'); text(95, 274.5, ci.addr1, 2, 'start'); text(95, 279, ci.addr2, 2, 'start');
    text(150, 274.5, ci.tel, 2, 'start'); text(150, 279, ci.fax, 2, 'start');
    line(340, TY, 340, B); line(APT.pageX, TY, APT.pageX, B);
    text(341, 267.5, '図面番号 DRAWING NO.', 1.4, 'start');
    text(342, 277, info.dwgNo, 3, 'start');
    text(396, 267.5, 'REV.MARK', 1.2, 'start');
    text(402.5, 283, latestRevMark(project), 2.5);
    return P;
  }

  if (sheet.frame === 'apt') {
    for (let i = 0; i < APT.cols; i++) {
      text(APT.x0 + APT.col * i + APT.col / 2, 6, i + 1, 3);
      if (i) line(APT.x0 + APT.col * i, 7, APT.x0 + APT.col * i, APT.y0, 0.18);
    }
    for (let j = 0; j < ROWS.length; j++) {
      text(6, j === 5 ? 273.5 : APT.y0 + APT.row * j + APT.row / 2, ROWS[j], 3);
      if (j) line(7, APT.y0 + APT.row * j, APT.x0, APT.y0 + APT.row * j, 0.18);
    }
  }

  // 表題欄
  const xs = APT.xs;
  for (const x of xs.slice(1, -1)) line(x, TY, x, B);
  // 1. 改訂（新しい4件。上から古い順）
  for (let k = 0; k < 4; k++) P.push({ k: 'circle', cx: 13, cy: 267.75 + 5.5 * k, r: 2.2, layer: 'frame', color: 'k' });
  for (const y of [270.5, 276, 281.5]) line(xs[1], y, xs[2], y, 0.18);
  (sheet.revisions || []).slice(-4).forEach((r, k) => {
    const y = 267.75 + 5.5 * k;
    text(13, y, r.no, fitH(r.no, 4, 2.2));
    text(18, y, r.text, fitH(r.text, 62, 2.2), 'start');
    text(98, y, fmtDots(r.date), 1.6, 'end');
  });
  // 2. 尺度
  text((xs[2] + xs[3]) / 2, 267.2, '尺度 SCALE', 1.3);
  if (sheet.scale && sheet.scale !== 1) text((xs[2] + xs[3]) / 2, 277.5, `1/${Math.round(1 / sheet.scale)}`, 3);
  // 3. 承認・検図・設計
  const who = [['承認 APPROVED BY', info.approver, info.approveDate], ['検図 CHECKED BY', info.checker, info.checkDate], ['設計 DESIGNED BY', info.author, info.date]];
  line(xs[3], 269, xs[6], 269, 0.18); line(xs[3], 280, xs[6], 280, 0.18);
  who.forEach(([label, name, date], j) => {
    const cx = (xs[3 + j] + xs[4 + j]) / 2, w = xs[4 + j] - xs[3 + j];
    text(cx, 267.2, label, 1.3);
    text(cx, 274.5, name, fitH(name, w - 2, 2.5));
    text(cx, 283.5, fmtDots(date), 1.8);
  });
  // 4. 顧客名・会社
  text(228, 271, info.customer, fitH(info.customer, 68, 3.2));
  text(270, 271, '殿', 2.5);
  line(192, 276.5, 273, 276.5, 0.18, true);
  brand(212.5, 278, 40, 8, 232.5, 282, 3.5);
  // 5. TITLE
  text(276, 267.5, 'TITLE.', 1.4, 'start');
  text(312.5, 277, info.name, fitH(info.name, 70, 3.5));
  // 6. 頁名・図面番号・PAGE
  line(xs[8], 276, xs[9], 276); line(APT.pageX, 276, APT.pageX, B);
  const title = defaultTitle(sheet);
  text(380, 270.5, title, fitH(title, 56, 2.8));
  text(351, 277.5, '図面番号 DRAWING NO.', 1.2, 'start');
  text(372.5, 283, info.dwgNo, fitH(info.dwgNo, 43, 2.5));
  text(396, 277.5, 'PAGE.', 1.2, 'start');
  const code = pageLabel(project, sheet);
  text(402.5, 283, code, code.length >= 6 ? 1.8 : 2.5);
  return P;
}
