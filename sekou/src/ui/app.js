// 施工管理資料ツール：画面の土台（現場の切り替え、タブ、保存と読み込み）
import { h, clear, dialog, confirmDlg, toast, download, pickFiles, installPrintCss } from './ui.js';
import * as db from './db.js';
import { newStore, newSite, normalizeSite, siteLabel } from '../core/model.js';
import { uid, today, safeName, clone } from '../core/util.js';
import { fileIdsOf, allRevs } from '../core/docs.js';
import { packSite, unpackSite } from '../core/archive.js';
import { toBuffer } from '../core/xlsx.js';
import { sampleSite } from '../core/sample.js';
import * as tabInfo from './tab_info.js';
import * as tabSched from './tab_sched.js';
import * as tabDaily from './tab_daily.js';
import * as tabTodo from './tab_todo.js';
import { renderDocs } from './tab_docs.js';
import { renderHelp } from './help.js';

const TABS = [
  ['info', '現場情報', (r, c) => tabInfo.render(r, c)],
  ['sched', '工程表', (r, c) => tabSched.render(r, c)],
  ['daily', '日報・月報', (r, c) => tabDaily.render(r, c)],
  ['todo', 'TODO', (r, c) => tabTodo.render(r, c)],
  ['zumen', '図面・仕様書', (r, c) => renderDocs(r, c, 'zumen')],
  ['shiryo', '施工資料', (r, c) => renderDocs(r, c, 'shiryo')],
  ['help', '使い方', (r, c) => renderHelp(r, c)]
];

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let store = newStore();
let tab = 'info';
let saveTimer = null;
let baseRev = 0;      // 読み込んだとき・最後に保存したときの、保存の通し番号
let conflict = false; // ほかのタブが先に保存した（このタブからは上書きしない）
const view = () => document.getElementById('view');

const ctx = {
  get store() { return store; },
  get site() { return store.sites.find(s => s.id === store.cur) || null; },
  ui: {}, // タブごとの、画面の状態（選んでいる工程表・日報など）
  save() {
    const s = ctx.site;
    if (s) s.updated = today();
    clearTimeout(saveTimer);
    setStatus('保存中…');
    saveTimer = setTimeout(flush, 400);
  },
  render() { renderTab(); },
  refreshTop() { renderTop(); },
  async xlsx(name, wb) { download(name, await toBuffer(wb), XLSX_MIME); },
  files: {
    async add(file) {
      const id = uid();
      await db.putFile(id, file);
      return { id, name: file.name, size: file.size, mime: file.type || '' };
    },
    blob: id => db.getFile(id)
  }
};

