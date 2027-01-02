// 画面の部品：要素を作る、入力欄、編集できる表、ダイアログ、ファイルの出し入れ、印刷
import { leave } from './motion.js';
import { markBusy, markDone, topsOf, glide, checkSvg } from './micro.js';
import { icon } from './icons.js';
import { toastMark } from '../core/micro.js';
import { PRINT_CSS, fitRows, fitTables } from '../core/report.js';
import { flat } from './pdfout.js';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
// ボタンを押したときの、時間のかかる処理：終わるまで、もう一度押されても動かさない。失敗したら、画面に知らせる
export function once(fn) {
  let busy = false;
  return async e => {
    if (busy) return;
    busy = true;
    const free = markBusy(e?.currentTarget);
    try { await fn(e); } catch (err) { toast(err?.message || String(err), 'err'); } finally { busy = false; free(); }
  };
}
export function clear(el) { el.replaceChildren(); return el; }

// 入力欄を1つ作る。def: {type:'text'|'date'|'time'|'number'|'area'|'select'|'month', opts, ph}
export function control(def, value, onInput) {
  const v = value == null ? '' : value;
  let el;
  if (def.type === 'area') {
    el = h('textarea', { rows: def.rows || 2, placeholder: def.ph });
    el.value = v;
  } else if (def.type === 'select') {
    // opts は、文字か [値, 見せる名前]。一覧にない今の値も、選択肢に出す（取り込んだ値を消さないため）
    const opts = (def.opts || []).map(o => Array.isArray(o) ? o : [o, o === '' ? '—' : o]);
    if (v !== '' && !opts.some(o => o[0] === v)) opts.push([v, v]);
    el = h('select', {}, opts.map(o => h('option', { value: o[0] }, o[1])));
    el.value = v;
  } else if (def.type === 'chips') {
    // 1回押すだけで選べる候補。選んであるものをもう一度押すと、空に戻る。候補にない今の値も出す
    const list = v !== '' && !def.opts.includes(v) ? [...def.opts, v] : def.opts;
    el = h('div', { class: 'chips', role: 'group' }, list.map(o => h('button', { type: 'button', 'aria-pressed': o === v ? 'true' : 'false', onclick: e => {
      const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      for (const b of el.children) b.setAttribute('aria-pressed', b === e.currentTarget && on ? 'true' : 'false');
      onInput(on ? o : '');
    } }, o)));
    if (def.aria) el.setAttribute('aria-label', def.aria);
    return el;
  } else {
    el = h('input', { list: def.list, type: def.type === 'number' ? 'number' : def.type || 'text', placeholder: def.ph, step: def.type === 'number' ? 'any' : null });
    el.value = v;
  }
  if (def.aria) el.setAttribute('aria-label', def.aria);
  const ev = def.type === 'select' || def.type === 'date' || def.type === 'time' || def.type === 'month' ? 'change' : 'input';
  el.addEventListener(ev, () => onInput(def.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value));
  return el;
}

// def.act：{ id, label, title, onClick(set) }。項目名の横に小さいボタンを置く。set(値) で、この欄に値を入れる（画面の欄も書き換わる）
export function field(def, obj, onChange) {
  const put = v => { obj[def.k] = v; onChange && onChange(def.k, v); };
  const el = control({ ...def, aria: def.label }, obj[def.k], put);
  if (def.type === 'chips') return h('div', { class: 'fld wide' }, h('span', { class: 'cap' }, def.label), el); // label にすると、項目名を押しただけで先頭のボタンが動く
  if (!def.act) return h('label', { class: 'fld' + (def.type === 'area' ? ' wide' : '') }, h('span', { class: 'cap' }, def.label), el);
  // ボタンを置くときは label にしない（label の中のボタンは、項目名を押しただけで動いてしまう）。入力欄の名前は aria-label で付いている
  const act = h('button', { type: 'button', 'data-act': def.act.id, 'data-k': def.k, title: def.act.title, 'aria-label': `${def.act.label}（${def.label}）`,
    onclick: () => def.act.onClick(v => { el.value = v; put(v); }) }, def.act.label);
  return h('div', { class: 'fld' + (def.type === 'area' ? ' wide' : '') }, h('span', { class: 'cap act' }, h('span', {}, def.label), act), el);
}

