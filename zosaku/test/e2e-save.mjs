// 自動保存（IndexedDB）の確認：前の版からの引き継ぎ、読み込みの失敗、再読み込みの繰り返し。
// 実行： npm run build && NODE_PATH=$(npm root -g) node test/e2e-save.mjs [再読み込みの回数（既定 60。3つの画面に分けて同時に行う）]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = 'file://' + join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
const TIMES = Number(process.argv[2]) || 60;
const DB = 'zosaku-3dcad', OLD_KEY = 'zosaku3dcad.autosave.v1';
const ok = msg => console.log('  ok  ' + msg);

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const opened = p => p.waitForFunction(() => window.__zosaku);
// 新しい画面（保存場所は空）。init：ページより先に動かすもの
async function open(init, arg) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  if (init) await p.addInitScript(init, arg);
  await p.goto(url);
  await opened(p);
  return p;
}
const reload = async p => { await p.reload(); await opened(p); };
const name = p => p.evaluate(() => window.__zosaku.S.doc.name);
// 前の版の自動保存と同じものを localStorage に置く
const putOld = (p, title) => p.evaluate(([key, title]) => { const d = JSON.parse(JSON.stringify(window.__zosaku.S.doc)); d.name = title; const t = JSON.stringify({ ...d, app: 'zosaku3dcad', version: 1 }); localStorage.setItem(key, t); return t; }, [OLD_KEY, title]);
const getOld = p => p.evaluate(key => localStorage.getItem(key), OLD_KEY);
const edit = (p, title) => p.evaluate(title => { const z = window.__zosaku; z.history.push(JSON.stringify({ ...z.S.doc, app: 'zosaku3dcad', version: 1 })); z.S.doc.name = title; z.refresh(); }, title);
// IndexedDB の中身を、アプリを通さずに見る・書く
const idb = (p, mode, k, v) => p.evaluate(([db, mode, k, v]) => new Promise((res, rej) => {
  const rq = indexedDB.open(db);
  rq.onerror = () => rej(rq.error);
  rq.onsuccess = () => {
    const t = rq.result.transaction('kv', 'readwrite'), s = t.objectStore('kv');
    const r = mode === 'get' ? s.get(k) : mode === 'keys' ? s.getAllKeys() : mode === 'put' ? s.put(v, k) : s.clear();
    t.oncomplete = () => { rq.result.close(); res(r.result); };
  };
}), [DB, mode, k, v]);
const saved = async (p, title) => {
  for (let i = 0; i < 200; i++) { const t = await idb(p, 'get', 'autosave'); if (t && t.includes(JSON.stringify(title))) return; await p.waitForTimeout(25); }
  assert.fail(`「${title}」が保存されない`);
};
const warned = p => p.isVisible('#saveWarn');

async function moveOld() {
  const p = await open();
  const old = await putOld(p, '前の版の図面');
  await p.evaluate(() => localStorage.setItem('zosaku3dcad.autosave.v1.autodim', '0'));
  await reload(p);
  assert.equal(await name(p), '前の版の図面');
  assert.equal(await p.evaluate(() => window.__zosaku.S.autoDim), false);
  assert.equal(await getOld(p), old);
  ok('前の版の localStorage のデータを引き継ぎ、元のデータは残す');
  await edit(p, '続き');
  await saved(p, '続き');
  await reload(p);
  assert.equal(await name(p), '続き', '2回目からは、前の版のデータに戻らない');
  assert.equal(await getOld(p), old);
  ok('引き継いだあとの変更が残り、前の版のデータに巻き戻らない');
  assert.deepEqual(p.errors, []);
}

