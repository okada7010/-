// 図面一式のデータ、番号、保存・読込（検証つき）、元に戻す。

import { validateSymbol, normalizeSymbol, cleanPart } from './library.js';

export const APP_ID = 'denkicad';
export const FRAMES = ['zone', 'ladder', 'cover', 'apt', 'aptCover', 'aptToc', 'aptSpec', 'aptBom', 'aptPlain'];
export const FILE_VERSION = 2;
// ページコード（01・21・BOM001）
export const CODE_RE = /^[A-Za-z0-9]{1,8}$/;
export const IO_MAX_ROWS = 24;
// 下絵（DXF から読み込んだ図形）の上限
export const DRAFT_MAX = 60000;
export const DRAFT_POLY_MAX = 5000;
export const DRAFT_TEXT_MAX = 500;
export const COLORS = ['k', 'r', 'b'];
export const WIRE_STYLES = ['solid', 'dash', 'shield', 'twist'];

export function newProject() {
  return {
    app: APP_ID, version: FILE_VERSION,
    info: { name: '無題', customer: '', jobNo: '', model: '', dwgPrefix: '', dwgNo: '', qty: '', author: '', date: '', checker: '', checkDate: '', approver: '', approveDate: '', tagStyle: 'jem' },
    sheets: [], parts: {}, symbols: {}, spec: {}, specNote: {}, bom: [], seq: 1
  };
}

const nextId = (p, head) => { const id = head + p.seq; p.seq += 1; return id; };

export function addSheet(p, { frame = 'zone', title = '', code = '' } = {}, at = p.sheets.length) {
  const s = {
    id: nextId(p, 's'), seqNo: null, dwgNo: '', code: typeof code === 'string' && CODE_RE.test(code) ? code : '', title, frame: FRAMES.includes(frame) ? frame : 'zone',
    scale: 1, buses: [], revisions: [], items: []
  };
  p.sheets.splice(at, 0, s);
  return s;
}

export function addItem(p, sheet, props) {
  const it = cleanItem({ ...props, id: nextId(p, 'i') });
  if (!it) throw new Error('置くものの形が正しくありません');
  sheet.items.push(it);
  return it;
}

export function newId(p, head = 'i') { return nextId(p, head); }

export function sheetNo(p, sheet) {
  if (Number.isFinite(sheet.seqNo)) return sheet.seqNo;
  return p.sheets.indexOf(sheet) + 1;
}

// ---------- 検証 ----------
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const str = (v, d = '') => (typeof v === 'string' ? v : d);
const color = v => (COLORS.includes(v) ? v : 'k');
const rot = v => ([0, 90, 180, 270].includes(v) ? v : 0);
const pt = a => Array.isArray(a) && a.length === 2 && isNum(a[0]) && isNum(a[1]);

// id は画面の属性にも入るため、英数字と _ : - だけにする
export const ID_RE = /^[A-Za-z0-9_:\-]+$/;

