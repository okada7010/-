// 帳票（印刷・PDF 用の HTML）。利用者の文字はすべて esc / nl2br を通す
import { esc, nl2br, fmtDate, fmtMD, fmtYM, fmtTime, youbi, today, num } from './util.js';
import { INFO_FIELDS, EQUIP_COLS, DOC_GROUPS, siteLabel, sekoshaOf } from './model.js';
import { scheduleDays, scheduleSpan, slotsPerDay, barRange, kubunList, crewNote, baseDate, isMilestone, planDays, taskStatus, actualRange, dayKind, dayName, planPeople, scheduleKpi, validDate } from './schedule.js';
import { dayDiff } from './util.js';
import { dailyTotals, workerHours, monthlyReport, alMonthly } from './daily.js';
import { isOverdue } from './todo.js';
import { allRevs, revLabel } from './docs.js';
import { TEMPLATES } from './templates.js';
import { crewWithDaily, dailyProgress } from './link.js';

export const PRINT_CSS = `
.rp { font: 10.5pt/1.5 "Yu Gothic", "游ゴシック", "Meiryo", "Hiragino Sans", sans-serif; color: #000; background: #fff; }
.rp .sheet { padding: 2mm 0; break-after: page; }
.rp .sheet:last-child { break-after: auto; }
.rp h1 { font-size: 16pt; text-align: center; margin: 0 0 3mm; letter-spacing: .2em; }
.rp h2 { font-size: 11pt; margin: 4mm 0 1.5mm; border-left: 4px solid #333; padding-left: 2mm; }
.rp table { border-collapse: collapse; width: 100%; }
.rp th, .rp td { border: 1px solid #333; padding: 1mm 1.5mm; vertical-align: top; text-align: left; word-break: break-all; }
.rp th { background: #e8ecf1; font-weight: 600; white-space: nowrap; }
.rp td.n, .rp th.n { text-align: right; white-space: nowrap; }
.rp td.c, .rp th.c { text-align: center; }
.rp .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 4mm; margin-bottom: 2mm; }
.rp .top .meta { flex: 1; }
.rp .stamp { border-collapse: collapse; width: auto; }
.rp .stamp th { padding: .5mm 2mm; font-size: 8.5pt; text-align: center; }
.rp .stamp td { width: 17mm; height: 15mm; }
.rp .meta th { width: 30mm; }
.rp .text { white-space: normal; min-height: 6mm; }
.rp .box { border: 1px solid #333; padding: 1.5mm 2mm; min-height: 9mm; }
.rp .note { font-size: 9pt; color: #333; margin-top: 2mm; }
.rp .legend + .note, .rp .note + .note { margin-top: 1mm; font-size: 8pt; }
.rp .gantt { table-layout: fixed; font-size: 8.5pt; }
.rp .gantt th, .rp .gantt td { padding: .4mm .6mm; overflow: hidden; }
.rp .gantt .slot { padding: 0; }
.rp .gantt .gbar { background: #4472c4; }
.rp .gantt .kubun td { background: #fff2cc; font-weight: 700; }
.rp .gantt .hol { background: #eee; }
.rp .gantt th.day { text-align: center; font-size: 8pt; }
.rp .gantt th.hr { text-align: center; font-size: 7pt; font-weight: 400; padding: 0; }
.rp .gantt th.hr.tight { font-size: 5.2pt; letter-spacing: -.3pt; white-space: nowrap; }
.rp .gantt th.day { line-height: 1.25; }
.rp .gantt td.name { white-space: normal; }
.rp .gantt.gd { font-size: 6.5pt; }
.rp .gantt.gd th, .rp .gantt.gd td { padding: 0 .3mm; line-height: 1.12; vertical-align: middle; }
.rp .gantt.gd td.c, .rp .gantt.gd td.yj, .rp .gantt.gd td.st { white-space: nowrap; padding: 0; letter-spacing: -.1pt; }
.rp .gantt.gd th { background: #1f3864; color: #fff; text-align: center; white-space: normal; }
.rp .gantt.gd th.mon { text-align: left; }
.rp .gantt.gd th.mon .mshort { display: block; overflow: hidden; white-space: nowrap; font-size: 5.2pt; letter-spacing: -.25pt; }
.rp .gantt.gd th.gsat { background: #6fa8dc; }
.rp .gantt.gd th.goff { background: #e06666; }
.rp .gantt.gd th.gbase { background: #c00000; font-weight: 700; }
.rp .gantt.gd th.hr { font-size: 5.2pt; padding: 0; letter-spacing: -.25pt; white-space: nowrap; overflow: hidden; }
.rp .gantt.gd thead { display: table-header-group; }
.rp .gantt.gd tr { break-inside: avoid; }
.rp .gantt.gd td.slot { height: 2.75mm; text-align: center; font-size: 6pt; line-height: 1; color: #7030a0; overflow: visible; white-space: nowrap; border-color: #d9d9d9; padding: 0; }
.rp .meta2 th { width: 19mm; font-size: 8.5pt; padding: .7mm 1.5mm; }
.rp .meta2 td { font-size: 9pt; padding: .7mm 1.5mm; }
.rp h1.gh { font-size: 14pt; margin-bottom: 1.5mm; }
.rp .gantt.gd td.gsat, .rp .gantt.gd td.goff { background: #e7e6e6; }
.rp .gantt.gd td.gbase { background: #fce4e4; }
.rp .gantt.gd td.gplan { background: #9dc3e6; }
.rp .gantt.gd td.gact { background: #548235; }
.rp .gantt.gd td.glate { background: #f4b183; }
.rp .gantt.gd td.yj { text-align: center; color: #555; font-size: .92em; }
.rp .gantt.gd tr.act td { border-top-style: dotted; }
.rp .gantt.gd tr.sum td { text-align: center; font-size: 5pt; padding: 0; white-space: nowrap; letter-spacing: -.3pt; overflow: hidden; height: 3.3mm; }
.rp .gantt.gd tr.sum td.lab { text-align: right; background: #44546a; color: #fff; font-weight: 700; padding-right: 1mm; font-size: 6pt; letter-spacing: 0; }
.rp .gantt.gd .st { text-align: center; font-weight: 700; }
.rp .gantt.gd .st-done { color: #548235; background: #e2efda; }
.rp .gantt.gd .st-late { color: #c00000; background: #fce4e4; }
.rp .gantt.gd .st-run { color: #2e75b6; background: #ddebf7; }
.rp .gantt.gd .st-yet { color: #7f7f7f; background: #ededed; }
.rp .gf, .rp .gantt.gd, .rp .kpi, .rp .legend { font-family: "Meiryo UI", "Meiryo", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", sans-serif; }
.rp .gf-top { display: flex; align-items: stretch; gap: 2mm; margin-bottom: 1.5mm; }
.rp .gf-left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.rp .gf-title { background: #1f3864; color: #fff; font-weight: 700; font-size: 14pt; line-height: 1.3; padding: 1mm 2.5mm; }
.rp .gf-meta { table-layout: fixed; flex: 1; }
.rp .gf-meta th, .rp .gf-meta td { border-color: #a6a6a6; vertical-align: middle; padding: .5mm 1.5mm; height: 5mm; line-height: 1.2; }
.rp .gf-meta th.lab { background: #44546a; color: #fff; font-weight: 700; font-size: 7.5pt; text-align: center; padding: .5mm .5mm; }
.rp .gf-meta td { color: #0000ff; font-weight: 700; font-size: 8.5pt; }
.rp .gf-meta td.v3 { font-weight: 400; }
.rp .gf-stamp { border-collapse: collapse; width: auto; }
.rp .gf-stamp th, .rp .gf-stamp td { border-color: #a6a6a6; }
.rp .gf-stamp th { background: #f2f2f2; color: #000; font-weight: 700; font-size: 7.5pt; text-align: center; padding: .6mm 1mm; height: 5mm; }
.rp .gf-stamp td { width: 14mm; }
.rp .gf .note { font-size: 7.5pt; color: #595959; margin-top: 1mm; }
.rp .gf .note.rem { font-size: 8.5pt; color: #000; margin-top: 2.5mm; line-height: 1.45; }
.rp .gantt.gd th, .rp .gantt.gd td { border-color: #a6a6a6; }
.rp .gantt.gd th { border-color: transparent; }
.rp .gantt.gd th.hr { background: #2e75b6; }
.rp .gantt.gd th.mon.m1 { border-left-color: #fff; }
.rp .gantt.gd td.in { color: #0000ff; }
.rp .gantt.gd td.kb { white-space: normal; }
.rp .gantt.gd td.ms { color: #7030a0; font-weight: 700; }
.rp .gantt.gd td.yp { color: #2e75b6; }
.rp .gantt.gd td.ya { color: #548235; }
.rp .gantt.gd tr.sum td { border-color: #a6a6a6; }
.rp .gantt.gd tr.sum td.pp { font-weight: 700; }
.rp .gantt.gd tr.sum td.w-sun { color: #c55a11; font-weight: 700; }
.rp .gantt.gd tr.sum td.w-rain { color: #2e75b6; font-weight: 700; }
.rp .gf-meta, .rp .gf-title, .rp .gf-stamp { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rp .kpi { display: flex; gap: 1.5mm; margin: 1.5mm 0; }
.rp .kpi div { flex: 1; text-align: center; background: #f2f2f2; color: #1f3864; }
.rp .kpi div.wide { flex: 2.2; }
.rp .kpi span { display: block; background: #44546a; color: #fff; font-size: 8pt; font-weight: 700; }
.rp .kpi b { display: block; font-size: 11.5pt; line-height: 1.45; }
.rp .kpi .k-insp span { background: #7030a0; } .rp .kpi .k-insp { color: #7030a0; }
.rp .kpi .k-navy span { background: #1f3864; } .rp .kpi .k-navy { color: #1f3864; }
.rp .kpi .k-slate { color: #44546a; }
.rp .kpi .k-blue span { background: #2e75b6; } .rp .kpi .k-blue { color: #2e75b6; }
.rp .kpi .k-green span { background: #548235; } .rp .kpi .k-green { color: #548235; }
.rp .kpi .k-brown span { background: #7f6000; } .rp .kpi .k-brown { color: #7f6000; }
.rp .kpi .k-red span { background: #c00000; } .rp .kpi .k-red { color: #c00000; }
.rp .kpi .bad { color: #c00000; }
.rp .kpi .good { color: #548235; }
.rp .legend { font-size: 8pt; margin-top: 1.5mm; display: flex; flex-wrap: wrap; gap: 1mm 4mm; align-items: center; }
.rp .legend i { display: inline-block; width: 9mm; height: 3mm; border: 1px solid #999; vertical-align: middle; margin-right: 1mm; }
.rp .gantt, .rp .kpi, .rp .legend, .rp th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rp .over { color: #c00; font-weight: 700; }
.rp .right { text-align: right; }
`;

