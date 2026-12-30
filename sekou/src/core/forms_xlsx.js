// 型から作った施工資料の Excel。
//   作業指示書・KYシート：社内の様式（Excel）と同じ並び（A4 横・1ページ幅）
//   作業報告書：社内の統一フォーマット（原紙の 1回ver／2回ver。houkoku_xlsx.js）
//   そのほか（施工計画書・施工要領書・作業手順書・完了報告書）：項目を上から順に並べた表
import { book, addSheet, FONT, HEAD } from './xlsx.js';
import { fmtDate, youbi, clone } from './util.js';
import { sekoshaOf } from './model.js';
import { revLabel, allRevs } from './docs.js';
import { TEMPLATES, migrateBody, KY_GYOMU } from './templates.js';
import { shijiTime, SHIJI_KEYS } from './forms.js';
import { stampAll } from './seal.js';
import { docStamps, authorOf } from './stamps.js';
import { zenWidth } from './houkoku.js';
import { houkokuWorkbook, sheetsWorkbook } from './houkoku_xlsx.js';
import { meisaiSheets } from './meisai.js';
import { isTaisei, taiseiPages } from './taisei.js';
import { yoshikiWorkbook } from './yoshiki_xlsx.js';
import { addMap, colName } from './mapsheet.js';

const K = { style: 'thin', color: { argb: 'FF000000' } }, M = { style: 'medium', color: { argb: 'FF000000' } };
const BOX = { top: K, left: K, bottom: K, right: K };
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } };
const dayW = d => (d ? `${fmtDate(d)}（${youbi(d)}）` : '');
const filled = (x, keys) => x && keys.some(k => String(x[k] ?? '').trim());
const wrapped = (v, zen) => String(v ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(zenWidth(l) / zen)), 0); // 欄の幅で折り返したあとの行数（zen：1行に入る全角の数）
const formNo = (doc, r) => [doc.no, revLabel(r.rev), fmtDate(r.date)].filter(Boolean).join('　');

const MAPS = new WeakMap();                                                    // 読み戻しの対応表（mapsheet.js）を付けるシート → その行
// o.k：項目の名前　o.t：読み方（mapsheet.js の READ）　o.o：読み方の補足　o.end：いちばん下の行（途中に行を足したかを見分ける）
// (r1,c1)〜(r2,c2) を結合して、値と見た目を付ける。o：{ bold, size, h（横の位置）, v（縦の位置）, fill, border（false で罫線なし・'medium' で太線）, color, underline, rot, fit（1行の欄：入りきらなければ字を縮める） }
function box(ws, r1, c1, r2, c2, v, o = {}) {
  if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
  const b = o.border === 'medium' ? { top: M, left: K, bottom: M, right: K } : BOX;
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
    const cell = ws.getCell(r, c);
    if (o.border !== false) cell.border = b;
    if (o.fill) cell.fill = o.fill;
  }
  if (MAPS.has(ws)) { const at = `${colName(c1 - 1)}${r1}`; if (o.k) MAPS.get(ws).push([ws.name, at, o.k, o.t || 'text', o.o || '']); else if (o.end || (o.border !== false && (o.fill || o.bold) && v)) MAPS.get(ws).push([ws.name, at, '', o.end ? 'end' : 'label', v]); }
  const cell = ws.getCell(r1, c1);
  cell.value = v ?? '';
  cell.font = { ...FONT, size: o.size || 10, bold: !!o.bold, ...(o.color ? { color: { argb: o.color } } : {}), ...(o.underline ? { underline: true } : {}) };
  cell.alignment = { vertical: o.v || 'middle', horizontal: o.h || 'center', ...(o.fit ? { shrinkToFit: true } : { wrapText: true }), ...(o.rot ? { textRotation: o.rot } : {}) };
  return cell;
}

