// ブラウザの中の保存場所（IndexedDB。施工管理資料ツールの db.js と同じ方式）。
// localStorage は使わない：開いた直後に触ると、中身が空に見えることがあり（Chromium 159 で確認）、そのページではもう戻らない。
// 空と思って保存すると、前の図面を消してしまう。
// 以前の版が localStorage に残したデータは、初回に写す（元のデータは消さない）。
const WAIT = 150;     // localStorage に初めて触るまでの間（ms）。50ms 以上あけると、空に見えることはなかった
const LIMIT = 8000;   // 読み込みがこの時間（ms）で終わらなければ、失敗とみなす

// name：データベースの名前　legacy：{ 項目: 以前の localStorage のキー }
export function createBox(name, legacy) {
  let dbp = null;
  let ready = false;          // 読み込めたか。読み込めていない間は、保存しない（空の内容で上書きしないため）
  const taken = new Set();    // 以前のデータの扱いが決まった項目

  const open = () => dbp ||= new Promise((res, rej) => {
    const rq = indexedDB.open(name, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
    rq.onsuccess = () => { rq.result.onclose = () => { dbp = null; }; res(rq.result); };
    rq.onerror = () => rej(rq.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode), out = fn(t.objectStore('kv'));
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error || new Error('保存できませんでした'));
    });
  }
  const write = pairs => tx('readwrite', s => { for (const [k, v] of pairs) s.put(v, k); });
  const movedKey = k => `${k}.moved`;

  async function read() {
    const keys = Object.keys(legacy);
    const rqs = await tx('readonly', s => keys.map(k => [k, s.get(k), s.get(movedKey(k))]));
    const data = {}, late = {}, rest = [];
    for (const [k, v, moved] of rqs) {
      if (v.result !== undefined) data[k] = v.result;
      if (moved.result) taken.add(k); else rest.push(k);
    }
    if (!rest.length) return { data, late };
    // 以前のデータは、見つかるまで毎回さがす（空に見えただけのことがあるので、「無かった」とは記録しない）
    await new Promise(r => setTimeout(r, WAIT));
    for (const k of rest) {
      let old = null;
      try { old = localStorage.getItem(legacy[k]); } catch (e) { /* 使えない設定のブラウザ */ }
      if (old === null) continue;
      if (data[k] === undefined) {
        data[k] = old;
        taken.add(k);
        // 写せなくても、元のデータは残っているので、次に開いたときにまた写す
        try { await write([[k, old], [movedKey(k), true]]); } catch (e) { console.warn(e); }
      } else if (data[k] === old) await settle(k);
      else late[k] = old;     // 前回は空に見えて、別の内容を保存していた。どちらを使うかは、呼び出し側で決める
    }
    return { data, late };
  }
  // 以前のデータの扱いが決まった（次からはさがさない）
  async function settle(k) { taken.add(k); try { await write([[movedKey(k), true]]); } catch (e) { console.warn(e); } }

  return {
    // { data: { 項目: 文字列 }, late: { 項目: あとから見つかった以前の文字列 } }。失敗したら投げ、以後は保存しない
    async load() {
      let timer;
      const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('読み込みが終わりません')), LIMIT); });
      try { const r = await Promise.race([read(), limit]); ready = true; return r; } finally { clearTimeout(timer); }
    },
    get ready() { return ready; },
    settle,
    // 保存できたら true。読み込めていないときは、何もしないで false
    async save(k, text) {
      if (!ready) return false;
      await write(taken.has(k) ? [[k, text], [movedKey(k), true]] : [[k, text]]);
      return true;
    },
    // 読めなかった（壊れた）データを、別の名前で残す。残せなければ、上書きしないように保存を止める
    async setAside(k, text) {
      try { await write([[`${k}.broken.${Date.now()}`, text]]); return true; } catch (e) { ready = false; return false; }
    }
  };
}