// 下絵の形（用紙の mm）。知らない項目は落とす
export function cleanDraftShape(s) {
  if (!s || typeof s !== 'object') return null;
  let o;
  switch (s.k) {
    case 'line':
      if (![s.x1, s.y1, s.x2, s.y2].every(isNum)) return null;
      o = { k: 'line', x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 };
      break;
    case 'circle':
      if (![s.cx, s.cy, s.r].every(isNum) || s.r <= 0) return null;
      o = { k: 'circle', cx: s.cx, cy: s.cy, r: s.r };
      if (s.fill === true) o.fill = true;
      break;
    case 'arc':
      if (![s.cx, s.cy, s.r, s.a0, s.a1].every(isNum) || s.r <= 0) return null;
      o = { k: 'arc', cx: s.cx, cy: s.cy, r: s.r, a0: s.a0, a1: s.a1 };
      break;
    case 'poly':
      if (!Array.isArray(s.pts) || s.pts.length < 2 || s.pts.length > DRAFT_POLY_MAX || !s.pts.every(pt)) return null;
      o = { k: 'poly', pts: s.pts.map(q => [q[0], q[1]]) };
      if (s.closed === true) o.closed = true;
      if (s.fill === true) o.fill = true;
      break;
    case 'text':
      if (!isNum(s.x) || !isNum(s.y) || typeof s.s !== 'string' || !isNum(s.h) || s.h <= 0) return null;
      o = { k: 'text', x: s.x, y: s.y, s: s.s.slice(0, DRAFT_TEXT_MAX), h: s.h };
      if (['start', 'middle', 'end'].includes(s.anchor)) o.anchor = s.anchor;
      if (isNum(s.rot) && s.rot !== 0) o.rot = s.rot;
      if (isNum(s.wf) && s.wf >= 0.1 && s.wf <= 10 && s.wf !== 1) o.wf = s.wf; // 幅の倍率
      break;
    default:
      return null;
  }
  if (COLORS.includes(s.c)) o.c = s.c;
  if (s.dash === true && s.k !== 'text') o.dash = true;
  return o;
}

// 下絵の囲み（用紙の mm）。形が多いので、shapes ごとに覚えておく
const boxCache = new WeakMap();
export function draftBox(it) {
  let b = boxCache.get(it.shapes);
  if (!b) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const s of it.shapes) {
      if (s.k === 'line') { add(s.x1, s.y1); add(s.x2, s.y2); }
      else if (s.k === 'circle' || s.k === 'arc') { add(s.cx - s.r, s.cy - s.r); add(s.cx + s.r, s.cy + s.r); }
      else if (s.k === 'poly') for (const q of s.pts) add(q[0], q[1]);
      else if (s.k === 'text') { add(s.x, s.y - s.h / 2); add(s.x, s.y + s.h / 2); }
    }
    b = Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 0, y1: 0 };
    boxCache.set(it.shapes, b);
  }
  return { x0: b.x0 + it.x, y0: b.y0 + it.y, x1: b.x1 + it.x, y1: b.y1 + it.y };
}

