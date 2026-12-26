// Excel（.xlsx）の書き出しと読み込み（ExcelJS）
import ExcelJS from 'exceljs/dist/exceljs.min.js';
import JSZip from 'jszip';
import { fmtDate, fmtMD, fmtYM, fmtTime, youbi, today, toMin, num } from './util.js';
import { INFO_FIELDS, EQUIP_COLS, DOC_GROUPS } from './model.js';
import { scheduleDays, scheduleSpan, slotsPerDay, barRange, kubunList } from './schedule.js';
import { buildGanttSheets } from './gantt_xlsx.js';
import { dayDiff } from './util.js';
import { dailyTotals, workerHours, monthlyReport } from './daily.js';
import { TODO_COLS } from './todo.js';
import { dailyAllProgress } from './link.js';
import { validDate } from './schedule.js';
import { revLabel, issueGroup } from './docs.js';

const FONT = { name: '游ゴシック', size: 11 };
const THIN = { style: 'thin', color: { argb: 'FF333333' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEAD = fill('FFE8ECF1'), BAND = fill('FFFFF2CC'), BAR = fill('FF4472C4'), HOL = fill('FFEEEEEE');

function book() {
  const wb = new ExcelJS.Workbook();
  wb.creator = '施工管理資料ツール';
  wb.created = new Date();
  return wb;
}
// onePage：縦も1ページに収める（工程表だけ。行の多い表は、横幅だけ合わせて縦は続きのページへ）
function addSheet(wb, name, landscape, onePage = false) {
  const ws = wb.addWorksheet(String(name).replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || 'Sheet1', {
    pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: onePage ? 1 : 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } }
  });
  return ws;
}
export { book, addSheet, put, deco, FONT, HEAD }; // 様式の Excel（forms_xlsx.js）でも使う
// 値は触らずに、見た目だけ付ける（結合したセルの2つめ以降に値を書くと、先頭の値が消えるため）
function deco(ws, r, c, style = {}) { return put(ws, r, c, undefined, style); }
function put(ws, r, c, v, style = {}) {
  const cell = ws.getCell(r, c);
  if (v !== undefined) cell.value = v;
  cell.font = { ...FONT, ...(style.font || {}) };
  cell.alignment = { vertical: 'middle', wrapText: true, ...(style.alignment || {}) };
  if (style.border !== false) cell.border = BORDER;
  if (style.fill) cell.fill = style.fill;
  if (style.numFmt) cell.numFmt = style.numFmt;
  return cell;
}
// 壁時計の日時を、Excel の日時にする（ExcelJS は UTC の値をそのまま書く）
function xlDate(dateIso, hm) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso || '');
  if (!m) return null;
  const t = toMin(hm);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 0, Number.isNaN(t) ? 0 : t));
}

