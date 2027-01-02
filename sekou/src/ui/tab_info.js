// 現場情報：入力、取り込み（Excel・CSV・JSON）、出力
import { splitRows, taskSame } from '../core/same.js';
import { h, once, formGrid, tableEdit, dialog, toast, pickFiles, preview, narrow, foldBar } from './ui.js';
import { readTableFile } from './importer.js';
import { INFO_FIELDS, EQUIP_COLS, KEIKA_COLS, siteLabel, newSite, infoValue, equipFromRows, equipFromJson } from '../core/model.js';
import { readInbox, inboxPrompt, inboxTasks, addKeika, addTodos, addDocs } from '../core/inbox.js';
import { copyPart } from './ask.js';
import { zacCard } from './zac.js';
import { linkZac, addZac, jobNo } from '../core/zac.js';
import { labelPairs } from '../core/table.js';
import { infoHtml } from '../core/report.js';
import { infoXl, IMPORT_SHEET } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { safeName, today, addDays, fmtDate } from '../core/util.js';
import { siteFromTemplate, copyDocs } from '../core/copy_site.js';

export function render(root, ctx) {
  const site = ctx.site, info = site.info;
  const onChange = k => { ctx.save(); if (k === 'kyaku' || k === 'koji' || k === 'genba') ctx.refreshTop(); if (k === 'jobNo') zac.redraw(); };
  const zac = zacCard(ctx, inboxPickDlg);
  const note = h('p', { class: 'cap' }, 'ここに入れた客先名・工事名・工期・担当は、工程表・日報・月報・施工資料の見出しに入ります。');
  root.append(...[
    foldBar(h('div', { class: 'bar' },
      h('button', { 'data-act': 'infoImport', onclick: () => importInfo(ctx) }, '取り込み（Excel・CSV・JSON）'),
      h('button', { 'data-act': 'infoInbox', title: 'メール・Teams・Box などにある工事の情報と経過を集めて、この現場に入れる', onclick: () => inboxDlg(ctx) }, 'メール・Box などから集める'),
      h('button', { 'data-act': 'infoCopy', title: '工程の型・施工資料・自社の担当を引き継いで、新しい現場を作る', onclick: () => copyDlg(ctx) }, 'この現場をひな型にする'),
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'infoXlsx', onclick: once(async () => ctx.xlsx(`現場情報_${safeName(siteLabel(site))}.xlsx`, await reportWorkbook(infoXl(site)))) }, 'Excel'),
      h('button', { 'data-act': 'infoPrint', class: 'primary', onclick: () => preview('現場情報', infoHtml(site)) }, '印刷・PDF')), { '[data-act=infoImport]': '取り込み', '[data-act=infoInbox]': '集めて入れる', '[data-act=infoPrint]': '印刷' }, { name: '現場情報の操作', extra: [note] }),
    narrow.matches ? null : note].filter(Boolean));
  // 作ったばかりの現場：手で入れる前に、集めて入れられることを知らせる
  if (!info.kyaku && !info.genba && !info.koji) root.append(h('section', { class: 'card', id: 'infoStart' }, h('h3', {}, '情報を集めて入れる'),
    h('p', { class: 'msg' }, 'メール・Teams・Box などに、この工事のやりとりや資料があれば、Claude に探してもらって、現場情報・工程・これまでの経過・やることを、まとめて入れられます。'),
    h('button', { class: 'primary', 'data-act': 'infoStartInbox', onclick: () => inboxDlg(ctx) }, '集めて入れる')));
  root.append(zac);
  for (const g of [...new Set(INFO_FIELDS.map(f => f.group))]) {
    root.append(h('section', { class: 'card' }, h('h3', {}, g), formGrid(INFO_FIELDS.filter(f => f.group === g), info, onChange),
      g === '設備' ? [h('h4', {}, '設備概要（名称・数量・号機）'), tableEdit({ cols: EQUIP_COLS, rows: info.equip, onChange: () => ctx.save(), newRow: () => ({ name: '', qty: '', goki: '', memo: '' }), addLabel: '設備を追加', empty: '設備はまだありません。' })] : null));
  }
  root.append(h('section', { class: 'card', id: 'infoKeika' }, h('h3', {}, 'これまでの経過'),
    h('p', { class: 'cap' }, '引き合い・打合せ・決まったことなどを、日付の順に残します。「メール・Box などから集める」で、まとめて入れられます。'),
    tableEdit({ cols: KEIKA_COLS, rows: info.keika, onChange: () => ctx.save(), newRow: () => ({ date: today(), text: '', src: '' }), addLabel: '経過を追加', empty: '経過はまだありません。' })));
}

