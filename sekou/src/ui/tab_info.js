// 現場情報：入力、取り込み（Excel・CSV・JSON）、出力
import { h, once, formGrid, tableEdit, dialog, toast, pickFiles, preview } from './ui.js';
import { readTableFile } from './importer.js';
import { INFO_FIELDS, EQUIP_COLS, siteLabel, equipFromRows, equipFromJson } from '../core/model.js';
import { labelPairs, parseDateCell } from '../core/table.js';
import { infoHtml } from '../core/report.js';
import { infoXl, IMPORT_SHEET } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { safeName } from '../core/util.js';
import { siteFromTemplate, copyDocs } from '../core/copy_site.js';

export function render(root, ctx) {
  const site = ctx.site, info = site.info;
  const onChange = k => { ctx.save(); if (k === 'kyaku' || k === 'koji' || k === 'genba') ctx.refreshTop(); };
  root.append(
    h('div', { class: 'bar' },
      h('button', { 'data-act': 'infoImport', onclick: () => importInfo(ctx) }, '取り込み（Excel・CSV・JSON）'),
      h('button', { 'data-act': 'infoCopy', title: '工程の型・施工資料・自社の担当を引き継いで、新しい現場を作る', onclick: () => copyDlg(ctx) }, 'この現場をひな型にする'),
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'infoXlsx', onclick: once(async () => ctx.xlsx(`現場情報_${safeName(siteLabel(site))}.xlsx`, await reportWorkbook(infoXl(site)))) }, 'Excel'),
      h('button', { 'data-act': 'infoPrint', class: 'primary', onclick: () => preview('現場情報', infoHtml(site)) }, '印刷・PDF')),
    h('p', { class: 'cap' }, 'ここに入れた客先名・工事名・工期・担当は、工程表・日報・月報・施工資料の見出しに入ります。'));
  for (const g of [...new Set(INFO_FIELDS.map(f => f.group))]) {
    root.append(h('section', { class: 'card' }, h('h3', {}, g), formGrid(INFO_FIELDS.filter(f => f.group === g), info, onChange),
      g === '設備' ? [h('h4', {}, '設備概要（名称・数量・号機）'), tableEdit({ cols: EQUIP_COLS, rows: info.equip, onChange: () => ctx.save(), newRow: () => ({ name: '', qty: '', goki: '', memo: '' }), addLabel: '設備を追加', empty: '設備はまだありません。' })] : null));
  }
}

// この現場をひな型にして、新しい現場を作る
function copyDlg(ctx) {
  const site = ctx.site, docs = copyDocs(site), v = { kyaku: '', koji: site.info.koji, from: '', scheds: site.schedules.length > 0, docs: docs.length > 0 };
  const check = (k, label, note, off) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: v[k], disabled: off, onchange: e => { v[k] = e.target.checked; } }), h('span', {}, label, h('small', {}, note)));
  dialog({
    title: 'この現場をひな型にする',
    body: h('div', {},
      h('p', { class: 'msg' }, '新しい現場を作ります。いまの現場は変わりません。'),
      formGrid([{ k: 'kyaku', label: '客先名称' }, { k: 'koji', label: '工事名称' }, { k: 'from', label: '工期（開始）', type: 'date' }], v),
      h('div', { class: 'chks' },
        check('scheds', `工程表 ${site.schedules.length} 件`, '工期（開始）に合わせて、同じ間隔で日付をずらします。開始を入れないときは、日付は空になります。実績・進捗は消します。', !site.schedules.length),
        check('docs', `施工資料 ${docs.length} 件`, docs.length ? `${docs.map(d => d.title || d.type).join('、')}。手で書いた手順などは残し、現場情報・工程の所は作り直します。` : '施工計画書・施工要領書・作業手順書があれば、引き継げます。', !docs.length)),
      h('p', { class: 'cap' }, '現場責任者・当社担当・施工者・協力会社・メーカー・型式・工事概要も引き継ぎます。日報・TODO・図面・写真・発行の記録・客先の情報は、引き継ぎません。')),
    buttons: [{ label: 'やめる' }, { label: '新しい現場を作る', primary: true, onClick: () => {
      ctx.addSite(siteFromTemplate(site, v));
      toast('新しい現場を作りました。元の現場の日付・客先の決まりが文の中に残っていないか、工程表と施工資料を確かめてください。');
    } }]
  });
}

