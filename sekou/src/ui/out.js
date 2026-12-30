// まとめて出す：客先へ出す資料を選んで、1つの PDF、または1件ずつの Excel・PDF（zip）にする
import { h, clear, dialog, toast, download, progBar } from './ui.js';
import { buildDocs } from './bundle.js';
import { bundleJobs, outSets } from '../core/bundle.js';
import { zipFiles } from '../core/archive.js';
import { siteLabel } from '../core/model.js';
import { safeName, today } from '../core/util.js';

// lock：書き出しを重ねて始めないための囲み（app.js の saveLock）
export function outDlg(ctx, lock) {
  const site = ctx.site, jobs = bundleJobs(site), sets = outSets(jobs), v = { set: 'before', how: 'pdf' };
  if (!jobs.length) { toast('出せる資料が、まだありません。', 'err'); return; }
  let on = new Set(sets[0].ids);
  const list = h('div', { id: 'outList' }), count = h('p', { class: 'cap', id: 'outCount' });
  const drawCount = () => { count.textContent = `${on.size} 件を選んでいます。`; };
  const draw = () => {
    clear(list).append(...[...new Set(jobs.map(j => j.folder))].map(f => h('fieldset', {}, h('legend', {}, f.replace(/^\d+_/, '')), jobs.filter(j => j.folder === f).map(j => h('label', { class: 'chk' },
      h('input', { type: 'checkbox', value: j.id, checked: on.has(j.id), onchange: e => { on[e.target.checked ? 'add' : 'delete'](j.id); drawCount(); } }), h('span', {}, j.title))))));
    drawCount();
  };
  draw();
  dialog({
    title: '資料をまとめて出す', wide: true,
    body: h('div', {},
      h('div', { class: 'bar' },
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '組'), h('select', { 'aria-label': '資料の組', onchange: e => { v.set = e.target.value; on = new Set(sets.find(x => x.k === v.set).ids); draw(); } }, sets.map(x => h('option', { value: x.k }, `${x.label}（${x.ids.length} 件）`)))),
        h('span', { class: 'grp' }, h('span', { class: 'cap' }, '出し方'), h('select', { 'aria-label': '出し方', onchange: e => { v.how = e.target.value; } }, h('option', { value: 'pdf' }, '1つの PDF にまとめる'), h('option', { value: 'zip' }, 'Excel と PDF を1件ずつ（zip）')))),
      h('p', { class: 'msg' }, '組を選ぶと、よく出す資料にチェックが入ります。出さないものは外してください。取り込んだファイル（図面など）は入りません。'), list, count),
    buttons: [{ label: 'やめる' }, { label: '出す', primary: true, onClick: () => { if (!on.size) { toast('出す資料を選んでください。', 'err'); return false; } setTimeout(lock(() => run(ctx, v, sets.find(x => x.k === v.set).label, jobs.filter(j => on.has(j.id)).map(j => j.id))), 0); } }]
  });
}

async function run(ctx, v, label, ids) {
  const site = ctx.site, prog = h('p', { id: 'outProg', class: 'msg' }, '資料を作っています…'), bar = progBar(), name = safeName(`${label}_${siteLabel(site)}_${today().replace(/-/g, '')}`);
  const dlg = dialog({ title: 'まとめて出す', body: h('div', {}, prog, bar.el), buttons: [], closable: false });
  try {
    const r = await buildDocs(ctx, site, (n, all, t) => { prog.textContent = t ? `資料を作っています… ${n + 1} ／ ${all}　${t}` : 'ファイルにまとめています…'; bar.set(t ? n / all : 1); }, { ids, merge: v.how === 'pdf', title: `${label}　${siteLabel(site)}` });
    if (!r.docs.length) throw new Error('資料を作れませんでした。各画面の「印刷・PDF」「Excel」から出してください。');
    if (v.how === 'pdf') download(`${name}.pdf`, r.docs[0].data, 'application/pdf');
    else download(`${name}.zip`, await zipFiles(r.docs.map(d => { const k = d.path.indexOf('/'); return { folder: d.path.slice(0, k), name: d.path.slice(k + 1), data: d.data }; })), 'application/zip');
    toast(r.failed.length ? `出しましたが、${r.failed.length} 件は作れませんでした：${r.failed.slice(0, 4).join('、')}` : `資料を出しました（${ids.length} 件）。中身を確かめてから、客先へ渡してください。`, r.failed.length ? 'err' : undefined);
  } catch (e) { toast(e.message || '出せませんでした。', 'err'); }
  finally { dlg.close(); }
}
