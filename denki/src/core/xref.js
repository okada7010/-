// 相手先番号：同じ記号の「本体（コイル）」と「付属（接点）」、同じ信号名のページ間接続を結ぶ。
import { resolveSymbol } from './symbols.js';
import { locate, busSegments, LADDER_Y0 } from './frame.js';
import { sheetNo } from './model.js';
import { isApt } from './pages.js';

export const fmtRef = r => `${r.page}-${r.pos}`;

// 接点の種類：A＝主接点、a・b＝補助
export function contactKind(def) {
  if (def && ['a', 'b', 'A'].includes(def.contact)) return def.contact;
  const id = String((def && def.id) || '');
  if (/main/.test(id)) return 'A';
  return /_b$/.test(id) ? 'b' : 'a';
}

// 位置。page はページコード（無ければ連番の数）。idx（並び順）・kind（接点の種類）は比べるときに数えない付け足し
function where(project, sheet, idx, x, y, kind) {
  const o = { page: sheet.code || sheetNo(project, sheet), pos: locate(sheet, x, y) };
  Object.defineProperty(o, 'idx', { value: idx, enumerable: false });
  if (kind) Object.defineProperty(o, 'kind', { value: kind, enumerable: false });
  return o;
}
const byPos = (a, b) => a.idx - b.idx || String(a.pos).localeCompare(String(b.pos), 'en', { numeric: true });

export function buildXref(project) {
  const byItem = new Map();
  const bodies = new Map(), accs = new Map(), conns = new Map();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

  project.sheets.forEach((sheet, idx) => {
    for (const it of sheet.items) {
      if (it.t === 'sym') {
        if (!it.tag) continue;
        const d = resolveSymbol(project, it.sym);
        if (!d || d.role === 'solo') continue;
        const body = d.role === 'body';
        add(body ? bodies : accs, it.tag, { item: it, self: where(project, sheet, idx, it.x, it.y, body ? null : contactKind(d)) });
      } else if (it.t === 'conn' && it.signal) {
        add(conns, it.signal, { item: it, apt: isApt(sheet), self: where(project, sheet, idx, it.x, it.y) });
      }
    }
  });
  // ラダー枠の母線も、同じ名前の行き先の相手にする
  const buses = new Map();
  project.sheets.forEach((sheet, idx) => {
    for (const b of busSegments(sheet)) add(buses, b.name, where(project, sheet, idx, b.a[0], LADDER_Y0));
  });

  const warnings = [];
  for (const [tag, list] of bodies) {
    const refs = (accs.get(tag) || []).map(e => e.self).sort(byPos);
    for (const e of list) byItem.set(e.item.id, { self: e.self, refs });
    if (list.length > 1) warnings.push({ kind: 'dupBody', tag, items: list.map(e => e.item.id) });
  }
  for (const [tag, list] of accs) {
    const b = bodies.get(tag);
    for (const e of list) byItem.set(e.item.id, { self: e.self, refs: b ? [b[0].self] : [] });
    if (!b) warnings.push({ kind: 'noBody', tag, items: list.map(e => e.item.id) });
  }
  for (const list of conns.values()) {
    const signal = list[0].item.signal;
    const fromBus = buses.get(signal) || [];
    for (const e of list) {
      // 同じページの行き先どうしも相手にする（母線は自分のページのものを除く）
      const refs = [...list.filter(o => o !== e).map(o => o.self), ...fromBus.filter(r => r.idx !== e.self.idx)];
      const uniq = refs.filter((r, i) => refs.findIndex(q => q.idx === r.idx && q.pos === r.pos) === i).sort(byPos);
      // APT様式：入ってくる側（上・左向き）は手前のページ、出ていく側（下・右向き）は次のページのいちばん近いものを先頭に
      if (e.apt && uniq.length > 1) {
        const incoming = e.item.rot === 270 || e.item.rot === 180;
        const before = uniq.filter(r => r.idx < e.self.idx), after = uniq.filter(r => r.idx > e.self.idx);
        const first = incoming ? before[before.length - 1] : after[0];
        if (first) { uniq.splice(uniq.indexOf(first), 1); uniq.unshift(first); }
      }
      byItem.set(e.item.id, { self: e.self, refs: uniq });
    }
  }
  return { byItem, warnings };
}
