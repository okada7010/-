// ブラウザの中の保存場所（IndexedDB）。現場のデータ（JSON）と、取り込んだファイル（Blob）を分けて置く
const NAME = 'sekou-shiryo';
let dbp = null;
const mem = { kv: new Map(), files: new Map() }; // IndexedDB が使えないときの代わり（閉じると消える）
export let persistent = true;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    let rq;
    try { rq = indexedDB.open(NAME, 1); } catch (e) { rej(e); return; }
    rq.onupgradeneeded = () => { const db = rq.result; db.createObjectStore('kv'); db.createObjectStore('files'); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  }).catch(() => { persistent = false; return null; });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  if (!db) return fn(null)?.result;
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const rq = fn(t.objectStore(store));
    t.oncomplete = () => res(rq?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('保存できませんでした（ブラウザの保存場所がいっぱいの可能性があります）。'));
  });
}

// 保存場所が足りなくなったときに、ブラウザがこのページのデータを自動で消さないように頼む（許可されたら true）
export async function keep() { try { return !!(await navigator.storage?.persist?.()); } catch { return false; } }
// 使っている量（バイト）・使える量・自動で消されない設定になっているか。分からないものは null
export async function usage() {
  try { const e = await navigator.storage.estimate(); return { used: e.usage ?? null, quota: e.quota ?? null, kept: await navigator.storage.persisted?.() ?? null }; }
  catch { return { used: null, quota: null, kept: null }; }
}
// 小さな覚え書き（保存先のフォルダなど）
export async function getKv(k) { return tx('kv', 'readonly', s => s ? s.get(k) : { result: mem.kv.get(k) }); }
export async function putKv(k, v) { return tx('kv', 'readwrite', s => s ? s.put(v, k) : (mem.kv.set(k, v), null)); }
export async function loadStore() { return tx('kv', 'readonly', s => s ? s.get('store') : { result: mem.kv.get('store') }); }
export async function saveStore(store) {
  const data = JSON.parse(JSON.stringify(store));
  return tx('kv', 'readwrite', s => s ? s.put(data, 'store') : (mem.kv.set('store', data), null));
}
export async function putFile(id, blob) { return tx('files', 'readwrite', s => s ? s.put(blob, id) : (mem.files.set(id, blob), null)); }
export async function getFile(id) { return tx('files', 'readonly', s => s ? s.get(id) : { result: mem.files.get(id) }); }
export async function delKv(k) { return tx('kv', 'readwrite', s => s ? s.delete(k) : (mem.kv.delete(k), null)); }
export async function fileIds() { return tx('files', 'readonly', s => s ? s.getAllKeys() : { result: [...mem.files.keys()] }); }
export async function delFile(id) { return tx('files', 'readwrite', s => s ? s.delete(id) : (mem.files.delete(id), null)); }
