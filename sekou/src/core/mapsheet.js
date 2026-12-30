// このツールの Excel を読み戻すための、隠しシート「取り込み用の対応表」（どのセルが、どの項目か。値は書かない）
//   行：シート名・セル・項目（subs.0.name など）・種類・補足　種類 label は、見出しの文字（行や列が動いていないかを確かめる）
import { S, canon, dateOf, datesIn, pick, textOf } from './docread_cells.js';

export const MAP_SHEET = '取り込み用の対応表', MAP_HEAD = '施工管理資料ツールの様式', MAX_LIST = 500;
export const colName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
export function addMap(wb, tpl, rows) {
  const ms = wb.addWorksheet(MAP_SHEET, { state: 'hidden' });
  for (const r of [[MAP_HEAD, tpl], ...rows]) ms.addRow(r);
}
export function ownMap(sheets, known) {
  const m = sheets.find(s => s.name === MAP_SHEET), tpl = m && S(m.rows[0]?.[0]) === MAP_HEAD ? S(m.rows[0][1]) : '';
  return known(tpl) ? { tpl, rows: m.rows.slice(1) } : null;
}

const rc = a => { const m = /^([A-Z]{1,3})(\d{1,6})$/.exec(S(a)); return m && [m[2] - 1, [...m[1]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1]; };
const at = (sheet, r, c) => sheet?.rows[r]?.[c] ?? '';
const clock = v => { const m = /(?:^|T|\s)(\d{1,2}):(\d{2})/.exec(S(v).normalize('NFKC').replace(/\s*[時]\s*/, ':')); if (m) return `${m[1].padStart(2, '0')}:${m[2]}`; const n = typeof v === 'number' && v >= 0 && v < 1 ? Math.round(v * 1440) : -1; return n < 0 ? S(v) : `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
const READ = {
  text: textOf, date: dateOf, time: clock, pick: (v, o) => pick(v, o.split('|')),
  pre: (v, o) => S(S(v).startsWith(o) ? S(v).slice(o.length) : S(v)),                                     // 頭に決まった言葉が付く欄（労災番号：…）
  nin: v => S(v).replace(/[\s　]*名$/, ''),
  slot: v => { const t = S(v).normalize('NFKC').replace(/\s+/g, ''); return /\d/.test(t) ? t.replace(/[~～−－-]/g, '〜') : ''; },
  one: v => S(S(v).replace(/[『』]/g, '').replace(/[\s　]*[:：]?[\s　]*指差唱和.*$/, ''))
};
// 見出しの文字が、元の場所にあるか。シート名が変わったら、見出しの合うシートを探す。上や左に行・列を足しただけなら、そのずれを返す。合わなければ null
function place(sheets, name, labels) {
  const same = sheets.find(s => s.name === name); if (!labels.length) return same ? { sheet: same, dr: 0, dc: 0 } : null;
  for (const sheet of [same, ...sheets.filter(s => s !== same)].filter(Boolean)) for (const dr of [0, 1, 2, 3, 4, 5, -1, -2, -3]) for (const dc of [0, 1, 2, 3, -1, -2]) {
    const miss = labels.filter(l => canon(at(sheet, l.r + dr, l.c + dc)) !== l.t); if (miss.length > labels.length * 0.2) continue;
    if (miss.some(l => l.end)) continue;
    const home = new Set(labels.map(l => `${l.r + dr},${l.c + dc}`)), moved = l => { for (let r = l.r + dr - 12; r <= l.r + dr + 12; r++) for (let c = l.c + dc - 6; c <= l.c + dc + 6; c++) if ((r === l.r + dr || c === l.c + dc) && !home.has(`${r},${c}`) && canon(at(sheet, r, c)) === l.t) return true; return false; };
    if (!miss.some(moved)) return { sheet, dr, dc };                                                      // 見出しの文字を書き直しただけなら、場所は動いていない
  }
  return null;
}
// 値：{ 項目: 値 }。行や列が動いていて、場所が決まらないときは null（見出しの文字で読む）
export function readOwn(sheets, own) {
  const out = {}, by = new Map();
  for (const r of own.rows) { const n = S(r[0]); if (!by.has(n)) by.set(n, []); by.get(n).push(r); }
  for (const [name, rows] of by) {
    const labels = rows.filter(r => r[3] === 'label' || r[3] === 'end').map(r => ({ p: rc(r[1]), t: canon(r[4]), end: r[3] === 'end' })).filter(l => l.p && l.t).map(l => ({ r: l.p[0], c: l.p[1], t: l.t, end: l.end }));
    const w = place(sheets.filter(s => s.name !== MAP_SHEET), name, labels); if (!w) return null;
    for (const [, addr, key, t, o] of rows) {
      if (!key || t === 'label' || t === 'end' || t === 'seal') continue;
      const path = S(key).split('.'), p = rc(addr), raw = p ? at(w.sheet, p[0] + w.dr, p[1] + w.dc) : '';
      if (path.some(x => x === '__proto__' || x === 'constructor' || x === 'prototype' || (/^\d+$/.test(x) && +x >= MAX_LIST))) continue;
      if (t === 'kokyaku') { const [a, b2] = S(raw).split(/[／/\n]+/).map(x => S(x)).filter(Boolean), cut = x => S(x).replace(/[\s　]*(御中|様|殿)$/, ''); out.kokyaku = /(様|殿)$/.test(a || '') && !b2 ? '' : cut(a); out.tanto = b2 ? cut(b2) : /(様|殿)$/.test(a || '') ? cut(a) : ''; continue; }
      if (t === 'span') { const d = datesIn(raw instanceof Date ? '' : raw); out.date1 = d[0] || ''; if (d[1] || !d[0]) out.dateTo = d[1] || ''; continue; }
      const add = t === 'line' || t === 'ari', v = t === 'fixed' ? S(o) : t === 'line' ? textOf(raw) : t === 'ari' ? (/[■☑✓✔●◎○◯レ(（]/.test(S(raw)) ? S(o) : '') : (READ[t] || READ.text)(raw, S(o));
      let q = out; const last = path.pop();
      for (const [n, x] of path.entries()) { if (!Object.hasOwn(q, x)) q[x] = /^\d+$/.test(path[n + 1] ?? last) ? [] : {}; q = q[x]; if (!q || typeof q !== 'object') break; }
      if (!q || typeof q !== 'object') continue;
      if (add && Object.hasOwn(q, last)) q[last] = [q[last], v].filter(Boolean).join('\n'); else if (!Object.hasOwn(q, last)) q[last] = v;
    }
  }
  return out;
}
