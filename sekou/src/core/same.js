// 照合のきまり：同じものとみなす条件（全角・半角、空白、大文字・小文字の違いは、同じとみなす）
import { fmtMD } from './util.js';
export const norm = v => String(v ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const eq = k => (a, b) => norm(a[k]) === norm(b[k]);

// きびしい順。はじめのほうの条件で合ったものは「同じ」、最後の条件で合ったものは「あるが、中身が違う」
const soft = k => (a, b) => !norm(a[k]) || !norm(b[k]) || eq(k)(a, b), all = (...fs) => (a, b) => fs.every(f => f(a, b));
export const taskSame = [
  all(...['name', 'kubun', 'sd', 'ed', 'st', 'et'].map(eq)),
  all(eq('name'), soft('kubun'), eq('sd'), eq('ed'), soft('st'), soft('et')),
  all(eq('name'), soft('kubun')),
];
export const todoSame = [all(eq('content'), eq('place')), all(eq('content'), soft('place'))];

// have（いまあるもの）と rows（取り込むもの）を、1対1で合わせる。{ fresh: 無いもの, same: 同じものの数, diff: [{ row, cur }] 中身が違うもの, pairs: 合ったもの全部 }
export function splitRows(have, rows, passes) {
  const left = new Set(have), mate = new Map();
  passes.forEach((ok, n) => { for (const row of rows) if (!mate.has(row)) for (const cur of left) if (ok(cur, row)) { mate.set(row, { row, cur, n }); left.delete(cur); break; } });
  const pairs = rows.filter(r => mate.has(r)).map(r => mate.get(r)), diff = pairs.filter(x => x.n === passes.length - 1);
  return { fresh: rows.filter(r => !mate.has(r)), same: pairs.length - diff.length, diff, pairs };
}

export const spanText = t => {
  const a = [t.sd && fmtMD(t.sd), t.st].filter(Boolean).join(' '), b = [t.ed && (t.ed !== t.sd || !t.st) ? fmtMD(t.ed) : '', t.et].filter(Boolean).join(' ');
  return [...new Set([a, b])].filter(Boolean).join('〜') || '日付なし';
};
export const taskText = t => [t.kubun, t.name, spanText(t)].filter(Boolean).join('　');
