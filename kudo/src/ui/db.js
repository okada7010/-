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
