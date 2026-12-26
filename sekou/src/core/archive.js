// 現場ファイル（zip）：genba.json ＋ files/（取り込んだファイル・日報の写真）＋ 資料/（作った資料の Excel・PDF。見るためのもので、開くときは読まない）
import JSZip from 'jszip';
import { normalizeSite } from './model.js';

export const DOCS_DIR = '資料';
const safe = s => String(s || 'file').replace(/[\\/:*?"<>|\r\n\t]/g, '_');

// files: [{id, name, data: Uint8Array | ArrayBuffer | Blob}]　docs: [{ path（資料フォルダの中の場所）, data }]
export async function packSite(site, files = [], docs = []) {
  const zip = new JSZip();
  zip.file('genba.json', JSON.stringify({ app: 'sekou-shiryo', ver: 1, site }, null, 1));
  for (const f of files) zip.file(`files/${f.id}_${safe(f.name)}`, f.data);
  for (const d of docs) zip.file(`${DOCS_DIR}/${String(d.path).split('/').map(safe).join('/')}`, d.data);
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

// 全部の現場を1つの zip にまとめる（バックアップ用）。items: [{ site, files }]
// 中身：zenbu.json（一覧）＋ genba/（現場ごとの現場ファイル。1つずつ取り出して「開く」こともできる）
export async function packAll(items) {
  const zip = new JSZip();
  const list = [];
  for (const [n, it] of (items || []).entries()) {
    const path = `genba/${String(n + 1).padStart(3, '0')}_${safe(it.site.id)}.zip`;
    zip.file(path, await packSite(it.site, it.files || []), { compression: 'STORE' });
    list.push({ id: it.site.id, path });
  }
  zip.file('zenbu.json', JSON.stringify({ app: 'sekou-shiryo', ver: 1, kind: 'all', sites: list }, null, 1));
  return zip.generateAsync({ type: 'uint8array' });
}

// 現場ファイル（1現場）でも、全部の現場のファイルでも読む。{ kind: 'site' | 'all', items: [{ site, files }], failed: [読めなかった現場のファイル名] }
// 全部の現場のファイルは、中の1つが壊れていても、読める現場は読む
export async function unpackAny(buf) {
  let zip;
  try { zip = await JSZip.loadAsync(buf); }
  catch { throw new Error('現場ファイル（zip）として読めません。このツールの「保存」で作ったファイルを選んでください。'); }
  if (!zip.file('zenbu.json')) return { kind: 'site', items: [await unpackSite(buf)], failed: [] };
  const items = [], failed = [];
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/^genba\/[^/]+\.zip$/.test(path)) continue;
    try { items.push(await unpackSite(await entry.async('uint8array'))); }
    catch { failed.push(path.slice('genba/'.length)); }
  }
  if (!items.length) throw new Error(failed.length ? '全部の現場のファイルですが、中に読める現場がありません（壊れています）。' : '全部の現場のファイルですが、中に現場がありません。');
  return { kind: 'all', items, failed };
}
