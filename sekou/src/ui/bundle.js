// 「保存」で、これまでに作った資料を Excel と PDF にして、現場ファイル（zip）の「資料」フォルダに入れる
import { bundleJobs } from '../core/bundle.js';
import { toBuffer } from '../core/xlsx.js';
import { htmlToPages } from './pdfout.js';
import { imagesToPdf } from '../core/pdf.js';
import { photoUrls, photoBytes, hkPhotoBytes, albumUrls } from './photo.js';
import { sealPng, sealPngs } from './seal.js';
import { reportWorkbook } from './html_xlsx.js';

// onStep(済んだ数, 全部の数, いま作っている資料の名前)
// ids：作る資料（無ければ、全部）　merge：PDF だけを、1つのファイルにつなげる（Excel は作らない）
// 返す値：{ docs: [{ path, data }], failed: [作れなかった資料の名前] }。merge のときの docs は、PDF 1つ
export async function buildDocs(ctx, site, onStep = () => {}, { ids = null, merge = false, title = '' } = {}) {
  const jobs = bundleJobs(site).filter(j => !ids || ids.includes(j.id)), docs = [], failed = [], pages = [];
  const total = jobs.reduce((n, j) => n + (j.html ? 1 : 0) + (j.wb && !merge ? 1 : 0), 0);
  let done = 0, pdfOff = false;
  for (const j of jobs) {
    let opt = j.daily && (j.daily.photos || []).length ? { urls: await photoUrls(ctx, j.daily), bytes: await photoBytes(ctx, j.daily) } : {};
    if (j.kind !== 'album' && j.photos && j.photos.length) opt = { urls: await photoUrls(ctx, { photos: j.photos }), bytes: j.crop ? await hkPhotoBytes(ctx, j.body).catch(() => ({})) : await photoBytes(ctx, { photos: j.photos }) }; // 作業報告書の写真
    if (j.kind === 'album') opt = { urls: await albumUrls(ctx, site) };
    if (j.seals?.length) opt.seals = await sealPngs(j.seals);
    if (j.seal) opt.seal = await sealPng(j.seal);
    if (j.wb && !merge) {
      onStep(done, total, `${j.title}（Excel）`);
      try { docs.push({ path: `${j.folder}/${j.name}.xlsx`, data: await toBuffer(j.xl ? await reportWorkbook({ ...j.xl(opt), plain: () => j.wb(opt) }) : j.wb(opt)) }); } // xl：帳票と同じ見た目の Excel
      catch { failed.push(`${j.title}（Excel）`); }
      done++;
    }
    if (j.html) {
      onStep(done, total, `${j.title}（PDF）`);
      if (pdfOff) failed.push(`${j.title}（PDF）`);
      else {
        try { 
          const ps = await htmlToPages(j.html(opt), { landscape: j.landscape, paper: j.paper, fit: j.fit });
          if (merge) pages.push(...ps); else docs.push({ path: `${j.folder}/${j.name}.pdf`, data: imagesToPdf(ps, { title: j.title }) });
        }
        catch (e) {
          failed.push(`${j.title}（PDF）`);
          if (e?.name === 'SecurityError') pdfOff = true; // このブラウザでは、帳票を画像にできない（以降の PDF は作らない）
        }
      }
      done++;
    }
    await new Promise(r => setTimeout(r)); // 画面（進み具合）を描かせる
  }
  if (merge && pages.length) docs.push({ path: '', data: imagesToPdf(pages, { title }) });
  onStep(total, total, '');
  return { docs, failed, total };
}