const stamp = (labels = ['承認', '確認', '作成']) =>
  `<table class="stamp"><tr>${labels.map(l => `<th>${esc(l)}</th>`).join('')}</tr><tr>${labels.map(() => '<td></td>').join('')}</tr></table>`;

const meta = pairs => `<table class="meta">${pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${nl2br(v)}</td></tr>`).join('')}</table>`;

function top(title, pairs, stamps) {
  return `<h1>${esc(title)}</h1><div class="top"><div class="meta">${meta(pairs)}</div>${stamps === false ? '' : stamp(stamps)}</div>`;
}

// cols: [{label, cls, w}]　rows: 文字の配列（HTML 済み）
function table(cols, rows, empty = '（記入なし）') {
  const head = `<tr>${cols.map(c => `<th class="${c.cls || ''}"${c.w ? ` style="width:${c.w}"` : ''}>${esc(c.label)}</th>`).join('')}</tr>`;
  const body = rows.length ? rows.map(r => `<tr>${r.map((v, i) => `<td class="${cols[i].cls || ''}">${v}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols.length}" class="c">${esc(empty)}</td></tr>`;
  return `<table>${head}${body}</table>`;
}

const period = i => [fmtDate(i.from), fmtDate(i.to)].filter(Boolean).join(' 〜 ');
const sheet = html => `<div class="rp"><div class="sheet">${html}</div></div>`;
const basic = i => [['客先名称', i.kyaku], ['工事名称', i.koji], ['現場名', i.genba]];

// ── 現場情報 ──
export function infoHtml(site) {
  const i = site.info;
  const groups = [...new Set(INFO_FIELDS.map(f => f.group))];
  let h = `<h1>現場情報</h1><div class="right">作成日：${fmtDate(today())}</div>`;
  for (const g of groups) {
    h += `<h2>${esc(g)}</h2>` + meta(INFO_FIELDS.filter(f => f.group === g).map(f => [f.label, f.type === 'date' ? fmtDate(i[f.k]) : i[f.k]]));
    if (g === '設備') h += `<h2>設備概要</h2>` + table(EQUIP_COLS.map(c => ({ label: c.label })), (i.equip || []).map(e => EQUIP_COLS.map(c => nl2br(e[c.k]))));
  }
  return sheet(h);
}

// ── 工程表 ──
const pct = v => `${Math.round(v * 100)}%`;
const ST_CLASS = { 完了: 'st-done', 遅延: 'st-late', 進行中: 'st-run', 未着手: 'st-yet' };

// 1日刻みの工程表：予定・実績の2段のガントチャート（区分・担当・人員・進捗率・状態、休みの日、基準日、人員・天候）
// minSlots：作業の枠の最小の数（印刷では、様式と同じ 25。足りない分は空の枠を出す）
// site：渡すと、日報の人数・天気を「実績人員・天候」に足す
function ganttDayTable(s, days, minSlots = 0, site = null) {
  const base = baseDate(s);
  const kinds = days.map(d => dayKind(s, d));
  const kc = c => `${kinds[c] === 'off' ? ' goff' : kinds[c] === 'sat' ? ' gsat' : ''}${days[c] === base ? ' gbase' : ''}`;
  const FIX = [['No', 1.5], ['区分', 4.6], ['作業内容', 9.6], ['協力会社<br>・担当', 6], ['人員<br>(人/日)', 2], ['予/実', 2], ['開始', 2.4], ['終了', 2.4], ['日数', 1.6], ['進捗率', 2.6], ['状態', 2.8]];
  const cols = `<colgroup>${FIX.map(f => `<col style="width:${f[1]}%">`).join('')}${'<col>'.repeat(days.length)}</colgroup>`;
  const months = [];
  for (const d of days) { const m = d.slice(0, 7); if (months.length && months[months.length - 1].m === m) months[months.length - 1].n++; else months.push({ m, n: 1 }); }
  const head = `<tr>${FIX.map(f => `<th rowspan="3">${f[0]}</th>`).join('')}${months.map((m, n) => `<th class="mon${n ? ' m1' : ''}" colspan="${m.n}">${m.n >= 3 ? `${+m.m.slice(5)}月` : `<span class="mshort">${+m.m.slice(5)}</span>`}</th>`).join('')}</tr>`
    + `<tr>${days.map((d, c) => `<th class="hr${kc(c)}"${dayName(s, d) ? ` title="${esc(dayName(s, d))}"` : ''}>${+d.slice(8)}</th>`).join('')}</tr>`
    + `<tr>${days.map((d, c) => `<th class="hr${kc(c)}">${youbi(d)}</th>`).join('')}</tr>`;
  const idx = d => (validDate(d) ? dayDiff(days[0], d) : -1);
  let body = '', no = 0;
  for (const t of s.tasks) {
    if (!String(t.name || '').trim() && !validDate(t.sd)) continue;
    no++;
    const ms = isMilestone(t), st = taskStatus(t, base), late = st === '遅延';
    const p0 = idx(t.sd), p1 = idx(validDate(t.ed) ? t.ed : t.sd);
    const ar = actualRange(t, base), a0 = ar ? idx(ar.from) : -1, a1 = ar ? idx(ar.to) : -2;
    let plan = '', act = '';
    for (let c = 0; c < days.length; c++) {
      if (ms) {
        plan += `<td class="slot${kc(c)}">${c === p0 ? '◆' : ''}</td>`;
        act += `<td class="slot${kc(c)}">${c === a0 ? '◆' : ''}</td>`;
      } else {
        plan += `<td class="slot${kc(c)}${p0 >= 0 && c >= p0 && c <= p1 ? ' gplan' : ''}"></td>`;
        act += `<td class="slot${kc(c)}${c >= a0 && c <= a1 ? ` gact${late ? ' glate' : ''}` : ''}"></td>`;
      }
    }
    const adays = ar ? dayDiff(ar.from, ar.to) + 1 : '';
    const prog = t.prog === '' || t.prog == null ? '' : `${Math.min(100, Math.max(0, Math.round(+t.prog) || 0))}%`;
    const bar = prog && prog !== '0%' ? ` style="background:linear-gradient(to right,#a9d08e ${prog},transparent ${prog})"` : ''; // 進捗率の棒（様式のデータバー）
    body += `<tr><td class="c" rowspan="2">${no}</td><td class="in c kb${ms ? ' ms' : ''}" rowspan="2">${esc(t.kubun)}</td><td class="in name" rowspan="2">${esc(t.name)}</td><td class="in" rowspan="2">${esc(t.tanto)}</td><td class="in c" rowspan="2">${esc(t.nin)}</td>`
      + `<td class="yj yp">予定</td><td class="in c">${fmtMD(t.sd)}</td><td class="in c">${fmtMD(validDate(t.ed) ? t.ed : t.sd)}</td><td class="c">${planDays(t) || ''}</td><td class="in c pg" rowspan="2"${bar}>${prog}</td><td class="st ${ST_CLASS[st] || ''}" rowspan="2">${st}</td>${plan}</tr>`
      + `<tr class="act"><td class="yj ya">実績</td><td class="in c">${fmtMD(t.asd)}</td><td class="in c">${fmtMD(t.aed)}</td><td class="c">${adays}</td>${act}</tr>`;
  }
  if (no < minSlots) {
    const e = days.map((d, c) => `<td class="slot${kc(c)}"></td>`).join('');
    body += (`<tr class="pad">${'<td rowspan="2"></td>'.repeat(5)}<td class="yj yp">予定</td><td></td><td></td><td></td><td rowspan="2"></td><td rowspan="2"></td>${e}</tr>`
      + `<tr class="pad act"><td class="yj ya">実績</td><td></td><td></td><td></td>${e}</tr>`).repeat(minSlots - no);
  }
  const crew = new Map((site ? crewWithDaily(site, s) : (s.crew || [])).map(c => [c.date, c]));
  const sum = (label, f, cls = () => '', st = () => '') => `<tr class="sum"><td class="lab" colspan="${FIX.length}">${label}</td>${days.map((d, c) => `<td class="${`${kc(c)} ${cls(d)}`.trim()}"${st(d)}>${f(d)}</td>`).join('')}</tr>`;
  const pp = days.map(d => planPeople(s, d) || 0), ppMax = Math.max(0, ...pp);
  const tint = v => { const r = v / ppMax, m = (a, b) => Math.round(a + (b - a) * r); return ` style="background:rgb(${m(255, 248)},${m(255, 203)},${m(255, 173)})"`; }; // 白 → F8CBAD
  const wcls = { 晴: 'in w-sun', 雨: 'in w-rain' };
  body += sum('予定人員（人）※工程から自動集計', d => planPeople(s, d) || '', () => 'pp', d => { const v = pp[days.indexOf(d)]; return v > 0 ? tint(v) : ''; })
    + sum('実績人員（人）※出面を入力', d => esc(crew.get(d)?.people ?? ''), () => 'in')
    + sum('天候（晴・曇・雨・雪）', d => esc(crew.get(d)?.weather ?? ''), d => wcls[crew.get(d)?.weather] || 'in');
  return `<table class="gantt gd">${cols}<thead>${head}</thead><tbody>${body}</tbody></table>`;
}

export function ganttLegend() {
  const box = (color, label) => `<span><i style="background:${color}"></i>${label}</span>`;
  return `<div class="legend"><b>凡例</b>${box('#9dc3e6', '予定')}${box('#548235', '実績')}${box('#f4b183', '実績（遅延工程）')}${box('#e7e6e6', '休工日（土日・祝日・会社休日）')}${box('#fce4e4', '基準日')}<span style="color:#7030a0">◆</span><span>検査・立会</span></div>`;
}

// 工期・経過・残り・進捗の数字（基準日の時点）
export function kpiHtml(site, s) {
  const k = scheduleKpi(site, s);
  const diff = Math.round(k.diff * 100);
  const cell = (label, value, cls = '') => `<div class="${cls}"><span>${label}</span><b>${value}</b></div>`;
  return `<div class="kpi">`
    + cell('次の検査・立会', k.next ? `${fmtMD(k.next.date)}（${youbi(k.next.date)}）　${esc(k.next.name)}` : '予定なし', 'wide k-insp')
    + cell('工期', k.total ? `${k.total}日` : '―', 'k-navy') + cell('経過日数', k.total ? `${k.elapsed}日` : '―', 'k-slate') + cell('残日数', k.total ? `${k.remain}日` : '―', 'k-slate')
    + cell('予定進捗', pct(k.plan), 'k-blue') + cell('実績進捗', pct(k.actual), 'k-green')
    + cell('差異（実績−予定）', `<span class="${diff < 0 ? 'bad' : 'good'}" style="display:inline;background:none;font-size:inherit;color:${diff < 0 ? '#c00000' : '#548235'}">${diff > 0 ? '+' : ''}${diff}%</span>`, 'k-brown')
    + cell('遅延工程', `<span style="display:inline;background:none;font-size:inherit;color:${k.late ? '#c00000' : '#44546a'}">${k.late}件</span>`, 'k-red')
    + `</div>`;
}

export function ganttTable(s, { minSlots = 0, site = null } = {}) {
  const days = scheduleDays(s);
  if (!days.length) return '<div class="box c">作業に開始日を入れると、ここに工程（ガント）が出ます。</div>';
  if (s.unit === 'day') return ganttDayTable(s, days, minSlots, site);
  const spd = slotsPerDay(s), hour = s.unit === 'hour';
  const total = days.length * spd;
  const cols = `<colgroup><col style="width:22%"><col style="width:${hour ? 8 : 6}%"><col style="width:${hour ? 8 : 6}%">${'<col>'.repeat(total)}</colgroup>`;
  let head;
  if (hour) {
    const tight = days.length > 5; // 日数が多いと枠が細くなるので、見出しを2段にして、時刻の数字を詰める（日付・曜日が切れるのを防ぐ）
    head = `<tr><th rowspan="2">作業内容</th><th rowspan="2">開始</th><th rowspan="2">終了</th>${days.map((d, n) => `<th class="day" colspan="${spd}">${n + 1}日目${tight ? '<br>' : '　'}${fmtMD(d)}（${youbi(d)}）</th>`).join('')}</tr>`
      + `<tr>${days.map(() => Array.from({ length: spd }, (_, k) => `<th class="hr${tight ? ' tight' : ''}">${s.hourFrom + k}</th>`).join('')).join('')}</tr>`;
  } else {
    const months = [];
    for (const d of days) { const m = d.slice(0, 7); if (months.length && months[months.length - 1].m === m) months[months.length - 1].n++; else months.push({ m, n: 1 }); }
    head = `<tr><th rowspan="2">作業内容</th><th rowspan="2">開始</th><th rowspan="2">終了</th>${months.map(m => `<th class="day" colspan="${m.n}">${fmtYM(m.m)}</th>`).join('')}</tr>`
      + `<tr>${days.map(d => `<th class="hr${/[土日]/.test(youbi(d)) ? ' hol' : ''}">${+d.slice(8)}<br>${youbi(d)}</th>`).join('')}</tr>`;
  }
  const when = (d, t) => d ? `${fmtMD(d)}${hour && t ? ' ' + fmtTime(t) : ''}` : '';
  let body = '';
  for (const k of kubunList(s)) {
    if (k) body += `<tr class="kubun"><td colspan="${3 + total}">${esc(k)}</td></tr>`;
    for (const t of s.tasks.filter(x => (x.kubun || '') === k)) {
      const r = barRange(s, t, days);
      const a = r ? Math.floor(r.from + 1e-9) : -1, b = r ? Math.ceil(r.to - 1e-9) : -1;
      let cells = '';
      for (let c = 0; c < total; c++) {
        const hol = !hour && /[土日]/.test(youbi(days[c]));
        cells += `<td class="slot${c >= a && c < b ? ' gbar' : hol ? ' hol' : ''}"></td>`;
      }
      body += `<tr><td class="name">${esc(t.name)}${t.tanto ? `<br><small>（${esc(t.tanto)}）</small>` : ''}</td><td class="c">${when(t.sd, t.st)}</td><td class="c">${when(t.ed || t.sd, t.et)}</td>${cells}</tr>`;
    }
  }
  return `<table class="gantt">${cols}${head}${body}</table>`;
}

export function scheduleHtml(site, s) {
  const i = site.info;
  const sp = scheduleSpan(s);
  const span = sp ? `${fmtDate(sp.from)} 〜 ${fmtDate(sp.to)}` : period(i);
  const notes = `<h2>＜備考欄＞</h2><div class="box">${(s.notes || []).filter(n => String(n).trim()).map(n => `・${esc(n)}`).join('<br>') || '&nbsp;'}</div>`;
  if (s.unit === 'day') {
    // 予定・実績のガントチャート（施工管理工程表）
    const k = scheduleKpi(site, s);
    const hol = (s.holidays || []).filter(x => validDate(x.date));
    // 様式（Excel の「施工管理工程表」）と同じ並び：題の帯、工事の項目（3行×3組）、右に押印欄
    const dw = d => (validDate(d) ? `${fmtDate(d)}(${youbi(d)})` : '');
    const row = (a, av, b, bv, c, cv) => `<tr><th class="lab">${a}</th><td>${esc(av)}</td><th class="lab">${b}</th><td>${esc(bv)}</td><th class="lab">${c}</th><td class="v3">${esc(cv)}</td></tr>`;
    const labels = ['承認', '確認', '作成'];
    let h = `<div class="gf"><div class="gf-top"><div class="gf-left"><div class="gf-title">施工管理工程表${s.name && s.name !== '工程表' ? `　${esc(s.name)}` : ''}</div>`
      + `<table class="gf-meta"><colgroup><col style="width:8.5%"><col style="width:31%"><col style="width:8%"><col style="width:21%"><col style="width:8%"><col></colgroup>`
      + row('工事件名', i.koji, '発 注 者', i.kyaku ? `${i.kyaku} 様` : '', '作成日', fmtDate(s.created))
      + row('工事場所', i.jusho, '施 工 者', sekoshaOf(i), '改　訂', String(s.rev || '').trim())
      + row('工　　期', k.from && k.to ? `${dw(k.from)} ～ ${dw(k.to)}` : '', '基 準 日', dw(k.base), '作成者', String(s.author || '').trim() || i.tanto || '')
      + `</table></div><table class="gf-stamp"><tr>${labels.map(l => `<th>${l}</th>`).join('')}</tr><tr>${labels.map(() => '<td></td>').join('')}</tr></table></div>`;
    h += kpiHtml(site, s) + ganttTable(s, { minSlots: 25, site }) + ganttLegend();
    // 休工日は、名前が同じで日が続くものを「12/29〜12/31」とまとめる
    const runs = [];
    for (const x of [...hol].sort((a, b) => a.date.localeCompare(b.date))) {
      const r = runs[runs.length - 1];
      if (r && r.name === (x.name || '') && dayDiff(r.to, x.date) === 1) r.to = x.date; else runs.push({ from: x.date, to: x.date, name: x.name || '' });
    }
    if (runs.length) h += `<div class="note">休工日：${runs.map(r => `${fmtMD(r.from)}${r.to !== r.from ? `〜${fmtMD(r.to)}` : `（${youbi(r.from)}）`}${r.name ? ` ${esc(r.name)}` : ''}`).join('、')}</div>`;
    const ns = (s.notes || []).filter(n => String(n).trim());
    const cars = crewNote(s);
    h += `<div class="note">※工程・人員計画は予定です。施工方法・安全対策の最終判断は、施工計画書・関係法令に基づき責任者が確認してください。</div>`
      + `<div class="note rem"><b>＜備考欄＞</b>${ns.map(n => `<br>・${esc(n)}`).join('')}${cars ? `<br>${esc(cars)}` : ''}</div></div>`;
    return sheet(h);
  }
  let h = `<h1>工程表</h1>` + meta([['御客様名称', i.kyaku], ['工事名・作業名', [i.koji, s.name !== '工程表' ? s.name : ''].filter(Boolean).join('　')], ['工事期間', span],
    ['作成日／最終更新日', `${fmtDate(s.created)}　／　${fmtDate(s.updated)}${i.tanto ? `　　作成者：${i.tanto}` : ''}`]]);
  h += `<div style="height:2mm"></div>` + ganttTable(s) + notes;
  if ((s.crew || []).length) {
    h += `<h2>入場人数・車両台数</h2>` + table([{ label: '日付' }, { label: '入場人数', cls: 'n' }, { label: '車両台数', cls: 'n' }, { label: '備考' }],
      s.crew.map(c => [`${fmtDate(c.date)}${c.date ? `（${youbi(c.date)}）` : ''}`, esc(c.people), esc(c.cars), nl2br(c.memo)]));
  }
  return sheet(h);
}

// ── 日報 ──
export function dailyHtml(site, d, kind) {
  const i = site.info, t = dailyTotals(d);
  if (kind === 'al') {
    const h = top('現場用日報', [['作業日', `${fmtDate(d.date)}${d.date ? `（${youbi(d.date)}）` : ''}`], ['プロジェクトNo.', i.ankenNo], ['現場名', [i.kyaku, i.genba].filter(Boolean).join('　')], ['作業内容', d.naiyo || i.koji]], ['承認', '担当'])
      + table([{ label: '会社' }, { label: '氏名' }, { label: '作業時間', cls: 'c' }, { label: '時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }, { label: '通勤経路' }, { label: '交通費', cls: 'n' }, { label: '宿泊' }, { label: '出張手当', cls: 'n' }, { label: '確認', w: '14mm' }],
        (d.workers || []).map(w => [esc(w.company), esc(w.name), `${fmtTime(w.from)}〜${fmtTime(w.to)}`, workerHours(w), num(w.overtime) || '', esc(w.route), num(w.fare) ? num(w.fare).toLocaleString() : '', esc(w.stay), num(w.allowance) ? num(w.allowance).toLocaleString() : '', '']))
      + `<div class="note">合計：${t.people}人　${t.hours}時間　時間外 ${t.overtime}時間　交通費 ${t.fare.toLocaleString()}円　出張手当 ${t.allowance.toLocaleString()}円</div>`;
    return sheet(h);
  }
  const prog = dailyProgress(site, d); // その日に入れた、工程表の作業の進捗率
  const h = top('作業報告書', [['発行日', `${fmtDate(d.date)}${d.date ? `（${youbi(d.date)}）` : ''}　天気：${d.weather || ''}`], ['顧客', i.kyaku], ['設備名称', d.setsubi || [i.maker, i.kata].filter(Boolean).join(' ')], ['内容', d.naiyo || i.koji], ['作成', i.tanto]], ['ご確認', '作成'])
    + `<h2>本日の人員</h2>` + table([{ label: '会社' }, { label: '人数', cls: 'n' }, { label: '作業者' }],
      Object.entries(t.byCompany).map(([c, n]) => [esc(c), n, esc((d.workers || []).filter(w => (String(w.company || '').trim() || '（会社名なし）') === c).map(w => w.name).filter(Boolean).join('、'))]))
    + `<div class="note">計 ${t.people}人</div>`
    + `<h2>本日の作業内容</h2><div class="box">${nl2br(d.work) || '&nbsp;'}</div>`
    + (prog.length ? `<h2>工程の進捗</h2>` + table([{ label: '区分', w: '28mm' }, { label: '作業内容' }, { label: '予定', cls: 'c', w: '34mm' }, { label: '進捗率', cls: 'n', w: '20mm' }],
      prog.map(({ t, prog: p }) => [esc(t.kubun), esc(t.name), validDate(t.sd) ? `${fmtMD(t.sd)}${validDate(t.ed) && t.ed !== t.sd ? `〜${fmtMD(t.ed)}` : ''}` : '', `${p}%`])) : '')
    + `<h2>次回作業</h2><div class="box">${nl2br(d.next) || '&nbsp;'}</div>`
    + `<h2>課題等</h2><div class="box">${nl2br(d.issues) || '&nbsp;'}</div>`;
  return sheet(h);
}

// ── 月報（工事） ──
export function monthlyHtml(site, ym) {
  const i = site.info, r = monthlyReport(site, ym), m = site.monthly?.[ym] || {};
  const h = top('工事月報', [['対象月', fmtYM(ym)], ...basic(i), ['工期', period(i)], ['作成', `${i.tanto || ''}　　作成日：${fmtDate(today())}`]])
    + `<h2>集計</h2>` + table([{ label: '稼働日数', cls: 'n' }, { label: '延べ人数（人日）', cls: 'n' }, { label: '作業時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }], [[r.workDays, r.manDays, r.hours, r.overtime]])
    + `<h2>会社別の延べ人数</h2>` + table([{ label: '会社' }, { label: '延べ人数（人日）', cls: 'n' }], Object.entries(r.byCompany).map(([c, n]) => [esc(c), n]))
    + `<h2>作業者別</h2>` + table([{ label: '会社' }, { label: '氏名' }, { label: '日数', cls: 'n' }, { label: '時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }, { label: '交通費', cls: 'n' }],
      r.byPerson.map(p => [esc(p.company), esc(p.name), p.days, p.hours, p.overtime, p.fare ? p.fare.toLocaleString() : '']))
    + `<h2>日ごとの作業</h2>` + table([{ label: '日付', w: '26mm' }, { label: '天気', w: '12mm' }, { label: '人数', cls: 'n', w: '12mm' }, { label: '作業内容' }, { label: '課題等' }],
      r.rows.map(x => [`${fmtMD(x.date)}（${youbi(x.date)}）`, esc(x.weather), x.people, nl2br(x.work), nl2br(x.issues)]), 'この月の日報はありません')
    + `<h2>所見・進み具合</h2><div class="box">${nl2br(m.shoken) || '&nbsp;'}</div>`
    + `<h2>翌月の予定</h2><div class="box">${nl2br(m.yotei) || '&nbsp;'}</div>`;
  return sheet(h);
}

// ── AL月報（氏名ごと、全現場） ──
export function alMonthlyHtml(sites, name, ym) {
  const r = alMonthly(sites, name, ym);
  const h = top('月報', [['年月', fmtYM(ym)], ['氏名', name]], ['承認', '担当'])
    + table([{ label: '日付', w: '24mm' }, { label: '現場・案件名' }, { label: '案件No' }, { label: '作業時間', cls: 'c' }, { label: '時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }, { label: '通勤経路' }, { label: '交通費', cls: 'n' }, { label: '宿泊' }, { label: '出張手当', cls: 'n' }],
      r.rows.map(x => [`${fmtMD(x.date)}（${youbi(x.date)}）`, esc(x.genba), esc(x.ankenNo), `${fmtTime(x.from)}〜${fmtTime(x.to)}`, x.hours, x.overtime || '', esc(x.route), x.fare ? x.fare.toLocaleString() : '', esc(x.stay), x.allowance ? x.allowance.toLocaleString() : '']),
      'この月の記録はありません')
    + `<div class="note">合計：出勤 ${r.totals.days}日　${r.totals.hours}時間　時間外 ${r.totals.overtime}時間　交通費 ${r.totals.fare.toLocaleString()}円　宿泊 ${r.totals.stays}回　出張手当 ${r.totals.allowance.toLocaleString()}円</div>`;
  return sheet(h);
}

// ── TODO ──
export function todoHtml(site, todos) {
  const i = site.info, td = today();
  const h = `<h1>課題管理表（TODO）</h1>` + meta([...basic(i), ['更新', `${fmtDate(td)}　${i.tanto || ''}`]]) + `<div style="height:2mm"></div>`
    + table([{ label: 'No.', cls: 'n', w: '9mm' }, { label: '起票日', w: '17mm' }, { label: '場所' }, { label: '分類' }, { label: '起票者' }, { label: '内容' }, { label: '対応者' }, { label: '期限', w: '17mm' }, { label: '対応状況' }, { label: '状態', w: '14mm' }, { label: '完了日', w: '17mm' }, { label: '備考' }],
      todos.map(t => [esc(t.no), fmtMD(t.date), esc(t.place), esc(t.bunrui), esc(t.kihyo), nl2br(t.content), esc(t.tanto),
        `<span class="${isOverdue(t, td) ? 'over' : ''}">${fmtMD(t.due)}</span>`, nl2br(t.joukyo), esc(t.status), fmtMD(t.done), nl2br(t.memo)]), 'TODO はありません');
  return sheet(h);
}

// ── 文書の台帳 ──
export function ledgerHtml(site, group) {
  const i = site.info, docs = site.docs.filter(d => d.group === group);
  const h = `<h1>${esc(DOC_GROUPS[group])} 台帳</h1>` + meta([...basic(i), ['作成日', fmtDate(today())]]) + `<div style="height:2mm"></div>`
    + table([{ label: '番号' }, { label: '種別' }, { label: '名称' }, { label: '版', cls: 'c' }, { label: '日付' }, { label: '改訂の内容' }, { label: '状態' }, { label: '発行日' }, { label: 'ファイル' }],
      docs.map(d => [esc(d.no), esc(d.type), esc(d.title), esc(revLabel(d.cur.rev)), fmtDate(d.cur.date), nl2br(d.cur.note), esc(d.status), fmtDate(d.cur.issued), esc(d.cur.file?.name || (d.tpl ? '（このツールで作成）' : ''))]), '登録された文書はありません');
  return sheet(h);
}

// ── 発行の送付状 ──
export function issueHtml(site, issue) {
  const i = site.info;
  const h = `<h1>図書発行通知書</h1><div class="right">発行番号：${esc(issue.no)}　　発行日：${fmtDate(issue.date)}</div>`
    + `<p style="font-size:12pt;margin:3mm 0">${esc(issue.to)}　御中</p>`
    + `<div class="right">${esc(sekoshaOf(i))}<br>${esc(issue.by || i.tanto)}</div>`
    + `<p>下記の図書を発行しますので、ご査収ください。</p>` + meta([['工事名称', i.koji], ['現場名', i.genba], ['発行の目的', issue.purpose]])
    + `<div style="height:2mm"></div>`
    + table([{ label: 'No.', cls: 'n', w: '9mm' }, { label: '番号' }, { label: '種別' }, { label: '名称' }, { label: '版', cls: 'c' }, { label: 'ファイル' }],
      (issue.items || []).map((x, n) => [n + 1, esc(x.no), esc(x.type), esc(x.title), esc(revLabel(x.rev)), esc(x.fileName)]), '対象の文書はありません')
    + `<h2>備考</h2><div class="box">${nl2br(issue.memo) || '&nbsp;'}</div>`;
  return sheet(h);
}

// ── 施工資料（型から作った文書） ──
export function docHtml(site, doc, rev) {
  const i = site.info, r = rev || doc.cur, tpl = TEMPLATES[doc.tpl], b = r.body || {};
  let h = top(doc.title || tpl?.name || doc.type, [['文書番号', `${doc.no || ''}　　${revLabel(r.rev)}　　${fmtDate(r.date)}`], ...basic(i), ['工期', period(i)], ['作成', `${sekoshaOf(i)}　${r.by || i.tanto || ''}`]]);
  let pend = [];
  const flush = () => { if (pend.length) { h += meta(pend); pend = []; } };
  for (const f of tpl?.fields || []) {
    const v = b[f.k];
    if (f.type === 'table') {
      flush();
      h += `<h2>${esc(f.label)}</h2>` + table(f.cols.map(c => ({ label: c.label })), (v || []).map(row => f.cols.map(c => nl2br(row[c.k]))));
    } else if (f.type === 'area') {
      flush();
      h += `<h2>${esc(f.label)}</h2><div class="box">${nl2br(v) || '&nbsp;'}</div>`;
    } else pend.push([f.label, f.type === 'date' ? fmtDate(v) : v]);
  }
  flush();
  h += `<h2>改訂履歴</h2>` + table([{ label: '版', cls: 'c', w: '16mm' }, { label: '日付', w: '34mm' }, { label: '改訂の内容' }, { label: '担当', w: '28mm' }],
    allRevs(doc).filter(x => x.rev <= r.rev).map(x => [esc(revLabel(x.rev)), fmtDate(x.date), nl2br(x.note), esc(x.by)]));
  return sheet(h);
}

export { siteLabel };
