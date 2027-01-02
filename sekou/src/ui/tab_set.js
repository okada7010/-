// 設定：画面の見た目、はじめに開く画面、報告メール。選ぶと、すぐ替わる
import { canPick, savedDir, pickDir, clearDir } from './savedir.js';
import { canPwa, onInstall, install } from './pwa.js';
import { h, field, toast } from './ui.js';
import { reveal } from './micro.js';
import { icon } from './icons.js';
import { PREFS, stdOf } from '../core/prefs.js';
import { prefs, setPrefs } from './theme.js';
import { usage } from './db.js';
import { backupState } from '../core/backup.js';
import { fmtDate, ymd } from '../core/util.js';
import { siteLabel } from '../core/model.js';
import { zacUrl } from '../core/zac.js';
import { urlBox } from './zac.js';

const change = part => { if (!setPrefs(part)) toast('画面に反映しましたが、このブラウザは設定を覚えられません（閉じると、元に戻ります）。', 'err'); };
const FACE = { light: 'sun', dark: 'moon' };
const row = k => {
  const d = PREFS.find(x => x.k === k), now = prefs()[k];
  return h('fieldset', { class: 'optrow' }, h('legend', {}, d.label),
    h('div', { class: 'opts' }, d.opts.map(([v, label, color]) => h('label', { class: 'opt' },
      h('input', { type: 'radio', name: k, value: v, checked: v === now, onchange: e => (k === 'theme' ? reveal(e.target.parentElement, () => change({ [k]: v })) : change({ [k]: v })) }),
      h('span', {}, color ? h('i', { style: { background: color } }) : k === 'theme' && FACE[v] ? icon(FACE[v]) : null, label)))),
    d.note ? h('p', { class: 'cap' }, d.note) : null);
};
// 署名の書き方の例（入力欄が空のときに、薄く出す）
export const SIGN_PH = '例：\n――――――――――――\n株式会社APT　○○部\n氏名\nTEL 00-0000-0000 ／ メールアドレス\n――――――――――――';
const card = (title, ...kids) => h('section', { class: 'card' }, h('h3', {}, title), kids);

