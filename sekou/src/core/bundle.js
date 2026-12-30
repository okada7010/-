// 「保存」で、現場ファイル（zip）の「資料」フォルダに入れる、これまでに作った資料の一覧。
//   1件ごとに、PDF にする帳票（html）と、Excel（wb）を返す。入れていないもの（工程表がない、日報がない…）は出さない
//   返す値：[{ folder, name（拡張子なし）, title, html(opt) → 帳票の HTML ／ null, wb(opt) → Excel のブック ／ null, xl(opt) → 帳票と同じ見た目の Excel の決まり（report_xlsx.js）／ null, landscape, paper, fit, daily（日報なら、その日報）}]
//   html は、長い資料（写真台帳）では、何枚かずつに分けた HTML の配列を返す
//   xl があるものは、帳票（html）をそのまま Excel にする（押印欄・印・写真も同じ位置）。帳票を絵にできないブラウザでは、wb（表だけの Excel）で出す
//   opt：{ urls: { 写真の id: data URL }, bytes: { 写真の id: Uint8Array } }（日報・作業報告書の写真）
//   kind：資料の種類（まとめて出すときの組分け）　id：この一覧の中の見分け　board：写真に黒板の欄を重ねるとき、写真ごとの行を返す関数（写真台帳）
//   photos：その資料に貼った写真（作業報告書・写真台帳）。crop が true なら、Excel には大きさをそろえた（端を切った）写真を渡す
import { safeName, fmtYM } from './util.js';
import { DOC_GROUPS } from './model.js';
import { TEMPLATES } from './templates.js';
import { revLabel } from './docs.js';
import { infoHtml, scheduleHtml, dailyHtml, monthlyHtml, todoHtml, ledgerHtml, issueHtml, docHtml } from './report.js';
import { infoWorkbook, scheduleWorkbook, dailyWorkbook, monthlyWorkbook, todoWorkbook, ledgerWorkbook } from './xlsx.js';
import { docWorkbook } from './forms_xlsx.js';
import { hkFileName } from './houkoku.js';
import { meisaiFileName } from './meisai.js';
import { docSeals, scheduleSeals } from './stamps.js';
import { isTaisei } from './taisei.js';
import { infoXl, dailyXl, monthlyXl, todoXl, ledgerXl, docXl, scheduleXl, albumXl } from './report_xlsx.js';
import { albumHtml, albumRanges, boardLines } from './album.js';

export const BUNDLE_DIR = '資料';

