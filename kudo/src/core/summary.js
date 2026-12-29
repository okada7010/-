// 案件のまとめ：判定の数え方と、確かめる項目の一覧
import { chainChecks } from './chain.js';
import { wheelChecks } from './wheel.js';
import { fitChecks } from './fit.js';
import { partChecks } from './parts.js';
import { TOOLS } from './model.js';

export const checksOf = (p, tool) => tool === 'p' ? p.p.flatMap(partChecks) : tool === 'c' ? fitChecks(p.c).flatMap(x => x.rows) : tool === 'b' ? chainChecks(p.b) : wheelChecks(p.a);
export function count(rows) {
  const n = { ok: 0, warn: 0, ng: 0, none: 0, err: 0, info: 0 };
  for (const r of rows) n[r.st]++;
  return { ...n, all: rows.filter(r => r.st !== 'info').length };
}
export function summarize(p) {
  const tools = TOOLS.map(([k, label]) => ({ k, label, on: p.use[k], n: count(p.use[k] ? checksOf(p, k) : []) }));
  const total = { ok: 0, warn: 0, ng: 0, none: 0, err: 0, all: 0 };
  for (const t of tools) for (const k in total) total[k] += t.n[k];
  return { tools, total };
}
// 足りない項目。who：field＝現地で測る、maker＝メーカー・図面で調べる、us＝社内で決める
export const WHO = { field: '現地で測る・見る', maker: 'メーカー・図面で調べる', us: '社内で決める' };
export function measureList(p) {
  const seen = new Set(), out = { field: [], maker: [], us: [] };
  for (const [k, tool] of TOOLS) {
    if (!p.use[k]) continue;
    for (const r of checksOf(p, k)) for (const n of r.need) {
      const label = r.part ? `${r.part}：${n.label}` : n.label, key = `${k}|${n.who}|${r.part ? r.id.split('.')[1] : ''}|${n.label}`;
      if (!seen.has(key)) { seen.add(key); out[n.who].push({ tool, k, label }); }
    }
  }
  return out;
}
export const measureText = p => Object.entries(measureList(p)).filter(([, l]) => l.length).map(([w, l]) => `【${WHO[w]}】\n${l.map(x => `□ ${x.tool}　${x.label}：`).join('\n')}`).join('\n\n');
