// 図面・仕様書／施工資料：取り込み、型から作成、修正、改訂（版）、発行、台帳、取り出し
import { h, clear, control, formGrid, tableEdit, dialog, confirmDlg, toast, download, pickFiles, preview } from './ui.js';
import * as db from './db.js';
import { DOC_GROUPS, DOC_TYPES, DOC_STATUS, ISSUE_PURPOSE, siteLabel } from '../core/model.js';
import { newDoc, autoDocNo, revUp, allRevs, revLabel, newIssue, issueGroup, docFolder, exportName } from '../core/docs.js';
import { TEMPLATES, newBody, migrateBody } from '../core/templates.js';
import { ledgerHtml, issueHtml, docHtml } from '../core/report.js';
import { docWorkbook } from '../core/forms_xlsx.js';
import { sealPng } from './seal.js';
import { ledgerWorkbook } from '../core/xlsx.js';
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

  root.append(
    h('div', { class: 'bar' },
      h('button', { class: 'primary', 'data-act': 'docImport', onclick: () => importFiles(ctx, group) }, 'ファイルを取り込む'),
      group === 'shiryo' ? h('button', { 'data-act': 'docTpl', onclick: () => createFromTemplate(ctx) }, '型から作る（計画書・要領書・手順書など）') : null,
      h('button', { 'data-act': 'docIssue', title: 'チェックを付けた文書を発行する（発行の記録と、図書発行通知書を作る）', onclick: () => issue(ctx, group, sel) }, '発行'),
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'docZip', title: 'チェックを付けた文書（なければ全部）のファイルを、種別ごとのフォルダに分けて取り出す', onclick: () => exportZip(ctx, group, sel) }, 'ファイルをまとめて取り出す'),
      h('button', { 'data-act': 'docLedgerXlsx', onclick: () => ctx.xlsx(`${safeName(label)}台帳_${safeName(siteLabel(site))}.xlsx`, ledgerWorkbook(site, group)) }, '台帳 Excel'),
      h('button', { 'data-act': 'docLedger', onclick: () => preview(`${label} 台帳`, ledgerHtml(site, group), { landscape: true }) }, '台帳 印刷・PDF')),
    h('p', { class: 'cap' }, group === 'zumen'
      ? '図面・仕様書のファイル（PDF・Excel・CAD など）を取り込み、番号と版を付けて管理します。直したファイルは「改訂」で入れ替えます（前の版も残ります）。図面そのものの編集は、CAD などで行ってください。'
      : '施工資料は、型から作って画面で書くか、作ってあるファイルを取り込みます。直すときは「改訂」で版を上げます（前の版も残ります）。'),
    h('section', { class: 'card' },
      docs.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view docs' },
        h('thead', {}, h('tr', {},
          h('th', {}, h('input', { type: 'checkbox', 'aria-label': '全部を選ぶ', checked: docs.length > 0 && docs.every(d => sel.has(d.id)), onchange: e => { docs.forEach(d => e.target.checked ? sel.add(d.id) : sel.delete(d.id)); ctx.render(); } })),
          ['番号', '種別', '名称', '版', '日付', '状態', '発行日', '中身', ''].map(x => h('th', {}, x)))),
        h('tbody', {}, docs.map(d => h('tr', { class: d.status === '廃止' ? 'done' : '' },
          h('td', {}, h('input', { type: 'checkbox', 'aria-label': `${d.title || d.no} を選ぶ`, checked: sel.has(d.id), onchange: e => { e.target.checked ? sel.add(d.id) : sel.delete(d.id); } })),
          h('td', { class: 'nw' }, d.no), h('td', { class: 'nw' }, d.type), h('td', { class: 'ttl' }, d.title || '（名称なし）'),
          h('td', { class: 'nw' }, revLabel(d.cur.rev)), h('td', { class: 'nw' }, fmtDate(d.cur.date)),
          h('td', {}, h('span', { class: 'tag s' + DOC_STATUS.indexOf(d.status) }, d.status)), h('td', {}, fmtDate(d.cur.issued)),
          h('td', { class: 'cap' }, d.tpl ? 'このツールで作成' : d.cur.file ? `${d.cur.file.name}（${kb(d.cur.file.size)}）` : 'ファイルなし'),
          h('td', { class: 'ops' },
            d.tpl ? h('button', { 'data-act': 'docEdit', onclick: () => editBody(ctx, d) }, '書く・直す') : h('button', { 'data-act': 'docGet', disabled: !d.cur.file, onclick: () => getFile(d, d.cur) }, '取り出す'),
            d.tpl ? h('button', { 'data-act': 'docPrint', onclick: () => showDoc(site, d) }, '印刷') : null,
            d.tpl ? h('button', { 'data-act': 'docXlsx', title: 'この資料を Excel にする', onclick: () => docXlsx(ctx, d) }, 'Excel') : null,
            h('button', { 'data-act': 'docMeta', onclick: () => editMeta(ctx, d) }, '項目'),
            h('button', { 'data-act': 'docRev', onclick: () => revise(ctx, d) }, '改訂'),
            h('button', { 'data-act': 'docHist', onclick: () => history(ctx, d) }, '履歴'),
            h('button', { class: 'danger', 'aria-label': '削除', title: '削除', onclick: () => remove(ctx, d) }, '×')))))))
        : h('div', { class: 'empty' }, `${label}はまだありません。「ファイルを取り込む」${group === 'shiryo' ? 'か「型から作る」' : ''}で入れてください。`)),
    h('section', { class: 'card' }, h('h3', {}, '発行の記録'),
      issues.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['発行番号', '発行日', '発行先', '目的', '文書', ''].map(x => h('th', {}, x)))),
        h('tbody', {}, issues.map(x => h('tr', {},
          h('td', {}, x.no), h('td', {}, fmtDate(x.date)), h('td', {}, x.to), h('td', {}, x.purpose),
          h('td', { class: 'cap' }, x.items.map(it => `${it.no} ${it.title}（${revLabel(it.rev)}）`).join('、')),
          h('td', { class: 'ops' },
            h('button', { 'data-act': 'issuePrint', onclick: () => preview('図書発行通知書', issueHtml(site, x)) }, '通知書'),
            h('button', { class: 'danger', 'aria-label': 'この記録を削除', title: 'この記録を削除', onclick: async () => { if (await confirmDlg(`発行の記録 ${x.no} を削除します（文書は消えません）。`, '削除する', true)) { site.issues = site.issues.filter(y => y.id !== x.id); ctx.save(); ctx.render(); } } }, '×')))))))
        : h('div', { class: 'empty' }, '発行の記録はまだありません。文書にチェックを付けて「発行」を押すと、記録と通知書ができます。')));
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
  const rows = files.map(f => ({ file: f, type: guess(f.name), title: f.name.replace(/\.[A-Za-z0-9]{1,8}$/, '') }));
  dialog({
    title: `${DOC_GROUPS[group]}の取り込み`, wide: true,
    body: h('div', {},
      h('p', { class: 'msg' }, `${files.length} 件のファイルを取り込みます。種別と名称を確かめてください（番号は、種別ごとに自動で付きます。あとで直せます）。`),
      h('table', { class: 'edit map' },
        h('thead', {}, h('tr', {}, ['ファイル', '種別', '名称'].map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(r => h('tr', {},
          h('td', { class: 'cap' }, `${r.file.name}（${kb(r.file.size)}）`),
          h('td', {}, control({ type: 'select', opts: DOC_TYPES[group], aria: '種別' }, r.type, v => { r.type = v; })),
          h('td', {}, control({ type: 'text', aria: '名称' }, r.title, v => { r.title = v; }))))))),
    buttons: [{ label: 'やめる' }, {
      label: '取り込む', primary: true, onClick: async () => {
        for (const r of rows) {
          const file = await ctx.files.add(r.file);
          const d = newDoc({ group, type: r.type, title: r.title, file, by: site.info.tanto });
          d.no = autoDocNo(site.docs, d.type);
          site.docs.push(d);
        }
        ctx.save(); ctx.render();
        toast(`${rows.length} 件を取り込みました。`);
      }
    }]
  });
}

