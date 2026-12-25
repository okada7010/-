// Excel（.xlsx）の書き出しと読み込み（ExcelJS）
import ExcelJS from 'exceljs/dist/exceljs.min.js';
import JSZip from 'jszip';
import { fmtDate, fmtMD, fmtYM, fmtTime, youbi, today, toMin, num } from './util.js';
import { INFO_FIELDS, EQUIP_COLS, DOC_GROUPS } from './model.js';
import { scheduleDays, scheduleSpan, slotsPerDay, barRange, kubunList, crewNote, baseDate, isMilestone, planDays, taskStatus, actualRange, dayKind, planPeople, scheduleKpi, validDate } from './schedule.js';
import { holidayName } from './holidays.js';
import { dayDiff } from './util.js';
import { dailyTotals, workerHours, monthlyReport, alMonthly } from './daily.js';
import { TODO_COLS } from './todo.js';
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
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.w || 14; });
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

// ── 施工管理工程表（1日刻み：予定・実績のガントチャート。A3横・1ページ） ──
const NAVY = fill('FF1F3864'), SLATE = fill('FF44546A'), G_PLAN = fill('FF9DC3E6'), G_ACT = fill('FF548235'), G_LATE = fill('FFF4B183'),
  G_OFF = fill('FFE7E6E6'), G_BASE = fill('FFFCE4E4'), H_SAT = fill('FF6FA8DC'), H_OFF = fill('FFE06666'), H_BASE = fill('FFC00000');
const ST_STYLE = { 完了: ['FF548235', 'FFE2EFDA'], 遅延: ['FFC00000', 'FFFCE4E4'], 進行中: ['FF2E75B6', 'FFDDEBF7'], 未着手: ['FF7F7F7F', 'FFEDEDED'] };
const WHITE = { color: { argb: 'FFFFFFFF' }, bold: true };