export function cleanItem(it) {
  if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !ID_RE.test(it.id)) return null;
  const base = { id: it.id, t: it.t };
  switch (it.t) {
    case 'sym':
      if (!isNum(it.x) || !isNum(it.y) || typeof it.sym !== 'string' || !it.sym) return null;
      return {
        ...base, sym: it.sym, x: it.x, y: it.y, rot: rot(it.rot), mir: it.mir === true, tag: str(it.tag),
        part: typeof it.part === 'string' && it.part ? it.part : null,
        attrs: it.attrs && typeof it.attrs === 'object' && !Array.isArray(it.attrs)
          ? Object.fromEntries(Object.entries(it.attrs).filter(([, v]) => typeof v === 'string')) : {},
        color: color(it.color)
      };
    case 'wire':
      if (!Array.isArray(it.pts) || it.pts.length < 2 || !it.pts.every(pt)) return null;
      return {
        ...base, pts: it.pts.map(q => [q[0], q[1]]), no: str(it.no), size: str(it.size),
        style: WIRE_STYLES.includes(it.style) ? it.style : 'solid', color: color(it.color), showNo: it.showNo === true
      };
    case 'conn':
      if (!isNum(it.x) || !isNum(it.y)) return null;
      return { ...base, x: it.x, y: it.y, rot: rot(it.rot), signal: str(it.signal), color: color(it.color) };
    case 'text':
      if (!isNum(it.x) || !isNum(it.y) || typeof it.text !== 'string') return null;
      return {
        ...base, x: it.x, y: it.y, text: it.text, h: isNum(it.h) && it.h > 0 ? it.h : 3.5, rot: rot(it.rot),
        color: color(it.color), box: it.box === true
      };
    case 'line':
      if (![it.x1, it.y1, it.x2, it.y2].every(isNum)) return null;
      return { ...base, x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2, dash: it.dash === true, color: color(it.color) };
    case 'rect':
      if (![it.x, it.y, it.w, it.h].every(isNum)) return null;
      return { ...base, x: it.x, y: it.y, w: it.w, h: it.h, dash: it.dash === true, color: color(it.color) };
    case 'circle':
      if (![it.cx, it.cy, it.r].every(isNum) || it.r <= 0) return null;
      return { ...base, cx: it.cx, cy: it.cy, r: it.r, dash: it.dash === true, color: color(it.color) };
    case 'iocard':
      if (!isNum(it.x) || !isNum(it.y)) return null;
      return {
        ...base, x: it.x, y: it.y, dir: it.dir === 'out' ? 'out' : 'in', model: str(it.model), volt: str(it.volt), slot: str(it.slot),
        rows: (Array.isArray(it.rows) ? it.rows : []).slice(0, IO_MAX_ROWS).map(r => {
          const o = r && typeof r === 'object' ? r : {};
          return { pin: str(o.pin), addr: str(o.addr), comment: str(o.comment) };
        }),
        color: color(it.color)
      };
    case 'table': {
      if (!isNum(it.x) || !isNum(it.y)) return null;
      if (!Array.isArray(it.cols) || it.cols.length < 1 || it.cols.length > 12 || !it.cols.every(w => isNum(w) && w > 0)) return null;
      const n = it.cols.length;
      return {
        ...base, x: it.x, y: it.y, cols: [...it.cols], rowH: isNum(it.rowH) && it.rowH > 0 ? it.rowH : 6, h: isNum(it.h) && it.h > 0 ? it.h : 2.5,
        cells: (Array.isArray(it.cells) ? it.cells : []).slice(0, 60).map(row => Array.from({ length: n }, (_, i) => str(Array.isArray(row) ? row[i] : ''))),
        color: color(it.color)
      };
    }
    case 'draft': {
      if (!isNum(it.x) || !isNum(it.y) || !Array.isArray(it.shapes)) return null;
      const shapes = [];
      for (const s of it.shapes) { if (shapes.length >= DRAFT_MAX) break; const c = cleanDraftShape(s); if (c) shapes.push(c); }
      if (!shapes.length) return null;
      return { ...base, x: it.x, y: it.y, name: str(it.name), shapes, color: color(it.color) };
    }
    case 'rev':
      if (!isNum(it.x) || !isNum(it.y)) return null;
      return { ...base, x: it.x, y: it.y, no: str(String(it.no ?? '')) };
    default:
      return null;
  }
}

function cleanRevision(r) {
  if (!r || typeof r !== 'object') return null;
  const o = {};
  for (const k of ['no', 'text', 'date', 'drawn', 'checked', 'approved']) o[k] = str(r[k] == null ? '' : String(r[k]));
  return o;
}

function cleanSheet(s, counter) {
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !ID_RE.test(s.id)) return null;
  const items = [];
  for (const it of Array.isArray(s.items) ? s.items : []) {
    const c = cleanItem(it);
    if (c) items.push(c); else counter.dropped += 1;
  }
  return {
    id: s.id, seqNo: Number.isFinite(s.seqNo) ? s.seqNo : null, dwgNo: str(s.dwgNo),
    code: typeof s.code === 'string' && CODE_RE.test(s.code) ? s.code : '', title: str(s.title),
    frame: FRAMES.includes(s.frame) ? s.frame : 'zone', scale: isNum(s.scale) && s.scale > 0 ? s.scale : 1,
    buses: Array.isArray(s.buses) ? s.buses.filter(b => typeof b === 'string') : [],
    revisions: (Array.isArray(s.revisions) ? s.revisions : []).map(cleanRevision).filter(Boolean),
    items
  };
}

export const BOM_KEYS = ['tag', 'name', 'model', 'maker', 'qty', 'rating'];
export function cleanBomRow(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  return Object.fromEntries(BOM_KEYS.map(k => [k, str(r[k])]));
}

