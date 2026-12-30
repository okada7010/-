// 部品使用明細（単独の施工資料）。割り付けは、作業報告書と同じ 34 列の方眼（houkoku.js の部品を使う）。ここで作った部品を、作業報告書へ引用する（quote.js）
//   1ページ目：題・発行日・管理No → 顧客・設備・内容・作業日・作成（印）→ 表。2ページ目からは、題の下に表の続き。備考は、表の下
import { authorOf } from './stamps.js';
import { HK_COLS, ROW_PX, toHan, hkKanriNo, wrapZen, zenRoom, hkKokyaku, kokyakuCell, hkParts, partTable, partWarns, rowsOf, partsTable, titleRows, maker, linesOf, gridHtml } from './houkoku.js';
import { applyParts } from './quote.js';
import { fmtDate } from './util.js';
import { keepWhole } from './nobreak.js';

const S = v => String(v ?? '').trim();
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
const BOTTOM = 58, FIRST = 11, NEXT = 3, BLANK = 5;                              // 表の題の行（1ページ目・2ページ目から）。部品が無いときは、手書き用に空の行を出す

export function meisaiSheets(site, doc, rev) {
  const r0 = rev || doc.cur, b = r0?.body || {}, by = authorOf(r0, r0?.by || site?.info?.tanto), n = hkParts(b).length;
  const items = n ? partTable(b) : Array.from({ length: BLANK }, () => ({ kubun: '', name: '', kata: '', maker: '', qty: '', biko: '', rows: 1 }));
  const chunks = [];
  for (let k = 0; k < items.length;) {
    const cap = BOTTOM - (chunks.length ? NEXT : FIRST) - 1; let e = k + 1;
    while (e < items.length && rowsOf(items.slice(k, e + 1)) <= cap) e++;
    chunks.push(items.slice(k, e)); k = e;
  }
  const biko = S(b.biko) ? b.biko.replace(/\s+$/, '').split(/\r?\n/).flatMap(t => wrapZen(toHan(t), Math.floor(zenRoom(29)))) : [], boxes = [];
  for (let k = 0; k < biko.length; k += BOTTOM - NEXT + 1) boxes.push(biko.slice(k, k + BOTTOM - NEXT + 1));
  const sheets = chunks.map((list, pi) => {
    const K = maker(), row = pi ? NEXT : FIRST;
    titleRows(K, b, '部品使用明細');
    if (!pi) head(K, b, by);
    partsTable(K, { row, items: list, more: pi > 0, title: pi ? '使用部品' : `使用部品（計${n}明細）` });
    return { K, end: row + 1 + rowsOf(list) };
  });
  boxes.forEach((list, k) => {                                                   // 備考：表の下。入らなければ、次のページへ
    const need = Math.max(2, list.length);
    if (sheets.at(-1).end + need > BOTTOM || k) { const K = maker(); titleRows(K, b, '部品使用明細'); sheets.push({ K, end: NEXT - 1 }); }
    const s = sheets.at(-1), r1 = s.end + 1, r2 = Math.min(BOTTOM, s.end + need);
    s.K.cell(r1, 1, r2, 4, k ? '備考（続き）' : '備考', { cls: 'fit' }); s.K.cell(r1, 5, r2, HK_COLS, list.join('\n'), { cls: 'wrap l' });
    s.K.h(s.end, 1, HK_COLS, 't'); s.K.v(4, r1, r2, 't'); s.end = r2;
  });
  return sheets.map(({ K, end }, pi) => {
    K.h(2, 1, HK_COLS, 'M'); K.h(end, 1, HK_COLS, 'M'); K.v(0, 3, end, 'M'); K.v(HK_COLS, 3, end, 'M');
    return { n: pi + 1, bottom: BOTTOM, cells: K.cells, ...linesOf(K), rowPx: () => ROW_PX, name: pi ? `${pi + 1}ページ目` : '部品使用明細', cls: 'hkm', photos: [] };
  });
}

