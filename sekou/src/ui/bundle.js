// 「保存」で、これまでに作った資料を Excel と PDF にして、現場ファイル（zip）の「資料」フォルダに入れる
import { bundleJobs } from '../core/bundle.js';
import { toBuffer } from '../core/xlsx.js';
import { htmlToPdf } from './pdfout.js';
import { photoUrls, photoBytes, hkPhotoBytes } from './photo.js';
import { sealPng } from './seal.js';
import { reportWorkbook } from './html_xlsx.js';

// onStep(済んだ数, 全部の数, いま作っている資料の名前)
// 返す値：{ docs: [{ path, data }], failed: [作れなかった資料の名前] }
export async function buildDocs(ctx, site, onStep = () => {}) {
  const jobs = bundleJobs(site), docs = [], failed = [];
  const total = jobs.reduce((n, j) => n + (j.html ? 1 : 0) + (j.wb ? 1 : 0), 0);
  let done = 0, pdfOff = false;
  for (const j of jobs) {
    let opt = j.daily && (j.daily.photos || []).length ? { urls: await photoUrls(ctx, j.daily), bytes: await photoBytes(ctx, j.daily) } : {};
    if (j.photos && j.photos.length) opt = { urls: await photoUrls(ctx, { photos: j.photos }), bytes: j.crop ? await hkPhotoBytes(ctx, j.body).catch(() => ({})) : await photoBytes(ctx, { photos: j.photos }) }; // 作業報告書の写真
    if (j.seal) opt.seal = await sealPng(j.seal);
    if (j.wb) {
      onStep(done, total, `${j.title}（Excel）`);
      try { docs.push({ path: `${j.folder}/${j.name}.xlsx`, data: await toBuffer(j.xl ? await reportWorkbook({ ...j.xl(opt), plain: () => j.wb(opt) }) : j.wb(opt)) }); } // xl：帳票と同じ見た目の Excel
      catch { failed.push(`${j.title}（Excel）`); }
      done++;
    }
    if (j.html) {
      onStep(done, total, `${j.title}（PDF）`);
      if (pdfOff) failed.push(`${j.title}（PDF）`);
      else {
        try { docs.push({ path: `${j.folder}/${j.name}.pdf`, data: await htmlToPdf(j.html(opt), { landscape: j.landscape, paper: j.paper, fit: j.fit, title: j.title }) }); }
        catch (e) {
          failed.push(`${j.title}（PDF）`);
          if (e?.name === 'SecurityError') pdfOff = true; // このブラウザでは、帳票を画像にできない（以降の PDF は作らない）
        }
      }
      done++;
    }
    await new Promise(r => setTimeout(r)); // 画面（進み具合）を描かせる
  }
  onStep(total, total, '');
  return { docs, failed, total };
}
