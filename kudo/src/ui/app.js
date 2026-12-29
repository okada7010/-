// 画面の組み立て：左のメニュー・上の帯・各画面。計算は core に任せる
import { ST, fmt, isBlank, isProv } from '../core/calc.js';
import { CHAIN_GROUPS } from '../core/chain.js';
import { WHEEL_GROUPS } from '../core/wheel.js';
import { MOUNTS, candName, fitChecks, itemsFor, newCand } from '../core/fit.js';
import { INFO_FIELDS, MAX_CANDS, TOOLS, fileText, fmtDate, labelOf, newId, newProject, normalize, parseFile, sample, today } from '../core/model.js';
import { WHO, checksOf, count, measureList, measureText, summarize } from '../core/summary.js';
import { PRINT_CSS, limitText, reportHtml, whyText } from '../core/report.js';
import { createUndo } from '../core/undo.js';
import { clear, control, dialog, download, h, pickFile, printHtml, toast } from './ui.js';
import { icon } from './icons.js';
import { enter, slidePill } from './motion.js';
import { loadStore, saveStore } from './db.js';
import { helpView } from './help.js';

const FOLD = 'kudobu-kentou-fold';
const TABS = [['home', 'ホーム', 'home'], ['c', '取り合い', 'c'], ['b', 'チェーン・軸', 'b'], ['a', '車輪・レール', 'a'], ['report', '計算書', 'daily'], ['help', '使い方', 'help']];
const GROUPS = { b: CHAIN_GROUPS, a: WHEEL_GROUPS };
const $ = id => document.getElementById(id);
const undo = createUndo();
let list = [], cur = '', tab = 'home', status = '', menuOpen = false, folded = false, timer = 0, saving = 0, canStore = true;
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
function changed(solo) {
  undo.note(project(), Date.now(), solo);
  clearTimeout(timer); timer = setTimeout(flush, 400);
  marks(); hist();
}
function select(id) { cur = id; flush(); renderAll(); }
function addProject(p) { while (list.some(x => x.id === p.id)) p.id = newId(); list.push(p); select(p.id); }

