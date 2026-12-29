// 現場ファイル（zip）：genba.json ＋ files/（取り込んだファイル・日報の写真）＋ 資料/（作った資料の Excel・PDF。見るためのもので、開くときは読まない）
import JSZip from 'jszip';
import { normalizeSite, siteLabel } from './model.js';
import { safeName } from './util.js';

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
  if (!data || typeof data.site !== 'object' || !data.site || Array.isArray(data.site)) throw new Error('現場ファイルの中身（genba.json）に現場のデータがありません。');
  const files = [], lost = [];   // lost：壊れていて読めなかった添付の名前（1つ壊れていても、ほかは開く）
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || !path.startsWith('files/')) continue;
    const base = path.slice(6), k = base.indexOf('_');
    const name = k > 0 ? base.slice(k + 1) : base;
    try { files.push({ id: k > 0 ? base.slice(0, k) : base, name, data: await entry.async('uint8array') }); } catch { lost.push(name); }
  }
  return { site: normalizeSite(data.site), files, lost };
}

// JSON のファイル（genba.json など）→ 現場。現場のデータの形でなければ、わかる文で断る（空の現場を作らない）
export function siteFromJson(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('このファイル（JSON）は、壊れていて読めません。'); }
  const s = j?.site ?? j, obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(s) || !(obj(s.info) || ['schedules', 'daily', 'todos', 'docs'].some(k => Array.isArray(s[k])))) throw new Error('現場ファイルではありません（中に、現場のデータがありません）。');
  return normalizeSite(s);
}

// 「保存」のファイル名。同じ名前の現場がほかにあるときは、現場ごとの印を付ける（保存先のフォルダで、別の現場のファイルを上書きしないように）
export function zipNameOf(sites, site, iso) {
  const name = safeName(siteLabel(site)), twin = sites.some(x => x.id !== site.id && safeName(siteLabel(x)) === name);
  return `${name}${twin ? `_${String(site.id).slice(-4)}` : ''}_${iso.replace(/-/g, '')}.zip`;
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

// 全部の現場を1つの zip にまとめる（バックアップ用）。items: [{ site, files, docs, label }]　app：現場ではない設定（appset.js）
// 中身：zenbu.json（一覧・設定）＋ genba/（現場ごとの現場ファイル。1つずつ取り出して「開く」こともできる）＋ 資料/番号_現場名/（Excel・PDF。見るためのもので、開くときは読まない）
export async function packAll(items, app = {}) {
  const zip = new JSZip();
  const list = [];
  for (const [n, it] of (items || []).entries()) {
    const no = String(n + 1).padStart(3, '0'), path = `genba/${no}_${safe(it.site.id)}.zip`;
    zip.file(path, await packSite(it.site, it.files || []), { compression: 'STORE' });
    for (const d of it.docs || []) zip.file([DOCS_DIR, `${no}_${String(it.label || it.site.id).slice(0, 40).replace(/[. 　]+$/, '')}`, ...String(d.path).split('/')].map(safe).join('/'), d.data);
    list.push({ id: it.site.id, path });
  }
  zip.file('zenbu.json', JSON.stringify({ app: 'sekou-shiryo', ver: 1, kind: 'all', sites: list, set: app }, null, 1));
  return zip.generateAsync({ type: 'uint8array' });
}

// 現場ファイル（1現場）でも、全部の現場のファイルでも読む。{ kind: 'site' | 'all', items: [{ site, files }], failed: [読めなかった現場のファイル名], app: 設定 }
// 全部の現場のファイルは、中の1つが壊れていても、読める現場は読む
export async function unpackAny(buf) {
  let zip;
  try { zip = await JSZip.loadAsync(buf); }
  catch { throw new Error('現場ファイル（zip）として読めません。このツールの「保存」で作ったファイルを選んでください。'); }
  if (!zip.file('zenbu.json')) return { kind: 'site', items: [await unpackSite(buf)], failed: [] };
  const items = [], failed = [];
  const app = await zip.file('zenbu.json').async('string').then(t => JSON.parse(t).set || {}).catch(() => ({}));
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/^genba\/[^/]+\.zip$/.test(path)) continue;
    try { items.push(await unpackSite(await entry.async('uint8array'))); }
    catch { failed.push(path.slice('genba/'.length)); }
  }
  if (!items.length) throw new Error(failed.length ? '全部の現場のファイルですが、中に読める現場がありません（壊れています）。' : '全部の現場のファイルですが、中に現場がありません。');
  return { kind: 'all', items, failed, app };
}
