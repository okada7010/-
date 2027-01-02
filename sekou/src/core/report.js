// 帳票（印刷・PDF 用の HTML）。利用者の文字はすべて esc / nl2br を通す
import { esc, nl2br, fmtDate, fmtMD, fmtYM, fmtTime, youbi, today, num } from './util.js';
import { INFO_FIELDS, EQUIP_COLS, KEIKA_COLS, DOC_GROUPS, siteLabel, sekoshaOf } from './model.js';
import { scheduleDays, scheduleSpan, slotsPerDay, barRange, kubunList, crewNote, baseDate, isMilestone, planDays, taskStatus, actualRange, dayKind, dayName, planPeople, scheduleKpi, validDate } from './schedule.js';
import { dayDiff } from './util.js';
import { dailyTotals, workerHours, monthlyReport, skyMark } from './daily.js';
import { isOverdue } from './todo.js';
import { allRevs, revLabel, issueGroup } from './docs.js';
import { TEMPLATES } from './templates.js';
import { crewWithDaily, dailyAllProgress } from './link.js';
import { FORMS_CSS, shijiHtml, kyHtml } from './forms.js';
import { meisaiHtml } from './meisai.js';
import { isTaisei, taiseiHtml } from './taisei.js';
import { GRID_CSS } from './grid.js';
import { HOUKOKU_CSS, houkokuHtml, zenWidth } from './houkoku.js';
import { SEAL_CSS, stampCells } from './seal.js';
import { ALBUM_CSS } from './album.js';
import { keepWhole, termParts } from './nobreak.js';