function ganttWorkbook(site, s) {
  const wb = book(), ws = addSheet(wb, '工程表', true, true);
  ws.pageSetup.paperSize = 8; // A3
  const i = site.info, days = scheduleDays(s), base = baseDate(s), k = scheduleKpi(site, s);
  const F = 11, D0 = F + 1, last = Math.max(F + days.length, F + 1);
  [4, 12, 27, 18, 6, 5, 7, 7, 5, 7, 8].forEach((w, n) => { ws.getColumn(n + 1).width = w; });
  for (let c = D0; c <= last; c++) ws.getColumn(c).width = 2.9;
  // 結合したセルは書式を共有するので、2つめ以降のセルにも同じ書式を付ける（別の書式を付けると、先頭のセルの字の大きさ・色が消える）
  const LAB = { fill: SLATE, font: WHITE, alignment: { horizontal: 'center' } };
  const lab = (r, c, v, c2) => { if (c2 > c) ws.mergeCells(r, c, r, c2); put(ws, r, c, v, LAB); for (let x = c + 1; x <= c2; x++) deco(ws, r, x, LAB); };
  const val = (r, c, v, c2, style = {}) => { if (c2 > c) ws.mergeCells(r, c, r, c2); put(ws, r, c, v ?? '', style); for (let x = c + 1; x <= c2; x++) deco(ws, r, x, style); };
  const dayFmt = 'yyyy/m/d';

  ws.mergeCells(1, 1, 1, F);
  const title = { font: { size: 16, ...WHITE }, fill: NAVY, border: false };
  put(ws, 1, 1, `施工管理工程表${s.name && s.name !== '工程表' ? `　${s.name}` : ''}`, title);
  for (let c = 2; c <= F; c++) deco(ws, 1, c, title);
  ws.getRow(1).height = 26;
  lab(2, 1, '工事件名', 2); val(2, 3, i.koji, 5); lab(2, 6, '発注者', 7); val(2, 8, i.kyaku ? `${i.kyaku} 様` : '', F);
  lab(3, 1, '工事場所', 2); val(3, 3, i.jusho, 5); lab(3, 6, '施工者', 7); val(3, 8, '株式会社APT', F);
  lab(4, 1, '工期', 2); val(4, 3, xlDate(k.from) || '', 3, { numFmt: dayFmt, alignment: { horizontal: 'left' } }); val(4, 4, xlDate(k.to) || '', 5, { numFmt: dayFmt, alignment: { horizontal: 'left' } });
  lab(4, 6, '基準日', 7); val(4, 8, xlDate(base), F, { numFmt: dayFmt, alignment: { horizontal: 'left' } });
  lab(5, 1, '作成日', 2); val(5, 3, `${fmtDate(s.created)}（最終更新日 ${fmtDate(s.updated)}）`, 5); lab(5, 6, '作成者', 7); val(5, 8, i.tanto, F);

  // 進み具合の数字（基準日の時点）
  const big = (color = 'FF000000') => ({ font: { size: 14, bold: true, color: { argb: color } }, alignment: { horizontal: 'center' } });
  const diff = Math.round(k.diff * 100), pct = v => `${Math.round(v * 100)}%`;
  lab(7, 1, '工期', 2); val(7, 3, k.total ? `${k.total}日` : '―', 3, big()); lab(7, 4, '経過日数', 4); val(7, 5, k.total ? `${k.elapsed}日` : '―', 6, big()); lab(7, 7, '残日数', 8); val(7, 9, k.total ? `${k.remain}日` : '―', F, big());
  lab(8, 1, '予定進捗', 2); val(8, 3, pct(k.plan), 3, big('FF2E75B6')); lab(8, 4, '実績進捗', 4); val(8, 5, pct(k.actual), 6, big('FF548235')); lab(8, 7, '差異', 8); val(8, 9, `${diff > 0 ? '+' : ''}${diff}%`, F, big(diff < 0 ? 'FFC00000' : 'FF548235'));
  lab(9, 1, '遅延工程', 2); val(9, 3, `${k.late}件`, 3, big(k.late ? 'FFC00000' : 'FF000000')); lab(9, 4, '次の検査・立会', 4);
  val(9, 5, k.next ? `${fmtDate(k.next.date)}（${youbi(k.next.date)}）　${k.next.name}` : '予定なし', F, { font: { bold: true, color: { argb: 'FF7030A0' } } });
  for (const r of [7, 8, 9]) ws.getRow(r).height = 22;

  // 見出し（3行）：左の項目、月、日、曜日
  const h1 = 11, h2 = 12, h3 = 13;
  const head = { fill: NAVY, font: { ...WHITE, size: 9 }, alignment: { horizontal: 'center' } };
  ['No', '区分', '作業内容', '協力会社・担当', '人員\n(人/日)', '予/実', '開始', '終了', '日数', '進捗率', '状態'].forEach((l, n) => {
    ws.mergeCells(h1, n + 1, h3, n + 1);
    put(ws, h1, n + 1, l, head); deco(ws, h2, n + 1, head); deco(ws, h3, n + 1, head);
  });
  const small = { font: { size: 8, ...WHITE }, alignment: { horizontal: 'center' } };
  const kinds = days.map(d => dayKind(s, d));
  const hfill = c => (days[c] === base ? H_BASE : kinds[c] === 'off' ? H_OFF : kinds[c] === 'sat' ? H_SAT : NAVY);
  const bfill = c => (kinds[c] ? G_OFF : days[c] === base ? G_BASE : undefined);
  if (!days.length) for (const r of [h1, h2, h3]) put(ws, r, D0, '', { ...small, fill: NAVY });
  let c0 = 0;
  while (c0 < days.length) {
    let c1 = c0;
    while (c1 + 1 < days.length && days[c1 + 1].slice(0, 7) === days[c0].slice(0, 7)) c1++;
    if (c1 > c0) ws.mergeCells(h1, D0 + c0, h1, D0 + c1);
    const mon = { ...small, fill: NAVY, alignment: { horizontal: 'left', wrapText: false } };
    put(ws, h1, D0 + c0, `${+days[c0].slice(5, 7)}月`, mon);
    for (let c = c0 + 1; c <= c1; c++) deco(ws, h1, D0 + c, mon);
    c0 = c1 + 1;
  }
  days.forEach((d, c) => {
    put(ws, h2, D0 + c, xlDate(d), { ...small, fill: hfill(c), numFmt: 'd' });
    put(ws, h3, D0 + c, youbi(d), { ...small, fill: hfill(c) });
  });

  let r = h3 + 1, no = 0;
  const idx = d => (validDate(d) ? dayDiff(days[0], d) : -1);
  const center = { alignment: { horizontal: 'center' } };
  for (const t of s.tasks) {
    if (!String(t.name || '').trim() && !validDate(t.sd)) continue;
    no++;
    const ms = isMilestone(t), st = taskStatus(t, base), late = st === '遅延';
    const ar = actualRange(t, base);
    [[1, no, center], [2, t.kubun, {}], [3, t.name, {}], [4, t.tanto, {}], [5, t.nin === '' || t.nin == null ? '' : (Number.isFinite(+t.nin) ? +t.nin : t.nin), center],
      [10, t.prog === '' || t.prog == null ? '' : Math.min(100, Math.max(0, Math.round(+t.prog) || 0)) / 100, { numFmt: '0%', alignment: { horizontal: 'center' } }],
      [11, st, ST_STYLE[st] ? { font: { bold: true, color: { argb: ST_STYLE[st][0] } }, fill: fill(ST_STYLE[st][1]), alignment: { horizontal: 'center' } } : center]
    ].forEach(([c, v, style]) => { ws.mergeCells(r, c, r + 1, c); put(ws, r, c, v ?? '', style); deco(ws, r + 1, c, style); });
    const md = { numFmt: 'm/d', alignment: { horizontal: 'center' } }, yj = { font: { size: 9, color: { argb: 'FF555555' } }, alignment: { horizontal: 'center' } };
    put(ws, r, 6, '予定', yj); put(ws, r, 7, xlDate(t.sd) || '', md); put(ws, r, 8, xlDate(validDate(t.ed) ? t.ed : t.sd) || '', md); put(ws, r, 9, planDays(t) || '', center);
    put(ws, r + 1, 6, '実績', yj); put(ws, r + 1, 7, xlDate(t.asd) || '', md); put(ws, r + 1, 8, xlDate(t.aed) || '', md); put(ws, r + 1, 9, ar ? dayDiff(ar.from, ar.to) + 1 : '', center);
    const p0 = idx(t.sd), p1 = idx(validDate(t.ed) ? t.ed : t.sd), a0 = ar ? idx(ar.from) : -1, a1 = ar ? idx(ar.to) : -2;
    const mark = { font: { size: 9, color: { argb: 'FF7030A0' } }, alignment: { horizontal: 'center' } };
    for (let c = 0; c < days.length; c++) {
      if (ms) {
        put(ws, r, D0 + c, c === p0 ? '◆' : undefined, { ...mark, fill: bfill(c) });
        put(ws, r + 1, D0 + c, c === a0 ? '◆' : undefined, { ...mark, fill: bfill(c) });
      } else {
        deco(ws, r, D0 + c, { fill: p0 >= 0 && c >= p0 && c <= p1 ? G_PLAN : bfill(c) });
        deco(ws, r + 1, D0 + c, { fill: c >= a0 && c <= a1 ? (late ? G_LATE : G_ACT) : bfill(c) });
      }
    }
    if (!days.length) { deco(ws, r, D0); deco(ws, r + 1, D0); }
    r += 2;
  }
  // 日ごとの人員・天候
  const crew = new Map((s.crew || []).map(c => [c.date, c]));
  const sum = (label, f) => {
    ws.mergeCells(r, 1, r, F);
    const st = { fill: SLATE, font: WHITE, alignment: { horizontal: 'right' } };
    put(ws, r, 1, label, st);
    for (let c = 2; c <= F; c++) deco(ws, r, c, st);
    days.forEach((d, c) => { const v = f(d); put(ws, r, D0 + c, v === '' || v == null ? undefined : v, { font: { size: 8 }, alignment: { horizontal: 'center', wrapText: false }, fill: bfill(c) }); });
    r++;
  };
  sum('予定人員（人）※工程から自動集計', d => planPeople(s, d) || '');
  sum('実績人員（人）※出面', d => { const p = crew.get(d)?.people; return p === '' || p == null ? '' : (Number.isFinite(+p) ? +p : p); });
  sum('天候（晴・曇・雨・雪）', d => crew.get(d)?.weather || '');
  r++;
  // 凡例
  put(ws, r, 1, '凡例', { font: { bold: true }, border: false });
  // 色の見本は、幅のせまい列（予/実の列と、日の列）に置く。日数が少ないときは、左の列だけで並べる
  const leg = { border: false, font: { size: 9 }, alignment: { wrapText: false } };
  const wide = days.length >= 34;
  const at = wide ? [6, 9, D0 + 1, D0 + 11, D0 + 23, D0 + 29] : [2, 4, 6, 9, 0, 0];
  [[G_PLAN, '予定'], [G_ACT, '実績'], [G_LATE, '実績（遅延工程）'], [G_OFF, '休工日（土日・祝日・休工日）'], [G_BASE, '基準日']].forEach(([f, l], n) => {
    if (!at[n]) return;
    deco(ws, r, at[n], { fill: f }); put(ws, r, at[n] + 1, l, leg);
  });
  if (wide) { put(ws, r, at[5], '◆', { border: false, font: { color: { argb: 'FF7030A0' } }, alignment: { horizontal: 'center' } }); put(ws, r, at[5] + 1, '検査・立会', leg); }
  r += 2;
  ws.mergeCells(r, 1, r, last);
  put(ws, r, 1, '＜備考欄＞', { font: { bold: true }, border: false });
  r++;
  for (const n of (s.notes || []).filter(x => String(x).trim())) { ws.mergeCells(r, 1, r, last); put(ws, r, 1, `・${n}`, { border: false }); r++; }
  const cars = crewNote(s);
  if (cars) { ws.mergeCells(r, 1, r, last); put(ws, r, 1, cars, { border: false, alignment: { wrapText: false } }); r++; }
  ws.mergeCells(r, 1, r, last);
  put(ws, r, 1, '※工程・人員計画は予定です。施工方法・安全対策の最終判断は、施工計画書・関係法令に基づき責任者が確認してください。', { border: false, font: { size: 9, color: { argb: 'FF555555' } } });
  ws.views = [{ state: 'frozen', xSplit: F, ySplit: h3, showGridLines: false }];

  // 休工日（この工程表に入れた休工日と、期間の中の国民の祝日）
  const rows = [];
  for (const d of days) { const n = holidayName(d); if (n) rows.push([xlDate(d), n, '祝日']); }
  for (const h of (s.holidays || []).filter(x => validDate(x.date))) rows.push([xlDate(h.date), h.name || '', '休工日']);
  rows.sort((a, b) => a[0] - b[0]);
  tableSheet(wb, '休工日', '休工日（祝日・会社休日・現場の休工日）', [['工事件名', i.koji]], [{ label: '日付', w: 16, numFmt: dayFmt }, { label: '名称', w: 30 }, { label: '種別', w: 12 }], rows, false);
  return wb;
}

