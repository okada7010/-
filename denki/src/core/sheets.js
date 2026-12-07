// 図面集（1 つのモデル空間に、何枚もの図面を並べたもの）を、シート（図枠）ごとに分ける。
// 流れ：indexEntities（図形ごとの範囲と形の数）→ detectSheets（同じ大きさの枠の並びを探し、図形をシートに割り当てる）→ flattenSheet（選んだ 1 枚だけ形にする）
import { flattenDxf } from './dxfin.js';

// 調べるときの上限（形は持たないので、画面の上限より大きくしてよい）
const INDEX_LIMITS = { maxShapes: 2_000_000, maxPoints: 40_000_000, maxWork: 60_000_000 };

// モデル空間の図形ごとに、展開したときの範囲と形の数を調べる。形そのものは持たない
export function indexEntities(doc, opts = {}) {
  const n = doc.ents.length;
  const boxes = new Float64Array(n * 4).fill(NaN), shapes = new Uint32Array(n);
  let total = 0, extents = null;
  const r = flattenDxf(doc, {
    ...INDEX_LIMITS, ...opts,
    pick(i, box, count) {
      if (box) {
        boxes.set(box, i * 4); shapes[i] = count; total += count;
        if (!extents) extents = [...box];
        else { extents[0] = Math.min(extents[0], box[0]); extents[1] = Math.min(extents[1], box[1]); extents[2] = Math.max(extents[2], box[2]); extents[3] = Math.max(extents[3], box[3]); }
      }
      return false;
    }
  });
  return { n, boxes, shapes, total, extents, byLayer: r.byLayer, skipped: r.skipped, seen: r.seen };
}

// 閉じた長方形の折れ線か（4 頂点。5 頂点で始点に戻るものも）。軸に平行なものだけ
function isRect(e) {
  let pts;
  if (e.type === 'LWPOLYLINE') {
    if (e.get(42) !== undefined && e.all(42).some(v => parseFloat(v))) return false;
    const X = e.all(10), Y = e.all(20);
    pts = X.map((x, i) => [parseFloat(x), parseFloat(Y[i])]);
  } else if (e.type === 'POLYLINE' && e.vertices) {
    if (e.vertices.some(v => v.num(42, 0))) return false;
    pts = e.vertices.map(v => [v.num(10), v.num(20)]);
  } else return false;
  let closed = (e.int(70) & 1) === 1;
  if (pts.length === 5 && Math.abs(pts[0][0] - pts[4][0]) < 1e-9 && Math.abs(pts[0][1] - pts[4][1]) < 1e-9) { pts = pts.slice(0, 4); closed = true; }
  if (!closed || pts.length !== 4 || !pts.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1]))) return false;
  const x0 = Math.min(...pts.map(q => q[0])), x1 = Math.max(...pts.map(q => q[0])), y0 = Math.min(...pts.map(q => q[1])), y1 = Math.max(...pts.map(q => q[1]));
  const eps = 1e-6 * Math.max(x1 - x0, y1 - y0);
  if (!(x1 - x0 > eps) || !(y1 - y0 > eps)) return false;
  return pts.every(q => (Math.abs(q[0] - x0) <= eps || Math.abs(q[0] - x1) <= eps) && (Math.abs(q[1] - y0) <= eps || Math.abs(q[1] - y1) <= eps));
}

const SHEETS_MAX = 5000;
const sizeKey = (w, h) => `${Number(w.toPrecision(3))}x${Number(h.toPrecision(3))}`;
const PAGE_TAG = /^(PAGE|SHEET|SHEETNO|PAGENO|頁|ページ|ﾍﾟｰｼﾞ)$/i;
const natural = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });

// 枠の候補（閉じた長方形・ブロックの挿入）を、同じ大きさの組にまとめる。大きい順（個数 × 面積）
export function frameGroups(doc, index) {
  const groups = new Map();
  for (let i = 0; i < index.n; i++) {
    const x0 = index.boxes[i * 4];
    if (Number.isNaN(x0)) continue;
    const e = doc.ents[i];
    const kind = e.type === 'INSERT' ? 'block' : isRect(e) ? 'rect' : '';
    if (!kind) continue;
    const y0 = index.boxes[i * 4 + 1], x1 = index.boxes[i * 4 + 2], y1 = index.boxes[i * 4 + 3], w = x1 - x0, h = y1 - y0;
    if (!(w > 0) || !(h > 0)) continue;
    const key = sizeKey(w, h);
    let g = groups.get(key);
    if (!g) { g = { key, w, h, members: [], rect: 0, block: 0, names: new Map() }; groups.set(key, g); }
    g.members.push({ box: [x0, y0, x1, y1], i });
    g[kind] += 1;
    if (kind === 'block') { const name = e.get(2) || ''; g.names.set(name, (g.names.get(name) || 0) + 1); }
  }
  return [...groups.values()].sort((a, b) => b.members.length * b.w * b.h - a.members.length * a.w * a.h);
}