export const PRINT_CSS = `
.rp { font: 9.5pt/1.45 "Meiryo UI", "Meiryo", "Yu Gothic UI", "Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif; color: #000; background: #fff; }
/* 折り返し：語の途中（日付・数・英字）では切らない。行の頭に「、。）」などを置かない。欄より長い英数字だけ、やむをえず途中で折る */
.rp { line-break: strict; overflow-wrap: break-word; word-break: normal; }
/* 日本語は、文節の切れ目（「搬入ルートの／養生と／立入禁止の」）で折り返す。Chrome・Edge で効く（ほかのブラウザでは、上の決まりのまま） */
@supports (word-break: auto-phrase) { .rp { word-break: auto-phrase; } }
/* ひとまとまり（日付・時刻・数量・番号）：入りきらなければ、まとまりごと次の行へ。欄の幅より長いときだけ、中で折り返す */
.rp nobr { display: inline-block; width: max-content; max-width: 100%; white-space: inherit; }
/* 日付・期間（fitTables）：いつも1行。.dt2 は、字を小さくしても入らない期間（「〜」のあとで分ける） */
.rp nobr.dt, .rp nobr.dt2 span { white-space: nowrap; } .rp nobr.dt2 { white-space: normal; } .rp nobr.dt2 span { display: inline-block; max-width: 100%; } .rp nobr.dtx { white-space: inherit; }
/* 紙の幅からはみ出す表だけ（fitTables） */
.rp table.w1 td { overflow-wrap: anywhere; word-break: normal; } .rp table.w2 nobr:not(.dt) { display: inline; } .rp table.w3 { table-layout: fixed; } .rp table.w3 th { white-space: normal; overflow-wrap: anywhere; }
.rp, .rp * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rp .sheet { padding: .3mm .5mm; break-after: page; }
.rp .sheet:last-child { break-after: auto; }
.rp table { border-collapse: collapse; width: 100%; }
/* 印刷：ひとまとまり（表の1行・1つの欄・写真・作業指示書の1枠）の途中で、ページを分けない（1ページより長いまとまりだけ、行の境目で分ける） */
.rp tr { break-inside: avoid; }
/* 工程表（1日刻み）・作業報告書のほかは、社内の作業指示書の様式にそろえる：黒の罫線、見出しはうすい灰色、色の帯は使わない */
.rp th, .rp td { border: 1px solid #000; padding: .9mm 1.6mm; vertical-align: top; text-align: left; }
.rp th { background: #e7e6e6; font-weight: 400; font-size: 9pt; white-space: nowrap; text-align: center; vertical-align: middle; }
.rp td.n, .rp th.n { text-align: right; white-space: nowrap; }
.rp td.c, .rp th.c { text-align: center; }
.rp td.none { text-align: center; }
.rp tr.blank td { height: 7mm; }
.rp tr.tot td { font-weight: 700; }
/* 日報の「工程の進捗」：完了した作業は緑の字、それ以外は黒の字 */
.rp table.prog tr.done td { color: #2e7d32; }
/* 日報の写真：2枚ずつ横に並べる */
.rp .ph { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; padding: 2mm; }
.rp .ph figure { margin: 0; border: 1px solid #000; break-inside: avoid; }
.rp .ph img, .rp .ph .noimg { display: block; width: 100%; height: 57mm; object-fit: contain; background: #fff; }
.rp .ph .noimg { display: flex; align-items: center; justify-content: center; color: #595959; font-size: 8.5pt; }
.rp .ph figcaption { border-top: 1px solid #000; padding: .8mm 1.6mm; font-size: 8.5pt; }
.rp .sb > .sub { padding: .8mm 2.2mm; font-size: 9pt; border-bottom: 1px solid #000; }
.rp .sb > .sub + table { border-style: hidden; } .rp .sb > table + .sub { border-top: 1px solid #000; }
/* 一覧の帳票（TODO・台帳・現場用日報など） */
.rp table.list { margin-top: 2.5mm; }
.rp table.list thead { display: table-header-group; }
.rp table.list tr { break-inside: avoid; }
.rp table.list td, .rp table.kv td { vertical-align: middle; }
/* 題・項目・押印欄：作業指示書と同じ並び（題はまん中、左に項目、右に会社名と押印欄） */
.rp .doc .gf-title { background: none; color: #000; text-align: center; font-size: 15pt; font-weight: 700; letter-spacing: .06em; line-height: 1.2; padding: 0; margin-bottom: 2mm; }
.rp .doc .iss { margin-bottom: 0; }
.rp .doc .gf-title.sp { letter-spacing: .5em; text-indent: .5em; }
.rp .doc .gf-top { gap: 6mm; margin-bottom: 2.5mm; }   /* 左の項目と右の押印欄は、上も下もそろえる */
.rp .doc .gf-meta { flex: 1; }
.rp .doc .gf-meta td { color: #000; font-weight: 400; font-size: 9.5pt; }
.rp .doc .gf-meta th, .rp .doc .gf-meta td { border-color: #000; height: 6.5mm; padding: .5mm 1.6mm; }
.rp .doc .gf-meta th.lab { background: #e7e6e6; color: #000; font-weight: 400; font-size: 9pt; white-space: normal; }
.rp .doc .gf-meta th.lab.j, .rp .sl.j span { text-align: justify; text-align-last: justify; text-justify: inter-character; }
.rp .doc .gf-meta th.lab.j { padding: .5mm 2mm; }
.rp .doc .gf-stamp th, .rp .doc .gf-stamp td { border-color: #000; }
.rp .doc .gf-stamp th { background: #e7e6e6; font-weight: 400; font-size: 8.5pt; padding: 0 1mm; height: 6.5mm; }   /* 左の項目の1段めと同じ高さ */
.rp .doc .gf-stamp td { width: 17mm; height: 100%; }   /* 残りの高さは、全部この段に */
.rp .doc .gf-stamp tr:first-child { height: 6.5mm; }
/* 欄（左に欄の名前、右に中身）。帳票の上から下まで、名前の列がそろう */
.rp .fm { margin-top: 2mm; }
.rp .sec { display: grid; grid-template-columns: 25mm minmax(0, 1fr); border: 1px solid #000; margin-top: -1px; }
.rp .sl { background: #e7e6e6; font-size: 9pt; line-height: 1.3; padding: 1.2mm 1.8mm; display: flex; align-items: center; justify-content: center; text-align: center; }
.rp .sl span { display: block; width: 100%; }
.rp .sl.tall { align-items: flex-start; padding-top: 2mm; }
.rp .sec { break-inside: avoid; }
.rp .sb { border-left: 1px solid #000; min-width: 0; }
.rp .sb > .tx { padding: 1.4mm 2.2mm; min-height: 12mm; }
.rp .sb > table { border-style: hidden; }
.rp .sb > .sum { padding: .8mm 2.2mm; border-top: 1px solid #000; font-weight: 700; }
/* 章立ての文書（施工要領書など）：章の名前は太字の見出しだけ。文は枠で囲まない（Word で書いた文書と同じ）。表だけ罫線を引く */
.rp .fm.top { margin-top: 4mm; }
.rp .fm.top .sec { display: block; border: none; margin-top: 4mm; padding-top: 0; }
.rp .fm.top .sec::before { display: none; }
.rp .fm.top .sl { display: block; background: none; text-align: left; font-size: 10.5pt; font-weight: 700; padding: 0 0 1mm; break-after: avoid; }
.rp .fm.top .sl.j span { text-align: left; text-align-last: auto; }
.rp .fm.top .sb { border-left: none; }
.rp .fm.top .sb > .tx { padding: 0 0 0 4mm; min-height: 0; }
.rp .fm.top .sb > .tx.e { min-height: 7mm; }
.rp .fm.top .sb > table td { vertical-align: middle; }
.rp .fm.top .sb > table { border: none; }
.rp table.kv { margin-top: 2mm; }
.rp table.kv th { width: 34mm; text-align: left; white-space: normal; }
.rp .sb > table.kv { margin-top: 0; }
/* 送付状：右上に番号と日付、左に宛先、右に発行者、まん中に題、「記」 */
.rp .lt-no { text-align: right; line-height: 1.5; }
.rp .lt-to { margin-top: 4mm; font-size: 12pt; }
.rp .lt-from { margin-top: 3mm; text-align: right; line-height: 1.6; }
.rp .lt-title { margin: 9mm 0 7mm; text-align: center; font-size: 15pt; font-weight: 700; letter-spacing: .2em; }
.rp .lt-ki { margin: 5mm 0 3mm; text-align: center; }
.rp .lt-end { margin-top: 3mm; text-align: right; }
.rp .lead { margin: 0; }
.rp .box { border: 1px solid #000; padding: 1.5mm 2mm; min-height: 9mm; }
.rp .note { font-size: 8.5pt; color: #333; margin-top: 2mm; }
.rp .legend + .note, .rp .note + .note { margin-top: 1mm; font-size: 8pt; }
.rp .gantt { table-layout: fixed; font-size: 8.5pt; }
.rp .gantt th, .rp .gantt td { padding: .4mm .6mm; overflow: hidden; }
.rp .gantt .slot { padding: 0; }
.rp .gantt { margin-top: 2mm; }
.rp .gantt .gbar { background: #5b9bd5; }
.rp .gantt .kubun td { font-weight: 700; }
.rp .gantt .hol { background: #e7e6e6; }
.rp .gantt th.day { text-align: center; font-size: 8pt; }
.rp .gantt th.hr { text-align: center; font-size: 7pt; padding: 0; }
.rp .gantt td.slot { border-color: #d9d9d9; }
.rp .gantt.gd { margin-top: 0; }
.rp .gantt th.hr.tight { font-size: 5.2pt; letter-spacing: -.3pt; white-space: nowrap; }
.rp .gantt th.day { line-height: 1.25; }
.rp .gantt td.name { white-space: normal; }
.rp .gantt.gd { font-size: 6.5pt; }
.rp .gantt.gd th, .rp .gantt.gd td { padding: 0 .3mm; line-height: 1.12; vertical-align: middle; }
.rp .gantt.gd td.c, .rp .gantt.gd td.yj, .rp .gantt.gd td.st { white-space: nowrap; padding: 0; }
.rp .gantt.gd td.in, .rp .gantt.gd td.name { padding: 0 .8mm; }
.rp .gantt.gd th { background: #1f3864; color: #fff; font-weight: 700; text-align: center; white-space: normal; }
.rp .gantt.gd th small { font-size: .72em; white-space: nowrap; }   /* 「(人/」「日)」に割らない */
.rp .gantt.gd th.mon { text-align: left; white-space: nowrap; overflow: hidden; }
.rp .gantt.gd th.mon .mshort { display: block; overflow: hidden; white-space: nowrap; font-size: 5.2pt; letter-spacing: -.25pt; }
.rp .gantt.gd th.gsat { background: #6fa8dc; }
.rp .gantt.gd th.goff { background: #e06666; }
.rp .gantt.gd th.gbase { background: #c00000; font-weight: 700; }
.rp .gantt.gd th.hr { font-size: 5.2pt; padding: 0; letter-spacing: -.25pt; white-space: nowrap; overflow: hidden; }
.rp .gantt.gd thead { display: table-header-group; }
.rp .gantt.gd tr { break-inside: avoid; }
.rp .gantt.gd td.slot { height: 2.75mm; text-align: center; font-size: 6pt; line-height: 1; color: #7030a0; overflow: visible; white-space: nowrap; padding: 0; }
/* 行の高さは、1ページに入るいちばん高いものにする（r3 → roomy → mid → 何もなし。fitRows）。字と罫線のあいだを空けるため */
.rp .gf.mid .gantt.gd { font-size: 7pt; }
.rp .gf.mid .gantt.gd td.slot { height: 3.5mm; }
.rp .gf.roomy .gantt.gd { font-size: 7.5pt; }
.rp .gf .gantt.gd.dense { font-size: 6.5pt; }
.rp .gf.roomy .gantt.gd td.slot { height: 4.1mm; font-size: 7pt; }
.rp .gf.roomy.r3 .gantt.gd td.slot { height: 5mm; }
.rp .gf.roomy .gantt.gd tr.sum td { height: 4.4mm; font-size: 6.5pt; }
.rp .gf.roomy .gantt.gd tr.sum td.lab { font-size: 7pt; }
.rp .gf.roomy .gantt.gd th.hr { font-size: 6.5pt; }
/* 日数が多いとき：90日を超えたら日付の字を小さく、110日を超えたら 1・5・10・15・20・25 日だけ出す（字が重なって読めないため） */
.rp .gf .gantt.gd.d90 th.hr { font-size: 5.2pt; }
.rp .gf .gantt.gd.d110 th.hr { font-size: 6pt; letter-spacing: 0; overflow: visible; border-left-color: transparent; border-right-color: transparent; }
.rp .gf .gantt.gd.d180 td.slot, .rp .gf .gantt.gd.d180 tr.sum td:not(.lab) { border-left: 0; border-right: 0; }
.rp .gf .gantt.gd.d180 tr.sum td:not(.lab) { font-size: 0; }   /* 1日の幅が 1mm もないので、人数・天候の字は出さない（Excel には出る） */   /* 180日を超えたら、縦のます目も消す（線で棒が隠れるため） */
.rp .gantt.gd.d110 th.hr i { display: block; margin: 0 -3mm; font-style: normal; }
.rp .gantt.gd td.gsat, .rp .gantt.gd td.goff { background: #e7e6e6; }
.rp .gantt.gd td.gbase { background: #fce4e4; }
.rp .gantt.gd td.gplan { background: #9dc3e6; }
.rp .gantt.gd td.gact { background: #548235; }
.rp .gantt.gd td.glate { background: #f4b183; }
.rp .gantt.gd td.yj { text-align: center; color: #555; font-size: .92em; }
.rp .gantt.gd tr.sum td { text-align: center; font-size: 5pt; padding: 0; white-space: nowrap; letter-spacing: -.3pt; overflow: hidden; height: 3.3mm; }
.rp .gantt.gd tr.sum td.lab { text-align: right; background: #44546a; color: #fff; font-weight: 700; padding-right: 1mm; font-size: 6pt; letter-spacing: 0; }
.rp .gantt.gd .st { text-align: center; font-weight: 700; }
.rp .gantt.gd .st-done { color: #548235; background: #e2efda; }
.rp .gantt.gd .st-late { color: #c00000; background: #fce4e4; }
.rp .gantt.gd .st-run { color: #2e75b6; background: #ddebf7; }
.rp .gantt.gd .st-yet { color: #7f7f7f; background: #ededed; }
.rp .gf, .rp .gantt.gd, .rp .kpi, .rp .legend { font-family: "Meiryo UI", "Meiryo", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", sans-serif; }
.rp .iss { text-align: right; font-size: 8.5pt; line-height: 1.3; margin-bottom: 1mm; overflow-wrap: anywhere; }
.rp .iss span { display: inline-block; max-width: 100%; }   /* 入るかぎり、日付・会社名の途中では折らない */
.rp .gf-top { display: flex; align-items: stretch; gap: 2mm; margin-bottom: 1.5mm; }
.rp .gf-left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.rp .gf-title { background: #1f3864; color: #fff; font-weight: 700; font-size: 14pt; line-height: 1.3; padding: 1mm 2.5mm; }
.rp .gf-meta { table-layout: fixed; flex: 1; }
.rp .gf-meta th, .rp .gf-meta td { border-color: #000; vertical-align: middle; padding: .5mm 1.5mm; height: 5mm; line-height: 1.2; }
.rp .gf-meta th.lab { background: #44546a; color: #fff; font-weight: 700; font-size: 7.5pt; text-align: center; padding: .5mm .5mm; }
.rp .gf-meta td { color: #000; font-weight: 700; font-size: 8.5pt; }
.rp .gf-meta td.v3 { font-weight: 400; }
.rp .gf-stamp { border-collapse: collapse; width: auto; }
.rp .gf-stamp th, .rp .gf-stamp td { border-color: #000; }
.rp .gf-stamp th { background: #f2f2f2; color: #000; font-weight: 700; font-size: 7.5pt; text-align: center; padding: .6mm 1mm; height: 5mm; }
.rp .gf-stamp td { width: 14mm; }
.rp .gf .note { font-size: 7.5pt; color: #000; margin-top: 1mm; }
.rp .gf .note.rem { font-size: 8.5pt; color: #000; margin-top: 2.5mm; line-height: 1.45; }
.rp .gf .note.rem .two { columns: 2; column-gap: 6mm; } .rp .gf .note.rem .two > div { break-inside: avoid; }
.rp .gantt.gd th, .rp .gantt.gd td { border-color: #000; }
.rp .gantt.gd th.hr { background: #2e75b6; font-weight: 400; }
/* 工程表（1日刻み）の字は黒（色を残すのは、予定・実績・状態の欄、進み具合の数字、検査・立会の ◆）。罫線も黒：外枠・見出しの下・日付の列との境は太く、表の中は細く。日付の列のます目だけ、棒が見やすいように薄い灰 */
.rp .gf .gf-title { border: 2px solid #000; border-bottom: 0; }
.rp .gf .gf-meta, .rp .gf .gf-stamp, .rp .gantt.gd { border: 2px solid #000; }
.rp .gantt.gd thead tr:last-child th, .rp .gantt.gd thead th[rowspan] { border-bottom: 2px solid #000; }
.rp .gantt.gd tr.sum:nth-last-child(3) td { border-top: 2px solid #000; }
.rp .gantt.gd td.st { border-right: 2px solid #000; }
.rp .gantt.gd td.slot { border-left-color: #bfbfbf; border-right-color: #bfbfbf; border-bottom-color: #bfbfbf; }
.rp .gantt.gd tr.act td.slot { border-top-color: #bfbfbf; border-bottom-color: #000; }
/* 上の辺は別に描く（4辺が同じ枠は、PDF で太さがそろわないため） */
.rp .kpi > div { position: relative; border: 1px solid #000; border-top-width: 0; padding-top: 1px; }
.rp .kpi > div::before { content: ''; position: absolute; left: -1px; right: -1px; top: 0; border-top: 1px solid #000; }
.rp .kpi > div > span { border-bottom: 1px solid #000; }
.rp .gf .legend i { border-color: #000; } .rp .gf .legend i::before { border-top-color: #000; }
.rp .gantt.gd td.kb { white-space: normal; }
.rp .gantt.gd td.ms { font-weight: 700; }
.rp .gantt.gd td.yp { color: #2e75b6; }
.rp .gantt.gd td.ya { color: #548235; }
.rp .gantt.gd tr.sum td.pp { font-weight: 700; }
.rp .gantt.gd tr.sum td.w-sun, .rp .gantt.gd tr.sum td.w-rain { font-weight: 700; }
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
/* 4辺とも同じ罫線の枠は、上の1辺だけ別に描く。
   4辺が同じだと、PDF の中で「線」として描かれ、表の罫線（塗りの長方形）と太さ・濃さがそろわない（PDF を見る倍率によって、枠だけ太くぼやける）。
   上の辺を ::before にすると、全部の罫線が「塗りの長方形」になり、どの倍率でも同じ太さで出る。位置と大きさは、4辺の罫線のときと同じ */
.rp .sec, .rp .ph figure, .rp .box, .rp .legend i { border-top-width: 0; padding-top: 1px; position: relative; }
.rp .box { padding-top: calc(1.5mm + 1px); }
.rp .sec::before, .rp .ph figure::before, .rp .box::before, .rp .legend i::before { content: ''; position: absolute; left: -1px; right: -1px; top: 0; border-top: 1px solid #000; }
.rp .legend i::before { border-top-color: #999; }
.rp .over { color: #c00; font-weight: 700; }
.rp .right { text-align: right; }
` + FORMS_CSS + HOUKOKU_CSS + GRID_CSS + SEAL_CSS + ALBUM_CSS;