// 「見出し｜値」が並ぶ表（現場カルテなど）や、このツールの JSON から、現場情報を取り込む
async function importInfo(ctx) {
  const [file] = await pickFiles('.xlsx,.csv,.json');
  if (!file) return;
  const info = ctx.site.info;
  let found = {}, equip = [];
  try {
    if (/\.json$/i.test(file.name)) {
      const j = JSON.parse(await file.text());
      const src = j.site?.info || j.info || j;
      for (const f of INFO_FIELDS) if (src[f.k] != null && String(src[f.k]).trim() !== '') found[f.k] = String(src[f.k]);
      equip = equipFromJson(src.equip);
    } else {
      const all = await readTableFile(file);
      const sheets = all.some(s => s.name === IMPORT_SHEET) ? all.filter(s => s.name === IMPORT_SHEET) : all; // このツールで出した Excel は、取り込み用のシートを読む（1枚目は、印刷と同じ見た目の帳票）
      for (const s of sheets) { found = { ...labelPairs(s.rows, INFO_FIELDS), ...found }; if (!equip.length) equip = equipFromRows(s.rows); }
      for (const f of INFO_FIELDS) {
        if (!(f.k in found)) continue;
        found[f.k] = f.type === 'date' ? parseDateCell(found[f.k]) : String(found[f.k]);
        if (found[f.k] === '') delete found[f.k];
      }
    }
  } catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); return; }
  const keys = INFO_FIELDS.filter(f => f.k in found);
  if (!keys.length && !equip.length) { toast('現場情報の見出し（客先名称・工事名称・住所など）が見つかりませんでした。', 'err'); return; }
  const pick = new Set(keys.map(f => f.k));
  let takeEquip = equip.length > 0; // 設備概要の表（名称・数量・号機）も、見つかれば取り込む
  dialog({
    title: '現場情報の取り込み', wide: true,
    body: h('div', {},
      h('p', { class: 'msg' }, `「${file.name}」から、次の項目が見つかりました。取り込む項目にチェックを付けてください（いまの内容は、取り込んだ内容で置き換わります）。`),
      h('table', { class: 'edit map' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '項目'), h('th', {}, '取り込む内容'), h('th', {}, 'いまの内容'))),
        h('tbody', {}, keys.map(f => h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: true, 'aria-label': `${f.label} を取り込む`, onchange: e => { e.target.checked ? pick.add(f.k) : pick.delete(f.k); } })),
          h('td', {}, f.label), h('td', {}, found[f.k]), h('td', { class: 'cap' }, info[f.k] || '（空）'))),
        equip.length ? h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: true, 'aria-label': '設備概要 を取り込む', onchange: e => { takeEquip = e.target.checked; } })),
          h('td', {}, '設備概要（名称・数量・号機）'), h('td', {}, `${equip.length} 行（${equip.map(e => e.name).filter(Boolean).slice(0, 4).join('、')}${equip.length > 4 ? ' ほか' : ''}）`),
          h('td', { class: 'cap' }, info.equip.length ? `${info.equip.length} 行` : '（空）')) : null))),
    buttons: [{ label: 'やめる' }, {
      label: '取り込む', primary: true, onClick: () => {
        for (const k of pick) info[k] = found[k];
        if (takeEquip) info.equip = equip;
        ctx.save(); ctx.refreshTop(); ctx.render();
        toast(`${pick.size + (takeEquip ? 1 : 0)} 項目を取り込みました。`);
      }
    }]
  });
}
