// ZAC の画面を読む：画面のコピー（貼り付け）と、Chrome のボタンで使う。一覧の画面と、案件1つの画面の両方
//   読むのは、決まった見出しの値だけ。金額・メモなどの見出しは、値の区切りとしてだけ使う
import { norm } from './table.js';
import { readZac, zacCell } from './zac.js';

const LABELS = {
  no: ['JOBNo.', 'JOB No.', 'JOB番号', '案件番号'], name: ['案件名', '案件名称'],
  user: ['エンドユーザー', 'エンドユーザー名', 'クライアント', 'クライアント名', 'クライアント（エンドユーザー）'],
  kyaku: ['得意先', '得意先名', '得意先（代理店）', '契約先', '契約先名'], tanto: ['営業担当者', '営業担当'], stage: ['進捗', '案件進捗', '進捗状況'],
  juchuY: ['受注予定日'], juchu: ['受注日'], uriageY: ['売上予定日'], kanryoY: ['完了予定日'], naiyo: ['案件内容']
};
// 読まない見出し（となりの空の欄に、これらを値として入れないため）
const OTHER = ['旧JOBNo.', '請求先', '集計区分', '集計用セグメント', 'WF区分', '受注形態', '進行基準タイプ', '適格請求書', 'プロジェクト', '引合日', '請求日', '請求予定日', '入金日', '入金予定日',
  '売上日', '売上計上日', '完了日', '納期', '受注金額', '売上金額', '見積金額', '予算金額', '原価', '粗利', '粗利率', 'メモ', '備考', '部門', '所属', '登録日', '更新日', '登録者', '更新者', '添付ファイル'];
const KEY = new Map([...Object.entries(LABELS).flatMap(([k, a]) => a.map(n => [norm(n), k])), ...OTHER.map(n => [norm(n), '-'])]);
// 見出しに付く印（必須・並べ替え）を除く
const bare = v => String(v ?? '').replace(/[▲▼△▽↑↓⇅*＊※]|[（(［[【]?必須[）)］\]】]?/g, '').trim();
export const labelKey = v => { const t = bare(v); return t.length <= 20 ? KEY.get(norm(t)) || '' : ''; };
const isNo = v => /^(?=.*\d)[A-Z0-9-]{4,20}$/i.test(String(v ?? '').normalize('NFKC').trim());
const has = v => String(v ?? '').trim() !== '';

// 画面の行 → { list: 案件の並び（読めなければ null）, labels: 見つかった見出し }
export function zacPage(rows) {
  const list = readList(rows); if (list.length) return { list, labels: [] };
  const { p, labels } = readOne(rows), top = readHead(rows);
  // 上の見出しが正。下の項目（エンドユーザーなど）は、値のあるものだけ足す（ほかのタブで読んだ内容を、空で消さないため）
  if (top) { const { stage, uriageY, ...rest } = p; return { list: [{ ...Object.fromEntries(Object.entries(rest).filter(([, v]) => has(v))), ...top }], labels }; }
  return isNo(p.no) && p.name ? { list: [p], labels } : { list: null, labels };
}

// 案件の画面の、上の見出し：「受承　番号 案件名」と、その下の「営業担当者 社員番号 名前　売上予定日 …」。どのタブでも同じ所に出る
//   一覧の行と取り違えないよう、すぐ後に「営業担当者」があるものだけ。番号が2つ以上見つかる画面は読まない
function readHead(rows) {
  const text = rows.flat().filter(has).map(v => String(v).trim()).join('\n'), one = v => zacCell('name', v.replace(/\s+/g, ' '));
  const all = [...text.matchAll(/(?:^|\s)(?:(引未|引承|受承|請済|売確|売完|失完)\s+)?(\d{5,10})\s+(\S[^\n]*)\n(?:[^\n]*\n){0,2}?営業担当者?(?=([\s\S]{0,200}))/g)];
  if (!all.length || all.some(m => m[2] !== all[0][2])) return null;
  const [, stage, no, name, sub] = all[0], p = { no, name: one(name) };
  const tanto = /^[\s:：]*(?:\d{3,6}[\s:：]+)?([^\n\d]*?)\s*(?:売上|受注|与信|\n|$)/.exec(sub)?.[1], day = /売上予定日[\s:：]*(\d{4}[/年-]\d{1,2}[/月-]\d{1,2})/.exec(sub)?.[1];
  if (stage) p.stage = stage;
  if (tanto) p.tanto = one(tanto);
  if (day) p.uriageY = zacCell('uriageY', day);
  return p;
}

function readList(rows) {
  const out = new Map();
  rows.forEach((r, i) => {
    const ks = r.map(labelKey); if (!ks.includes('no') || !ks.includes('name')) return;
    const at = ks.indexOf('no'), end = rows.findIndex((x, j) => j > i && x.map(labelKey).filter(Boolean).length > 1);
    // 一覧の行は、番号の列に番号があるものだけ（合計・ページ送り・ほかの表は飛ばす）
    const body = rows.slice(i + 1, end < 0 ? undefined : end).filter(x => isNo(x[at]) && x.length > 1);
    for (const p of readZac([ks.map(k => LABELS[k]?.[0] || ''), ...body]) || []) if (p.name && !out.has(p.no)) out.set(p.no, p);
  });
  // 見出しの下に1行だけなら、案件1つの画面のことがある（ほかの項目も読むため、readOne に任せる）
  return out.size > 1 ? [...out.values()] : readOne(rows).p.name ? [] : [...out.values()];
}