// 見出し（題・現場の項目）＋表、の形のシート。次に書く行の番号を返す
function tableSheet(wb, name, title, metaPairs, cols, rows, landscape = true) {
  const ws = addSheet(wb, name, landscape);
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = i ? c.w || 14 : Math.max(11, c.w || 14); });   // 1列めには、上の項目名（客先名称など）も入る
  let r = 1;
  ws.mergeCells(r, 1, r, cols.length);
  put(ws, r, 1, title, { font: { size: 16, bold: true }, alignment: { horizontal: 'center' }, border: false });
  ws.getRow(r).height = 28; r++;
  for (const [k, v] of metaPairs) {
    put(ws, r, 1, k, { fill: HEAD, font: { bold: true } });
    if (cols.length > 2) ws.mergeCells(r, 2, r, cols.length);
    put(ws, r, 2, v ?? '');
    r++;
  }
  r++;
  cols.forEach((c, i) => put(ws, r, i + 1, c.label, { fill: HEAD, font: { bold: true }, alignment: { horizontal: 'center' } }));
  const headRow = r; r++;
  for (const row of rows) {
    cols.forEach((c, i) => put(ws, r, i + 1, row[i] ?? '', { numFmt: c.numFmt, alignment: { horizontal: c.align || 'left', vertical: 'top' } }));
    r++;
  }
  ws.views = [{ state: 'frozen', ySplit: headRow }];
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`;
  return { ws, next: r };
}

const basicMeta = i => [['客先名称', i.kyaku], ['工事名称', i.koji], ['現場名', i.genba]];

// ── 施工管理工程表（1日刻み：予定・実績のガントチャート。社内の様式どおり。A3横・1ページ） ──
function ganttWorkbook(site, s, opt) {
  const wb = book();
  buildGanttSheets(wb, site, s, opt);
  return wb;
}

// ── 工程表（A4横・1ページ） ──
// opt.seal：作成者の印（PNG）。施工管理工程表の「作成」の欄に貼る
// wb・name：時間刻みの表を、ほかのブックに「取り込み用」のシートとして足すとき（report_xlsx.js）
export function scheduleWorkbook(site, s, opt = {}, wb = book(), name = '工程表') {
  if (s.unit === 'day') return ganttWorkbook(site, s, opt);
  const ws = addSheet(wb, name, true, true);
  const i = site.info, days = scheduleDays(s), spd = slotsPerDay(s), hour = s.unit === 'hour';
  const total = Math.max(days.length * spd, 1), last = 3 + total;
  ws.getColumn(1).width = 36; ws.getColumn(2).width = hour ? 13 : 9; ws.getColumn(3).width = hour ? 13 : 9;
  for (let c = 4; c <= last; c++) ws.getColumn(c).width = hour ? 3 : 3.6;
  const sp = scheduleSpan(s);
  const span = sp ? `${fmtDate(sp.from)} 〜 ${fmtDate(sp.to)}` : [fmtDate(i.from), fmtDate(i.to)].filter(Boolean).join(' 〜 ');

  ws.mergeCells(1, 1, 1, last);
  put(ws, 1, 1, '工程表', { font: { size: 16, bold: true }, alignment: { horizontal: 'center' }, border: false });
  ws.getRow(1).height = 28;
  const metaRows = [['御客様名称', i.kyaku], ['工事名・作業名', [i.koji, s.name !== '工程表' ? s.name : ''].filter(Boolean).join('　')], ['工事期間', span],
    ['作成日／最終更新日', `${fmtDate(s.created)} ／ ${fmtDate(s.updated)}${i.tanto ? `　作成者：${i.tanto}` : ''}`]];
  metaRows.forEach(([k, v], n) => {
    put(ws, 2 + n, 1, k, { fill: HEAD, font: { bold: true } });
    ws.mergeCells(2 + n, 2, 2 + n, last);
    put(ws, 2 + n, 2, v || '');
  });

  const h1 = 7, h2 = 8;
  for (const [c, label] of [[1, '作業内容'], [2, '開始'], [3, '終了']]) {
    ws.mergeCells(h1, c, h2, c);
    put(ws, h1, c, label, { fill: HEAD, font: { bold: true }, alignment: { horizontal: 'center' } });
    deco(ws, h2, c, { fill: HEAD });
  }
  const small = { font: { size: 8 }, alignment: { horizontal: 'center' }, fill: HEAD };
  if (!days.length) { put(ws, h1, 4, '', small); put(ws, h2, 4, '', small); }
  else if (hour) {
    days.forEach((d, n) => {
      const c0 = 4 + n * spd;
      if (spd > 1) ws.mergeCells(h1, c0, h1, c0 + spd - 1);
      put(ws, h1, c0, `${n + 1}日目 ${fmtMD(d)}（${youbi(d)}）`, small);
      for (let k = 0; k < spd; k++) { if (k) deco(ws, h1, c0 + k, small); put(ws, h2, c0 + k, s.hourFrom + k, small); }
    });
  } else {
    let c0 = 4;
    while (c0 < 4 + days.length) {
      const ym = days[c0 - 4].slice(0, 7);
      let c1 = c0;
      while (c1 + 1 < 4 + days.length && days[c1 + 1 - 4].slice(0, 7) === ym) c1++;
      if (c1 > c0) ws.mergeCells(h1, c0, h1, c1);
      put(ws, h1, c0, fmtYM(ym), small);
      for (let c = c0 + 1; c <= c1; c++) deco(ws, h1, c, small);
      c0 = c1 + 1;
    }
    days.forEach((d, n) => put(ws, h2, 4 + n, `${+d.slice(8)}\n${youbi(d)}`, { ...small, fill: /[土日]/.test(youbi(d)) ? HOL : HEAD }));
    ws.getRow(h2).height = 26;
  }

  let r = h2 + 1;
  for (const k of kubunList(s)) {
    if (k) {
      ws.mergeCells(r, 1, r, last);
      put(ws, r, 1, k, { fill: BAND, font: { bold: true } });
      r++;
    }
    for (const t of s.tasks.filter(x => (x.kubun || '') === k)) {
      put(ws, r, 1, t.tanto ? `${t.name}（${t.tanto}）` : t.name);
      // 時刻のない作業は、日付だけを出す（0:00 と出さない）
      const fmt = v => hour && v ? 'm/d h:mm' : 'm/d';
      put(ws, r, 2, xlDate(t.sd, hour ? t.st : ''), { numFmt: fmt(t.st), alignment: { horizontal: 'center' } });
      put(ws, r, 3, xlDate(t.ed || t.sd, hour ? t.et : ''), { numFmt: fmt(t.et), alignment: { horizontal: 'center' } });
      const b = barRange(s, t, days);
      const a0 = b ? Math.floor(b.from + 1e-9) : -1, a1 = b ? Math.ceil(b.to - 1e-9) : -1;
      for (let c = 0; c < total; c++) {
        const hol = !hour && days[c] && /[土日]/.test(youbi(days[c]));
        deco(ws, r, 4 + c, { fill: c >= a0 && c < a1 ? BAR : hol ? HOL : undefined });
      }
      r++;
    }
  }
  r++;
  ws.mergeCells(r, 1, r, last);
  put(ws, r, 1, '＜備考欄＞', { font: { bold: true }, border: false });
  r++;
  for (const n of (s.notes || []).filter(x => String(x).trim())) {
    ws.mergeCells(r, 1, r, last);
    put(ws, r, 1, `・${n}`, { border: false });
    r++;
  }
  if ((s.crew || []).length) {
    r++;
    const end = Math.max(last, 4);
    ['日付', '入場人数', '車両台数'].forEach((l, n) => put(ws, r, n + 1, l, { fill: HEAD, font: { bold: true }, alignment: { horizontal: 'center' } }));
    if (end > 4) ws.mergeCells(r, 4, r, end);
    put(ws, r, 4, '備考', { fill: HEAD, font: { bold: true } });
    r++;
    for (const c of s.crew) {
      put(ws, r, 1, `${fmtDate(c.date)}${c.date ? `（${youbi(c.date)}）` : ''}`);
      put(ws, r, 2, c.people === '' || c.people == null ? '' : (Number.isFinite(+c.people) ? +c.people : c.people), { alignment: { horizontal: 'center' } });
      put(ws, r, 3, c.cars === '' || c.cars == null ? '' : (Number.isFinite(+c.cars) ? +c.cars : c.cars), { alignment: { horizontal: 'center' } });
      if (end > 4) ws.mergeCells(r, 4, r, end);
      put(ws, r, 4, c.memo || '');
      r++;
    }
  }
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: h2 }];
  return wb;
}

// ── TODO ──
// wb・name：ほかのブックに、取り込み用のシートとして足すとき（帳票と同じ見た目の Excel の2枚目）
export function todoWorkbook(site, todos, wb = book(), name = '課題管理表') {
  const i = site.info;
  const widths = { no: 6, date: 16, place: 14, bunrui: 12, kihyo: 10, content: 40, tanto: 10, due: 16, joukyo: 30, status: 10, done: 16, memo: 20 };
  tableSheet(wb, name, '課題管理表（TODO）', [...basicMeta(i), ['更新', `${fmtDate(today())}　${i.tanto || ''}`]],
    TODO_COLS.map(c => ({ label: c.label, w: widths[c.k] })),
    (todos || site.todos).map(t => TODO_COLS.map(c => c.type === 'date' ? fmtDate(t[c.k]) : c.k === 'no' ? num(t.no) : t[c.k] ?? '')));
  return wb;
}

// ── 現場情報 ──
export function infoWorkbook(site, wb = book(), name = '現場情報') {
  const ws = addSheet(wb, name, false), i = site.info;
  ws.getColumn(1).width = 26; ws.getColumn(2).width = 22; ws.getColumn(3).width = 22; ws.getColumn(4).width = 34;
  ws.mergeCells(1, 1, 1, 4);
  put(ws, 1, 1, '現場情報', { font: { size: 16, bold: true }, alignment: { horizontal: 'center' }, border: false });
  let r = 3;
  for (const f of INFO_FIELDS) {
    put(ws, r, 1, f.label, { fill: HEAD, font: { bold: true } });
    ws.mergeCells(r, 2, r, 4);
    put(ws, r, 2, f.type === 'date' ? fmtDate(i[f.k]) : i[f.k] || '', { alignment: { vertical: 'top' } });
    r++;
  }
  r++;
  EQUIP_COLS.forEach((c, n) => put(ws, r, n + 1, c.label, { fill: HEAD, font: { bold: true }, alignment: { horizontal: 'center' } }));
  r++;
  for (const e of i.equip || []) { EQUIP_COLS.forEach((c, n) => put(ws, r, n + 1, e[c.k] ?? '')); r++; }
  return wb;
}

// ── 文書の台帳 ──
export function ledgerWorkbook(site, group) {
  const wb = book(), i = site.info;
  const docs = site.docs.filter(d => d.group === group);
  tableSheet(wb, `${DOC_GROUPS[group]}台帳`.replace('・', ''), `${DOC_GROUPS[group]} 台帳`, [...basicMeta(i), ['作成日', fmtDate(today())]],
    [{ label: '番号', w: 12 }, { label: '種別', w: 14 }, { label: '名称', w: 36 }, { label: '版', w: 8, align: 'center' }, { label: '日付', w: 16 }, { label: '改訂の内容', w: 30 }, { label: '状態', w: 10 }, { label: '発行日', w: 16 }, { label: 'ファイル', w: 34 }],
    docs.map(d => [d.no, d.type, d.title, revLabel(d.cur.rev), fmtDate(d.cur.date), d.cur.note, d.status, fmtDate(d.cur.issued), d.cur.file?.name || '']));
  const issues = site.issues.filter(x => issueGroup(site, x) === group);
  if (issues.length) {
    const rows = [];
    for (const x of issues) for (const it of x.items) rows.push([x.no, fmtDate(x.date), x.to, x.purpose, it.no, it.title, revLabel(it.rev), x.memo]);
    tableSheet(wb, '発行の記録', '発行の記録', basicMeta(i),
      [{ label: '発行番号', w: 12 }, { label: '発行日', w: 16 }, { label: '発行先', w: 24 }, { label: '目的', w: 12 }, { label: '番号', w: 12 }, { label: '名称', w: 36 }, { label: '版', w: 8 }, { label: '備考', w: 30 }], rows);
  }
  return wb;
}

// ── 日報（日報と現場用日報の2シート） ──
const GREEN = 'FF2E7D32';
// opt.photos：{ 写真の id: Uint8Array（JPEG）}
export function dailyWorkbook(site, d, opt = {}) {
  const wb = book(), i = site.info, t = dailyTotals(d), all = dailyAllProgress(site, d);
  const when = `${fmtDate(d.date)}${d.date ? `（${youbi(d.date)}）` : ''}`;
  // 日報：上に項目、つぎに作業内容、全工程の進捗（完了は緑の字）、次回作業・課題等
  let ws = addSheet(wb, '日報', false);
  const N = 7;
  [6, 14, 40, 14, 14, 10, 10].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  let r = 1;
  ws.mergeCells(r, 1, r, N);
  put(ws, r, 1, '日報', { font: { size: 16, bold: true }, alignment: { horizontal: 'center' }, border: false });
  ws.getRow(r).height = 28; r++;
  const line = (k, v, top = false) => {
    ws.mergeCells(r, 1, r, 2); ws.mergeCells(r, 3, r, N);
    put(ws, r, 1, k, { fill: HEAD, font: { bold: true } }); deco(ws, r, 2, { fill: HEAD });
    put(ws, r, 3, v ?? '', { alignment: { vertical: top ? 'top' : 'middle' } });
    for (let c = 4; c <= N; c++) deco(ws, r, c);
    if (top) ws.getRow(r).height = Math.max(18, Math.min(300, String(v ?? '').split('\n').length * 16 + 4));
    r++;
  };
  line('発行日', `${when}　天気：${d.weather || ''}`); line('顧客', i.kyaku); line('設備名称', d.setsubi || [i.maker, i.kata].filter(Boolean).join(' '));
  line('内容', d.naiyo || i.koji); line('作成', i.tanto);
  line('本日の人員', Object.entries(t.byCompany).map(([c, n]) => `${c} ${n}人`).join('、') + `　計 ${t.people}人`);
  line('本日の作業内容', d.work, true);
  const range = (a, b) => (validDate(a) ? `${fmtMD(a)}${validDate(b) && b !== a ? `〜${fmtMD(b)}` : ''}` : '');
  for (const a of all) {
    r++;
    ws.mergeCells(r, 1, r, N);
    put(ws, r, 1, `工程の進捗${all.length > 1 ? `（${a.s.name}）` : ''}　全体：実績 ${Math.round(a.actual * 100)}%（予定 ${Math.round(a.plan * 100)}%）　完了 ${a.done} ／ ${a.rows.length} 件　※完了は緑の字`, { fill: HEAD, font: { bold: true } });
    for (let c = 2; c <= N; c++) deco(ws, r, c, { fill: HEAD });
    r++;
    ['No', '区分', '作業内容', '予定', '実績', '進捗率', '状態'].forEach((x, c) => put(ws, r, c + 1, x, { fill: HEAD, font: { bold: true }, alignment: { horizontal: 'center' } }));
    r++;
    a.rows.forEach(({ t: k, prog, st, asd, aed }, n) => {
      const font = st === '完了' ? { color: { argb: GREEN } } : {};
      [n + 1, k.kubun || '', k.name, range(k.sd, k.ed || k.sd), range(asd, aed) + (asd && !aed ? '〜' : ''), `${prog}%`, st].forEach((x, c) =>
        put(ws, r, c + 1, x, { font, alignment: { horizontal: c === 2 || c === 1 ? 'left' : 'center' } }));
      r++;
    });
  }
  r++;
  line('次回作業', d.next, true); line('課題等', d.issues, true);
  // 写真：2枚ずつ横に並べる（左は A〜C 列、右は D〜G 列）。下に説明。
  //   Excel は、行の境目でページを分ける。写真は何行にもまたがるので、途中で切れないように、
  //   全体が1ページに収まる長さなら1ページに収め（少し縮む）、長いときは「写真」のシートに分ける
  const shots = (d.photos || []).filter(p => opt.photos?.[p.id]);
  if (shots.length) {
    const tall = k => { let t = 0; for (let n = 1; n <= k; n++) t += ws.getRow(n).height || 18.75; return t; };
    const need = 20 + Math.ceil(shots.length / 2) * (13 * 18 + 2 * 18.75);
    let target = ws;
    if (tall(r) + need <= 1000) ws.pageSetup.fitToHeight = 1;       // A4 縦に入るのは 770pt ほど。1000pt までは、縮めて1ページに収める
    else {
      target = addSheet(wb, '写真', false, true);
      [6, 14, 40, 14, 14, 10, 10].forEach((w, c) => { target.getColumn(c + 1).width = w; });
      r = 0;
    }
    const ws0 = ws; ws = target; // ここから下は、写真を置くシートに書く
    r++;
    ws.mergeCells(r, 1, r, N);
    put(ws, r, 1, target === ws0 ? '写真' : `写真（日報 ${when}）`, { fill: HEAD, font: { bold: true } });
    for (let c = 2; c <= N; c++) deco(ws, r, c, { fill: HEAD });
    r++;
    const ROWS = 13, BOX_W = [410, 320], BOX_H = ROWS * 24 - 8; // 写真の枠（px）。行の高さは 18pt＝24px
    for (let n = 0; n < shots.length; n += 2) {
      for (let k = 0; k < ROWS; k++) ws.getRow(r + k).height = 18;
      [shots[n], shots[n + 1]].forEach((p, side) => {
        if (!p) return;
        const pw = +p.w || 4, ph = +p.h || 3, z = Math.min(BOX_W[side] / pw, BOX_H / ph);
        const id = wb.addImage({ buffer: opt.photos[p.id], extension: 'jpeg' });
        ws.addImage(id, { tl: { col: side ? 3.05 : 0.1, row: r - 1 + 0.15 }, ext: { width: Math.round(pw * z), height: Math.round(ph * z) }, editAs: 'oneCell' });
      });
      r += ROWS;
      ws.mergeCells(r, 1, r, 3); ws.mergeCells(r, 4, r, N);
      put(ws, r, 1, shots[n].cap || ''); put(ws, r, 4, shots[n + 1]?.cap || '');
      for (const c of [2, 3, 5, 6, 7]) deco(ws, r, c);
      r += 2;
    }
  }
  tableSheet(wb, '現場用日報', '現場用日報', [['作業日', when], ['プロジェクトNo.', i.ankenNo], ['現場名', [i.kyaku, i.genba].filter(Boolean).join('　')], ['作業内容', d.naiyo || i.koji]],
    [{ label: '会社', w: 18 }, { label: '氏名', w: 14 }, { label: '開始', w: 8 }, { label: '終了', w: 8 }, { label: '時間(h)', w: 9 }, { label: '時間外(h)', w: 10 }, { label: '通勤経路', w: 26 }, { label: '交通費', w: 10 }, { label: '宿泊', w: 12 }, { label: '出張手当', w: 10 }],
    (d.workers || []).map(w => [w.company, w.name, fmtTime(w.from), fmtTime(w.to), workerHours(w), num(w.overtime), w.route, num(w.fare), w.stay, num(w.allowance)]));
  return wb;
}

// ── 月報（工事） ──
export function monthlyWorkbook(site, ym) {
  const wb = book(), i = site.info, r = monthlyReport(site, ym), m = site.monthly?.[ym] || {};
  tableSheet(wb, '工事月報', '工事月報', [['対象月', fmtYM(ym)], ...basicMeta(i), ['稼働日数／延べ人数', `${r.workDays}日 ／ ${r.manDays}人日　作業時間 ${r.hours}h　時間外 ${r.overtime}h`],
    ['会社別の延べ人数', Object.entries(r.byCompany).map(([c, n]) => `${c} ${n}人日`).join('、')], ['所見・進み具合', m.shoken || ''], ['翌月の予定', m.yotei || '']],
    [{ label: '日付', w: 16 }, { label: '天気', w: 8 }, { label: '人数', w: 8 }, { label: '時間(h)', w: 9 }, { label: '作業内容', w: 60 }, { label: '課題等', w: 40 }],
    r.rows.map(x => [`${fmtMD(x.date)}（${youbi(x.date)}）`, x.weather, x.people, x.hours, x.work, x.issues]));
  tableSheet(wb, '作業者別', '作業者別の集計', [['対象月', fmtYM(ym)]],
    [{ label: '会社', w: 20 }, { label: '氏名', w: 16 }, { label: '日数', w: 8 }, { label: '時間(h)', w: 10 }, { label: '時間外(h)', w: 10 }, { label: '交通費', w: 12 }],
    r.byPerson.map(p => [p.company, p.name, p.days, p.hours, p.overtime, p.fare]), false);
  return wb;
}

export async function toBuffer(wb) { return new Uint8Array(await wb.xlsx.writeBuffer()); }

// ── 読み込み ──
const p2 = n => String(n).padStart(2, '0');
function cellValue(cell) {
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return '';
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result;
    else if (Array.isArray(v.richText)) v = v.richText.map(t => t.text).join('');
    else if ('text' in v) v = v.text;
    else if ('error' in v) v = '';
    else if (v.formula || v.sharedFormula) v = '';
  }
  if (v && typeof v === 'object' && !(v instanceof Date)) v = Array.isArray(v.richText) ? v.richText.map(t => t.text).join('') : ('error' in v ? '' : String(v.text ?? ''));
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    const d = `${v.getUTCFullYear()}-${p2(v.getUTCMonth() + 1)}-${p2(v.getUTCDate())}`;
    return v.getUTCHours() || v.getUTCMinutes() ? `${d}T${p2(v.getUTCHours())}:${p2(v.getUTCMinutes())}` : d;
  }
  // % の書式のセル（0.6 を「60%」と表示）は、表示どおりの文字にする（数の 1 が 1% か 100% かを取り違えないため）
  if (typeof v === 'number' && /%/.test(String(cell.numFmt || '').replace(/"[^"]*"|\\./g, ''))) return `${Math.round(v * 1e6) / 1e4}%`;
  return v == null ? '' : v;
}

// [{name, rows}]。セルは文字か数。日付は 'yyyy-MM-dd'（時刻つきは 'yyyy-MM-ddTHH:mm'）の文字にする
// コメントと、その表示用の図（vmlDrawing）へのつながりを外した Excel を返す（表の値は変えない）
async function dropComments(buf) {
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(name)) {
      const x = await zip.file(name).async('string');
      zip.file(name, x.replace(/<Relationship\b[^>]*\/(comments|vmlDrawing)"[^>]*\/>/g, ''));
    } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      const x = await zip.file(name).async('string');
      if (x.includes('<legacyDrawing')) zip.file(name, x.replace(/<legacyDrawing\b[^>]*\/>/g, ''));
    }
  }
  return zip.generateAsync({ type: 'uint8array' });
}

export async function readWorkbook(buf) {
  let wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); }
  catch {
    // セルのコメントの置き場所が違うファイル（Python などで作られたもの）は、部品が読めない。コメントを外して読み直す
    try { wb = new ExcelJS.Workbook(); await wb.xlsx.load(await dropComments(buf)); }
    catch { throw new Error('Excel（.xlsx）として読めません。古い形式（.xls）は、Excel で .xlsx に保存し直してから取り込んでください。'); }
  }
  const out = [];
  wb.eachSheet(ws => {
    const rows = [];
    let width = 0;
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (r > 5000) return;
      const arr = rows[r - 1] = rows[r - 1] || [];
      row.eachCell({ includeEmpty: false }, (cell, c) => { if (c <= 430) { arr[c - 1] = cellValue(cell); width = Math.max(width, c); } });
    });
    for (let r = 0; r < rows.length; r++) {
      const a = rows[r] || [];
      const full = new Array(width).fill('');
      for (let c = 0; c < width; c++) if (a[c] != null) full[c] = a[c];
      rows[r] = full;
    }
    out.push({ name: ws.name, rows });
  });
  return out;
}
