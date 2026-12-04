// I/O カード（入出力回路のカード表）：形・端子・アドレスの計算・貼り付けの読み取り。表（table）の形もここ。
import { IO_MAX_ROWS } from './model.js';
import { fitH } from './aptframe.js';

export const IO = { pitch: 10, stub: 15, wPin: 15, wAddr: 20, wComment: 55, headH: 7.5, typeH: 10, gap: 2.5 };
const W = IO.wPin + IO.wAddr + IO.wComment; // 90

// 全角の英数字を半角に、大文字にそろえる
export const toHalf = s => String(s ?? '').replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/　/g, ' ').trim().toUpperCase();

export function parseAddr(s) {
  const m = /^([XY])([0-9A-F]{2,4})$/.exec(toHalf(s));
  return m ? { letter: m[1], n: parseInt(m[2], 16), digits: m[2].length } : null;
}

// 比べるための形（X040 → X40）
export function normAddr(s) {
  const a = parseAddr(s);
  return a ? a.letter + a.n.toString(16).toUpperCase() : null;
}

const fmtAddr = (letter, n, digits) => letter + n.toString(16).toUpperCase().padStart(digits, '0');
const blank = () => ({ pin: '', addr: '', comment: '' });
const isBlank = r => !r.pin && !r.addr && !r.comment;

export function seqRows({ start, count, pinPrefix = 'TB', extra = [] }) {
  const a = parseAddr(start);
  if (!a) return [];
  const rows = [];
  const n = Math.max(0, Math.min(IO_MAX_ROWS, Math.floor(Number(count) || 0)));
  for (let i = 0; i < n; i++) rows.push({ pin: `${pinPrefix}${i + 1}`, addr: fmtAddr(a.letter, a.n + i, a.digits), comment: '' });
  for (const e of extra) if (rows.length < IO_MAX_ROWS && String(e).trim()) rows.push({ pin: `${pinPrefix}${rows.length + 1}`, addr: String(e).trim(), comment: '' });
  return rows;
}

// タブ区切り：3列以上＝PIN・アドレス・コメント、2列＝アドレス・コメント、1列＝アドレス
export function parseRowsTsv(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const addr = v => (parseAddr(v) ? toHalf(v) : v.trim());
  return lines.slice(0, IO_MAX_ROWS).map(ln => {
    if (!ln.trim()) return blank();
    const c = ln.split('\t');
    if (c.length >= 3) return { pin: c[0].trim(), addr: addr(c[1]), comment: c.slice(2).join(' ').trim() };
    if (c.length === 2) return { pin: '', addr: addr(c[0]), comment: c[1].trim() };
    return { pin: '', addr: addr(c[0]), comment: '' };
  });
}

// 貼り付けた行のうち、上限（24 行）に入らない行の数
export function rowsOverflow(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return Math.max(0, lines.length - IO_MAX_ROWS);
}

export const rowsToTsv = rows => rows.map(r => [r.pin, r.addr, r.comment].join('\t')).join('\n');

export function cardPins(it) {
  const out = [];
  it.rows.forEach((r, i) => {
    if (isBlank(r)) return;
    out.push({ name: String(i), x: it.x, y: it.y + IO.pitch * i, no: parseAddr(r.addr) ? r.addr : null });
  });
  return out;
}

// 表の左端（入力は端子の右、出力は端子の左）
const tableX = it => (it.dir === 'out' ? it.x - IO.stub - W : it.x + IO.stub);

export function cardBox(it) {
  const n = Math.max(1, it.rows.length);
  const top = it.y - IO.pitch / 2 - IO.headH - IO.gap - IO.typeH;
  const x = it.dir === 'out' ? it.x - IO.stub - W : it.x;
  return { x, y: top, w: IO.stub + W, h: it.y + IO.pitch * (n - 1) + IO.pitch / 2 - top };
}

