// 施工管理資料ツール：画面の土台（現場の切り替え、タブ、保存と読み込み）
import { enter, slidePill, still } from './motion.js';
import { rollNums, setNum } from './num.js';
import { installMicro, markDone, morphMenu, pressed } from './micro.js';
import { h, clear, dialog, confirmDlg, toast, download, pickFiles, installPrintCss, progBar, narrow, moreMenu } from './ui.js';
import * as db from './db.js';
import { fitTables } from '../core/report.js';
import { newStore, newSite, normalizeSite, siteLabel } from '../core/model.js';
import { uid, today, safeName, clone } from '../core/util.js';
import { fileIdsOf, fileRefs } from '../core/docs.js';
import { packSite, unpackAny, packAll, siteFromJson, zipNameOf } from '../core/archive.js';
import { createSaver } from '../core/saver.js';
import { mergePlan, applyMerge, pickSite } from '../core/merge.js';
import { mergeDlg } from './merge.js';
import { adoptDailyMarks, pruneDailyProgress } from '../core/link.js';
import { toBuffer } from '../core/xlsx.js';
import { sampleSite } from '../core/sample.js';
import { swapLines, swapSign, cleanSign, reportMail, reportDates, mailtoUrl, mailEml } from '../core/mail.js';
import { mailPrompt, readMail } from '../core/ask.js';
import { askDlg } from './ask.js';
import { navMarks } from '../core/home.js';
import { noteChange, noteSaved, backupState } from '../core/backup.js';
import * as tabHome from './tab_home.js';
import * as tabAll from './tab_all.js';
import * as tabAlbum from './tab_album.js';
import { outDlg } from './out.js';
import { createUndo, splitDrops } from '../core/undo.js';
import { readyDir, writeTo } from './savedir.js';
import { startPwa } from './pwa.js';
import { icon } from './icons.js';
import * as tabInfo from './tab_info.js';
import { listenZac } from './zac.js';
import * as tabSched from './tab_sched.js';
import * as tabDaily from './tab_daily.js';
import * as tabTodo from './tab_todo.js';
import { renderDocs } from './tab_docs.js';
import { renderHelp } from './help.js';
import * as tabSet from './tab_set.js';
import { prefs, prefsSaved, setPrefs, watchPrefs } from './theme.js';
import { appOf, fillApp } from '../core/appset.js';
import { SIGN_PH } from './tab_set.js';
import { resetBase } from '../core/schedule.js';
import { buildDocs } from './bundle.js';

const TABS = [
  ['home', 'ホーム', (r, c) => tabHome.render(r, c)],
  ['all', '全現場', (r, c) => tabAll.render(r, c)],   // 現場が2つ以上あるときだけ、メニューに出す
  ['sched', '工程表', (r, c) => tabSched.render(r, c)],
  ['daily', '日報・月報', (r, c) => tabDaily.render(r, c)],
  ['shiryo', '施工資料', (r, c) => renderDocs(r, c, 'shiryo')],
  ['album', '工事写真', (r, c) => tabAlbum.render(r, c)],
  ['zumen', '図面・仕様書', (r, c) => renderDocs(r, c, 'zumen')],
  ['todo', 'TODO', (r, c) => tabTodo.render(r, c)],
  ['info', '現場情報', (r, c) => tabInfo.render(r, c)],
  ['help', '使い方', (r, c) => renderHelp(r, c)],
  ['set', '設定', (r, c) => tabSet.render(r, c)]
];

// スマホの下のメニュー：よく使う4つ。残りは「ほか」の中
const NAV = [['home', 'ホーム'], ['sched', '工程表'], ['daily', '日報'], ['todo', 'TODO']];

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let store = newStore();
let tab = 'home';
let menuOpen = false; // 狭い画面で、「メニュー」のボタンを開いているか
const FOLD_KEY = 'sekou.fold';
let folded = false;   // 左メニューを、絵だけの細い帯にたたんでいるか（表を広く使うため）
try { folded = localStorage.getItem(FOLD_KEY) === '1'; } catch { /* 使えない設定のブラウザ */ }
let saveTimer = null;
const undo = createUndo();   // 元に戻す（このページを開いている間だけ）
// ブラウザへの自動保存（1つずつ順に行う。ほかのタブが先に保存していたら、上書きしない）
const saver = createSaver({
  db, getStore: () => store, onStatus: t => setStatus(t),
  onConflict: () => toast('この現場のデータが、ほかのタブで変更されています。このタブの変更は保存されません。残したい内容は「保存」でファイルにしてから、ページを再読み込みしてください。', 'err'),
  onError: e => { setStatus('保存できませんでした'); toast(e.message || String(e), 'err'); }
});
// 読み込んだ現場を整える：前の版の日報の進捗率に印を付ける、工程表から消えた作業の進捗率を日報から消す
const tidy = site => { adoptDailyMarks(site); pruneDailyProgress(site); return site; };
const view = () => document.getElementById('view');

const ctx = {
  get store() { return store; },
  get site() { return store.sites.find(s => s.id === store.cur) || null; },
  ui: {}, // タブごとの、画面の状態（選んでいる工程表・日報など）
  save() {
    const s = ctx.site;
    if (s) { s.updated = today(); noteChange(store, s.id); }
    ctx.saveApp();
  },
  // 現場の中身ではないもの（選んでいる現場・報告メールの設定）を保存する。現場の更新日は変えない
  saveApp() { clearTimeout(saveTimer); setStatus('保存中…'); saveTimer = setTimeout(flush, 400); },
  // 1回ずつ「元に戻す」で戻したい操作の前に呼ぶ（待っている保存を済ませて、区切る）
  step() { saveNow(); undo.cut(store.cur); },
  // いま開いていない現場も含めて、まとめて変えたとき：現場ごとに、1回分の変更として覚える
  mark(sites) { for (const s of sites) { undo.cut(s.id); undo.note(s); undo.cut(s.id); } },
  render() { renderTab(); },
  // タブを替える。ui：そのタブの画面の状態（選ぶ日報など）
  go(k, ui) { saveNow(); resetBase(); tab = k; Object.assign(ctx.ui, ui || {}); renderAll(); view().scrollTop = 0; },
  // 別の現場を開いて、その画面を出す
  openSite(id, k, ui) { saveNow(); resetBase(); store.cur = id; tab = k; ctx.ui = { ...ui }; ctx.saveApp(); renderAll(); view().scrollTop = 0; },
  addSite(s) { pushSite(s); },
  addSample() { addSample(); },
  removeSite() { return removeSite(); },
  pickMissing: (kinds, what) => pickMissing(kinds, what),
  copy: async t => { const b = pressed(), ok = await copyText(t); if (ok) markDone(b); return ok; },
  report() { reportDlg(); },
  out() { outDlg(ctx, saveLock); },
  refreshTop() { renderTop(); },
  async xlsx(name, wb) { download(name, await toBuffer(wb), XLSX_MIME); },
  files: {
    async add(file) {
      const id = uid();
      await db.putFile(id, file);
      return { id, name: file.name, size: file.size, mime: file.type || '' };
    },
    blob: id => db.getFile(id),
    // 使わなくなったファイルを消す（現場の一覧を保存できてから）
    drop: ids => saveThenDrop(ids)
  }
};