async function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (conflict) { setStatus('ほかのタブで変更されています（再読み込みしてください）'); return; }
  try {
    // 同じ PC の別のタブが先に保存していたら、上書きしない（古いタブが、新しい内容を消してしまうのを防ぐ）
    const cur = await db.loadStore();
    if (db.persistent && cur && (cur.rev || 0) !== baseRev) {
      conflict = true;
      setStatus('ほかのタブで変更されています（再読み込みしてください）');
      toast('この現場のデータが、ほかのタブで変更されています。このタブの変更は保存されません。残したい内容は「保存」でファイルにしてから、ページを再読み込みしてください。', 'err');
      return;
    }
    store.rev = baseRev + 1;
    await db.saveStore(store);
    baseRev = store.rev;
    const d = new Date();
    setStatus(db.persistent ? `保存済み ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : 'このブラウザには保存できません（「保存」でファイルにしてください）');
  } catch (e) { setStatus('保存できませんでした'); toast(e.message || String(e), 'err'); }
}
function setStatus(t) { const el = document.getElementById('status'); if (el) el.textContent = t; }

function renderTop() {
  const top = clear(document.getElementById('top'));
  const site = ctx.site;
  top.append(h('div', { class: 'row' },
    h('div', { class: 'brand' }, '施工管理資料ツール ', h('small', {}, 'Ver__VER__')),
    h('div', { class: 'grp' }, h('span', { class: 'cap' }, '現場'),
      h('select', { id: 'siteSel', 'aria-label': '現場を選ぶ', onchange: e => { store.cur = e.target.value; ctx.ui = {}; ctx.save(); renderAll(); } },
        store.sites.length ? store.sites.map(s => h('option', { value: s.id, selected: s.id === store.cur }, siteLabel(s))) : h('option', { value: '' }, '（現場がありません）')),
      h('button', { 'data-act': 'newSite', onclick: addSite }, '新しい現場'),
      h('button', { 'data-act': 'delSite', class: 'danger', disabled: !site, onclick: removeSite }, '現場を削除')),
    h('div', { class: 'grp' }, h('span', { class: 'cap' }, '現場ファイル'),
      h('button', { 'data-act': 'open', title: '保存した現場ファイル（zip）を読み込む', onclick: openSite }, '開く'),
      h('button', { 'data-act': 'save', class: 'primary', disabled: !site, title: 'この現場を、取り込んだファイルごと1つの zip に書き出す', onclick: saveSite }, '保存'),
      h('button', { 'data-act': 'sample', onclick: addSample }, 'サンプル')),
    h('div', { class: 'spacer' }),
    h('span', { id: 'status', class: 'cap' }, '')));
  const tabs = clear(document.getElementById('tabs'));
  tabs.append(...TABS.map(([k, label]) => h('button', { role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', class: k === tab ? 'on' : '', 'data-tab': k, onclick: () => { tab = k; renderAll(); } }, label)));
}

function renderTab() {
  const root = clear(view());
  const t = TABS.find(x => x[0] === tab);
  if (!ctx.site && tab !== 'help') {
    root.append(h('div', { class: 'welcome' },
      h('h2', {}, 'はじめに'),
      h('p', {}, '現場を1つ作ると、その現場の現場情報・工程表・日報・月報・TODO・図面仕様書・施工資料を、ここでまとめて扱えます。'),
      h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: addSite }, '新しい現場を作る'), h('button', { onclick: addSample }, 'サンプルの現場で試す'), h('button', { onclick: openSite }, '現場ファイルを開く')),
      h('p', { class: 'cap' }, 'データは、この PC のブラウザの中にだけ保存されます（外へは送りません）。大事な現場は「保存」でファイルにして、会社の所定の場所に置いてください。')));
    return;
  }
  try { t[2](root, ctx); }
  catch (e) { console.error(e); root.append(h('div', { class: 'empty' }, `画面を表示できませんでした：${e.message}`)); }
}
function renderAll() { renderTop(); renderTab(); }

function addSite() {
  const s = newSite();
  store.sites.push(s); store.cur = s.id; tab = 'info'; ctx.ui = {};
  ctx.save(); renderAll();
  toast('新しい現場を作りました。現場情報を入れてください。');
}
function addSample() {
  const s = sampleSite();
  store.sites.push(s); store.cur = s.id; tab = 'info'; ctx.ui = {};
  ctx.save(); renderAll();
  toast('サンプルの現場（架空の内容）を追加しました。');
}
async function removeSite() {
  const s = ctx.site;
  if (!s) return;
  if (!await confirmDlg(`現場「${siteLabel(s)}」を削除します。取り込んだファイルも、このブラウザから消えます。\n残したい場合は、先に「保存」でファイルにしてください。`, '削除する', true)) return;
  for (const id of fileIdsOf(s)) await db.delFile(id).catch(() => {});
  store.sites = store.sites.filter(x => x.id !== s.id);
  store.cur = store.sites[0]?.id || null; ctx.ui = {};
  ctx.save(); renderAll();
}

async function saveSite() {
  const s = ctx.site;
  if (!s) return;
  try {
    const files = [], missing = [];
    for (const d of s.docs) for (const r of allRevs(d)) {
      if (!r.file?.id || files.some(f => f.id === r.file.id) || missing.includes(r.file.name)) continue;
      const blob = await db.getFile(r.file.id);
      if (blob) files.push({ id: r.file.id, name: r.file.name, data: new Uint8Array(await blob.arrayBuffer()) });
      else missing.push(r.file.name);
    }
    const buf = await packSite(s, files);
    download(`${safeName(siteLabel(s))}_${today().replace(/-/g, '')}.zip`, buf, 'application/zip');
    if (missing.length) toast(`現場ファイルを書き出しましたが、${missing.length} 件のファイルがこのブラウザに残っておらず、入っていません：${missing.slice(0, 5).join('、')}${missing.length > 5 ? ' ほか' : ''}`, 'err');
    else toast('現場ファイルを書き出しました。');
  } catch (e) { toast(`保存できませんでした：${e.message}`, 'err'); }
}

async function openSite() {
  const [file] = await pickFiles('.zip,.json');
  if (!file) return;
  let site, files = [];
  try {
    if (/\.json$/i.test(file.name)) {
      const j = JSON.parse(await file.text());
      site = normalizeSite(j.site || j);
    } else ({ site, files } = await unpackSite(await file.arrayBuffer()));
  } catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); return; }

  const put = async asCopy => {
    const inZip = new Map(files.map(f => [f.id, f]));
    if (asCopy) {
      // 別の現場として追加：id を振り直す。ファイルは、読み込んだファイルに無ければ、このブラウザにあるものを写して別に持つ
      // （元の現場と同じファイルを指したままにすると、片方を削除したときに、もう片方のファイルも消えてしまう）
      const map = new Map();
      site = clone(site); site.id = uid();
      for (const d of site.docs) for (const r of allRevs(d)) {
        if (!r.file?.id) continue;
        if (!map.has(r.file.id)) {
          const nid = uid(), src = inZip.get(r.file.id);
          const blob = src ? new Blob([src.data]) : await db.getFile(r.file.id);
          if (blob) await db.putFile(nid, blob);
          map.set(r.file.id, nid);
        }
        r.file.id = map.get(r.file.id);
      }
    } else {
      // 置き換え：先に新しいファイルを書いてから、要らなくなったものだけを消す
      // （ファイルの入っていない JSON を開いたときに、ブラウザにあるファイルを消さない。途中で失敗しても、元の現場が残る）
      for (const f of files) await db.putFile(f.id, new Blob([f.data]));
      const old = store.sites.find(x => x.id === site.id);
      const keep = new Set(fileIdsOf(site));
      if (old) for (const id of fileIdsOf(old)) if (!keep.has(id)) await db.delFile(id).catch(() => {});
      store.sites = store.sites.filter(x => x.id !== site.id);
    }
    store.sites.push(site); store.cur = site.id; tab = 'info'; ctx.ui = {};
    ctx.save(); renderAll();
    toast(`現場「${siteLabel(site)}」を読み込みました。`);
  };
  if (store.sites.some(x => x.id === site.id)) {
    dialog({
      title: '同じ現場があります',
      body: h('p', { class: 'msg' }, `この現場「${siteLabel(site)}」は、すでにこのブラウザにあります。どうしますか。`),
      buttons: [{ label: 'やめる' }, { label: '別の現場として追加する', onClick: () => put(true) }, { label: 'いまの内容を、読み込んだ内容で置き換える', danger: true, onClick: () => put(false) }]
    });
  } else await put(false);
}

async function boot() {
  installPrintCss();
  try {
    const s = await db.loadStore();
    if (s && Array.isArray(s.sites)) { store = s; baseRev = s.rev || 0; store.sites = store.sites.map(normalizeSite); if (!store.sites.some(x => x.id === store.cur)) store.cur = store.sites[0]?.id || null; }
  } catch (e) { console.error(e); }
  renderAll();
  if (!db.persistent) toast('このブラウザには保存できない設定です。作ったものは「保存」でファイルにしてください。', 'err');
  window.addEventListener('beforeunload', () => { if (saveTimer) flush(); }); // まだ保存していない変更があるときだけ
  window.__sekou = { ctx, flush }; // 画面の確認（test/e2e.mjs）用
}
boot();