function createFromTemplate(ctx) {
  const site = ctx.site;
  const v = { tpl: 'youryou', title: '', date: site.info.from || today(), sched: '' };
  const scheds = site.schedules || [];
  const titleOf = () => `${site.info.koji || ''} ${TEMPLATES[v.tpl].name}`.trim();
  v.title = titleOf();
  const body = h('div', {});
  const draw = () => clear(body).append(
    h('p', { class: 'msg' }, '現場情報と工程表の内容を入れた下書きを作ります。作ったあと、画面で書き足します。'),
    formGrid([
      { k: 'tpl', label: '型', type: 'select', opts: Object.entries(TEMPLATES).map(([k, t]) => [k, t.name]) },
      { k: 'title', label: '名称' },
      { k: 'date', label: '対象日（作業指示書・KYシート・作業手順書で使います）', type: 'date' },
      // 工程表が2つ以上あるときだけ：下書きに引用する工程表（施工フロー・工程・その日の作業）
      ...(scheds.length > 1 ? [{ k: 'sched', label: '引用する工程表', type: 'select', opts: [['', 'すべての工程表'], ...scheds.map(s => [s.id, s.name])] }] : [])
    ], v, k => { if (k === 'tpl') { v.title = titleOf(); draw(); } }));
  draw();
  dialog({
    title: '型から作る', body,
    buttons: [{ label: 'やめる' }, {
      label: '作る', primary: true, onClick: () => {
        const t = TEMPLATES[v.tpl];
        const d = newDoc({ group: 'shiryo', type: t.type, title: v.title || t.name, tpl: v.tpl, body: newBody(v.tpl, site, { date: v.date, schedId: v.sched || undefined }), by: site.info.tanto });
        d.no = autoDocNo(site.docs, d.type);
        site.docs.push(d);
        ctx.save(); ctx.render();
        editBody(ctx, d);
      }
    }]
  });
}

