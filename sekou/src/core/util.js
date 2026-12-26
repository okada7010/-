// 日付・時刻・文字の小道具（画面なし）

let seq = 0;
export function uid() {
  return Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
}

const p2 = n => String(n).padStart(2, '0');
const RE_YMD = /^(\d{4})-(\d{2})-(\d{2})/;

export function ymd(d) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
export function today() { return ymd(new Date()); }

export function parseYmd(iso) {
  const m = RE_YMD.exec(iso || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

// 表示用：2026年12月25日
export function fmtDate(iso) {
  const m = RE_YMD.exec(iso || '');
  return m ? `${m[1]}年${m[2]}月${m[3]}日` : '';
}
// 表示用：12/25
export function fmtMD(iso) {
  const m = RE_YMD.exec(iso || '');
  return m ? `${+m[2]}/${+m[3]}` : '';
}
// 表示用：2026年12月
export function fmtYM(ym) {
  const m = /^(\d{4})-(\d{2})/.exec(ym || '');
  return m ? `${m[1]}年${m[2]}月` : '';
}
export function youbi(iso) {
  const d = parseYmd(iso);
  return d ? '日月火水木金土'[d.getDay()] : '';
}
export function addDays(iso, n) {
  const d = parseYmd(iso);
  if (!d) return '';
  d.setDate(d.getDate() + n);
  return ymd(d);
}
// b − a（日数）
export function dayDiff(a, b) {
  const da = parseYmd(a), db = parseYmd(b);
  if (!da || !db) return NaN;
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
}
// 'HH:mm' → 分。読めなければ NaN
export function toMin(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || '');
  return m ? +m[1] * 60 + +m[2] : NaN;
}
export function fromMin(min) { return `${p2(Math.floor(min / 60))}:${p2(Math.round(min % 60))}`; }
// 表示用：9:00
export function fmtTime(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || '');
  return m ? `${+m[1]}:${m[2]}` : '';
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function nl2br(s) { return esc(s).replace(/\r?\n/g, '<br>'); }
export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').normalize('NFKC').replace(/[,，\s円人台h時間]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
export function round2(n) { return Math.round(n * 100) / 100; }
// ファイル名に使えない文字を除く
export function safeName(s) { return String(s ?? '').replace(/[\\/:*?"<>|\r\n\t]/g, '').trim(); }
export function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