function readOne(rows) {
  const p = {}, labels = [];
  const put = (k, label, v) => {
    if (k === '-') return;
    if (!labels.includes(label)) labels.push(label);
    const t = has(v) ? zacCell(k, String(v).slice(0, 500)) : '';
    if (!has(p[k])) p[k] = k === 'no' && !isNo(t) ? '' : t;
  };
  const used = new Set();                                                           // 見出しの下の値として読んだ行
  rows.forEach((row, r) => {
    if (used.has(r)) return;
    const ks = row.map(labelKey), cells = row.map((v, i) => i).filter(i => has(row[i]));
    const below = rows[r + 1] || [], free = !below.some(labelKey);
    // 見出しだけの行の下に、値の行
    if (cells.length > 1 && cells.every(i => ks[i]) && free && below.length >= row.length) { used.add(r + 1); cells.forEach(i => put(ks[i], bare(row[i]), below[i])); return; }
    cells.forEach((i, n) => {
      if (!ks[i]) {
        const m = /^([^:：]{2,20})[:：]\s*([\s\S]*)$/.exec(String(row[i]).trim()), k = m && labelKey(m[1]);   // 見出し：値
        if (k) put(k, bare(m[1]), m[2]);
        return;
      }
      const next = cells[n + 1], one = cells.length === 1 && row.length === 1 && below.length === 1 && free && !/^[^:：]{2,20}[:：]/.test(below[0]);
      put(ks[i], bare(row[i]), next !== undefined ? (ks[next] ? '' : row[next]) : one ? below[0] : '');
    });
  });
  return { p, labels };
}

export const textRows = t => String(t ?? '').split(/\r?\n/).map(l => l.split('\t'));

// ── 画面（DOM）→ 行。表・入力欄・見出しと値が並んだ形を、行とセルにする
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'HEAD', 'IFRAME', 'BUTTON']);
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'CODE', 'EM', 'FONT', 'I', 'LABEL', 'MARK', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U', 'WBR', 'IMG']);
const CELL = /^(cell|gridcell|columnheader|rowheader)$/, TEXTY = /^(text|search|date|number|tel|)$/;
const squash = v => String(v ?? '').replace(/[\s\u00a0]+/g, ' ').trim();

// live：いま開いている画面（見えていないものを除き、入力欄の中身も読む）。貼り付けた HTML では false
export function domRows(root, live = false) {
  const rows = []; let row = [], buf = '', btn = '';   // btn：セルの中のボタンの文字。ほかに何も無いセル（並べ替えの見出しなど）だけで使う
  const cell = force => { const t = squash(buf); if (t || force) row.push(t); buf = ''; };
  const line = () => { cell(); if (row.length) rows.push(row); row = []; };
  const walk = n => {
    if (n.nodeType === 3) { buf += n.nodeValue; return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName.toUpperCase(), role = n.getAttribute('role') || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      const v = tag === 'SELECT' ? (n.selectedOptions?.[0]?.textContent ?? '') : tag === 'TEXTAREA' || TEXTY.test(n.getAttribute('type') || '') ? n.value : null;
      if (live && v !== null && shown(n)) { if (inCell) buf += ` ${v} `; else { cell(); buf = v; cell(true); } }
      return;
    }
    if (n.hidden || (live && !shown(n))) return;
    if (inCell && tag === 'BUTTON') { btn += n.textContent; return; }
    if (SKIP.has(tag)) return;
    const kids = () => { for (const c of n.childNodes) walk(c); };
    if (tag === 'BR') { buf += ' '; if (!inCell) line(); return; }
    if (tag === 'TR' || role === 'row' || tag === 'DT') { const was = inCell; inCell = false; line(); if (tag === 'DT') { kids(); cell(true); } else { kids(); line(); } inCell = was; return; }
    if (tag === 'DD') { cell(); kidsAsCell(n, kids); line(); return; }
    if (tag === 'TD' || tag === 'TH' || CELL.test(role)) { cell(); kidsAsCell(n, kids); return; }
    if (INLINE.has(tag)) {
      if (!inCell && labelKey(n.textContent) && !labelKey(n.parentElement?.textContent)) { cell(); kids(); cell(true); } else kids();
      return;
    }
    if (inCell) { buf += ' '; kids(); buf += ' '; } else { line(); kids(); line(); }
  };
  let inCell = false;
  // 1つのセルとして読む。中に表や、見出しと値の組があるとき（画面の割り付けに使った表）は、中を行として読む
  const kidsAsCell = (n, kids) => {
    const was = inCell, before = row.length;
    if (n.querySelector('tr, dl, [role=row]') || (n.tagName !== 'TH' && n.getAttribute('role') !== 'columnheader' && nested(n))) { inCell = false; line(); kids(); line(); inCell = was; return; }
    inCell = true; btn = ''; kids(); inCell = was;
    if (row.length === before && !has(buf)) buf = btn;
    if (row.length === before || has(buf)) cell(true);
  };
  const nested = n => (labelKey(n.textContent) ? live && !!n.querySelector('input, select, textarea') : [...n.querySelectorAll('*')].some(e => !e.children.length && labelKey(e.textContent)));
  const shown = n => { try { return n.checkVisibility ? n.checkVisibility({ visibilityProperty: true }) : !!n.getClientRects().length; } catch { return true; } };
  walk(root); line();
  return rows;
}