// ── 左のメニュー・上の帯 ──
function renderSide() {
  const p = project(), side = clear($('sideHead')), label = folded ? 'メニューを広げる' : 'メニューをたたむ';
  document.body.classList.toggle('menu', menuOpen); document.body.classList.toggle('fold', folded);
  side.append(h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, '駆'), h('span', { class: 'bn' }, '駆動部検討ツール ', h('small', {}, 'Ver__VER__')),
    h('button', { id: 'foldBtn', 'aria-label': label, title: label, onclick: () => { folded = !folded; try { localStorage.setItem(FOLD, folded ? '1' : ''); } catch { /* 覚えられないだけ */ } renderSide(); } }, icon('menu'))));
  side.append(h('div', { class: 'site-now' }, h('span', { class: 'cap' }, 'いまの案件'), h('b', { id: 'siteName' }, p ? labelOf(p) : '（まだありません）'),
    h('div', { class: 'pick' }, list.length > 1 ? h('label', { class: 'swap' }, h('span', {}, '案件を切り替える'), h('select', { id: 'swap', 'aria-label': '案件を切り替える', onchange: e => select(e.target.value) }, list.map(x => h('option', { value: x.id, selected: x.id === cur }, labelOf(x))))) : null,
      h('button', { 'data-act': 'newSite', onclick: () => addProject(newProject()) }, '＋ 新しい案件'))));
  clear($('tabs')).append(...TABS.map(([k, t, ic]) => h('button', { role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', class: k === tab ? 'on' : '', 'data-tab': k, title: folded ? t : null, onclick: () => go(k) }, icon(ic), h('span', { class: 'tl' }, t), h('span', { class: 'mark', hidden: true }))));
  clear($('sideFoot')).append(h('button', { 'data-act': 'open', onclick: openFile }, '開く'), h('button', { 'data-act': 'saveAll', disabled: !p, onclick: () => save(list, `駆動部検討_全案件_${fmtDate(today())}`) }, '全案件を保存'),
    h('button', { 'data-act': 'sample', onclick: () => addProject(sample()) }, 'サンプル'), h('button', { class: 'danger', 'data-act': 'del', disabled: !p, onclick: remove }, '案件を削除'));
  marks();
}
function marks() {
  const p = project();
  for (const [k] of TOOLS) {
    const el = document.querySelector(`#tabs [data-tab=${k}] .mark`), n = p?.use[k] ? count(checksOf(p, k)) : { ng: 0, err: 0, none: 0 }, bad = n.ng + n.err;
    el.hidden = !bad && !n.none; el.className = `mark ${bad ? 'm-bad' : 'm-now'}`; el.textContent = bad || n.none; el.title = bad ? `NG・要改造・入力の誤り ${bad} 件` : `未確認 ${n.none} 件`;
  }
}
function renderTop() {
  const p = project();
  clear($('top')).append(h('h1', {}, TABS.find(t => t[0] === tab)[1]), h('span', { id: 'status', class: 'cap', role: 'status' }, p ? status : ''),
    h('button', { id: 'undoBtn', 'aria-label': '元に戻す', title: '元に戻す（Ctrl+Z）', onclick: () => step('undo') }, icon('undo')), h('button', { id: 'redoBtn', 'aria-label': 'やり直す', title: 'やり直す（Ctrl+Y）', onclick: () => step('redo') }, icon('redo')),
    h('button', { class: 'primary', id: 'saveBtn', disabled: !p, title: '案件のファイルを保存（Ctrl+S）', onclick: () => save([project()], `駆動部検討_${labelOf(p)}_${fmtDate(today())}`) }, '保存'),
    h('button', { id: 'menuBtn', 'aria-expanded': menuOpen ? 'true' : 'false', 'aria-controls': 'side', onclick: () => { menuOpen = !menuOpen; renderSide(); renderTop(); $('menuBtn').focus(); } }, icon('menu'), h('span', {}, 'メニュー')));
  hist();
}
function hist() { if ($('undoBtn')) { $('undoBtn').disabled = !undo.canUndo(cur); $('redoBtn').disabled = !undo.canRedo(cur); } }
function step(dir) {
  const next = undo[dir](cur);
  if (!next) return;
  list[list.findIndex(p => p.id === cur)] = next;
  flush(); renderSide(); redraw(); hist();
}
function go(k) {
  const from = document.querySelector('#tabs .on')?.getBoundingClientRect();
  tab = k; menuOpen = false;
  renderSide(); renderTop(); renderView();
  slidePill(from, document.querySelector('#tabs .on'));
  document.querySelector('#tabs .on').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('view').scrollTop = 0; enter($('view'));
}

// ── ファイル ──
function save(projects, name) { flush(); download(`${name.replace(/[\\/:*?"<>|\r\n\t]/g, '_')}.json`, fileText(projects)); toast('ファイルに保存しました。'); }
async function openFile() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  try {
    const got = parseFile(await f.text());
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
const tag = (st, fit) => h('span', { class: `tag t-${st}` }, fit && st === 'ng' ? '要改造' : ST[st]);
const tags = (n, fit) => n.all ? ['err', 'ng', 'warn', 'none', 'ok'].filter(k => n[k]).map(k => h('span', { class: `tag t-${k}` }, `${fit && k === 'ng' ? '要改造' : ST[k]} ${n[k]}`)) : [];

function welcome() {
  return h('section', { class: 'welcome' }, h('h2', {}, 'はじめに'), h('p', {}, '駆動部を更新するときの「付くか・もつか」を調べて、社内検討用の計算書にまとめるツールです。分からない値は、空けたままで進められます。空欄は、現地で測る項目の一覧になります。'),
    h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'start', onclick: () => addProject(newProject()) }, '新しい案件を作る'), h('button', { 'data-act': 'startSample', onclick: () => addProject(sample()) }, 'サンプルを見る'), h('button', { onclick: openFile }, 'ファイルを開く')));
}

function homeView(p) {
  const { tools, total } = summarize(p), need = measureList(p), n = Object.values(need).flat().length;
  const stat = (t, v, cls, sub) => h('div', { class: `hstat ${v && cls || ''}` }, h('span', {}, t), h('b', {}, `${v}件`), sub ? h('small', {}, sub) : null);
  return h('div', { class: 'home' },
    h('section', { class: 'hero' }, h('div', { class: 'hero-top' }, h('div', { class: 'hero-name' }, h('p', { class: 'kyaku' }, p.info.customer || '客先名は未入力'), h('h2', {}, labelOf(p)), h('p', { class: 'where' }, [p.info.machine, p.info.part].filter(Boolean).join('　') || '設備は未入力'))),
      h('div', { class: 'hstats' }, stat('NG・要改造', total.ng, 'bad'), stat('未確認', total.none + total.err, 'wait', total.err ? `うち入力の誤り ${total.err}件` : ''), stat('注意', total.warn), stat('OK', total.ok))),
    h('div', { class: 'home-grid' },
      h('div', { class: 'col' }, h('section', { class: 'card', id: 'homeTools' }, h('h3', {}, '調べること'), h('ul', { class: 'rows' }, tools.map(t => h('li', { class: 'toolrow' },
        h('button', { class: 'rowbtn', 'data-go': t.k, onclick: () => go(t.k) }, icon(t.k), h('span', { class: 'tx' }, t.label, h('small', {}, { c: '既設と新しい品の寸法を比べる', b: 'チェーンの安全率・伸び、軸・キー・軸受', a: '輪重・空滑り・面圧・車軸・ガイドローラー' }[t.k])), h('span', { class: 'tags' }, t.on ? tags(t.n, t.k === 'c') : h('span', { class: 'cap' }, '使わない')), icon('go', 'go')),
        h('label', { class: 'use' }, h('input', { type: 'checkbox', checked: t.on, 'data-use': t.k, 'aria-label': `${t.label}を使う`, onchange: e => { p.use[t.k] = e.target.checked; changed(true); redraw(); } }), '使う'))))),
      h('section', { class: 'card', id: 'homeInfo' }, h('h3', {}, '案件の情報'), h('div', { class: 'form' }, INFO_FIELDS.map(f => h('label', { class: `fld${f.type === 'area' ? ' wide' : ''}` }, h('span', { class: 'cap' }, f.label),
        control({ ...f, text: true }, p.info[f.k], v => { p.info[f.k] = v; changed(); $('siteName').textContent = labelOf(p); heroText(p); const o = $('swap')?.selectedOptions[0]; if (o) o.textContent = labelOf(p); }, { 'data-k': `info.${f.k}` })))))),
      h('div', { class: 'col' }, h('section', { class: 'card', id: 'homeNeed' }, h('h3', {}, `確かめる項目（${n}件）`), n ? [h('div', { class: 'bar' }, h('span', { class: 'cap' }, '空いている欄を、確かめ方ごとに集めています'), h('span', { class: 'spacer' }), h('button', { 'data-act': 'copy', onclick: copyNeed }, 'コピー')),
        Object.entries(need).filter(([, l]) => l.length).map(([w, l]) => [h('p', { class: 'need-h' }, WHO[w], h('span', { class: 'cap' }, `${l.length}件`)), h('ul', { class: 'need' }, l.map(x => h('li', {}, h('span', { class: 'cap' }, x.tool), h('span', {}, x.label))))])]
        : h('p', { class: 'empty' }, total.all ? '空いている欄はありません。' : '調べることが、1つも選ばれていません。')))));
}
function heroText(p) {
  const q = s => document.querySelector(`.hero ${s}`);
  q('h2').textContent = labelOf(p); q('.kyaku').textContent = p.info.customer || '客先名は未入力'; q('.where').textContent = [p.info.machine, p.info.part].filter(Boolean).join('　') || '設備は未入力';
}
async function copyNeed() {
  try { await navigator.clipboard.writeText(`${labelOf(project())}　確かめる項目\n\n${measureText(project())}`); toast('コピーしました。メールやメモに貼り付けられます。'); }
  catch { toast('コピーできませんでした。計算書の「確かめる項目」を使ってください。', 'err'); }
}

const unused = (p, k) => p.use[k] ? null : h('div', { class: 'bar' }, h('span', {}, 'この案件では「使わない」にしています。計算書にも出ません。'), h('button', { onclick: () => { p.use[k] = true; changed(true); redraw(); } }, '使う'));

function checkItem(r) {
  const why = whyText(r);
  return h('li', { 'data-id': r.id }, h('div', { class: 'ln' }, tag(r.st), h('span', { class: 'nm' }, r.name), h('span', { class: 'vl' }, fmt(r.value, r.unit))),
    r.limit != null ? h('p', { class: 'sm' }, `許容 ${limitText(r)}`) : null, why ? h('p', { class: `sm ${r.st === 'err' ? 'bad' : 'wait'}` }, why) : null, r.note ? h('p', { class: 'sm' }, r.note) : null,
    r.formula ? h('details', {}, h('summary', {}, '式と値'), h('div', {}, r.formula), r.sub ? h('div', {}, r.sub) : null) : null);
}
// 左に入力、右に判定（チェーン・軸、車輪・レール）
function workView(p, k) {
  const o = p[k], result = h('div', { class: 'result', 'aria-label': '判定' }), autos = [], inputs = [], provs = [];
  const update = () => {
    const rows = checksOf(p, k), open = new Set([...result.querySelectorAll('li:has(details[open])')].map(x => x.dataset.id)), at = result.scrollTop;
    clear(result).append(h('section', { class: 'card' }, h('h3', {}, '判定'), h('div', { class: 'tags' }, tags(count(rows)))), ...[...new Set(rows.map(r => r.group))].map(g => h('section', { class: 'card' }, h('h3', {}, g), h('ul', { class: 'ck' }, rows.filter(r => r.group === g).map(checkItem)))));
    for (const li of result.querySelectorAll('li')) if (open.has(li.dataset.id)) li.querySelector('details').open = true;
    result.scrollTop = at;
    for (const [el, f] of autos) el.placeholder = f.auto(o) ? `${f.auto(o)}（標準）` : '';
    for (const [el, f] of provs) el.hidden = !isProv(f, o);
    for (const [el, f] of inputs) { const v = o[f.k], b = isBlank(v); el.classList.toggle('blank', b && !f.opt); el.classList.toggle('bad', !b && !(Number.isFinite(v) && (f.zero ? v >= 0 : v > 0))); }
  };
  const fld = f => {
    const sel = f.type === 'select', el = control(f, o[f.k], v => { o[f.k] = v; changed(sel); if (sel) redraw(); else update(); }, { 'data-k': `${k}.${f.k}` });
    if (f.auto) autos.push([el, f]);
    if (!sel) inputs.push([el, f]);
    const pv = f.prov ? h('span', { class: 'prov', title: '社内の基準・メーカーの資料で確かめて、直してください' }, '仮値') : null;
    if (pv) provs.push([pv, f]);
    return h('label', { class: `fld${sel ? ' sel' : ''}` }, h('span', { class: 'lb' }, f.label, pv, f.unit ? h('span', { class: 'u' }, f.unit) : null), el, f.hint ? h('span', { class: 'hint' }, f.hint) : null);
  };
  const cards = GROUPS[k].filter(g => !g.show || g.show(o)).map(g => h('section', { class: 'card' }, h('h3', {}, g.title), h('div', { class: 'form' }, g.fields.filter(f => !f.show || f.show(o)).map(fld))));
  update();
  return [unused(p, k), h('div', { class: 'work' }, h('div', {}, cards), result)];
}

function fitView(p) {
  const c = p.c, items = itemsFor(c.mount), cells = new Map(), sum = h('div', { class: 'tags' });
  const update = () => {
    const all = fitChecks(c);
    clear(sum).append(...all.map(x => h('span', { class: 'tags' }, h('b', {}, `${x.name}：`), tags(count(x.rows), true))));
    for (const el of cells.values()) { clear(el.st); clear(el.why); }
    all.forEach((x, i) => { for (const r of x.rows) { const el = cells.get(r.id); if (el) { el.st.append(tag(r.st, true)); el.why.append([r.note, whyText(r)].filter(Boolean).join('　')); } } });
  };
  const cell = id => { const x = { st: h('span', {}), why: h('div', { class: 'why' }) }; cells.set(id, x); return x; };
  const put = (obj, key, re) => v => { obj[key] = v; changed(re); if (re) redraw(); else update(); };
  const defOf = (it, who) => ({ ...it, label: `${it.label}（${who}）`, type: it.opts ? 'select' : '' });
  const head = h('tr', {}, h('th', {}, '項目'), h('th', { class: 'od' }, h('div', { class: 'in' }, '既設', control({ label: '既設の取付方式', type: 'select', opts: MOUNTS }, c.mount, put(c, 'mount', true), { 'data-k': 'c.mount' }))), h('th', { class: 'od' }, '空き', h('div', { class: 'cap' }, '既設の外側に使える寸法')),
    c.cands.map((x, i) => { const m = cell(`c.mount.${i}`); return h('th', { class: 'cd' }, h('div', { class: 'in' }, h('span', {}, `候補${i + 1} `, c.cands.length > 1 ? h('button', { class: 'danger', 'data-act': `delCand${i}`, onclick: () => { c.cands.splice(i, 1); changed(true); redraw(); } }, 'この候補を消す') : null),
      control({ label: `候補${i + 1}の名前`, text: true }, x.name, put(x, 'name'), { placeholder: 'メーカー・型番', 'data-k': `c.name.${i}` }), control({ label: `候補${i + 1}の取付方式`, type: 'select', opts: MOUNTS }, x.mount, put(x, 'mount', true), { 'data-k': `c.cmount.${i}` }), h('span', {}, m.st), m.why)); }));
  const body = []; let grp = '';
  for (const it of items) {
    if (it.grp !== grp) { grp = it.grp; body.push(h('tr', { class: 'g' }, h('td', { colspan: 3 + c.cands.length }, grp))); }
    body.push(h('tr', {}, h('td', {}, it.label, it.unit ? h('div', { class: 'cap' }, it.unit) : null), h('td', {}, h('div', { class: 'in' }, control(defOf(it, '既設'), c.old[it.k], put(c.old, it.k), { 'data-k': `c.old.${it.k}` }))),
      h('td', {}, it.rule === 'max' ? h('div', { class: 'in' }, control(defOf(it, '空き'), c.room[it.k], put(c.room, it.k), { 'data-k': `c.room.${it.k}` })) : null),
      c.cands.map((x, i) => { const e = cell(`c.${it.k}.${i}`); return h('td', {}, h('div', { class: 'in' }, control(defOf(it, candName(x, i)), x.v[it.k], put(x.v, it.k), { 'data-k': `c.${i}.${it.k}` }), e.st), e.why); })));
  }
  update();
  return [unused(p, 'c'), h('section', { class: 'card' }, h('div', { class: 'sumbar' }, sum, h('span', { class: 'spacer' }), h('button', { 'data-act': 'addCand', disabled: c.cands.length >= MAX_CANDS, onclick: () => { c.cands.push(normalize({ c: { cands: [newCand('')] } }).c.cands[0]); c.cands.at(-1).mount = c.mount; changed(true); redraw(); } }, '＋ 候補を足す')),
    h('div', { class: 'scroll' }, h('table', { class: 'edit fit' }, h('thead', {}, head), h('tbody', {}, body)))),
  h('p', { class: 'cap' }, '既設の寸法は現地かメーカーの図面で、候補の寸法はメーカーの図面で確かめます。モータの能力（トルク・張力・速さ）の比較は「モーター概算ツール」を使ってください。')];
}

function reportView(p) {
  const html = reportHtml(p);
  return [h('div', { class: 'bar' }, h('span', { class: 'cap' }, '社内検討用です。印刷の画面で「PDF に保存」を選ぶと、PDF になります。'), h('span', { class: 'spacer' }), h('button', { class: 'primary', 'data-act': 'print', onclick: () => printHtml(html, `駆動部検討計算書_${labelOf(p)}_${fmtDate(p.info.date || today())}`) }, '印刷・PDF')), h('div', { class: 'paperwrap' }, h('div', { class: 'paper', html }))];
}

function renderView() {
  const p = project(), v = clear($('view'));
  if (p) undo.open(p);
  const body = tab === 'help' ? helpView() : !p ? welcome() : tab === 'home' ? homeView(p) : tab === 'c' ? fitView(p) : tab === 'report' ? reportView(p) : workView(p, tab);
  v.append(...[body].flat().filter(Boolean));
}
// 入力の途中の描き直し：見ていた所と、入力していた欄を保つ
function redraw() {
  const v = $('view'), at = v.scrollTop, sx = v.querySelector('.scroll')?.scrollLeft || 0, k = document.activeElement?.dataset?.k || '', u = document.activeElement?.dataset?.use || '';
  renderView();
  v.scrollTop = at;
  if (sx) v.querySelector('.scroll').scrollLeft = sx;
  (k ? v.querySelector(`[data-k="${k}"]`) : u ? v.querySelector(`[data-use="${u}"]`) : null)?.focus({ preventScroll: true });
}
function renderAll() { renderSide(); renderTop(); renderView(); enter($('view')); }

async function start() {
try { folded = localStorage.getItem(FOLD) === '1'; } catch { /* 使えない設定のブラウザ */ }
document.head.append(h('style', {}, PRINT_CSS));
try { await load(); } catch { canStore = false; status = 'ブラウザに保存できません'; toast('このブラウザには保存できない設定です。作ったものは「保存」でファイルにしてください。', 'err'); }
renderAll();
document.addEventListener('visibilitychange', () => { if (document.hidden && timer) flush(); });
addEventListener('beforeunload', e => { if (timer) flush(); if (saving || (!canStore && list.length)) { e.preventDefault(); e.returnValue = ''; } });   // 保存が終わっていなければ、引き止める
// 別のタブで変えたら、新しいほうに合わせる（古い内容で上書きしないため）
channel?.addEventListener('message', async () => {
  clearTimeout(timer); timer = 0;
  const keep = cur; await load(); if (list.some(p => p.id === keep)) cur = keep;
  for (const p of list) undo.forget(p.id);
  renderSide(); renderTop(); redraw(); toast('別のタブで変えた内容に、合わせました。');
});
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.modal')) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); $('saveBtn').click(); } else if (k === 'z' || k === 'y') { e.preventDefault(); step(k === 'y' || e.shiftKey ? 'redo' : 'undo'); }
});
}
start();
