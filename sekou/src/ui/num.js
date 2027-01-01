// 数の動き（Ver1.73）：数が変わったことと、増えたか減ったかが、見て分かるためのもの。画面を開いたとき・数が変わったときだけ、1回動く
//   画面の字（DOM）は、はじめから新しい数にしておき、変わった桁の上に、回る桁を重ねて描く（その間、下の字は透明にする）。読み上げ・コピー・印刷には、かかわらない
import { still } from './motion.js';
import { rollPlan, spinPlan, deltaOf } from '../core/num.js';

const EASE = 'cubic-bezier(.2, .8, .2, 1)', SPRING = 'cubic-bezier(.3, 1.6, .5, 1)', NUMS = '.hstat > b, .kpi b, .stat b, [data-num]';
const box = (cls, r, text = '') => { const x = document.createElement('span'); x.className = cls; x.setAttribute('aria-hidden', 'true'); x.textContent = text; Object.assign(x.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, lineHeight: `${r.height}px` }); return x; };
const face = (x, el) => { const c = getComputedStyle(el), z = el.currentCSSZoom || 1; Object.assign(x.style, { color: c.color, fontFamily: c.fontFamily, fontWeight: c.fontWeight, fontFeatureSettings: c.fontFeatureSettings, fontVariantNumeric: c.fontVariantNumeric, fontSize: `${parseFloat(c.fontSize) * z}px` }); return x; };
const hide = globalThis.Highlight && CSS.highlights ? new Highlight() : null;   // 字を透明にする印（使えないブラウザでは、桁を回さない）
if (hide) CSS.highlights.set('numroll', hide);

// いま動いているもの。送る・大きさを変える・描き直すときは、すぐ片付ける（字から離れた所に残さない）
const live = new Set();
const stop = pick => { for (const o of [...live]) if (pick(o)) o.end(); }, gone = o => !o.el.isConnected;
for (const t of ['scroll', 'resize']) addEventListener(t, () => stop(o => o.drawn), { capture: true, passive: true });

// 字の中の n 番目の位置（<b><span>6件</span></b> のように、中に分かれていてもよい）
function spot(el, n) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) { if (n < t.length) { const r = new Range(); r.setStart(t, n); r.setEnd(t, n + 1); return [r, t.parentElement]; } n -= t.length; }
  return null;
}
const seen = (el, r) => { if (!r.width || r.top < 0 || r.bottom > innerHeight) return false; const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (el.contains(top) || top.contains(el)); };   // 見えている（ダイアログなどの下に隠れていない）

function play(el, plan, delay, was, label) {
  if (!hide || still() || !plan.length) return;
  const spots = plan.map(p => [p, ...(spot(el, p.i) || [])]).filter(x => x[1]), text = el.textContent, made = [];
  for (const [, r] of spots) hide.add(r);
  const me = { el, end() { clearTimeout(t); for (const [, r] of spots) hide.delete(r); for (const x of made) x.remove(); live.delete(me); } };
  live.add(me);
  const t = setTimeout(() => {
    const at = el.isConnected && el.textContent === text ? spots.map(s => [...s, s[1].getBoundingClientRect()]) : [];
    me.drawn = true;
    if (!at.length || !at.every(([, , , r]) => seen(el, r))) return me.end();
    Promise.all(at.map(([p, , parent, r], k) => {
      const col = face(box('numcol', r), parent), run = document.createElement('i'), seq = p.up ? p.seq : [...p.seq].reverse(), far = `translateY(${-(seq.length - 1) * r.height}px)`;
      for (const d of seq) { const c = document.createElement('b'); c.textContent = d; c.style.height = `${r.height}px`; run.append(c); }
      col.append(run); document.body.append(col); made.push(col);
      return run.animate([{ transform: p.up ? 'none' : far }, { transform: p.up ? far : 'none' }], { duration: 420 + 50 * Math.min(6, seq.length), delay: 50 * (at.length - 1 - k), easing: EASE, fill: 'both' }).finished;   // 右の桁から、順に止まる
    })).then(() => me.end(), () => me.end());
    const d = label === undefined ? null : deltaOf(label, was, text); if (d) badge(el, d);
  }, delay);
}

// 増減の札：数の入った枠の、右上の角に、少しの間だけ出す
function badge(el, d) {
  const r = el.parentElement.getBoundingClientRect(), x = document.createElement('span');
  x.className = `numdelta${d.tone ? ` num-${d.tone}` : ''}`; x.setAttribute('aria-hidden', 'true'); x.textContent = d.text; document.body.append(x);
  Object.assign(x.style, { left: `${r.right - x.offsetWidth - 5}px`, top: `${r.top - x.offsetHeight + 7}px` });
  const me = { el, drawn: true, end() { x.remove(); live.delete(me); } }; live.add(me);
  x.animate([{ opacity: 0, transform: `translateY(${d.text[0] === '▲' ? 10 : -10}px) scale(.6)`, easing: SPRING }, { opacity: 1, transform: 'none', offset: .16 }, { opacity: 1, transform: 'none', offset: .88 }, { opacity: 0, transform: 'none' }], { duration: 2400, fill: 'both' }).finished.then(() => me.end(), () => me.end());
}

// 1か所の字を書き換えて、変わった桁を回す
export function setNum(el, text) {
  const was = el.textContent;
  if (was === text) return;
  el.textContent = text; stop(gone); play(el, rollPlan(was, text), 0);
}

// 画面の中の数（KPI など）：前に見た数を覚えておき、変わっていれば、そこから回して、増減の札を出す。fresh：その画面を開いたとき（変わっていなくても、1回回す）
const memo = new Map();
export function rollNums(root, scope, { fresh = false, delay = () => 0 } = {}) {
  stop(gone);
  for (const el of root.querySelectorAll(NUMS)) {
    const label = el.dataset.num || el.parentElement.firstElementChild?.textContent || '', key = [scope, el.closest('[data-scope]')?.dataset.scope || '', label].join('|'), was = memo.get(key), now = el.textContent;
    memo.set(key, now);
    if (was !== undefined && was !== now) play(el, rollPlan(was, now), delay(el), was, label);
    else if (was === undefined || fresh) play(el, spinPlan(now), delay(el));
  }
  for (const el of root.querySelectorAll('[data-flip]')) {
    const key = `${scope}|flip|${el.dataset.flip}`, was = memo.get(key), now = el.textContent;
    memo.set(key, now); if (was !== undefined && was !== now) flip(el, was);
  }
}

// 日めくり：前の字が下へめくれて、次の字が出る
function flip(el, was) {
  if (still()) return;
  const r = el.getBoundingClientRect(), old = face(box('numflip', r, was), el), P = 'perspective(500px) ';
  document.body.append(old);
  const me = { el, drawn: true, end() { old.remove(); live.delete(me); } }; live.add(me);
  old.animate([{ transform: `${P}rotateX(0)` }, { transform: `${P}rotateX(-90deg)` }], { duration: 170, easing: 'ease-in', fill: 'both' }).finished.then(() => me.end(), () => me.end());
  el.animate([{ transform: `${P}rotateX(90deg)` }, { transform: `${P}rotateX(0)` }], { duration: 300, delay: 170, easing: SPRING, fill: 'backwards' });
}
