// 作業指示書・KYシート：社内の様式（Excel）と同じ並びの帳票（印刷・PDF 用の HTML。A4 横）
//   作業指示書：題、現場名・作業名・作業日・作成日、押印欄（現場責任者・作成者）、
//               表（作業時間／作業責任者・人員｜場所、作業内容 等｜作業者｜特記事項、安全対策）。枠は、入れた行の数だけ
//   KYシート  ：題、押印欄（確認・現場責任者・作業責任者）、客先名〜協力会社、本日の作業内容、ヒヤリハット確認・昼礼実施、
//               1R〜4R、チーム行動目標・ワンポイント、本日の指名業務、作業者名・体調状況。朝礼で手書きする様式なので、空の行も様式どおり出す。
//               作業者名・体調状況は、本人が直筆で書く欄なので、いつも空欄（様式に刷ってある「良　悪」だけ）で出す
import { esc, nl2br, fmtDate, youbi, clone } from './util.js';
import { sekoshaOf } from './model.js';
import { revLabel } from './docs.js';
import { migrateBody, KY_GYOMU } from './templates.js';
import { stampCells } from './seal.js';
import { keepWhole } from './nobreak.js';

export const FORMS_CSS = `
/* 作業指示書・KYシート（社内の様式どおり：黒の罫線、見出しはうすい灰色） */
.rp .fs, .rp .ky { font-size: 9.5pt; line-height: 1.35; color: #000; }
.rp .fs th, .rp .fs td, .rp .ky th, .rp .ky td { border: 1px solid #000; color: #000; font-size: 9.5pt; font-weight: 400; background: none; white-space: normal; padding: .6mm 1.4mm; }
.rp .fs-title { text-align: center; font-size: 15pt; font-weight: 700; letter-spacing: .1em; margin-bottom: 2mm; }
/* 左の項目と右の押印欄は、上も下も同じ高さ。押印欄の左端は、下の「特記事項、安全対策」の列にそろえる */
.rp .fs-top { display: flex; align-items: stretch; margin-bottom: 2.5mm; }
.rp .fs-meta { width: 70%; flex: none; table-layout: fixed; }
.rp .fs-meta th { width: 19mm; background: #e7e6e6; text-align: center; }
.rp .fs-meta td { text-align: center; vertical-align: middle; height: 9.75mm; }
.rp .fs-co { text-align: right; margin-bottom: .8mm; }
.rp .fs-co, .rp .ky-co { font-weight: 700; font-size: 10pt; }
.rp .fs-stamp { flex: none; width: calc(30% + 1px); table-layout: fixed; margin-left: -1px; }
.rp .fs-stamp th { background: #e7e6e6; text-align: center; height: 6.5mm; padding: 0; }
.rp .fs-stamp td { height: 13mm; }
.rp .fs-main { table-layout: fixed; } /* 列の幅は、様式の割合のまま（長い文字が入っても、紙の幅をはみ出さない） */
.rp .fs-main th { background: #e7e6e6; text-align: center; vertical-align: middle; }
.rp .fs-main td { vertical-align: top; }
.rp .fs-main thead { display: table-header-group; }
.rp .fs-main tbody.blk { break-inside: avoid; }
.rp .fs-main td.time { text-align: center; vertical-align: middle; letter-spacing: .12em; height: 7mm; }
.rp .fs-main td.leader { vertical-align: middle; text-align: center; height: 9mm; }
.rp .fs-main td.nin { vertical-align: middle; text-align: right; white-space: nowrap; }
.rp .fs-main td.nin span { margin-left: 2mm; }
.rp .fs-main tr.day td { text-align: center; font-size: 11pt; height: 8mm; vertical-align: middle; }
.rp .fs-main .safe em { font-style: normal; color: #c00000; }
.rp .fs-note { margin-top: 1.5mm; }
.rp .form-no { margin-top: 1mm; text-align: right; font-size: 7.5pt; color: #595959; }

/* KYシート：左右を同じ表の同じ行に並べる（左半分と右半分で、段の高さがずれない）。左右の境目は、どの段も紙のまん中 */
.rp .ky table { table-layout: fixed; }
.rp .ky th, .rp .ky td { padding: .35mm 1.4mm; }
.rp .ky-hd { display: flex; align-items: flex-end; height: 9mm; padding-bottom: 1mm; }
.rp .ky-title { width: 50%; text-align: center; font-size: 15pt; font-weight: 700; letter-spacing: .08em; }
.rp .ky-title span { border-bottom: 1px solid #000; padding: 0 2mm; }
.rp .ky-co { flex: 1; text-align: right; }
.rp .ky tr { height: 5.1mm; }
.rp .ky th { font-weight: 700; text-align: center; vertical-align: middle; }
.rp .ky td { vertical-align: middle; }
.rp .ky th.j { text-align: justify; text-align-last: justify; text-justify: inter-character; padding: .35mm 2mm; }
.rp .ky td.c, .rp .ky th.c { text-align: center; }
.rp .ky th.sh { background: #e7e6e6; font-size: 8.5pt; }
.rp .ky td.st { text-align: center; padding: 0; }
.rp .ky td.st svg { height: 10mm; }
.rp .ky td.gap { border: 0; }
.rp .ky td.ro { border: 0; font-weight: 700; font-size: 9pt; vertical-align: bottom; }
.rp .ky-t2, .rp .ky-rr { margin-top: -1px; }
.rp .ky-t2 td.kan { vertical-align: top; }
.rp .ky .yn { text-align: center; padding: 0; }
.rp .ky .on { display: inline-block; border: 1.4px solid #000; border-radius: 50%; min-width: 5.2mm; line-height: 4.6mm; }
.rp .ky-rr th.rl { font-size: 11pt; padding: 0; }
.rp .ky-rr th.rt { font-size: 10pt; height: 8.4mm; line-height: 1.25; }
.rp .ky-rr th.rt small { display: block; font-weight: 400; font-size: 8pt; }
.rp .ky-rr th.mk { white-space: nowrap; font-size: 7.5pt; padding: 0; } .rp .ky-rr td.mk { text-align: center; font-size: 11pt; padding: 0; }
.rp .ky-rr tr.goal th, .rp .ky-rr tr.goal td { height: 10mm; border-top-width: 2px; border-bottom-width: 2px; }
.rp .ky-rr tr.goal td.one { font-size: 13pt; text-align: center; }
.rp .ky-b { margin-top: 2mm; }
.rp .ky-b tr { height: 5.7mm; } /* 作業者名は直筆なので、少し高く */
.rp .ky-b th.v { line-height: 1.2; padding: 0; }
.rp .ky-b th.g { font-size: 9pt; }
.rp .ky-b th.t { font-weight: 400; font-size: 8.5pt; }
.rp .ky-b td.t { text-align: center; padding: 0; font-size: 8.5pt; white-space: nowrap; }
.rp .ky-b td.t span { display: inline-block; min-width: 9mm; }
.rp .ky-flow { text-align: center; font-size: 11pt; margin-top: .6mm; }
`;