export function formGrid(defs, obj, onChange) {
  return h('div', { class: 'form' }, defs.map(d => { const el = field(d, obj, onChange); if (d.cls) el.classList.add(d.cls); return el; }));
}

// 進みの帯。帯の先に、% が付いていく。set(0〜1)
export function progBar() {
  const fill = h('span', {}), tip = h('b', { 'aria-hidden': 'true' }), bar = h('div', { class: 'meter steps', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': '進み' }, fill);
  const set = k => { const v = Math.round(Math.min(1, Math.max(0, +k || 0)) * 100); fill.style.width = `${v}%`; tip.textContent = `${v}%`; tip.style.left = `${v}%`; tip.style.translate = `${-v}%`; bar.setAttribute('aria-valuenow', v); };
  set(0);
  return { el: h('div', { class: 'ride' }, tip, bar), set };
}

// 縦に送られる、いちばん近い入れ物（無ければ、画面全体）
function scrollBox(el) {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
  return document.scrollingElement;
}

export const narrow = matchMedia('(max-width: 760px)');   // スマホの幅

// 「…」：たまに使う操作を入れておく所。押すと、すぐ下に（スマホでは、画面の下から）出る。外を押すか Esc で閉じる
let moreNo = 0;
export function moreMenu(items, { label = '…', name = 'ほかの操作', cls = '' } = {}) {
  const pop = h('div', { id: `more${++moreNo}`, class: `morepop ${cls}`, popover: 'auto', tabindex: -1, role: 'group', 'aria-label': name });
  const hide = () => pop.hidePopover?.();
  if (narrow.matches) pop.append(h('div', { class: 'morehead' }, h('b', {}, name), h('button', { 'aria-label': `${name}を閉じる`, onclick: hide }, '閉じる')));
  pop.append(...[items].flat(Infinity).filter(Boolean));
  const btn = h('button', { class: 'morebtn', 'aria-label': label === '…' ? name : null, title: label === '…' ? name : null, 'aria-expanded': 'false', popovertarget: pop.id }, label);
  pop.owner = btn;   // 「済んだ」「途中」の印は、閉じたあとも見える、こちらのボタンに出す（micro.js）
  const place = () => {
    const z = pop.currentCSSZoom || 1, b = btn.getBoundingClientRect(), w = pop.offsetWidth * z, t = pop.offsetHeight * z, down = b.bottom + 6;
    pop.style.left = `${Math.max(8, Math.min(b.right, innerWidth - 8) - w) / z}px`;
    pop.style.top = `${(down + t <= innerHeight - 8 ? down : Math.max(8, b.top - 6 - t)) / z}px`;
  };
  const scrolled = e => { if (!pop.contains(e.target)) hide(); };
  pop.addEventListener('beforetoggle', e => { if (e.newState === 'open') pop.classList.remove('placed'); });
  pop.addEventListener('toggle', e => {
    const open = e.newState === 'open';
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document[open ? 'addEventListener' : 'removeEventListener']('scroll', scrolled, true);
    if (!open) { if (document.activeElement === document.body) btn.focus({ preventScroll: true }); return; }
    if (narrow.matches) pop.focus({ preventScroll: true }); else { place(); pop.classList.add('placed'); pop.querySelector('button:not(:disabled)')?.focus({ preventScroll: true }); }
  });
  // 中のボタンを押したら、先に閉じてから、その操作をする（開いた画面を閉じたとき、「…」に戻れるように）
  pop.addEventListener('click', e => { if (e.target.closest('button')) hide(); }, true);
  pop.addEventListener('keydown', e => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key], bs = [...pop.querySelectorAll('button:not(:disabled)')];
    if (!d || e.target.matches('input, select, textarea')) return;
    e.preventDefault(); bs[(bs.indexOf(document.activeElement) + d + bs.length) % bs.length]?.focus();
  });
  return h('span', { class: 'more' }, btn, pop);
}

