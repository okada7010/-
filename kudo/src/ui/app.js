// 画面の組み立て：上の帯・各画面（図は draw.js）。計算は core に任せる
import { ST, fmt, isBlank, isProv } from '../core/calc.js';
import { CHAIN_GROUPS } from '../core/chain.js';
import { WHEEL_GROUPS } from '../core/wheel.js';
import { SHAFT_GROUPS } from '../core/shaft.js';
import { MOUNTS, candName, fitChecks, itemsFor, newCand } from '../core/fit.js';
import { INFO_FIELDS, MAX_CANDS, TOOLS, fileText, fmtDate, imageIds, labelOf, newId, newProject, newPart, normalize, parseFile, parseImages, sample, today } from '../core/model.js';
import { WHO, checksOf, count, measureList, measureText, summarize } from '../core/summary.js';
import { PRINT_CSS, limitText, reportHtml, whyText } from '../core/report.js';
import { createUndo } from '../core/undo.js';
import { clear, control, dialog, download, h, pickFile, printHtml, toast } from './ui.js';
import { icon } from './icons.js';
import { chainDrawing, craneDrawing, fitDrawing, shaftDrawing } from './draw.js';
import { loadStore, saveStore, sweepImages } from './db.js';
import { imageText, keepImage } from './board.js';
import { currentPart, partView } from './partview.js';
import { partDrawing } from './partdraw.js';
import { helpView } from './help.js';

const TABS = [['home', 'ホーム'], ['p', '部品'], ['c', '取り合い'], ['b', 'チェーン・軸'], ['a', '車輪・レール'], ['report', '計算書'], ['help', '使い方']];
const GROUPS = { b: CHAIN_GROUPS, a: WHEEL_GROUPS };
const $ = id => document.getElementById(id);
const undo = createUndo();
let list = [], cur = '', tab = 'home', status = '', shown = 0, timer = 0, saving = 0, canStore = true;
const face = { b: 0, a: 0 };   // 見ている図（0＝チェーン・走行部、1＝軸）
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kudobu-kentou') : null;

// ── 保存（このブラウザの中） ──
async function load() {
  const o = await loadStore();
  list = (Array.isArray(o?.projects) ? o.projects : []).map(normalize); cur = list.some(p => p.id === o?.cur) ? o.cur : list[0]?.id || '';
}
async function flush() {
  clearTimeout(timer); timer = 0;
  if (!canStore) return;   // 前の中身を読めていないときは、上書きしない
  saving++;
  try { await saveStore(JSON.parse(JSON.stringify({ cur, projects: list }))); status = `保存済み ${new Date().toTimeString().slice(0, 5)}`; channel?.postMessage('saved'); }
  catch { status = '保存できていません'; toast('ブラウザの中に保存できませんでした。「保存」でファイルにしてください。', 'err'); }
  saving--;
  const s = $('status'); if (s) s.textContent = status;
}
const project = () => list.find(p => p.id === cur);
// 値を変えたあとに呼ぶ。計算の結果・印・元に戻すを、合わせる
// 新しい案件は「部品」だけで始める。ほかの機能は、値を入れたときに加わる
const fresh = () => { const p = newProject(); for (const k of Object.keys(p.use)) p.use[k] = k === 'p'; return p; };
function changed(solo) {
  const p = project();
  if (p?.use[tab] === false) { p.use[tab] = true; $('view').querySelector('.offbar')?.remove(); }
  undo.note(project(), Date.now(), solo);
  clearTimeout(timer); timer = setTimeout(flush, 400);
  marks(); hist();
}
function select(id) { cur = id; flush(); renderAll(); }
function addProject(p) { while (list.some(x => x.id === p.id)) p.id = newId(); list.push(p); select(p.id); }

