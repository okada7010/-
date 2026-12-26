// 日報の写真：取り込むときに小さくして（長い辺 1600px・JPEG）、ブラウザの中のファイル置き場に入れる
import { PHOTO_MAX } from '../core/daily.js';

const LONG = 1600, QUALITY = 0.85;

// 画像ファイル → { blob, w, h }。読めない画像は、わかる文で知らせる
export async function shrinkImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error(`「${file.name}」は画像として読めません（JPEG・PNG などを選んでください。iPhone の HEIC は、JPEG に直してから入れてください）。`); }
  const k = Math.min(1, LONG / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); // 透明の部分は白にする（JPEG にするため）
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', QUALITY));
  if (!blob) throw new Error(`「${file.name}」を取り込めませんでした。`);
  return { blob, w, h };
}

// 写真を日報に足す。足した枚数と、入りきらなかった枚数を返す
export async function addPhotos(ctx, d, fileList) {
  d.photos = Array.isArray(d.photos) ? d.photos : [];
  const files = [...fileList], room = Math.max(0, PHOTO_MAX - d.photos.length);
  let added = 0;
  for (const f of files.slice(0, room)) {
    const { blob, w, h } = await shrinkImage(f);
    const name = String(f.name || '写真').replace(/\.[A-Za-z0-9]{1,8}$/, '') + '.jpg';
    const meta = await ctx.files.add(new File([blob], name, { type: 'image/jpeg' }));
    d.photos.push({ id: meta.id, name, cap: '', w, h });
    added++;
  }
  return { added, over: files.length - Math.min(files.length, room) };
}

const dataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

// 帳票（印刷・PDF）に入れる形：{ 写真の id: data URL }
export async function photoUrls(ctx, d) {
  const out = {};
  for (const p of d?.photos || []) { const b = await ctx.files.blob(p.id).catch(() => null); if (b) out[p.id] = await dataUrl(b); }
  return out;
}
// Excel に入れる形：{ 写真の id: Uint8Array }
export async function photoBytes(ctx, d) {
  const out = {};
  for (const p of d?.photos || []) { const b = await ctx.files.blob(p.id).catch(() => null); if (b) out[p.id] = new Uint8Array(await b.arrayBuffer()); }
  return out;
}
