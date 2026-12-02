// 表紙の目次の行
import { sheetNo } from './model.js';
import { dwgNoOf } from './frame.js';

export function tocRows(project) {
  const rows = [];
  for (const s of project.sheets) {
    if (s.frame === 'cover') continue;
    const last = s.revisions[s.revisions.length - 1];
    rows.push({ item: rows.length + 1, title: s.title, dwgNo: dwgNoOf(project, s), page: sheetNo(project, s), rev: last ? last.no : '' });
  }
  return rows;
}