// せまい画面（スマホ）で、操作の行を短くする。keep：出したままにする物（探し方 → 短い名前）。ほかは「…」の中。extra：いっしょに入れる物
export function foldBar(bar, keep, { name, extra = [], drop = '' } = {}) {
  if (!narrow.matches) return bar;
  const stay = Object.entries(keep).map(([q, short]) => {
    const el = bar.querySelector(q);
    if (el && short) { el.setAttribute('aria-label', el.textContent); el.textContent = short; }
    return el;
  }).filter(Boolean);
  for (const el of stay) el.remove();
  for (const el of bar.querySelectorAll(`.spacer${drop && `, ${drop}`}`)) el.remove();
  bar.classList.add('short');
  bar.replaceChildren(...stay, moreMenu([...bar.childNodes, extra], { name }));
  return bar;
}

// 編集できる表。cols: [{k,label,type,w,opts}]　rows は配列そのものを書き換える。
// 列に calc: 行 => 文字 か {text, warn} を付けると、入力欄の代わりに、その行から計算した値を見せる（同じ行を直すたびに計算し直す）
// tail：{ head(), cell(行) }。操作のボタンの右に、その行から描く欄（ガントチャートの棒など）を足す。root.redrawTail() で描き直す
// 列に stick: true を付けると、横に送っても、その列は左に残る
// onChange(kind)：kind は 'cell'（文字の変更）か 'rows'（行の追加・削除・並べ替え）
// drag：行の左端の印をつかんで、行を並べ替えられるようにする。並べ替える直前に呼ぶ関数を渡す
// せまい画面（スマホ）では、表の代わりに、1件ずつのカードで見せる。表に戻したら、覚えておく
const CARD_KEY = 'sekou.asTable';
let asTable = false;
try { asTable = localStorage.getItem(CARD_KEY) === '1'; } catch { /* 使えない設定のブラウザ */ }
export const cardsOn = () => narrow.matches && !asTable;
export const cardSwitch = redraw => (!narrow.matches ? null : h('button', { class: 'cardsw', 'data-act': 'cardSw', onclick: () => {
  asTable = !asTable;
  try { localStorage.setItem(CARD_KEY, asTable ? '1' : ''); } catch { /* 覚えられなくても切り替える */ }
  redraw();
} }, asTable ? 'カードで見る' : '表で見る'));