const mb = n => (n < 1024 * 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`);
// ブラウザの保存場所：使っている量と、消されにくい設定か
function storageCard() {
  const box = h('div', { id: 'storage' }, h('p', { class: 'cap' }, '調べています…'));
  usage().then(u => box.replaceChildren(...(u.used == null || !u.quota ? [h('p', { class: 'cap' }, 'このブラウザでは、使っている量を調べられません。')] : [
    h('p', {}, h('b', {}, mb(u.used)), ` 使用中（使える量の目安 ${mb(u.quota)}）`),
    h('div', { class: 'meter', role: 'img', 'aria-label': `使用量 ${(u.used / u.quota * 100).toFixed(1)}%` }, h('span', { style: { width: `${Math.min(100, Math.max(0.5, u.used / u.quota * 100))}%` } })),
    u.used / u.quota > 0.8 ? h('p', { class: 'warnline' }, '⚠ 残りが少なくなっています。「全現場を保存」でファイルにしてから、終わった現場を削除してください。') : null,
    h('p', { class: 'cap' }, u.kept ? 'PC の空きが少なくなっても、ブラウザが自動では消さない設定になっています。' : 'PC の空きが少なくなると、ブラウザが自動で消すことがあります。こまめに「保存」でファイルにしてください。')].filter(Boolean))));
  return box;
}

// 保存先のフォルダ：決めておくと、「保存」「全現場を保存」のファイルを、そこに直接書く
function dirCard() {
  const box = h('div', { id: 'saveDir' });
  const draw = async () => {
    if (!canPick()) { box.replaceChildren(h('p', { class: 'cap' }, 'このブラウザでは、フォルダを決められません（PC の Chrome・Edge で使えます）。「保存」のファイルは、ダウンロードに出ます。')); return; }
    const d = await savedDir();
    box.replaceChildren(
      h('div', { class: 'bar' }, h('span', {}, d ? h('b', {}, `「${d.name}」フォルダに保存します`) : 'まだ決めていません（ダウンロードに出ます）'),
        h('button', { 'data-act': 'dirPick', onclick: async () => { try { if (await pickDir()) { await draw(); toast('保存先のフォルダを決めました。'); } } catch (e) { toast(`フォルダを使えませんでした：${e.message}`, 'err'); } } }, d ? '別のフォルダにする' : 'フォルダを選ぶ'),
        d ? h('button', { 'data-act': 'dirClear', onclick: async () => { await clearDir(); await draw(); toast('ダウンロードに出すように戻しました。'); } }, 'やめる') : null),
      h('p', { class: 'cap' }, 'ファイルの名前には日付が入ります。同じ日にもう一度保存すると、その日のファイルを新しい内容に置き換えます。前の日までのファイルは残ります。'));
  };
  draw();
  return box;
}
// アプリとして使う：公開ページのときだけ、入れるボタンを出す
function appCard() {
  if (!canPwa()) return h('p', { class: 'cap' }, 'ファイルを直接開いているので、いまのままで、電波のない所でも使えます。公開ページで開くと、PC・スマホにアプリとして入れられます。');
  const b = h('button', { 'data-act': 'install', hidden: true, onclick: install }, 'この端末に入れる');
  onInstall(v => { b.hidden = !v; });
  return h('div', {}, h('div', { class: 'bar' }, b), h('p', {}, '一度開いた端末では、電波のない所でも、このページが開きます。'),
    h('p', { class: 'cap' }, 'ホーム画面に置くには：Chrome・Edge はアドレス欄の右の「インストール」か上のボタン、iPhone の Safari は「共有」→「ホーム画面に追加」。iPhone では、ホーム画面から開いたときのデータが、Safari で開いたときのデータと別になることがあります。先に「保存」でファイルにして、「開く」で移してください。'));
}

// ZAC の場所：会社ごとに違うので、このブラウザにだけ覚える
function zacField(ctx) {
  const v = { zacUrl: ctx.store.zacUrl || '' }, bad = h('p', { class: 'warnline', hidden: true }, '⚠ https:// で始まる URL を入れてください（いまの内容は、覚えていません）。');
  return h('div', {}, urlBox(h('div', { class: 'form' }, field({ k: 'zacUrl', label: 'ZAC の URL', ph: 'https://' }, v, () => { const t = v.zacUrl.trim(), u = zacUrl(t); bad.hidden = !t || !!u; ctx.store.zacUrl = u; ctx.saveApp(); }))), bad,
    h('p', { class: 'cap' }, '現場情報の「ZAC の案件」の「ZAC を開く」で開く場所です。ログインは ZAC の画面で行います（ID・パスワードは、ここに入れません）。'));
}

export function render(root, ctx) {
  const mail = { sender: ctx.store.sender || '', sign: ctx.store.sign || '', long: ctx.store.mailLong === 'paste' ? 'paste' : 'eml' };
  root.append(h('div', { class: 'set' },
    card('画面の見た目', ['theme', 'tone', 'bg', 'size', 'motion'].map(row)),
    card('開いたとき', row('start')),
    card('報告メール',
      h('div', { class: 'form' },
        field({ k: 'sender', label: '送信者', ph: '空なら、現場情報の当社担当' }, mail, () => { ctx.store.sender = mail.sender.trim(); ctx.saveApp(); }),
        field({ k: 'long', label: '本文が長いとき', type: 'select', opts: [['eml', '下書きファイルで開く（本文も入る）'], ['paste', '宛先と件名だけ開く（本文は貼り付け）']] }, mail, () => { ctx.store.mailLong = mail.long; ctx.saveApp(); }),
        field({ k: 'sign', label: '署名', type: 'area', rows: 6, ph: SIGN_PH }, mail, () => { ctx.store.sign = mail.sign; ctx.saveApp(); })),
      h('p', { class: 'cap' }, '署名は、報告メールの本文の終わりに、このまま入ります。空なら、会社名と送信者の2行が入ります。'),
      row('ask')),
    card('ZAC', zacField(ctx)),
    card('バックアップ', row('backup'),
      ctx.store.sites.length ? h('ul', { class: 'bklist' }, ctx.store.sites.map(s => { const b = backupState(ctx.store, s.id); return h('li', {}, h('span', {}, siteLabel(s)), h('span', { class: 'cap' }, b.at ? `最後に保存した日 ${fmtDate(ymd(new Date(b.at)))}${b.since ? '（そのあと変更あり）' : ''}` : b.since ? 'まだファイルに保存していません' : '変更はありません')); })) : null,
      h('h4', {}, '保存先のフォルダ'), dirCard(),
      h('h4', {}, 'ブラウザの保存場所'), storageCard()),
    card('アプリとして使う', appCard()),
    h('div', { id: 'setSite' }, card('現場の追加・削除',
      h('div', { class: 'bar' }, h('button', { 'data-act': 'sample', onclick: () => ctx.addSample() }, 'サンプルの現場を足す'), h('span', { class: 'cap' }, '架空の内容の現場で、ひととおり試せます。')),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'delSite', class: 'danger', disabled: !ctx.site, onclick: () => ctx.removeSite() }, icon('trash'), 'いまの現場を削除'), h('span', { class: 'cap' }, ctx.site ? `いまの現場：${siteLabel(ctx.site)}` : '現場がありません。')))),
    card('設定の保存', h('div', { class: 'bar' },
      h('button', { 'data-act': 'prefsReset', onclick: () => { change(Object.fromEntries(PREFS.map(d => [d.k, stdOf(d)]))); ctx.render(); toast('設定を標準に戻しました（報告メールの送信者・署名と「本文が長いとき」は、そのままです）。'); } }, '標準に戻す'),
      h('span', { class: 'cap' }, '設定は、このブラウザだけに覚えます。印刷・PDF・Excel の見た目は、変わりません。')))));
}