// いまの内容を、すぐブラウザに保存する（入力のたびの保存は、400 ミリ秒まとめてから、ここに来る）。保存できたら true
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (ctx.site) undo.note(ctx.site);
  drawMarks();
  return saver.flush();
}
// 要らなくなったファイルは、現場の一覧を保存できてから消す
// （ほかのタブの変更・保存の失敗で一覧を保存できなかったのに、ファイルだけが消えてしまうのを防ぐ）。保存できたら true
// 「元に戻す」で使うかもしれないファイルは、すぐには消さず、待ちに入れる（store.wait。1日を過ぎたら、次に開いたときに消す）
async function saveThenDrop(ids) {
  if (ctx.site) undo.note(ctx.site);
  const used = new Set(store.sites.flatMap(fileIdsOf)), held = undo.fileIds(), gone = ids.filter(id => !used.has(id));
  store.wait = { ...store.wait };
  for (const id of gone) if (held.has(id)) store.wait[id] = Date.now();
  const saved = await flush();
  if (saved) for (const id of gone) if (!held.has(id)) await db.delFile(id).catch(() => {});
  return saved;
}
// 元に戻す（dir: 'undo'）・やり直す（'redo'）。1回押すごとに、いまの現場の変更を1つ
const UNDO_NAMES = { info: '現場情報', schedules: '工程表', daily: '日報', monthly: '月報', todos: 'TODO', docs: '資料', issues: '発行の記録', album: '工事写真', zac: 'ZAC の案件', zacMore: 'ZAC の案件' };
async function step(dir) {
  if (!ctx.site || document.querySelector('.modal')) return;
  if (saveTimer) flush();
  const old = ctx.site, r = undo[dir](old), word = dir === 'undo' ? '元に戻しました' : 'やり直しました';
  if (!r) { toast(dir === 'undo' ? '元に戻せる変更はありません（このページを開いてからの変更を、戻せます）。' : 'やり直せる変更はありません。'); return; }
  const s = tidy(normalizeSite(r.site)), top = view().scrollTop;
  store.sites[store.sites.indexOf(old)] = s; undo.rebase(s);
  ctx.save(); renderAll(); view().scrollTop = top;
  undo.rebase(s); drawMarks();   // 画面を描くときに整える分（日報の並び・月報の空の欄）を、新しい変更として数えない（続けて戻す・やり直すができるように）
  toast(`${UNDO_NAMES[r.key] ? `${UNDO_NAMES[r.key]} の変更を、` : '変更を1つ、'}${word}。`, undefined, dir === 'undo' ? { label: 'やり直す', onClick: () => step('redo') } : { label: '元に戻す', onClick: () => step('undo') });
  await saveThenDrop(fileIdsOf(old));
}
const undoBtn = (dir, label, key) => h('button', { id: `${dir}Btn`, class: 'icb', 'aria-label': label, title: `${label}（${key}）`, disabled: true, onclick: () => step(dir) }, icon(dir));
const NOT_SAVED = 'このブラウザに保存できませんでした（右上の表示を確かめてください）。残したい内容は「保存」「全現場を保存」でファイルにしてください。';
const saveNow = () => { if (saveTimer) flush(); };   // 画面・現場を替えるとき：待っている保存があれば、待たずに保存する
let statusText = ''; // 保存の表示（画面を作り直しても消えないように、持っておく）
function setStatus(t) { statusText = t; const el = document.getElementById('status'); if (el) el.textContent = t; }