// ── 工程表（A4横・1ページ） ──
export function scheduleWorkbook(site, s) {
  if (s.unit === 'day') return ganttWorkbook(site, s);
  const wb = book(), ws = addSheet(wb, '工程表', true, true);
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
export function todoWorkbook(site, todos) {
  const wb = book(), i = site.info;
  const widths = { no: 6, date: 12, place: 14, bunrui: 12, kihyo: 10, content: 40, tanto: 10, due: 12, joukyo: 30, status: 10, done: 12, memo: 20 };
  tableSheet(wb, '課題管理表', '課題管理表（TODO）', [...basicMeta(i), ['更新', `${fmtDate(today())}　${i.tanto || ''}`]],
    TODO_COLS.map(c => ({ label: c.label, w: widths[c.k] })),
    (todos || site.todos).map(t => TODO_COLS.map(c => c.type === 'date' ? fmtDate(t[c.k]) : c.k === 'no' ? num(t.no) : t[c.k] ?? '')));
  return wb;
}

// ── 現場情報 ──
export function infoWorkbook(site) {
  const wb = book(), ws = addSheet(wb, '現場情報', false), i = site.info;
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
    docs.map(d => [d.no, d.type, d.title, revLabel(d.cur.rev), fmtDate(d.cur.date), d.cur.note, d.status, fmtDate(d.cur.issued), d.cur.file?.name || (d.tpl ? '（このツールで作成）' : '')]));
  const issues = site.issues.filter(x => issueGroup(site, x) === group);
  if (issues.length) {
    const rows = [];
    for (const x of issues) for (const it of x.items) rows.push([x.no, fmtDate(x.date), x.to, x.purpose, it.no, it.title, revLabel(it.rev), x.memo]);
    tableSheet(wb, '発行の記録', '発行の記録', basicMeta(i),
      [{ label: '発行番号', w: 12 }, { label: '発行日', w: 16 }, { label: '発行先', w: 24 }, { label: '目的', w: 12 }, { label: '番号', w: 12 }, { label: '名称', w: 36 }, { label: '版', w: 8 }, { label: '備考', w: 30 }], rows);
  }
  return wb;
}

