// PC とスマホの同期（画面の側）：右上の「同期」、設定の「PC とスマホの同期」、いつ合わせるか
//   store.sync = { id, mail, at }（ログインしたアカウント。無ければ、同期していない）　store.gone = { 現場の id: 削除した時刻 }（まだドライブに伝えていない削除）
import { h, dialog, confirmDlg, toast } from './ui.js';
import { icon } from './icons.js';
import * as db from './db.js';
import { canSync, onWeb, signedIn, prepare, login, forget, drive, NeedLogin } from './gdrive.js';
import { syncAll } from '../core/sync.js';
import { appOf, fillApp } from '../core/appset.js';
import { siteLabel, INFO_FIELDS } from '../core/model.js';

export { canSync };
let ctx, app, busy = false, asking = false, later = false, step = '', bad = '', timer = null, down = false;
const on = () => canSync() && !!ctx?.store.sync;
const SOON = 8000, EVERY = 120000;

// app：{ flush(), put(site), remove(id), conflict() }（app.js の、現場の一覧を替える処理）
export function startSync(c, a) {
  ctx = c; app = a;
  if (!canSync()) return;
  for (const [t, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) addEventListener(t, () => { down = v; }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') auto(); });
  addEventListener('online', () => auto());
  setInterval(auto, EVERY);
  if (on()) { draw(); prepare().catch(() => {}); auto(); }
}
const auto = () => { if (on() && signedIn() && !busy && document.visibilityState === 'visible' && navigator.onLine) run(false); };
// 変更を保存したあと：少し待ってから、送る
export function syncSoon() { if (!on() || busy) return; clearTimeout(timer); timer = setTimeout(auto, SOON); }
// 現場を削除したとき
export const syncGone = id => { if (on()) ctx.store.gone = { ...ctx.store.gone, [id]: Date.now() }; };
export const syncing = on;

const hm = t => { const d = new Date(t); return `${d.toDateString() === new Date().toDateString() ? '' : `${d.getMonth() + 1}/${d.getDate()} `}${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
function state() {
  if (busy) return ['同期中', step || '合わせています…', ''];
  if (!signedIn()) return ['同期する', '押すと、Google にログインして、ほかの端末と合わせます', 'due'];
  if (bad) return ['同期する', bad, 'due'];
  return ['同期済み', `${hm(ctx.store.sync.at)} に合わせました。押すと、いますぐ合わせます`, ''];
}
export function syncBtn() {
  if (!on()) return null;
  const [t, title, cls] = state();
  return h('button', { id: 'syncBtn', class: cls, title, 'aria-label': `${t}（${title}）`, disabled: busy, onclick: () => press() }, icon('sync'), h('span', {}, t));
}
function draw() {
  const el = document.getElementById('syncBtn'), b = syncBtn();
  if (el && b) el.replaceWith(b); else if (el || b) ctx.refreshTop();
  const s = document.getElementById('syncState'); if (s) s.replaceWith(stateLine());
}
const stateLine = () => h('p', { id: 'syncState', class: 'cap' }, busy ? step : bad ? `⚠ ${bad}` : ctx.store.sync?.at ? `最後に合わせた時刻：${hm(ctx.store.sync.at)}` : '');

// 押したとき：要るときだけログインして、合わせる
export async function press() {
  if (busy || asking) return;
  if (!onWeb()) { toast('同期は、公開ページ（https:// で始まるアドレス）で開いたときに使えます。ダウンロードしたファイルでは使えません。', 'err'); return; }
  asking = true;   // ログインの窓を、二重に出さない
  try {
    if (!signedIn()) {
      if (!await login(ctx.store.sync?.mail)) return;
      const u = await drive.who(), was = ctx.store.sync, n = ctx.store.sites.length;
      const ask = was && was.id !== u.permissionId ? `前と違うアカウント（${u.emailAddress}）です。前は ${was.mail} でした。` : !was && n ? `${u.emailAddress} でログインしました。` : '';
      if (ask && n && !await confirmDlg(`${ask}\nこのブラウザにある ${n} 現場を、このアカウントのドライブに入れて、同じアカウントの端末と合わせます。よろしいですか。`, '合わせる')) { forget(); draw(); return; }
      ctx.store.sync = { id: u.permissionId, mail: u.emailAddress, at: was?.id === u.permissionId ? was.at : 0 };
      if (was && was.id !== u.permissionId) ctx.store.gone = {};
      ctx.saveApp(); ctx.render();
    }
    await run(true);
  } catch (e) { toast(e.message || String(e), 'err'); draw(); }
  finally { asking = false; }
}

const typing = () => !!document.activeElement?.closest?.('#view input:not([type=checkbox], [type=radio], [type=file], [type=button]), #view textarea, #view select, #view [contenteditable]');
const local = () => {
  const key = id => `sync:${ctx.store.sync.id}:${id}`;
  return {
    sites: () => ctx.store.sites, gone: () => ctx.store.gone || {},
    clearGone: id => { const g = { ...ctx.store.gone }; delete g[id]; ctx.store.gone = g; ctx.saveApp(); },
    base: id => db.getKv(key(id)), setBase: (id, b) => (b ? db.putKv(key(id), b) : db.delKv(key(id))),
    blobIds: async () => new Set(await db.fileIds()), blob: id => db.getFile(id), putBlob: (id, b) => db.putFile(id, b),
    canApply: id => !document.querySelector('.modal') && !down && !(id === ctx.store.cur && typing()),   // 書いている途中の画面は、替えない
    put: s => app.put(s), remove: id => app.remove(id),
    // 「あとで決める」を選んだら、次に自分で押すまで、聞かない
    ask: async (site, places) => { if (later) return null; const r = await askDlg(site, places); later = !r; return r; }
  };
};

async function run(byHand) {
  if (busy) return;
  if (byHand) later = false;
  busy = true; bad = ''; step = ''; clearTimeout(timer); draw();
  try {
    const job = async lock => {
      if (!lock) return null;                                        // ほかのタブが合わせている
      if (!await app.flush()) throw new Error('この端末の内容を保存できていないので、合わせられません（ほかのタブを閉じて、再読み込みしてください）。');
      const r = await syncAll({ remote: drive, local: local(), onStep: t => { if (t !== step) { step = t; draw(); } } });
      await syncApp();
      return r;
    };
    const r = await (navigator.locks ? navigator.locks.request('sekou-sync', { ifAvailable: true }, job) : job(true));
    if (!r) { if (byHand) toast('ほかのタブで合わせています。'); return; }
    if (r.left) bad = `${r.left} 現場は、書いている途中などのため、まだ合わせていません。`;
    else ctx.store.sync.at = Date.now();
    await app.flush();
    const got = [r.pulled ? `${r.pulled} 現場を受け取りました` : '', r.removed ? `ほかの端末で削除した ${r.removed} 現場を、消しました` : '', r.pushed ? `${r.pushed} 現場を送りました` : ''].filter(Boolean).join('。');
    if (byHand) toast(r.left ? bad : got ? `${got}。` : 'ほかの端末と、同じ内容です。', r.left ? 'err' : undefined);
    else if (r.pulled || r.removed) toast(`ほかの端末の変更を入れました（${got}）。`);
  } catch (e) {
    bad = e.message || String(e);
    if (byHand || !(e instanceof NeedLogin)) console.warn(e);
    if (byHand) toast(bad, 'err');
  } finally { busy = false; step = ''; draw(); }
}
// 送信者・ZAC の URL など：空の所だけ、互いに埋める
async function syncApp() {
  const { prefs: _p, ...mine } = appOf(ctx.store), [f] = await drive.list('app'), far = f ? JSON.parse(await (await drive.read(f.id)).text()) : {};
  if (fillApp(ctx.store, far)) ctx.saveApp();
  const all = { ...mine, ...far };
  if (Object.keys(all).length === Object.keys(far).length) return;
  if (f) await drive.update(f.id, {}, JSON.stringify(all)); else await drive.create('app', { k: 'app' }, JSON.stringify(all));
}

const PLACE = { schedules: '工程表', daily: '日報', monthly: '月報', todos: 'TODO', docs: '資料', issues: '発行の記録', album: '工事写真', zac: 'ZAC の案件', zacMore: 'ZAC の案件' };
// 「info.biko」→「現場情報：備考」、「daily.（id）.…」→「日報 2026-12-29」
export function placeName(site, p) {
  const [k, id] = p.split('.');
  if (k === 'info') return `現場情報${id ? `：${INFO_FIELDS.find(f => f.k === id)?.label || { equip: '設備の一覧', keika: '経過' }[id] || id}` : ''}`;
  const it = Array.isArray(site[k]) ? site[k].find(x => x.id === id) : null;
  return `${PLACE[k] || 'そのほか'}${it ? ` ${it.date || it.title || it.name || it.text || ''}` : k === 'monthly' && id ? ` ${id}` : ''}`.trim();
}
function askDlg(site, places) {
  return new Promise(res => {
    let out = null;
    const names = [...new Set(places.map(p => placeName(site, p)))];
    const d = dialog({
      title: '両方の端末で、同じ所を直しています',
      body: h('div', { id: 'syncAsk' }, h('p', { class: 'msg' }, `「${siteLabel(site)}」の次の所です。どちらの内容にしますか。ほかの所は、両方の変更が入ります。`),
        h('ul', {}, names.slice(0, 8).map(n => h('li', {}, n)), names.length > 8 ? h('li', {}, `ほか ${names.length - 8} か所`) : null)),
      buttons: [{ label: 'あとで決める' }, { label: 'ほかの端末の内容', onClick: () => { out = 'theirs'; } }, { label: 'この端末の内容', primary: true, onClick: () => { out = 'mine'; } }]
    });
    const mo = new MutationObserver(() => { if (!d.el.isConnected) { mo.disconnect(); res(out); } });
    mo.observe(document.body, { childList: true });
  });
}

// 設定の「PC とスマホの同期」
export function syncCard() {
  if (!canSync()) return null;
  prepare().catch(() => {});
  const s = ctx.store.sync;
  return h('section', { class: 'card', id: 'syncCard' }, h('h3', {}, 'PC とスマホの同期'),
    ...(s ? [
      h('p', {}, h('b', {}, s.mail), ' で合わせています。'), stateLine(),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'syncNow', class: 'primary', onclick: press }, 'いますぐ合わせる'), h('button', { 'data-act': 'syncOff', onclick: off }, 'この端末の同期をやめる')),
      h('p', { class: 'cap' }, 'ログインしている間は、直すたびに、自動で合わせます。ログインは約1時間で切れます。右上の「同期する」を押すと、続きから合わせます。電波のない所で直した内容も、あとで合わせられます。現場を削除すると、同じアカウントのほかの端末からも消えます。')
    ] : [
      h('p', {}, 'PC とスマホで、同じ Google アカウントでログインすると、同じ現場が出ます。'),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'syncOn', class: 'primary', onclick: press }, 'Google でログインして合わせる')),
      h('p', { class: 'cap' }, '現場のデータ・写真・取り込んだファイルが、ログインした人の Google ドライブの中の、このツール専用の場所に入ります。ドライブのほかのファイルは、このツールからは見えません。ほかの人とは、共有されません。会社の情報を置いてよいアカウントか、確かめてから使ってください。')
    ]));
}
async function off() {
  if (busy || !await confirmDlg('この端末の同期をやめます。この端末の現場と、ドライブの中の現場は、どちらも残ります。', '同期をやめる')) return;
  forget(); bad = ''; delete ctx.store.sync; ctx.store.gone = {}; ctx.saveApp(); ctx.refreshTop(); ctx.render(); toast('同期をやめました。');
}
