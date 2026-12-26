// ブラウザへの自動保存。
//   ・保存は1つずつ順に行う。保存の途中でまた頼まれたら、終わってから、そのときの内容でもう一度だけ保存する
//     （自分の保存が終わる前に次の保存が始まり、自分の書いた版を「ほかのタブの変更」と取り違えるのを防ぐ）
//   ・別のタブが先に保存していたら、上書きしない（古いタブが、新しい内容を消してしまうのを防ぐ）
// db: { persistent, loadStore(), saveStore(store) }　getStore(): いまの内容　onStatus(文)　onConflict()　onError(e)
const CONFLICT = 'ほかのタブで変更されています（再読み込みしてください）';

export function createSaver({ db, getStore, onStatus = () => {}, onConflict = () => {}, onError = () => {} }) {
  let baseRev = 0, conflict = false, running = null, again = false, failed = false;
  // 保存できたら true（ほかのタブの変更で保存しなかったときは false）
  async function once() {
    if (conflict) { onStatus(CONFLICT); return false; }
    const store = getStore();
    const cur = await db.loadStore();
    if (db.persistent && cur && (cur.rev || 0) !== baseRev) { conflict = true; onStatus(CONFLICT); onConflict(); return false; }
    store.rev = baseRev + 1;
    await db.saveStore(store);
    baseRev = store.rev;
    const d = new Date();
    onStatus(db.persistent ? `保存済み ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : 'このブラウザには保存できません（「保存」でファイルにしてください）');
    return true;
  }
  function flush() {
    if (running) { again = true; return running; }
    running = (async () => {
      let ok = false;
      try { do { again = false; ok = await once(); } while (again); failed = false; }
      catch (e) { ok = false; failed = true; onError(e); } // 失敗は1回だけ知らせる（待っている側には投げない）
      finally { running = null; again = false; }
      return ok;                                          // いまの内容を保存できたか
    })();
    return running;
  }
  return {
    flush,
    setBase(rev) { baseRev = rev || 0; },                 // 起動して読み込んだときの版
    get conflict() { return conflict; },
    get busy() { return !!running; },                     // 保存の途中か
    get dirty() { return failed; }                        // 保存に失敗したままの内容があるか（次に保存できたら消える）
  };
}
