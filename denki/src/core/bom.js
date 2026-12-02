// 部品表：置いた部品（本体・単独）を品名・型式・メーカーでまとめる。接点（付属）は数えない。
import { resolveSymbol } from './symbols.js';
import { sheetNo } from './model.js';

export function bomRows(project) {
  const byTag = new Map();
  for (const s of project.sheets) {
    const page = sheetNo(project, s);
    for (const it of s.items) {
      if (it.t !== 'sym' || !it.tag) continue;
      const d = resolveSymbol(project, it.sym);
      if (!d || d.role === 'acc') continue;
      if (!byTag.has(it.tag)) {
        const part = it.part ? project.parts[it.part] : null;
        byTag.set(it.tag, {
          tag: it.tag, name: (part && part.name) || d.name,
          model: (it.attrs && it.attrs['型式']) || '', maker: (it.attrs && it.attrs['メーカー']) || '', pages: new Set()
        });
      }
      byTag.get(it.tag).pages.add(page);
    }
  }
  const groups = new Map();
  for (const r of byTag.values()) {
    const key = [r.name, r.model, r.maker].join('|');
    if (!groups.has(key)) groups.set(key, { tags: [], name: r.name, model: r.model, maker: r.maker, pages: new Set() });
    const g = groups.get(key);
    g.tags.push(r.tag);
    r.pages.forEach(p => g.pages.add(p));
  }
  const nat = (a, b) => a.localeCompare(b, 'ja', { numeric: true });
  return [...groups.values()]
    .map(g => ({ tag: g.tags.sort(nat).join(', '), name: g.name, model: g.model, maker: g.maker, qty: g.tags.length, pages: [...g.pages].sort((a, b) => a - b).join(', ') }))
    .sort((a, b) => nat(a.tag, b.tag));
}

const cell = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function bomCsv(rows, titleLine = null) {
  const lines = [];
  if (titleLine) { lines.push(titleLine.map(cell).join(',')); lines.push(''); }
  lines.push(['記号', '品名', '型式', 'メーカー', '数量', 'ページ'].join(','));
  for (const r of rows) lines.push([r.tag, r.name, r.model, r.maker, r.qty, r.pages].map(cell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

// ---------- APT様式：器具番号ごとに1行（ページ順・置いた順）＋手入力の行。No. は行の番号 ----------
export const BOM_PER_PAGE = 56;

export function aptBomRows(project) {
  const rows = [];
  const seen = new Set();
  for (const s of project.sheets) {
    for (const it of s.items) {
      if (it.t !== 'sym' || !it.tag || seen.has(it.tag)) continue;
      const d = resolveSymbol(project, it.sym);
      if (!d || d.role === 'acc') continue;
      seen.add(it.tag);
      const part = it.part ? project.parts[it.part] : null;
      const a = it.attrs || {};
      rows.push({ tag: it.tag, name: (part && part.name) || d.name, model: a['型式'] || '', maker: a['メーカー'] || '', qty: '1', rating: a['定格'] || '', auto: true });
    }
  }
  for (const r of project.bom || []) rows.push({ tag: r.tag, name: r.name, model: r.model, maker: r.maker, qty: r.qty, rating: r.rating, auto: false });
  return rows.map((r, i) => ({ no: i + 1, ...r }));
}

export function aptBomCsv(rows, titleLine = null) {
  const lines = [];
  if (titleLine) { lines.push(titleLine.map(cell).join(',')); lines.push(''); }
  lines.push(['No.', '器具番号', '部品名', '型式', 'メーカー', '数量', '定格'].join(','));
  for (const r of rows) lines.push([r.no, r.tag, r.name, r.model, r.maker, r.qty, r.rating].map(cell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