// 左メニュー（狭い画面では、上に置く）：いまの現場、画面の切り替え、現場ファイル。右の上のバー：画面の名前、保存、報告
function renderTop() {
  const site = ctx.site;
  document.body.classList.toggle('menu', menuOpen);
  document.body.classList.toggle('fold', folded);
  const foldLabel = folded ? 'メニューを広げる' : 'メニューをたたむ';
  clear(document.getElementById('sideHead')).append(
    h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, '施'), h('span', { class: 'bn' }, '施工管理資料ツール ', h('small', {}, 'Ver__VER__')),
      h('button', { id: 'foldBtn', 'aria-label': foldLabel, title: foldLabel, 'aria-expanded': folded ? 'false' : 'true', 'aria-controls': 'side', onclick: () => { setFold(!folded); document.getElementById('foldBtn').focus(); } }, icon('menu'))),
    h('div', { class: 'site-now' },
      h('span', { class: 'cap' }, 'いまの現場'),
      h('b', { id: 'siteName' }, site ? siteLabel(site) : '（現場がありません）'),
      h('div', { class: 'pick' },
        // 見た目はボタン。中の選択欄（透明）が、上に重なっている
        h('label', { class: 'swap' }, h('span', {}, '現場を切り替える'),
          h('select', { id: 'siteSel', 'aria-label': '現場を選ぶ', disabled: !store.sites.length, onchange: e => { saveNow(); resetBase(); store.cur = e.target.value; ctx.ui = {}; ctx.saveApp(); renderAll(); view().scrollTop = 0; } },
            store.sites.length ? store.sites.map(s => h('option', { value: s.id, selected: s.id === store.cur }, siteLabel(s))) : h('option', { value: '' }, '（現場がありません）'))),
        h('button', { 'data-act': 'newSite', title: '新しい現場を作る', onclick: addSite }, '新しい現場'))));
  const tabs = clear(document.getElementById('tabs'));
  tabs.append(...TABS.filter(([k]) => k !== 'all' || store.sites.length > 1).map(([k, label]) => h('button', { role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', class: k === tab ? 'on' : '', 'data-tab': k, title: folded ? label : null, onclick: () => { const from = document.querySelector('#tabs .on')?.getBoundingClientRect(); ctx.go(k); slidePill(from, document.querySelector('#tabs .on')); } },
    icon(k), h('span', { class: 'tl' }, label), h('span', { class: 'mark', hidden: true }))));
  drawMarks();
  tabs.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  clear(document.getElementById('sideFoot')).append(
    h('span', { class: 'cap' }, '現場ファイル'),
    h('button', { 'data-act': 'open', title: '保存した現場ファイル（zip）を読み込む', onclick: openSite }, '開く'),
    h('button', { 'data-act': 'saveAll', disabled: !store.sites.length, title: 'このブラウザにある全部の現場を、取り込んだファイル・資料の Excel と PDF・設定ごと、1つの zip に書き出す（バックアップ用）。「開く」で元に戻せます', onclick: saveAll }, '全現場を保存'));
  drawNav();
  clear(document.getElementById('top')).append(
    h('h1', { id: 'pageName' }, TABS.find(x => x[0] === tab)[1]),
    h('button', { id: 'bkBadge', hidden: true, onclick: () => (store.sites.length > 1 ? saveAll() : saveSite()) }),
    h('span', { id: 'status', class: 'cap', role: 'status' }, statusText),
    undoBtn('undo', '元に戻す', 'Ctrl+Z'), undoBtn('redo', 'やり直す', 'Ctrl+Y'),
    h('button', { 'data-act': 'report', disabled: !site, title: 'この現場の報告メールの文（件名・本文）を、日報と工程表から作って出す（送信はしません）', onclick: reportDlg }, '報告'),
    h('button', { 'data-act': 'save', class: 'primary', disabled: !site, title: 'この現場を、取り込んだファイルごと1つの zip に書き出す', onclick: saveSite }, '保存'),
    // 狭い画面だけ：現場の切り替え・現場ファイルのボタンを出し入れする
    h('button', { id: 'menuBtn', 'aria-expanded': menuOpen ? 'true' : 'false', 'aria-controls': 'side', onclick: () => { menuOpen = !menuOpen; renderTop(); const b = document.getElementById('menuBtn'); b.focus(); morphMenu(b); } }, icon('menu'), h('span', {}, 'メニュー')));
  drawMarks();
}
// スマホの下のメニュー（親指の届く所に、いつも出しておく）
function drawNav() {
  const item = (k, label, cls) => h('button', { class: `${cls}${k === tab ? ' on' : ''}`, 'data-nav': k, 'data-name': label, 'aria-current': k === tab ? 'page' : null, onclick: () => ctx.go(k) }, icon(k), h('span', { class: 'tl' }, label), h('span', { class: 'mark', hidden: true }));
  const rest = TABS.filter(([k]) => !NAV.some(x => x[0] === k) && (k !== 'all' || store.sites.length > 1)), here = rest.some(([k]) => k === tab);
  const more = moreMenu(rest.map(([k, label]) => item(k, label, 'navrow')), { name: 'ほかの画面', cls: 'navpop' }), b = more.firstChild;
  b.replaceChildren(icon('menu'), h('span', { class: 'tl' }, 'ほか')); b.dataset.nav = 'more'; b.className = `navb${here ? ' on' : ''}`;
  if (here) b.setAttribute('aria-current', 'page');
  clear(document.getElementById('navFoot')).append(...NAV.map(([k, label]) => item(k, label, 'navb')), ...more.childNodes);
}
// 右上の知らせ：ファイルに保存していない変更が、設定の日数を過ぎている現場があるとき。押すと、保存する
let bellRung = false;
function drawBackup() {
  const el = document.getElementById('bkBadge');
  if (!el) return;
  const late = store.sites.map(s => backupState(store, s.id, new Date(), +prefs().backup)).filter(b => b.alert), days = Math.max(0, ...late.map(b => b.days));
  const rung = el.hidden && late.length && !bellRung;   // 知らせが出たときに、1回だけ鳴らす
  el.hidden = !late.length; bellRung = !!late.length;
  clear(el).append(icon('bell', rung ? 'ring' : ''), h('span', { class: 'lw' }, `未バックアップ ${days}日`), h('span', { class: 'ln', 'aria-hidden': 'true' }, '要保存'));   // 狭い画面では短く
  el.title = `ファイルに保存していない変更が、${days}日前からあります${store.sites.length > 1 ? `（${late.length} 現場）。押すと、全現場を1つのファイルに保存します` : '。押すと、この現場をファイルに保存します'}`;
  document.body.classList.toggle('bklate', !!late.length);
}
// 項目の横の印（まだの日報・遅れ・期限切れ・件数）。入力のたびの保存のあとにも、書き直す
let markWas = {};
function drawMarks() {
  drawBackup();
  for (const [k, on] of [['undo', undo.canUndo(store.cur)], ['redo', undo.canRedo(store.cur)]]) { const b = document.getElementById(`${k}Btn`); if (b) b.disabled = !on; }
  const site = store.cur, was = markWas; markWas = { site };
  let marks = {};
  try { marks = navMarks(ctx.site); } catch (e) { console.warn(e); }   // 印が出せなくても、画面は使える
  for (const b of document.querySelectorAll('#tabs [data-tab]')) {
    const el = b.querySelector('.mark'), m = marks[b.dataset.tab];
    el.hidden = !m; if (!el.textContent && was.site === site) el.textContent = was[b.dataset.tab] || ''; setNum(el, m ? m.text : ''); el.className = `mark${m && m.level ? ` m-${m.level}` : ''}`; el.title = m ? m.title : '';
    const t = markWas[b.dataset.tab] = m ? m.text : '';
    if (t && was.site === site && was[b.dataset.tab] !== t && !still()) el.animate([{ scale: '.5' }, { scale: '1' }], { duration: 340, easing: 'cubic-bezier(.3, 1.8, .5, 1)' });   // 数が変わったときだけ、はねる
  }
  // 下のメニュー：急ぐもの（遅れ・今日・期限切れ）だけを、数で出す。「ほか」の中は、件数も
  for (const b of document.querySelectorAll('#navFoot [data-nav]')) {
    const el = b.querySelector('.mark'), m = marks[b.dataset.nav], on = m && (m.level || b.classList.contains('navrow'));
    if (!el) continue;
    el.hidden = !on; el.textContent = on ? /\d+/.exec(m.text)?.[0] || '1' : ''; el.className = `mark${on && m.level ? ` m-${m.level}` : ''}`;
    b.setAttribute('aria-label', on ? `${b.dataset.name}（${m.title}）` : b.dataset.name);
  }
}
function setFold(v) {
  folded = v;
  try { localStorage.setItem(FOLD_KEY, v ? '1' : ''); } catch { /* 覚えられない設定のブラウザでも、たたむことはできる */ }
  renderTop();
}

