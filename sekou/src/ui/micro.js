// 小さな動き（Ver1.70）：押した・済んだ・動いた、が分かるためのもの。人が触ったときだけ動く（ひとりでに動き続けるものは置かない）
//   「済んだ」の印（チェック）と「途中」の印（3つの点）は、知らせなので、動かさない設定でも出す（動きだけを止める）
//   重ねて描くもの（波紋・火花・吹き出し）は、body のじかに置く。ボタンの中身・並び・大きさは変えない
import { still } from './motion.js';
import { bubbleAt, doneTarget } from '../core/micro.js';

const EASE = 'cubic-bezier(.2, .8, .2, 1)', SPRING = 'cubic-bezier(.3, 1.6, .5, 1)';
const el = (cls, style) => { const x = document.createElement('span'); x.className = cls; x.setAttribute('aria-hidden', 'true'); Object.assign(x.style, style); return x; };
const px = n => `${n}px`;
const CHECK = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path class="draw" pathLength="1" d="m5.5 12.5 4.3 4.3 8.7-9.4"/></svg>';

// 押した所から広がる波紋
function ripple(e) {
  const b = e.target.closest?.('button');
  if (!b || b.disabled || e.button || still()) return;
  const r = b.getBoundingClientRect(), d = 2 * Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY));
  const box = el('rip', { left: px(r.left), top: px(r.top), width: px(r.width), height: px(r.height), borderRadius: getComputedStyle(b).borderRadius, color: getComputedStyle(b).color });
  const dot = el('', { left: px(e.clientX - r.left - d / 2), top: px(e.clientY - r.top - d / 2), width: px(d), height: px(d) });
  box.append(dot); document.body.append(box);
  dot.animate([{ transform: 'scale(.08)', opacity: .26 }, { transform: 'scale(1)', opacity: 0 }], { duration: 460, easing: 'ease-out' }).finished.finally(() => box.remove());
}

// 済んだ印：ボタンに、チェックを1.4秒重ねる（コピー・書き出し・保存）。付ける先は、押してすぐ済んだものは押したボタン、時間のかかったものは処理の途中のボタン
let last = null, fresh = false;
const running = new Set();
export function pressed() {
  if (fresh) return last;
  return doneTarget([...running].filter(b => b.isConnected || b.dataset.act), last, !!last?.closest?.('.dlg'));
}
export function markDone(b = pressed()) {
  if (b && !b.isConnected && b.dataset.act) b = document.querySelector(`[data-act="${CSS.escape(b.dataset.act)}"]`);   // 画面を描き直した
  b = b?.closest?.('.morepop')?.owner || b;   // 「…」の中のボタンは、もう閉じて見えない
  if (!b?.isConnected) return;
  b.querySelector('.okmark')?.remove();
  const m = el('okmark'); m.innerHTML = CHECK; b.append(m);
  setTimeout(() => m.remove(), 1400);
}

// 途中の印：時間のかかるボタンに、点を3つ重ねる（すぐ終わるときは、出ない）
export function markBusy(b) {
  if (b?.tagName !== 'BUTTON') return () => {};
  b = b.closest('.morepop')?.owner || b;
  running.add(b);
  const t = setTimeout(() => { const m = el('dots3'); m.innerHTML = '<i></i><i></i><i></i>'; b.append(m); b.setAttribute('aria-busy', 'true'); }, 180);
  return () => { running.delete(b); clearTimeout(t); b.removeAttribute('aria-busy'); b.querySelector('.dots3')?.remove(); };
}

// 完了したとき：その場所から、短い線が散る（1回だけ）
export function burst(at) {
  const r = at?.getBoundingClientRect?.();
  if (!r?.width || still()) return;
  const box = el('burst', { left: px(r.left + r.width / 2), top: px(r.top + r.height / 2) });
  for (let k = 0; k < 10; k++) {
    const s = el(k % 2 ? 'alt' : ''), a = k * 36, from = Math.min(30, r.width / 4) + 6;
    box.append(s);
    s.animate([{ transform: `rotate(${a}deg) translateX(${from}px) scaleX(.2)`, opacity: 1 }, { transform: `rotate(${a}deg) translateX(${from + 16}px) scaleX(1)`, opacity: 1, offset: .5 }, { transform: `rotate(${a}deg) translateX(${from + 26}px) scaleX(.1)`, opacity: 0 }], { duration: 560, easing: 'ease-out', fill: 'forwards' });
  }
  document.body.append(box); setTimeout(() => box.remove(), 600);
}

