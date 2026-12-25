// 現場ファイル（zip）：genba.json ＋ files/（取り込んだファイル）
import JSZip from 'jszip';
import { normalizeSite } from './model.js';

const safe = s => String(s || 'file').replace(/[\\/:*?"<>|\r\n\t]/g, '_');

// files: [{id, name, data: Uint8Array | ArrayBuffer | Blob}]
export async function packSite(site, files = []) {
  const zip = new JSZip();
  zip.file('genba.json', JSON.stringify({ app: 'sekou-shiryo', ver: 1, site }, null, 1));
  for (const f of files) zip.file(`files/${f.id}_${safe(f.name)}`, f.data);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export async function unpackSite(buf) {
  let zip;
  try { zip = await JSZip.loadAsync(buf); }
  catch { throw new Error('現場ファイル（zip）として読めません。このツールの「保存」で作ったファイルを選んでください。'); }
  const j = zip.file('genba.json');
  if (!j) throw new Error('現場ファイルではありません（中に genba.json がありません）。');
  let data;
  try { data = JSON.parse(await j.async('string')); }
  catch { throw new Error('現場ファイルの中身（genba.json）が壊れています。'); }
  if (!data || typeof data.site !== 'object' || !data.site) throw new Error('現場ファイルの中身（genba.json）に現場のデータがありません。');
  const files = [];
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || !path.startsWith('files/')) continue;
    const base = path.slice(6), k = base.indexOf('_');
    files.push({ id: k > 0 ? base.slice(0, k) : base, name: k > 0 ? base.slice(k + 1) : base, data: await entry.async('uint8array') });
  }
  return { site: normalizeSite(data.site), files };
}

// 取り込んだファイルを、種別ごとのフォルダに分けた zip にする。items: [{folder, name, data}]
export async function zipFiles(items) {
  const zip = new JSZip();
  const used = new Set();
  for (const it of items) {
    let path = `${safe(it.folder)}/${safe(it.name)}`;
    for (let n = 2; used.has(path); n++) path = `${safe(it.folder)}/${safe(it.name).replace(/(\.[A-Za-z0-9]{1,8})?$/, `(${n})$1`)}`;
    used.add(path);
    zip.file(path, it.data);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
