// ブラウザの中の保存場所（IndexedDB。施工管理資料ツールと同じ方式）。
// localStorage は使わない：開いた直後に、中身が空に見えることがあった（Chromium 159 で確認）。空と思って保存すると、前の案件を消してしまう
const NAME = 'kudobu-kentou';
let dbp = null;
const open = () => dbp ||= new Promise((res, rej) => {
  const rq = indexedDB.open(NAME, 1);
  rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
  rq.onsuccess = () => res(rq.result);
  rq.onerror = () => rej(rq.error);
});
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', mode), rq = fn(t.objectStore('kv'));
    t.oncomplete = () => res(rq.result);
    t.onerror = t.onabort = () => rej(t.error || new Error('保存できませんでした。'));
  });
}
export const loadStore = () => tx('readonly', s => s.get('store'));
export const saveStore = data => tx('readwrite', s => s.put(data, 'store'));
// なぞりの元（写真・DXF）。案件とは別の鍵で持つ（元に戻す・自動保存のたびに、写さないため）
export const getImage = id => tx('readonly', s => s.get(`img:${id}`));
export const putImage = (id, text) => tx('readwrite', s => s.put(text, `img:${id}`));
export const newImageId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
// どの案件も使っていない、1日より古いものを消す
export async function sweepImages(used) {
  const keys = await tx('readonly', s => s.getAllKeys()), keep = new Set(used), old = Date.now() - 864e5;
  for (const k of keys) if (String(k).startsWith('img:') && !keep.has(k.slice(4)) && parseInt(k.slice(5, 13), 36) < old) await tx('readwrite', s => s.delete(k));
}
