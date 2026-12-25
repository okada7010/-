// 表（CSV・Excel のシート）の読み取り：見出し探し、列当て、日付・時刻のセル
import { ymd } from './util.js';

const p2 = n => String(n).padStart(2, '0');

export function parseCSV(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Excel で文字化けしないように BOM を付け、改行は CRLF
export function toCSV(rows) {
  const q = v => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

// 見出しを比べるための形にそろえる（全角半角、空白、記号の違いを無視）
export function norm(v) {
  return String(v ?? '').normalize('NFKC').toLowerCase().replace(/[\s　.．・:：()（）［］\[\]【】<>＜＞\/／_\-ー]/g, '');
}

function names(t) { return [t.label, ...(t.alias || [])].map(norm).filter(Boolean); }

// 見出しの並びから、項目ごとの列を当てる。当たらない項目は -1
export function guessMapping(headers, targets) {
  const hs = headers.map(norm);
  const map = {}, used = new Set();
  for (const t of targets) map[t.k] = -1;
  // 1回め：名前が同じ列　2回め：名前を含む列
  for (const pass of [0, 1]) {
    for (const t of targets) {
      if (map[t.k] >= 0) continue;
      const ns = names(t);
      const i = hs.findIndex((h, idx) => h && !used.has(idx) && ns.some(n => pass === 0 ? h === n : (h.includes(n) || (h.length >= 2 && n.includes(h)))));
      if (i >= 0) { map[t.k] = i; used.add(i); }
    }
  }
  return map;
}

// 見出しの行を探す（先頭 40 行のうち、当たる項目がいちばん多い行）
export function findHeaderRow(rows, targets) {
  let best = 0, bestScore = 0;
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const m = guessMapping(rows[r] || [], targets);
    const score = Object.values(m).filter(i => i >= 0).length;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

// 見出しの次の行から、{項目: セルの値} の並びにする。当てた列がすべて空の行は飛ばす
export function mapRows(rows, headerIdx, mapping) {
  const out = [];
  const keys = Object.keys(mapping).filter(k => mapping[k] >= 0);
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rec = {};
    let any = false;
    for (const k of keys) {
      const v = row[mapping[k]];
      rec[k] = v == null ? '' : v;
      if (String(rec[k]).trim() !== '') any = true;
    }
    // 1つのセルだけに文字がある行（区分の見出しなど）は、その文字を _solo に入れて残す
    const filled = row.filter(v => v != null && String(v).trim() !== '');
    if (filled.length === 1) rec._solo = String(filled[0]).trim();
    if (any || rec._solo) out.push(rec);
  }
  return out;
}

// Excel のシリアル値（1899-12-30 から数えた日数）→ 日時
function serialToParts(v) {
  const ms = Math.round(v * 86400000);
  const d = new Date(Date.UTC(1899, 11, 30) + ms);
  return { date: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`, time: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` };
}

function okDate(y, m, d) {
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  const dt = new Date(y, m - 1, d);
  return dt.getMonth() === m - 1 ? `${y}-${p2(m)}-${p2(d)}` : '';
}

// セルの値 → 'yyyy-MM-dd'。読めなければ ''
// 年のない書き方（12/26、12月26日）は baseYear の年にする
export function parseDateCell(v, baseYear) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : ymd(v);
  if (typeof v === 'number') return v >= 20000 && v < 110000 ? serialToParts(v).date : '';
  const s = String(v).normalize('NFKC').trim();
  let m = /(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(s);
  if (m) return okDate(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return okDate(+m[1], +m[2], +m[3]);
  m = /(?:^|[^\d:])(\d{1,2})[\/月](\d{1,2})(?!\d|:)/.exec(s);
  if (m) return okDate(baseYear || new Date().getFullYear(), +m[1], +m[2]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDateCell(parseFloat(s), baseYear);
  return '';
}

// セルの値 → 'HH:mm'。読めなければ ''
export function parseTimeCell(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : `${p2(v.getHours())}:${p2(v.getMinutes())}`;
  if (typeof v === 'number') {
    if (v >= 20000) { const f = v - Math.floor(v); return f > 0 ? serialToParts(v).time : ''; }
    if (v >= 0 && v < 1) return serialToParts(v).time;
    if (v >= 1 && v <= 24) { const h = Math.floor(v), mi = Math.round((v - h) * 60); return `${p2(h)}:${p2(mi)}`; }
    return '';
  }
  const s = String(v).normalize('NFKC').trim();
  let m = /(\d{1,2}):(\d{2})/.exec(s);
  if (m && +m[1] <= 24 && +m[2] < 60) return `${p2(+m[1])}:${m[2]}`;
  m = /(\d{1,2})時(?:(\d{1,2})分?)?/.exec(s);
  if (m && +m[1] <= 24) return `${p2(+m[1])}:${p2(+(m[2] || 0))}`;
  return '';
}

// 「見出し｜値」が並ぶ表（現場カルテなど）から、項目の値を取る。
// 見出しの右（6列先まで）で最初に値のあるセル、無ければ1つ下のセルを値にする
export function labelPairs(rows, fields) {
  const want = new Map();
  for (const f of fields) for (const n of names(f)) if (!want.has(n)) want.set(n, f.k);
  const isLabel = v => want.has(norm(v));
  const out = {};
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const k = want.get(norm(row[c]));
      if (!k || k in out || typeof row[c] !== 'string') continue;
      let val = '';
      for (let j = c + 1; j <= c + 6 && j < row.length; j++) {
        const v = row[j];
        if (v == null || String(v).trim() === '') continue;
        if (isLabel(v)) break;
        val = v; break;
      }
      if (val === '' && rows[r + 1]) {
        const v = rows[r + 1][c];
        if (v != null && String(v).trim() !== '' && !isLabel(v)) val = v;
      }
      if (val !== '') out[k] = typeof val === 'string' ? val.trim() : val;
    }
  }
  return out;
}
