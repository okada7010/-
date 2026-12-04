// 共通ライブラリ（共通部品・独自図記号）。部品・図記号は ID と版を持つ。
// 図面一式には、使った定義をその時点の版で同梱し、勝手には新しい版に変えない。
import { BUILTIN } from './symbols.js';

export { resolveSymbol } from './symbols.js';

export const LIB_APP = 'denkicad-lib';
const ROLES = ['body', 'acc', 'solo'];
const clone = o => JSON.parse(JSON.stringify(o));
const isNum = v => typeof v === 'number' && Number.isFinite(v);

export function newLibrary() {
  return {
    app: LIB_APP, version: 1, company: '株式会社APT', people: [], frameLabels: {}, parts: {}, symbols: {},
    companyInfo: { zip: '', addr1: '', addr2: '', tel: '', fax: '' }, logo: '',
    panelCodes: [{ code: 'SCC', name: 'クレーン地上盤' }, { code: 'SCP', name: 'クレーン機上盤' }, { code: 'CV', name: 'コンベヤ' }, { code: 'ID', name: '台車盤' }, { code: 'IST', name: '入出庫移動台車' }]
  };
}

// 会社ロゴ：PNG・JPEG の data URL だけ（約 400KB まで）
export const LOGO_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
export const LOGO_MAX = 550000;
export const cleanLogo = v => (typeof v === 'string' && v.length <= LOGO_MAX && LOGO_RE.test(v) ? v : '');
const INFO_KEYS = ['zip', 'addr1', 'addr2', 'tel', 'fax'];
export const cleanCompanyInfo = v => Object.fromEntries(INFO_KEYS.map(k => [k, v && typeof v === 'object' && typeof v[k] === 'string' ? v[k] : '']));
export const cleanPanelCodes = v => (Array.isArray(v) ? v : [])
  .filter(c => c && typeof c === 'object' && typeof c.code === 'string' && /^[A-Za-z0-9]{1,6}$/.test(c.code))
  .map(c => ({ code: c.code.toUpperCase(), name: typeof c.name === 'string' ? c.name : '' })).slice(0, 50);

const ANCHORS = ['start', 'middle', 'end'];
const posOk = p => p && isNum(p.x) && isNum(p.y) && ANCHORS.includes(p.anchor);

// 古い・手書きの図記号に、記号・相手先の文字の位置を補う
export function normalizeSymbol(d) {
  if (!d || typeof d !== 'object') return null;
  const n = { ...d, version: isNum(d.version) ? d.version : 1, custom: true };
  if (!d.tagPos) n.tagPos = { x: 0, y: -4, anchor: 'middle' };
  if (!d.refPos) n.refPos = d.role === 'body' ? { x: 7.5, y: 0, anchor: 'start' } : { x: 0, y: -7, anchor: 'middle' };
  if (typeof n.name !== 'string') n.name = String(n.id || '');
  if (typeof n.cat !== 'string') n.cat = '独自';
  if (typeof n.prefix !== 'string') n.prefix = '';
  return n;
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
  if (!posOk(d.tagPos) || !posOk(d.refPos)) e.push('記号・相手先の文字の位置が正しくありません');
  if (Array.isArray(d.shapes) && d.shapes.some(s => s && s.k === 'text' && s.anchor !== undefined && !ANCHORS.includes(s.anchor))) e.push('文字の寄せ方が正しくありません');
  if (!Array.isArray(d.pins)) e.push('端子の形が正しくありません');
  else {
    if (!d.pins.every(p => p && typeof p.name === 'string' && p.name && isNum(p.x) && isNum(p.y))) e.push('端子には名前と位置が要ります');
    const names = d.pins.map(p => p && p.name);
    if (new Set(names).size !== names.length) e.push('端子名が重なっています');
  }
  return e;
}

export function cleanPart(p) {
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
  // ファイルに入っていた項目（入っていない項目で、手元の設定を上書きしないため）
  const present = ['companyInfo', 'logo', 'panelCodes'].filter(k => raw[k] !== undefined);
  if (typeof raw.company === 'string') lib.company = raw.company;
  if (Array.isArray(raw.people)) lib.people = raw.people.filter(v => typeof v === 'string');
  if (raw.frameLabels && typeof raw.frameLabels === 'object') {
    lib.frameLabels = Object.fromEntries(Object.entries(raw.frameLabels).filter(([, v]) => typeof v === 'string'));
  }
  if (raw.companyInfo !== undefined) lib.companyInfo = cleanCompanyInfo(raw.companyInfo);
  if (raw.logo !== undefined) lib.logo = cleanLogo(raw.logo);
  if (raw.panelCodes !== undefined) lib.panelCodes = cleanPanelCodes(raw.panelCodes);
  for (const [id, d] of Object.entries(raw.symbols || {})) {
    const n = normalizeSymbol(d);
    if (!n || validateSymbol(n).length || n.id !== id) { dropped += 1; continue; }
    lib.symbols[id] = n;
  }
  for (const [id, p] of Object.entries(raw.parts || {})) {
    const c = cleanPart(p);
    if (!c || c.id !== id) { dropped += 1; continue; }
    lib.parts[id] = c;
  }
  return { lib, dropped, present };
}

// 読み込んだライブラリを手元のものに合わせる。ファイルに入っていなかった盤種コードは、手元のものを残す
export function mergeParsedLibrary(base, parsed) {
  const inc = (parsed.present || []).includes('panelCodes') ? parsed.lib : { ...parsed.lib, panelCodes: [] };
  return mergeLibrary(base, inc);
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
      const old = project.parts[id], neu = clone(lib.parts[id]);
      project.parts[id] = neu;
      ensureSymbol(project, lib, neu.sym);
      // 置いた部品：旧版のままの属性だけ新しい版に変える（手で直した属性は残す）
      const keys = new Set([...Object.keys(old.attrs || {}), ...Object.keys(neu.attrs || {})]);
      for (const s of project.sheets) {
        for (const it of s.items) {
          if (it.t !== 'sym' || it.part !== id) continue;
          it.sym = neu.sym;
          for (const k of keys) {
            const cur = it.attrs[k];
            if (cur !== undefined && cur !== (old.attrs || {})[k]) continue;
            if (neu.attrs[k] !== undefined) it.attrs[k] = neu.attrs[k]; else delete it.attrs[k];
          }
        }
      }
    }
  }
}

// 読み込むライブラリを手元のものに合わせる。同じ ID は版の新しい方（同じ版なら手元）を残す
export function mergeLibrary(base, incoming) {
  const out = clone(base);
  out.company = incoming.company || out.company;
  if (incoming.people && incoming.people.length) out.people = [...incoming.people];
  out.frameLabels = { ...out.frameLabels, ...(incoming.frameLabels || {}) };
  const ci = cleanCompanyInfo(incoming.companyInfo);
  out.companyInfo = cleanCompanyInfo(out.companyInfo);
  for (const k of INFO_KEYS) if (ci[k]) out.companyInfo[k] = ci[k];
  out.logo = cleanLogo(incoming.logo) || cleanLogo(out.logo);
  const pc = cleanPanelCodes(incoming.panelCodes);
  out.panelCodes = pc.length ? pc : cleanPanelCodes(out.panelCodes);
  for (const kind of ['symbols', 'parts']) {
    for (const [id, d] of Object.entries(incoming[kind] || {})) {
      const mine = out[kind][id];
      if (!mine || (d.version || 0) > (mine.version || 0)) out[kind][id] = clone(d);
    }
  }
  return out;
}