// 題・項目・押印欄（社内の作業指示書と同じ並び）。pairs：[名前, 値, 'wide'（1行を使う）]。right：会社名の左に出す文字（日付など）。co：会社名（施工者）。どちらも紙の右上に出す（工程表と同じ）
const jl = k => (String(k).length <= 5 && !/[（(／/]/.test(k) ? ' j' : ''); // 短い名前は、欄の幅に均等に割り付ける
// w：項目の列の幅（mm）。下の表の列の境目にそろえると、Excel の列が細かく分かれない
// by：作成者の名前。押印欄の右端の欄に、作成者の印を入れる
const iss = a => { const v = a.filter(Boolean); return v.length ? `<div class="iss">${v.map(x => `<span>${esc(x)}</span>`).join('　　')}</div>` : ''; };   // 紙の右上の1行
function head(title, pairs, { stamps = ['承認', '確認', '作成'], right = '', cols = 2, by = '', st = null, co = '', w = [26] } = {}) {
  const rows = []; let cur = [];
  for (const p of pairs) {
    if (p[2] === 'wide') { if (cur.length) { rows.push(cur); cur = []; } rows.push([p]); } else { cur.push(p); if (cur.length === cols) { rows.push(cur); cur = []; } }
  }
  if (cur.length) rows.push(cur);
  const tr = r => `<tr>${r.map((p, n) => `<th class="lab${jl(p[0])}">${esc(p[0])}</th><td${n === r.length - 1 && r.length < cols ? ` colspan="${(cols - r.length) * 2 + 1}"` : ''}>${nl2br(p[1])}</td>`).join('')}</tr>`;
  return `<div class="doc">${iss([right, co])}<div class="gf-title${title.length <= 6 ? ' sp' : ''}">${esc(title)}</div>` + (!rows.length && !stamps ? '' : '<div class="gf-top"><div class="gf-left">'
    + (rows.length ? `<table class="gf-meta"><colgroup>${[...Array(cols * 2)].map((_, n) => { const x = w[n] || (n % 2 ? 0 : 23); return x ? `<col style="width:${x}mm">` : '<col>'; }).join('')}</colgroup>${rows.map(tr).join('')}</table>` : '') + '</div>'
    + (stamps ? `<table class="gf-stamp"><tr>${stamps.map(l => `<th>${esc(l)}</th>`).join('')}</tr><tr>${stampCells(stamps, by, st)}</tr></table>` : '') + '</div>') + '</div>';
}

// cols: [{label, cls, w}]　rows: 文字の配列（HTML 済み）　empty：行が無いときの文字（無ければ、空の行を1つ出す）　foot：最後に足す行（HTML）
function table(cols, rows, empty = '', { cls = '', foot = '', rowCls = null } = {}) {
  const head = `<tr>${cols.map(c => `<th class="${c.cls || ''}"${c.w ? ` style="width:${c.w}"` : ''}>${esc(c.label)}</th>`).join('')}</tr>`;
  const body = rows.length ? rows.map((r, n) => `<tr${rowCls && rowCls(n) ? ` class="${rowCls(n)}"` : ''}>${r.map((v, i) => `<td class="${cols[i].cls || ''}">${v}</td>`).join('')}</tr>`).join('')
    : empty ? `<tr><td colspan="${cols.length}" class="none">${esc(empty)}</td></tr>` : `<tr class="blank">${cols.map(() => '<td></td>').join('')}</tr>`;
  return `<table${cls ? ` class="${cls}"` : ''}><thead>${head}</thead><tbody>${body}${foot}</tbody></table>`;
}
const list = (cols, rows, empty, foot) => table(cols, rows, empty, { cls: 'list', foot: foot ? `<tr class="tot"><td colspan="${cols.length}">${foot}</td></tr>` : '' });
const kv = pairs => `<table class="kv">${pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${nl2br(v)}</td></tr>`).join('')}</table>`;
// 欄：左に名前、右に中身（文・表）
// 行の多い表（ページをまたぐことがある）は、名前を上に寄せる
const sec = (label, body) => `<div class="sec"><div class="sl${jl(label)}${(body.match(/<tr/g) || []).length > 14 ? ' tall' : ''}"><span>${esc(label)}</span></div><div class="sb">${body}</div></div>`;
// 「1日目」と「10日目」がまざるときは、1けたの頭に数字1字ぶんの空きを入れて、日付の頭をそろえる（Excel でも同じになるように、文字で入れる）
const dayPad = h => (/(^|<br>)\d\d日目/.test(h) ? h.replace(/(^|<br>)(\d日目)/g, '$1\u2007$2') : h);
const tx = v => (String(v ?? '').trim() ? `<div class="tx">${dayPad(nl2br(v))}</div>` : '<div class="tx e">&nbsp;</div>');
const nobr = v => (!/\n/.test(v ?? '') && zenWidth(v ?? '') <= 8 ? `<nobr>${esc(v)}</nobr>` : nl2br(v));   // 氏名などの短い言葉は、途中で折り返さない
// 型の文書の表：列の幅は、画面の表の割合。番号・数量などの短い列は、まん中。氏名などの短い言葉は、途中で折り返さない
function docTable(cols, rows) {
  const sum = cols.reduce((n, c) => n + (c.w || 120), 0);
  const cell = (c, v) => (c.type !== 'area' ? nobr(v) : nl2br(v));
  return table(cols.map(c => ({ label: paperLabel(c.label), cls: c.w <= 86 ? 'c' : '', w: `${(c.w || 120) / sum * 100}%`.replace(/(\.\d)\d*%/, '$1%') })), rows.map(r => cols.map(c => cell(c, r[c.k]))));
}
const form = (html, cls = '') => `<div class="fm${cls ? ` ${cls}` : ''}">${html}</div>`;

const period = i => [fmtDate(i.from), fmtDate(i.to)].filter(Boolean).join(' 〜 ');
const sheet = html => keepWhole(`<div class="rp" lang="ja"><div class="sheet">${html}</div></div>`);
const basic = i => [['客先名称', i.kyaku], ['工事名称', i.koji], ['現場名', i.genba]];
const dayW = d => (d ? `${fmtDate(d)}（${youbi(d)}）` : '');

// ── 現場情報 ──
export function infoHtml(site) {
  const i = site.info;
  const groups = [...new Set(INFO_FIELDS.map(f => f.group))];
  let h = head('現場情報', [], { stamps: false, right: fmtDate(today()), co: sekoshaOf(i) }), b = '';
  for (const g of groups) {
    b += sec(g, kv(INFO_FIELDS.filter(f => f.group === g).map(f => [f.label, f.type === 'date' ? fmtDate(i[f.k]) : f.k === 'sekosha' ? sekoshaOf(i) : i[f.k]])));
    if (g === '設備') b += sec('設備概要', table(EQUIP_COLS.map(c => ({ label: c.label, cls: c.k === 'qty' || c.k === 'goki' ? 'c' : '' })), (i.equip || []).map(e => EQUIP_COLS.map(c => nl2br(e[c.k])))));
  }
  if (i.keika?.length) b += sec('これまでの経過', table(KEIKA_COLS.map(c => ({ label: c.label, cls: c.k === 'date' ? 'c' : '' })), i.keika.map(x => [esc(fmtDate(x.date)), nl2br(x.text), nl2br(x.src)])));
  return sheet(h + form(b));
}

// ── 工程表 ──
const pct = v => `${Math.round(v * 100)}%`;
const ST_CLASS = { 完了: 'st-done', 遅延: 'st-late', 進行中: 'st-run', 未着手: 'st-yet' };

// 1日刻みの工程表：予定・実績の2段のガントチャート（区分・担当・人員・進捗率・状態、休みの日、基準日、人員・天候）
// site：渡すと、日報の人数・天気を「実績人員・天候」に足す
function ganttDayTable(s, days, site = null) {
  const base = baseDate(s);
  const kinds = days.map(d => dayKind(s, d));
  const kc = c => `${kinds[c] === 'off' ? ' goff' : kinds[c] === 'sat' ? ' gsat' : ''}${days[c] === base ? ' gbase' : ''}`;
  // 左の項目の幅（%）：日付・進捗率・状態の字と、罫線とのあいだを空ける。日数が多いときは、日付の列に幅を回して、字を少し小さくする（dense）
  const k = days.length <= 45 ? 1 : days.length <= 60 ? 0.9 : 0.8;
  const far = days.length > 110;
  const FIX = [['No', 2.1], ['区分', 5.6], ['作業内容', 11.5], ['協力会社<br>・担当', 7.2], ['人員<br><small>(人/日)</small>', 3.6], ['予/実', 3.3], ['開始', 3.7], ['終了', 3.7], ['日数', 2.7], ['進捗率', 4], ['状態', 3.9]].map(f => [f[0], +(f[1] * k).toFixed(2)]);
  const cols = `<colgroup>${FIX.map(f => `<col style="width:${f[1]}%">`).join('')}${'<col>'.repeat(days.length)}</colgroup>`;
  const months = [];
  for (const d of days) { const m = d.slice(0, 7); if (months.length && months[months.length - 1].m === m) months[months.length - 1].n++; else months.push({ m, n: 1 }); }
  const head = `<tr>${FIX.map(f => `<th rowspan="3">${f[0]}</th>`).join('')}${months.map((m, n) => `<th class="mon${n ? ' m1' : ''}" colspan="${m.n}">${m.n >= 3 ? `${+m.m.slice(5)}月` : `<span class="mshort">${+m.m.slice(5)}</span>`}</th>`).join('')}</tr>`
    + `<tr>${days.map((d, c) => `<th class="hr${kc(c)}"${dayName(s, d) ? ` title="${esc(dayName(s, d))}"` : ''}>${far ? (/-(01|05|10|15|20|25)$/.test(d) ? `<i>${+d.slice(8)}</i>` : '') : +d.slice(8)}</th>`).join('')}</tr>`
    + `<tr>${days.map((d, c) => `<th class="hr${kc(c)}">${far ? '' : youbi(d)}</th>`).join('')}</tr>`;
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
  const crew = new Map((site ? crewWithDaily(site, s) : (s.crew || [])).map(c => [c.date, c]));
  const sum = (label, f, cls = () => '', st = () => '') => `<tr class="sum"><td class="lab" colspan="${FIX.length}">${label}</td>${days.map((d, c) => `<td class="${`${kc(c)} ${cls(d)}`.trim()}"${st(d)}>${f(d)}</td>`).join('')}</tr>`;
  const pp = days.map(d => planPeople(s, d) || 0), ppMax = Math.max(0, ...pp);
  const tint = v => { const r = v / ppMax, m = (a, b) => Math.round(a + (b - a) * r); return ` style="background:rgb(${m(255, 248)},${m(255, 203)},${m(255, 173)})"`; }; // 白 → F8CBAD
  const wcls = { 晴: 'in w-sun', 雨: 'in w-rain' };
  body += sum('予定人員（人）※工程から自動集計', d => planPeople(s, d) || '', () => 'pp', d => { const v = pp[days.indexOf(d)]; return v > 0 ? tint(v) : ''; })
    + sum('実績人員（人）※出面を入力', d => esc(crew.get(d)?.people ?? ''), () => 'in')
    + sum('天候（晴・曇・雨・雪）', d => esc(skyMark(crew.get(d)?.weather)), d => wcls[skyMark(crew.get(d)?.weather)] || 'in');
  return `<table class="gantt gd${k < 1 ? ' dense' : ''}${far ? ` d110${days.length > 180 ? ' d180' : ''}` : days.length > 90 ? ' d90' : ''}">${cols}<thead>${head}</thead><tbody>${body}</tbody></table>`;
}

// 表を、紙の幅に収める：文節で切れない長い語が並ぶと、表が紙の幅より広がり、右の列が切れる（PDF・Excel）。
//   はみ出している表だけ、語の途中でも折り返す（w1）→ ひとまとまり（日付・番号）も折り返す（w2）→ 列の幅を決め打ちにする（w3）の順に、収まるまで強める
export function fitTables(root) {
  const days = [...root.querySelectorAll('.rp nobr')].filter(e => !e.firstElementChild && termParts(e.textContent));
  for (const e of days) e.classList.add('dt');
  for (const t of root.querySelectorAll('.rp table')) {
    if (t.closest('.gf') || t.parentElement.closest('table')) continue;
    for (const k of ['w1', 'w2', 'w3']) { if (t.offsetWidth <= t.parentElement.clientWidth + 1) break; t.classList.add(k); }
  }
  fitDays(days);
}

// 日付・期間が欄より長いときは、字を小さくして1行に収める。期間が、文の中で 0.7 倍・期間だけの欄で 0.55 倍より小さくなるなら、「〜」のあとで分ける
const DAY_MIN = 0.55;
function fitDays(els) {
  // 先に全部測ってから、直す（1つずつ直しながら測ると遅い）。測る幅は 1/100 倍の切り捨てで、印刷の誤差のぶんを残す
  const ratio = e => { const r = document.createRange(); r.selectNodeContents(e); const need = r.getBoundingClientRect().width, room = e.getBoundingClientRect().width; return need > room + 0.3 ? Math.floor(room / need * 100 - 1) / 100 : 1; };
  const small = (e, k) => { if (k < DAY_MIN) e.classList.add('dtx'); if (k < 1) e.style.fontSize = `${Math.max(DAY_MIN, k) * 100}%`; };
  const cut = [];
  for (const [e, k] of els.map(x => [x, ratio(x)])) {
    if (k >= 1) continue;
    const parts = termParts(e.textContent), only = e.parentElement.textContent.trim() === e.textContent.trim();
    if (parts.length < 2 || k >= (only ? DAY_MIN : 0.7)) { small(e, k); continue; }
    e.classList.replace('dt', 'dt2');
    e.replaceChildren(...parts.flatMap((t, n) => { const s = document.createElement('span'); s.textContent = t; return n ? [' ', s] : [s]; }));
    cut.push(...e.children);
  }
  for (const [e, k] of cut.map(x => [x, ratio(x)])) small(e, k);
}

// 施工管理工程表の行の高さ：1ページに入るまで、1段ずつ低くする（over()：いま、はみ出しているか）
export function fitRows(root, over) {
  const gf = root.querySelector('.gf.roomy');
  if (!gf) return;
  for (const [del, add] of [['r3'], ['roomy', 'mid'], ['mid']]) {
    if (!over()) return;
    gf.classList.remove(del); if (add) gf.classList.add(add);
  }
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

export function ganttTable(s, { site = null } = {}) {
  const days = scheduleDays(s);
  if (!days.length) return '<div class="box c">作業に開始日を入れると、ここに工程（ガント）が出ます。</div>';
  if (s.unit === 'day') return ganttDayTable(s, days, site);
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

// 工程表の紙の右上に出す文字：改訂・会社名・発行日（印刷・PDF・Excel を出した日）
export const issueLine = (site, s) => [String(s.rev || '').trim() && `改訂　${String(s.rev).trim()}`, sekoshaOf(site?.info || {}), `発行日　${fmtDate(today())}`].filter(Boolean);
const issueHead = (site, s) => iss(issueLine(site, s));
export function scheduleHtml(site, s) {
  const i = site.info;
  const sp = scheduleSpan(s);
  const span = sp ? `${fmtDate(sp.from)} 〜 ${fmtDate(sp.to)}` : period(i);
  if (s.unit === 'day') {
    // 予定・実績のガントチャート（施工管理工程表）
    const k = scheduleKpi(site, s);
    const hol = (s.holidays || []).filter(x => validDate(x.date));
    // 様式（Excel の「施工管理工程表」）と同じ並び：題の帯、工事の項目（3行×3組）、右に押印欄
    const dw = d => (validDate(d) ? `${fmtDate(d)}(${youbi(d)})` : '');
    const row = (a, av, b, bv, c, cv) => `<tr><th class="lab">${a}</th><td>${esc(av)}</td><th class="lab">${b}</th><td>${esc(bv)}</td><th class="lab">${c}</th><td class="v3">${esc(cv)}</td></tr>`;
    const labels = ['承認', '確認', '作成'];
    let h = `<div class="gf roomy r3">${issueHead(site, s)}<div class="gf-top"><div class="gf-left"><div class="gf-title">施工管理工程表${s.name && s.name !== '工程表' ? `　${esc(s.name)}` : ''}</div>`
      + `<table class="gf-meta"><colgroup><col style="width:8.5%"><col style="width:31%"><col style="width:8%"><col style="width:21%"><col style="width:8%"><col></colgroup>`
      + row('工事件名', i.koji, '発 注 者', i.kyaku ? `${i.kyaku} 様` : '', '作成日', fmtDate(s.created))
      + row('工事場所', i.jusho, '施 工 者', sekoshaOf(i), '改　訂', String(s.rev || '').trim())
      + row('工　　期', k.from && k.to ? `${dw(k.from)} ～ ${dw(k.to)}` : '', '基 準 日', dw(k.base), '作成者', String(s.author || '').trim() || i.tanto || '')
      + `</table></div><table class="gf-stamp"><tr>${labels.map(l => `<th>${l}</th>`).join('')}</tr><tr>${stampCells(labels, String(s.author || '').trim() || i.tanto, s.stamps)}</tr></table></div>`;
    h += kpiHtml(site, s) + ganttTable(s, { site }) + ganttLegend();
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
      + `<div class="note rem"><b>＜備考欄＞</b>${ns.length >= 5 ? `<div class="two">${ns.map(n => `<div>・${esc(n)}</div>`).join('')}</div>` : ns.map(n => `<br>・${esc(n)}`).join('')}${cars ? `<br>${esc(cars)}` : ''}</div></div>`;
    return sheet(h);
  }
  // 時間刻みの工程表：題の帯・項目は同じ並び。下に、備考欄と入場人数
  let h = issueHead(site, s) + head(`工程表${s.name && !/^工程表/.test(s.name) ? `　${s.name}` : ''}`, [['御客様名称', i.kyaku ? `${i.kyaku} 様` : ''], ['工事期間', span], ['工事名・作業名', i.koji],
    ['作成日／最終更新日', `${fmtDate(s.created)}　／　${fmtDate(s.updated)}`], ['作成者', String(s.author || '').trim() || i.tanto || '']], { st: s.stamps, by: String(s.author || '').trim() || i.tanto });
  h += ganttTable(s);
  const ns = (s.notes || []).filter(n => String(n).trim());
  let b = sec('備考欄', `<div class="tx">${ns.map(n => `・${esc(n)}`).join('<br>') || '&nbsp;'}</div>`);
  if ((s.crew || []).length) {
    b += sec('入場人数・車両台数', table([{ label: '日付', w: '42mm' }, { label: '入場人数', cls: 'n', w: '22mm' }, { label: '車両台数', cls: 'n', w: '22mm' }, { label: '備考' }],
      s.crew.map(c => [dayW(c.date), esc(c.people), esc(c.cars), nl2br(c.memo)])));
  }
  return sheet(h + form(b));
}

// ── 日報 ──
// opt.photos：{ 写真の id: 画像の URL（data URL）}。日報に貼った写真を、帳票の最後に2枚ずつ並べる
export function dailyHtml(site, d, kind, opt = {}) {
  const i = site.info, t = dailyTotals(d);
  if (kind === 'al') {
    const h = head('現場用日報', [['作業日', dayW(d.date)], ['プロジェクトNo.', i.ankenNo], ['現場名', [i.kyaku, i.genba].filter(Boolean).join('　')], ['作業内容', d.naiyo || i.koji]], { stamps: ['承認', '担当'], by: i.tanto, st: d.stamps, co: sekoshaOf(i) })
      + list([{ label: '会社' }, { label: '氏名' }, { label: '作業時間', cls: 'c' }, { label: '時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }, { label: '通勤経路' }, { label: '交通費', cls: 'n' }, { label: '宿泊' }, { label: '出張手当', cls: 'n' }, { label: '確認', w: '14mm' }],
        (d.workers || []).map(w => [esc(w.company), esc(w.name), `${fmtTime(w.from)}〜${fmtTime(w.to)}`, workerHours(w), num(w.overtime) || '', esc(w.route), num(w.fare) ? num(w.fare).toLocaleString() : '', esc(w.stay), num(w.allowance) ? num(w.allowance).toLocaleString() : '', '']),
        undefined, `合計：${t.people}人　${t.hours}時間　時間外 ${t.overtime}時間　交通費 ${t.fare.toLocaleString()}円　出張手当 ${t.allowance.toLocaleString()}円`);
    return sheet(h);
  }
  const all = dailyAllProgress(site, d); // その日の時点での、全工程の進み具合（1日刻みの工程表）
  const range = (a, b) => (validDate(a) ? `${fmtMD(a)}${validDate(b) && b !== a ? `〜${fmtMD(b)}` : ''}` : '');
  const progTable = ({ rows, plan, actual, done }) => table(
    [{ label: 'No', cls: 'n', w: '8mm' }, { label: '区分', w: '24mm' }, { label: '作業内容' }, { label: '予定', cls: 'c', w: '25mm' }, { label: '実績', cls: 'c', w: '25mm' }, { label: '進捗率', cls: 'n', w: '15mm' }, { label: '状態', cls: 'c', w: '16mm' }],
    rows.map(({ t, prog, st, asd, aed }, n) => [n + 1, esc(t.kubun), esc(t.name), range(t.sd, t.ed || t.sd), range(asd, aed) + (asd && !aed ? '〜' : ''), `${prog}%`, esc(st)]), undefined,
    { cls: 'prog', rowCls: n => (rows[n].st === '完了' ? 'done' : ''), foot: `<tr class="tot"><td colspan="7">全体の進捗　予定 ${pct(plan)}　実績 ${pct(actual)}　完了 ${done}件／${rows.length}件</td></tr>` });
  const h = head('日報', [['発行日', dayW(d.date)], ['天気', d.weather], ['顧客', i.kyaku ? `${i.kyaku} 様` : ''], ['作成', i.tanto], ['設備名称', d.setsubi || [i.maker, i.kata].filter(Boolean).join(' '), 'wide'], ['内容', d.naiyo || i.koji, 'wide']],
    { stamps: ['ご確認', '作成'], by: i.tanto, co: sekoshaOf(i), w: [26, 55.6, 16.1] });
  const b = sec('本日の人員', table([{ label: '会社', w: '34%' }, { label: '人数', cls: 'n', w: '16mm' }, { label: '作業者' }],
      Object.entries(t.byCompany).map(([c, n]) => [esc(c), n, esc((d.workers || []).filter(w => (String(w.company || '').trim() || '（会社名なし）') === c).map(w => w.name).filter(Boolean).join('、'))]))
      + `<div class="sum">計 ${t.people}人</div>`)
    + sec('本日の作業内容', tx(d.work))
    + (all.length ? sec('工程の進捗', all.map(a => (all.length > 1 ? `<div class="sub">${esc(a.s.name)}</div>` : '') + progTable(a)).join('')) : '')
    + sec('次回作業', tx(d.next))
    + sec('課題等', tx(d.issues))
    + ((d.photos || []).length ? sec('写真', `<div class="ph">${d.photos.map(p => `<figure>${opt.photos?.[p.id] ? `<img src="${esc(opt.photos[p.id])}" alt="">` : '<div class="noimg">（写真のファイルが見つかりません）</div>'}<figcaption>${esc(p.cap) || '&nbsp;'}</figcaption></figure>`).join('')}</div>`) : '');
  return sheet(h + form(b));
}

// ── 月報（工事） ──
export function monthlyHtml(site, ym) {
  const i = site.info, r = monthlyReport(site, ym), m = site.monthly?.[ym] || {};
  const h = head('工事月報', [['客先名称', i.kyaku], ['現場名', i.genba], ['工事名称', i.koji, 'wide'], ['工期', period(i), 'wide'], ['作成', i.tanto], ['作成日', fmtDate(today())]], { right: `${fmtYM(ym)}分`, by: i.tanto, st: m.stamps, co: sekoshaOf(i) });
  const b = sec('集計', table([{ label: '稼働日数', cls: 'c' }, { label: '延べ人数（人日）', cls: 'c' }, { label: '作業時間(h)', cls: 'c' }, { label: '時間外(h)', cls: 'c' }], [[r.workDays, r.manDays, r.hours, r.overtime]]))
    + sec('会社別の延べ人数', table([{ label: '会社' }, { label: '延べ人数（人日）', cls: 'n', w: '40mm' }], Object.entries(r.byCompany).map(([c, n]) => [esc(c), n])))
    + sec('作業者別', table([{ label: '会社' }, { label: '氏名' }, { label: '日数', cls: 'n' }, { label: '時間(h)', cls: 'n' }, { label: '時間外(h)', cls: 'n' }, { label: '交通費', cls: 'n' }],
      r.byPerson.map(p => [esc(p.company), esc(p.name), p.days, p.hours, p.overtime, p.fare ? p.fare.toLocaleString() : ''])))
    + sec('日ごとの作業', table([{ label: '日付', w: '22mm' }, { label: '天気', w: '11mm', cls: 'c' }, { label: '人数', cls: 'n', w: '11mm' }, { label: '作業内容' }, { label: '課題等', w: '26%' }],
      r.rows.map(x => [`${fmtMD(x.date)}（${youbi(x.date)}）`, esc(x.weather), x.people, nl2br(x.work), nl2br(x.issues)]), 'この月の日報はありません'))
    + sec('所見', tx(m.shoken))
    + sec('翌月の予定', tx(m.yotei));
  return sheet(h + form(b));
}

// ── TODO ──
// 列の幅（%。A4 横）。番号・日付・氏名などの短い列は、まん中
const TODO_PAPER = [['No.', 3, 'c'], ['起票日', 5.2, 'c'], ['場所', 9.5, ''], ['分類', 6.6, 'c'], ['起票者', 7, 'c'], ['内容', 23.1, ''], ['対応者', 7, 'c'], ['期限', 5.2, 'c'], ['対応状況', 12, ''], ['状態', 5.2, 'c'], ['完了日', 5.2, 'c'], ['備考', 11, '']];
export function todoHtml(site, todos) {
  const i = site.info, td = today();
  const h = head('課題管理表', [...basic(i), ['担当', i.tanto]], { stamps: false, right: `${fmtDate(td)}現在`, co: sekoshaOf(i) })
    + list(TODO_PAPER.map(([label, w, cls]) => ({ label, cls, w: `${w}%` })),
      todos.map(t => [esc(t.no), fmtMD(t.date), nobr(t.place), nobr(t.bunrui), nobr(t.kihyo), nl2br(t.content), nobr(t.tanto),
        `<span class="${isOverdue(t, td) ? 'over' : ''}">${fmtMD(t.due)}</span>`, nl2br(t.joukyo), nobr(t.status), fmtMD(t.done), nl2br(t.memo)]), '該当なし');
  return sheet(h);
}

// ── 文書の台帳 ──
const LEDGER_PAPER = [['番号', 7, 'c'], ['種別', 9, ''], ['名称', 22.5, ''], ['版', 5, 'c'], ['日付', 10, 'c'], ['改訂の内容', 14, ''], ['状態', 6, 'c'], ['発行日', 10, 'c'], ['ファイル', 16.5, '']];   // 列の幅（%。A4 横）
export function ledgerHtml(site, group) {
  const i = site.info, docs = site.docs.filter(d => d.group === group);
  const h = head(`${DOC_GROUPS[group]}台帳`, [...basic(i), ['担当', i.tanto]], { stamps: false, right: `${fmtDate(today())}現在`, co: sekoshaOf(i) })
    + list(LEDGER_PAPER.map(([label, w, cls]) => ({ label, cls, w: `${w}%` })),
      docs.map(d => [nobr(d.no), nobr(d.type), esc(d.title), esc(revLabel(d.cur.rev)), fmtDate(d.cur.date), nl2br(d.cur.note), nobr(d.status), fmtDate(d.cur.issued), esc(d.cur.file?.name || '')]), '該当なし');
  return sheet(h);
}

// 発行の記録の一覧（台帳の Excel の2枚目。記録が無ければ空）
export function issuesHtml(site, group) {
  const i = site.info, rows = (site.issues || []).filter(x => issueGroup(site, x) === group).flatMap(x => (x.items || []).map(it => [x, it]));
  if (!rows.length) return '';
  const h = head('発行の記録', [...basic(i), ['担当', i.tanto]], { stamps: false, right: `${fmtDate(today())}現在`, co: sekoshaOf(i) })
    + list([['発行番号', 8, 'c'], ['発行日', 12, 'c'], ['発行先', 17], ['目的', 8, 'c'], ['番号', 9, 'c'], ['名称', 24], ['版', 6, 'c'], ['備考', 16]].map(([label, w, cls]) => ({ label, cls, w: `${w}%` })),
      rows.map(([x, it]) => [nobr(x.no), fmtDate(x.date), esc(x.to), esc(x.purpose), nobr(it.no), esc(it.title), esc(revLabel(it.rev)), nl2br(x.memo)]));
  return sheet(h);
}

// ── 発行の送付状 ──
export function issueHtml(site, issue) {
  const i = site.info;
  const h = `<div class="lt-no">${esc(issue.no)}<br>${fmtDate(issue.date)}</div>`
    + `<div class="lt-to">${esc(issue.to)}${/(様|殿|各位|御中)[\s　]*$/.test(issue.to || '') ? '' : '　御中'}</div><div class="lt-from">${esc(sekoshaOf(i))}<br>${esc(issue.by || i.tanto)}</div>`
    + `<div class="lt-title">図書発行通知書</div>`
    + `<p class="lead">　下記のとおり図書を発行いたしますので、ご査収くださいますようお願いいたします。</p><div class="lt-ki">記</div>`
    + kv([['工事名称', i.koji], ['現場名', i.genba], ['発行の目的', issue.purpose]])
    + list([{ label: 'No.', cls: 'n', w: '9mm' }, { label: '番号' }, { label: '種別' }, { label: '名称' }, { label: '版', cls: 'c' }, { label: 'ファイル' }],
      (issue.items || []).map((x, n) => [n + 1, esc(x.no), esc(x.type), esc(x.title), esc(revLabel(x.rev)), esc(x.fileName)]), '該当なし')
    + (String(issue.memo || '').trim() ? form(sec('備考', tx(issue.memo))) : '') + `<div class="lt-end">以上</div>`;
  return sheet(h);
}

// ── 施工資料（型から作った文書） ──
// 画面の項目名の（　）は、書く人への説明。紙には出さない（「8. 品質管理（精度の基準・検査の記録）」→「8. 品質管理」）
const paperLabel = l => String(l).replace(/（[^（）]*）$/, '');
// opt.photos：{ 写真の id: 画像の URL（data URL）}（作業報告書の写真）
export function docHtml(site, doc, rev, opt = {}) {
  if (isTaisei(doc.tpl)) return taiseiHtml(site, doc, rev);
  if (doc.tpl === 'meisai') return meisaiHtml(site, doc, rev);
  if (doc.tpl === 'houkoku') return houkokuHtml(site, doc, rev, opt); // 社内の統一フォーマットで出す（houkoku.js）
  if (doc.tpl === 'shiji') return shijiHtml(site, doc, rev); // 社内の様式どおりに出す（forms.js）
  if (doc.tpl === 'ky') return kyHtml(site, doc, rev);
  const i = site.info, r = rev || doc.cur, tpl = TEMPLATES[doc.tpl], b = r.body || {};
  let h = head(doc.title || tpl?.name || doc.type, [['客先名称', i.kyaku], ['現場名', i.genba], ['工事名称', i.koji, 'wide'], ...(/^(keikaku|youryou)$/.test(doc.tpl) ? [] : [['工期', period(i), 'wide']]), ['作成', r.by || i.tanto || '', 'wide']],
    { right: [doc.no, revLabel(r.rev), fmtDate(r.date)].filter(Boolean).join('　'), by: r.by || i.tanto, st: r.stamps, co: sekoshaOf(i) });   // 工期は、計画書・要領書では1章・2章に出る
  let pend = [], body = '';
  const flush = () => { if (pend.length) { body += kv(pend); pend = []; } };
  for (const f of tpl?.fields || []) {
    const v = b[f.k];
    if (f.type === 'table') {
      flush();
      body += sec(paperLabel(f.label), docTable(f.cols, v || []));
    } else if (f.type === 'area') {
      flush();
      body += sec(paperLabel(f.label), tx(v));
    } else pend.push([paperLabel(f.label), f.type === 'date' ? fmtDate(v) : v]);
  }
  flush();
  body += sec('改訂履歴', table([{ label: '版', cls: 'c', w: '16mm' }, { label: '日付', w: '34mm' }, { label: '改訂の内容' }, { label: '担当', w: '28mm' }],
    allRevs(doc).filter(x => x.rev <= r.rev).map(x => [esc(revLabel(x.rev)), fmtDate(x.date), nl2br(x.note), esc(x.by)])));
  return sheet(h + form(body, 'top'));
}

export { siteLabel };