// ── 作業指示書 ──
export function shijiWorkbook(site, doc, rev, opt = {}) {
  const i = site.info, r0 = rev || doc.cur, b = migrateBody('shiji', clone(r0.body || {}));
  const wb = book(), ws = addSheet(wb, '作業指示書', true); MAPS.set(ws, []);
  [15, 9, 22, 20, 13, 19, 21.5, 21.5].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  let r = 1;
  box(ws, r, 1, r, 8, '【　作　業　指　示　書　】', { size: 16, bold: true, border: false });
  ws.getRow(r).height = 30; r++;
  ws.pageSetup.horizontalCentered = true;
  box(ws, r, 1, r, 8, sekoshaOf(i), { h: 'right', bold: true, border: false }); r++;
  // 左の項目（2段）と右の押印欄（見出し＋印）の、上と下をそろえる：4行を、左は 2＋2、右は 1＋3 に分ける
  box(ws, r, 1, r + 1, 1, '現場名', { fill: GREY }); box(ws, r, 2, r + 1, 3, [i.kyaku, i.genba].filter(Boolean).join('　'), { fit: true });
  box(ws, r, 4, r + 1, 4, '作業名', { fill: GREY }); box(ws, r, 5, r + 1, 6, b.sagyo, { fit: true, k: 'sagyo' });
  box(ws, r + 2, 1, r + 3, 1, '作業日', { fill: GREY }); box(ws, r + 2, 2, r + 3, 3, dayW(b.date), { fit: true, k: 'date', t: 'date' });
  box(ws, r + 2, 4, r + 3, 4, '作成日', { fill: GREY }); box(ws, r + 2, 5, r + 3, 6, fmtDate(r0.date), { fit: true });
  box(ws, r, 7, r, 7, '現場責任者', { fill: GREY }); box(ws, r, 8, r, 8, '作 成 者', { fill: GREY });
  box(ws, r + 1, 7, r + 3, 7, ''); box(ws, r + 1, 8, r + 3, 8, '');
  [18, 11, 14.5, 14.5].forEach((h, n) => { ws.getRow(r + n).height = h; });
  stampAll(wb, ws, docStamps('shiji'), r0.by || i.tanto, r0.stamps, opt, [[r + 1, 7, r + 3, 7], [r + 1, 8, r + 3, 8]], 48); // 押印欄
  r += 4;
  ws.getRow(r).height = 8; r++;
  box(ws, r, 1, r, 2, '作　業　時　間', { fill: GREY }); box(ws, r, 3, r + 1, 4, '場所、作業内容 等', { fill: GREY });
  box(ws, r, 5, r + 1, 6, '作　　業　　者', { fill: GREY }); box(ws, r, 7, r + 1, 8, '特記事項、安全対策', { fill: GREY }); r++;
  box(ws, r, 1, r, 1, '作業責任者', { fill: GREY }); box(ws, r, 2, r, 2, '人　員', { fill: GREY });
  ws.views = [{ state: 'frozen', ySplit: r }];
  ws.pageSetup.printTitlesRow = `${r - 1}:${r}`;
  r++;
  let rows = (Array.isArray(b.rows) ? b.rows : []).filter(x => filled(x, SHIJI_KEYS));
  if (!rows.length) rows = Array.from({ length: 4 }, () => ({}));
  // 枠の途中でページが分かれないように：様式と同じ 8 枠までは1ページに収め、それより多いときは、枠の境目に改ページを入れる
  const one = rows.length <= 8;
  if (one) ws.pageSetup.fitToHeight = 1;
  const MAX_H = 405;                      // Excel の1行の高さの上限（409）より、少し小さく
  const PAGE = 430;                       // A4 横の1ページに入る高さ（pt）。余白と、幅を合わせる縮小のぶんを見て、少なめに取る
  let used = 150, last = 0;               // 1ページめは、題と現場名などの行のぶんが先に入る
  for (const [n, x] of rows.entries()) {
    const K1 = c => `rows.${n}.${c}`;
    const day = String(x.day ?? '').trim() ? 22 : 0;
    const tall = Math.min(MAX_H * 2, Math.max(40, Math.max(wrapped(x.work, 20), wrapped(x.workers, 15), wrapped(x.safety, 20)) * 14 + 6));
    if (!one && last && used + day + tall > PAGE) { ws.getRow(last).addPageBreak(); used = 40; } // 次のページは、見出しの2行（毎ページに出る）から
    used += day + tall;
    if (day) { box(ws, r, 1, r, 8, x.day, { size: 11, k: K1('day') }); ws.getRow(r).height = 22; r++; }
    box(ws, r, 1, r, 2, shijiTime(x.time), { k: K1('time'), t: 'slot' });
    box(ws, r + 1, 1, r + 1, 1, x.leader, { k: K1('leader') }); box(ws, r + 1, 2, r + 1, 2, `${x.nin ?? ''}　名`, { h: 'right', k: K1('nin'), t: 'nin' });
    box(ws, r, 3, r + 1, 4, x.work, { h: 'left', v: 'top', k: K1('work') }); box(ws, r, 5, r + 1, 6, x.workers, { h: 'left', v: 'top', k: K1('workers') }); box(ws, r, 7, r + 1, 8, x.safety, { h: 'left', v: 'top', k: K1('safety') });
    const head = Math.max(20, tall - MAX_H); ws.getRow(r).height = head; ws.getRow(r + 1).height = tall - head;
    r += 2; last = r - 1;
  }
  if (String(b.chui ?? '').trim()) { box(ws, r, 1, r, 8, b.chui, { h: 'left', border: false, k: 'chui' }); ws.getRow(r).height = Math.max(18, wrapped(b.chui, 66) * 15); r++; }
  box(ws, r, 1, r, 8, formNo(doc, r0), { h: 'right', size: 8, border: false, color: 'FF595959', end: 1 });
  addMap(wb, 'shiji', MAPS.get(ws));
  return wb;
}