// card：せまい画面での見せ方。{ face: 行 => カードの中身, title: 行 => 名前, lead: (行, 描き直す) => 左に置く物, cols: 書く欄 }
export function tableEdit({ cols, rows, onChange, newRow, filter, rowClass, addLabel = '行を追加', actions, empty = '行がありません。', tail, drag, card }) {
  const root = h('div', { class: 'tedit' });
  let allCalcs = [];
  let tails = [];   // 右に足した欄：[td, 行]（見出しは、行が null）
  const fire = kind => onChange && onChange(kind);
  let trs = new Map();   // 行（データ）→ 画面の行
  const slide = (fn, focusRow) => { const was = topsOf(trs); fn(); draw(focusRow); glide(was, trs); };   // 行の場所が変わる操作：前の場所から滑らせる
  let faces = [];   // カードの中身：[ボタン, 行]
  const drawFaces = () => { for (const [b, r] of faces) { clear(b).append(...[card.face(r)].flat().filter(Boolean)); b.parentElement.className = `rowcard ${rowClass ? rowClass(r) : ''}`; } };
  const visible = () => rows.filter(r => !filter || added.has(r) || filter(r));
  function drawCards(focusRow) {
    faces = []; trs = new Map();
    root.append(h('div', { class: 'rowcards' }, visible().map(r => {
      const b = h('button', { class: 'rowface', onclick: () => editRow(r) }), el = h('div', { class: 'rowcard' }, card.lead?.(r, () => slide(() => {})), b);
      faces.push([b, r]); trs.set(r, el);
      return el;
    })));
    drawFaces();
    if (focusRow) trs.get(focusRow)?.querySelector('.rowface').focus();
  }
  // カードを押したとき：その行の欄を、全部出して書く
  function editRow(r, title) {
    const defs = card.cols || cols.filter(c => !c.calc), els = () => [...grid.children].map(f => f.querySelector('input, select, textarea'));
    const grid = formGrid(defs, r, () => {
      fire('cell');
      els().forEach((e, n) => { const v = String(r[defs[n].k] ?? ''); if (e !== document.activeElement && e.value !== v) e.value = v; });   // ほかの欄が、つられて変わったとき（完了日など）
    });
    const move = d => { const list = visible(), o = list[list.indexOf(r) + d]; if (o) { const a = rows.indexOf(r), b = rows.indexOf(o); slide(() => { [rows[a], rows[b]] = [rows[b], rows[a]]; }); fire('rows'); } else toast(d < 0 ? 'いちばん上です。' : 'いちばん下です。'); return false; };
    let gone = false;
    dialog({
      title: title || card.title(r) || '（名前なし）', body: grid, quiet: !title, onClose: () => draw(gone ? null : r),
      buttons: [{ label: '削除', danger: true, onClick: () => { gone = true; slide(() => rows.splice(rows.indexOf(r), 1)); fire('rows'); toast('削除しました。上の「元に戻す」で戻せます。'); } },
        { label: '上へ', onClick: () => move(-1) }, { label: '下へ', onClick: () => move(1) }, { label: '閉じる', primary: true }]
    });
  }
  const added = new WeakSet(); // この画面で足した行は、絞り込みに合わなくても見せる（足した行が隠れて、別の行に入力してしまうのを防ぐ）
  function draw(focusRow) {
    clear(root); faces = [];
    if (card && cardsOn()) {
      tails = []; allCalcs = [];
      drawCards(focusRow);
      if (!visible().length) root.append(h('div', { class: 'empty' }, rows.length ? '条件に合うものがありません。' : empty));
      if (newRow) root.append(h('div', { class: 'rowadd' }, h('button', { onclick: () => { const r = newRow(); slide(() => { added.add(r); rows.push(r); }); fire('rows'); editRow(r, addLabel); } }, '＋ ' + addLabel)));
      return;
    }
    const shown = rows.map((r, i) => [r, i]).filter(([r]) => !filter || added.has(r) || filter(r));
    const swap = (a, b) => { slide(() => { [rows[a], rows[b]] = [rows[b], rows[a]]; }); fire('rows'); };
    trs = new Map();
    let focusTr = null;
    tails = []; allCalcs = [];
    const tailCell = (tag, r) => { if (!tail) return null; const el = h(tag, { class: 'tail' }); tails.push([el, r]); return el; };
    // 行をつかんで動かす：置く所に線を出し、離したところへ移す（Esc で取り消し）。画面の端まで来たら、送る
    const dragRow = (e, r) => {
      if (e.button || shown.length < 2) return;
      e.preventDefault();
      const me = trs.get(r), list = shown.map(([x]) => x), grab = e.currentTarget;
      let y = e.clientY, at = null, raf = 0;
      // つかんでいる行の名前を、指・マウスのそばに出す
      const held = h('div', { class: 'held', 'aria-hidden': 'true' }, String(r.name || r.content || r.text || `${list.indexOf(r) + 1} 行目`).slice(0, 40));
      const hold = m => { held.style.transform = `translate(${m.clientX + 14}px, ${m.clientY - 18}px)`; };
      hold(e); document.body.append(held);
      const mark = () => { for (const t of trs.values()) t.classList.remove('dropA', 'dropB'); };
      const move = () => {
        mark();
        at = list.findIndex(x => { const b = trs.get(x).getBoundingClientRect(); return y < b.top + b.height / 2; });   // この行の前に置く。-1 は最後
        if (at < 0) trs.get(list.at(-1)).classList.add('dropB'); else trs.get(list[at]).classList.add('dropA');
      };
      const tick = () => { const d = y < 90 ? -10 : y > innerHeight - 60 ? 10 : 0; if (d) { scrollBox(root).scrollBy(0, d); move(); } raf = requestAnimationFrame(tick); };
      const end = ok => {
        cancelAnimationFrame(raf); mark(); held.remove(); me.classList.remove('dragging'); document.body.classList.remove('rowdrag');
        for (const [n, f] of on) grab.removeEventListener(n, f);
        document.removeEventListener('keydown', esc, true);
        if (!ok || at === null) return;
        const before = at < 0 ? null : list[at], i = rows.indexOf(r);
        if (before === r || list.indexOf(r) + 1 === (at < 0 ? list.length : at)) return;       // 動いていない
        drag();
        slide(() => {
          rows.splice(i, 1);
          rows.splice(before ? rows.indexOf(before) : rows.indexOf(list.at(-1)) + 1, 0, r);
        });
        fire('rows');
      };
      const esc = k => { if (k.key === 'Escape') { k.stopPropagation(); k.preventDefault(); end(false); } };
      const on = [['pointermove', m => { y = m.clientY; hold(m); move(); }], ['pointerup', () => end(true)], ['pointercancel', () => end(false)]];
      for (const [n, f] of on) grab.addEventListener(n, f);
      document.addEventListener('keydown', esc, true);
      grab.setPointerCapture(e.pointerId);
      me.classList.add('dragging'); document.body.classList.add('rowdrag');
      raf = requestAnimationFrame(tick);
    };
    // 見出し。grp（組の名前）のある列は、上に組の見出しを付けて2段にする
    const two = cols.some(c => c.grp), span = two ? { rowspan: 2 } : {};
    const th = (c, more) => h('th', { ...more, class: [c.stick && 'stick', c.gcls, c.fold && 'fold'].filter(Boolean).join(' '), style: c.w ? { minWidth: c.w + 'px' } : null }, c.head || c.label);
    const heads = [drag ? h('th', { ...span, class: 'grip', 'aria-label': '並べ替え' }) : null, cols.map((c, n) => (!c.grp ? th(c, span) : cols[n - 1]?.grp === c.grp ? null : h('th', { class: `gh ${c.gcls || ''}`, colspan: cols.filter(x => x.grp === c.grp).length }, c.grp.split(/(?=（)/).map((x, i) => [i ? h('wbr') : null, x])))), h('th', { ...span, class: 'ops' }, ''), tailCell('th', null)];
    if (two && tail) tails[0][0].rowSpan = 2;
    const table = h('table', { class: 'edit' },
      h('thead', {}, h('tr', {}, heads), two ? h('tr', {}, cols.filter(c => c.grp).map(c => th(c))) : null),
      h('tbody', {}, shown.map(([r, i], n) => {
        // 上下の入れ替えは、見えている前後の行と行う（絞り込み中に、隠れた行と入れ替わって動かないように見えるのを防ぐ）
        const prev = shown[n - 1]?.[1], next = shown[n + 1]?.[1];
        const calcs = [];
        const tr = h('tr', { class: rowClass ? rowClass(r) : '' },
          drag ? h('td', { class: 'grip' }, h('span', { class: 'grab', title: 'つかんで上下に動かすと、並べ替え', 'aria-hidden': 'true', onpointerdown: e => dragRow(e, r) }, '⠿')) : null,
          cols.map(c => {
            if (c.calc) {
              const td = h('td', { class: `calc ${c.cls || ''}` });
              const show = () => { const v = c.calc(r); if (v && v.tag) clear(td).append(h('span', { class: `tag ${v.tag}` }, v.text)); else td.textContent = v && typeof v === 'object' ? v.text : v; td.classList.toggle('warn', !!(v && v.warn)); };
              show(); calcs.push(show); allCalcs.push(show);
              return td;
            }
            return h('td', { class: c.stick ? 'stick' : c.fold ? 'fold' : '' }, control({ ...c, aria: c.label }, r[c.k], v => { r[c.k] = v; if (rowClass) tr.className = rowClass(r); for (const f of calcs) f(); fire('cell'); }));
          }),
          h('td', { class: 'ops' },
            actions ? actions(r, i) : null,
            h('button', { title: '上へ', 'aria-label': '上へ', disabled: prev == null, onclick: () => swap(prev, i) }, '↑'),
            h('button', { title: '下へ', 'aria-label': '下へ', disabled: next == null, onclick: () => swap(next, i) }, '↓'),
            h('button', { class: 'danger', title: 'この行を削除', 'aria-label': 'この行を削除', onclick: () => { slide(() => rows.splice(i, 1)); fire('rows'); } }, icon('trash'))),
          tailCell('td', r));
        trs.set(r, tr);
        if (r === focusRow) focusTr = tr;
        return tr;
      })));
    root.append(h('div', { class: 'scroll' }, table));
    drawTail();
    if (!shown.length) root.append(h('div', { class: 'empty' }, rows.length ? '条件に合う行がありません。' : empty));
    if (newRow) root.append(h('div', { class: 'bar' }, h('button', { onclick: () => { const r = newRow(); slide(() => { added.add(r); rows.push(r); }, r); fire('rows'); } }, '＋ ' + addLabel)));
    (focusTr?.querySelector('input[type=text], textarea') || focusTr?.querySelector('input, select'))?.focus();
  }
  function drawTail() { for (const [el, r] of tails) clear(el).append(...[r ? tail.cell(r) : tail.head()].filter(Boolean)); }
  draw();
  root.redraw = () => draw();
  root.redrawTail = () => { for (const f of allCalcs) f(); drawTail(); drawFaces(); };
  return root;
}

