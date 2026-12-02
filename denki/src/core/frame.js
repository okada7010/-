// 図枠（A3横）：ゾーン枠・ラダー枠・表紙。位置の求め方と、表題欄の図形。
import { sheetNo } from './model.js';
import { isApt } from './pages.js';
import { aptLocate, aptFrameShapes } from './aptframe.js';

export const SHEET = { w: 420, h: 297 };
export const BORDER = { x: 10, y: 10, w: 400, h: 277 };
export const TITLE_H = 22;
const RIGHT = BORDER.x + BORDER.w;          // 410
const BOTTOM = BORDER.y + BORDER.h;         // 287
const TITLE_Y = BOTTOM - TITLE_H;           // 265

// ゾーン枠：上に列番号 1〜8、左に行記号 A〜E（区画は x 15〜410、y 15〜265）
export const ZONE = { x0: BORDER.x + 5, y0: BORDER.y + 5, cols: 8, rows: 5 };
ZONE.colW = (RIGHT - ZONE.x0) / ZONE.cols;
ZONE.rowH = (TITLE_Y - ZONE.y0) / ZONE.rows;
const ROW_NAMES = 'ABCDE';

// ラダー枠：左列 00〜15、右列 16〜31
// 行と母線は 2.5mm の刻みに乗せる（部品・配線が行にぴったり置けるように）
export const LADDER_PITCH = 15;
export const LADDER_Y0 = 25;
export const LADDER_LINES = 16;
export const LADDER = { numX: [18, 218], busX: [32.5, 172.5, 232.5, 372.5], split: 210 };

export const ladderLineY = i => LADDER_Y0 + i * LADDER_PITCH;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = n => String(n).padStart(2, '0');

export function locate(sheet, x, y) {
  if (isApt(sheet)) return aptLocate(x, y);
  if (sheet.frame === 'zone') {
    const c = clamp(Math.floor((x - ZONE.x0) / ZONE.colW), 0, ZONE.cols - 1) + 1;
    const r = clamp(Math.floor((y - ZONE.y0) / ZONE.rowH), 0, ZONE.rows - 1);
    return `${c}${ROW_NAMES[r]}`;
  }
  if (sheet.frame === 'ladder') {
    const half = x < LADDER.split ? 0 : 1;
    const i = clamp(Math.round((y - LADDER_Y0) / LADDER_PITCH), 0, LADDER_LINES - 1);
    return pad2(i + half * LADDER_LINES);
  }
  return '';
}

export function fmtDate(v) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v || '').trim());
  return m ? `${m[1]}年${m[2].padStart(2, '0')}月${m[3].padStart(2, '0')}日` : String(v || '');
}

// ラダー枠の母線（名前のあるものだけ）。buses は [左列の左, 左列の右, 右列の左, 右列の右]
export function busSegments(sheet) {
  if (sheet.frame !== 'ladder') return [];
  const out = [];
  (sheet.buses || []).forEach((name, i) => {
    if (!name || i >= LADDER.busX.length) return;
    const x = LADDER.busX[i];
    out.push({ name, a: [x, LADDER_Y0 - 6], b: [x, ladderLineY(LADDER_LINES - 1) + 6] });
  });
  return out;
}

export const DEFAULT_LABELS = {
  revision: 'REVISION', date: 'DATE', drawn: 'DRAWN', checked: 'CHECKED', approved: 'APPROVED', remarks: 'REMARKS',
  scale: 'SCALE', customer: 'CUSTOMER', title: 'DRAWING TITLE', jobNo: 'JOB NO.', dwgNo: 'DRAWING NO.', seqNo: 'SEQ. NO.'
};

export function dwgNoOf(project, sheet) {
  if (sheet.dwgNo) return sheet.dwgNo;
  const pre = project.info.dwgPrefix;
  return pre ? `${pre}-${String(sheetNo(project, sheet)).padStart(4, '0')}` : '';
}

