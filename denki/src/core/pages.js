// ページの呼び名（ページコード）・種類・コードの候補・目次の行（APT様式）
import { newProject, addSheet, sheetNo } from './model.js';

export const APT_FRAMES = ['apt', 'aptCover', 'aptToc', 'aptSpec', 'aptBom', 'aptPlain'];
export const isApt = sheet => !!sheet && APT_FRAMES.includes(sheet.frame);
export const hasApt = project => project.sheets.some(isApt);

// ページの呼び名：ページコードがあればそれ、なければ連番（旧様式）
export const pageLabel = (project, sheet) => sheet.code || String(sheetNo(project, sheet));

export const PAGE_KINDS = [
  { id: 'circuit', name: '回路', frame: 'apt', start: 10 },
  { id: 'input', name: '入力回路', frame: 'apt', start: 21, io: 'in' },
  { id: 'output', name: '出力回路', frame: 'apt', start: 21, io: 'out' },
  { id: 'cover', name: '表紙', frame: 'aptCover', start: 1 },
  { id: 'toc', name: '目次', frame: 'aptToc', start: 2 },
  { id: 'spec', name: '配線仕様書', frame: 'aptSpec', start: 3 },
  { id: 'bom', name: '部品表', frame: 'aptBom' },
  { id: 'plain', name: '図枠のみ（配置図など）', frame: 'aptPlain', start: 5 },
  { id: 'zone', name: '旧様式：ゾーン枠', frame: 'zone' },
  { id: 'ladder', name: '旧様式：ラダー枠', frame: 'ladder' },
  { id: 'oldCover', name: '旧様式：表紙・目次', frame: 'cover' }
];

export function suggestCode(project, kindId) {
  const kind = PAGE_KINDS.find(k => k.id === kindId);
  if (!kind) return '';
  const used = new Set(project.sheets.map(s => s.code).filter(Boolean));
  if (kind.id === 'bom') {
    for (let n = 1; n < 1000; n++) { const c = 'BOM' + String(n).padStart(3, '0'); if (!used.has(c)) return c; }
    return '';
  }
  if (!kind.start) return '';
  for (let n = kind.start; n < 100; n++) { const c = String(n).padStart(2, '0'); if (!used.has(c)) return c; }
  return '';
}

// 複製したページのコード：元のコードの次の空き番号（数字2桁・BOM のとき）
export function nextCodeAfter(project, code) {
  const used = new Set(project.sheets.map(s => s.code).filter(Boolean));
  const m = /^(\d{1,3})$/.exec(code || ''), b = /^BOM(\d{3})$/.exec(code || '');
  if (m) { for (let n = Number(m[1]) + 1; n < 10 ** Math.max(2, m[1].length); n++) { const c = String(n).padStart(Math.max(2, m[1].length), '0'); if (!used.has(c)) return c; } }
  if (b) { for (let n = Number(b[1]) + 1; n < 1000; n++) { const c = 'BOM' + String(n).padStart(3, '0'); if (!used.has(c)) return c; } }
  return '';
}

const DEFAULT_TITLES = { aptCover: '表紙', aptToc: '目次', aptSpec: '配線仕様書', aptBom: '部品表', cover: '表紙・目次' };
export const defaultTitle = sheet => sheet.title || DEFAULT_TITLES[sheet.frame] || '';

const lastRev = sheet => { const r = (sheet.revisions || [])[sheet.revisions ? sheet.revisions.length - 1 : 0]; return r ? r.no : ''; };

// 目次の行。番号が飛ぶ所・数字でないコードに変わる所の前に空行（null）
export function aptTocRows(project) {
  const rows = [];
  let prev = null;
  for (const s of project.sheets) {
    const code = pageLabel(project, s);
    const num = /^\d+$/.test(code) ? Number(code) : null;
    if (prev !== null) {
      const gap = prev.num !== null && num !== null ? num - prev.num >= 2 : prev.num !== num;
      if (gap) rows.push(null);
    }
    rows.push({ code, title: defaultTitle(s), rev: lastRev(s) });
    prev = { num };
  }
  return rows;
}

// APT様式の空の図面一式
export function newAptProject() {
  const p = newProject();
  addSheet(p, { frame: 'aptCover', title: '表紙', code: '01' });
  addSheet(p, { frame: 'aptToc', title: '目次', code: '02' });
  addSheet(p, { frame: 'aptSpec', title: '配線仕様書', code: '03' });
  addSheet(p, { frame: 'apt', title: '電源系統図', code: '10' });
  addSheet(p, { frame: 'aptBom', title: '部品表', code: 'BOM001' });
  return p;
}