// 印刷では、元のデータを書き換えない
const bodyOf = (key, rev) => migrateBody(key, clone(rev?.body || {}));
const dayW = d => (d ? `${fmtDate(d)}（${youbi(d)}）` : '');
const formNo = (doc, r) => `<div class="form-no">${esc([doc.no, revLabel(r.rev), fmtDate(r.date)].filter(Boolean).join('　'))}</div>`;
const sheet = html => keepWhole(`<div class="rp" lang="ja"><div class="sheet">${html}</div></div>`);
const filled = (x, keys) => x && keys.some(k => String(x[k] ?? '').trim());

// 作業時間「9:00〜9:30」→ 様式の書き方「9：00 ～ 9：30」。空なら、手書き用の「：　～　：」
export function shijiTime(v) {
  const s = String(v ?? '').trim();
  if (!s) return '：　　～　　：';
  return s.replace(/[:：]/g, '：').replace(/\s*[〜～~－]\s*|\s+-\s+|(?<=\d)-(?=\d)/g, ' ～ ');
}
export const SHIJI_KEYS = ['day', 'time', 'leader', 'nin', 'work', 'workers', 'safety'];

// ── 作業指示書 ──
export function shijiHtml(site, doc, rev) {
  const i = site.info, r = rev || doc.cur, b = bodyOf('shiji', r);
  let rows = (Array.isArray(b.rows) ? b.rows : []).filter(x => filled(x, SHIJI_KEYS));
  if (!rows.length) rows = Array.from({ length: 4 }, () => ({})); // 何も入れていなければ、手書き用に4枠
  // 1枠（日の見出し＋時間＋作業責任者・人員）は、1つの tbody にする：印刷で、枠の途中でページが分かれない
  const block = x => `<tbody class="blk">` + (String(x.day ?? '').trim() ? `<tr class="day"><td colspan="5">${esc(x.day)}</td></tr>` : '')
    + `<tr><td class="time" colspan="2">${esc(shijiTime(x.time))}</td><td class="work" rowspan="2">${nl2br(x.work)}</td><td class="who" rowspan="2">${nl2br(x.workers)}</td><td class="safe" rowspan="2">${nl2br(x.safety)}</td></tr>`
    + `<tr><td class="leader">${esc(x.leader)}</td><td class="nin">${esc(x.nin)}<span>名</span></td></tr></tbody>`;
  const h = `<div class="fs"><div class="fs-title">【　作　業　指　示　書　】</div><div class="fs-co">${esc(sekoshaOf(i))}</div>`
    + `<div class="fs-top"><table class="fs-meta">`
    + `<tr><th>現場名</th><td>${esc([i.kyaku, i.genba].filter(Boolean).join('　'))}</td><th>作業名</th><td>${esc(b.sagyo)}</td></tr>`
    + `<tr><th>作業日</th><td>${esc(dayW(b.date))}</td><th>作成日</th><td>${esc(fmtDate(r.date))}</td></tr></table>`
    + `<table class="fs-stamp"><tr><th>現場責任者</th><th>作 成 者</th></tr><tr>${stampCells(['現場責任者', '作 成 者'], r.by || i.tanto, r.stamps)}</tr></table></div>`
    + `<table class="fs-main"><colgroup><col style="width:11%"><col style="width:7%"><col style="width:30%"><col style="width:22%"><col></colgroup>`
    + `<thead><tr><th colspan="2">作　業　時　間</th><th rowspan="2">場所、作業内容 等</th><th rowspan="2">作　　業　　者</th><th rowspan="2">特記事項、安全対策</th></tr>`
    + `<tr><th>作業責任者</th><th>人　員</th></tr></thead>${rows.map(block).join('')}</table>`
    + (String(b.chui ?? '').trim() ? `<div class="fs-note">${nl2br(b.chui)}</div>` : '')
    + formNo(doc, r) + `</div>`;
  return sheet(h);
}

