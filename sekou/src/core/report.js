// 帳票（印刷・PDF 用の HTML）。利用者の文字はすべて esc / nl2br を通す
import { esc, nl2br, fmtDate, fmtMD, fmtYM, fmtTime, youbi, today, num } from './util.js';
import { INFO_FIELDS, EQUIP_COLS, DOC_GROUPS, siteLabel } from './model.js';
import { scheduleDays, scheduleSpan, slotsPerDay, barRange, kubunList } from './schedule.js';
import { dailyTotals, workerHours, monthlyReport, alMonthly } from './daily.js';
import { isOverdue } from './todo.js';
import { allRevs, revLabel } from './docs.js';
import { TEMPLATES } from './templates.js';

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
.rp .gantt { table-layout: fixed; font-size: 8.5pt; }
.rp .gantt th, .rp .gantt td { padding: .4mm .6mm; overflow: hidden; }
.rp .gantt .slot { padding: 0; }
.rp .gantt .gbar { background: #4472c4; }
.rp .gantt .kubun td { background: #fff2cc; font-weight: 700; }
.rp .gantt .hol { background: #eee; }
.rp .gantt th.day { text-align: center; font-size: 8pt; }
.rp .gantt th.hr { text-align: center; font-size: 7pt; font-weight: 400; padding: 0; }
.rp .gantt td.name { white-space: normal; }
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
export function ganttTable(s) {
  const days = scheduleDays(s);
  if (!days.length) return '<div class="box c">作業に開始日を入れると、ここに工程（ガント）が出ます。</div>';
  const spd = slotsPerDay(s), hour = s.unit === 'hour';
  const total = days.length * spd;
  const cols = `<colgroup><col style="width:22%"><col style="width:${hour ? 8 : 6}%"><col style="width:${hour ? 8 : 6}%">${'<col>'.repeat(total)}</colgroup>`;
  let head;
  if (hour) {
    head = `<tr><th rowspan="2">作業内容</th><th rowspan="2">開始</th><th rowspan="2">終了</th>${days.map((d, n) => `<th class="day" colspan="${spd}">${n + 1}日目　${fmtMD(d)}（${youbi(d)}）</th>`).join('')}</tr>`
      + `<tr>${days.map(() => Array.from({ length: spd }, (_, k) => `<th class="hr">${s.hourFrom + k}</th>`).join('')).join('')}</tr>`;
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
  const days = scheduleDays(s);
  const sp = scheduleSpan(s);
  const span = sp ? `${fmtDate(sp.from)} 〜 ${fmtDate(sp.to)}` : period(i);
  let h = `<h1>工程表</h1>` + meta([['御客様名称', i.kyaku], ['工事名・作業名', [i.koji, s.name !== '工程表' ? s.name : ''].filter(Boolean).join('　')], ['工事期間', span],
    ['作成日／最終更新日', `${fmtDate(s.created)}　／　${fmtDate(s.updated)}${i.tanto ? `　　作成者：${i.tanto}` : ''}`]]);
  h += `<div style="height:2mm"></div>` + ganttTable(s);
  h += `<h2>＜備考欄＞</h2><div class="box">${(s.notes || []).filter(n => String(n).trim()).map(n => `・${esc(n)}`).join('<br>') || '&nbsp;'}</div>`;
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
  const h = top('作業報告書', [['発行日', `${fmtDate(d.date)}${d.date ? `（${youbi(d.date)}）` : ''}　天気：${d.weather || ''}`], ['顧客', i.kyaku], ['設備名称', d.setsubi || [i.maker, i.kata].filter(Boolean).join(' ')], ['内容', d.naiyo || i.koji], ['作成', i.tanto]], ['ご確認', '作成'])
    + `<h2>本日の人員</h2>` + table([{ label: '会社' }, { label: '人数', cls: 'n' }, { label: '作業者' }],
      Object.entries(t.byCompany).map(([c, n]) => [esc(c), n, esc((d.workers || []).filter(w => (String(w.company || '').trim() || '（会社名なし）') === c).map(w => w.name).filter(Boolean).join('、'))]))
    + `<div class="note">計 ${t.people}人</div>`
    + `<h2>本日の作業内容</h2><div class="box">${nl2br(d.work) || '&nbsp;'}</div>`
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
    + `<div class="right">株式会社APT<br>${esc(issue.by || i.tanto)}</div>`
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
  let h = top(doc.title || tpl?.name || doc.type, [['文書番号', `${doc.no || ''}　　${revLabel(r.rev)}　　${fmtDate(r.date)}`], ...basic(i), ['工期', period(i)], ['作成', `株式会社APT　${r.by || i.tanto || ''}`]]);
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
