// 帳票と同じ見た目の Excel にする資料の決まり（現場情報・工程表〔時間刻み〕・日報・月報・TODO・台帳・型から作った文書）。
//   印刷・PDF と同じ帳票（HTML）を、そのまま Excel の方眼に置く（ui/html_xlsx.js → core/grid_xlsx.js）。押印欄・作成者の印・写真も、帳票と同じ位置に入る。
//   返す値：{ sheets: [{ name, html, landscape }], data(wb)：取り込み用のシートを足す（出した Excel を読み戻せるように）, plain()：帳票を絵にできないブラウザで出す、表だけの Excel }
//   施工管理工程表（1日刻み）・作業指示書・KYシート・作業報告書は、様式どおりの Excel が別にある（null を返す）
import { TAISEI_TPL } from './taisei_fields.js';
import { DOC_GROUPS } from './model.js';
import { TEMPLATES } from './templates.js';
import { infoHtml, scheduleHtml, dailyHtml, monthlyHtml, todoHtml, ledgerHtml, issuesHtml, docHtml } from './report.js';
import { infoWorkbook, scheduleWorkbook, dailyWorkbook, monthlyWorkbook, todoWorkbook, ledgerWorkbook } from './xlsx.js';
import { docWorkbook } from './forms_xlsx.js';
import { albumHtml, albumRanges } from './album.js';

export const IMPORT_SHEET = '取り込み用';
const OWN_FORM = ['shiji', 'ky', 'houkoku', 'meisai', ...Object.keys(TAISEI_TPL)];


export const infoXl = site => ({ sheets: [{ name: '現場情報', html: infoHtml(site) }], data: wb => infoWorkbook(site, wb, IMPORT_SHEET), plain: () => infoWorkbook(site) });
// 工程表：時間刻みは、帳票と同じ見た目（A4 横）＋取り込み用の表。1日刻み（施工管理工程表）は、様式どおりの Excel（null）
export const scheduleXl = (site, s) => (s.unit === 'day' ? null
  : { sheets: [{ name: '工程表', html: scheduleHtml(site, s), landscape: true }], data: wb => scheduleWorkbook(site, s, {}, wb, IMPORT_SHEET), plain: () => scheduleWorkbook(site, s) });
// o：{ urls: 写真の data URL, bytes: 写真の中身 }
export const dailyXl = (site, d, o = {}) => ({
  sheets: [{ name: '日報', html: dailyHtml(site, d, 'houkoku', { photos: o.urls }) }, { name: '現場用日報', html: dailyHtml(site, d, 'al') }],
  plain: () => dailyWorkbook(site, d, { photos: o.bytes })
});
// 工事写真台帳。o.urls：写真の data URL（黒板の欄を重ねるときは、重ねた絵）
export const albumXl = (site, o = {}) => ({ sheets: albumRanges(site, 8).map((pages, k) => ({ name: `工事写真台帳${k ? `(${k + 1})` : ''}`, html: albumHtml(site, { urls: o.urls, pages }) })) });   // 8枚の紙ごとに、シートを分ける（長すぎると、絵にできない）
export const monthlyXl = (site, ym) => ({ sheets: [{ name: '工事月報', html: monthlyHtml(site, ym) }], plain: () => monthlyWorkbook(site, ym) });
export const todoXl = (site, todos) => ({ sheets: [{ name: '課題管理表', html: todoHtml(site, todos), landscape: true }], data: wb => todoWorkbook(site, todos, wb, IMPORT_SHEET), plain: () => todoWorkbook(site, todos) });
// 台帳：発行の記録があれば、2枚目に付ける
export function ledgerXl(site, group) {
  const issued = issuesHtml(site, group);
  return { sheets: [{ name: `${DOC_GROUPS[group]}台帳`, html: ledgerHtml(site, group), landscape: true }, ...(issued ? [{ name: '発行の記録', html: issued, landscape: true }] : [])], plain: () => ledgerWorkbook(site, group) };
}
export function docXl(site, doc, rev = null) {
  const tpl = TEMPLATES[doc.tpl];
  if (!tpl || OWN_FORM.includes(doc.tpl)) return null;
  return { sheets: [{ name: tpl.name || doc.type || '資料', html: docHtml(site, doc, rev), landscape: !!tpl.landscape }], plain: () => docWorkbook(site, doc, rev) };
}
