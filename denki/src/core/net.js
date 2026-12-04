// つながり（端子・線・T字の黒丸・ネット・ページ間接続・母線）、線番、部品の移動に線を追従させる。
import { resolveSymbol, symbolWorld } from './symbols.js';
import { onSegment, samePt, rnd } from './geom.js';
import { busSegments } from './frame.js';
import { cardPins, normAddr } from './iocard.js';

export function sheetPins(project, sheet) {
  const out = [];
  for (const it of sheet.items) {
    if (it.t === 'sym') {
      const d = resolveSymbol(project, it.sym);
      if (!d) continue;
      for (const q of symbolWorld(d, it).pins) out.push({ itemId: it.id, pin: q.name, x: q.x, y: q.y });
    } else if (it.t === 'conn') {
      out.push({ itemId: it.id, pin: '1', x: it.x, y: it.y });
    } else if (it.t === 'iocard') {
      // I/O カード：アドレスのある端子は、つながる線の線番（no）になる
      for (const q of cardPins(it)) out.push({ itemId: it.id, pin: q.name, x: q.x, y: q.y, no: q.no });
    }
  }
  return out;
}

const segsOf = pts => pts.slice(1).map((q, i) => [pts[i], q]);
const wiresOf = sheet => sheet.items.filter(it => it.t === 'wire');

// 線と母線の線分（母線は id 'bus:<sheet>:<名前>'）
function lineSets(sheet) {
  const sets = wiresOf(sheet).map(w => ({ id: w.id, segs: segsOf(w.pts), ends: [w.pts[0], w.pts[w.pts.length - 1]] }));
  for (const b of busSegments(sheet)) sets.push({ id: `bus:${sheet.id}:${b.name}`, bus: b.name, segs: [[b.a, b.b]], ends: [b.a, b.b] });
  return sets;
}

// T字の分岐・3本以上が集まる点
export function junctions(project, sheet) {
  const sets = lineSets(sheet);
  const cand = [];
  for (const s of sets) for (const e of s.ends) if (!cand.some(c => samePt(c, e))) cand.push(e);
  const out = [];
  for (const P of cand) {
    let arms = 0;
    for (const s of sets) {
      for (const [a, b] of s.segs) {
        if (samePt(P, a) || samePt(P, b)) arms += 1;
        else if (onSegment(P, a, b)) arms += 2;
      }
    }
    if (arms >= 3) out.push([P[0], P[1]]);
  }
  return out;
}

class UF {
  constructor() { this.p = new Map(); }
  find(a) {
    if (!this.p.has(a)) this.p.set(a, a);
    let r = a;
    while (this.p.get(r) !== r) r = this.p.get(r);
    while (this.p.get(a) !== r) { const n = this.p.get(a); this.p.set(a, r); a = n; }
    return r;
  }
  union(a, b) { const x = this.find(a), y = this.find(b); if (x !== y) this.p.set(x, y); }
}

export function buildNets(project) {
  const uf = new UF();
  const meta = new Map(); // ノード → { kind, itemId, sheetId, name }
  const node = (key, m) => { if (!meta.has(key)) meta.set(key, m); uf.find(key); return key; };
  const signalKey = name => node(`sig:${name}`, { kind: 'sig', name });

  for (const sheet of project.sheets) {
    const sets = lineSets(sheet);
    for (const s of sets) {
      node(s.id, s.bus ? { kind: 'bus', name: s.bus, sheetId: sheet.id } : { kind: 'wire', itemId: s.id, sheetId: sheet.id });
      if (s.bus) uf.union(s.id, signalKey(s.bus));
    }
    // 線の端が、別の線・母線の上（端・途中）にあればつなぐ
    for (const s of sets) {
      for (const e of s.ends) {
        for (const o of sets) {
          if (o === s) continue;
          if (o.segs.some(([a, b]) => onSegment(e, a, b))) uf.union(s.id, o.id);
        }
      }
    }
    // 端子：線の端、または線の上にあればつなぐ
    for (const pin of sheetPins(project, sheet)) {
      const key = node(`pin:${pin.itemId}:${pin.pin}`, { kind: 'pin', itemId: pin.itemId, pin: pin.pin, sheetId: sheet.id, no: pin.no || null });
      const P = [pin.x, pin.y];
      for (const s of sets) if (s.segs.some(([a, b]) => onSegment(P, a, b))) uf.union(key, s.id);
    }
    // ページ間接続：同じ信号名をつなぐ
    for (const it of sheet.items) {
      if (it.t === 'conn' && it.signal) uf.union(`pin:${it.id}:1`, signalKey(it.signal));
    }
  }

  const groups = new Map();
  for (const key of meta.keys()) {
    const r = uf.find(key);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(key);
  }
  const nets = [];
  const netOf = new Map();
  const warnings = [];
  let n = 0;
  for (const keys of groups.values()) {
    const ms = keys.map(k => meta.get(k));
    if (!ms.some(m => m.kind === 'wire' || m.kind === 'bus' || m.kind === 'sig')) continue;
    const id = 'n' + (++n);
    const items = new Set(), sheets = new Set(), pins = [];
    const wireNos = [], busNames = [], sigNames = [];
    for (const m of ms) {
      if (m.itemId) items.add(m.itemId);
      if (m.sheetId) sheets.add(m.sheetId);
      if (m.kind === 'pin') pins.push({ itemId: m.itemId, pin: m.pin });
      if (m.kind === 'bus') busNames.push(m.name);
      if (m.kind === 'sig') sigNames.push(m.name);
    }
    for (const sh of project.sheets) for (const it of sh.items) if (it.t === 'wire' && items.has(it.id) && it.no) wireNos.push(it.no);
    const pinNos = ms.filter(m => m.kind === 'pin' && m.no).map(m => m.no);
    // 同じ線番は1つに（X040 と X40 は同じ）
    const seenNo = new Map();
    for (const v of [...wireNos, ...busNames, ...pinNos]) { const k = normAddr(v) || v; if (!seenNo.has(k)) seenNo.set(k, v); }
    const cands = [...seenNo.values()];
    if (cands.length > 1) warnings.push({ kind: 'conflict', net: id, nos: cands });
    const no = cands[0] || [...new Set(sigNames)][0] || null;
    const net = { id, items, pins, no, sheets };
    nets.push(net);
    for (const m of ms) if (m.kind === 'wire') netOf.set(m.itemId, id);
  }
  const byNo = new Map();
  for (const net of nets) if (net.no) { if (!byNo.has(net.no)) byNo.set(net.no, []); byNo.get(net.no).push(net.id); }
  for (const [no, ids] of byNo) if (ids.length > 1) warnings.push({ kind: 'dupNo', no, nets: ids });
  return { nets, netOf, warnings };
}