export function cardShapes(it) {
  const S = [];
  const line = (x1, y1, x2, y2) => S.push({ k: 'line', x1, y1, x2, y2 });
  const text = (x, y, s, h, anchor = 'middle') => { if (s !== '' && s != null) S.push({ k: 'text', x, y, s: String(s), h, anchor }); };
  const out = it.dir === 'out';
  const n = Math.max(1, it.rows.length);
  const x0 = tableX(it), x1 = x0 + W;
  // 列（入力：PIN・アドレス・コメント／出力：コメント・アドレス・PIN）
  const cols = out
    ? { comment: [x0, x0 + IO.wComment], addr: [x0 + IO.wComment, x0 + IO.wComment + IO.wAddr], pin: [x1 - IO.wPin, x1] }
    : { pin: [x0, x0 + IO.wPin], addr: [x0 + IO.wPin, x0 + IO.wPin + IO.wAddr], comment: [x1 - IO.wComment, x1] };
  const top = it.y - IO.pitch / 2, bottom = top + IO.pitch * n, headTop = top - IO.headH;
  // カード種別
  const ty = headTop - IO.gap - IO.typeH, slotX = x1 - 20, mid = x0 + (slotX - x0) / 2;
  S.push({ k: 'rect', x: x0, y: ty, w: W, h: IO.typeH });
  line(x0, ty + 5, x1, ty + 5); line(slotX, ty, slotX, ty + IO.typeH); line(mid, ty + 5, mid, ty + IO.typeH);
  text((x0 + slotX) / 2, ty + 2.5, 'カード種別', 2.5);
  text((slotX + x1) / 2, ty + 2.5, 'スロットNo.', 1.5);
  text((x0 + mid) / 2, ty + 7.5, it.model, fitH(it.model, mid - x0 - 2, 2.5));
  text((mid + slotX) / 2, ty + 7.5, it.volt, fitH(it.volt, slotX - mid - 2, 2.5));
  text((slotX + x1) / 2, ty + 7.5, it.slot, 2.5);
  // 表
  S.push({ k: 'rect', x: x0, y: headTop, w: W, h: bottom - headTop });
  line(x0, top, x1, top);
  for (const x of [cols.addr[0], cols.addr[1]]) line(x, headTop, x, bottom);
  for (let i = 1; i < n; i++) line(x0, top + IO.pitch * i, x1, top + IO.pitch * i);
  const hy = headTop + IO.headH / 2;
  text((cols.pin[0] + cols.pin[1]) / 2, hy, 'PIN', 3);
  text((cols.addr[0] + cols.addr[1]) / 2, hy, 'アドレス', 3);
  text((cols.comment[0] + cols.comment[1]) / 2, hy, 'コメント', 3);
  it.rows.forEach((r, i) => {
    const y = it.y + IO.pitch * i;
    text((cols.pin[0] + cols.pin[1]) / 2, y, r.pin, fitH(r.pin, IO.wPin - 2, 2.2));
    text(cols.addr[0] + 1.5, y, r.addr, fitH(r.addr, IO.wAddr - 3, 2.5), 'start');
    text(cols.comment[0] + 1.5, y, r.comment, fitH(r.comment, IO.wComment - 3, 2.8), 'start');
    if (isBlank(r)) return;
    // 引き出し線と線番
    if (out) line(it.x - IO.stub, y, it.x, y); else line(it.x, y, it.x + IO.stub, y);
    if (parseAddr(r.addr)) text(out ? it.x - IO.stub + 1 : it.x + IO.stub - 1, y - 1.5, r.addr, 2, out ? 'start' : 'end');
  });
  return S;
}

// 表（table）
export function tableBox(it) {
  return { x: it.x, y: it.y, w: it.cols.reduce((a, b) => a + b, 0), h: it.rowH * Math.max(1, it.cells.length) };
}

export function tableShapes(it) {
  const S = [];
  const b = tableBox(it);
  S.push({ k: 'rect', x: b.x, y: b.y, w: b.w, h: b.h });
  let x = it.x;
  const xs = it.cols.map(w => { const r = x; x += w; return r; });
  for (const xx of xs.slice(1)) S.push({ k: 'line', x1: xx, y1: b.y, x2: xx, y2: b.y + b.h });
  for (let r = 1; r < it.cells.length; r++) S.push({ k: 'line', x1: b.x, y1: it.y + it.rowH * r, x2: b.x + b.w, y2: it.y + it.rowH * r });
  it.cells.forEach((row, r) => row.forEach((s, c) => {
    if (s === '') return;
    S.push({ k: 'text', x: xs[c] + it.cols[c] / 2, y: it.y + it.rowH * r + it.rowH / 2, s, h: fitH(s, it.cols[c] - 1.5, it.h), anchor: 'middle' });
  }));
  return S;
}
