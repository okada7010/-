// 表（CSV・Excel のシート）の読み取り：見出し探し、列当て、日付・時刻のセル
import { ymd } from './util.js';

const p2 = n => String(n).padStart(2, '0');

export function parseCSV(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [], line = /^[^\r\n]*/.exec(s)[0], sep = line.includes('\t') && !line.includes(',') ? '\t' : ',';   // 中身がタブ区切りの .csv もある
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') { q = true; if (cell === '=') cell = ''; }   // ="0001"：番号を文字として出した形
    else if (c === sep) { row.push(cell); cell = ''; }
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
  const free = (h, idx) => h && !used.has(idx);
  const take = (t, i) => { if (i >= 0) { map[t.k] = i; used.add(i); } };
  // 1回め：項目の名前と同じ列　2回め：別名と同じ列（別名は、先に書いたものを優先）　3回め：名前を含む列
  for (const t of targets) take(t, hs.findIndex((h, idx) => free(h, idx) && h === norm(t.label)));
  for (const t of targets) {
    if (map[t.k] >= 0) continue;
    for (const n of (t.alias || []).map(norm)) {
      const i = hs.findIndex((h, idx) => free(h, idx) && h === n);
      if (i >= 0) { take(t, i); break; }
    }
  }
  for (const t of targets) {
    if (map[t.k] >= 0) continue;
    const ns = names(t).filter(n => n.length >= 2);
    take(t, hs.findIndex((h, idx) => free(h, idx) && ns.some(n => h.includes(n))));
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
  if (typeof v === 'number') {
    if (Number.isInteger(v) && v >= 19000101 && v <= 22001231) return okDate(Math.floor(v / 10000), Math.floor(v / 100) % 100, v % 100); // 数のままの yyyymmdd
    return v >= 20000 && v < 110000 ? serialToParts(v).date : '';
  }
  const s = String(v).normalize('NFKC').trim();
  // 和暦は、令和だけ読む（R8/12/26、令和8年12月26日、令和元年5月1日）。ほかの元号は、月日と取り違えないように読まない
  const w = /^(令和|R)\s*(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/i.exec(s);
  if (w) return okDate(2018 + (w[2] === '元' ? 1 : +w[2]), +w[3], +w[4]);
  if (/^(平成|昭和|大正|明治|[HSTM])\s*[\d元]/i.test(s)) return '';
  let m = /(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(s);
  if (m) return okDate(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return okDate(+m[1], +m[2], +m[3]);
  m = /(?:^|[^\d:])(\d{1,2})[\/月](\d{1,2})(?!\d|:)/.exec(s);
  if (m) return okDate(baseYear || new Date().getFullYear(), +m[1], +m[2]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDateCell(parseFloat(s), baseYear);
  return '';
}

// 年が書かれていない日付（12/26、12月26日）かどうか
export function isYearless(v) {
  if (typeof v !== 'string') return false;
  const s = v.normalize('NFKC').trim();
  if (/^(令和|平成|昭和|大正|明治|[RHSTM])\s*[\d元]/i.test(s)) return false;
  if (/(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.test(s) || /^\d{4}\d{2}\d{2}$/.test(s) || /^\d{5}(\.\d+)?$/.test(s)) return false;
  return /(?:^|[^\d:])(\d{1,2})[\/月](\d{1,2})(?!\d|:)/.test(s);
}

// 年のない日付は、基準の日（refIso）にいちばん近い年にする（12/28 の次の 1/5 は翌年）
export function parseDateNear(v, refIso) {
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(refIso || '') ? refIso : ymd(new Date());
  if (!isYearless(v)) return parseDateCell(v, +ref.slice(0, 4));
  const y = +ref.slice(0, 4), t = Date.parse(ref + 'T00:00:00Z');
  let best = '', gap = Infinity;
  for (const yy of [y - 1, y, y + 1]) {
    const d = parseDateCell(v, yy);
    if (!d) continue;
    const g = Math.abs(Date.parse(d + 'T00:00:00Z') - t);
    if (g < gap) { gap = g; best = d; }
  }
  return best;
}

// 終わりの日。年の無い日付で、始まりより1か月を超えて前になるときは、次の年とみなす（4/1〜12/20。少しだけ前のものは、打ち間違いとして知らせる）
export function endNear(v, sd) {
  const d = parseDateNear(v, sd), ago = d && sd ? (Date.parse(sd) - Date.parse(d)) / 86400000 : 0;
  return ago > 30 && isYearless(v) ? parseDateCell(v, +d.slice(0, 4) + 1) || d : d;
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
  const pm = /午後|p\.?m\.?/i.test(s), am = /午前|a\.?m\.?/i.test(s);
  const hh = h => pm && h < 12 ? h + 12 : am && h === 12 ? 0 : h;
  let m = /(\d{1,2}):(\d{2})/.exec(s);
  if (m && +m[1] <= 24 && +m[2] < 60) return `${p2(hh(+m[1]))}:${m[2]}`;
  m = /(\d{1,2})時(?:(\d{1,2})分?)?/.exec(s);
  if (m && +m[1] <= 24) return `${p2(hh(+m[1]))}:${p2(+(m[2] || 0))}`;
  return '';
}

// 「見出し｜値」が並ぶ表（現場カルテなど）から、項目の値を取る。
// 見出しの右（6列先まで）で最初に値のあるセルを値にする。
// 右に何も無い見出し（縦に並べた書き方）だけ、1つ下のセルを値にする（下の行がそのセルだけのとき）。
// 同じ見出しが2回出たら、最初のものだけを使う（下にある表の列見出しを拾わないため）
export function labelPairs(rows, fields) {
  const want = new Map();
  for (const f of fields) for (const n of names(f)) if (!want.has(n)) want.set(n, f.k);
  const isLabel = v => want.has(norm(v));
  const out = {}, seen = new Set();
  const blank = v => v == null || String(v).trim() === '';
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const k = want.get(norm(row[c]));
      if (!k || seen.has(k) || typeof row[c] !== 'string') continue;
      seen.add(k);
      let val = '';
      for (let j = c + 1; j <= c + 6 && j < row.length; j++) {
        const v = row[j];
        if (v == null || String(v).trim() === '') continue;
        if (isLabel(v)) break;
        val = v; break;
      }
      const below = rows[r + 1];
      if (val === '' && below && row.slice(c + 1).every(blank) && below.every((x, j) => j === c || blank(x))) {
        const v = below[c];
        if (!blank(v) && !isLabel(v)) val = v;
      }
      if (val !== '') out[k] = typeof val === 'string' ? val.trim() : val;
    }
  }
  return out;
}
