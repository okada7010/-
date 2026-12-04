// 出図前チェック：ツールが見つけた食い違いの一覧（電気的な正しさの判断ではない）。
// 旧様式だけのファイルでは、Ver1.0 と同じ項目（接点・線番）だけを出す。
import { buildNets } from './net.js';
import { buildXref } from './xref.js';
import { isApt, hasApt, pageLabel, aptTocRows } from './pages.js';
import { parseAddr, normAddr, cardBox } from './iocard.js';
import { aptBomRows, BOM_PER_PAGE } from './bom.js';

export const DWG_NO_RE = /^AE-\d{2}[A-Z0-9]{1,6}\d{2}-[A-Z]{1,5}\d{4}[A-Z]?$/;
const RANGE_RE = /[（(]\s*([XYＸＹ][0-9A-Fa-f０-９Ａ-Ｆａ-ｆ]{2,4})\s*[～〜~\-－ー]\s*([XYＸＹ][0-9A-Fa-f０-９Ａ-Ｆａ-ｆ]{2,4})\s*[）)]/i;
// 日付（yyyy-M-d でも読む）→ 日数。無い日付（2月30日など）は null
const isoDay = v => {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v || '').trim());
  if (!m) return null;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3] ? t.getTime() / 86400000 : null;
};
const strictDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim()) && isoDay(v) !== null;