// 図形の中心が入る枠を探して、枠ごとの形の数を数える。frames は x0 の順に並んでいること
function assign(index, frames) {
  const counts = new Uint32Array(frames.length), owner = new Int32Array(index.n).fill(-1);
  const xs = frames.map(f => f.box[0]);
  const wMax = frames.reduce((m, f) => Math.max(m, f.box[2] - f.box[0]), 0);
  let covered = 0;
  for (let i = 0; i < index.n; i++) {
    const x0 = index.boxes[i * 4];
    if (Number.isNaN(x0)) continue;
    const cx = (x0 + index.boxes[i * 4 + 2]) / 2, cy = (index.boxes[i * 4 + 1] + index.boxes[i * 4 + 3]) / 2;
    // x0 <= cx の枠のうち、右端から見ていく
    let lo = 0, hi = xs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] <= cx) lo = mid + 1; else hi = mid; }
    for (let k = lo - 1; k >= 0 && xs[k] >= cx - wMax; k--) {
      const b = frames[k].box;
      if (cx <= b[2] && cy >= b[1] && cy <= b[3]) { owner[i] = k; counts[k] += index.shapes[i]; covered += index.shapes[i]; break; }
    }
  }
  return { counts, owner, covered };
}

// 用紙の形か（縦横の比。A 列は 1.414、図枠の内側の線は 1.44 くらい。縦置きはその逆）
const PAPER = [1.38, 1.5];
const paperRatio = (w, h) => { const r = w >= h ? w / h : h / w; return r >= PAPER[0] && r <= PAPER[1]; };

// 大きさの違う枠をまとめて、重なり・入れ子を除く（大きい枠を残す）。返すのは x0 の順
function outermost(members) {
  const kept = [];
  for (const m of [...members].sort((p, q) => (q.box[2] - q.box[0]) * (q.box[3] - q.box[1]) - (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]))) {
    const [x0, y0, x1, y1] = m.box, area = (x1 - x0) * (y1 - y0);
    let clash = false;
    for (const q of kept) {
      const ix = Math.min(x1, q.box[2]) - Math.max(x0, q.box[0]), iy = Math.min(y1, q.box[3]) - Math.max(y0, q.box[1]);
      if (ix > 0 && iy > 0 && ix * iy > area * 0.1) { clash = true; break; }
    }
    if (!clash) kept.push(m);
  }
  return kept.sort((p, q) => p.box[0] - q.box[0] || p.box[1] - q.box[1]);
}

