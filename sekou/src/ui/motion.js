// 画面の動き（Ver1.37）：画面を切り替えたときだけ、枠・行・棒・数字を順に出す。入力の途中の描き直しでは動かさない。
//   見た目だけを動かす（押す・入れるは、動いている間もできる）。OS の「視覚効果を減らす」設定のときと、「設定」で「なし」にしたときは、動かさない
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
export const still = () => !document.documentElement.animate || document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.top < innerHeight && r.bottom > 0; };   // 画面の外の物は、動かさない
const go = (el, frames, delay, duration) => el.animate(frames, { delay, duration, easing: EASE, fill: 'backwards' });

// 「8日」「16%」「2／11件」の、はじめの数を 0 から数え上げる。終わりの文字は、もとの文字そのもの
function countUp(el, delay, duration) {
  const node = el.firstChild, end = node?.nodeType === 3 && el.childNodes.length === 1 ? node.data : '', m = /^(\d{1,4})((?:%|日|件|人|h|／\d+件).*)?$/.exec(end);
  if (!m || +m[1] < 2) return;
  const t0 = performance.now() + delay;
  const step = now => {
    if (!el.isConnected || el.firstChild !== node) return;                     // 描き直された
    const t = Math.min(1, Math.max(0, (now - t0) / duration));
    node.data = t < 1 ? Math.round(+m[1] * (1 - (1 - t) ** 3)) + (m[2] || '') : end;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function enter(root) {
  if (still()) return;
  const blocks = [...root.querySelectorAll('.welcome, .hero, .card, #schedKpi, .seg, .bar')].filter(el => shown(el) && !el.parentElement.closest('.welcome, .hero, .card'));
  blocks.forEach((el, i) => {
    const at = Math.min(i, 7) * 65;
    go(el, [{ opacity: 0, translate: '0 16px' }, { opacity: 1, translate: '0 0' }], at, 380);
    [...el.querySelectorAll('.hstat, .rows > li, .flow > li, table.edit > tbody > tr')].filter(shown).slice(0, 24)
      .forEach((r, k) => go(r, [{ opacity: 0 }, { opacity: 1 }], at + 120 + k * 18, 260));
    [...el.querySelectorAll('.pfill, .gbars .bp:not(.mile), .gbars .ba:not(.mile), .gc.past, .gc.now')].filter(shown)
      .forEach((b, k) => go(b, [{ scale: '0 1', transformOrigin: '0 50%' }, { scale: '1 1', transformOrigin: '0 50%' }], at + 200 + Math.min(k, 24) * 20, 460));
    for (const b of el.querySelectorAll('.hstat > b, .kpi b, .stat b')) if (shown(b)) countUp(b, at + 120, 650);
  });
}

// 左のメニュー：選んだ項目の白い札が、前の項目の所から動いてくる
export function slidePill(from, on) {
  if (!from || !on || still()) return;
  const b = on.getBoundingClientRect(), z = on.currentCSSZoom || 1, dx = (from.left - b.left) / z, dy = (from.top - b.top) / z;   // z：文字の大きさの設定（中の長さは、z 倍で出る）
  if (dx || dy) on.animate([{ transform: `translate(${dx}px, ${dy}px)`, width: `${from.width / z}px` }, { transform: 'none', width: `${b.width / z}px` }], { pseudoElement: '::before', duration: 360, easing: EASE });
}

// 消えるときの動き。動かさない設定なら、すぐ消す
export function leave(el) {
  if (still() || !el.isConnected) { el.remove(); return; }
  el.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '24px 0' }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).onfinish = () => el.remove();
}