// 読み込みの失敗：保存を止め、前の図面を消さない
async function loadFail() {
  const p = await open(() => {
    if (!location.search.includes('fail')) return;
    IDBObjectStore.prototype.get = () => { throw new DOMException('test', 'UnknownError'); };
  });
  await edit(p, '大事な図面');
  await saved(p, '大事な図面');
  await p.goto(url + '?fail');
  await opened(p);
  assert.ok(await warned(p), '自動保存を止めたことを知らせる');
  await edit(p, '上書きしてはいけない');
  await p.waitForTimeout(1000);
  await p.goto(url);
  await opened(p);
  assert.equal(await name(p), '大事な図面');
  assert.equal(await warned(p), false);
  ok('読み込みに失敗したときは、知らせて保存を止め、前の図面を上書きしない');
  await p.context().close();

  const q = await open(() => { if (location.search.includes('hang')) indexedDB.open = () => ({}); });
  await edit(q, '大事な図面');
  await saved(q, '大事な図面');
  await q.goto(url + '?hang');
  await opened(q);
  assert.ok(await warned(q));
  await q.goto(url);
  await opened(q);
  assert.equal(await name(q), '大事な図面');
  ok('読み込みが終わらないときも、起動でき、前の図面は残る');
}

// 壊れたデータは、別の名前で残す
async function broken() {
  const p = await open();
  await idb(p, 'put', 'autosave', '{壊れた');
  await reload(p);
  await edit(p, '新しい図面');
  await saved(p, '新しい図面');
  const k = (await idb(p, 'keys')).find(k => String(k).startsWith('autosave.broken.'));
  assert.equal(await idb(p, 'get', k), '{壊れた');
  assert.deepEqual(p.errors, []);
  ok('読めないデータは、上書きで消さずに別の名前で残す');
}

// 前の版のデータが空に見え、別の内容を保存したあとで見つかったとき
async function late(accept) {
  const p = await open();
  const asked = [];
  p.on('dialog', d => { asked.push(d.message()); return accept ? d.accept() : d.dismiss(); });
  await edit(p, 'いまの図面');
  await saved(p, 'いまの図面');
  const old = await putOld(p, '前の版の図面');
  await reload(p);
  await p.waitForFunction(([db]) => new Promise(r => { const q = indexedDB.open(db); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('autosave.moved'); g.onsuccess = () => { q.result.close(); r(!!g.result); }; }; }), [DB]);
  assert.equal(asked.length, 1);
  assert.equal(await name(p), accept ? '前の版の図面' : 'いまの図面');
  if (accept) {
    await saved(p, '前の版の図面');
    await p.click('[data-act=undo]');
    assert.equal(await name(p), 'いまの図面', '元に戻せる');
    await saved(p, 'いまの図面');
  }
  await reload(p);
  assert.equal(asked.length, 1, '2度は聞かない');
  assert.equal(await getOld(p), old);
  assert.deepEqual(p.errors, []);
  ok(`前の版のデータがあとから見つかったら、どちらを使うか聞く（${accept ? '開く。元に戻せる' : '開かない'}）`);
}

// 再読み込みの繰り返し：保存した直後に読み込み直しても、必ず続きが出る／引き継ぎも毎回できる
async function repeat(times, label) {
  const p = await open();
  let lost = 0, lostOld = 0;
  for (let i = 0; i < times; i++) {
    const t = `${label}-${i}`;
    if (i % 2) { await edit(p, t); await saved(p, t); await reload(p); if (await name(p) !== t) lost++; }
    else { await putOld(p, t); await idb(p, 'clear'); await reload(p); if (await name(p) !== t) lostOld++; }
  }
  assert.deepEqual(p.errors, []);
  return [lost, lostOld];
}

await Promise.all([moveOld(), loadFail(), broken(), late(true), late(false)]);
const r = await Promise.all(['a', 'b', 'c'].map(l => repeat(Math.ceil(TIMES / 3), l)));
assert.deepEqual(r, [[0, 0], [0, 0], [0, 0]], '［続きが出なかった回数, 引き継げなかった回数］');
ok(`再読み込み ${Math.ceil(TIMES / 3) * 3}回（続きから・引き継ぎを半分ずつ）で、空に見えたことは 0回`);
await browser.close();
console.log('e2e-save: すべて確認できました');