// ダイアログ。buttons: [{label, primary, danger, onClick}]　onClick が false を返すと閉じない
const openDialogs = []; // 開いているダイアログ（最後が、いちばん手前）
// いちばん手前のダイアログのほかは、操作できないようにする（Tab キーで、うしろの画面に移って動かしてしまわないように）
function shield() {
  const top = openDialogs[openDialogs.length - 1];
  for (const el of document.body.children) el.inert = !!top && el !== top && el.id !== 'toasts';
}
// closable: false … 処理の途中の表示。×・Esc では閉じない（呼んだ側が close() で閉じる）
export function dialog({ title, body, buttons = [{ label: '閉じる' }], wide, closable = true, onClose, quiet }) {
  const prev = document.activeElement;
  const close = () => {
    wrap.remove(); document.removeEventListener('keydown', onKey, true);
    const i = openDialogs.indexOf(wrap); if (i >= 0) openDialogs.splice(i, 1);
    shield();
    prev?.focus?.();
    onClose?.();
  };
  const onKey = e => { if (e.key === 'Escape' && openDialogs[openDialogs.length - 1] === wrap) { e.stopPropagation(); if (closable) close(); } };
  let busy = false; // 処理の途中でもう一度押されても、二重に実行しない
  const foot = h('div', { class: 'foot' }, buttons.map(b => h('button', {
    class: b.primary ? 'primary' : b.danger ? 'danger' : '',
    onclick: async e => {
      if (busy) return;
      busy = true;
      const free = markBusy(e.currentTarget);
      try { if ((await b.onClick?.()) !== false) close(); }
      catch (e) { toast(e.message || String(e), 'err'); }
      finally { busy = false; free(); }
    }
  }, b.label)));
  const dlg = h('div', { class: 'dlg' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'head' }, h('b', {}, title), closable ? h('button', { class: 'x', 'aria-label': '閉じる', onclick: close }, '×') : null),
    h('div', { class: 'body' }, body), foot);
  const wrap = h('div', { class: 'modal' }, dlg);
  document.body.append(wrap);
  openDialogs.push(wrap); shield();
  document.addEventListener('keydown', onKey, true);
  // quiet：欄を選ばずに開く（スマホで、見るだけのときにキーボードが出て、画面が隠れないように）
  if (quiet) { dlg.tabIndex = -1; dlg.focus(); } else (dlg.querySelector('.body input, .body textarea, .body select') || foot.querySelector('button.primary') || foot.querySelector('button'))?.focus();
  return { close, el: dlg };
}