function renderTab() { drawTab(); rollNums(view(), [store.cur, tab].join()); }
function drawTab() {
  const root = clear(view());
  const t = TABS.find(x => x[0] === tab);
  if (!ctx.site && tab !== 'help' && tab !== 'set') {
    root.append(h('div', { class: 'welcome' },
      h('h2', {}, 'はじめに'),
      h('p', {}, '現場を1つ作ると、その現場の現場情報・工程表・日報・月報・TODO・図面仕様書・施工資料を、ここでまとめて扱えます。'),
      h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: addSite }, '新しい現場を作る'), h('button', { onclick: addSample }, 'サンプルの現場で試す'), h('button', { onclick: openSite }, '現場ファイルを開く')),
      h('p', { class: 'cap' }, 'データは、この PC のブラウザの中にだけ保存されます（外へは送りません。ブラウザを閉じても残ります）。大事な現場は「保存」でファイルにして、会社の所定の場所に置いてください。')));
    return;
  }
  try { t[2](root, ctx); }
  catch (e) { console.error(e); root.append(h('div', { class: 'empty' }, `画面を表示できませんでした：${e.message}`)); }
}
let shownAt = '';   // いま見せている現場と画面
function renderAll() { if (tab === 'all' && store.sites.length < 2) tab = 'home'; if (ctx.site) undo.open(ctx.site); renderTop(); drawTab(); const at = [store.cur, tab].join(), fresh = at !== shownAt; shownAt = at; rollNums(view(), at, { fresh, delay: enter(view()) }); }

// 現場を1つ足して、開く
function pushSite(s, to = 'info') {
  store.sites.push(s); store.cur = s.id; tab = to; ctx.ui = {};
  ctx.save(); renderAll(); view().scrollTop = 0;
}
function addSite() {
  pushSite(newSite());
  toast('新しい現場を作りました。現場情報を入れてください。');
}
function addSample() {
  pushSite(sampleSite(), 'home');
  toast('サンプルの現場（架空の内容）を追加しました。');
}
// 文字をクリップボードに入れる。入れられたら true
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    // クリップボードの機能が使えない開き方（古いブラウザなど）のときの、もう1つの方法
    const ta = h('textarea', { style: 'position:fixed;left:0;top:0;opacity:0' });
    ta.value = t; document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

// 送信者（報告メールのあいさつと署名に出す名前）。このブラウザに覚えておく（現場ファイルには入れない。現場情報の当社担当は変えない）
const senderOf = site => String(store.sender || '').trim() || String(site?.info?.tanto || '').trim();
function setSender(name) { store.sender = String(name || '').trim(); ctx.saveApp(); }

// 「保存」のあと：送信者を入れて、報告メールの本文を作る（作らないときは、閉じる）
function senderDlg() {
  const site = ctx.site;
  if (!site) return;
  const inp = h('input', { type: 'text', 'aria-label': '送信者', value: senderOf(site), placeholder: '空なら、現場情報の当社担当',
    onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.closest('.dlg')?.querySelector('.foot button.primary')?.click(); } } });
  dialog({
    title: '送信者',
    body: h('div', { class: 'mail' },
      h('p', { class: 'msg' }, '報告メールを作るときは、送信者（メールを送る人の名前）を入れて、「メール本文を作る」を押してください。'),
      h('label', { class: 'cap' }, '送信者'), inp,
      h('p', { class: 'cap' }, '入れた名前は、このブラウザが覚えます（次からは、入った状態で出ます）。メールを作らないときは「閉じる」。')),
    buttons: [{ label: '閉じる' }, { label: 'メール本文を作る', primary: true, onClick: () => { setSender(inp.value); setTimeout(reportDlg, 0); } }]
  });
  inp.focus(); inp.select();
}