// 印を押す：上から降りて、紙に当たって、落ち着く
export function stampDown(mark) {
  if (still() || !mark.firstElementChild) return;
  mark.animate([{ transform: 'translateY(-14px) scale(1.9) rotate(-10deg)', opacity: 0 }, { transform: 'none', opacity: 1, offset: .5, easing: 'ease-out' }, { transform: 'scale(.88)', offset: .64 }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.6, 0, .9, .5)' });
}

// 行の入れ替え・削除・追加：前の場所から、いまの場所へ滑る。was・now は、行（データ）→ 画面の行
export const topsOf = map => { const o = new Map(); if (!still()) for (const [r, tr] of map) if (tr.isConnected) o.set(r, tr.getBoundingClientRect().top); return o; };
export function glide(was, now) {
  if (still() || !was.size) return;
  const moves = [...now].map(([r, tr]) => { const b = tr.getBoundingClientRect(); return [tr, was.has(r) ? was.get(r) - b.top : null, b.bottom > 0 && b.top < innerHeight]; });   // 先に全部を測る
  for (const [tr, d, seen] of moves) {
    if (!seen || d === 0) continue;
    const z = tr.currentCSSZoom || 1;
    if (d === null) tr.animate([{ opacity: 0, translate: '-10px 0' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: EASE });
    else if (Math.abs(d) >= 1) tr.animate([{ translate: `0 ${Math.max(-innerHeight, Math.min(innerHeight, d)) / z}px` }, { translate: '0 0' }], { duration: 280, easing: EASE });
  }
}

// 選んだもの（ラジオ・候補のボタン）が、軽くはねる
const pop = x => { if (x && !still()) x.animate([{ scale: '.93' }, { scale: '1' }], { duration: 300, easing: SPRING }); };

// 進捗の帯：つまんでいる間、つまみの上に値を出す
let bub = null, bubT = 0;
function bubble(i) {
  if (still()) return;
  const r = i.getBoundingClientRect();
  if (!bub) { bub = el('bub'); document.body.append(bub); bub.animate([{ opacity: 0, scale: '.6' }, { opacity: 1, scale: '1' }], { duration: 180, easing: SPRING }); }
  bub.textContent = `${i.value}%`;
  const thumb = matchMedia('(pointer: coarse)').matches ? 22 : 18;                 // つまみの幅（style.css と同じ）
  Object.assign(bub.style, { left: px(bubbleAt(r, +i.min, +i.max, +i.value, thumb * (i.currentCSSZoom || 1), document.documentElement.clientWidth, bub.offsetWidth / 2 + 4)), top: px(r.top - 6) });
  clearTimeout(bubT); bubT = setTimeout(() => { bub?.remove(); bub = null; }, 900);
}

// 明るさの切り替え：選んだ所から、丸く広がって替わる（使えないブラウザ・動かさない設定では、すぐ替わる）
export function reveal(from, fn) {
  if (still() || !document.startViewTransition || !from?.getBoundingClientRect) return fn();
  const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(fn);
  t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 480, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' })).catch(() => { /* 途中で別の切り替えが始まった */ });
}

// 狭い画面の「メニュー」：3本の線が、× になる（閉じるときは、逆）。形は style.css が aria-expanded を見て決める
export function morphMenu(b) {
  if (still()) return;
  const open = b.getAttribute('aria-expanded') === 'true';
  b.querySelectorAll('path').forEach((p, k) => {
    const cross = k === 1 ? { opacity: 0, transform: 'scaleX(.2)' } : { opacity: 1, transform: `translateY(${k ? -5 : 5}px) rotate(${k ? -45 : 45}deg)` }, line = { opacity: 1, transform: 'none' };
    p.animate(open ? [line, cross] : [cross, line], { duration: 260, easing: EASE });
  });
}

export function installMicro() {
  addEventListener('pointerdown', ripple, { capture: true, passive: true });
  addEventListener('click', e => { const b = e.target.closest?.('button'); if (b) { last = b; fresh = true; setTimeout(() => { fresh = false; }); if (b.parentElement?.classList.contains('chips')) pop(b); } }, true);
  addEventListener('change', e => { if (e.target.matches?.('.opt input')) pop(e.target.nextElementSibling); }, true);
  addEventListener('input', e => { if (e.target.type === 'range') bubble(e.target); }, true);
}
export const checkSvg = CHECK;