export function confirmDlg(message, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    let done = false;
    const d = dialog({
      title: '確認', body: h('p', { class: 'msg' }, message),
      buttons: [{ label: 'やめる', onClick: () => { done = true; res(false); } }, { label: okLabel, primary: !danger, danger, onClick: () => { done = true; res(true); } }]
    });
    const mo = new MutationObserver(() => { if (!d.el.isConnected) { mo.disconnect(); if (!done) res(false); } });
    mo.observe(document.body, { childList: true });
  });
}

// action：{ label, onClick }（知らせの中に出すボタン）
export function toast(msg, kind, action) {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const k = toastMark(msg, kind), mark = icon(k === 'err' ? 'alert' : 'note', `tm-${k}`);
  if (k === 'ok') mark.innerHTML = checkSvg;
  const ms = kind === 'err' || action ? 8000 : 3500;
  // 「元に戻す」などが付いた知らせ：消えるまでの秒を、輪で見せる
  const left = action ? h('span', { class: 'left', 'aria-hidden': 'true', 'data-n': ms / 1000 }) : null;
  if (left) { left.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle class="go" cx="12" cy="12" r="10" pathLength="1"/></svg>'; const tick = setInterval(() => { if (!left.isConnected || --left.dataset.n <= 1) clearInterval(tick); }, 1000); }
  const t = h('div', { class: 'toast' + (kind === 'err' ? ' err' : '') }, mark, h('span', {}, msg), action ? h('button', { onclick: () => { t.remove(); action.onClick(); } }, action.label) : null, left);
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => leave(t), ms);
}