// 報告：その日の日報と工程表から、報告メールの件名・本文を作って出す（送信はしない。コピーして、メールに貼る）
function reportDlg() {
  const site = ctx.site;
  if (!site) return;
  const v = { date: reportDates(site)[0] || today(), kind: 'naibu', to: '', from: senderOf(site), sign: store.sign };
  const subject = h('input', { type: 'text', 'aria-label': '報告の件名' });
  const body = h('textarea', { 'aria-label': '報告の本文', rows: 20, class: 'mailbody' });
  const toIn = h('input', { type: 'text', 'aria-label': '報告の宛先', oninput: e => { v.to = e.target.value; draw(true); } });
  const fromIn = h('input', { type: 'text', 'aria-label': '報告の送信者', value: v.from, placeholder: '空なら、現場情報の当社担当', oninput: e => { v.from = e.target.value; setSender(v.from); draw(true); } });
  const addrIn = h('input', { type: 'text', inputmode: 'email', 'aria-label': '報告のメールアドレス', placeholder: '空でもよい（メールアプリで入れる）。複数は「,」で区切る' });
  const hint = h('p', { class: 'cap' });
  let made = null;   // 最後に入れた、直す前の文
  // keep：宛先・送信者を打っているとき。本文を直してあれば、直した所は残して、あいさつと署名の行だけを入れ替える
  const draw = keep => {
    const m = reportMail(site, v);
    if (keep && made && (body.value !== made.body || subject.value !== made.subject)) { const t = swapLines(body.value, made.body, m.body); if (t !== null) { body.value = t; made = m; } }
    else { subject.value = m.subject; body.value = m.body; made = m; }
    toIn.placeholder = v.kind === 'kyaku' ? `空なら、現場情報の客先担当（${site.info.kyakuTanto || 'ご担当者'}）` : '空なら「関係者各位」（例：○○部長）';
    hint.textContent = site.daily.some(d => d.date === v.date)
      ? '件名と本文は、ここで直せます。対象日・向きを変えると、文を作り直します（直した内容は消えます）。宛先・送信者を変えると、あいさつと署名だけが替わります（署名を登録してあるときは、署名はそのままです）。'
      : 'この日の日報がありません。先に「日報・月報」で日報を入れると、作業内容・次回の作業・課題が入ります。';
  };
  // 署名：ここで登録・直すと、このブラウザが覚えて、本文の終わりに入る。本文を直してあれば、終わりの署名だけを入れ替える
  const signCap = h('summary', {}), signMsg = h('p', { class: 'warnline', hidden: true }, '⚠ 本文の終わりに前の署名が見つからないので、入れ替えられませんでした（登録はできています）。本文の終わりを、直接直してください。');
  const drawSign = () => { signCap.textContent = `署名（${cleanSign(store.sign) ? '登録済み。押すと直せます' : 'まだ登録していません。押すと登録できます'}）`; };
  const signIn = h('textarea', { rows: 5, 'aria-label': '報告の署名', placeholder: SIGN_PH, oninput: e => {
    v.sign = store.sign = e.target.value; ctx.saveApp(); drawSign();
    const m = reportMail(site, v), t = body.value === made.body ? m.body : swapSign(body.value, made.sign, m.sign);
    if (t !== null) body.value = t;
    signMsg.hidden = t !== null; made = m;
  } });
  signIn.value = store.sign || '';
  const signBox = h('details', { id: 'mailSign' }, signCap, signIn, signMsg, h('p', { class: 'cap' }, '本文の終わりに、このまま入ります。このブラウザが覚えます（左のメニューの「設定」でも直せます）。空にすると、会社名と送信者の2行に戻ります。'));
  drawSign(); draw();
  // 報告メールを作った時刻を、その日の日報に残す（ホームの「今日の流れ」の印）。送信したかどうかは、このツールでは分からない
  const mark = () => { const ds = site.daily.filter(x => x.date === v.date); if (ds.length) { for (const d of ds) d.mailed = new Date().toISOString(); ctx.save(); if (tab === 'home') ctx.render(); } };
  const copy = async (el, name) => { toast(await ctx.copy(el.value) ? `${name}をコピーしました。メールに貼り付けてください。` : `${name}をコピーできませんでした。欄の中を選んで、コピーしてください。`, undefined); return false; };
  // 既定のメールアプリ（Outlook など）で、新しいメールを開く。送るのは、メールアプリの「送信」
  // 本文が長いと、リンク（mailto:）では渡せない。そのときは、下書きファイル（.eml）にして渡す（開くと、宛先・件名・本文の入ったメールが開く）
  const longIn = h('select', { 'aria-label': '本文が長いときの開き方', onchange: e => { store.mailLong = e.target.value; ctx.saveApp(); } },
    h('option', { value: 'eml' }, '下書きファイルで開く（本文も入る）'), h('option', { value: 'paste' }, '宛先と件名だけ開く（本文は貼り付け）'));
  longIn.value = store.mailLong === 'paste' ? 'paste' : 'eml';
  const openMail = async () => {
    const mail = { to: addrIn.value, subject: subject.value, body: body.value };
    const m = mailtoUrl(mail);
    const copied = await copyText(body.value); // 本文はコピーもしておく（メールに入らなかったときに、貼り付けられる）
    if (m.bad.length) toast(`メールアドレスの形でないので、宛先に入れていません：${m.bad.join('、')}。メールアプリで入れてください。`, 'err');
    if (!m.body && longIn.value === 'eml') {
      const name = `${safeName(`作業報告_${v.date}`)}.eml`;
      download(name, mailEml(mail), 'message/rfc822');
      toast(`下書きファイル「${name}」を保存しました。開くと、宛先・件名・本文の入ったメールが開きます。内容を確かめてから、メールアプリで送信してください。`);
      return;
    }
    const a = h('a', { href: m.url, style: 'display:none' });
    document.body.append(a); a.click(); a.remove();
    toast(m.body ? 'メールアプリを開きました。内容を確かめてから、メールアプリで送信してください。'
      : copied ? 'メールアプリを開きました（宛先・件名）。本文は長いので、コピーしてあります。メールの本文に貼り付けてください（Ctrl+V）。'
        : 'メールアプリを開きました（宛先・件名）。本文は長いので入っていません。「本文をコピー」で貼り付けてください。');
  };
  const ask = () => askDlg(ctx, {
    title: 'Claude に報告メールを頼む', ph: '例：もっと短く。遅れの理由は、搬入口が狭かったこと。',
    lead: 'いまの件名と本文から、頼む文を作ります。答えを読み取ると、件名と本文が入れ替わります（送信はしません）。',
    prompt: memo => mailPrompt({ subject: subject.value, body: body.value, kind: v.kind }, memo),
    read: text => {
      const m = readMail(text);
      if (!m) { toast('件名と本文を読み取れませんでした（「■ 件名：」「■ 本文：」の形の答えを、全部貼り付けてください）。', 'err'); return false; }
      const old = [subject.value, body.value];
      subject.value = m.subject || old[0]; body.value = m.body;
      toast('件名と本文を入れ替えました。数字・名前が変わっていないか、送る前に確かめてください。', '', { label: '元に戻す', onClick: () => { [subject.value, body.value] = old; } });
      return true;
    }
  });
  dialog({
    title: '報告メール', wide: true,
    body: h('div', { class: 'mail' },
      h('div', { class: 'bar' },
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '対象日'),
          h('input', { type: 'date', 'aria-label': '報告の対象日', value: v.date, onchange: e => { if (e.target.value) { v.date = e.target.value; draw(); } } })),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '向き'),
          h('select', { 'aria-label': '報告の向き', onchange: e => { v.kind = e.target.value; draw(); } },
            h('option', { value: 'naibu' }, '社内向け'), h('option', { value: 'kyaku' }, '客先向け'))),
        h('span', { class: 'grp grow' }, h('span', { class: 'cap' }, '宛先'), toIn),
        h('span', { class: 'grp grow' }, h('span', { class: 'cap' }, '送信者'), fromIn)),
      h('div', { class: 'bar' }, h('span', { class: 'grp grow' }, h('span', { class: 'cap' }, '送り先のメールアドレス'), addrIn),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '本文が長いとき'), longIn)),
      signBox,
      h('label', { class: 'cap' }, '件名'), subject,
      h('label', { class: 'cap' }, '本文'), body,
      h('div', { class: 'bar' }, h('button', { 'data-act': 'mailAsk', title: '頼む文を作って、Claude にメールの文を直してもらう', onclick: ask }, 'Claude に頼む'),
        h('span', { class: 'cap' }, 'この件名と本文を、Claude に読みやすく直してもらいます。')),
      hint,
      h('p', { class: 'cap' }, '「メールアプリで開く」を押すと、この PC の既定のメールアプリ（Outlook など）で、宛先・件名・本文の入った新しいメールが開きます。本文が長いときは、下書きファイル（.eml）を保存します。保存されたファイルを開くと、宛先・件名・本文の入ったメールが開きます（開いても下書きにならないメールアプリでは、「本文が長いとき」を「宛先と件名だけ開く」に変えてください）。このツールからは送信しません。送る前に、内容（特に客先向けの進捗・遅延の書き方）を確かめてください。')),
    buttons: [{ label: '閉じる' }, { label: '件名をコピー', onClick: () => copy(subject, '件名') }, { label: '本文をコピー', onClick: () => { mark(); return copy(body, '本文'); } }, { label: 'メールアプリで開く', primary: true, onClick: async () => { await openMail(); mark(); return false; } }]
  });
}