// この現場をひな型にして、新しい現場を作る
function copyDlg(ctx) {
  const site = ctx.site, docs = copyDocs(site), v = { kyaku: '', koji: site.info.koji, from: '', scheds: site.schedules.length > 0, docs: docs.length > 0 };
  const check = (k, label, note, off) => h('label', { class: 'chk sw' }, h('input', { type: 'checkbox', checked: v[k], disabled: off, onchange: e => { v[k] = e.target.checked; } }), h('span', {}, label, h('small', {}, note)));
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
      for (const f of INFO_FIELDS) if (src[f.k] != null && String(src[f.k]).trim() !== '') found[f.k] = src[f.k];
      equip = equipFromJson(src.equip);
    } else {
      const all = await readTableFile(file);
      const sheets = all.some(s => s.name === IMPORT_SHEET) ? all.filter(s => s.name === IMPORT_SHEET) : all; // このツールで出した Excel は、取り込み用のシートを読む（1枚目は、印刷と同じ見た目の帳票）
      for (const s of sheets) { found = { ...labelPairs(s.rows, INFO_FIELDS), ...found }; if (!equip.length) equip = equipFromRows(s.rows); }
    }
    for (const k of Object.keys(found)) { found[k] = infoValue(k, found[k]); if (found[k] === '') delete found[k]; }
  } catch (e) { toast(e.message || 'ファイルを読めませんでした。', 'err'); return; }
  const keys = INFO_FIELDS.filter(f => f.k in found);
  if (!keys.length && !equip.length) { toast('現場情報の見出し（客先名称・工事名称・住所など）が見つかりませんでした。', 'err'); return; }
  // 照合：はじめは、いま空の項目だけにチェックを付ける（もう入っている項目は、選んだものだけを置き換える）
  const same = k => String(info[k] || '').trim() === String(found[k]).trim(), pick = new Set(keys.map(f => f.k).filter(k => !String(info[k] || '').trim()));
  let takeEquip = equip.length > 0 && !info.equip.length; // 設備概要の表（名称・数量・号機）も、見つかれば取り込む
  dialog({
    title: '現場情報の取り込み', wide: true,
    body: h('div', {},
      h('p', { class: 'msg' }, `「${file.name}」を、いまの現場情報と照合しました。まだ空の項目にだけ、チェックを付けてあります。もう入っている項目は、チェックを付けると、取り込んだ内容で置き換わります。`),
      h('table', { class: 'edit map' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '項目'), h('th', {}, '取り込む内容'), h('th', {}, 'いまの内容'))),
        h('tbody', {}, keys.map(f => h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: pick.has(f.k), 'aria-label': `${f.label} を取り込む`, onchange: e => { e.target.checked ? pick.add(f.k) : pick.delete(f.k); } })),
          h('td', {}, f.label), h('td', {}, found[f.k]), h('td', { class: 'cap' }, info[f.k] ? `${info[f.k]}${same(f.k) ? '（同じ）' : ''}` : '（空）'))),
        equip.length ? h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: takeEquip, 'aria-label': '設備概要 を取り込む', onchange: e => { takeEquip = e.target.checked; } })),
          h('td', {}, '設備概要（名称・数量・号機）'), h('td', {}, `${equip.length} 行（${equip.map(e => e.name).filter(Boolean).slice(0, 4).join('、')}${equip.length > 4 ? ' ほか' : ''}）`),
          h('td', { class: 'cap' }, info.equip.length ? `${info.equip.length} 行` : '（空）')) : null))),
    buttons: [{ label: 'やめる' }, {
      label: '取り込む', primary: true, onClick: () => {
        if (!pick.size && !takeEquip) { toast('取り込む項目に、チェックを付けてください（いま空の項目は、ファイルにありませんでした）。', 'err'); return false; }
        ctx.step();
        for (const k of pick) info[k] = found[k];
        if (takeEquip) info.equip = equip;
        ctx.save(); ctx.refreshTop(); ctx.render();
        toast(`${pick.size + (takeEquip ? 1 : 0)} 項目を取り込みました。`);
      }
    }]
  });
}