export function serializeProject(p) { return JSON.stringify({ ...p, version: FILE_VERSION }); }

export function parseProject(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('電気図面CADのファイルではありません（読めません）'); }
  if (!raw || raw.app !== APP_ID || !Array.isArray(raw.sheets)) throw new Error('電気図面CADのファイルではありません');
  if (typeof raw.version === 'number' && raw.version > FILE_VERSION) throw new Error('このファイルは新しい版の電気図面CADで作られています。最新の電気図面CADで開いてください');
  const p = newProject();
  const info = raw.info && typeof raw.info === 'object' ? raw.info : {};
  for (const k of Object.keys(p.info)) p.info[k] = str(info[k], p.info[k]);
  if (p.info.tagStyle !== 'iec') p.info.tagStyle = 'jem';
  const counter = { dropped: 0 };
  const seen = new Set();
  let maxNo = 0;
  const note = id => { const m = /(\d+)$/.exec(id || ''); if (m) maxNo = Math.max(maxNo, Number(m[1])); };
  for (const s of raw.sheets) {
    const c = cleanSheet(s, counter);
    if (!c || seen.has(c.id)) { counter.dropped += 1; continue; }
    seen.add(c.id); note(c.id);
    c.items = c.items.filter(it => { if (seen.has(it.id)) { counter.dropped += 1; return false; } seen.add(it.id); note(it.id); return true; });
    p.sheets.push(c);
  }
  // 同梱の図記号・共通部品も確かめ、壊れたものは捨てて数える
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  for (const [id, d] of Object.entries(obj(raw.symbols))) {
    const n = normalizeSymbol(d);
    if (!n || n.id !== id || validateSymbol(n).length) { counter.dropped += 1; continue; }
    p.symbols[id] = n;
  }
  for (const [id, part] of Object.entries(obj(raw.parts))) {
    const c = cleanPart(part);
    if (!c || c.id !== id) { counter.dropped += 1; continue; }
    p.parts[id] = c;
  }
  // 配線仕様（項目 → 選んだ番号）、補足、部品表の手入力の行
  for (const [k, v] of Object.entries(obj(raw.spec))) {
    if (!ID_RE.test(k) || !Array.isArray(v)) { counter.dropped += 1; continue; }
    p.spec[k] = v.filter(n => Number.isInteger(n) && n >= 1 && n <= 20);
  }
  for (const [k, v] of Object.entries(obj(raw.specNote))) {
    if (!ID_RE.test(k) || typeof v !== 'string') { counter.dropped += 1; continue; }
    p.specNote[k] = v;
  }
  for (const r of (Array.isArray(raw.bom) ? raw.bom : []).slice(0, 300)) {
    const c = cleanBomRow(r);
    if (c) p.bom.push(c); else counter.dropped += 1;
  }
  p.seq = Math.max(Number.isInteger(raw.seq) ? raw.seq : 1, maxNo + 1);
  return { project: p, dropped: counter.dropped };
}

// 元に戻す・やり直し（状態を文字列で積む）
export class History {
  // limit：回数、maxChars：合計の文字数（下絵のある大きな図面で、記憶が膨らみすぎないように）
  constructor(limit = 200, maxChars = 60_000_000) { this.limit = limit; this.maxChars = maxChars; this.past = []; this.future = []; }
  push(state) {
    this.past.push(state);
    if (this.past.length > this.limit) this.past.shift();
    let total = this.past.reduce((a, s) => a + s.length, 0);
    while (total > this.maxChars && this.past.length > 1) total -= this.past.shift().length;
    this.future.length = 0;
  }
  undo(current) {
    if (!this.past.length) return null;
    this.future.push(current);
    return this.past.pop();
  }
  redo(current) {
    if (!this.future.length) return null;
    this.past.push(current);
    return this.future.pop();
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
