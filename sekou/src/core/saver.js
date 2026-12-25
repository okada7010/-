// ブラウザへの自動保存。
//   ・保存は1つずつ順に行う。保存の途中でまた頼まれたら、終わってから、そのときの内容でもう一度だけ保存する
//     （自分の保存が終わる前に次の保存が始まり、自分の書いた版を「ほかのタブの変更」と取り違えるのを防ぐ）
//   ・別のタブが先に保存していたら、上書きしない（古いタブが、新しい内容を消してしまうのを防ぐ）
// db: { persistent, loadStore(), saveStore(store) }　getStore(): いまの内容　onStatus(文)　onConflict()　onError(e)
const CONFLICT = 'ほかのタブで変更されています（再読み込みしてください）';

export function createSaver({ db, getStore, onStatus = () => {}, onConflict = () => {}, onError = () => {} }) {
  let baseRev = 0, conflict = false, running = null, again = false;
  async function once() {
    if (conflict) { onStatus(CONFLICT); return; }
    const store = getStore();
    const cur = await db.loadStore();
    if (db.persistent && cur && (cur.rev || 0) !== baseRev) { conflict = true; onStatus(CONFLICT); onConflict(); return; }
    store.rev = baseRev + 1;
    await db.saveStore(store);
    baseRev = store.rev;
    const d = new Date();
    onStatus(db.persistent ? `保存済み ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : 'このブラウザには保存できません（「保存」でファイルにしてください）');
  }
  function flush() {
    if (running) { again = true; return running; }
    running = (async () => {
      try { do { again = false; await once(); } while (again); }
      catch (e) { onError(e); }                           // 失敗は1回だけ知らせる（待っている側には投げない）
      finally { running = null; again = false; }
    })();
    return running;
  }
  return {
    flush,
    setBase(rev) { baseRev = rev || 0; },                 // 起動して読み込んだときの版
    get conflict() { return conflict; },
    get busy() { return !!running; }                      // 保存の途中か
  };
}