// ── 日報（作業報告書と AL日報の2シート） ──
export function dailyWorkbook(site, d) {
  const wb = book(), i = site.info, t = dailyTotals(d);
  const when = `${fmtDate(d.date)}${d.date ? `（${youbi(d.date)}）` : ''}`;
  tableSheet(wb, '作業報告書', '作業報告書', [['発行日', `${when}　天気：${d.weather || ''}`], ['顧客', i.kyaku], ['設備名称', d.setsubi || [i.maker, i.kata].filter(Boolean).join(' ')], ['内容', d.naiyo || i.koji], ['作成', i.tanto],
    ['本日の人員', Object.entries(t.byCompany).map(([c, n]) => `${c} ${n}人`).join('、') + `　計 ${t.people}人`]],
    [{ label: '項目', w: 20 }, { label: '内容', w: 90 }], [['本日の作業内容', d.work], ['次回作業', d.next], ['課題等', d.issues]], false);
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

// ── AL月報（氏名ごと） ──
export function alMonthlyWorkbook(sites, name, ym) {
  const wb = book(), r = alMonthly(sites, name, ym);
  tableSheet(wb, '月報', '月報', [['年月', fmtYM(ym)], ['氏名', name], ['合計', `出勤 ${r.totals.days}日　${r.totals.hours}時間　時間外 ${r.totals.overtime}時間　交通費 ${r.totals.fare}円　宿泊 ${r.totals.stays}回　出張手当 ${r.totals.allowance}円`]],
    [{ label: '日付', w: 14 }, { label: '現場・案件名', w: 34 }, { label: '案件No', w: 14 }, { label: '開始', w: 8 }, { label: '終了', w: 8 }, { label: '時間(h)', w: 9 }, { label: '時間外(h)', w: 10 }, { label: '通勤経路', w: 26 }, { label: '交通費', w: 10 }, { label: '宿泊', w: 12 }, { label: '出張手当', w: 10 }],
    r.rows.map(x => [`${fmtMD(x.date)}（${youbi(x.date)}）`, x.genba, x.ankenNo, fmtTime(x.from), fmtTime(x.to), x.hours, x.overtime, x.route, x.fare, x.stay, x.allowance]));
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
      row.eachCell({ includeEmpty: false }, (cell, c) => { if (c <= 400) { arr[c - 1] = cellValue(cell); width = Math.max(width, c); } });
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