// 型から作った資料を、画面で書く・直す
const docXlsx = async (ctx, d) => ctx.xlsx(`${safeName([d.no, d.title || d.type].filter(Boolean).join('_'))}.xlsx`, docWorkbook(ctx.site, d, null, { seal: d.tpl === 'shiji' || d.tpl === 'ky' ? await sealPng(d.cur.by || ctx.site.info.tanto) : null }));

// 型から作った資料の確認画面（作業指示書・KYシートは A4 横）
function showDoc(site, d, r) {
  const tpl = TEMPLATES[d.tpl];
  preview(r ? `${d.title}（${revLabel(r.rev)}）` : d.title || tpl?.name || d.type, docHtml(site, d, r), { landscape: !!tpl?.landscape, fit: !!tpl?.onePage });
}

function editBody(ctx, d) {
  const tpl = TEMPLATES[d.tpl];
  if (!tpl) { toast('この資料の型が見つかりません。', 'err'); return; }
  const b = d.cur.body = migrateBody(d.tpl, d.cur.body || {}); // 前の版で作った資料は、いまの型に合わせる
  const save = () => ctx.save();
  const parts = [h('p', { class: 'cap' }, `${d.no}　${revLabel(d.cur.rev)}　入れた内容は、すぐに保存されます。版を上げるときは、一覧の「改訂」を使います。`)];
  const simple = tpl.fields.filter(f => f.type !== 'table' && f.type !== 'area');
  if (simple.length) parts.push(formGrid(simple, b, save));
  for (const f of tpl.fields) {
    if (f.type === 'area') parts.push(formGrid([{ ...f, rows: 5 }], b, save));
    else if (f.type === 'table') {
      b[f.k] = Array.isArray(b[f.k]) ? b[f.k] : [];
      parts.push(h('h4', {}, f.label), tableEdit({ cols: f.cols, rows: b[f.k], onChange: save, newRow: () => Object.fromEntries(f.cols.map(c => [c.k, ''])), addLabel: '行を追加' }));
    }
  }
  dialog({
    title: `${d.title || tpl.name}`, wide: true, body: h('div', { class: 'docedit' }, parts),
    buttons: [{ label: '閉じる', onClick: () => { ctx.render(); } }, { label: 'Excel', onClick: () => { docXlsx(ctx, d); return false; } }, { label: '印刷・PDF', primary: true, onClick: () => { showDoc(ctx.site, d); return false; } }]
  });
}

function editMeta(ctx, d) {
  const v = { no: d.no, type: d.type, title: d.title, status: d.status, date: d.cur.date, by: d.cur.by, note: d.cur.note };
  dialog({
    title: '文書の項目',
    body: formGrid([
      { k: 'no', label: '番号' }, { k: 'type', label: '種別', type: 'select', opts: DOC_TYPES[d.group] }, { k: 'title', label: '名称' },
      { k: 'status', label: '状態', type: 'select', opts: DOC_STATUS }, { k: 'date', label: `${revLabel(d.cur.rev)}の日付`, type: 'date' }, { k: 'by', label: '作成・改訂した人' },
      { k: 'note', label: 'この版の内容（改訂の内容）', type: 'area' }
    ], v),
    buttons: [{ label: 'やめる' }, {
      label: '決定', primary: true, onClick: () => {
        const dup = v.no && ctx.site.docs.some(x => x !== d && x.no === v.no);
        if (dup) { toast(`番号「${v.no}」は、ほかの文書で使っています。`, 'err'); return false; }
        Object.assign(d, { no: v.no, type: v.type, title: v.title, status: v.status });
        Object.assign(d.cur, { date: v.date, by: v.by, note: v.note });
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
        h('td', { class: 'cap' }, d.tpl ? 'このツールで作成' : r.file ? r.file.name : 'ファイルなし'),
        h('td', { class: 'ops' }, d.tpl
          ? h('button', { onclick: () => showDoc(ctx.site, d, r) }, '見る・印刷')
          : h('button', { disabled: !r.file, onclick: () => getFile(d, r) }, '取り出す'))))))
  });
}

async function remove(ctx, d) {
  if (!await confirmDlg(`「${d.no} ${d.title}」を削除します。過去の版と、取り込んだファイルも消えます。`, '削除する', true)) return;
  const site = ctx.site;
  site.docs = site.docs.filter(x => x.id !== d.id);
  const still = new Set(site.docs.flatMap(x => allRevs(x).map(r => r.file?.id).filter(Boolean)));
  for (const r of allRevs(d)) if (r.file?.id && !still.has(r.file.id)) await db.delFile(r.file.id).catch(() => {});
  ctx.save(); ctx.render();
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
