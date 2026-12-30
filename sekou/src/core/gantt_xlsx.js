// 施工管理工程表（1日刻み：予定・実績のガントチャート）の Excel。
// 社内の「施工管理工程表.xlsx」の様式に合わせる：
//   A〜K 列＝項目、L〜N 列＝かくれた計算の列、O 列から右＝日付（1日1列）。作業は2行1組（上＝予定、下＝実績）。
//   状態・日数・予定人員・進み具合の数字は数式、棒・休みの日・基準日の色は条件付き書式。Excel の上で直しても、表が動く。
//   数式には、開いたときの値（このツールで計算した値）も入れておく（このツールで読み戻すため）。
import { MAX_DAYS, scheduleDays, scheduleKpi, baseDate, pickedBase, isMilestone, planDays, taskStatus, actualRange, planPeople, kubunList, crewNote, validDate } from './schedule.js';
import { holidaysOfYear } from './holidays.js';
import { addDays, dayDiff, youbi } from './util.js';
import { skyMark } from './daily.js';
import { crewWithDaily } from './link.js';
import { sekoshaOf } from './model.js';
import { stampAll } from './seal.js';
import { STAMP_LABELS } from './stamps.js';
import { issueLine } from './report.js';

const FONT = 'Meiryo UI';
const C = {
  navy: 'FF1F3864', slate: 'FF44546A', blue: 'FF2E75B6', green: 'FF548235', brown: 'FF7F6000', red: 'FFC00000', purple: 'FF7030A0',
  input: 'FF000000', white: 'FFFFFFFF', black: 'FF000000', gray: 'FF000000', line: 'FF000000', hair: 'FFBFBFBF', pale: 'FFF2F2F2',
  plan: 'FF9DC3E6', act: 'FF548235', late: 'FFF4B183', off: 'FFE7E6E6', base: 'FFFCE4E4', sat: 'FF6FA8DC', sun: 'FFE06666'
};
const FIX_W = [5, 11.5, 28, 17, 8.5, 7, 9.5, 9.5, 6.5, 9, 10];   // A〜K（様式より広い。字と罫線のあいだを空ける）
const D0 = 15;                                         // 日付の最初の列（O）
const MIN_DAYS = 77, R0 = 12;                          // 日付の列の、最小の数（様式と同じ）。作業の最初の行
const KUBUN = ['準備工', '撤去工', '据付工', '電気工事', '配管工事', '試運転', '検査・立会', '片付け', 'その他'];
const DATE_FMT = '[$-411]yyyy"年"mm"月"dd"日"(aaa)'; // 文書の日付は「yyyy年MM月dd日」

export const colName = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const solid = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb }, bgColor: { argb } });
const side = (style, argb = C.line) => ({ style, color: { argb } });
const BOX = { left: side('thin'), right: side('thin'), top: side('thin'), bottom: side('thin') };
const xl = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const f = (formula, result) => ({ formula, result });

