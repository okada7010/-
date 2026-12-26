// 「保存」で、現場ファイル（zip）の「資料」フォルダに入れる、これまでに作った資料の一覧。
//   1件ごとに、PDF にする帳票（html）と、Excel（wb）を返す。入れていないもの（工程表がない、日報がない…）は出さない
//   返す値：[{ folder, name（拡張子なし）, title, html(opt) → 帳票の HTML ／ null, wb(opt) → Excel のブック ／ null, xl(opt) → 帳票と同じ見た目の Excel の決まり（report_xlsx.js）／ null, landscape, paper, fit, daily（日報なら、その日報）}]
//   xl があるものは、帳票（html）をそのまま Excel にする（押印欄・印・写真も同じ位置）。帳票を絵にできないブラウザでは、wb（表だけの Excel）で出す
//   opt：{ urls: { 写真の id: data URL }, bytes: { 写真の id: Uint8Array } }（日報・作業報告書の写真）
//   photos：その資料に貼った写真（作業報告書）。crop が true なら、Excel には大きさをそろえた（端を切った）写真を渡す
import { safeName, fmtYM } from './util.js';
import { DOC_GROUPS } from './model.js';
import { TEMPLATES } from './templates.js';
import { revLabel } from './docs.js';
import { infoHtml, scheduleHtml, dailyHtml, monthlyHtml, todoHtml, ledgerHtml, issueHtml, docHtml } from './report.js';
import { infoWorkbook, scheduleWorkbook, dailyWorkbook, monthlyWorkbook, todoWorkbook, ledgerWorkbook } from './xlsx.js';
import { docWorkbook } from './forms_xlsx.js';
import { hkFileName } from './houkoku.js';
import { infoXl, dailyXl, monthlyXl, todoXl, ledgerXl, docXl, scheduleXl } from './report_xlsx.js';

export const BUNDLE_DIR = '資料';

export function bundleJobs(site) {
  const jobs = [], used = new Set();
  const add = (folder, name, job) => {
    let n = safeName(name) || '名称なし';
    for (let k = 2; used.has(`${folder}/${n}`); k++) n = `${safeName(name) || '名称なし'}(${k})`;
    used.add(`${folder}/${n}`);
    jobs.push({ folder, name: n, title: name, html: null, wb: null, xl: null, landscape: false, paper: 'A4', fit: false, daily: null, seal: '', photos: null, ...job }); // seal：Excel の押印欄に印を貼るときの、作成者の名前
  };
  const info = site.info || {};
  if (Object.values(info).some(v => (Array.isArray(v) ? v.length : String(v ?? '').trim()))) add('01_現場情報', '現場情報', { html: () => infoHtml(site), wb: () => infoWorkbook(site), xl: () => infoXl(site) });
  for (const s of site.schedules || []) {
    if (!(s.tasks || []).some(t => String(t.name || '').trim())) continue;
    const day = s.unit === 'day';
    add('02_工程表', s.name || '工程表', { html: () => scheduleHtml(site, s), wb: o => scheduleWorkbook(site, s, { seal: o?.seal }), xl: day ? null : () => scheduleXl(site, s), seal: day ? String(s.author || '').trim() || site.info.tanto || '' : '', landscape: true, paper: day ? 'A3' : 'A4', fit: day });
  }
  const daily = [...(site.daily || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const d of daily) {
    add('03_日報', `日報_${d.date || '日付なし'}`, { daily: d, html: o => dailyHtml(site, d, 'houkoku', { photos: o?.urls }), wb: o => dailyWorkbook(site, d, { photos: o?.bytes }), xl: o => dailyXl(site, d, o || {}) });
  }
  for (const ym of [...new Set(daily.map(d => String(d.date || '').slice(0, 7)).filter(x => /^\d{4}-\d{2}$/.test(x)))]) {
    add('04_月報', `工事月報_${fmtYM(ym)}`, { html: () => monthlyHtml(site, ym), wb: () => monthlyWorkbook(site, ym), xl: () => monthlyXl(site, ym) });
  }
  if ((site.todos || []).length) add('05_TODO', '課題管理表（TODO）', { html: () => todoHtml(site, site.todos), wb: () => todoWorkbook(site, site.todos), xl: () => todoXl(site, site.todos), landscape: true });
  for (const [g, label] of Object.entries(DOC_GROUPS)) {
    if ((site.docs || []).some(d => d.group === g)) add('06_台帳', `${label}台帳`, { html: () => ledgerHtml(site, g), wb: () => ledgerWorkbook(site, g), xl: () => ledgerXl(site, g), landscape: true });
  }
  for (const d of site.docs || []) {
    const tpl = TEMPLATES[d.tpl];
    if (!tpl) continue; // 取り込んだファイルは、zip の files に元のまま入る
    if (d.tpl === 'houkoku') { // 作業報告書：決まりのファイル名（Excel と PDF は同じ名前）。1ページ（入りきらなければ2ページ目に続く。＋別紙）
      add('07_施工資料', hkFileName(d.cur.body || {}), { html: o => docHtml(site, d, null, { photos: o?.urls }), wb: o => docWorkbook(site, d, null, { seal: o?.seal, photos: o?.bytes }), seal: d.cur.by || site.info.tanto || '', photos: d.cur.body?.photos || [], crop: true, body: d.cur.body });   // 行が多いときは、帳票そのものが縮む。別紙（部品使用明細）があれば2ページ
      continue;
    }
    add('07_施工資料', [d.no, d.title || tpl.name, revLabel(d.cur.rev)].filter(Boolean).join('_'), { html: () => docHtml(site, d), wb: o => docWorkbook(site, d, null, { seal: o?.seal }), xl: docXl(site, d) ? () => docXl(site, d) : null, seal: d.tpl === 'shiji' || d.tpl === 'ky' ? d.cur.by || site.info.tanto || '' : '', landscape: !!tpl.landscape, fit: !!tpl.onePage });
  }
  for (const x of site.issues || []) add('08_発行', `図書発行通知書_${x.no || ''}`, { html: () => issueHtml(site, x) });
  return jobs;
}
