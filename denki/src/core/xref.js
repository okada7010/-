// 相手先番号：同じ記号の「本体（コイル）」と「付属（接点）」、同じ信号名のページ間接続を結ぶ。
import { resolveSymbol } from './symbols.js';
import { locate } from './frame.js';
import { sheetNo } from './model.js';

export const fmtRef = r => `${r.page}-${r.pos}`;
const byPos = (a, b) => a.page - b.page || String(a.pos).localeCompare(String(b.pos), 'en', { numeric: true });

export function buildXref(project) {
  const byItem = new Map();
  const bodies = new Map(), accs = new Map(), conns = new Map();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

  for (const sheet of project.sheets) {
    const page = sheetNo(project, sheet);
    for (const it of sheet.items) {
      if (it.t === 'sym') {
        if (!it.tag) continue;
        const d = resolveSymbol(project, it.sym);
        if (!d || d.role === 'solo') continue;
        const e = { item: it, self: { page, pos: locate(sheet, it.x, it.y) } };
        add(d.role === 'body' ? bodies : accs, it.tag, e);
      } else if (it.t === 'conn' && it.signal) {
        add(conns, it.signal, { item: it, self: { page, pos: locate(sheet, it.x, it.y) } });
      }
    }
  }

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
    for (const e of list) byItem.set(e.item.id, { self: e.self, refs: list.filter(o => o !== e).map(o => o.self).sort(byPos) });
  }
  return { byItem, warnings };
}
