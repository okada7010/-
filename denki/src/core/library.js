// 共通ライブラリ（共通部品・独自図記号）。部品・図記号は ID と版を持つ。
// 図面一式には、使った定義をその時点の版で同梱し、勝手には新しい版に変えない。
import { BUILTIN } from './symbols.js';

export { resolveSymbol } from './symbols.js';

export const LIB_APP = 'denkicad-lib';
const ROLES = ['body', 'acc', 'solo'];
const clone = o => JSON.parse(JSON.stringify(o));
const isNum = v => typeof v === 'number' && Number.isFinite(v);

export function newLibrary() {
  return { app: LIB_APP, version: 1, company: '株式会社APT', people: [], frameLabels: {}, parts: {}, symbols: {} };
}

const SHAPE_KEYS = {
  line: ['x1', 'y1', 'x2', 'y2'], rect: ['x', 'y', 'w', 'h'], circle: ['cx', 'cy', 'r'], arc: ['cx', 'cy', 'r', 'a0', 'a1'], text: ['x', 'y', 'h']
};

export function validateSymbol(d) {
  const e = [];
  if (!d || typeof d !== 'object') return ['図記号の形が正しくありません'];
  if (typeof d.id !== 'string' || !d.id.trim()) e.push('ID を入れてください');
  else if (!/^[A-Za-z0-9_\-]+$/.test(d.id)) e.push('ID は半角の英数字・_・- で入れてください');
  else if (BUILTIN[d.id]) e.push(`ID「${d.id}」は内蔵の図記号と同じです。別の ID にしてください`);
  if (!ROLES.includes(d.role)) e.push('役割（本体／付属／単独）を選んでください');
  if (!Array.isArray(d.shapes) || !d.shapes.length) e.push('形（線・四角・円・弧・文字）を1つ以上描いてください');
  else {
    d.shapes.forEach((s, i) => {
      if (!s || typeof s !== 'object') { e.push(`形 ${i + 1} が正しくありません`); return; }
      if (s.k === 'poly') { if (!Array.isArray(s.pts) || s.pts.length < 2 || !s.pts.every(q => Array.isArray(q) && isNum(q[0]) && isNum(q[1]))) e.push(`形 ${i + 1}（折れ線）の点が正しくありません`); return; }
      const keys = SHAPE_KEYS[s.k];
      if (!keys) { e.push(`形 ${i + 1} の種類が正しくありません`); return; }
      if (!keys.every(k => isNum(s[k]))) e.push(`形 ${i + 1} の数値が正しくありません`);
      if (s.k === 'text' && typeof s.s !== 'string') e.push(`形 ${i + 1}（文字）の文字がありません`);
    });
  }
  if (!Array.isArray(d.pins)) e.push('端子の形が正しくありません');
  else {
    if (!d.pins.every(p => p && typeof p.name === 'string' && p.name && isNum(p.x) && isNum(p.y))) e.push('端子には名前と位置が要ります');
    const names = d.pins.map(p => p && p.name);
    if (new Set(names).size !== names.length) e.push('端子名が重なっています');
  }
  return e;
}

function cleanPart(p) {
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || !isNum(p.version) || typeof p.sym !== 'string' || !p.sym) return null;
  return {
    id: p.id, version: p.version, name: typeof p.name === 'string' ? p.name : p.id, sym: p.sym,
    prefix: typeof p.prefix === 'string' ? p.prefix : '',
    attrs: p.attrs && typeof p.attrs === 'object' ? Object.fromEntries(Object.entries(p.attrs).filter(([, v]) => typeof v === 'string')) : {}
  };
}

export function parseLibrary(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error('電気図面CADのライブラリではありません（読めません）'); }
  if (!raw || raw.app !== LIB_APP) throw new Error('電気図面CADのライブラリではありません');
  const lib = newLibrary();
  let dropped = 0;
  if (typeof raw.company === 'string') lib.company = raw.company;
  if (Array.isArray(raw.people)) lib.people = raw.people.filter(v => typeof v === 'string');
  if (raw.frameLabels && typeof raw.frameLabels === 'object') {
    lib.frameLabels = Object.fromEntries(Object.entries(raw.frameLabels).filter(([, v]) => typeof v === 'string'));
  }
  for (const [id, d] of Object.entries(raw.symbols || {})) {
    if (validateSymbol(d).length || d.id !== id) { dropped += 1; continue; }
    lib.symbols[id] = { ...d, version: isNum(d.version) ? d.version : 1, custom: true };
  }
  for (const [id, p] of Object.entries(raw.parts || {})) {
    const c = cleanPart(p);
    if (!c || c.id !== id) { dropped += 1; continue; }
    lib.parts[id] = c;
  }
  return { lib, dropped };
}

export const serializeLibrary = lib => JSON.stringify(lib, null, 1);

export function registerSymbol(lib, def) {
  const prev = lib.symbols[def.id];
  const d = { ...clone(def), custom: true, version: (prev ? prev.version : 0) + 1 };
  lib.symbols[def.id] = d;
  return d;
}

export function registerPartFromItem(lib, project, item, { id, name }) {
  const prev = lib.parts[id];
  const m = /^[A-Za-z]+/.exec(item.tag || '');
  const part = {
    id, version: (prev ? prev.version : 0) + 1, name: name || id, sym: item.sym,
    prefix: m ? m[0] : ((project.symbols[item.sym] || BUILTIN[item.sym] || {}).prefix || ''),
    attrs: { ...(item.attrs || {}) }
  };
  lib.parts[id] = part;
  if (!BUILTIN[item.sym] && !lib.symbols[item.sym] && project.symbols[item.sym]) lib.symbols[item.sym] = clone(project.symbols[item.sym]);
  return part;
}

// 図面にまだない独自図記号を、ライブラリから写す（置くときに呼ぶ）
export function ensureSymbol(project, lib, symId) {
  if (BUILTIN[symId] || project.symbols[symId]) return;
  if (lib && lib.symbols[symId]) project.symbols[symId] = clone(lib.symbols[symId]);
}

export function ensurePart(project, lib, partId) {
  if (project.parts[partId] || !lib || !lib.parts[partId]) return;
  project.parts[partId] = clone(lib.parts[partId]);
  ensureSymbol(project, lib, lib.parts[partId].sym);
}

// 図面一式で使っている定義を同梱する（保存の前に呼ぶ）。すでにあるものは変えない
export function embedUsed(project, lib) {
  for (const s of project.sheets) {
    for (const it of s.items) {
      if (it.t !== 'sym') continue;
      ensureSymbol(project, lib, it.sym);
      if (it.part) ensurePart(project, lib, it.part);
    }
  }
}

export function outdated(project, lib) {
  const out = [];
  if (!lib) return out;
  for (const [id, d] of Object.entries(project.symbols)) {
    const l = lib.symbols[id];
    if (l && (l.version || 0) > (d.version || 0)) out.push({ kind: 'symbol', id, have: d.version || 0, latest: l.version });
  }
  for (const [id, p] of Object.entries(project.parts)) {
    const l = lib.parts[id];
    if (l && (l.version || 0) > (p.version || 0)) out.push({ kind: 'part', id, have: p.version || 0, latest: l.version });
  }
  return out;
}

export function updateToLatest(project, lib, ids) {
  for (const id of ids) {
    if (lib.symbols[id] && project.symbols[id]) project.symbols[id] = clone(lib.symbols[id]);
    if (lib.parts[id] && project.parts[id]) {
      project.parts[id] = clone(lib.parts[id]);
      ensureSymbol(project, lib, lib.parts[id].sym);
    }
  }
}