// ── KYシート ──
const pick = (v, a) => `<span class="${v === a ? 'on' : ''}">${a}</span>`;
export function kyHtml(site, doc, rev) {
  const i = site.info, r = rev || doc.cur, b = bodyOf('ky', r);
  const lines = String(b.sagyo ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const work = [...lines.slice(0, 4), lines.slice(4).join('　')]; // 様式は5行。6つめからは、5行めに続ける
  while (work.length < 5) work.splice(-1, 0, '');
  const rounds = (Array.isArray(b.rounds) ? b.rounds : []).filter(x => filled(x, ['mark', 'danger', 'juten', 'taisaku']));
  while (rounds.length < 6) rounds.push({});
  let duty = (Array.isArray(b.shikakusha) ? b.shikakusha : []).filter(x => filled(x, ['gyomu', 'name']));
  if (!duty.length) duty = KY_GYOMU.map(g => ({ gyomu: g, name: '' }));
  const nRow = Math.max(7, duty.length);
  const yn = v => `<td class="yn">${pick(v, '有')}</td><td class="yn">${pick(v, '無')}</td>`;
  const tai = '<td class="t"><span>良</span><span>悪</span></td>'; // 直筆の欄：丸は付けない

  const cols = (...w) => `<colgroup>${w.map(x => `<col style="width:${x}%">`).join('')}</colgroup>`; // 左半分・右半分とも、合わせて 50% ずつ
  const st = stampCells(['確認', '現場責任者', '作業責任者'], r.by || i.tanto, r.stamps).replace(/<td>/g, '<td class="st" rowspan="2">');
  const t1 = `<table class="ky-t1">${cols(9.5, 16, 8.5, 16, 26.9, 7.7, 7.7, 7.7)}`
    + `<tr><th class="j">客先名</th><td class="c" colspan="3">${esc(i.kyaku)}</td><td class="gap" rowspan="3"></td><th class="sh j">確認</th><th class="sh">現場責任者</th><th class="sh">作業責任者</th></tr>`
    + `<tr><th class="j">工事名称</th><td class="c" colspan="3">${esc(i.koji)}</td>${st}</tr>`
    + `<tr><th class="j">作業場所</th><td class="c">${esc(b.basho)}</td><th>作業年月日</th><td class="c">${esc(dayW(b.date))}</td></tr>`
    + `<tr><th class="j">作業指揮者</th><td class="c">${esc(b.shiki)}</td><th>協力会社</th><td class="c">${esc(b.kaisha)}</td><td class="ro" colspan="4">労災番号：${esc(b.rousai)}</td></tr></table>`;
  const right = [`<td class="c">ヒヤリハット確認</td>${yn(b.hiyari)}<td>${esc(b.hiyariMemo)}</td>`, `<td class="c">昼礼実施</td>${yn(b.chuurei)}<td>${esc(b.chuureiMemo)}</td>`,
    `<th>監督→協力会社(作業者)</th><td class="kan" colspan="3" rowspan="3">${nl2br(b.kantoku)}</td>`, '<td rowspan="2"></td>', ''];
  const t2 = `<table class="ky-t2">${cols(9.5, 40.5, 17, 4.4, 4.4, 24.2)}`
    + work.map((w, n) => `<tr>${n === 0 ? '<th rowspan="5">本日の<br><br>作業内容</th>' : ''}<td class="c">${esc(w)}</td>${right[n]}</tr>`).join('') + `</table>`;
  const rr = `<table class="ky-rr">${cols(3.5, 6, 40.5, 3.5, 6, 40.5)}`
    + `<tr><th class="rl" rowspan="${rounds.length + 2}">１Ｒ</th><th class="rt" colspan="2">【どんな危険がひそんでいるか？】<small>（　『・・・なので（だから）　・・・になる』のように記入）</small></th>`
    + `<th class="rl" rowspan="${rounds.length + 2}">３Ｒ</th><th class="rt" colspan="2">【危険に対してどうする】<small>（２Rで絞り込んだ◎印を解消するための対策を記入）</small></th></tr>`
    + `<tr><th class="mk">危険項目</th><th>危険・有害要因の特定</th><th class="mk">重点項目</th><th>危険・有害要因の防止策</th></tr>`
    + rounds.map(x => `<tr><td class="mk">${esc(x.mark)}</td><td>${nl2br(x.danger)}</td><td class="mk">${esc(x.juten)}</td><td>${nl2br(x.taisaku)}</td></tr>`).join('')
    + `<tr><th class="rl">２Ｒ</th><th class="rt" colspan="2">【これが危険のポイントだ】<small>（１Ｒで重要な危険項目に○、更に絞り込んだ項目について◎印をつける）</small></th>`
    + `<th class="rl">４Ｒ</th><th class="rt" colspan="2">【私たちはこうする】<small>（３Rから最重点実施項目をしぼり、区分欄に◎印をつける）</small></th></tr>`
    + `<tr class="goal"><th colspan="2">チーム<br>行動目標</th><td>${esc(b.mokuhyo)}</td><th colspan="2">ワンポイント</th><td class="one">『　${esc(b.onepoint) || '　　　　　　　　　　'}　』 ： 指差唱和</td></tr>`
    + `</table>`;
  // 本日の指名業務（左。様式では、最初の「高所作業者」が2行ぶん）と、作業者名・体調状況（右）
  const g = (x, span) => `<th class="g"${span}>${esc(x?.gyomu)}</th><td${span}>${nl2br(x?.name)}</td>`;
  const bt = `<table class="ky-b">${cols(3.5, 14.5, 22, 10, 17, 8, 17, 8)}`
    + `<tr><th class="v" rowspan="${nRow + 1}">${[...'本日の指名業務'].join('<br>')}</th>${g(duty[0], ' rowspan="2"')}<td class="gap" rowspan="${nRow + 1}"></td><th>作業者名</th><th class="t">体調状況</th><th>作業者名</th><th class="t">体調状況</th></tr>`
    + Array.from({ length: nRow }, (_, n) => `<tr>${n ? g(duty[n], '') : ''}<td class="w"></td>${tai}<td class="w"></td>${tai}</tr>`).join('')
    + `</table>`;
  const h = `<div class="ky"><div class="ky-hd"><div class="ky-title"><span>Ｋ Ｙ （危険予知）シート</span></div><div class="ky-co">${esc(sekoshaOf(i))}</div></div>`
    + t1 + t2 + rr + bt
    + `<div class="ky-flow">挨拶→体調確認→資格証確認→監督から一言→作業者から→各KY開始</div>` + formNo(doc, r) + `</div>`;
  return sheet(h);
}