async function removeSite() {
  const s = ctx.site;
  if (!s) return;
  if (!await confirmDlg(`現場「${siteLabel(s)}」を削除します。取り込んだファイルも、このブラウザから消えます。\n残したい場合は、先に「保存」でファイルにしてください。`, '削除する', true)) return;
  const drop = fileIdsOf(s);
  undo.forget(s.id);
  store.sites = store.sites.filter(x => x.id !== s.id);
  store.cur = store.sites[0]?.id || null; ctx.ui = {}; tab = 'home';   // 「設定」から消すので、次の現場（無ければ、はじめの画面）を見せる
  renderAll(); view().scrollTop = 0;
  if (!await saveThenDrop(drop)) toast(`現場を一覧から外しましたが、${NOT_SAVED}`, 'err');
}

// 現場に取り込んだファイルを、ブラウザの保存場所から集める。missing：ブラウザに残っていなかったファイルの名前
async function filesOf(s) {
  const files = [], missing = [], seen = new Set(); // 同じファイルは1回だけ（id で見分ける。名前が同じ別のファイルは、別に数える）
  for (const f of fileRefs(s)) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    const blob = await db.getFile(f.id), name = f.name || '写真.jpg';
    if (blob) files.push({ id: f.id, name, data: new Uint8Array(await blob.arrayBuffer()) });
    else missing.push(name);
  }
  return { files, missing };
}

// 書き出しは、1つずつ（途中でもう一度押されても、重ねて始めない）
let saving = false;
const saveLock = fn => async () => {
  if (saving) { toast('いま書き出しています。終わるまで、お待ちください。'); return; }
  saving = true;
  try { await fn(); } finally { saving = false; }
};

// できたファイルを、設定で決めたフォルダに書く。フォルダが無い・書けないときは、いつものダウンロード。返す値：書いたフォルダの呼び名（ダウンロードなら ''）
async function saveOut(dir, name, buf) {
  if (dir) {
    try { await writeTo(dir, name, buf); markDone(); return `「${dir.name}」フォルダ`; }
    catch (e) { console.warn(e); toast(`「${dir.name}」フォルダに書けなかったので、ダウンロードに出します。`, 'err'); }
  }
  download(name, buf, 'application/zip');
  return '';
}

// 資料（Excel・PDF）を作っている間の画面。閉じるまで、ほかの操作はできない
function progDlg(text) {
  const prog = h('p', { id: 'saveProg', class: 'msg' }, '資料（Excel・PDF）を作っています…'), bar = progBar();
  const dlg = dialog({ title: '保存', body: h('div', {}, prog, bar.el, h('p', { class: 'cap' }, text)), buttons: [], closable: false });
  return { close: () => dlg.close(), say: (t, k) => { prog.textContent = t; bar.set(k); } };
}
// これまでに作った資料を、Excel と PDF にする（作れなかったものは failed。保存は止めない）
async function docsOf(s, prog, head = '') {
  try { return await buildDocs(ctx, s, (n, all, name) => prog.say(`${head}${name ? `資料（Excel・PDF）を作っています… ${n + 1} ／ ${all}　${name}` : 'ファイルにまとめています…'}`, name ? n / all : 1)); }
  catch (e) { console.warn(e); return { docs: [], failed: ['資料（Excel・PDF）'] }; }
}
const some = (a, n) => `${a.slice(0, n).join('、')}${a.length > n ? ' ほか' : ''}`;
// 作れなかった資料・無かったファイルの知らせ（無ければ ''）
const lacks = (failed, missing) => [
  failed.length ? `${failed.length} 件の資料を作れませんでした（各タブの「印刷・PDF」「Excel」から出してください）：${some(failed, 4)}` : '',
  missing.length ? `${missing.length} 件のファイルがこのブラウザに残っておらず、入っていません：${some(missing, 5)}` : ''
].filter(Boolean).join('。');

// 全部の現場を、資料の Excel・PDF と設定も入れて、1つのファイルに書き出す（ブラウザのデータを消した・PC を替えるときの備え）
const saveAll = saveLock(async () => {
  if (!store.sites.length) return;
  const dir = await readyDir();
  try {
    const items = [], missing = [], failed = [], sites = [...store.sites], prog = progDlg('全部の現場のデータと取り込んだファイルに加えて、資料の Excel と PDF・設定も、1つのファイル（zip）に入れます。現場が多いと、時間がかかります。');
    let buf;
    try {
      for (const [n, s] of sites.entries()) {
        const label = siteLabel(s), r = await filesOf(s), made = await docsOf(s, prog, `現場 ${n + 1} ／ ${sites.length}「${label}」　`);
        items.push({ site: s, files: r.files, docs: made.docs, label });
        missing.push(...r.missing); failed.push(...made.failed.map(x => `${label} ${x}`));
      }
      prog.say('ファイルにまとめています…');
      buf = await packAll(items, appOf(store, prefs()));
    } finally { prog.close(); }
    const at = await saveOut(dir, `施工管理資料_全現場_${today().replace(/-/g, '')}.zip`, buf);
    for (const s of sites) noteSaved(store, s.id);
    ctx.saveApp(); drawBackup();
    const bad = lacks(failed, missing), n = items.reduce((k, x) => k + x.docs.length, 0);
    if (bad) toast(`全部の現場（${items.length} 現場）を書き出しましたが、${bad}`, 'err');
    else toast(`全部の現場（${items.length} 現場と、資料の Excel・PDF ${n} 件）を、1つのファイルに${at ? `して、${at}に保存しました。` : '書き出しました。会社の所定の場所に置いてください。'}`);
  } catch (e) { toast(`保存できませんでした：${e.message}`, 'err'); }
});

