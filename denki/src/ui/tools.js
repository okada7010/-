// 操作の下回り：クリック判定、範囲選択、吸着、記号・改訂番号の自動、複製。
import { resolveSymbol, symbolWorld } from '../core/symbols.js';
import { sheetPins } from '../core/net.js';
import { busSegments } from '../core/frame.js';
import { distPointSeg, bboxOf } from '../core/geom.js';
import { cardBox, tableBox } from '../core/iocard.js';
import { draftBox } from '../core/model.js';

export const snapGrid = (v, g) => Math.round(v / g) * g;

export function itemBox(project, it) {
  switch (it.t) {
    case 'sym': {
      const d = resolveSymbol(project, it.sym);
      if (!d) return { x0: it.x - 5, y0: it.y - 5, x1: it.x + 5, y1: it.y + 5 };
      const w = symbolWorld(d, it);
      const pts = [];
      for (const s of w.shapes) {
        if (s.k === 'line') pts.push([s.x1, s.y1], [s.x2, s.y2]);
        else if (s.k === 'poly') pts.push(...s.pts);
        else if (s.k === 'circle' || s.k === 'arc') pts.push([s.cx - s.r, s.cy - s.r], [s.cx + s.r, s.cy + s.r]);
      }
      for (const p of w.pins) pts.push([p.x, p.y]);
      return pts.length ? bboxOf(pts) : { x0: it.x - 2, y0: it.y - 2, x1: it.x + 2, y1: it.y + 2 };
    }
    case 'wire': return bboxOf(it.pts);
    case 'text': { const w = it.text.length * it.h * 0.95; return { x0: it.x, y0: it.y - it.h * 0.6, x1: it.x + w, y1: it.y + it.h * 0.6 }; }
    case 'line': return bboxOf([[it.x1, it.y1], [it.x2, it.y2]]);
    case 'rect': return { x0: Math.min(it.x, it.x + it.w), y0: Math.min(it.y, it.y + it.h), x1: Math.max(it.x, it.x + it.w), y1: Math.max(it.y, it.y + it.h) };
    case 'circle': return { x0: it.cx - it.r, y0: it.cy - it.r, x1: it.cx + it.r, y1: it.cy + it.r };
    case 'conn': return { x0: it.x - 1, y0: it.y - 4, x1: it.x + 10, y1: it.y + 4 };
    case 'rev': return { x0: it.x - 3, y0: it.y - 3, x1: it.x + 3, y1: it.y + 3 };
    case 'iocard': { const b = cardBox(it); return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }; }
    case 'draft': return draftBox(it);
    case 'table': { const b = tableBox(it); return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }; }
    default: return { x0: 0, y0: 0, x1: 0, y1: 0 };
  }
}

// 下絵の中で、点にいちばん近い形までの距離（囲みではなく、線・円・文字そのもの）
const charW = (s, h) => [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) < 0x100 ? 0.55 : 1), 0) * h;
export function draftDist(it, x, y) {
  const px = x - it.x, py = y - it.y, P = [px, py];
  let best = Infinity;
  for (const s of it.shapes) {
    let d;
    if (s.k === 'line') d = distPointSeg(P, [s.x1, s.y1], [s.x2, s.y2]);
    else if (s.k === 'poly') {
      d = Infinity;
      const n = s.pts.length;
      for (let i = 1; i < n; i++) d = Math.min(d, distPointSeg(P, s.pts[i - 1], s.pts[i]));
      if (s.closed && n > 2) d = Math.min(d, distPointSeg(P, s.pts[n - 1], s.pts[0]));
    } else if (s.k === 'circle') { const r = Math.hypot(px - s.cx, py - s.cy); d = s.fill ? Math.max(0, r - s.r) : Math.abs(r - s.r); }
    else if (s.k === 'arc') {
      const ang = ((Math.atan2(py - s.cy, px - s.cx) * 180) / Math.PI + 360) % 360;
      const span = ((s.a1 - s.a0) % 360 + 360) % 360 || 360, rel = ((ang - s.a0) % 360 + 360) % 360;
      if (rel <= span) d = Math.abs(Math.hypot(px - s.cx, py - s.cy) - s.r);
      else {
        const e = a => [s.cx + s.r * Math.cos((a * Math.PI) / 180), s.cy + s.r * Math.sin((a * Math.PI) / 180)];
        const [e0, e1] = [e(s.a0), e(s.a1)];
        d = Math.min(Math.hypot(px - e0[0], py - e0[1]), Math.hypot(px - e1[0], py - e1[1]));
      }
    } else {
      // 文字：文字の並ぶ線分からの距離（高さの半分まで 0）
      const w = charW(s.s, s.h) * (s.wf || 1), a = ((s.rot || 0) * Math.PI) / 180, back = s.anchor === 'middle' ? w / 2 : s.anchor === 'end' ? w : 0;
      const p0 = [s.x - Math.cos(a) * back, s.y - Math.sin(a) * back], p1 = [p0[0] + Math.cos(a) * w, p0[1] + Math.sin(a) * w];
      d = Math.max(0, distPointSeg(P, p0, p1) - s.h / 2);
    }
    if (d < best) { best = d; if (best === 0) break; }
  }
  return best;
}