// メール・Teams・Box などから集める：Claude に探してもらった答えか、コピーした文を貼って、読み取る。
// only が 'docs' のときは、図面・仕様書だけを探す文にする（図面・仕様書の画面から使う）
export function inboxDlg(ctx, only) {
  const docs = only === 'docs';
  const i = ctx.site.info, v = { words: [i.kyaku, i.genba, i.koji].map(x => String(x || '').trim()).filter(Boolean).join(' '), from: addDays(today(), -180), only };
  const part = copyPart(ctx, 'inbox', () => { if (!v.words.trim()) throw new Error('探す言葉を入れてください。'); return inboxPrompt(v); });
  const ta = h('textarea', { class: 'hkmemo', id: 'inboxText', rows: 9, 'aria-label': '貼り付ける文', placeholder: docs ? 'ここに、Claude の答えを貼り付けます。' : 'ここに、Claude の答え、またはメール・Teams・資料の文を貼り付けます。' });
  const dlg = dialog({
    title: docs ? '図面・仕様書をメール・Box などから探す' : 'メール・Teams・Box などから集める', wide: true,
    body: h('div', { class: 'inbox' },
      h('h4', {}, '1. Claude に探してもらう'),
      h('p', { class: 'msg' }, docs ? '探す言葉を入れて、頼む文をコピーし、Claude に貼り付けて送ります。Claude が、つながっている所を全部探して、図面と仕様書の一覧（名称・図番・版・ファイル名・置いてある所）を書きます。'
        : '探す言葉を入れて、頼む文をコピーし、Claude に貼り付けて送ります。Claude が、メール・Teams・Box など、つながっている所を全部探して、工事の情報とこれまでの経過、図面・仕様書の一覧をまとめます。写真や PDF、仕様書を Claude に添えて、一緒に読んでもらうこともできます。'),
      formGrid([{ k: 'words', label: '探す言葉（客先名・現場名・工事名など）' }, { k: 'from', label: 'メール・Teams を探す期間（この日から）', type: 'date' }], v, () => { try { part.refresh(); } catch { /* 言葉が空のあいだは、前の文のまま */ } }),
      part,
      h('p', { class: 'cap' }, '会社の Claude で、Microsoft 365（メール・Teams）や Box などをつないでおく必要があります（Claude の設定の「コネクタ」）。つないである所だけを探します。このツールから、メール・Box・Claude へ自動で送られるものはありません。'),
      h('h4', {}, '2. 答えを貼り付ける'),
      h('p', { class: 'msg' }, docs ? '台帳には「ファイル待ち」で入ります。ファイルは、置いてある所からダウンロードして、「ファイルを取り込む」でまとめて選ぶと、同じ名前の文書に入ります。'
        : 'Claude を使わないときは、メール・Teams・資料の文をコピーして、そのまま貼っても読めます。その場合は「工事名：○○」のように、項目名を付けて書いてある所だけを読みます（文の意味からは読み取りません）。'),
      ta),
    buttons: [{ label: 'やめる' }, { label: '読み取る', primary: true, onClick: () => {
      const r = readInbox(ta.value);
      if (!Object.keys(r.found).length && ![r.equip, r.tasks, r.keika, r.todos, r.docs].some(a => a.length)) {
        toast(ta.value.trim() ? '読み取れる項目がありませんでした。項目名の無い文は、Claude に頼んでまとめてもらってください。' : '答えかメールの文を、貼り付けてください。', 'err'); return false;
      }
      inboxPickDlg(ctx, r, () => dlg.close());
      return false;                                                                // 取り込むまで、貼った文は残す
    } }]
  });
}