export function bundleJobs(site) {
  const jobs = [], used = new Set();
  const add = (folder, name, job) => {
    let n = safeName(name) || '名称なし';
    for (let k = 2; used.has(`${folder}/${n}`); k++) n = `${safeName(name) || '名称なし'}(${k})`;
    used.add(`${folder}/${n}`);
    jobs.push({ folder, name: n, title: name, html: null, wb: null, xl: null, landscape: false, paper: 'A4', fit: false, daily: null, seal: '', photos: null, seals: [], id: `${folder}/${n}`, kind: 'doc', ...job }); // seals：Excel の押印欄に貼る印の、名前（seal は、作成者）
  };
  const info = site.info || {};
  if (Object.values(info).some(v => (Array.isArray(v) ? v.length : String(v ?? '').trim()))) add('01_現場情報', '現場情報', { kind: 'info', html: () => infoHtml(site), wb: () => infoWorkbook(site), xl: () => infoXl(site) });
  for (const s of site.schedules || []) {
    if (!(s.tasks || []).some(t => String(t.name || '').trim())) continue;
    const day = s.unit === 'day';
    add('02_工程表', s.name || '工程表', { kind: 'sched', html: () => scheduleHtml(site, s), wb: o => scheduleWorkbook(site, s, { seal: o?.seal, seals: o?.seals }), seals: scheduleSeals(site, s), xl: day ? null : () => scheduleXl(site, s), seal: day ? String(s.author || '').trim() || site.info.tanto || '' : '', landscape: true, paper: day ? 'A3' : 'A4', fit: day });
  }
  const daily = [...(site.daily || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const d of daily) {
    add('03_日報', `日報_${d.date || '日付なし'}`, { kind: 'daily', daily: d, html: o => dailyHtml(site, d, 'houkoku', { photos: o?.urls }), wb: o => dailyWorkbook(site, d, { photos: o?.bytes }), xl: o => dailyXl(site, d, o || {}) });
  }
  for (const ym of [...new Set(daily.map(d => String(d.date || '').slice(0, 7)).filter(x => /^\d{4}-\d{2}$/.test(x)))]) {
    add('04_月報', `工事月報_${fmtYM(ym)}`, { kind: 'monthly', html: () => monthlyHtml(site, ym), wb: () => monthlyWorkbook(site, ym), xl: () => monthlyXl(site, ym) });
  }
  if ((site.todos || []).length) add('05_TODO', '課題管理表（TODO）', { kind: 'todo', html: () => todoHtml(site, site.todos), wb: () => todoWorkbook(site, site.todos), xl: () => todoXl(site, site.todos), landscape: true });
  for (const [g, label] of Object.entries(DOC_GROUPS)) {
    if ((site.docs || []).some(d => d.group === g)) add('06_台帳', `${label}台帳`, { kind: 'ledger', html: () => ledgerHtml(site, g), wb: () => ledgerWorkbook(site, g), xl: () => ledgerXl(site, g), landscape: true });
  }
  for (const d of site.docs || []) {
    const tpl = TEMPLATES[d.tpl];
    if (!tpl) continue; // 取り込んだファイルは、zip の files に元のまま入る
    if (d.tpl === 'meisai') { add('07_施工資料', meisaiFileName(d.cur.body || {}), { kind: 'meisai', html: () => docHtml(site, d), wb: o => docWorkbook(site, d, null, { seal: o?.seal, seals: o?.seals }), seal: d.cur.by || site.info.tanto || '', seals: docSeals(site, d) }); continue; }
    if (isTaisei(d.tpl)) { add('07_施工資料', [d.no, d.title || tpl.name, revLabel(d.cur.rev)].filter(Boolean).join('_'), { kind: d.tpl, html: () => docHtml(site, d), wb: o => docWorkbook(site, d, null, { seals: o?.seals }), seals: docSeals(site, d), landscape: tpl.landscape, paper: tpl.papers?.[0] || 'A4' }); continue; }   // 施工体制の様式（台帳・体系図・名簿は A3 横）
    if (d.tpl === 'houkoku') { // 作業報告書：決まりのファイル名（Excel と PDF は同じ名前）。1ページ（入りきらなければ2ページ目に続く。部品使用明細は、最後のページの下）
      add('07_施工資料', hkFileName(d.cur.body || {}), { kind: 'houkoku', html: o => docHtml(site, d, null, { photos: o?.urls }), wb: o => docWorkbook(site, d, null, { seal: o?.seal, seals: o?.seals, photos: o?.bytes }), seals: docSeals(site, d), seal: d.cur.by || site.info.tanto || '', photos: d.cur.body?.photos || [], crop: true, body: d.cur.body });   // ページは、帳票の中で分かれている
      continue;
    }
    add('07_施工資料', [d.no, d.title || tpl.name, revLabel(d.cur.rev)].filter(Boolean).join('_'), { kind: d.tpl, html: () => docHtml(site, d), wb: o => docWorkbook(site, d, null, { seal: o?.seal, seals: o?.seals }), seals: docSeals(site, d), xl: docXl(site, d) ? () => docXl(site, d) : null, seal: d.tpl === 'shiji' || d.tpl === 'ky' ? d.cur.by || site.info.tanto || '' : '', landscape: !!tpl.landscape, fit: !!tpl.onePage });
  }
  if ((site.album?.items || []).length) add('09_工事写真', '工事写真台帳', { kind: 'album', html: o => albumRanges(site, 4).map(pages => albumHtml(site, { urls: o?.urls, pages })), wb: () => { throw new Error('写真台帳は、帳票を絵にできないブラウザでは Excel にできません。'); }, xl: o => albumXl(site, o || {}), photos: site.album.items, board: site.album.board ? x => boardLines(site, x) : null });
  for (const x of site.issues || []) add('08_発行', `図書発行通知書_${x.no || ''}`, { kind: 'issue', html: () => issueHtml(site, x) });
  return jobs;
}

// 「まとめて出す」の組：最初に選んでおく資料（あとから、1件ずつ外せる・足せる）
const SETS = [
  { k: 'before', label: '着工前の提出', kinds: ['info', 'sched', 'keikaku', 'youryou', 'tejun', 'daicho', 'taikeizu', 'saishita', 'meibo', 'shiji', 'ky'] },
  { k: 'after', label: '完了の提出', kinds: ['sched', 'daily', 'monthly', 'meisai', 'houkoku', 'kanryo', 'album'] },
  { k: 'all', label: '全部', kinds: null }
];
export const outSets = jobs => SETS.map(({ k, label, kinds }) => ({ k, label, ids: jobs.filter(j => !kinds || kinds.includes(j.kind)).map(j => j.id) }));