// クリックした点に一番近いもの（部品・文字を線より優先）
export function hitTest(project, sheet, x, y, tol) {
  let best = null, bestD = Infinity;
  const consider = (it, d, prio) => { const dd = d + prio; if (d <= tol && dd < bestD) { bestD = dd; best = it; } };
  for (const it of sheet.items) {
    if (it.t === 'wire') {
      let d = Infinity;
      for (let i = 1; i < it.pts.length; i++) d = Math.min(d, distPointSeg([x, y], it.pts[i - 1], it.pts[i]));
      consider(it, d, 0.5);
    } else if (it.t === 'line') consider(it, distPointSeg([x, y], [it.x1, it.y1], [it.x2, it.y2]), 0.5);
    else if (it.t === 'circle') consider(it, Math.abs(Math.hypot(x - it.cx, y - it.cy) - it.r), 0.5);
    else if (it.t === 'rect') {
      const c = [[it.x, it.y], [it.x + it.w, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]];
      let d = Infinity;
      for (let i = 0; i < 4; i++) d = Math.min(d, distPointSeg([x, y], c[i], c[(i + 1) % 4]));
      consider(it, d, 0.5);
    } else if (it.t === 'draft') {
      // 下絵：形の近くだけ。上に描いた物（線・配線・部品）が近ければ、そちらを先に選ぶ
      const b = itemBox(project, it);
      if (x >= b.x0 - tol && x <= b.x1 + tol && y >= b.y0 - tol && y <= b.y1 + tol) consider(it, draftDist(it, x, y), tol + 1);
    } else {
      const b = itemBox(project, it);
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1);
      consider(it, Math.hypot(dx, dy), 0);
    }
  }
  return best;
}

export function itemsInRect(project, sheet, r) {
  const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
  return sheet.items.filter(it => { const b = itemBox(project, it); return b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1; });
}

// 配線の点：端子・線の点・母線に吸着、なければ刻み
export function snapPoint(project, sheet, x, y, grid, tol) {
  let best = null, bd = tol;
  for (const p of sheetPins(project, sheet)) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bd) { bd = d; best = [p.x, p.y]; }
  }
  if (best) return { pt: best, on: 'pin' };
  for (const w of sheet.items.filter(i => i.t === 'wire')) {
    for (const q of w.pts) { const d = Math.hypot(q[0] - x, q[1] - y); if (d <= bd) { bd = d; best = [q[0], q[1]]; } }
  }
  if (best) return { pt: best, on: 'wire' };
  const g = [snapGrid(x, grid), snapGrid(y, grid)];
  for (const b of busSegments(sheet)) {
    if (Math.abs(g[0] - b.a[0]) <= tol && g[1] >= b.a[1] && g[1] <= b.b[1]) return { pt: [b.a[0], g[1]], on: 'bus' };
  }
  for (const w of sheet.items.filter(i => i.t === 'wire')) {
    for (let i = 1; i < w.pts.length; i++) if (distPointSeg(g, w.pts[i - 1], w.pts[i]) < 0.01) return { pt: g, on: 'wire' };
  }
  return { pt: g, on: null };
}

// 直前の点から縦か横に揃える
export function orthoFrom(last, p) {
  return Math.abs(p[0] - last[0]) >= Math.abs(p[1] - last[1]) ? [p[0], last[1]] : [last[0], p[1]];
}

export function nextTag(project, prefix) {
  if (!prefix) return '';
  let max = 0;
  const re = new RegExp(`^${prefix.replace(/[^A-Za-z0-9]/g, '')}(\\d+)$`);
  for (const s of project.sheets) for (const it of s.items) {
    const m = it.t === 'sym' && re.exec(it.tag || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return prefix + (max + 1);
}

export function nextRevNo(sheet) {
  let max = 0;
  for (const r of sheet.revisions) max = Math.max(max, Number(r.no) || 0);
  for (const it of sheet.items) if (it.t === 'rev') max = Math.max(max, Number(it.no) || 0);
  return String(max + 1);
}