// 読み取った内容を確かめて、いまの現場か、新しい現場に入れる。r.zac があれば、その案件と紐づける
export function inboxPickDlg(ctx, r, done) {
  const none = !ctx.site, site = ctx.site || newSite(), info = site.info, body = h('div', {}), zumen = site.docs.filter(d => d.group === 'zumen').length;
  // 工程は、いまの工程表と照合して、無い作業だけを足す（新しい現場なら、全部）
  const say = ts => ts.map(t => [t.name, [...new Set([t.sd, t.ed])].filter(Boolean).map(fmtDate).join('〜'), t.tanto].filter(Boolean).join('　')).join('\n');
  const had = site.schedules.flatMap(s => s.tasks), more = splitRows(had, r.tasks, taskSame).fresh;
  const rows = [
    ...INFO_FIELDS.filter(f => f.k in r.found && !(r.zac && f.k === 'jobNo')).map(f => ({ k: f.k, label: f.label, next: f.type === 'date' ? fmtDate(r.found[f.k]) : r.found[f.k], cur: f.type === 'date' ? fmtDate(info[f.k]) : info[f.k] })),
    r.equip.length && { k: 'equip', label: '設備概要', next: r.equip.map(e => [e.name, e.qty, e.goki, e.memo].filter(Boolean).join('　')).join('\n'), cur: info.equip.length ? `${info.equip.length} 行` : '' },
    r.tasks.length && { k: 'tasks', label: '工程', next: say(r.tasks), now: say(more) || '（無い作業はありません）', none: had.length > 0 && !more.length, cur: had.length ? `${had.length} 件（残して、無い ${more.length} 件を足します）` : '', add: true },
    r.keika.length && { k: 'keika', label: 'これまでの経過', add: true, next: r.keika.map(x => [fmtDate(x.date), x.text, x.src && `（${x.src}）`].filter(Boolean).join('　')).join('\n'), cur: info.keika.length ? `${info.keika.length} 件（残して、足します）` : '' },
    r.todos.length && { k: 'todos', label: 'やること（TODO）', add: true, next: r.todos.map(t => [t.content, t.due && `期限 ${fmtDate(t.due)}`, t.memo, t.tanto].filter(Boolean).join('　')).join('\n'), cur: site.todos.length ? `${site.todos.length} 件（残して、足します）` : '' },
    r.docs.length && { k: 'docs', label: '図面・仕様書', add: true, next: r.docs.map(d => [d.type, d.no, d.title || d.file, d.rev, d.date && fmtDate(d.date)].filter(Boolean).join('　')).join('\n'), cur: zumen ? `${zumen} 件（残して足す）` : '' },
  ].filter(Boolean);
  // 入れる先：new 新しい現場／now いまの現場（ZAC の案件なら、主の案件にする）／add いまの現場に、案件を足す
  const other = r.zac && !none && jobNo(info.jobNo) && jobNo(info.jobNo) !== r.zac.no;
  let to = none ? 'new' : other ? 'add' : 'now', on;
  const isNew = () => to === 'new';
  // いまの現場に入れるときは、まだ空の項目と、足すだけの項目に、はじめからチェックを付ける
  const reset = () => { on = new Set(rows.filter(x => isNew() || (!x.none && (x.add || !x.cur))).map(x => x.k)); };
  const list = (title, items) => (items.length ? [h('h4', {}, title), h('ul', { class: 'msg' }, items.map(t => h('li', {}, t)))] : []);
  const where = (label, val) => h('label', {}, h('input', { type: 'radio', name: 'inboxTo', value: val, checked: to === val, onchange: () => { to = val; reset(); draw(); } }), ' ' + label);
  function draw() {
    const fresh = isNew(), name = siteLabel(site);
    body.replaceChildren(...[
      none ? h('p', { class: 'msg' }, '新しい現場を作って入れます。') : h('div', { class: 'radios' }, ...(other ? [where(`いまの現場（${name}）に、案件を足す`, 'add'), where(`いまの現場の案件（${info.jobNo.trim()}）と入れ替える`, 'now')] : [where(`いまの現場（${name}）に入れる`, 'now')]), where('新しい現場を作って入れる', 'new')),
      r.zac ? h('p', { class: 'msg', id: 'zacPicked' }, '紐づける案件：', h('b', {}, `${r.zac.no}　${r.zac.name}`)) : null,
      h('p', { class: 'msg' }, fresh ? '入れる項目に、チェックを付けてください。いまの現場は変わりません。' : '入れる項目に、チェックを付けてください。はじめは、まだ空の項目と、足すだけの項目に付けてあります。もう入っている項目は、チェックを付けると置き換わります。'),
      h('table', { class: 'edit view hkd', id: 'inboxList' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '項目'), h('th', {}, '取り込む内容'), fresh ? null : h('th', {}, 'いまの内容'))),
        h('tbody', {}, rows.map(x => h('tr', { 'data-k': x.k },
          h('td', { class: 'ck' }, h('input', { type: 'checkbox', 'aria-label': `${x.label} を取り込む`, checked: on.has(x.k), onchange: e => { e.target.checked ? on.add(x.k) : on.delete(x.k); } })),
          h('td', { class: 'nm' }, x.label), h('td', {}, fresh ? x.next : x.now ?? x.next), fresh ? null : h('td', { class: 'now' }, x.cur || '（空欄）'))))),
      ...list('確認すること', [...r.checks, ...r.notes]), ...list('出どころ', r.sources),
      r.zac ? null : h('p', { class: 'cap' }, `${r.tasks.length ? fresh || !had.length ? '工程は、新しい工程表として入ります。' : '工程は、いまの工程表に無い作業だけを足します（いまの作業は変わりません）。' : ''}取り込む前に、元のメール・Teams・資料と見比べてください。「確認すること」と「出どころ」は、保存されません。`)
    ].filter(Boolean));
  }
  reset(); draw();
  return dialog({
    title: r.zac ? 'ZAC の案件と紐づける' : '読み取った内容を確かめる', wide: true, body,
    buttons: [{ label: '戻る' }, { label: r.zac ? '紐づける' : '取り込む', primary: true, onClick: () => {
      if (!on.size && !r.zac) { toast('入れる項目に、チェックを付けてください。', 'err'); return false; }
      const fresh = isNew(), dst = fresh ? newSite() : site;
      if (!fresh) ctx.step();
      if (r.zac) (to === 'add' ? addZac : linkZac)(dst, r.zac);
      for (const k of on) {
        if (k === 'equip') dst.info.equip = r.equip;
        else if (k === 'tasks') { const to = !fresh && had.length && (dst.schedules.find(s => s.unit === 'day') || dst.schedules[0]); if (to) { to.tasks.push(...inboxTasks(more).tasks); to.updated = today(); } else dst.schedules.push(inboxTasks(r.tasks)); }
        else if (k === 'keika') addKeika(dst, r.keika);
        else if (k === 'todos') addTodos(dst, r.todos);
        else if (k === 'docs') addDocs(dst, r.docs, dst.info.tanto);
        else dst.info[k] = r.found[k];
      }
      done();
      if (fresh) ctx.addSite(dst); else { ctx.save(); ctx.refreshTop(); ctx.render(); }
      toast(r.zac ? `JOBNo. ${r.zac.no} ${to === 'add' ? 'を足しました' : 'と紐づけました'}。${on.size ? `${on.size} 項目を入れました。` : ''}` : `${on.size} 項目を取り込みました。${on.has('tasks') ? '工程は「工程表」に入っています。' : ''}${on.has('todos') ? 'やることは「TODO」に入っています。' : ''}${on.has('docs') ? '図面・仕様書は、台帳に「ファイル待ち」で入っています。' : ''}`);
    } }]
  });
}
