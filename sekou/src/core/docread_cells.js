// Excel の1シートを、セルの集まり（結合したセルは1つ）として扱う。見出しの右・下を探す、日付・選択肢を読む
import { parseDateCell, norm } from './table.js';

export const S = v => String(v ?? '').replace(/^[\s　]+|[\s　]+$/g, '');
export const textOf = v => S(v).split(/\r?\n/).map(x => x.replace(/[\s　]+$/, '')).join('\n');
// 見出しを比べる形：空白・記号・「・事業者ID」「（有無）」を除く
export const canon = v => norm(v).replace(/[≪≫《》〈〉「」『』,，、*＊※|]/g, '').replace(/(事業者id|現場id|\(有無\)|有無)$/, '').replace(/^\d+(?=\D)/, m => (m.length < 3 ? '' : m));

// 日付：西暦・令和・平成・昭和。年月日がそろっているものだけ
const ERA = { 令和: 2018, r: 2018, 平成: 1988, h: 1988, 昭和: 1925, s: 1925 };
export function datesIn(v) {
  const t = S(v).normalize('NFKC'), out = [], p = n => String(n).padStart(2, '0');
  for (const m of t.matchAll(/(令和|平成|昭和|[RHS](?=\s*\d))?\s*(\d{1,4}|元)\s*[年\/\-.]\s*(\d{1,2})\s*[月\/\-.]\s*(\d{1,2})(?!\d)/gi)) {
    const e = m[1] && ERA[m[1].toLowerCase()], n = m[2] === '元' ? 1 : +m[2], y = e ? e + n : m[2].length === 4 ? n : 0, d = new Date(Date.UTC(y, m[3] - 1, +m[4]));
    if (y > 1900 && y < 2200 && d.getUTCMonth() === m[3] - 1 && d.getUTCDate() === +m[4]) out.push(`${y}-${p(m[3])}-${p(m[4])}`);
  }
  return out;
}
export const dateOf = v => (typeof v === 'number' ? parseDateCell(v) : datesIn(v)[0] || (/^\d{8}$|^\d{5}$/.test(S(v)) ? parseDateCell(S(v)) : ''));

const ALL = ['適用除外', '未加入', '加入', '非専任', '専任', '大臣', '知事', '特定', '一般', '有', '無'], MARK = '[■☑✓✔●◉◎○〇◯レ]';
const flat = v => S(v).normalize('NFKC').replace(/[\s　]/g, '');
// 印刷された選択肢だけのセルか（どれにも印が無ければ、選んでいない）
export const isChoice = v => { let t = flat(v).replace(new RegExp(`${MARK}|[□☐・/|,、()]`, 'g'), ''), n = 0; if (!t || typeof v === 'number') return false; while (t) { const o = ALL.find(x => t.startsWith(x)); if (!o) return false; t = t.slice(o.length); n++; } return n > 0; };
export function pick(v, opts) {
  const t = flat(v), list = [...opts].sort((a, b) => b.length - a.length), on = list.filter(o => new RegExp(`${MARK}[(（]?${o}`).test(t)); if (on.length) return on.length === 1 ? on[0] : '';
  if (/[□☐]/.test(t)) return '';
  let rest = t; const has = list.filter(o => rest.includes(o) && (rest = rest.replace(o, ''), true));
  return has.length === 1 && (t === has[0] || !opts.some(o => o !== has[0] && t.includes(o) && !has[0].includes(o))) && t.length <= has[0].length + 2 ? has[0] : '';
}
// 何も書いていない欄（様式に印刷された「　年　月　日」「第　号」など）
export const blank = v => { const t = flat(v); return !t || /^[年月日～~\-自至第号歳()（）※:：次会社名]*$/.test(t) && !/会社/.test(t) || /^(〇|○)+$/.test(t) || t === '工事業'; };

const addr = a => { const m = /^([A-Z]+)(\d+)$/.exec(a); return [m[2] - 1, [...m[1]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1]; };
export class Grid {
  constructor(sheet, { inline } = {}) {
    const big = new Map();
    for (const m of sheet.merges || []) { const [a, b] = String(m).split(':'); if (b) { const [r, c] = addr(a), [r2, c2] = addr(b); big.set(`${r},${c}`, [r2, c2]); } }
    this.cells = []; this.rows = sheet.rows;
    sheet.rows.forEach((row, r) => row.forEach((v, c) => {
      if (S(v) === '') return;
      const [r2, c2] = big.get(`${r},${c}`) || [r, c], x = { r, c, r2, c2, v, t: canon(v) }, m = inline && typeof v === 'string' && /^([^：:\n]{1,24})[：:]\s*([\s\S]+)$/.exec(v);
      if (m && inline(m[1])) Object.assign(x, { v: m[1], t: canon(m[1]), inline: textOf(m[2]) });
      this.cells.push(x);
    }));
  }
  // 見出しの右にある、書いてあるセル。ほかの見出し（stop）に当たったら、そこまで。all なら続けて全部
  rightAll(cell, stop, x1 = 1e9, slack = 0) {
    const out = [];
    for (const x of this.cells.filter(y => y !== cell && y.c > cell.c2 && y.c < x1 && y.r <= cell.r2 + slack && y.r2 >= cell.r - slack).sort((a, b) => a.c - b.c || a.r - b.r)) { if (stop(x)) { if (x.r <= cell.r2 && x.r2 >= cell.r) break; continue; } out.push(x); }
    return out;
  }
  right(cell, { stop = () => false, x1, skip = () => false, all = false, slack = 0 } = {}) { const l = this.rightAll(cell, stop, x1, slack).filter(x => !blank(x.v) && !skip(x)); return all ? l : l.slice(0, 1); }
  below(cell, { stop = () => false, max = 99 } = {}) {
    const x = this.cells.filter(y => y.r > cell.r2 && y.r <= cell.r2 + max && y.c <= cell.c2 && y.c2 >= cell.c).sort((a, b) => a.r - b.r || a.c - b.c)[0];
    return x && !stop(x) && !blank(x.v) ? x : null;
  }
}
