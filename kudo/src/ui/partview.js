// 部品の画面：左に図（またはなぞり）と判定、右に既設・変更後の寸法の表と、荷重の条件
import { fmt, isBlank, isProv } from '../core/calc.js';
import { MAX_PARTS, PART_TYPES, after, dimsOf, loadOf, partChecks, partName } from '../core/parts.js';
import { copyPart, newPart } from '../core/model.js';
import { count } from '../core/summary.js';
import { tracedKeys } from '../core/trace.js';
import { clear, control, h, toast } from './ui.js';
import { partDrawing } from './partdraw.js';
import { createBoard } from './board.js';

let sel = '', mode = 'draw', board = null, boardOf = '', ctx = null, now = null;
export const currentPart = p => p.p.find(x => x.id === sel) || p.p[0];

export function partView(p, c) {
  ctx = c; now = p;
  const x = currentPart(p), add = type => { if (p.p.length >= MAX_PARTS) { toast(`部品は、1つの案件に${MAX_PARTS}個までです。`, 'err'); return; } const n = typeof type === 'string' ? newPart(type) : copyPart(type), base = partName(n), used = new Set(p.p.map(partName)); for (let i = 2; used.has(partName(n)); i++) n.name = `${base} ${i}`; p.p.push(n); sel = n.id; mode = 'draw'; ctx.changed(true); ctx.redraw(); };
  const adds = h('div', { class: 'padd' }, h('span', {}, '足す'), Object.entries(PART_TYPES).map(([k, t]) => h('button', { 'data-add': k, onclick: () => add(k) }, t.label)));
  if (!x) return [ctx.unused(p, 'p'), h('section', { class: 'panel pnone' }, h('h2', {}, '写して、直して、確かめる'), h('p', {}, '既設の部品の寸法を入れるか、写真・図面・DXF からなぞって取り込みます。変える所だけを「変更後」に入れると、既設と並べて、両方の強さを計算します。はじめに、部品の種類を選んでください。'), adds)];
  sel = x.id;
  const paper = h('div', { class: 'sheet', onclick: ctx.pickDim, onkeydown: ctx.pickDim }), result = h('div', { class: 'meters', 'aria-label': '判定' }), autos = [], olds = [], news = [], loads = [], provs = [];
  const sig = () => [...dimsOf(x), ...loadOf(x)].map(f => f.k).join(), first = sig();
  if (!board || boardOf !== x.id) { board ||= createBoard({ part: () => currentPart(now), done: () => { ctx.changed(true); ctx.redraw(); }, target: k => document.querySelector(`#view [data-k="p.old.${k}"]`)?.scrollIntoView({ block: 'nearest' }) }); board.reset(); boardOf = x.id; }
  // 既設に穴・リブが無いなら、その寸法は要らない
  const unneeded = k => (/^(tr|hr)$/.test(k) && x.old.rn === 0) || (k === 'hd' && x.old.hn === 0);
  const update = () => {
    const rows = partChecks(x), n = after(x), traced = tracedKeys(x);
    ctx.meters(result, rows);
    if (mode === 'draw') paper.innerHTML = partDrawing(x);
    for (const [f, a, b] of autos) { a.placeholder = f.auto(x.old, x.load) ? `標準 ${f.auto(x.old, x.load)}` : ''; b.placeholder = f.auto(n, x.load) && isBlank(x.old[f.k]) ? `標準 ${f.auto(n, x.load)}` : isBlank(x.old[f.k]) ? '' : String(x.old[f.k]); }
    const bad = (f, v) => !isBlank(v) && !(Number.isFinite(v) && (f.zero || f.opt ? v >= 0 : v > 0));
    for (const [f, el, tag] of olds) { el.classList.toggle('blank', isBlank(x.old[f.k]) && !f.opt && !unneeded(f.k)); el.classList.toggle('bad', bad(f, x.old[f.k])); tag.hidden = !traced.has(f.k); }
    for (const [f, el, df] of news) {
      const a = x.old[f.k], b = n[f.k], ch = !isBlank(x.neu[f.k]) && a !== b; if (f.type !== 'select') { el.classList.toggle('bad', bad(f, x.neu[f.k])); if (!f.auto) el.placeholder = isBlank(a) ? '' : typeof a === 'number' ? String(a) : ''; }
      el.classList.toggle('chg', ch); df.textContent = ch && typeof a === 'number' && typeof b === 'number' ? `${b > a ? '＋' : '−'}${fmt(Math.abs(b - a))}` : ch ? '変更' : '';
    }
    for (const [f, el] of loads) { const v = x.load[f.k]; el.classList.toggle('blank', isBlank(v) && !f.opt); el.classList.toggle('bad', bad(f, v)); }
    for (const [f, el] of provs) el.hidden = !isProv(f, x.load);
    for (const el of chips) { const q = p.p.find(t => t.id === el.dataset.part); clear(el).append(partName(q), h('span', { class: 'lamps' }, ctx.lamps(count(partChecks(q))))); }
  };
  // 出し入れされる欄が変わったときだけ、作り直す
  const put = (o, f) => v => { o[f.k] = v; ctx.changed(f.type === 'select'); if (f.type === 'select' || sig() !== first) ctx.redraw(); else { update(); if (mode === 'trace') board.sync(); } };
  const chips = p.p.map(q => h('button', { 'data-part': q.id, 'aria-pressed': q === x ? 'true' : 'false', onclick: () => { sel = q.id; ctx.redraw(); } }));
  const head = h('div', { class: 'phead' }, h('div', { class: 'sw parts', role: 'group', 'aria-label': '部品の切り替え' }, chips), adds);

  let grp = ''; const body = [];
  for (const f of dimsOf(x)) {
    if (f.grp !== grp) { grp = f.grp; body.push(h('tr', { class: 'g' }, h('th', { colspan: 4 }, grp))); }
    const a = control({ ...f, label: `${f.label}（既設）` }, x.old[f.k], put(x.old, f), { 'data-k': `p.old.${f.k}` }), nf = f.type === 'select' ? { ...f, opts: [['', '既設のまま'], ...f.opts.filter(o => (Array.isArray(o) ? o[0] : o) !== '')] } : f, b = control({ ...nf, label: `${f.label}（変更後）` }, x.neu[f.k], put(x.neu, f), { 'data-k': `p.neu.${f.k}` });
    const tag = h('span', { class: 'src', hidden: true, title: '写真・図面・DXF からなぞった値。大事な寸法は、測り直して確かめてください' }, 'なぞり'), df = h('td', { class: 'df' });
    if (f.type !== 'select') { olds.push([f, a, tag]); a.addEventListener('focus', () => board.aim(f.k)); }
    if (f.auto) autos.push([f, a, b]);
    news.push([f, b, df]);
    body.push(h('tr', {}, h('th', { scope: 'row' }, f.label, tag, h('small', {}, [f.unit, f.hint].filter(Boolean).join('　'))), h('td', {}, a), h('td', {}, b), df));
  }
  const row = f => { const s = f.type === 'select', el = control(f, x.load[f.k], put(x.load, f), { 'data-k': `p.load.${f.k}` }), pv = f.prov ? h('span', { class: 'prov', title: '社内の基準・メーカーの資料で確かめて、直してください' }, '仮値') : null; if (!s) loads.push([f, el]); if (pv) provs.push([f, pv]); return h('label', { class: `row${s ? ' sel' : ''}` }, h('span', { class: 'lb' }, f.label, pv, f.hint ? h('small', {}, f.hint) : null), h('span', { class: 'in' }, el, f.unit ? h('span', { class: 'u' }, f.unit) : null)); };
  const sw = h('div', { class: 'sw', role: 'group', 'aria-label': '図の切り替え' }, [['draw', '図'], ['trace', `なぞる${x.traces.length ? `（${x.traces.length}）` : ''}`]].map(([k, t]) => h('button', { 'data-face': k, 'aria-pressed': mode === k ? 'true' : 'false', onclick: () => { mode = k; ctx.redraw(); } }, t)));
  const fig = h('div', { class: `fig${mode === 'trace' ? ' tr' : ''}` }, sw, mode === 'draw' ? [paper, h('p', { class: 'figcap' }, h('span', { class: 'k-old' }, '既設'), h('span', { class: 'k-new' }, '変更後'), '寸法を押すと、その欄に移ります')] : board.el);
  update();
  if (mode === 'trace') queueMicrotask(() => { if (board.el.isConnected) board.sync(); });
  const el = h('div', { class: 'work' }, h('div', { class: 'mon' }, fig, result), h('div', { class: 'entry' },
    h('section', { class: 'panel' }, h('h2', {}, PART_TYPES[x.type].label, h('button', { 'data-act': 'copyPart', onclick: () => add(x) }, '写しを作る'), h('button', { class: 'danger', 'data-act': 'delPart', onclick: () => { p.p.splice(p.p.indexOf(x), 1); sel = ''; ctx.changed(true); ctx.redraw(); toast('部品を消しました。「元に戻す」で戻せます。'); } }, '消す')),
      h('label', { class: 'row txt' }, h('span', { class: 'lb' }, '部品の名前'), control({ label: '部品の名前', text: true }, x.name, v => { x.name = v; ctx.changed(); update(); }, { 'data-k': 'p.name', placeholder: PART_TYPES[x.type].label })),
      h('table', { class: 'cmp' }, h('thead', {}, h('tr', {}, h('th', {}, '寸法・材料'), h('th', {}, '既設'), h('th', {}, '変更後', h('small', {}, '空欄は既設のまま')), h('th', {}, '差'))), h('tbody', {}, body))),
    h('section', { class: 'panel' }, h('h2', {}, '荷重と条件', h('small', {}, '既設・変更後で同じ条件')), h('div', { class: 'spec' }, loadOf(x).map(row)))));
  return [ctx.unused(p, 'p'), head, el];
}
