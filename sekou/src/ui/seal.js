// 作成者の印を、Excel に貼るための PNG にする（SVG → 画像 → canvas）
import { sealSvg, sealText } from '../core/seal.js';

const cache = new Map();

// 返す値：PNG の中身（Uint8Array）。名前が空・絵にできないときは null（印なしで出す）
export async function sealPng(name, px = 220) {
  const t = sealText(name);
  if (!t) return null;
  if (cache.has(t)) return cache.get(t);
  try {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sealSvg(name, { px }));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = px; c.height = px;
    c.getContext('2d').drawImage(img, 0, 0, px, px);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    cache.set(t, bytes);
    return bytes;
  } catch {
    return null;
  }
}

// 名前ごとの印の絵：{ 氏名: PNG }（絵にできない名前は、入れない）
export async function sealPngs(names) {
  const o = {};
  for (const n of names || []) { const p = await sealPng(n); if (p) o[n] = p; }
  return o;
}