export function download(name, data, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  markDone();
}

export function pickFiles(accept, multiple) {
  return new Promise(res => {
    const inp = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    inp.addEventListener('change', () => { res([...inp.files]); inp.remove(); });
    inp.addEventListener('cancel', () => { res([]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}

// 印刷・PDF。A4 の向きを指定して、帳票だけを印刷する
// paper：'A4'（既定）か 'A3'。A3 は、A4 の割り付けをそのまま 1.414 倍にして刷る（様式の Excel と同じ A3）
// fit：1ページに収める（Excel の「1ページに印刷」と同じ）。入りきらないときは、工程表の行を1段ずつ低くし、それでも入らなければ全体を縮める
// name：ブラウザで「PDF に保存」するときのファイル名にしたい名前（印刷のあいだだけ、ページの題にする）
export function printHtml(html, landscape, paper = 'A4', fit = false, name = '') {
  let area = document.getElementById('printArea');
  if (!area) { area = h('div', { id: 'printArea' }); document.body.append(area); }
  let st = document.getElementById('pageStyle');
  if (!st) { st = h('style', { id: 'pageStyle' }); document.head.append(st); }
  const a3 = paper === 'A3';
  st.textContent = `@page { size: ${a3 ? 'A3' : 'A4'} ${landscape ? 'landscape' : 'portrait'}; margin: ${a3 ? 14 : 10}mm; }`;
  area.style.zoom = '';
  area.innerHTML = html;
  const f = flat();   // 測るときは、画面の表示倍率を打ち消す（印刷は、いつも倍率 100% と同じ太さの罫線で組まれる）
  const off = w => Object.assign(area.style, { display: 'block', position: 'absolute', left: '-99999px', top: '0', visibility: 'hidden', width: w, zoom: String(f) });
  const on = () => Object.assign(area.style, { display: '', position: '', left: '', top: '', visibility: '', width: '', zoom: '' });
  off(`${landscape ? 277 : 190}mm`); fitTables(area); on();   // 右の列が切れたり、全体が縮んだりしないように、表を紙の幅に収める
  let k = 1;
  if (fit) {
    const W = landscape ? 277 : 190, H = (landscape ? 190 : 277) - 1.5; // A4 の内のり（mm）。高さは少し余裕を見る
    off(`${W}mm`);
    const mm = () => area.scrollHeight * 25.4 / 96;
    fitRows(area, () => mm() > H);                      // 工程表の行は、入りきらなければ、1段ずつ低くする
    if (mm() > H) {
      // 縮めると横に余裕ができて折り返しが減る。必ず収まる縮尺（lo）から、収まるいちばん大きい縮尺を探す
      const hAt = z => { area.style.width = `${W / z}mm`; return mm(); };
      let lo = Math.max(0.3, H / mm()), hi = Math.min(1, H / hAt(lo));
      for (let n = 0; n < 6 && hi - lo > 0.01; n++) { const mid = (lo + hi) / 2; if (hAt(mid) * mid <= H) lo = mid; else hi = mid; }
      k = lo;
    }
    on();
  }
  const zoomAt = z => (a3 || z < 1 ? String(Math.round((a3 ? 1.414 : 1) * z * 1000) / 1000) : '');
  if (fit && k > 0.3) {
    // 罫線や文字の高さは、縮めた分だけきっちりは縮まない。実際に縮めて測り、まだはみ出すなら、少しずつ縮める
    const q = a3 ? 1.414 : 1, W = (landscape ? 277 : 190) * q, H = (landscape ? 190 : 277) * q - 1.5;
    off('');
    for (let n = 0; n < 12 && k > 0.3; n++) {
      const z = zoomAt(k) || '1'; area.style.zoom = String(z * f); area.style.width = `${W / z}mm`;
      if (area.getBoundingClientRect().height / f * 25.4 / 96 <= H) break;
      k *= 0.99;
    }
    on();
  }
  area.style.zoom = zoomAt(k);
  if (!name) { window.print(); return; }
  const title = document.title;
  let done = false;
  const back = () => { if (done) return; done = true; window.removeEventListener('afterprint', back); document.title = title; };
  window.addEventListener('afterprint', back);
  document.title = name;
  window.print();
  setTimeout(back, 500); // 印刷の画面を閉じるまで、ここへは来ない（閉じたあとで、元の題に戻す）
}

// 帳票を画面で確かめてから、印刷・PDF や Excel に出す
// papers：用紙を選べる帳票（['A3', 'A4'] など。最初のものが既定）。選んだ用紙は、画面を閉じるまで覚えておく
const paperChoice = {};
// name：ブラウザで PDF に保存するときのファイル名（決まりの名前がある帳票）
export function preview(title, html, { landscape, buttons = [], papers, fit, name } = {}) {
  const paper = h('div', { class: 'paper' + (landscape ? ' land' : ''), html });
  const key = (papers || []).join('/');
  let size = papers ? (papers.includes(paperChoice[key]) ? paperChoice[key] : papers[0]) : 'A4';
  const bar = papers ? h('div', { class: 'paperbar' }, h('label', {}, '用紙　',
    h('select', { id: 'paperSel', onchange: e => { size = e.target.value; paperChoice[key] = size; } },
      papers.map(p => h('option', { value: p, selected: p === size }, `${p} ${landscape ? '横' : '縦'}`)))),
    h('span', {}, fit ? '見た目は同じで、大きさだけが変わります。作業が多いときは、1ページに収まるように全体を縮めます。' : '見た目は同じで、大きさだけが変わります。')) : null;
  const d = dialog({
    title, wide: true, body: bar ? [bar, paper] : paper,
    buttons: [{ label: '閉じる' }, ...buttons.map(b => ({ ...b, onClick: async () => { await b.onClick(); return false; } })),
      { label: '印刷・PDF', primary: true, onClick: () => { printHtml(html, landscape, size, fit, name); return false; } }]
  });
  fitTables(paper);
  return d;
}

export function installPrintCss() {
  document.head.append(h('style', {}, PRINT_CSS));
}