// ── KYシート ──（列：左半分 A〜F、右半分 G〜M）
export function kyWorkbook(site, doc, rev, opt = {}) {
  const i = site.info, r0 = rev || doc.cur, b = migrateBody('ky', clone(r0.body || {}));
  const wb = book(), ws = addSheet(wb, 'KYシート', true, true); MAPS.set(ws, []);
  ws.pageSetup.horizontalCentered = true;
  [5, 10, 14, 10, 12, 21, 5, 10, 14, 9, 9, 14, 12].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  const L = { fill: null, bold: true };
  const pick = (v, a) => (v === a ? `（${a}）` : a);
  const work = String(b.sagyo ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const work5 = [...work.slice(0, 4), work.slice(4).join('　')];
  const rounds = (Array.isArray(b.rounds) ? b.rounds : []).filter(x => filled(x, ['mark', 'danger', 'juten', 'taisaku']));
  while (rounds.length < 6) rounds.push({});
  let duty = (Array.isArray(b.shikakusha) ? b.shikakusha : []).filter(x => filled(x, ['gyomu', 'name']));
  if (!duty.length) duty = KY_GYOMU.map(g => ({ gyomu: g, name: '' }));
  const nRow = Math.max(7, duty.length);
  const H = 18;

  let r = 1;
  box(ws, r, 1, r, 6, 'Ｋ Ｙ （危険予知）シート', { size: 16, bold: true, underline: true, border: false });
  box(ws, r, 7, r, 9, sekoshaOf(i), { bold: true, border: false });
  box(ws, r, 10, r, 11, '確　　認', { fill: GREY, bold: true, size: 9 }); box(ws, r, 12, r, 12, '現場責任者', { fill: GREY, bold: true, size: 9 }); box(ws, r, 13, r, 13, '作業責任者', { fill: GREY, bold: true, size: 9 });
  ws.getRow(r).height = 28; r++;
  box(ws, r, 10, r + 1, 11, ''); box(ws, r, 12, r + 1, 12, ''); box(ws, r, 13, r + 1, 13, '');
  ws.getRow(r).height = H; ws.getRow(r + 1).height = H;
  stampAll(wb, ws, docStamps('ky'), r0.by || i.tanto, r0.stamps, opt, [[r, 10, r + 1, 11], [r, 12, r + 1, 12], [r, 13, r + 1, 13]], 44); // 押印欄
  box(ws, r, 1, r, 2, '客　先　名', L); box(ws, r, 3, r, 6, i.kyaku, { fit: true }); r++;
  box(ws, r, 1, r, 2, '工 事 名 称', L); box(ws, r, 3, r, 6, i.koji, { fit: true }); r++;
  box(ws, r, 1, r, 2, '作 業 場 所', L); box(ws, r, 3, r, 4, b.basho, { fit: true, k: 'basho' }); box(ws, r, 5, r, 5, '作業年月日', L); box(ws, r, 6, r, 6, dayW(b.date), { size: 9, fit: true, k: 'date', t: 'date' }); r++;
  box(ws, r, 1, r, 2, '作業指揮者', L); box(ws, r, 3, r, 4, b.shiki, { fit: true, k: 'shiki' }); box(ws, r, 5, r, 5, '協力会社', L); box(ws, r, 6, r, 6, b.kaisha, { size: 9, fit: true, k: 'kaisha' });
  box(ws, r, 7, r, 13, `労災番号：${b.rousai ?? ''}`, { k: 'rousai', t: 'pre', o: '労災番号：', h: 'left', bold: true, size: 9, border: false }); r++;
  box(ws, r, 1, r + 4, 2, '本日の\n\n作業内容', L);
  work5.forEach((w, n) => box(ws, r + n, 3, r + n, 6, w, { fit: true, k: 'sagyo', t: 'line' }));
  box(ws, r, 7, r, 9, 'ヒヤリハット確認'); box(ws, r, 10, r, 10, pick(b.hiyari, '有'), { k: 'hiyari', t: 'ari', o: '有' }); box(ws, r, 11, r, 11, pick(b.hiyari, '無'), { k: 'hiyari', t: 'ari', o: '無' }); box(ws, r, 12, r, 13, b.hiyariMemo, { k: 'hiyariMemo', h: 'left', fit: true });
  box(ws, r + 1, 7, r + 1, 9, '昼礼実施'); box(ws, r + 1, 10, r + 1, 10, pick(b.chuurei, '有'), { k: 'chuurei', t: 'ari', o: '有' }); box(ws, r + 1, 11, r + 1, 11, pick(b.chuurei, '無'), { k: 'chuurei', t: 'ari', o: '無' }); box(ws, r + 1, 12, r + 1, 13, b.chuureiMemo, { k: 'chuureiMemo', h: 'left', fit: true });
  box(ws, r + 2, 7, r + 2, 9, '監督→協力会社(作業者)', { bold: true });
  box(ws, r + 2, 10, r + 4, 13, b.kantoku, { k: 'kantoku', h: 'left', v: 'top' }); box(ws, r + 3, 7, r + 4, 9, '');
  for (let k = 2; k <= r + 4; k++) ws.getRow(k).height = H;
  r += 5;

  const n = rounds.length;
  box(ws, r, 1, r + n + 1, 1, '１Ｒ', { bold: true, size: 11 });
  box(ws, r, 2, r, 6, '【どんな危険がひそんでいるか？】\n（　『・・・なので（だから）　・・・になる』のように記入）', { bold: true });
  box(ws, r, 7, r + n + 1, 7, '３Ｒ', { bold: true, size: 11 });
  box(ws, r, 8, r, 13, '【危険に対してどうする】\n（２Rで絞り込んだ◎印を解消するための対策を記入）', { bold: true });
  ws.getRow(r).height = 30; r++;
  box(ws, r, 2, r, 2, '危険項目', { bold: true, size: 9 }); box(ws, r, 3, r, 6, '危険・有害要因の特定', { bold: true });
  box(ws, r, 8, r, 8, '重点項目', { bold: true, size: 9 }); box(ws, r, 9, r, 13, '危険・有害要因の防止策', { bold: true });
  ws.getRow(r).height = H; r++;
  for (const [q, x] of rounds.entries()) {
    const K1 = c => `rounds.${q}.${c}`;
    box(ws, r, 2, r, 2, x.mark, { size: 11, k: K1('mark') }); box(ws, r, 3, r, 6, x.danger, { h: 'left', k: K1('danger') });
    box(ws, r, 8, r, 8, x.juten, { size: 11, k: K1('juten') }); box(ws, r, 9, r, 13, x.taisaku, { h: 'left', k: K1('taisaku') });
    ws.getRow(r).height = Math.max(H, Math.max(wrapped(x.danger, 27), wrapped(x.taisaku, 27)) * 15); r++;
  }
  box(ws, r, 1, r, 1, '２Ｒ', { bold: true, size: 11 });
  box(ws, r, 2, r, 6, '【これが危険のポイントだ】\n（１Ｒで重要な危険項目に○、更に絞り込んだ項目について◎印をつける）', { bold: true });
  box(ws, r, 7, r, 7, '４Ｒ', { bold: true, size: 11 });
  box(ws, r, 8, r, 13, '【私たちはこうする】\n（３Rから最重点実施項目をしぼり、区分欄に◎印をつける）', { bold: true });
  ws.getRow(r).height = 30; r++;
  box(ws, r, 1, r, 2, 'チーム\n行動目標', { bold: true, border: 'medium' }); box(ws, r, 3, r, 6, b.mokuhyo, { k: 'mokuhyo', h: 'left', border: 'medium' });
  box(ws, r, 7, r, 8, 'ワンポイント', { bold: true, border: 'medium' }); box(ws, r, 9, r, 13, `『　${String(b.onepoint ?? '').trim() || '　　　　　　　　'}　』 ： 指差唱和`, { k: 'onepoint', t: 'one', size: 13, border: 'medium' });
  ws.getRow(r).height = 34; r++;
  ws.getRow(r).height = 8; r++;

  // 本日の指名業務（左）と、作業者名・体調状況（右）
  const top = r, rowsB = Math.max(duty.length, nRow) + 1; // 最初の業務（高所作業者）は2行ぶん
  box(ws, top, 1, top + rowsB - 1, 1, '本日の指名業務', { bold: true, rot: 'vertical' });
  let q = top;
  Array.from({ length: Math.max(duty.length, nRow) }, (_, k) => duty[k] || {}).forEach((x, k) => {
    const span = k === 0 ? 1 : 0;
    box(ws, q, 2, q + span, 3, x.gyomu, { bold: true, size: 9, k: `shikakusha.${k}.gyomu` }); box(ws, q, 4, q + span, 5, x.name, { h: 'left', k: `shikakusha.${k}.name` });
    q += span + 1;
  });
  box(ws, top, 7, top, 9, '作業者名', { bold: true }); box(ws, top, 10, top, 10, '体調状況', { size: 9 });
  box(ws, top, 11, top, 12, '作業者名', { bold: true }); box(ws, top, 13, top, 13, '体調状況', { size: 9 });
  // 作業者名・体調状況は、本人が直筆で書く欄。いつも空欄で出す
  for (let k = 0; k < nRow; k++) {
    const rr = top + 1 + k;
    box(ws, rr, 7, rr, 9, ''); box(ws, rr, 10, rr, 10, '良　　悪', { size: 9 });
    box(ws, rr, 11, rr, 12, ''); box(ws, rr, 13, rr, 13, '良　　悪', { size: 9 });
  }
  for (let k = top; k < top + rowsB; k++) ws.getRow(k).height = H;
  r = top + rowsB;
  box(ws, r, 1, r, 13, '挨拶→体調確認→資格証確認→監督から一言→作業者から→各KY開始', { size: 11, border: false });
  ws.getRow(r).height = 20; r++;
  box(ws, r, 1, r, 13, formNo(doc, r0), { h: 'right', size: 8, border: false, color: 'FF595959', end: 1 });
  addMap(wb, 'ky', MAPS.get(ws));
  return wb;
}

// ── そのほかの型（項目を上から順に）──
const N = 12;
// opt.seals：印の絵 { 氏名: PNG }。押印欄に名前を入れた人の印を貼る（opt.seal だけのときは、右端に作成者の印）
export function docWorkbook(site, doc, rev, opt = {}) {
  if (doc.tpl === 'shiji') return shijiWorkbook(site, doc, rev, opt);
  if (doc.tpl === 'ky') return kyWorkbook(site, doc, rev, opt);
  if (isTaisei(doc.tpl)) return yoshikiWorkbook(taiseiPages(doc.tpl, (rev || doc.cur)?.body, (rev || doc.cur)?.stamps), { tpl: doc.tpl, seals: opt.seals || {} });
  if (doc.tpl === 'meisai') return sheetsWorkbook(meisaiSheets(site, doc, rev), { ...opt, seal: opt.seals?.[authorOf(rev || doc.cur, (rev || doc.cur).by || site.info?.tanto)] || opt.seal });
  if (doc.tpl === 'houkoku') return houkokuWorkbook(site, doc, rev, { ...opt, seal: opt.seals?.[authorOf(rev || doc.cur, (rev || doc.cur).by || site.info?.tanto)] || opt.seal }); // 社内の統一フォーマット（原紙と同じ割り付け）
  const i = site.info, r0 = rev || doc.cur, tpl = TEMPLATES[doc.tpl], b = r0.body || {};
  const wb = book(), ws = addSheet(wb, tpl?.name || doc.type || '資料', false);
  for (let c = 1; c <= N; c++) ws.getColumn(c).width = 8.5;
  let r = 1;
  box(ws, r, 1, r, N, doc.title || tpl?.name || doc.type, { size: 16, bold: true, border: false });
  ws.getRow(r).height = 30; r++;
  const pair = (k, v) => { box(ws, r, 1, r, 3, k, { fill: HEAD, bold: true }); box(ws, r, 4, r, N, v, { h: 'left' }); ws.getRow(r).height = Math.max(18, wrapped(v, 34) * 15); r++; };
  pair('文書番号', `${doc.no || ''}　${revLabel(r0.rev)}　${fmtDate(r0.date)}`);
  pair('客先名称', i.kyaku); pair('現場名', i.genba); pair('工事名称', i.koji); pair('工期', [fmtDate(i.from), fmtDate(i.to)].filter(Boolean).join(' 〜 ')); pair('施工', sekoshaOf(i));
  const head = label => { r++; box(ws, r, 1, r, N, label, { fill: HEAD, bold: true, h: 'left' }); r++; };
  const grid = (cols, rows) => {
    const w = Math.floor(N / cols.length), at = k => [k * w + 1, k === cols.length - 1 ? N : (k + 1) * w];
    cols.forEach((c, k) => box(ws, r, at(k)[0], r, at(k)[1], c, { fill: HEAD, bold: true, size: 9 }));
    r++;
    for (const row of rows.length ? rows : [cols.map(() => '')]) {
      row.forEach((v, k) => box(ws, r, at(k)[0], r, at(k)[1], v, { h: 'left', v: 'top' }));
      ws.getRow(r).height = Math.max(18, Math.max(...row.map(x => wrapped(x, Math.max(4, w * 3.9)))) * 15); r++;
    }
  };
  for (const f of tpl?.fields || []) {
    const v = b[f.k];
    if (f.type === 'table') { head(f.label); grid(f.cols.map(c => c.label), (Array.isArray(v) ? v : []).map(row => f.cols.map(c => row?.[c.k] ?? ''))); }
    else if (f.type === 'area') { head(f.label); box(ws, r, 1, r, N, v, { h: 'left', v: 'top' }); ws.getRow(r).height = Math.max(36, Math.min(400, wrapped(v, 46) * 15 + 6)); r++; }
    else pair(f.label, f.type === 'date' ? fmtDate(v) : v);
  }
  head('改訂履歴');
  grid(['版', '日付', '改訂の内容', '担当'], allRevs(doc).filter(x => x.rev <= r0.rev).map(x => [revLabel(x.rev), fmtDate(x.date), x.note || '', x.by || '']));
  return wb;
}