export function frameShapes(project, sheet, opts = {}) {
  if (isApt(sheet)) return aptFrameShapes(project, sheet, opts);
  const lab = { ...DEFAULT_LABELS, ...(opts.labels || {}) };
  const company = opts.company ?? '株式会社APT';
  const P = [];
  const line = (x1, y1, x2, y2, lw = 0.25) => P.push({ k: 'line', x1, y1, x2, y2, lw, layer: 'frame', color: 'k' });
  const rect = (x, y, w, h, lw = 0.25) => P.push({ k: 'rect', x, y, w, h, lw, layer: 'frame', color: 'k' });
  const text = (x, y, s, h = 2.5, anchor = 'middle') => { if (s !== '' && s != null) P.push({ k: 'text', x, y, s: String(s), h, rot: 0, anchor, layer: 'frame', color: 'k' }); };

  rect(BORDER.x, BORDER.y, BORDER.w, BORDER.h, 0.5);

  if (sheet.frame === 'zone') {
    line(BORDER.x, ZONE.y0, RIGHT, ZONE.y0);
    line(ZONE.x0, BORDER.y, ZONE.x0, TITLE_Y);
    for (let c = 0; c < ZONE.cols; c++) {
      const x = ZONE.x0 + c * ZONE.colW;
      if (c) line(x, BORDER.y, x, ZONE.y0);
      text(x + ZONE.colW / 2, BORDER.y + 2.5, c + 1, 2.5);
    }
    for (let r = 0; r < ZONE.rows; r++) {
      const y = ZONE.y0 + r * ZONE.rowH;
      if (r) line(BORDER.x, y, ZONE.x0, y);
      text(BORDER.x + 2.5, y + ZONE.rowH / 2, ROW_NAMES[r], 2.5);
    }
  } else if (sheet.frame === 'ladder') {
    for (let half = 0; half < 2; half++) {
      for (let i = 0; i < LADDER_LINES; i++) text(LADDER.numX[half], ladderLineY(i), pad2(i + half * LADDER_LINES), 2.5);
    }
    line(LADDER.split, BORDER.y, LADDER.split, TITLE_Y, 0.18);
    for (const b of busSegments(sheet)) {
      line(b.a[0], b.a[1], b.b[0], b.b[1], 0.35);
      text(b.a[0], b.a[1] - 2, b.name, 2.5);
    }
  }

  // 表題欄
  line(BORDER.x, TITLE_Y, RIGHT, TITLE_Y, 0.35);
  const cover = sheet.frame === 'cover';
  const nRev = cover ? 6 : 3;
  const rowH = TITLE_H / (nRev + 1);
  const rc = [BORDER.x, 15, 45, 60, 72, 84, 96]; // △・REVISION・DATE・DRAWN・CHECKED・APPROVED の区切り
  for (let i = 1; i <= nRev; i++) line(BORDER.x, TITLE_Y + i * rowH, 96, TITLE_Y + i * rowH, 0.18);
  for (let j = 1; j < rc.length - 1; j++) line(rc[j], TITLE_Y, rc[j], BOTTOM, 0.18);
  const hy = TITLE_Y + nRev * rowH + rowH / 2;
  const th = Math.min(2, rowH * 0.6);
  [['', 0], [lab.revision, 1], [lab.date, 2], [lab.drawn, 3], [lab.checked, 4], [lab.approved, 5]].forEach(([s, j]) => text((rc[j] + rc[j + 1]) / 2, hy, s, 1.6));
  const revs = (sheet.revisions || []).slice(-nRev);  // 新しいものほど下（見出しの上）
  revs.forEach((r, k) => {
    const y = TITLE_Y + (nRev - revs.length + k) * rowH + rowH / 2;
    text((rc[0] + rc[1]) / 2, y, r.no, th);
    text(rc[1] + 1, y, r.text, th, 'start');
    text((rc[2] + rc[3]) / 2, y, fmtDate(r.date), Math.min(th, 1.6));
    text((rc[3] + rc[4]) / 2, y, r.drawn, th);
    text((rc[4] + rc[5]) / 2, y, r.checked, th);
    text((rc[5] + rc[6]) / 2, y, r.approved, th);
  });
  // 区切り
  const cols = [96, 146, 194, 208, 260, 330, 390];
  for (const x of cols) line(x, TITLE_Y, x, BOTTOM, 0.25);
  const mid = TITLE_Y + TITLE_H / 2;
  // REMARKS
  text(97, TITLE_Y + 2, lab.remarks, 1.6, 'start');
  // 承認・検図・作成
  const info = project.info;
  const who = [[lab.approved, info.approver, info.approveDate], [lab.checked, info.checker, info.checkDate], [lab.drawn, info.author, info.date]];
  for (let j = 0; j < 3; j++) {
    const x0 = 146 + j * 16;
    if (j) line(x0, TITLE_Y, x0, BOTTOM, 0.18);
    text(x0 + 8, TITLE_Y + 2, who[j][0], 1.6);
    text(x0 + 8, mid + 1, who[j][1], 2.5);
    text(x0 + 8, BOTTOM - 2.5, fmtDate(who[j][2]), 1.4);
  }
  line(146, TITLE_Y + 4, 194, TITLE_Y + 4, 0.18);
  // 縮尺
  text(201, TITLE_Y + 2, lab.scale, 1.6);
  text(201, mid + 1.5, sheet.scale && sheet.scale !== 1 ? `1/${Math.round(1 / sheet.scale)}` : '―', 2.5);
  // 会社名
  text(234, mid, company, 4);
  // 客先・図面名称
  line(260, mid, 330, mid, 0.18);
  text(261, TITLE_Y + 2, lab.customer, 1.6, 'start');
  text(295, TITLE_Y + 7, info.customer ? `${info.customer} 殿` : '', 3);
  text(261, mid + 2, lab.title, 1.6, 'start');
  text(295, mid + 7, sheet.title, 3);
  // 工番・図面番号
  line(330, mid, 390, mid, 0.18);
  text(331, TITLE_Y + 2, lab.jobNo, 1.6, 'start');
  text(360, TITLE_Y + 7, info.jobNo, 3);
  text(331, mid + 2, lab.dwgNo, 1.6, 'start');
  text(360, mid + 7, dwgNoOf(project, sheet), 3);
  // 番地
  text(400, TITLE_Y + 2, lab.seqNo, 1.6);
  text(400, mid + 2, sheetNo(project, sheet), 5);
  return P;
}