// 置き換える前の内容を、「元に戻す」で戻せるように覚えておく（このページでまだ開いていない現場・保存を待っている入力も）
const keepOld = s => { undo.open(s); undo.note(s); undo.cut(s.id); };
const lostNote = a => (a.length ? `取り込んだファイルのうち ${a.length} 件は、壊れていて読めませんでした：${a.slice(0, 3).join('、')}` : '');

// 全部の現場のファイルを開く：同じ現場は、ファイルの内容で置き換える。ファイルに無い現場は、そのまま残す
// （「無いものだけを足す」を選ぶと、同じ現場は置き換えず、いまの内容を残して、無いものだけを足す）
async function openAll(items, failed = [], app = {}) {
  const same = items.filter(it => store.sites.some(x => x.id === it.site.id)).length;
  const msg = `全部の現場のファイルです（${items.length} 現場）。`
    + (failed.length ? `\nほかに ${failed.length} 現場は、壊れていて読めません（読める現場だけを読み込みます）。` : '')
    + (same ? `\nこのうち ${same} 現場は、すでにこのブラウザにあります。「無いものだけを足す」は、いまの内容を残して、いまの現場に無い日報・作業・TODO・図面などだけを足します。「置き換えて読み込む」は、その現場のいまの内容を消して、ファイルの内容にします。` : '')
    + '\nファイルに入っていない現場は、そのまま残ります。設定は、この PC でまだ決めていないものだけ入ります。';
  const how = !same ? (await confirmDlg(msg, '読み込む') ? 'put' : '') : await new Promise(ok => {
    dialog({ title: '全部の現場のファイル', closable: false, body: h('p', { class: 'msg' }, msg), buttons: [{ label: 'やめる', onClick: () => ok('') }, { label: '置き換えて読み込む', danger: true, onClick: () => ok('put') }, { label: '無いものだけを足す', primary: true, onClick: () => ok('merge') }] });
  });
  if (!how) return;
  let n = 0, more = 0;
  const drop = [];
  try {
    for (const { site, files } of items) {
      tidy(site);
      // 先に新しいファイルを書いてから、要らなくなったものだけを消す（途中で失敗しても、元の現場が残る）
      const k = store.sites.findIndex(x => x.id === site.id);
      if (k >= 0 && how === 'merge') {
        const cur = store.sites[k], picks = mergePlan(cur, site).rows.filter(r => r.on);
        if (picks.length) { keepOld(cur); for (const f of files) if (!await db.getFile(f.id)) await db.putFile(f.id, new Blob([f.data])); applyMerge(cur, site, picks); ctx.mark([cur]); more += picks.length; }
        n++; continue;
      }
      for (const f of files) await db.putFile(f.id, new Blob([f.data]));
      if (k >= 0) {
        keepOld(store.sites[k]); drop.push(...fileIdsOf(store.sites[k]));
        store.sites[k] = site; ctx.mark([site]);   // 置き換えも「元に戻す」で戻せる。あとの変更と混ざらない
      } else store.sites.push(site);
      n++;
    }
  } catch (e) { toast(`${n} 現場まで読み込みましたが、途中で止まりました：${e.message || e}`, 'err'); }
  fillApp(store, app);
  if (app.prefs && !prefsSaved()) setPrefs(app.prefs);
  if (!store.sites.some(x => x.id === store.cur)) store.cur = store.sites[0]?.id || null;
  tab = 'home'; ctx.ui = {};
  renderAll(); view().scrollTop = 0;
  if (!await saveThenDrop(drop)) toast(`${n} 現場を画面に読み込みましたが、${NOT_SAVED}`, 'err');
  else if (n === items.length) { const lost = items.flatMap(x => x.lost || []); toast((failed.length ? `${n} 現場を読み込みました（${failed.length} 現場は、壊れていて読めませんでした）。` : `${n} 現場を読み込みました。`) + (how === 'merge' ? `もうある現場には、無いもの ${more} 件を足しました。` : '') + lostNote(lost), failed.length || lost.length ? 'err' : undefined); }
}

const saveSite = saveLock(async () => {
  const s = ctx.site;
  if (!s) return;
  const dir = await readyDir();   // 許可の確認は、押した直後でないと出せない
  let at = '';
  try {
    const { files, missing } = await filesOf(s);
    // これまでに作った資料を、Excel と PDF にして「資料」フォルダに入れる（できなかったものは、あとで知らせる）
    const prog = progDlg('現場のデータ（JSON）と取り込んだファイルに加えて、これまでに作った資料を Excel と PDF にして、同じファイル（zip）の「資料」フォルダに入れます。');
    let made, buf;
    try { made = await docsOf(s, prog); buf = await packSite(s, files, made.docs); }
    finally { prog.close(); }
    at = await saveOut(dir, zipNameOf(store.sites, s, today()), buf);
    noteSaved(store, s.id); ctx.saveApp(); drawBackup();
    const bad = lacks(made.failed, missing);
    if (bad) toast(`現場ファイルを書き出しましたが、${bad}`, 'err');
    else toast(`現場ファイルを${at ? `、${at}に保存しました` : '書き出しました'}（現場のデータと、資料の Excel・PDF ${made.docs.length} 件）。`);
  } catch (e) { toast(`保存できませんでした：${e.message}`, 'err'); return; }
  if (prefs().ask === 'on') senderDlg(); // 保存のあと：送信者を入れて、報告メールの本文を作れる
});

