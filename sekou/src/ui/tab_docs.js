// 図面・仕様書／施工資料：取り込み、型から作成、修正、改訂（版）、発行、台帳、取り出し
import { icon } from './icons.js';
import { h, clear, once, control, formGrid, tableEdit, dialog, confirmDlg, toast, download, pickFiles, preview, narrow, moreMenu, cardsOn, cardSwitch } from './ui.js';
import * as db from './db.js';
import { DOC_GROUPS, DOC_TYPES, DOC_STATUS, ISSUE_PURPOSE, siteLabel } from '../core/model.js';
import { newDoc, autoDocNo, revUp, allRevs, revLabel, revFiles, newIssue, issueGroup, docFolder, exportName, waitingDoc, haveFile, srcKind } from '../core/docs.js';
import { TEMPLATES, newBody, migrateBody } from '../core/templates.js';
import { ledgerHtml, issueHtml, docHtml } from '../core/report.js';
import { docWorkbook } from '../core/forms_xlsx.js';
import { sealPngs } from './seal.js';
import { hkForm, hkSetForm, HK_FORMS, hkChecks, hkLayout, hkFileName, HK_PHOTO_MAX } from '../core/houkoku.js';
import { hkDraft, hkMemo, hkMemoFormat } from '../core/houkoku_draft.js';
import { hkPrompt, unfence } from '../core/ask.js';
import { askDlg, draftDlg } from './ask.js';
import { hkSheetForm } from './hk_form.js';
import { quoteDlg } from './quote.js';
import { stampPart } from './stamp_form.js';
import { fieldsPart, checkPart } from './doc_form.js';
import { readInto, readNewDlg } from './doc_read.js';
import { docStamps, authorLabel, authorOf, docSeals } from '../core/stamps.js';
import { meisaiFileName, meisaiChecks, meisaiToHoukoku } from '../core/meisai.js';
import { isTaisei, taiseiChecks } from '../core/taisei.js';
import { inboxDlg } from './tab_info.js';
import { addPhotos, photoNote, thumb, rotatePhoto, photoUrls, hkPhotoBytes } from './photo.js';
import { ledgerXl, docXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { zipFiles } from '../core/archive.js';
import { today, fmtDate, safeName } from '../core/util.js';

const kb = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`;

export function renderDocs(root, ctx, group) {
  const site = ctx.site;
  const sel = ctx.ui['sel_' + group] = ctx.ui['sel_' + group] || new Set();
  const docs = site.docs.filter(d => d.group === group);
  for (const id of [...sel]) if (!docs.some(d => d.id === id)) sel.delete(id);
  const label = DOC_GROUPS[group];
  const issues = site.issues.filter(x => issueGroup(site, x) === group); // 文書を削除しても、発行の記録は残して見せる

  const mainOps = d => [
    !d.tpl && !d.cur.file ? h('button', { 'data-act': 'docPut', class: 'primary', title: 'この文書のファイルを選んで入れる', onclick: () => putFile(ctx, d) }, 'ファイルを入れる') : d.tpl ? h('button', { 'data-act': 'docEdit', onclick: () => editBody(ctx, d) }, '書く・直す') : h('button', { 'data-act': 'docGet', disabled: !d.cur.file, onclick: () => getFile(d, d.cur) }, '取り出す'),
    d.tpl ? h('button', { 'data-act': 'docPrint', onclick: once(() => showDoc(ctx, d)) }, '印刷') : null];
  const moreOps = d => [
    d.tpl ? h('button', { 'data-act': 'docXlsx', title: 'この資料を Excel にする', onclick: once(() => docXlsx(ctx, d)) }, 'Excel') : null,
    h('button', { 'data-act': 'docMeta', onclick: () => editMeta(ctx, d) }, '項目'),
    h('button', { 'data-act': 'docRev', onclick: () => revise(ctx, d) }, '改訂'),
    h('button', { 'data-act': 'docHist', onclick: () => history(ctx, d) }, '履歴'),
    h('button', { class: 'danger', 'aria-label': '削除', title: '削除', onclick: () => remove(ctx, d) }, icon('trash'), '削除')];
  const pick = d => h('input', { type: 'checkbox', 'aria-label': `${d.title || d.no} を選ぶ`, checked: sel.has(d.id), onchange: e => { e.target.checked ? sel.add(d.id) : sel.delete(d.id); } });
  const origin = d => (d.tpl ? 'このツールで作成' : d.cur.file ? [`${d.cur.file.name}（${kb(d.cur.file.size)}）`, srcLink(d.cur.src)] : waitInfo(ctx, d));
  const tagOf = d => h('span', { class: 'tag s' + DOC_STATUS.indexOf(d.status) }, d.status);
  // スマホのカード：1件ずつ。よく使うボタンは出したまま、ほかは「ほかの操作」の中
  const cards = () => h('div', { class: 'rowcards' }, docs.map(d => h('div', { class: `rowcard${d.status === '廃止' ? ' done' : ''}` }, pick(d), h('div', { class: 'rowface' },
    h('b', { class: 'nm' }, d.title || '（名称なし）'), h('small', {}, [d.no, d.type, revLabel(d.cur.rev), fmtDate(d.cur.date)].filter(Boolean).join('　')),
    d.tpl ? null : h('div', { class: 'cap src' }, origin(d)), d.cur.issued ? h('small', {}, `発行 ${fmtDate(d.cur.issued)}`) : null, tagOf(d),
    h('div', { class: 'rowops' }, mainOps(d), h('details', {}, h('summary', {}, 'ほかの操作'), h('div', { class: 'rowops' }, moreOps(d))))))));

  // 上の操作：よく使うものだけを出して、ほかは「出力」と「…」の中
  const zu = group === 'zumen', slim = narrow.matches, note = h('p', { class: 'cap' }, zu
    ? '図面・仕様書のファイル（PDF・Excel・CAD など）を取り込み、番号と版を付けて管理します。直したファイルは「改訂」で入れ替えます（前の版も残ります）。図面そのものの編集は、CAD などで行ってください。'
    : '施工資料は、型から作って画面で書くか、作ってあるファイルを取り込みます。直すときは「改訂」で版を上げます（前の版も残ります）。');
  const inbox = zu ? h('button', { 'data-act': 'docInbox', title: 'メール・Teams・Box などにある図面と仕様書を Claude に探してもらい、台帳に入れる', onclick: () => inboxDlg(ctx, 'docs') }, 'メール・Box などから探す') : null;
  const put = h('button', { 'data-act': 'docIssue', title: 'チェックを付けた文書を発行する（発行の記録と、図書発行通知書を作る）', onclick: () => issue(ctx, group, sel) }, '発行');
  const more = [zu ? (slim ? inbox : null) : h('button', { 'data-act': 'docRead', title: '会社の様式（Excel など）の中身を読み取って、このツールの資料にする', onclick: () => readNewDlg(ctx, (tpl, body) => addDoc(ctx, tpl, body), d => editBody(ctx, d)) }, '様式を読み込む'), slim ? put : null].filter(Boolean);
  root.append(...[
    h('div', { class: `bar docbar${slim ? ' short' : ''}` },
      zu ? null : h('button', { class: 'primary', 'data-act': 'docTpl', title: '計画書・要領書・報告書・体制台帳などの型から作る', onclick: () => createFromTemplate(ctx) }, '＋ 型から作る'),
      h('button', { class: zu ? 'primary' : '', 'data-act': 'docImport', onclick: () => importFiles(ctx, group) }, slim ? '取り込む' : 'ファイルを取り込む'),
      slim ? null : inbox,
      h('div', { class: 'spacer' }),
      slim ? null : put,
      moreMenu([
        zu ? null : h('button', { 'data-act': 'outSet', title: '着工前の提出・完了の提出など、出す資料を選んで、1つの PDF か zip にする', onclick: () => ctx.out() }, 'まとめて出す'),
        h('button', { 'data-act': 'docZip', title: 'チェックを付けた文書（なければ全部）のファイルを、種別ごとのフォルダに分けて取り出す', onclick: () => exportZip(ctx, group, sel) }, 'ファイルをまとめて取り出す'),
        h('button', { 'data-act': 'docLedger', onclick: () => preview(`${label} 台帳`, ledgerHtml(site, group), { landscape: true }) }, '台帳 印刷・PDF'),
        h('button', { 'data-act': 'docLedgerXlsx', onclick: once(async () => ctx.xlsx(`${safeName(label)}台帳_${safeName(siteLabel(site))}.xlsx`, await reportWorkbook(ledgerXl(site, group)))) }, '台帳 Excel')], { label: '出力 ▾', name: '出力' }),
      more.length ? moreMenu([...more, note], { name: `${label}の操作` }) : null),
    more.length ? null : note,
    h('section', { class: 'card' },
      docs.length && narrow.matches ? h('div', { class: 'h3sub' }, cardSwitch(ctx.render)) : null,
      docs.length && cardsOn() ? cards() : docs.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view docs' },
        h('thead', {}, h('tr', {},
          h('th', {}, h('input', { type: 'checkbox', 'aria-label': '全部を選ぶ', checked: docs.length > 0 && docs.every(d => sel.has(d.id)), onchange: e => { docs.forEach(d => e.target.checked ? sel.add(d.id) : sel.delete(d.id)); ctx.render(); } })),
          ['番号', '種別', '名称', '版', '日付', '状態', '発行日', '中身', ''].map(x => h('th', {}, x)))),
        h('tbody', {}, docs.map(d => h('tr', { class: d.status === '廃止' ? 'done' : '' },
          h('td', {}, pick(d)),
          h('td', { class: 'nw' }, d.no), h('td', { class: 'nw' }, d.type), h('td', { class: 'ttl' }, d.title || '（名称なし）'),
          h('td', { class: 'nw' }, revLabel(d.cur.rev)), h('td', { class: 'nw' }, fmtDate(d.cur.date)),
          h('td', {}, tagOf(d)), h('td', {}, fmtDate(d.cur.issued)),
          h('td', { class: 'cap src' }, origin(d)),
          h('td', { class: 'ops' }, mainOps(d), moreMenu(moreOps(d), { name: `${d.title || d.no}：ほかの操作` })))))))
        : h('div', { class: 'empty' }, `${label}はまだありません。「ファイルを取り込む」${group === 'shiryo' ? 'か「型から作る」' : ''}で入れてください。`)),
    h('section', { class: 'card' }, h('h3', {}, '発行の記録'),
      issues.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['発行番号', '発行日', '発行先', '目的', '文書', ''].map(x => h('th', {}, x)))),
        h('tbody', {}, issues.map(x => h('tr', {},
          h('td', {}, x.no), h('td', {}, fmtDate(x.date)), h('td', {}, x.to), h('td', {}, x.purpose),
          h('td', { class: 'cap' }, x.items.map(it => `${it.no} ${it.title}（${revLabel(it.rev)}）`).join('、')),
          h('td', { class: 'ops' },
            h('button', { 'data-act': 'issuePrint', onclick: () => preview('図書発行通知書', issueHtml(site, x)) }, '通知書'),
            h('button', { class: 'danger', 'aria-label': 'この記録を削除', title: 'この記録を削除', onclick: async () => { if (await confirmDlg(`発行の記録 ${x.no} を削除します（文書は消えません）。`, '削除する', true)) { site.issues = site.issues.filter(y => y.id !== x.id); ctx.save(); ctx.render(); } } }, icon('trash'))))))))
        : h('div', { class: 'empty' }, '発行の記録はまだありません。文書にチェックを付けて「発行」を押すと、記録と通知書ができます。'))].filter(Boolean));
}

// ファイル待ち（台帳に名前だけ入っている）の文書：待っているファイルの名前と、置いてある所
function srcLink(src) {
  const k = srcKind(src);
  return k === 'mail' || k === 'url' ? h('div', {}, h('a', { href: src.trim(), target: '_blank', rel: 'noopener noreferrer' }, k === 'mail' ? 'メールを開く' : '置いてある所を開く')) : null;
}
function waitInfo(ctx, d) {
  const cur = d.cur, link = srcLink(cur.src);
  if (!cur.want && !cur.src) return 'ファイルなし';
  // リンクが無いとき：メールは、探す言葉をコピーして Outlook を開く（検索の画面を直接開く、決まった URL が無いため）。リンクは、あとから張れる
  const find = async () => {
    const word = (cur.want || d.title).replace(/\.[A-Za-z0-9]{1,8}$/, ''), ok = await ctx.copy(word);
    toast(ok ? `「${word}」をコピーしました。Outlook の検索の欄に、貼り付けてください。` : `Outlook の検索の欄に「${word}」と入れてください。`);
    window.open('https://outlook.office.com/mail/', '_blank', 'noopener');
  };
  return [h('b', { class: 'wait' }, 'ファイル待ち'), cur.want ? ` ${cur.want}` : '',
    link || h('div', {}, cur.src ? `場所：${cur.src}` : '', h('div', { class: 'srcops' },
      srcKind(cur.src) === 'mailtext' ? h('button', { 'data-act': 'mailFind', title: 'ファイルの名前をコピーして、Outlook（ブラウザ）を開く', onclick: find }, 'メールを探す') : null,
      h('button', { 'data-act': 'srcLink', title: 'メールや置き場のリンクを張る', onclick: () => editMeta(ctx, d) }, 'リンクを張る')))];
}
async function putFile(ctx, d, f) {
  const file = f || (await pickFiles('', false))[0];
  if (!file) return;
  d.cur.file = await ctx.files.add(file);
  if (!f) { ctx.save(); ctx.render(); toast(`「${d.title || d.no}」に、ファイルを入れました。`); }
}

async function getFile(doc, rev) {
  const blob = rev.file && await db.getFile(rev.file.id);
  if (!blob) { toast('ファイルが、このブラウザに残っていません。現場ファイル（zip）を開き直してください。', 'err'); return; }
  download(exportName(doc, rev) || rev.file.name, blob, rev.file.mime);
}

// ファイルを取り込む：ファイルごとに、種別と名称を決める
async function importFiles(ctx, group) {
  const files = await pickFiles('', true);
  if (!files.length) return;
  const site = ctx.site;
  const guess = n => {
    const t = DOC_TYPES[group].find(x => x !== 'その他' && n.includes(x));
    if (t) return t;
    if (group === 'zumen') return /仕様/.test(n) ? '仕様書' : /取説|取扱/.test(n) ? '取扱説明書' : /\.(dwg|dxf|jww|pdf)$/i.test(n) ? '図面' : 'その他';
    return /計画/.test(n) ? '施工計画書' : /要領/.test(n) ? '施工要領書' : /手順/.test(n) ? '作業手順書' : /指示/.test(n) ? '作業指示書' : /KY|危険予知/i.test(n) ? 'KYシート' : /工程/.test(n) ? '工程表' : /写真|\.(jpe?g|png|heic)$/i.test(n) ? '工事写真' : 'その他';
  };
  const rows = files.map(f => ({ file: f, type: guess(f.name), title: f.name.replace(/\.[A-Za-z0-9]{1,8}$/, ''), to: waitingDoc(site.docs, group, f.name) }));
  // 照合：もう台帳にあるファイル（同じ名前・同じ大きさ）は、はじめはチェックを付けない
  for (const r of rows) { r.have = r.to ? null : haveFile(site.docs, r.file); r.on = !r.have?.same; }
  const again = rows.filter(r => !r.on).length;
  // 同じ文書に2つのファイルは入れない（2つ目からは、新しい文書にする）
  rows.forEach((r, n) => { if (r.to && rows.slice(0, n).some(x => x.to === r.to)) r.to = undefined; });
  const fit = rows.filter(r => r.to).length;
  dialog({
    title: `${DOC_GROUPS[group]}の取り込み`, wide: true,
    body: h('div', {},
      h('p', { class: 'msg' }, `${files.length} 件のファイルを取り込みます。種別と名称を確かめてください（番号は、種別ごとに自動で付きます。あとで直せます）。${fit ? `うち ${fit} 件は、台帳の「ファイル待ち」と同じ名前なので、その文書に入れます。` : ''}${again ? `うち ${again} 件は、もう台帳にあるファイルなので、チェックを外してあります（無いものだけを追加します）。` : ''}`),
      h('table', { class: 'edit map' },
        h('thead', {}, h('tr', {}, ['', 'ファイル', '種別', '名称'].map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(r => h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: r.on, 'aria-label': `${r.file.name} を取り込む`, onchange: e => { r.on = e.target.checked; } })),
          h('td', { class: 'cap' }, `${r.file.name}（${kb(r.file.size)}）`, r.have ? h('div', { class: 'warnline' }, r.have.same ? `もうあります（${r.have.doc.no} ${r.have.doc.title}）` : `同じ名前で、大きさが違うファイルがあります（${r.have.doc.no} ${r.have.doc.title}）。新しい版なら、台帳の「改訂」で入れてください。`) : null),
          ...(r.to ? [h('td', { class: 'nw' }, r.to.type), h('td', {}, `${r.to.no} ${r.to.title}（ファイル待ち）に入れる`)] : [
            h('td', {}, control({ type: 'select', opts: DOC_TYPES[group], aria: '種別' }, r.type, v => { r.type = v; })),
            h('td', {}, control({ type: 'text', aria: '名称' }, r.title, v => { r.title = v; }))])))))),
    buttons: [{ label: 'やめる' }, {
      label: '取り込む', primary: true, onClick: async () => {
        const take = rows.filter(r => r.on);
        if (!take.length) { toast('取り込むファイルに、チェックを付けてください。', 'err'); return false; }
        for (const r of take) {
          if (r.to) { await putFile(ctx, r.to, r.file); continue; }
          const file = await ctx.files.add(r.file);
          const d = newDoc({ group, type: r.type, title: r.title, file, by: site.info.tanto });
          d.no = autoDocNo(site.docs, d.type);
          site.docs.push(d);
        }
        ctx.save(); ctx.render();
        toast(`${take.length} 件を取り込みました。`);
      }
    }]
  });
}

// 型から資料を1つ作って、一覧に足す（ホームの「今日の流れ」からも使う）
export const addFromTemplate = (ctx, { tpl, title, date, schedId, yoshiki, dateTo }) => addDoc(ctx, tpl, newBody(tpl, ctx.site, { date, schedId, yoshiki, dateTo }), title);
function addDoc(ctx, tpl, body, title) {
  const site = ctx.site, t = TEMPLATES[tpl];
  const d = newDoc({ group: 'shiryo', type: t.type, title: title || `${site.info.koji || ''} ${t.name}`.trim(), tpl, body, by: site.info.tanto });
  d.no = autoDocNo(site.docs, d.type);
  site.docs.push(d);
  ctx.save(); ctx.render();
  return d;
}

function createFromTemplate(ctx) {
  const site = ctx.site;
  const v = { tpl: 'youryou', title: '', date: site.info.from || today(), sched: '', yoshiki: 'kouji', dateTo: '' };
  const scheds = site.schedules || [];
  const titleOf = () => `${site.info.koji || ''} ${TEMPLATES[v.tpl].name}`.trim();
  v.title = titleOf();
  const body = h('div', {});
  const draw = () => clear(body).append(
    h('p', { class: 'msg' }, '現場情報と工程表の内容を入れた下書きを作ります。作ったあと、画面で書き足します。'),
    formGrid([
      { k: 'tpl', label: '型', type: 'select', opts: Object.entries(TEMPLATES).map(([k, t]) => [k, t.name]) },
      { k: 'title', label: '名称' },
      { k: 'date', label: '対象日（作業指示書・KYシート・作業手順書・作業報告書の作業日に使います）', type: 'date' },
      // 工程表が2つ以上あるときだけ：下書きに引用する工程表（施工フロー・工程・その日の作業）
      ...(scheds.length > 1 ? [{ k: 'sched', label: '引用する工程表', type: 'select', opts: [['', 'すべての工程表'], ...scheds.map(s => [s.id, s.name])] }] : []),
      ...(v.tpl === 'houkoku' ? [{ k: 'yoshiki', label: '様式', type: 'select', opts: HK_FORMS }, ...(v.yoshiki === 'kouji' ? [{ k: 'dateTo', label: '終了日（作業が2日以上のとき。空なら、対象日と同じ）', type: 'date' }] : [])] : [])
    ], v, k => { if (k === 'tpl') v.title = titleOf(); if (k === 'tpl' || k === 'yoshiki') draw(); }),
    ...(v.tpl === 'houkoku' ? [h('p', { class: 'msg', id: 'hkKind' }, '作業報告書は、予定した工事・部品交換・調整の報告です（社内の統一フォーマット。1ページに入りきらないときは、項目の区切りで2ページ目に続きます。様式は、工事＝期間だけを出す／部品交換・調整＝開始・終了の時刻と作業時間を出す、の2つです。あとから切り替えられます）。\n故障・異常の連絡を受けた突発の対応は「トラブル報告書」、年次・月次・簡易点検は「点検報告書」で、作り方が違います（この2つの型は、このツールにはまだありません）。部品を交換していても、きっかけが故障ならトラブル報告書です。点検で見つけた不具合を後日直したときは、作業報告書です。')] : []));
  draw();
  dialog({
    title: '型から作る', body,
    buttons: [{ label: 'やめる' }, {
      label: '作る', primary: true, onClick: () => {
        editBody(ctx, addFromTemplate(ctx, { tpl: v.tpl, title: v.title, date: v.date, schedId: v.sched || undefined, yoshiki: v.yoshiki, dateTo: v.dateTo }));
      }
    }]
  });
}

// 型から作った資料を Excel にする。作業報告書は、決まりのファイル名（PDF と同じ名前）で、写真と印も入れる
const docXlsx = async (ctx, d) => {
  const site = ctx.site, seals = await sealPngs(docSeals(site, d)), own = ownName(d);
  if (d.tpl === 'houkoku') return ctx.xlsx(`${own}.xlsx`, docWorkbook(site, d, null, { seals, photos: await hkPhotoBytes(ctx, d.cur.body) }));
  const xl = docXl(site, d); // 型から作った文書（施工要領書など）は、印刷・PDF と同じ見た目の Excel。様式の決まった資料は、様式の Excel
  return ctx.xlsx(`${own || safeName([d.no, d.title || d.type].filter(Boolean).join('_'))}.xlsx`, xl ? await reportWorkbook(xl) : docWorkbook(site, d, null, { seals }));
};
// ファイル名が決まっている資料（Excel と PDF は同じ名前）
const ownName = (d, body = d.cur.body || {}) => (d.tpl === 'houkoku' ? hkFileName(body) : d.tpl === 'meisai' ? meisaiFileName(body) : '');

// 型から作った資料の確認画面（作業指示書・KYシートは A4 横。作業報告書は、写真つき）
async function showDoc(ctx, d, r) {
  const site = ctx.site, tpl = TEMPLATES[d.tpl], body = (r || d.cur).body || {};
  const opt = tpl?.photos ? { photos: await photoUrls(ctx, body) } : {};
  preview(r ? `${d.title}（${revLabel(r.rev)}）` : d.title || tpl?.name || d.type, docHtml(site, d, r, opt), { landscape: !!tpl?.landscape, fit: !!tpl?.onePage, papers: tpl?.papers, name: ownName(d, body) });
}

// 作業報告書：写真（詳細の下に、2枚1組で出る）
function hkPhotoPart(ctx, b, onChange) {
  b.photos = Array.isArray(b.photos) ? b.photos : [];
  const box = h('div', { id: 'hkPhotos' }), blobs = new Map(); // 写真の中身（id → Blob。無ければ null）
  const changed = () => { ctx.save(); onChange(); };
  const draw = async () => {
    for (const p of b.photos) if (!blobs.has(p.id)) { blobs.set(p.id, await ctx.files.blob(p.id).catch(() => null)); }
    const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': '写真を選ぶ', style: { display: 'none' }, onchange: async e => {
      try {
        const n = { added: 0, over: 0, bad: [] }, before = b.photos.length;
        try { Object.assign(n, await addPhotos(ctx, b, e.target.files, HK_PHOTO_MAX)); } finally { if (b.photos.length > before) changed(); }   // 途中で止まっても、入った分は保存する
        const note = photoNote(n, HK_PHOTO_MAX); if (note) toast(...note);
      } catch (err) { toast(err.message || '写真を取り込めませんでした。', 'err'); }
      draw();
    } });
    const swap = (n, m) => { [b.photos[n], b.photos[m]] = [b.photos[m], b.photos[n]]; changed(); draw(); };
    clear(box).append(...[
      h('p', { class: 'msg' }, `写真は、詳細の下に2枚1組で左右の枠に並べ、${hkForm(b) === 'kouji' ? '枠の上に説明を出します（説明が空なら「状況写真①」）' : '枠の上に「状況写真①　作業前」の形の見出しを付けます'}。並べる順の指定が無ければ、作業前 → 新旧部品 → 作業後にします。奇数枚なら、空いた枠に斜線を引きます。大きさは全部同じになります（縦横比が少し違う写真は、引き伸ばさずに端を少し切ります）。`),
      b.photos.length ? h('div', { class: 'photos' }, b.photos.map((p, n) => h('figure', {},
        blobs.get(p.id) ? thumb(blobs.get(p.id), p.cap || `写真${n + 1}`) : h('div', { class: 'noimg' }, '写真のファイルが見つかりません'),
        h('figcaption', {},
          h('input', { type: 'text', value: p.cap || '', placeholder: '説明（例：作業前）', 'aria-label': `写真${n + 1} の説明`, oninput: e => { p.cap = e.target.value; changed(); } }),
          h('div', { class: 'bar' },
            h('button', { title: '前へ', 'aria-label': `写真${n + 1} を前へ`, disabled: n === 0, onclick: () => swap(n, n - 1) }, '←'),
            h('button', { title: '後ろへ', 'aria-label': `写真${n + 1} を後ろへ`, disabled: n === b.photos.length - 1, onclick: () => swap(n, n + 1) }, '→'),
            h('button', { 'data-act': 'hkRot', title: '横倒しの写真を、右へ 90 度回す', onclick: async () => {
              try { const old = await rotatePhoto(ctx, p); changed(); await draw(); await ctx.files.drop([old]); toast(`写真${n + 1} を右へ 90 度回しました。`); }
              catch (err) { toast(err.message || '写真を回せませんでした。', 'err'); }
            } }, '回す'),
            h('button', { class: 'danger', 'data-act': 'hkDel', onclick: async () => { ctx.step(); b.photos.splice(n, 1); changed(); draw(); await ctx.files.drop([p.id]); } }, '外す')))))) : null,
      h('div', { class: 'bar' }, pick,
        h('button', { 'data-act': 'hkAdd', disabled: b.photos.length >= HK_PHOTO_MAX, onclick: () => pick.click() }, '写真を入れる'),
        h('span', { class: 'cap' }, b.photos.length ? `${b.photos.length} ／ ${HK_PHOTO_MAX} 枚` : 'まだ写真はありません。'))].filter(Boolean));
  };
  draw();
  return box;
}

// 作業報告書：渡す前の確認（様式・ファイル名・足りない項目・誤字など）。入力のたびに書き直す
function hkCheckPart(ctx, d, b) {
  const box = h('div', { id: 'hkCheck', class: 'hkcheck' });
  const MARK = { err: '未記入', warn: '確認', info: 'お知らせ' };
  const draw = () => {
    const list = hkChecks(b, authorOf(d.cur, d.cur.by || ctx.site.info.tanto)), L = hkLayout(b);
    clear(box).append(
      h('h4', {}, '渡す前の確認'),
      h('p', {}, `様式：${L.form === 'kouji' ? '工事（作業日は期間だけ）' : `${L.ver}回ver（作業日が ${L.ver} 日）`}　A4 縦・${L.pages.length}ページ${L.parts.length ? `（部品使用明細は${L.parts[0].p + 1}ページ目）` : ''}`),
      h('p', {}, 'ファイル名：', h('b', {}, hkFileName(b)), '　（Excel と PDF は同じ名前）'),
      list.length ? h('ul', {}, list.map(x => h('li', { class: x.lv }, h('span', { class: 'mk' }, MARK[x.lv]), x.text))) : h('p', { class: 'fine' }, '気になる点は見つかりませんでした。'),
      h('p', { class: 'cap' }, 'メモに無いこと（原因・型式・数量・時刻・試運転をしたか）は書き足さず、分からない欄は空欄のまま出します。写真の大事な部分が切れていないか、文字が欠けていないかは、「印刷・PDF」の画面で確かめてください。安全に関わる記載は、この画面では判断しません。責任者が確かめてから渡してください。'));
  };
  draw();
  return { box, draw };
}

// 作業報告書：下書き（一括・1項目ずつ・メモから）。もとにするのは、現場情報と、作業日の日報に書いてあることだけ（工事は、期間の全部の日報）
const HK_DRAFT_KEYS = ['hakko', 'kokyaku', 'tanto', 'basho', 'setsubi', 'naiyo', 'start1', 'end1', 'start2', 'end2', 'naiyo2', 'sagyosha', 'sagyo'];
const HK_NO_DRAFT = '現場情報・作業日の日報に、この項目に入れられる内容がありません（作業日と、その日の日報を確かめてください）。';

// 1項目ずつ：項目名の横の「下書き」
function hkDraftAct(ctx, b, k) {
  return {
    id: 'hkDraftOne', label: '下書き', title: '現場情報・作業日の日報から、この項目だけ下書きを入れる',
    onClick: async set => {
      const v = hkDraft(ctx.site, b)[k], cur = String(b[k] ?? '').trim();
      if (!v) { toast(HK_NO_DRAFT, 'err'); return; }
      if (cur === v) { toast('今の内容は、下書きと同じです。'); return; }
      if (cur && !(await confirmDlg(`今の内容を、下書きで置き換えますか？\n\n今：${cur}\n\n下書き：${v}`, '置き換える'))) return;
      set(v);
      toast('下書きを入れました。');
    }
  };
}

// 一覧で選んで、作業報告書に入れる
const hkDraftDlg = (ctx, b, values, notes, title, done, rewrite) => draftDlg(ctx, { fields: TEMPLATES.houkoku.fields, target: b, values, notes, title, none: HK_NO_DRAFT, rewrite, done });

// Claude に、作業報告書の文を書いてもらう
const hkAsk = (ctx, b, reopen) => askDlg(ctx, {
  title: 'Claude に作業報告書を頼む', ph: '例：2号機のブレーキパッドを交換。交換後に3往復動かして、異音が無いことを確認した。',
  lead: 'いま入っている内容と、作業日の日報から、頼む文を作ります。メモには、したこと・確かめたことを、話し言葉のまま書いて構いません。',
  prompt: memo => hkPrompt(ctx.site, b, memo),
  read: (text, close) => {
    const { values, notes } = hkMemo(unfence(text), undefined, hkForm(b));
    if (!Object.keys(values).length) { toast('読み取れる項目がありませんでした（「■ 作業内容：」の形の答えを、全部貼り付けてください）。', 'err'); return; }
    hkDraftDlg(ctx, b, values, notes, 'Claude の答えを確かめる', () => { close(); reopen(); }, true);
  }
});

// メモ（入力フォーマット）を貼って、読み取る
function hkMemoDlg(ctx, b, reopen) {
  const ta = h('textarea', { class: 'hkmemo', id: 'hkMemo', rows: 16, 'aria-label': 'メモ（入力フォーマット）', placeholder: hkMemoFormat(hkForm(b)) });
  const memo = dialog({
    title: 'メモから下書き', wide: true,
    body: h('div', {},
      h('p', { class: 'msg' }, '「■ 項目名：内容」の形で書いたメモを貼ると、項目ごとに読み取ります（社内の「トラブル・作業報告書 入力フォーマット」も読めます）。読み取った内容は、次の画面で確かめてから入れます。'),
      ta,
      h('div', { class: 'bar', style: { marginTop: '8px' } },
        h('button', { 'data-act': 'hkMemoFmt', onclick: async () => { if (!ta.value.trim() || await confirmDlg('いまの内容を消して、入力フォーマットに置き換えますか？', '置き換える')) { ta.value = hkMemoFormat(hkForm(b)); ta.focus(); } } }, '入力フォーマットを出す'),
        h('span', { class: 'cap' }, '出したフォーマットに、そのまま書き込めます（コピーして、ほかの人に書いてもらうこともできます）。'))),
    buttons: [{ label: 'やめる' }, {
      label: '読み取る', primary: true, onClick: () => {
        const { values, notes } = hkMemo(ta.value, undefined, hkForm(b));
        if (!Object.keys(values).length) { toast('読み取れる項目がありませんでした（「■ 項目名：内容」の形で書いてください）。', 'err'); return false; }
        hkDraftDlg(ctx, b, values, notes, 'メモから下書き', () => { memo.close(); reopen(); });
        return false;                                                              // 入れるまで、メモは開いたまま（一覧でやめても、貼ったメモが残る）
      }
    }]
  });
}

function hkDraftBar(ctx, b, reopen, quote) {
  return h('div', { class: 'bar hkdraft', id: 'hkDraft' },
    h('button', { 'data-act': 'hkDraftAll', onclick: () => hkDraftDlg(ctx, b, hkDraft(ctx.site, b), [], '一括下書き（現場情報・日報から）', reopen) }, '一括下書き'),
    h('button', { 'data-act': 'hkQuoteAll', onclick: () => quote('text') }, '引用'),
    h('button', { 'data-act': 'hkDraftMemo', onclick: () => hkMemoDlg(ctx, b, reopen) }, 'メモから下書き'),
    h('button', { 'data-act': 'hkAsk', title: '頼む文を作って、Claude に文を書いてもらう', onclick: () => hkAsk(ctx, b, reopen) }, 'Claude に頼む'),
    h('span', { class: 'cap' }, '一括下書き：現場情報と、作業日の日報から、まとめて入れます（1項目ずつは、欄の右の「下書き」）。引用：日報・月報・工程表・工事写真・図面・仕様書から、作業・部品・写真を選んで入れます。'));
}

// 部品使用明細：部品の引用と、作業報告書への引用
function meisaiBar(ctx, d, b, reopen, close) {
  const toHk = () => {
    const list = ctx.site.docs.filter(x => x.tpl === 'houkoku'), v = { to: list.at(-1)?.id || '' };
    if (!b.buhin?.some(p => String(p.name || p.kata || '').trim())) { toast('先に、部品を入れてください。', 'err'); return; }
    dialog({
      title: '作業報告書に引用', body: h('div', {}, h('p', { class: 'msg' }, 'この明細の部品を、作業報告書の「使用部品」に入れます。もう入っている部品は、重ねません。新しく作るときは、管理No・顧客・設備・内容・作業日も写します。'),
        formGrid([{ k: 'to', label: '入れる作業報告書', type: 'select', opts: [...list.map(x => [x.id, `${x.no}　${x.title}`]), ['', '新しく作る']] }], v)),
      buttons: [{ label: 'やめる' }, { label: '引用する', primary: true, onClick: () => {
        ctx.step();
        const hk = list.find(x => x.id === v.to) || addFromTemplate(ctx, { tpl: 'houkoku', date: b.date1 || today(), dateTo: b.dateTo || '', yoshiki: 'kouji', title: '' });
        hk.cur.body = migrateBody('houkoku', hk.cur.body || {});
        const r = meisaiToHoukoku(b, hk.cur.body, !v.to);
        ctx.save(); close(); ctx.render(); editBody(ctx, hk);
        toast(r.added ? `作業報告書「${hk.no}」に、部品を ${r.added} 件入れました。${r.same ? `（もう入っていた ${r.same} 件は、重ねていません）` : ''}` : 'この明細の部品は、もう全部入っていました。');
      } }]
    });
  };
  return h('div', { class: 'bar hkdraft' },
    h('button', { 'data-act': 'meisaiQuote', onclick: () => quoteDlg(ctx, d, b, 'parts', reopen, ['parts']) }, '部品を引用'),
    h('button', { 'data-act': 'meisaiToHk', onclick: toHk }, '作業報告書に引用'),
    h('span', { class: 'cap' }, '部品を引用：日報・工程表・図面・仕様書・ほかの資料の部品表から選んで入れます。作業報告書に引用：この明細を、作業報告書の使用部品に入れます（作業報告書の「引用」からも選べます）。'));
}

export function editBody(ctx, d) {
  const tpl = TEMPLATES[d.tpl];
  if (!tpl) { toast('この資料の型が見つかりません。', 'err'); return; }
  const b = d.cur.body = migrateBody(d.tpl, d.cur.body || {}); // 前の版で作った資料は、いまの型に合わせる
  const by = d.cur.by || ctx.site.info.tanto || '';
  const check = d.tpl === 'houkoku' ? hkCheckPart(ctx, d, b) : isTaisei(d.tpl) ? checkPart(() => taiseiChecks(d.tpl, b)) : d.tpl === 'meisai' ? checkPart(() => meisaiChecks(b, authorOf(d.cur, by))) : null;
  const save = () => { ctx.save(); check?.draw(); };
  const parts = [h('p', { class: 'cap' }, `${d.no}　${revLabel(d.cur.rev)}　入れた内容は、すぐに保存されます。版を上げるときは、一覧の「改訂」を使います。`)];
  let dlg = null, sheet = null;
  const reopen = () => { const top = dlg?.el.querySelector('.body').scrollTop || 0; dlg?.close(); dlg = null; const el = editBody(ctx, d); if (el) el.querySelector('.body').scrollTop = top; };   // 下書き・引用を入れたあとは、画面を作り直す（見ていた所に戻す）
  const read = readInto(ctx, d, () => reopen());
  const readBar = h('div', { class: 'bar' },
    h('button', { 'data-act': 'docReadHere', title: '会社の様式や、このツールで出した Excel を読み取って、この資料に入れる', onclick: read.excel }, 'Excel から読み込む'),
    h('button', { 'data-act': 'docAskHere', title: '読めない様式・PDF・写真を、Claude に読み込める形へ変えてもらう', onclick: read.ask }, 'ファイルを Claude に変えてもらう'));
  const stamps = stampPart(ctx, { labels: docStamps(d.tpl), holder: d.cur, author: authorLabel(d.tpl) ? by : '', onChange: () => { save(); sheet?.redrawSeal?.(authorOf(d.cur, by)); } });
  parts.push(...[readBar, stamps].filter(Boolean));
  if (d.tpl === 'houkoku') {
    const quote = tab => quoteDlg(ctx, d, b, tab, reopen);
    sheet = hkSheetForm({
      fields: tpl.fields, b, save, quote, by: authorOf(d.cur, by), act: k => (HK_DRAFT_KEYS.includes(k) ? hkDraftAct(ctx, b, k) : null),
      photos: hkPhotoPart(ctx, b, () => check.draw()), setForm: v => { ctx.step(); hkSetForm(b, v); ctx.save(); reopen(); }
    });
    parts.push(hkDraftBar(ctx, b, reopen, quote), sheet, check.box);
  } else if (isTaisei(d.tpl)) {
    parts.push(h('p', { class: 'msg' }, '国土交通省の作成例の並びに合わせた様式です。どの様式で、いつ出すか・記載の内容は、元請・発注者の指示と、担当部署に確かめてください。'), ...fieldsPart(ctx, tpl.fields, b, save), check.box);
  } else {
    if (d.tpl === 'meisai') parts.push(meisaiBar(ctx, d, b, reopen, () => dlg?.close()));
    const simple = tpl.fields.filter(f => f.type !== 'table' && f.type !== 'area');
    if (simple.length) parts.push(formGrid(simple, b, save));
    for (const f of tpl.fields) {
      if (f.type === 'area') parts.push(formGrid([{ ...f, rows: 5 }], b, save));
      else if (f.type === 'table') {
        b[f.k] = Array.isArray(b[f.k]) ? b[f.k] : [];
        parts.push(h('h4', {}, f.label), tableEdit({ cols: f.cols, rows: b[f.k], onChange: save, newRow: () => Object.fromEntries(f.cols.map(c => [c.k, ''])), addLabel: '行を追加' }));
      }
    }
    if (check) parts.push(check.box);
  }
  dlg = dialog({
    title: `${d.title || tpl.name}`, wide: true, body: h('div', { class: 'docedit' }, parts),
    buttons: [{ label: '閉じる', onClick: () => { ctx.render(); } }, { label: 'Excel', onClick: async () => { await docXlsx(ctx, d); return false; } }, { label: '印刷・PDF', primary: true, onClick: async () => { await showDoc(ctx, d); return false; } }]
  });
  return dlg.el;
}

function editMeta(ctx, d) {
  const v = { no: d.no, type: d.type, title: d.title, status: d.status, date: d.cur.date, by: d.cur.by, note: d.cur.note, src: d.cur.src || '' };
  dialog({
    title: '文書の項目',
    body: formGrid([
      { k: 'no', label: '番号' }, { k: 'type', label: '種別', type: 'select', opts: DOC_TYPES[d.group] }, { k: 'title', label: '名称' },
      { k: 'status', label: '状態', type: 'select', opts: DOC_STATUS }, { k: 'date', label: `${revLabel(d.cur.rev)}の日付`, type: 'date' }, { k: 'by', label: '作成・改訂した人' },
      { k: 'note', label: 'この版の内容（改訂の内容）', type: 'area' },
      ...(d.tpl ? [] : [{ k: 'src', label: '置いてある所（メール・Box などのリンク）', ph: 'https://…' }])
    ], v),
    buttons: [{ label: 'やめる' }, {
      label: '決定', primary: true, onClick: () => {
        const dup = v.no && ctx.site.docs.some(x => x !== d && x.no === v.no);
        if (dup) { toast(`番号「${v.no}」は、ほかの文書で使っています。`, 'err'); return false; }
        Object.assign(d, { no: v.no, type: v.type, title: v.title, status: v.status });
        Object.assign(d.cur, { date: v.date, by: v.by, note: v.note });
        if (!d.tpl) d.cur.src = v.src.trim();
        ctx.save(); ctx.render();
      }
    }]
  });
}

// 改訂：版を上げる。ファイルの文書は、直したファイルを選んで入れ替える
function revise(ctx, d) {
  const v = { date: today(), by: ctx.site.info.tanto || '', note: '' };
  let file = null;
  const picked = h('span', { class: 'cap' }, d.cur.file ? `いまのファイル：${d.cur.file.name}（選ばなければ、同じファイルのまま版だけ上げます）` : '');
  dialog({
    title: `改訂（${revLabel(d.cur.rev)} → ${revLabel(d.cur.rev + 1)}）`,
    body: h('div', {},
      h('p', { class: 'msg' }, `「${d.title || d.no}」の版を上げます。いまの版は、履歴に残ります。`),
      formGrid([{ k: 'date', label: '改訂日', type: 'date' }, { k: 'by', label: '改訂した人' }, { k: 'note', label: '改訂の内容', type: 'area' }], v),
      d.tpl ? h('p', { class: 'cap' }, '改訂したあと、「書く・直す」で本文を直してください。') : h('div', { class: 'bar' },
        h('button', { 'data-act': 'revFile', onclick: async () => { const [f] = await pickFiles('', false); if (f) { file = f; picked.textContent = `直したファイル：${f.name}（${kb(f.size)}）`; } } }, '直したファイルを選ぶ'), picked)),
    buttons: [{ label: 'やめる' }, {
      label: '改訂する', primary: true, onClick: async () => {
        if (!v.note.trim()) { toast('改訂の内容を入れてください（履歴に残ります）。', 'err'); return false; }
        const f = file ? await ctx.files.add(file) : null;
        revUp(d, { ...v, file: f });
        ctx.save(); ctx.render();
        toast(`${revLabel(d.cur.rev)} にしました。`);
        if (d.tpl) editBody(ctx, d);
      }
    }]
  });
}

function history(ctx, d) {
  const revs = allRevs(d).slice().reverse();
  dialog({
    title: `履歴：${d.no} ${d.title}`, wide: true,
    body: h('table', { class: 'edit view' },
      h('thead', {}, h('tr', {}, ['版', '日付', '内容', '人', '発行日', '中身', ''].map(x => h('th', {}, x)))),
      h('tbody', {}, revs.map(r => h('tr', {},
        h('td', {}, revLabel(r.rev)), h('td', {}, fmtDate(r.date)), h('td', {}, r.note), h('td', {}, r.by), h('td', {}, fmtDate(r.issued)),
        h('td', { class: 'cap src' }, d.tpl ? 'このツールで作成' : r.file ? r.file.name : 'ファイルなし'),
        h('td', { class: 'ops' }, d.tpl
          ? h('button', { onclick: () => showDoc(ctx, d, r) }, '見る・印刷')
          : h('button', { disabled: !r.file, onclick: () => getFile(d, r) }, '取り出す'))))))
  });
}

async function remove(ctx, d) {
  if (!await confirmDlg(`「${d.no} ${d.title}」を削除します。過去の版と、取り込んだファイルも消えます。`, '削除する', true)) return;
  const site = ctx.site;
  site.docs = site.docs.filter(x => x.id !== d.id);
  ctx.save(); ctx.render();
  await ctx.files.drop(allRevs(d).flatMap(r => revFiles(r).map(f => f.id))); // 取り込んだファイルと写真。ほかの文書・現場で使っているものは、消さない
}

function issue(ctx, group, sel) {
  const site = ctx.site;
  const docs = site.docs.filter(d => d.group === group && sel.has(d.id));
  if (!docs.length) { toast('発行する文書に、チェックを付けてください。', 'err'); return; }
  const v = { date: today(), to: site.info.kyaku ? `${site.info.kyaku} ${site.info.kyakuTanto || ''}`.trim() : '', purpose: ISSUE_PURPOSE[0], memo: '' };
  dialog({
    title: '発行',
    body: h('div', {},
      h('p', { class: 'msg' }, `次の ${docs.length} 件を発行します。発行の記録が残り、文書の状態が「発行済」になります。`),
      h('ul', { class: 'cap' }, docs.map(d => h('li', {}, `${d.no} ${d.title}（${revLabel(d.cur.rev)}）`))),
      formGrid([{ k: 'date', label: '発行日', type: 'date' }, { k: 'to', label: '発行先' }, { k: 'purpose', label: '目的', type: 'select', opts: ISSUE_PURPOSE }, { k: 'memo', label: '備考', type: 'area' }], v),
      h('p', { class: 'cap' }, '※ このツールは送信しません。通知書とファイルを取り出して、いつもの方法（メール・Box など）で渡してください。')),
    buttons: [{ label: 'やめる' }, {
      label: '発行する', primary: true, onClick: () => {
        const x = newIssue(site, { ...v, group, docIds: docs.map(d => d.id), by: site.info.tanto });
        sel.clear(); ctx.save(); ctx.render();
        preview('図書発行通知書', issueHtml(site, x));
      }
    }]
  });
}

async function exportZip(ctx, group, sel) {
  const site = ctx.site;
  let docs = site.docs.filter(d => d.group === group && d.cur.file);
  if (sel.size) docs = docs.filter(d => sel.has(d.id));
  if (!docs.length) { toast('取り出せるファイルがありません（型から作った資料は、「印刷」で PDF にしてください）。', 'err'); return; }
  const items = [];
  for (const d of docs) {
    const blob = await db.getFile(d.cur.file.id);
    if (blob) items.push({ folder: docFolder(d), name: exportName(d, d.cur) || d.cur.file.name, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  if (!items.length) { toast('ファイルが、このブラウザに残っていません。', 'err'); return; }
  download(`${safeName(DOC_GROUPS[group])}_${safeName(siteLabel(site))}_${today().replace(/-/g, '')}.zip`, await zipFiles(items), 'application/zip');
  toast(`${items.length} 件のファイルを取り出しました。`);
}