// シートを見つける。返すのは { method: 'rect'｜'block'｜'none', sheets: [{ id, box, label, tagged, shapes, attrs }], owner, size, cols, rows, covered, outside }
// - 図枠の候補は、用紙の形の長方形・ブロック。同じ向き・近い縦横の比なら、大きさ（倍率）が違ってもまとめて 1 つの図面集とみる
//   （実物の図面集は、1 つのモデル空間に 10 倍・4 倍・等倍などの図枠が混ざる）
// - 図枠が 2 つ以上あり、形の半分以上を囲むときにシートに分ける。無ければ「全体で 1 枚」
export function detectSheets(doc, index, opts = {}) {
  const minCover = opts.minCover ?? 0.5;
  if (!index.total || !index.extents) return { method: 'none', sheets: [], owner: new Int32Array(index.n).fill(-1), size: [0, 0], cols: 0, rows: 0, covered: 0, outside: 0 };
  // 数千個もある組は記号（端子・接点など）。枠ではないので調べない（調べる手間も大きい）
  const groups = frameGroups(doc, index).filter(g => paperRatio(g.w, g.h) && g.members.length <= SHEETS_MAX);
  let best = null;
  for (const seed of groups.slice(0, opts.tries ?? 8)) {
    // 種（seed）と同じ向き・近い比の組を集める。小さすぎる枠（種の 1/20 未満）は記号とみて入れない
    const land = seed.w >= seed.h, r0 = seed.w / seed.h;
    const family = groups.filter(g => (g.w >= g.h) === land && Math.abs(g.w / g.h / r0 - 1) <= 0.03 && g.w >= seed.w / 20 && g.w <= seed.w * 20);
    const members = family.flatMap(g => g.members);
    if (members.length < 2 || members.length > SHEETS_MAX) continue;
    const frames = outermost(members);
    if (frames.length < 2) continue;
    const a = assign(index, frames);
    const cover = a.covered / index.total;
    if (cover < minCover) continue;
    const g = { ...seed, rect: family.reduce((n, q) => n + q.rect, 0), block: family.reduce((n, q) => n + q.block, 0) };
    if (!best || cover > best.cover + 0.02) best = { g, frames, a, cover };
  }
  if (!best) {
    const owner = new Int32Array(index.n).fill(-1);
    for (let i = 0; i < index.n; i++) if (!Number.isNaN(index.boxes[i * 4])) owner[i] = 0;
    return { method: 'none', sheets: [{ id: 0, box: [...index.extents], label: '1', shapes: index.total, attrs: {} }], owner, size: [index.extents[2] - index.extents[0], index.extents[3] - index.extents[1]], cols: 1, rows: 1, covered: 1, outside: 0 };
  }
  const { g, frames, a } = best;
  // tagged：札が図面の属性から来た（false は、並びの順に振った通し番号）
  const sheets = frames.map((f, k) => ({ id: k, box: f.box, label: '', tagged: false, shapes: a.counts[k], attrs: {} }));
  // 札：その枠に入る挿入（中心が枠の中）の属性（PAGE など）
  for (let i = 0; i < index.n; i++) {
    const e = doc.ents[i];
    if (e.type !== 'INSERT' || !e.attribs || !e.attribs.length) continue;
    const k = a.owner[i];
    if (k < 0) continue;
    const s = sheets[k];
    for (const at of e.attribs) {
      const tag = String(at.get(2) || '').trim(), val = String(at.get(1) || '').trim();
      if (!tag || !val) continue;
      if (s.attrs[tag] === undefined) s.attrs[tag] = val.slice(0, 60);
      if (!s.label && PAGE_TAG.test(tag)) { s.label = val.slice(0, 20); s.tagged = true; }
    }
  }
  // 並び：行（上から）・列（左から）。行は、枠の上の辺が近いものどうしをまとめる
  const byTop = [...sheets].sort((p, q) => q.box[3] - p.box[3]);
  const rowOf = new Map();
  let row = -1, top = Infinity;
  for (const s of byTop) { if (top - s.box[3] > Math.min(g.h, s.box[3] - s.box[1]) * 0.5) { row += 1; top = s.box[3]; } rowOf.set(s, row); }
  sheets.sort((p, q) => rowOf.get(p) - rowOf.get(q) || p.box[0] - q.box[0]);
  const lefts = [...sheets].map(s => s.box[0]).sort((p, q) => p - q);
  let cols = 0, left = -Infinity;
  for (const x of lefts) if (x - left > g.w * 0.5) { cols += 1; left = x; }
  // 札が全部にあれば札の順。無ければ並びの順に通し番号（一部だけ札があるときは、番号に # を付けて札と区別する）
  const some = sheets.some(s => s.label);
  if (sheets.every(s => s.label)) sheets.sort((p, q) => natural(p.label, q.label));
  else sheets.forEach((s, k) => { if (!s.label) s.label = some ? `#${k + 1}` : String(k + 1); });
  return { method: g.rect >= g.block ? 'rect' : 'block', sheets, owner: a.owner, size: [Number(g.w.toPrecision(6)), Number(g.h.toPrecision(6))], cols, rows: row + 1, covered: a.covered / index.total, outside: index.total - a.covered };
}

// 選んだシートの図形だけを形にする（det は detectSheets の結果。opts は flattenDxf と同じ：layers など）
// どの図形がどのシートのものかは、detectSheets が決めたとおりにする（数えた形の数と合うように）
export function flattenSheet(doc, det, sheet, opts = {}) {
  return flattenDxf(doc, { ...opts, only: i => det.owner[i] === sheet.id });
}