function head(K, b, by) {
  const { cell, h, v } = K, k = hkKokyaku(b), basho = toHan(S(b.basho)), days = [...new Set([b.date1, b.dateTo].filter(isYmd))].map(fmtDate).join('～');
  cell(3, 1, 4, 4, '顧客/担当者'); cell(3, 5, 4, 26, kokyakuCell(k, 36), { k: 'kokyaku', cls: 'wrap', x: k.name && !k.tanto ? { t: 'onchu', name: k.name } : null });
  cell(3, 27, 4, 28, '作成'); cell(3, 29, 4, 34, '', { seal: by });
  cell(5, 1, 6, 4, '設備名称');
  if (basho) { cell(5, 5, 5, 34, basho, { k: 'basho', cls: 'fit' }); cell(6, 5, 6, 34, toHan(S(b.setsubi)), { k: 'setsubi', cls: 'fit' }); h(5, 5, 34, 't'); } else cell(5, 5, 6, 34, toHan(S(b.setsubi)), { k: 'setsubi', cls: 'wrap' });
  cell(7, 1, 8, 4, '内容'); cell(7, 5, 8, 34, toHan(S(b.naiyo)), { k: 'naiyo', cls: 'wrap' });
  cell(9, 1, 10, 4, '作業日'); cell(9, 5, 10, 34, days, { k: 'date1' });
  for (const r of [4, 6, 8]) h(r, 1, 34, 't');
  v(4, 3, 10, 't'); v(26, 3, 4, 't'); v(28, 3, 4, 't');
}

export function meisaiHtml(site, doc, rev) {
  return keepWhole(`<div class="rp" lang="ja">${meisaiSheets(site, doc, rev).map(sh => `<div class="sheet">${gridHtml(sh)}</div>`).join('')}</div>`);
}

// ファイル名：作業報告書と同じ並び（入っていない項目は省く）。Excel と PDF は同じ名前
export function meisaiFileName(b) {
  const d = isYmd(b?.date1) ? b.date1.replace(/-/g, '') : '', no = hkKanriNo(b?.kanriNo);
  return `【部品使用明細】${[hkKokyaku(b).name, d || no ? `K${d.slice(2)}${no}` : '', toHan(S(b?.naiyo)), d].filter(Boolean).join('_')}`.replace(/[\\/:*?"<>|\r\n\t]/g, '・');
}

// 渡す前の確認（形は hkChecks と同じ）
export function meisaiChecks(b, by = '') {
  const out = [], add = (lv, text) => out.push({ lv, text });
  if (!hkParts(b).length) add('err', '部品が1件も入っていません（このまま出すと、手書き用の空の行を出します）。');
  const lack = [['顧客', hkKokyaku(b).name], ['設備名称', S(b?.setsubi)], ['内容', S(b?.naiyo)]].filter(([, v]) => !v).map(([n]) => n);
  if (lack.length) add('warn', `まだ入っていない項目：${lack.join('・')}`);
  if (isYmd(b?.date1) && isYmd(b?.dateTo) && b.dateTo < b.date1) add('warn', `終了日が、開始日より前になっています（開始 ${fmtDate(b.date1)}／終了 ${fmtDate(b.dateTo)}）。`);
  if (!S(by)) add('warn', '作成者が入っていません（「項目」の「作成・改訂した人」か、現場情報の「当社担当（作成者）」に入れると、作成欄に印が入ります）。');
  for (const x of partWarns(b)) add('warn', x);
  return out;
}

// 作業報告書へ引用する。fresh：新しく作った作業報告書（部品のほかに、管理No・顧客・設備・内容・作業日も写す）
export function meisaiToHoukoku(m, b, fresh) {
  if (fresh) for (const k of ['kanriNo', 'kokyaku', 'tanto', 'basho', 'setsubi', 'naiyo', 'date1', 'dateTo']) if (S(m[k])) b[k] = m[k];
  let kubun = '';
  return applyParts(b, hkParts(m).map(p => ({ ...p, kubun: kubun = p.kubun || kubun })));
}