export function runChecks(project, ctx = {}) {
  const nets = ctx.nets || buildNets(project);
  const xref = ctx.xref || buildXref(project);
  const out = [];
  const add = (kind, text, sheet = null, itemId = null) => out.push({ kind, text, ...(sheet ? { sheetId: sheet.id } : {}), ...(itemId ? { itemId } : {}) });
  const where = id => project.sheets.find(s => s.items.some(i => i.id === id)) || null;
  const apt = hasApt(project);
  const info = project.info;

  if (apt) {
    // 表題欄
    const need = [['customer', '御納入先'], ['name', '図面名称'], ['dwgNo', '図面番号'], ['author', '設計の氏名'], ['date', '設計の日付'], ['checker', '検図の氏名'], ['checkDate', '検図の日付'], ['approver', '承認の氏名'], ['approveDate', '承認の日付']];
    for (const [k, label] of need) if (!String(info[k] || '').trim() || (k === 'name' && info[k] === '無題')) add('title', `表題欄：${label}が入っていません`);
    for (const [k, label] of [['date', '設計の日付'], ['checkDate', '検図の日付'], ['approveDate', '承認の日付']]) {
      const v = String(info[k] || '').trim();
      if (v && !strictDate(v)) add('date', `表題欄：${label}「${v}」を yyyy-MM-dd の形（例 2026-03-05）で入れてください`);
    }
    const d = isoDay(info.date), c = isoDay(info.checkDate), a = isoDay(info.approveDate);
    if ((d !== null && c !== null && c < d) || (c !== null && a !== null && a < c) || (d !== null && a !== null && a < d)) add('date', '表題欄：日付が 設計 → 検図 → 承認 の順になっていません');
    else if (d !== null && a !== null && a - d > 90) add('date', '表題欄：設計から承認まで 90 日を超えています（年の入れ間違いがないか確かめてください）');
    if (String(info.dwgNo || '').trim() && !DWG_NO_RE.test(info.dwgNo.trim())) add('dwgNo', `図面番号「${info.dwgNo}」が AE-年・顧客略号・月-盤種・連番4桁 の形（例 AE-26SM03-SCC0001）になっていません`);
    // ページ
    const seen = new Map();
    for (const s of project.sheets) {
      if (!s.code) { if (isApt(s)) add('pageCode', `ページコードが入っていないページがあります（${s.title || '題名なし'}）`, s); continue; }
      if (seen.has(s.code)) add('pageCode', `ページコード ${s.code} が重なっています`, s); else seen.set(s.code, s);
    }
    const count = f => project.sheets.filter(s => s.frame === f).length;
    if (!count('aptCover')) add('pages', '表紙のページがありません');
    if (!count('aptToc')) add('pages', '目次のページがありません');
    else if (aptTocRows(project).length > count('aptToc') * 52) add('pages', '目次のページが足りません（1ページに 52 行まで）');
    const bomN = aptBomRows(project).length;
    if (bomN > count('aptBom') * BOM_PER_PAGE) add('pages', count('aptBom') ? '部品表のページが足りません（1ページに 56 行まで）' : '部品表のページがありません');
  }

  // 行き先（APT様式のページ）
  for (const s of project.sheets) {
    if (!isApt(s)) continue;
    for (const it of s.items) {
      if (it.t !== 'conn') continue;
      if (!it.signal) add('conn', '信号名のない行き先があります', s, it.id);
      else if (!(xref.byItem.get(it.id) || { refs: [] }).refs.length) add('conn', `行き先 ${it.signal}：相手がいません`, s, it.id);
    }
  }

  // 接点・線番（Ver1.0 と同じ）
  for (const w of xref.warnings) {
    add('contact', w.kind === 'noBody' ? `記号 ${w.tag}：接点はあるが、コイル（本体）がありません` : `記号 ${w.tag}：コイル（本体）が ${w.items.length} 個あります`, where(w.items[0]), w.items[0]);
  }
  for (const w of nets.warnings) {
    const net = nets.nets.find(n => n.id === (w.nets ? w.nets[0] : w.net));
    let wid = null, ws = null;
    if (net) for (const id of net.items) { const s = where(id); if (s && s.items.find(i => i.id === id).t === 'wire') { wid = id; ws = s; break; } }
    add('wireNo', w.kind === 'dupNo' ? `線番 ${w.no}：別々の線に同じ線番があります` : `つながった線に、違う線番（${w.nos.join('・')}）が付いています`, ws, wid);
  }

  // I/O カード
  const firstAt = new Map();
  for (const s of project.sheets) {
    const cards = s.items.filter(it => it.t === 'iocard');
    let lo = null, hi = null;
    for (const card of cards) {
      const b = cardBox(card);
      if (b.x < 10 || b.x + b.w > 410 || b.y < 10 || b.y + b.h > 262) add('io', 'I/Oカードが図枠からはみ出しています', s, card.id);
      let prev = null;
      for (const r of card.rows) {
        const a = parseAddr(r.addr);
        if (!a) continue;
        const key = normAddr(r.addr);
        if ((card.dir === 'in') !== (a.letter === 'X')) add('io', `${card.dir === 'in' ? '入力' : '出力'}カードに ${r.addr} があります（X と Y の取り違え）`, s, card.id);
        if (firstAt.has(key)) add('io', `同じアドレス ${r.addr} が2回出てきます`, s, card.id); else firstAt.set(key, card.id);
        if (prev !== null && a.n !== prev + 1) add('io', `アドレス ${r.addr} が連番になっていません`, s, card.id);
        prev = a.n;
        if (lo === null || a.n < lo.n) lo = a;
        if (hi === null || a.n > hi.n) hi = a;
      }
    }
    // 頁名の（X040～X05F）
    const m = RANGE_RE.exec(s.title || '');
    if (m) {
      const a = parseAddr(m[1]), b = parseAddr(m[2]);
      if (a && b && a.letter !== b.letter) add('ioTitle', `頁名「${s.title}」：範囲の両端の英字が違います`, s);
      else if (a && b && lo && (a.n !== lo.n || b.n !== hi.n || a.letter !== lo.letter)) add('ioTitle', `頁名「${s.title}」の範囲と、このページのカードのアドレス（${lo.letter}${lo.n.toString(16).toUpperCase()}～${hi.letter}${hi.n.toString(16).toUpperCase()}）が合いません`, s);
    }
  }

  if (apt) {
    // 部品表
    const rows = aptBomRows(project);
    const autoTags = new Set(rows.filter(r => r.auto).map(r => r.tag));
    for (const r of rows) {
      if (r.auto && !r.model) add('bom', `部品 ${r.tag}：型式が入っていません`);
      if (!r.auto && r.tag && autoTags.has(r.tag)) add('bom', `部品表：手入力の器具番号 ${r.tag} が、回路の部品と重なっています`);
    }
    // 文字の @
    for (const s of project.sheets) for (const it of s.items) if (it.t === 'text' && /[@＠]/.test(it.text)) add('text', `文字に「@」が残っています（${it.text.slice(0, 20)}）`, s, it.id);
  }
  return out;
}

// ページの呼び名つきの文（画面用）
export const checkLabel = (project, row) => {
  const s = row.sheetId ? project.sheets.find(x => x.id === row.sheetId) : null;
  return s ? `${row.text}（ページ ${pageLabel(project, s)}）` : row.text;
};