async function openSite() {
  const [file] = await pickFiles('.zip,.json');
  if (!file) return;
  let site, files = [], lost = [];
  try {
    if (/\.json$/i.test(file.name)) {
      site = siteFromJson(await file.text());
    } else {
      const r = await unpackAny(await file.arrayBuffer());
      if (r.kind === 'all') { await openAll(r.items, r.failed, r.app); return; } // 「全現場を保存」で作ったファイル
      ({ site, files, lost } = r.items[0]);
    }
  } catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); return; }
  tidy(site);

  const put = async asCopy => {
    const inZip = new Map(files.map(f => [f.id, f]));
    const drop = []; // 置き換えで要らなくなるファイル（一覧を保存できてから消す）
    if (asCopy) {
      // 別の現場として追加：id を振り直す。ファイルは、読み込んだファイルに無ければ、このブラウザにあるものを写して別に持つ
      // （元の現場と同じファイルを指したままにすると、片方を削除したときに、もう片方のファイルも消えてしまう）
      const map = new Map();
      site = clone(site); site.id = uid();
      for (const f of fileRefs(site)) {
        if (!map.has(f.id)) {
          const nid = uid(), src = inZip.get(f.id);
          const blob = src ? new Blob([src.data]) : await db.getFile(f.id);
          if (blob) await db.putFile(nid, blob);
          map.set(f.id, nid);
        }
        f.id = map.get(f.id);
      }
    } else {
      // 置き換え：先に新しいファイルを書き、一覧を保存できてから、要らなくなったものだけを消す
      // （ファイルの入っていない JSON を開いたときに、ブラウザにあるファイルを消さない。途中で失敗しても、元の現場が残る）
      for (const f of files) await db.putFile(f.id, new Blob([f.data]));
      const old = store.sites.find(x => x.id === site.id);
      if (old) { keepOld(old); drop.push(...fileIdsOf(old)); }
      store.sites = store.sites.filter(x => x.id !== site.id);
    }
    store.sites.push(site); store.cur = site.id; tab = 'home'; ctx.ui = {};
    ctx.mark([site]);
    renderAll(); view().scrollTop = 0;
    if (await saveThenDrop(drop)) toast(`現場「${siteLabel(site)}」を読み込みました。${lostNote(lost)}`, lost.length ? 'err' : undefined);
    else toast(`現場「${siteLabel(site)}」を画面に読み込みましたが、${NOT_SAVED}`, 'err');
  };
  if (store.sites.some(x => x.id === site.id)) {
    dialog({
      title: '同じ現場があります',
      body: h('p', { class: 'msg' }, `この現場「${siteLabel(site)}」は、すでにこのブラウザにあります。どうしますか。`),
      buttons: [{ label: 'やめる' }, { label: '別の現場として追加する', onClick: () => put(true) }, { label: 'いまの内容を、読み込んだ内容で置き換える', danger: true, onClick: () => put(false) },
        { label: '照合して、無いものだけを足す', primary: true, onClick: () => { store.cur = site.id; ctx.ui = {}; renderAll(); mergeDlg(ctx, ctx.site, site, files, { done: () => renderAll() }); } }]
    });
  } else await put(false);
}

// 保存した現場ファイルから、いまの現場に無い日報だけを足す（日報の画面のボタン）
async function pickMissing(kinds, what) {
  const [file] = await pickFiles('.zip,.json');
  if (!file) return;
  let items;
  try { items = /\.json$/i.test(file.name) ? [{ site: siteFromJson(await file.text()), files: [] }] : (await unpackAny(await file.arrayBuffer())).items; }
  catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); return; }
  const from = pickSite(ctx.site, items.map(x => x.site));
  if (!from) { toast('このファイルに、いまの現場が見つかりません。別のファイルを選んでください。', 'err'); return; }
  mergeDlg(ctx, ctx.site, tidy(from), items.find(x => x.site === from).files, { kinds, what, done: () => renderAll() });
}

async function boot() {
  installPrintCss(); installMicro();
  tab = prefs().start;
  watchPrefs(() => { if (tab === 'set') renderTab(); });
  // 画面の幅が変わって、表とカードが入れ替わるとき（書いている途中なら、閉じるのを待つ）
  const swap = () => { if (document.querySelector('.modal')) setTimeout(swap, 300); else renderTab(); };
  narrow.addEventListener('change', () => { renderTop(); if (!['home', 'all', 'help', 'set'].includes(tab)) swap(); });
  try {
    const s = await db.loadStore();
    db.keep(); // ブラウザに「このページのデータは勝手に消さない」ように頼む（断られても、そのまま使える）
    if (s && Array.isArray(s.sites)) { store = s; saver.setBase(s.rev); store.sites = store.sites.map(x => tidy(normalizeSite(x))); if (!store.sites.some(x => x.id === store.cur)) store.cur = store.sites[0]?.id || null; }
    // 待ちのファイル（「元に戻す」のために残していたもの）のうち、1日を過ぎて、使っていないものを消す
    const w = splitDrops(store.wait, new Set(store.sites.flatMap(fileIdsOf)));
    store.wait = w.keep;
    for (const id of w.del) db.delFile(id).catch(() => {});
  } catch (e) { console.error(e); }
  renderAll();
  startPwa();
  listenZac(ctx, tabInfo.inboxPickDlg);   // Chrome の拡張機能から届く ZAC の案件
  if (!db.persistent) toast('このブラウザには保存できない設定です。作ったものは「保存」でファイルにしてください。', 'err');
  // 閉じる・再読み込みの直前：まだ保存していない変更（入力から 400 ミリ秒以内・保存の途中）があれば、すぐ保存しにいき、
  // 保存が終わる前にページが消えないように、ブラウザの「このページを離れますか」を出す（保存が済んでいれば、何も出さない）。
  // 確かめの表示が出ているあいだは保存が進まないことがある。「このページにとどまる」を選べば、保存が終わる
  window.addEventListener('beforeunload', e => {
    if (!saveTimer && !saver.busy && !saver.dirty) return; // dirty：保存に失敗したまま（もう一度保存を試みる）
    flush();
    if (db.persistent && !saver.conflict) { e.preventDefault(); e.returnValue = ''; }
  });
  // 別のタブ・別のアプリに切り替えたとき（スマホでは、そのまま閉じられることがある）も、待たずに保存する
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flush(); });
  // 開いたまま日が変わったら、今日の時点（基準日・遅れ・今日の日報）で描き直す
  let day = today();
  window.addEventListener('focus', () => { if (day === today()) return; day = today(); saveNow(); resetBase(); renderAll(); });
  // Ctrl+Z・Ctrl+Y（入力欄の中では、ブラウザの「元に戻す」に任せる）
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), dir = !(e.ctrlKey || e.metaKey) || e.altKey ? '' : k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : k === 'y' ? 'redo' : '';
    if (!dir || e.target.closest?.('textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=file], [type=range], [type=color])') || document.querySelector('.modal')) return;
    e.preventDefault(); step(dir);
  });
  window.__sekou = { ctx, fitTables, flush, addSite: pushSite, setPrefs, progBar }; // 画面の確認（test/e2e.mjs）用
}
boot();
