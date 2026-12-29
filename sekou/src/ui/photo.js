// 日報・作業報告書の写真：取り込むときに小さくして（長い辺 1600px・JPEG）、ブラウザの中のファイル置き場に入れる
import { PHOTO_MAX } from '../core/daily.js';
import { hkLayout } from '../core/houkoku.js';
import { exifDate } from '../core/exif.js';
import { boardLines, boardLayout } from '../core/album.js';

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

// 画面に出す小さい絵。写真の置き場所（URL）は、絵を読み終えたら放す（放さないと、開くたびにメモリが増える）
export function thumb(blob, alt) {
  const img = document.createElement('img'), url = URL.createObjectURL(blob), free = () => URL.revokeObjectURL(url);
  img.alt = alt; img.onload = free; img.onerror = free; img.src = url;
  return img;
}

// 写真を足す（d：日報、または作業報告書の本文。max：枚数の上限）。足した枚数と、入りきらなかった枚数・読めなかった写真の名前を返す（読めない写真があっても、残りは入れる）
export async function addPhotos(ctx, d, fileList, max = PHOTO_MAX) {
  d.photos = Array.isArray(d.photos) ? d.photos : [];
  const files = [...fileList], room = Math.max(0, max - d.photos.length);
  let added = 0; const bad = [];
  for (const f of files.slice(0, room)) {
    let img; try { img = await shrinkImage(f); } catch { bad.push(f.name); continue; }
    const { blob, w, h } = img;
    const name = String(f.name || '写真').replace(/\.[A-Za-z0-9]{1,8}$/, '') + '.jpg';
    const meta = await ctx.files.add(new File([blob], name, { type: 'image/jpeg' }));
    const taken = exifDate(new Uint8Array(await f.slice(0, 262144).arrayBuffer()));   // 撮影日時（小さくすると消えるので、元の写真から読んでおく）
    d.photos.push({ id: meta.id, name, cap: '', w, h, ...(taken ? { taken } : {}) });
    added++;
  }
  return { added, over: files.length - Math.min(files.length, room), bad };
}
// 写真を入れたあとの知らせ：[文, 種類]。何も無ければ null
export function photoNote({ added, over, bad }, max) {
  const got = added ? `写真を ${added} 枚入れました。` : '', ng = (over ? `写真は ${max} 枚までです。${over} 枚は入れていません。` : '')
    + (bad.length ? `${bad.length} 枚は、画像として読めませんでした（JPEG・PNG などを選んでください。iPhone の HEIC は、JPEG に直してから入れてください）：${bad.slice(0, 3).join('、')}` : '');
  return ng ? [(bad.length ? got : '') + ng, 'err'] : got ? [got] : null;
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

const jpegOf = (cv, name) => new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error(`「${name}」を書き出せませんでした。`))), 'image/jpeg', QUALITY));

// 写真を右へ 90 度回す（横倒しの写真を起こす）。回した絵を新しいファイルとして入れ、p を書き換える。返す値：前のファイルの id（使わなくなったら消す）
export async function rotatePhoto(ctx, p) {
  const blob = await ctx.files.blob(p.id).catch(() => null);
  if (!blob) throw new Error('写真のファイルが見つかりません。');
  const bmp = await createImageBitmap(blob);
  const cv = document.createElement('canvas');
  cv.width = bmp.height; cv.height = bmp.width;
  const g = cv.getContext('2d');
  g.translate(cv.width, 0); g.rotate(Math.PI / 2); g.drawImage(bmp, 0, 0);
  bmp.close?.();
  const meta = await ctx.files.add(new File([await jpegOf(cv, p.name)], p.name || '写真.jpg', { type: 'image/jpeg' }));
  const old = p.id;
  Object.assign(p, { id: meta.id, src: p.src || old, w: cv.width, h: cv.height });   // src：もとの写真（台帳で、同じ写真を2回入れないため）
  return old;
}

// 作業報告書の Excel に入れる形：{ 写真の id: Uint8Array }。大きさをそろえる写真は、まん中を残して、端を切る（引き伸ばさない。帳票の印刷・PDF と同じ見え方）
export async function hkPhotoBytes(ctx, body) {
  const ph = hkLayout(body || {}).photo, out = {};
  for (const p of body?.photos || []) {
    const blob = await ctx.files.blob(p.id).catch(() => null);
    if (!blob) continue;
    const r = p.w > 0 && p.h > 0 ? p.w / p.h : 0;
    if (ph?.same && r && Math.abs(r / ph.base - 1) > 0.005) {
      const bmp = await createImageBitmap(blob);
      const w = Math.round(Math.min(bmp.width, bmp.height * ph.base)), hh = Math.round(Math.min(bmp.height, bmp.width / ph.base));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = hh;
      cv.getContext('2d').drawImage(bmp, Math.round((bmp.width - w) / 2), Math.round((bmp.height - hh) / 2), w, hh, 0, 0, w, hh);
      bmp.close?.();
      out[p.id] = new Uint8Array(await (await jpegOf(cv, p.name)).arrayBuffer());
    } else out[p.id] = new Uint8Array(await blob.arrayBuffer());
  }
  return out;
}

// 写真の左下に、黒板の欄を重ねる（出力する絵だけ。取り込んだ写真のファイルは変えない）
function drawBoard(g, W, H, lines) {
  const font = f => `${f}px "Meiryo UI", "Meiryo", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", sans-serif`;
  const { f, lab, pad, lh, step, bw, rows, hs, bh, x, y } = boardLayout((n, t) => { g.font = font(n); return g.measureText(t).width; }, W, H, lines);
  g.font = font(f);
  g.fillStyle = '#1f4d3a'; g.fillRect(x, y, bw, bh);
  g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, f / 14); g.strokeRect(x, y, bw, bh);
  g.beginPath(); g.moveTo(x + lab, y); g.lineTo(x + lab, y + bh);
  let at = y;
  hs.forEach((h, k) => { if (k) { g.moveTo(x, at); g.lineTo(x + bw, at); } at += h; });
  g.stroke();
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; at = y;
  rows.forEach(([k, vs], n) => { g.fillText(k, x + pad, at + hs[n] / 2); vs.forEach((v, j) => g.fillText(v, x + lab + pad, at + lh / 2 + j * step)); at += hs[n]; });
}
// 写真台帳に入れる形：{ 写真の id: data URL }。貼る大きさに合わせて小さくし、設定があれば黒板の欄を重ねる
export async function albumUrls(ctx, site) {
  const a = site.album, long = a.per === 2 ? 1300 : 1000, out = {};
  for (const x of a.items) {
    const blob = await ctx.files.blob(x.id).catch(() => null), bmp = blob && await createImageBitmap(blob).catch(() => null);
    if (!bmp) continue;
    const k = Math.min(1, long / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d');
    g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
    if (a.board) drawBoard(g, cv.width, cv.height, boardLines(site, x));
    out[x.id] = cv.toDataURL('image/jpeg', 0.85); cv.width = cv.height = 0;
  }
  return out;
}