export function setWireNo(project, wireId, no) {
  const r = buildNets(project);
  const netId = r.netOf.get(wireId);
  const net = r.nets.find(x => x.id === netId);
  const ids = net ? net.items : new Set([wireId]);
  for (const sh of project.sheets) for (const it of sh.items) if (it.t === 'wire' && ids.has(it.id)) it.no = no;
}

const isOrtho = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9;
const grid = v => Math.round(v / 2.5) * 2.5;

// 動かす部品の端子に端が乗っている線（動かす対象でないもの）の端点を一緒に動かし、縦横を保つ。
// 部品を動かす前に呼ぶ（いまの端子の位置で探す）
export function followPins(project, sheet, movedIds, dx, dy) {
  const pins = sheetPins(project, sheet).filter(q => movedIds.has(q.itemId)).map(q => [q.x, q.y]);
  if (!pins.length) return;
  for (const w of wiresOf(sheet)) {
    if (movedIds.has(w.id)) continue;
    // 先に両端を調べる（片方を直すと点の数が変わるため）
    const onA = pins.some(q => samePt(q, w.pts[0]));
    const onB = pins.some(q => samePt(q, w.pts[w.pts.length - 1]));
    if (onA && onB) { w.pts = w.pts.map(([x, y]) => [rnd(x + dx), rnd(y + dy)]); continue; }
    if (!onA && !onB) continue;
    for (const end of onA ? [0] : [w.pts.length - 1]) {
      const e = w.pts[end];
      const nb = end === 0 ? 1 : w.pts.length - 2;
      const wasVertical = Math.abs(w.pts[nb][0] - e[0]) < 1e-9;
      const moved = [rnd(e[0] + dx), rnd(e[1] + dy)];
      if (w.pts.length > 2) {
        const q = w.pts[nb];
        w.pts[nb] = wasVertical ? [moved[0], q[1]] : [q[0], moved[1]];
        w.pts[end] = moved;
      } else {
        const other = w.pts[nb];
        w.pts[end] = moved;
        if (!isOrtho(other, moved)) {
          let mid;
          if (wasVertical) {
            const m = grid((other[1] + moved[1]) / 2);
            mid = [[other[0], m], [moved[0], m]];
          } else {
            const m = grid((other[0] + moved[0]) / 2);
            mid = [[m, other[1]], [m, moved[1]]];
          }
          w.pts = end === 0 ? [moved, mid[1], mid[0], other] : [other, mid[0], mid[1], moved];
        }
      }
    }
  }
}

// 置いたものをまとめて動かす（つながる線も追従）
export function moveItems(project, sheet, ids, dx, dy) {
  followPins(project, sheet, ids, dx, dy);
  for (const it of sheet.items) {
    if (!ids.has(it.id)) continue;
    if (it.t === 'wire') it.pts = it.pts.map(([x, y]) => [rnd(x + dx), rnd(y + dy)]);
    else if (it.t === 'line') { it.x1 = rnd(it.x1 + dx); it.y1 = rnd(it.y1 + dy); it.x2 = rnd(it.x2 + dx); it.y2 = rnd(it.y2 + dy); }
    else if (it.t === 'circle') { it.cx = rnd(it.cx + dx); it.cy = rnd(it.cy + dy); }
    else { it.x = rnd(it.x + dx); it.y = rnd(it.y + dy); }
  }
}