export function buildGanttSheets(wb, site, s, opt = {}) {
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true }; // Excel で開いたときに、数式を計算し直す
  const i = site?.info || {}, base = baseDate(s), k = scheduleKpi(site, s);
  const tasks = s.tasks.filter(t => String(t.name || '').trim() || validDate(t.sd));
  // 日付の列：工期の開始日（それより前に作業・実績があれば、その日）から。様式と同じ 77 日分は必ず出す
  const days = scheduleDays(s);
  const span = !!(k.from && k.to && k.to >= k.from);            // 工期が分かるか（日付のない工程表は、工期の欄を空にする）
  const from = span ? k.from : (days[0] || base), to = span ? k.to : from;
  const start = days[0] && days[0] < from ? days[0] : from;
  const end = days.length && days[days.length - 1] > to ? days[days.length - 1] : to;
  const allD = dayDiff(start, end) + 1, cut = allD > MAX_DAYS;    // 画面と同じく、日付の列は 400 日まで
  const nD = Math.max(MIN_DAYS, Math.min(allD, MAX_DAYS)), last = D0 + nD - 1;
  const dayAt = n => addDays(start, n), col = n => colName(D0 + n), LAST = colName(last);
  // 作業の枠は、作業の数だけ（空の枠は出さない）。作業が少ないときは、行を高くする
  const slots = Math.max(1, tasks.length), rEnd = R0 + slots * 2 - 1, RH = slots <= 14 ? 20 : 15.5;
  const rP = rEnd + 1, rA = rEnd + 2, rW = rEnd + 3, rL = rEnd + 5;
  const rng = c => `$${c}$${R0}:$${c}$${rEnd}`, rng1 = c => `$${c}$${R0 + 1}:$${c}$${rEnd + 1}`; // rng1：1行下（実績の行）にずらした範囲

  // 祝日・休日のシート（条件付き書式が、ここの日付を休みの色にする）
  const hRows = [];
  for (let y = +start.slice(0, 4); y <= +end.slice(0, 4) + 2; y++) for (const h of holidaysOfYear(y)) hRows.push([h.date, h.name, '祝日']);
  for (const h of (s.holidays || []).filter(x => validDate(x.date))) hRows.push([h.date, h.name || '', '休工日']);
  hRows.sort((a, b) => a[0].localeCompare(b[0]) || (a[2] === '祝日' ? -1 : 1));
  const hEnd = Math.max(287, 4 + hRows.length + 40);
  const HOL = `COUNTIF('祝日・休日'!$A$5:$A$${hEnd},O$10)>0`;

  const ws = wb.addWorksheet('施工工程表', {
    pageSetup: { paperSize: 8, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.3, header: 0.25, footer: 0.2 } },
    // 印刷したときの右上：改訂・会社名・発行日（印刷・PDF と同じ）。& はヘッダーの記号なので && と書く
    headerFooter: { oddHeader: `&R&"${FONT},標準"&9 ${issueLine(site, s).join('　　').replace(/&/g, '&&')}` },
    views: [{ state: 'frozen', xSplit: D0 - 1, ySplit: R0 - 1, showGridLines: false }]
  });
  ws.properties.defaultColWidth = 9;                              // 進捗率の列（幅 9）は列の定義が書かれないので、既定の幅を 9 にしておく
  FIX_W.forEach((w, n) => { ws.getColumn(n + 1).width = w; });
  for (const c of [12, 13, 14]) { ws.getColumn(c).width = 2; ws.getColumn(c).hidden = true; }
  for (let c = D0; c <= last; c++) ws.getColumn(c).width = 2.7;

  const set = (r, c, v, st = {}) => {
    const cell = ws.getCell(r, c);
    if (v !== undefined && v !== null) cell.value = v;
    cell.font = { name: FONT, size: 9, ...(st.font || {}) };
    cell.alignment = { vertical: 'middle', ...(st.al || {}) };
    if (st.fill) cell.fill = solid(st.fill);
    if (st.border) cell.border = st.border;
    if (st.fmt) cell.numFmt = st.fmt;
    return cell;
  };
  // 結合：左上に値、全部のセルに同じ見た目（結合したセルは見た目を共有するため）
  const merge = (r1, c1, r2, c2, v, st) => {
    if (r2 > r1 || c2 > c1) ws.mergeCells(r1, c1, r2, c2);
    set(r1, c1, v, st);
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) set(r, c, undefined, st);
  };
  const wFont = (size = 9) => ({ size, bold: true, color: { argb: C.white } });
  const LAB = { fill: C.slate, font: wFont(), al: { horizontal: 'center', wrapText: true }, border: BOX };
  const VAL = { font: { size: 10, bold: true, color: { argb: C.input } }, al: { horizontal: 'left', indent: 1, wrapText: true }, border: BOX };
  const VAL2 = { font: { size: 10, color: { argb: C.input } }, al: { horizontal: 'left', indent: 1, wrapText: true }, border: BOX };
  const dateVal = { ...VAL, al: { horizontal: 'left', indent: 1, shrinkToFit: true }, fmt: DATE_FMT };

  // 1行め：題と押印欄（右端の 12 列）
  merge(1, 1, 1, last - 13, `施工管理工程表${s.name && s.name !== '工程表' ? `　${s.name}` : ''}`, { fill: C.navy, font: wFont(18), al: { indent: 1 } });
  ws.getRow(1).height = 30;
  ['承認', '確認', '作成'].forEach((l, n) => {
    const c1 = last - 11 + n * 4;
    merge(1, c1, 1, c1 + 3, l, { fill: C.pale, font: { bold: true, color: { argb: C.black } }, al: { horizontal: 'center', wrapText: true }, border: BOX });
    merge(2, c1, 4, c1 + 3, undefined, { border: BOX });
  });
  for (let r = 2; r <= 4; r++) ws.getRow(r).height = 20;
  stampAll(wb, ws, STAMP_LABELS.schedule, String(s.author || '').trim() || site.info.tanto, s.stamps, opt, [0, 1, 2].map(n => [2, last - 11 + n * 4, 4, last - 8 + n * 4]), 54); // 押印欄
  // 2〜4行め：工事の項目
  // 日付の列が何列でも、右端は題の帯（押印欄の左どなり）にそろえる。広がったぶんは、発注者の欄と作成日の欄で半分ずつにする
  const c3 = D0 + Math.max(0, Math.floor(((nD - 13) * 2.7 - 51.5) / 5.4));   // 51.5：発注者の欄（F〜K）の幅
  const top = [
    ['工事件名', i.koji || '', '発 注 者', i.kyaku ? `${i.kyaku} 様` : '', '作成日', xl(s.created)],
    ['工事場所', i.jusho || '', '施 工 者', sekoshaOf(i), '改　訂', String(s.rev || '').trim()],
    ['工　　期', null, '基 準 日', null, '作成者', String(s.author || '').trim() || i.tanto || '']
  ];
  top.forEach(([a, av, b, bv, c, cv], n) => {
    const r = 2 + n;
    merge(r, 1, r, 2, a, LAB); merge(r, 6, r, 7, b, LAB); merge(r, c3, r, c3 + 4, c, LAB);
    if (r < 4) { merge(r, 3, r, 5, av, VAL); merge(r, 8, r, c3 - 1, bv, VAL); }
    merge(r, c3 + 5, r, last - 13, cv, cv instanceof Date ? { ...VAL2, fmt: '[$-411]yyyy"年"mm"月"dd"日"' } : VAL2);
    ws.getRow(r).height = 20;
  });
  set(4, 3, span ? xl(from) : null, { ...dateVal, fmt: `${DATE_FMT}" ～"` });
  merge(4, 4, 4, 5, span ? xl(to) : null, dateVal);
  merge(4, 8, 4, c3 - 1, pickedBase(s) ? xl(base) : f('TODAY()', xl(base)), dateVal);
  // 日付の列は、ふつうは工期の開始日（C4）から並ぶ。工期より前に実績・出面がある（または工期が空の）ときは、O10 にじかに入れた日から並ぶ
  ws.getCell(4, 3).note = span && start === from ? '工期の開始日。工程表の日付の列は、この日から並びます。'
    : '工期の開始日。この工程表は、工期より前の実績・出面（または工期が空）に合わせて、日付の列が O10 の日付から並んでいます。この日を直しても日付の列は動かないので、動かすときは O10 を直します。';
  ws.getCell(4, 4).note = '工期の終了日。';
  ws.getCell(4, 8).note = '基準日。この日の時点で、状態と進み具合を計算します。今日にするときは =TODAY() と入れます。';
  ws.getRow(5).height = 6; ws.getRow(8).height = 6;

  // 6〜7行め：進み具合の数字（基準日の時点）
  const NOSPAN = 'IF(OR($C$4="",$D$4=""),"",';
  const total = dayDiff(from, to) + 1, elapsed = Math.max(0, dayDiff(from, base < to ? base : to) + 1), remain = Math.min(total, Math.max(0, dayDiff(base, to)));
  merge(6, 1, 6, 11, '次の検査・立会', { fill: C.purple, font: wFont(), al: { horizontal: 'center', wrapText: true } });
  const NEXT = `_xlfn.MINIFS(${rng('G')},${rng1('L')},"◆",${rng('F')},"予定",${rng('G')},">="&$H$4,${rng('N')},">0")`; // N>0：作業内容と日数のある行だけ
  merge(7, 1, 7, 5, f(`IF(${NEXT}=0,"予定なし",${NEXT})`, k.next ? xl(k.next.date) : '予定なし'),
    { fill: C.pale, font: { size: 18, bold: true, color: { argb: C.purple } }, al: { horizontal: 'right', indent: 1, wrapText: true }, fmt: '[$-411]m/d(aaa)' });
  merge(7, 6, 7, 11, f(`IF(A7="予定なし","",IFERROR(INDEX(${rng('C')},MATCH(1,INDEX((${rng1('L')}="◆")*(${rng('G')}=A7)*(${rng('F')}="予定")*(${rng('N')}>0),0),0)),""))`, k.next ? k.next.name : ''),
    { fill: C.pale, font: { size: 12, bold: true, color: { argb: C.purple } }, al: { horizontal: 'left', indent: 1, wrapText: true } });
  // 数字の枠7つ：左の「次の検査・立会」と1列あけて始め、1列ずつあけて、表の右端で終わる（日付の列が多いときは、枠を広げる）
  const kAt = n => D0 + 1 + n + Math.round(n * (nD - 7) / 7), kEnd = n => kAt(n + 1) - 2, kc = n => colName(kAt(n));
  [
    ['工期', C.navy, f('IF(OR($C$4="",$D$4=""),"",$D$4-$C$4+1)', span ? total : ''), '0"日"'],
    ['経過日数', C.slate, f(`${NOSPAN}MAX(0,MIN($H$4,$D$4)-$C$4+1))`, span ? elapsed : ''), '0"日"'],
    ['残日数', C.slate, f(`${NOSPAN}MIN(${kc(0)}7,MAX(0,$D$4-$H$4)))`, span ? remain : ''), '0"日"'],
    ['予定進捗', C.blue, f(`IFERROR(SUM(${rng('L')})/SUM(${rng('N')}),0)`, k.plan), '0%'],
    ['実績進捗', C.green, f(`IFERROR(SUM(${rng('M')})/SUM(${rng('N')}),0)`, k.actual), '0%'],
    ['差異（実績−予定）', C.brown, f(`${kc(4)}7-${kc(3)}7`, k.diff), '+0%;[Red]-0%;0%'],
    ['遅延工程', C.red, f(`COUNTIF(${rng('K')},"遅延")`, k.late), '0"件"']
  ].forEach(([label, color, v, fmt], n) => {
    const c1 = kAt(n), c2 = kEnd(n);
    merge(6, c1, 6, c2, label, { fill: color, font: wFont(), al: { horizontal: 'center', wrapText: true } });
    merge(7, c1, 7, c2, v, { fill: C.pale, font: { size: 20, bold: true, color: { argb: color } }, al: { horizontal: 'center', wrapText: true }, fmt });
  });
  ws.getRow(6).height = 18; ws.getRow(7).height = 36;

  // 9〜11行め：見出し（左の項目は3行を結合。日付の列は、月・日・曜日）
  ['No', '区分', '作業内容', '協力会社・担当', '人員\n(人/日)', '予/実', '開始', '終了', '日数', '進捗率', '状態']
    .forEach((l, n) => merge(9, n + 1, 11, n + 1, l, { fill: C.navy, font: wFont(), al: { horizontal: 'center', wrapText: true }, border: BOX }));
  const lit = !span || start !== from;                           // 日付の列の最初の日を、じかに入れるか（工期の開始日と違う・工期が空）
  const d0 = lit ? `$${col(0)}$10` : '$C$4';
  for (let n = 0; n < nD; n++) {
    const c = D0 + n, a = col(n), d = dayAt(n);
    set(9, c, f(`IF(OR(${n}=0,DAY(${a}10)=1),MONTH(${a}10)&"月","")`, n === 0 || d.slice(8) === '01' ? `${+d.slice(5, 7)}月` : ''), { fill: C.navy, font: wFont(8), al: { horizontal: 'left' }, border: { top: side('thin'), bottom: side('thin') } });
    set(10, c, n === 0 && lit ? xl(start) : f(`${d0}+${n}`, xl(d)), { fill: C.blue, font: wFont(8), al: { horizontal: 'center' }, border: BOX, fmt: 'd' });
    set(11, c, f(`CHOOSE(WEEKDAY(${a}10),"日","月","火","水","木","金","土")`, youbi(d)), { fill: C.blue, font: { size: 7, color: { argb: C.white } }, al: { horizontal: 'center' }, border: BOX });
  }
  ws.getRow(9).height = 15; ws.getRow(10).height = 15; ws.getRow(11).height = 13;

  // 作業（2行1組）
  const inFont = { color: { argb: C.input } }, big = { size: 10, color: { argb: C.input } };
  const bTop = { left: side('thin'), right: side('thin'), top: side('thin'), bottom: side('hair') };
  const bBot = { left: side('thin'), right: side('thin'), top: side('hair'), bottom: side('thin') };
  const dTop = { left: side('thin', C.hair), top: side('thin'), bottom: side('thin', C.hair) };     // 日付のます目は薄い灰、作業と作業の境は黒
  const dBot = { left: side('thin', C.hair), bottom: side('thin') };
  const mark = { font: { size: 8, bold: true, color: { argb: C.purple } }, al: { horizontal: 'center' } };
  const kubuns = [...new Set([...KUBUN, ...kubunList(s)])].filter(x => x && !/[",]/.test(x));
  const kubunList1 = `"${kubuns.join(',')}"`.length <= 255 ? `"${kubuns.join(',')}"` : `"${KUBUN.join(',')}"`;
  for (let j = 0; j < slots; j++) {
    const r = R0 + j * 2, q = r + 1, t = tasks[j] || null;
    const named = !!(t && String(t.name || '').trim()), n = t ? planDays(t) : 0, ms = !!(t && isMilestone(t));
    const sd = t && validDate(t.sd) ? t.sd : '', ed = sd ? (validDate(t.ed) ? t.ed : sd) : '';
    const asd = t && validDate(t.asd) ? t.asd : '', aed = t && validDate(t.aed) ? t.aed : ''; // 終了だけ入っていても、日付は出す（棒は出ない）
    const ar = t ? actualRange(t, base) : null;
    const prog = !t || t.prog === '' || t.prog == null || !Number.isFinite(+t.prog) ? null : Math.round(Math.min(100, Math.max(0, +t.prog)) * 1e6) / 1e8; // 小数の進捗率（99.5% など）は、そのまま
    const nin = !t || t.nin === '' || t.nin == null ? null : (Number.isFinite(+t.nin) ? +t.nin : String(t.nin));
    const cell = (c, v, st) => { merge(r, c, q, c, v, { ...st, border: bTop }); ws.getCell(q, c).border = { left: side('thin'), right: side('thin'), bottom: side('thin') }; };
    cell(1, f(`IF(C${r}="","",${j + 1})`, named ? j + 1 : ''), { font: { size: 10 }, al: { horizontal: 'center', wrapText: true } });
    cell(2, t?.kubun || null, { font: big, al: { horizontal: 'center', wrapText: true } });
    cell(3, String(t?.name || '').trim() || null, { font: big, al: { horizontal: 'left', indent: 1, wrapText: true } });
    cell(4, t?.tanto || null, { font: big, al: { horizontal: 'left', indent: 1, wrapText: true } });
    cell(5, nin, { font: big, al: { horizontal: 'center', wrapText: true } });
    cell(10, prog, { font: big, al: { horizontal: 'center', wrapText: true }, fmt: '0%' });
    cell(11, f(`IF(OR(C${r}="",N${r}=0),"",IF(N(J${r})>=1,"完了",IF(AND(G${q}="",$H$4<G${r}),"未着手",IF(OR($H$4>H${r},ROUND(L${r}/N${r}-N(J${r}),9)>0.2),"遅延","進行中"))))`, t ? taskStatus(t, base) : ''),
      { font: { size: 10, bold: true }, al: { horizontal: 'center', wrapText: true } });
    const c9 = { font: { size: 10 }, al: { horizontal: 'center', wrapText: true } }, dt = { font: big, al: { horizontal: 'center', shrinkToFit: true }, fmt: 'm/d' };
    set(r, 6, '予定', { ...c9, font: { size: 9, color: { argb: C.blue } }, border: bTop });
    set(q, 6, '実績', { ...c9, font: { size: 9, color: { argb: C.green } }, border: bBot });
    set(r, 7, xl(sd), { ...dt, border: bTop }); set(r, 8, xl(ed), { ...dt, border: bTop });
    set(q, 7, xl(asd), { ...dt, border: bBot }); set(q, 8, xl(aed), { ...dt, border: bBot });
    set(r, 9, f(`IF(OR(G${r}="",H${r}="",H${r}<G${r}),"",H${r}-G${r}+1)`, n || ''), { ...c9, border: bTop, fmt: '0' });
    set(q, 9, f(`IF(G${q}="","",IF(H${q}="",MAX(0,$H$4-G${q}+1),MAX(0,H${q}-G${q}+1)))`, asd ? (ar ? dayDiff(ar.from, ar.to) + 1 : 0) : ''), { ...c9, border: bBot, fmt: '0' });
    // かくれた計算の列：L＝予定の進み（日数）、M＝実績の進み（日数）、N＝日数。実績の行の L＝検査・立会の印
    const w = named ? n : 0, ratio = w ? Math.max(0, Math.min(1, (dayDiff(sd, base) + 1) / w)) : 0;
    ws.getCell(r, 12).value = f(`IF(OR(C${r}="",I${r}=""),0,I${r}*MAX(0,MIN(1,($H$4-G${r}+1)/I${r})))`, w * ratio);
    ws.getCell(r, 13).value = f(`IF(OR(C${r}="",I${r}=""),0,I${r}*MIN(1,MAX(0,N(J${r}))))`, w * (prog || 0));
    ws.getCell(r, 14).value = f(`IF(OR(C${r}="",I${r}=""),0,I${r})`, w);
    ws.getCell(q, 12).value = f(`IF(OR(ISNUMBER(SEARCH("検査",B${r})),ISNUMBER(SEARCH("立会",B${r}))),"◆","")`, ms ? '◆' : '');
    const p0 = sd ? dayDiff(start, sd) : -1, a0 = asd ? dayDiff(start, asd) : -1;
    for (let d = 0; d < nD; d++) {
      const a = col(d);
      set(r, D0 + d, f(`IF(AND($L${q}="◆",${a}$10=$G${r}),"◆","")`, ms && d === p0 ? '◆' : ''), { ...mark, border: dTop });
      set(q, D0 + d, f(`IF(AND($L${q}="◆",${a}$10=$G${q}),"◆","")`, ms && d === a0 ? '◆' : ''), { ...mark, border: dBot });
    }
    ws.getRow(r).height = RH; ws.getRow(q).height = RH;
    ws.getCell(r, 2).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: false, formulae: [kubunList1] };
    ws.getCell(r, 10).dataValidation = { type: 'decimal', operator: 'between', allowBlank: true, showErrorMessage: true, errorTitle: '進捗率', error: '0〜100% で入れてください。', formulae: [0, 1] };
  }

  // 日ごとの人員・天候
  const crew = new Map(crewWithDaily(site || {}, s).map(c => [c.date, c])); // 日報の人数・天気も足す
  const SUM = { fill: C.slate, font: wFont(), al: { horizontal: 'right', indent: 1 }, border: BOX };
  merge(rP, 1, rP, 11, '予定人員（人）※工程から自動集計', SUM);
  merge(rA, 1, rA, 11, '実績人員（人）※出面を入力', SUM);
  merge(rW, 1, rW, 11, '天候（晴・曇・雨・雪）', SUM);
  const dayCell = { al: { horizontal: 'center' }, border: BOX };
  for (let d = 0; d < nD; d++) {
    const a = col(d), c = crew.get(dayAt(d)), p = c?.people;
    set(rP, D0 + d, f(`SUMPRODUCT((${rng('F')}="予定")*(${rng1('L')}<>"◆")*(${rng('G')}<=${a}$10)*(${rng('H')}>=${a}$10),${rng('E')})`, planPeople(s, dayAt(d))),
      { ...dayCell, font: { size: 8, bold: true }, fmt: 'General;-General;""' });
    set(rA, D0 + d, p === '' || p == null ? null : (Number.isFinite(+p) ? +p : String(p)), { ...dayCell, font: { size: 8, ...inFont } });
    set(rW, D0 + d, skyMark(c?.weather) || null, { ...dayCell, font: { size: 8, ...inFont } });
    ws.getCell(rW, D0 + d).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"晴,曇,雨,雪"'] };
  }
  for (const r of [rP, rA, rW]) ws.getRow(r).height = 16;

  // 太い黒の枠：題・工事の項目・押印欄・数字の枠・表の外側。表の中は、見出しの下・左の項目と日付の境・人員の上も太く
  const edge = (r, c, o) => { const x = ws.getCell(r, c); x.style = { ...x.style, border: { ...(x.style.border || {}), ...o } }; }; // 結合したセルは見た目を共有しているので、写してから直す
  const M = side('medium');
  const frame = (r1, c1, r2, c2) => {
    for (let c = c1; c <= c2; c++) { edge(r1, c, { top: M }); edge(r2, c, { bottom: M }); }
    for (let r = r1; r <= r2; r++) { edge(r, c1, { left: M }); edge(r, c2, { right: M }); }
  };
  frame(1, 1, 1, last - 13); frame(2, 1, 4, last - 13); frame(1, last - 11, 4, last);
  for (const [a, b] of [[1, 11], ...[0, 1, 2, 3, 4, 5, 6].map(n => [kAt(n), kEnd(n)])]) {
    frame(6, a, 7, b);
    for (let c = a; c <= b; c++) { edge(6, c, { bottom: side('thin') }); edge(7, c, { top: side('thin') }); }
  }
  frame(9, 1, rW, last); frame(9, 1, 11, last); frame(R0, 1, rEnd, last); frame(9, 1, rW, 11);

  // 凡例・注記・備考欄
  const cap = { font: { size: 8, color: { argb: C.gray } }, al: {} };
  set(rL, 1, '凡例', { font: { bold: true, color: { argb: C.gray } }, al: {} });
  [[2, C.plan, '予定'], [4, C.act, '実績'], [7, C.late, '実績（遅延工程）'], [D0, C.off, '休工日（土日・祝日・会社休日）'], [D0 + 14, C.base, '基準日']]
    .forEach(([c, color, label]) => { set(rL, c, undefined, { fill: color, border: BOX }); set(rL, c + 1, label, cap); });
  set(rL, D0 + 22, '◆', { font: { size: 8, bold: true, color: { argb: C.purple } }, al: { horizontal: 'center' } });
  set(rL, D0 + 23, '検査・立会', cap);
  let r = rL + 1;
  set(r++, 1, '入力する欄：工事概要・区分・作業内容・協力会社・人員・予定/実績の開始終了・進捗率・実績人員・天候。状態・日数・予定人員・ガントバー・進み具合の数字は自動。実績の終了が空欄の工程は、基準日まで実績バーを表示します。', cap);
  set(r++, 1, '※工程・人員計画は予定です。施工方法・安全対策の最終判断は、施工計画書・関係法令に基づき責任者が確認してください。', cap);
  if (cut) set(r++, 1, `※日付の列は ${MAX_DAYS} 日までです（${allD} 日のうち、最初の ${MAX_DAYS} 日を出しています）。工期・作業の日付を確かめてください。`, { font: { size: 8, bold: true, color: { argb: C.red } }, al: {} });
  const notes = (s.notes || []).filter(x => String(x).trim()), cars = crewNote(s);
  if (notes.length || cars) {
    r++;
    set(r++, 1, '＜備考欄＞', { font: { bold: true }, al: {} });
    for (const n of notes) set(r++, 1, `・${n}`, { al: {} });
    if (cars) set(r++, 1, cars, { al: {} });
  }
  ws.pageSetup.printArea = `A$1:${LAST}$${r - 1}`; // 行も固定（$ を付けないと、行が相対の名前になる）
  ws.pageSetup.printTitlesRow = '9:11';

  // 条件付き書式（上にあるものが優先）
  const fillOf = argb => ({ fill: solid(argb) });
  const OFF7 = `OR(WEEKDAY(O$10)=1,WEEKDAY(O$10)=7,${HOL})`;
  let pr = 1;
  const cf = (ref, rules) => ws.addConditionalFormatting({ ref, rules: rules.map(x => ({ priority: pr++, ...x })) });
  const ex = (formula, style) => ({ type: 'expression', formulae: [formula], style });
  cf(`O9:${LAST}9`, [ex('DAY(O$10)=1', { border: { left: side('thin') } })]);
  cf(`O10:${LAST}11`, [
    ex('O$10=$H$4', { ...fillOf(C.red), font: { bold: true, color: { argb: C.white } } }),
    ex(`OR(WEEKDAY(O$10)=1,${HOL})`, fillOf(C.sun)),
    ex('WEEKDAY(O$10)=7', fillOf(C.sat))
  ]);
  const ACT = 'AND($F12="実績",$L12<>"◆",$G12<>"",O$10>=$G12,O$10<=IF($H12="",$H$4,$H12)';
  cf(`O${R0}:${LAST}${rEnd}`, [
    ex('AND($F12="予定",$L13<>"◆",$G12<>"",O$10>=$G12,O$10<=$H12)', fillOf(C.plan)),
    ex(`${ACT},$K11="遅延")`, fillOf(C.late)),
    ex(`${ACT})`, fillOf(C.act)),
    ex('O$10=$H$4', fillOf(C.base)),
    ex(OFF7, fillOf(C.off))
  ]);
  cf(`K${R0}:K${rEnd}`, [['完了', C.green, 'FFE2EFDA'], ['進行中', C.blue, 'FFDDEBF7'], ['遅延', C.red, 'FFFCE4E4'], ['未着手', 'FF7F7F7F', 'FFEDEDED']]
    .map(([st, font, bg]) => ex(`K12="${st}"`, { ...fillOf(bg), font: { bold: true, color: { argb: font } } })));
  cf(`J${R0}:J${rEnd}`, [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: 'FFA9D08E' }, gradient: false }]);
  cf(`B${R0}:B${rEnd}`, [ex('OR(ISNUMBER(SEARCH("検査",B12)),ISNUMBER(SEARCH("立会",B12)))', { font: { bold: true } })]);
  // 予定人員の行：休日で 0 人の日は、灰色（色の濃淡は 0 を白に塗るので、それより先に見る）。休日でも人が入る日は、濃淡のまま
  cf(`O${rP}:${LAST}${rP}`, [ex(`AND(${OFF7},O${rP}=0)`, fillOf(C.off)), { type: 'colorScale', cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: [{ argb: C.white }, { argb: 'FFF8CBAD' }] }]);
  cf(`O${rP}:${LAST}${rW}`, [ex(OFF7, fillOf(C.off))]);
  cf(`O${rW}:${LAST}${rW}`, [ex(`OR(O${rW}="雨",O${rW}="晴")`, { font: { bold: true } })]);

  // 祝日・休日のシート
  const hs = wb.addWorksheet('祝日・休日', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: Math.ceil((5 + hRows.length) / 50) }, views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  [22, 22, 11].forEach((w, n) => { hs.getColumn(n + 1).width = w; });
  const hset = (rr, c, v, st = {}) => { const cell = hs.getCell(rr, c); if (v != null) cell.value = v; cell.font = { name: FONT, size: 10, ...(st.font || {}) }; cell.alignment = { vertical: 'middle', ...(st.al || {}) }; if (st.fill) cell.fill = solid(st.fill); if (st.border) cell.border = st.border; if (st.fmt) cell.numFmt = st.fmt; };
  hset(1, 1, '祝日・休日マスタ（休工日）', { font: { size: 14, bold: true, color: { argb: C.navy } } });
  hset(2, 1, '国民の祝日を登録済み。年末年始・夏季休暇・現場の休工日などは、下の空欄に追加すると、工程表が灰色になります。※春分・秋分の日の将来分は、計算上の予定日です。', { font: { size: 9, color: { argb: C.gray } } });
  ['日付', '名称', '種別'].forEach((l, n) => hset(4, n + 1, l, { fill: C.navy, font: { bold: true, color: { argb: C.white } }, al: { horizontal: 'center' } }));
  for (let n = 0; n < hRows.length + 20; n++) {
    const [d, name, kind] = hRows[n] || [], rr = 5 + n;
    hset(rr, 1, xl(d), { al: { horizontal: 'center' }, border: BOX, fmt: DATE_FMT });
    hset(rr, 2, name || null, { al: { horizontal: 'left' }, border: BOX });
    hset(rr, 3, kind || null, { al: { horizontal: 'center' }, border: BOX });
    hs.getCell(rr, 3).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"祝日,会社休日,休工日"'] };
  }
  // 行の高さを決めて（A4 縦・この余白で、1ページ 48 行）、休日の入った行が 50 行ごとに1ページになるように縮める。
  // こうすると、追加用の空欄 20 行を印刷の範囲に入れたままでも、最後のページが空欄だけにならない。
  for (let rr = 1; rr <= 4 + hRows.length + 20; rr++) hs.getRow(rr).height = rr === 1 ? 22.5 : 15;
  hs.pageSetup.printArea = `A$1:C$${4 + hRows.length + 20}`;
  hs.pageSetup.printTitlesRow = '4:4';
  return wb;
}