// ── 上の帯（銘板・案件・保存）と、機能の切り替え ──
function renderTop() {
  const p = project();
  clear($('top')).append(h('div', { class: 'brand' }, icon('gear', 'logo'), h('span', {}, '駆動部検討ツール', h('small', {}, 'Ver__VER__'))),
    h('div', { class: 'now' }, h('b', { id: 'siteName' }, p ? labelOf(p) : '案件はまだありません'), list.length > 1 ? h('label', { class: 'swap' }, '切り替え', h('select', { id: 'swap', 'aria-label': '案件を切り替える', onchange: e => select(e.target.value) }, list.map(x => h('option', { value: x.id, selected: x.id === cur }, labelOf(x))))) : null),
    h('span', { id: 'status', role: 'status' }, p ? status : ''),
    h('div', { class: 'acts' }, h('button', { id: 'undoBtn', 'aria-label': '元に戻す', title: '元に戻す（Ctrl+Z）', onclick: () => step('undo') }, icon('undo')), h('button', { id: 'redoBtn', 'aria-label': 'やり直す', title: 'やり直す（Ctrl+Y）', onclick: () => step('redo') }, icon('redo')),
      h('details', { id: 'menu' }, h('summary', { id: 'menuBtn' }, '案件'), h('div', { class: 'pop', onclick: e => { if (e.target.closest('button')) $('menu').open = false; } }, h('button', { 'data-act': 'newSite', onclick: () => addProject(fresh()) }, '新しい案件'), h('button', { 'data-act': 'open', onclick: openFile }, 'ファイルを開く'),
        h('button', { 'data-act': 'saveAll', disabled: !p, onclick: () => save(list, `駆動部検討_全案件_${fmtDate(today())}`) }, '全案件を保存'), h('button', { 'data-act': 'sample', onclick: () => addProject(sample()) }, 'サンプルを見る'), h('button', { class: 'danger', 'data-act': 'del', disabled: !p, onclick: remove }, '案件を削除'))),
      h('button', { class: 'primary', id: 'saveBtn', disabled: !p, title: '案件のファイルを保存（Ctrl+S）', onclick: () => save([project()], `駆動部検討_${labelOf(p)}_${fmtDate(today())}`) }, '保存')));
  clear($('tabs')).append(...TABS.map(([k, t]) => h('button', { role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', class: k === tab ? 'on' : '', 'data-tab': k, onclick: () => go(k) }, t, h('span', { class: 'mark', hidden: true }))));
  marks(); hist();
}
// 機能ごとのランプ：いちばん重い判定の色と、件数
function marks() {
  const p = project();
  for (const [k] of TOOLS) {
    const el = document.querySelector(`#tabs [data-tab=${k}] .mark`), n = p?.use[k] ? count(checksOf(p, k)) : { all: 0 }, bad = n.ng + n.err, st = bad ? 'ng' : n.none ? 'none' : n.warn ? 'warn' : 'ok';
    el.hidden = !n.all; el.className = `mark lamp l-${st}`; el.textContent = bad || n.none || n.warn || ''; el.title = bad ? `NG・要改造・入力の誤り ${bad} 件` : n.none ? `未確認 ${n.none} 件` : n.warn ? `注意 ${n.warn} 件` : 'すべて OK';
  }
}
function hist() { if ($('undoBtn')) { $('undoBtn').disabled = !undo.canUndo(cur); $('redoBtn').disabled = !undo.canRedo(cur); } }
function step(dir) {
  const next = undo[dir](cur);
  if (!next) return;
  list[list.findIndex(p => p.id === cur)] = next;
  flush(); renderTop(); redraw();
}
function go(k) {
  tab = k;
  renderTop(); renderView(); run();
  document.querySelector('#tabs .on').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('view').scrollTop = 0;
}
// 画面を開いたときだけ、チェーンを少し送る（入力の途中の描き直しでは、動かさない）
function run() { for (const el of document.querySelectorAll('.dwg.run')) el.classList.add('go'); }

// ── ファイル ──
// なぞりの元の画像も、同じファイルに入れる
async function save(projects, name) {
  flush();
  const images = {}; let lost = 0;
  for (const id of imageIds(projects)) { const t = await imageText(id).catch(() => null); if (t) images[id] = t; else lost++; }
  download(`${name.replace(/[\\/:*?"<>|\r\n\t]/g, '_')}.json`, fileText(projects, images));
  toast(lost ? `ファイルに保存しました。なぞりの元の画像 ${lost} 枚は、見つからないので入っていません。` : 'ファイルに保存しました。', lost ? 'err' : '');
}
async function openFile() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  try {
    const text = await f.text(), got = parseFile(text);
    for (const [id, t] of Object.entries(parseImages(text))) await keepImage(id, t);
    for (const p of got) { if (list.some(x => x.id === p.id)) p.id = newId(); list.push(p); }
    select(got[0].id); toast(`${got.length} 件の案件を読み込みました。`);
  } catch (e) { toast(e.message, 'err'); }
}
function remove() {
  const p = project();
  dialog({ title: '案件を削除', body: h('p', { class: 'msg' }, `「${labelOf(p)}」を、このブラウザから削除します。\n要るときは、先に「保存」でファイルにしてください。`), buttons: [{ label: 'やめる' }, { label: '削除する', danger: true, onClick: () => {
    const i = list.indexOf(p); list.splice(i, 1); select(list[Math.min(i, list.length - 1)]?.id || '');
    toast('案件を削除しました。', '', { label: '元に戻す', onClick: () => { list.splice(i, 0, p); select(p.id); } });
  } }] });
}

// ── 各画面 ──
const lamp = (st, fit) => h('span', { class: `lamp l-${st}` }, fit && st === 'ng' ? '要改造' : ST[st]);
const lamps = (n, fit) => ['err', 'ng', 'warn', 'none', 'ok'].filter(k => n[k]).map(k => h('span', { class: `lamp l-${k}` }, `${fit && k === 'ng' ? '要改造' : ST[k]} ${n[k]}`));
// 図面の枠。sheets：[名前, 描く関数]。寸法を押すと、その入力欄へ移る
const drawingOf = (p, k) => k === 'p' ? [['部品', () => partDrawing(currentPart(p) || newPart('shaft'))]] : k === 'c' ? [['取り合い', () => fitDrawing(p.c, p.c.cands[Math.min(shown, p.c.cands.length - 1)])]] : k === 'b' ? [['チェーン', () => chainDrawing(p.b, checksOf(p, 'b'))], ['軸', () => shaftDrawing(p.b, checksOf(p, 'b'), 'b')]] : [['走行部', () => craneDrawing(p.a, checksOf(p, 'a'))], ['車軸', () => shaftDrawing(p.a, checksOf(p, 'a'), 'a')]];
function pickDim(e) {
  const g = e.target.closest?.('[data-f]');
  if (!g || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  const el = document.querySelector(`#view [data-k="${g.dataset.f}"]`);
  el?.scrollIntoView({ block: 'center', behavior: 'auto' }); el?.focus({ preventScroll: true }); el?.select?.();
}

function welcome() {
  return h('section', { class: 'welcome' }, h('div', {}, h('h1', {}, '写して、直して、確かめる。'), h('p', {}, '既設の部品や駆動部を、採寸・写真・DXF から写し取り、変える所を並べて比べ、強さを計算します。結果は社内検討用の計算書になります。分からない値は空けたままで進められ、現地で測る項目の一覧になります。'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'start', onclick: () => addProject(fresh()) }, '新しい案件を作る'), h('button', { 'data-act': 'startSample', onclick: () => addProject(sample()) }, 'サンプルを見る'), h('button', { 'data-act': 'startOpen', onclick: openFile }, 'ファイルを開く'))),
    h('div', { class: 'sheet', 'aria-hidden': 'true', inert: true, html: partDrawing(sample().p[0]) }));
}

const PLATE = [['客先', p => p.info.customer], ['設備', p => p.info.machine], ['部位', p => p.info.part], ['作成日', p => fmtDate(p.info.date)]];
function homeView(p) {
  const { tools, total } = summarize(p), need = measureList(p), n = Object.values(need).flat().length;
  const stat = (st, t, v) => h('li', { class: `l-${st}${v ? '' : ' off'}`, 'data-st': st }, h('span', { class: 'bulb' }), h('span', {}, t), h('b', {}, v));
  return h('div', { class: 'home' },
    h('section', { class: 'plate' }, h('i', { class: 'rv' }), h('i', { class: 'rv' }), h('i', { class: 'rv' }), h('i', { class: 'rv' }), h('h1', {}, labelOf(p)), h('dl', {}, PLATE.map(([t, f], i) => h('div', {}, h('dt', {}, t), h('dd', { 'data-plate': i }, f(p) || '—'))))),
    h('ul', { class: 'tower', 'aria-label': '判定の件数' }, stat('ng', 'NG・要改造', total.ng + total.err), stat('warn', '注意', total.warn), stat('none', '未確認', total.none), stat('ok', 'OK', total.ok)),
    h('div', { class: 'units' }, tools.map(t => h('section', { class: `unit${t.on ? '' : ' unused'}` }, h('button', { class: 'open', 'data-go': t.k, onclick: () => go(t.k) }, h('span', { class: 'sheet', 'aria-hidden': 'true', inert: true, html: drawingOf(p, t.k)[0][1]() }), h('span', { class: 'ut' }, t.label)),
      h('div', { class: 'uf' }, h('span', { class: 'lamps' }, t.on ? lamps(t.n, t.k === 'c') : '計算書に出しません'), h('label', { class: 'use' }, h('input', { type: 'checkbox', checked: t.on, 'data-use': t.k, 'aria-label': `${t.label}を使う`, onchange: e => { p.use[t.k] = e.target.checked; changed(true); redraw(); } }), '使う'))))),
    h('section', { class: 'panel', id: 'homeNeed' }, h('h2', {}, `確かめる項目　${n}件`, n ? h('button', { 'data-act': 'copy', onclick: copyNeed }, 'コピー') : null), n ? Object.entries(need).filter(([, l]) => l.length).map(([w, l]) => [h('h3', {}, `${WHO[w]}　${l.length}件`), h('ul', { class: 'need' }, l.map(x => h('li', {}, h('span', {}, x.label), h('small', {}, x.tool))))])
      : h('p', { class: 'empty' }, total.all ? '空いている欄はありません。' : '上の「使う」で、調べることを選んでください。')),
    h('section', { class: 'panel', id: 'homeInfo' }, h('h2', {}, '案件の情報'), h('div', { class: 'spec one' }, INFO_FIELDS.map(f => h('label', { class: 'row txt' }, h('span', { class: 'lb' }, f.label),
      control({ ...f, text: true }, p.info[f.k], v => { p.info[f.k] = v; changed(); $('siteName').textContent = labelOf(p); heroText(p); const o = $('swap')?.selectedOptions[0]; if (o) o.textContent = labelOf(p); }, { 'data-k': `info.${f.k}` }))))));
}
function heroText(p) {
  document.querySelector('.plate h1').textContent = labelOf(p);
  PLATE.forEach(([, f], i) => { document.querySelector(`[data-plate="${i}"]`).textContent = f(p) || '—'; });
}
async function copyNeed() {
  try { await navigator.clipboard.writeText(`${labelOf(project())}　確かめる項目\n\n${measureText(project())}`); toast('コピーしました。メールやメモに貼り付けられます。'); }
  catch { toast('コピーできませんでした。計算書の「確かめる項目」を使ってください。', 'err'); }
}

const unused = (p, k) => p.use[k] ? null : h('div', { class: 'bar offbar' }, h('span', {}, 'この機能は、まだ計算書に出しません。値を入れると加わります。'), h('button', { onclick: () => { p.use[k] = true; changed(true); redraw(); } }, '使う'));

// 使用率：許容に対して、どこまで使っているか。目盛りの 100% が限度
function gauge(r) {
  if (r.st === 'none' || r.st === 'err' || r.limit == null || !(r.limit > 0) || !(r.value > 0)) return null;
  const u = Math.round((r.op === '<=' ? r.value / r.limit : r.limit / r.value) * 100);
  return h('span', { class: `gauge l-${r.st}`, title: `許容に対して ${u}%` }, h('i', { style: `width:${Math.min(u, 125) / 1.25}%` }), h('small', {}, u > 999 ? '999%超' : `${u}%`));
}
function checkItem(r) {
  const why = whyText(r), more = [r.formula, r.sub, r.note].filter(Boolean);
  return h('li', { 'data-id': r.id }, h('details', {}, h('summary', {}, h('span', { class: `lamp l-${r.st}` }, ST[r.st]), h('span', { class: 'nm' }, r.name, why ? h('small', { class: r.st }, why) : null), h('span', { class: 'vl' }, fmt(r.value, r.unit), r.limit != null ? h('small', {}, limitText(r)) : null, r.old !== undefined ? h('small', { class: 'was' }, `既設 ${fmt(r.old, r.unit)}`) : null), gauge(r) || h('span', { class: 'gauge none' })),
    h('div', { class: 'more' }, more.length ? more.map(t => h('p', {}, t)) : h('p', {}, 'ほかの計算に使う値です。'))));
}
// 判定の一覧。開いていた行と、見ていた所を保つ
function meters(result, rows) {
  const open = new Set([...result.querySelectorAll('li:has(details[open])')].map(x => x.dataset.id)), at = result.scrollTop;
  clear(result).append(h('div', { class: 'lamps' }, lamps(count(rows))), ...[...new Set(rows.map(r => r.group))].map(g => h('section', {}, h('h3', {}, g), h('ul', { class: 'ck' }, rows.filter(r => r.group === g).map(checkItem)))));
  for (const li of result.querySelectorAll('li')) if (open.has(li.dataset.id)) li.querySelector('details').open = true;
  result.scrollTop = at;
}
// 左に図と計器、右に入力。入力している欄に合わせて、図が替わる
const AXLE = new Set(SHAFT_GROUPS.flatMap(g => g.fields).map(f => f.k));
function workView(p, k) {
  const o = p[k], sheets = drawingOf(p, k), paper = h('div', { class: 'sheet', onclick: pickDim, onkeydown: pickDim }), result = h('div', { class: 'meters', 'aria-label': '判定' }), autos = [], inputs = [], provs = [];
  const sw = h('div', { class: 'sw', role: 'group', 'aria-label': '図の切り替え' }, sheets.map(([t], i) => h('button', { onclick: () => { face[k] = i; draw(); run(); } }, t)));
  const draw = () => { paper.innerHTML = sheets[face[k]][1](); [...sw.children].forEach((b, i) => b.setAttribute('aria-pressed', i === face[k] ? 'true' : 'false')); };
  const update = () => {
    meters(result, checksOf(p, k)); draw();
    for (const [el, f] of autos) el.placeholder = f.auto(o) ? `標準 ${f.auto(o)}` : '';
    for (const [el, f] of provs) el.hidden = !isProv(f, o);
    for (const [el, f] of inputs) { const v = o[f.k], b = isBlank(v); el.classList.toggle('blank', b && !f.opt); el.classList.toggle('bad', !b && !(Number.isFinite(v) && (f.zero ? v >= 0 : v > 0))); }
  };
  const fld = f => {
    const sel = f.type === 'select', el = control(f, o[f.k], v => { o[f.k] = v; changed(sel); if (sel) redraw(); else update(); }, { 'data-k': `${k}.${f.k}` });
    el.addEventListener('focus', () => { const i = AXLE.has(f.k) ? 1 : 0; if (face[k] !== i) { face[k] = i; draw(); } });
    if (f.auto) autos.push([el, f]);
    if (!sel) inputs.push([el, f]);
    const pv = f.prov ? h('span', { class: 'prov', title: '社内の基準・メーカーの資料で確かめて、直してください' }, '仮値') : null;
    if (pv) provs.push([pv, f]);
    return h('label', { class: `row${sel ? ' sel' : ''}` }, h('span', { class: 'lb' }, f.label, pv, f.hint ? h('small', {}, f.hint) : null), h('span', { class: 'in' }, el, f.unit ? h('span', { class: 'u' }, f.unit) : null));
  };
  const cards = GROUPS[k].map((g, i) => [g, i + 1]).filter(([g]) => !g.show || g.show(o)).map(([g, no]) => h('section', { class: 'panel' }, h('h2', {}, h('span', { class: 'bal', 'aria-hidden': 'true' }, no), g.title), h('div', { class: 'spec' }, g.fields.filter(f => !f.show || f.show(o)).map(fld))));
  update();
  return [unused(p, k), h('div', { class: 'work' }, h('div', { class: 'mon' }, h('div', { class: 'fig' }, sw, paper, h('p', { class: 'figcap' }, '図の寸法を押すと、その欄に移ります')), result), h('div', { class: 'entry' }, cards))];
}

function fitView(p) {
  const c = p.c, items = itemsFor(c.mount), cells = new Map(), sum = h('div', { class: 'sw', role: 'group', 'aria-label': '図に重ねる候補' }), paper = h('div', { class: 'sheet', onclick: pickDim, onkeydown: pickDim });
  const update = () => {
    const all = fitChecks(c);
    shown = Math.min(shown, c.cands.length - 1);
    clear(sum).append(...all.map((x, i) => h('button', { 'aria-pressed': i === shown ? 'true' : 'false', onclick: () => { shown = i; update(); } }, x.name, h('span', { class: 'lamps' }, lamps(count(x.rows), true)))));
    paper.innerHTML = drawingOf(p, 'c')[0][1]();
    for (const el of cells.values()) { clear(el.st); clear(el.why); }
    all.forEach((x, i) => { for (const r of x.rows) { const el = cells.get(r.id); if (el) { el.st.append(lamp(r.st, true)); el.why.append([r.note, whyText(r)].filter(Boolean).join('　')); } } });
  };
  const cell = id => { const x = { st: h('span', { class: 'st' }), why: h('div', { class: 'why' }) }; cells.set(id, x); return x; };
  const put = (obj, key, re, i) => v => { obj[key] = v; if (i != null) shown = i; changed(re); if (re) redraw(); else update(); };
  const defOf = (it, who) => ({ ...it, label: `${it.label}（${who}）`, type: it.opts ? 'select' : '' });
  const head = h('tr', {}, h('th', {}, '項目'), h('th', { class: 'od' }, '既設', control({ label: '既設の取付方式', type: 'select', opts: MOUNTS }, c.mount, put(c, 'mount', true), { 'data-k': 'c.mount' })), h('th', { class: 'od' }, '空き', h('small', {}, '外側に使える寸法')),
    c.cands.map((x, i) => { const m = cell(`c.mount.${i}`); return h('th', { class: 'cd' }, h('div', { class: 'ch' }, `候補${i + 1}`, c.cands.length > 1 ? h('button', { class: 'danger', 'data-act': `delCand${i}`, onclick: () => { c.cands.splice(i, 1); changed(true); redraw(); } }, '消す') : null),
      control({ label: `候補${i + 1}の名前`, text: true }, x.name, put(x, 'name', false, i), { placeholder: 'メーカー・型番', 'data-k': `c.name.${i}` }), control({ label: `候補${i + 1}の取付方式`, type: 'select', opts: MOUNTS }, x.mount, put(x, 'mount', true, i), { 'data-k': `c.cmount.${i}` }), m.st, m.why); }));
  const body = []; let grp = '';
  for (const it of items) {
    if (it.grp !== grp) { grp = it.grp; body.push(h('tr', { class: 'g' }, h('th', { colspan: 3 + c.cands.length }, grp))); }
    body.push(h('tr', {}, h('th', { scope: 'row' }, it.label, it.unit ? h('small', {}, it.unit) : null), h('td', {}, control(defOf(it, '既設'), c.old[it.k], put(c.old, it.k), { 'data-k': `c.old.${it.k}` })),
      h('td', {}, it.rule === 'max' ? control(defOf(it, '空き'), c.room[it.k], put(c.room, it.k), { 'data-k': `c.room.${it.k}` }) : null),
      c.cands.map((x, i) => { const e = cell(`c.${it.k}.${i}`); return h('td', {}, h('div', { class: 'cc' }, control(defOf(it, candName(x, i)), x.v[it.k], put(x.v, it.k, false, i), { 'data-k': `c.${i}.${it.k}` }), e.st), e.why); })));
  }
  update();
  return [unused(p, 'c'), h('div', { class: 'fitwork' }, h('div', { class: 'fig' }, sum, paper, h('p', { class: 'figcap' }, h('span', { class: 'k-old' }, '既設'), h('span', { class: 'k-new' }, '選んだ候補'), '軸の中心を合わせて重ねています')),
    h('section', { class: 'panel' }, h('h2', {}, '寸法の比較', h('button', { 'data-act': 'addCand', disabled: c.cands.length >= MAX_CANDS, onclick: () => { c.cands.push(normalize({ c: { cands: [newCand('')] } }).c.cands[0]); c.cands.at(-1).mount = c.mount; shown = c.cands.length - 1; changed(true); redraw(); } }, '候補を足す')),
      h('div', { class: 'scroll' }, h('table', { class: 'fit' }, h('thead', {}, head), h('tbody', {}, body))), h('p', { class: 'cap' }, 'モータの能力（トルク・張力・速さ）の比較は「モーター概算ツール」を使ってください。')))];
}

function reportView(p) {
  const html = reportHtml(p, partDrawing);
  return [h('div', { class: 'bar' }, h('span', { class: 'cap' }, '社内検討用です。印刷の画面で「PDF に保存」を選ぶと、PDF になります。'), h('span', { class: 'spacer' }), h('button', { class: 'primary', 'data-act': 'print', onclick: () => printHtml(html, `駆動部検討計算書_${labelOf(p)}_${fmtDate(p.info.date || today())}`) }, '印刷・PDF')), h('div', { class: 'paperwrap' }, h('div', { class: 'paper', html }))];
}

function renderView() {
  const p = project(), v = clear($('view'));
  if (p) undo.open(p);
  const body = tab === 'help' ? helpView() : !p ? welcome() : tab === 'home' ? homeView(p) : tab === 'p' ? partView(p, { changed, redraw, unused, meters, lamps, pickDim }) : tab === 'c' ? fitView(p) : tab === 'report' ? reportView(p) : workView(p, tab);
  v.append(...[body].flat().filter(Boolean));
}
// 入力の途中の描き直し：見ていた所と、入力していた欄を保つ
function redraw() {
  const v = $('view'), at = v.scrollTop, sx = v.querySelector('.scroll')?.scrollLeft || 0, k = document.activeElement?.dataset?.k || '', u = document.activeElement?.dataset?.use || '';
  renderView();
  v.scrollTop = at;
  if (sx) v.querySelector('.scroll').scrollLeft = sx;
  (k ? v.querySelector(`[data-k="${k}"]`) : u ? v.querySelector(`[data-use="${u}"]`) : null)?.focus({ preventScroll: true });
  const f = document.activeElement; if (k && f?.type === 'text') f.setSelectionRange(f.value.length, f.value.length);
}
function renderAll() { renderTop(); renderView(); run(); }

async function start() {
document.head.append(h('style', {}, PRINT_CSS));
try { await load(); } catch { canStore = false; status = 'ブラウザに保存できません'; toast('このブラウザには保存できない設定です。作ったものは「保存」でファイルにしてください。', 'err'); }
renderAll();
if (canStore) sweepImages(imageIds(list)).catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.hidden && timer) flush(); });
addEventListener('beforeunload', e => { if (timer) flush(); if (saving || (!canStore && list.length)) { e.preventDefault(); e.returnValue = ''; } });   // 保存が終わっていなければ、引き止める
// 別のタブで変えたら、新しいほうに合わせる（古い内容で上書きしないため）
channel?.addEventListener('message', async () => {
  clearTimeout(timer); timer = 0;
  const keep = cur; await load(); if (list.some(p => p.id === keep)) cur = keep;
  for (const p of list) undo.forget(p.id);
  renderTop(); redraw(); toast('別のタブで変えた内容に、合わせました。');
});
// 案件のメニューは、外を押すか Esc で閉じる
addEventListener('pointerdown', e => { const m = $('menu'); if (m?.open && !m.contains(e.target)) m.open = false; });
addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('menu')?.open) { $('menu').open = false; $('menuBtn').focus(); }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.modal')) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); $('saveBtn').click(); } else if (k === 'z' || k === 'y') { e.preventDefault(); step(k === 'y' || e.shiftKey ? 'redo' : 'undo'); }
});
}
start();
