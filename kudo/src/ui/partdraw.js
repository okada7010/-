// 部品の図：既設（太い線）に、変更後（橙の二点鎖線）を重ねる。寸法は「既設　変更後」の順
import { isBlank } from '../core/calc.js';
import { after, diffs, solve } from '../core/parts.js';
import { keyFor } from '../core/tables.js';
import { arrow, circ, clamp, dimH, dimV, line, n1, note, num, rect, sheet, text } from './draw.js';

const get = (o, k, d) => num(o[k]) ?? d;
const zero = (o, k, d) => o[k] === 0 ? 0 : num(o[k]) ?? d;
// 寸法線に渡す：[名前, 既設の値, 欄, 読み上げ, 変更後の値]
const D = (p, n, k, name, title) => [name, p.old[k], `p.old.${k}`, title, n[k]];
const over = s => `<g class="new">${s}</g>`;

function shaft(p, n) {
  const c = p.load, N = +c.n, idx = Array.from({ length: N }, (_, i) => i + 1), shape = o => ({ d: idx.map(i => get(o, `d${i}`, 40)), l: idx.map(i => get(o, `l${i}`, 80)) }), A = shape(p.old), B = shape(n), sum = a => a.reduce((s, x) => s + x, 0);
  const L = Math.max(sum(A.l), sum(B.l)), dm = Math.max(...A.d, ...B.d), s = Math.min(520 / L, 110 / dm), x0 = 320 - L * s / 2, y = 118, sy = Math.min(1, 110 / (dm * s)) * s;
  // 細くて長い軸は、見えるように太さだけ大きく描く
  const k = Math.max(sy, Math.min(26 / Math.min(...A.d, ...B.d), 110 / dm)), X = v => x0 + v * s;
  const body = (q, o, cl) => { let x = 0, out = ''; q.d.forEach((d, i) => { out += rect(X(x), y - d * k / 2, q.l[i] * s, d * k, cl); if (+c.kseg === i + 1) { const w = Math.min(get(o, 'kl', q.l[i] * .5), q.l[i]) * s, b = get(o, 'kb', keyFor(d)?.b || d * .28) * k; out += rect(X(x + q.l[i] / 2) - w / 2, y - b / 2, w, b, cl === 'im' ? 'im' : 'ol key', n1(b / 2)); } x += q.l[i]; }); return out; };
  const at = (k_, d) => clamp(zero(p.old, k_, d), 0, L), xa = at('xa', L * .08), xb = at('xb', L * .92), xf = at('xf', L * .5), r = dm * k / 2, sup = x => `<path class="ol sheet" d="M${n1(X(x))} ${n1(y + r + 3)}l-9 15h18z"/>${line(X(x) - 13, y + r + 21, X(x) + 13, y + r + 21, 'ol')}`;
  const w = solve(p, 'new').worst, ty = i => y - Math.max(A.d[i], B.d[i]) * k / 2 - (i % 2 && N > 3 ? 22 : 7), low = y + r + 30;
  let e = 0; const mid = A.l.map(l => (e += l) - l / 2); e = 0; const st = A.l.map(l => (e += l) - l);
  return sheet(640, 356, '軸の図', `${body(A, p.old, 'ol fill')}${diffs(p).length ? over(body(B, n, 'im')) : ''}${line(X(0) - 16, y, X(L) + 16, y, 'cl')}${sup(xa)}${sup(xb)}
    ${arrow(X(xf), y - r - 58, X(xf), y - A.d[Math.max(0, st.findLastIndex(t => t <= xf))] * k / 2 - 3)}${text(X(xf) + 9, y - r - 46, `F ${num(c.F) ? `${c.F} kN` : '？'}`, 'rd', 'start')}
    ${w ? `<path class="weak" d="M${n1(X(w.x))} ${n1(y - r - 8)}V${n1(y + r + 8)}"/>${text(320, 348, '縦の点線：いちばん弱い所（変更後）', 'cap')}` : ''}
    ${idx.map(i => note(X(mid[i - 1]) - (Math.abs(X(mid[i - 1]) - X(xf)) < 48 ? 56 : 0), ty(i - 1), ...D(p, n, `d${i}`, 'φ', `${i}段目の径`).slice(0, 4), 'middle', n[`d${i}`])).join('')}
    ${idx.map(i => dimH(X(st[i - 1]), X(st[i - 1] + A.l[i - 1]), low + 26, low - 4, ...D(p, n, `l${i}`, '', `${i}段目の長さ`))).join('')}
    ${idx.slice(1).map(i => A.d[i - 1] === A.d[i - 2] && !isBlank(p.old[`d${i}`]) ? '' : note(X(st[i - 1]), low + 46, ...D(p, n, `r${i - 1}`, 'R', `${i - 1}・${i}段目の間の丸み`).slice(0, 4), 'middle', n[`r${i - 1}`])).join('')}
    ${dimH(X(0), X(xa), low + 74, low + 50, ...D(p, n, 'xa', '', '左の軸受の中心'))}${dimH(X(0), X(xf), low + 98, low + 78, ...D(p, n, 'xf', '', '荷重の位置'))}${dimH(X(0), X(xb), low + 122, low + 102, ...D(p, n, 'xb', '', '右の軸受の中心'))}`);
}

function plate(p, n) {
  const c = p.load, pull = c.mode === 'pull', q = o => { const t = get(o, 't', 9), B = get(o, 'B', 100), e = pull ? B * 1.4 : get(o, 'e', 120), hn = clamp(Math.round(zero(o, 'hn', 0)), 0, 12); return { t, B, e, hn, hd: Math.min(get(o, 'hd', B * .12), B / (hn || 1)), rn: pull ? 0 : clamp(Math.round(zero(o, 'rn', 0)), 0, 6), tr: get(o, 'tr', t), hr: get(o, 'hr', e * .4), he: num(o.he) }; }, A = q(p.old), Z = q(n), ch = diffs(p).length;
  const em = Math.max(A.e, Z.e), Bm = Math.max(A.B, Z.B), dm = Math.max(A.t + (A.rn ? A.hr : 0), Z.t + (Z.rn ? Z.hr : 0)), s = Math.min(230 / em, 130 / Bm, 130 / dm), x0 = 70, y = 96, fx = 390, fy = 170;
  const side = (o, cl) => rect(x0, y, o.e * s + 12, Math.max(o.t * s, 3), cl) + (o.rn ? `<path class="${cl}" d="M${x0} ${n1(y + o.t * s)}v${n1(o.hr * s)}L${n1(x0 + o.e * s * .85)} ${n1(y + o.t * s)}z"/>` : '');
  const top = (o, cl) => { const h = o.B * s; let v = rect(fx, fy - h / 2, o.e * s + 12, h, cl); for (let i = 0; i < o.hn; i++) { const a = o.hn > 1 ? -h / 2 + (o.he && o.he * 2 < o.B ? o.he * s + (h - 2 * o.he * s) * i / (o.hn - 1) : h * (i + .5) / o.hn) : 0; v += circ(fx + Math.max(18, o.hd * s), fy + a, o.hd * s / 2, cl === 'im' ? 'im' : 'ol sheet'); } for (let i = 0; i < o.rn; i++) v += rect(fx, fy - h / 2 + h * (i + .5) / o.rn - o.tr * s / 2, o.e * s * .85, o.tr * s, cl === 'im' ? 'im' : 'hid'); return v; };
  const wall = `${line(x0, 40, x0, 270, 'ol')}${Array.from({ length: 11 }, (_, i) => line(x0 - 9, 52 + i * 21, x0, 43 + i * 21)).join('')}`, xe = x0 + A.e * s, low = Math.max(fy + Bm * s / 2, y + dm * s) + 16;
  return sheet(640, 300, '板の図', `${wall}${side(A, 'ol fill')}${ch ? over(side(Z, 'im')) : ''}${pull ? arrow(xe + 16, y + A.t * s / 2, xe + 60, y + A.t * s / 2) + text(xe + 40, y - 8, `W ${num(c.W) ? `${c.W} kN` : '？'}`, 'rd') : arrow(xe, y - 48, xe, y - 3) + text(xe + 8, y - 36, `W ${num(c.W) ? `${c.W} kN` : '？'}`, 'rd', 'start')}
    ${top(A, 'ol fill')}${ch ? over(top(Z, 'im')) : ''}${text(x0 + A.e * s / 2, 26, '横から', 'cap')}${text(fx + A.e * s / 2, 26, '上から', 'cap')}
    ${note(x0 + A.e * s * .5, y - 9, ...D(p, n, 't', 't', '板厚').slice(0, 4), 'middle', n.t)}${pull ? '' : dimH(x0, xe, low + 24, y + A.t * s + 4, ...D(p, n, 'e', '', '付け根から荷重まで'))}
    ${dimV(fy - A.B * s / 2, fy + A.B * s / 2, fx - 18, fx - 3, ...D(p, n, 'B', '', '板の幅'))}${A.hn || Z.hn ? note(fx + Math.max(18, Math.max(A.hd, Z.hd) * s) + 24, low + 22, ...D(p, n, 'hd', 'φ', '穴の径').slice(0, 4), 'start', n.hd) : ''}
    ${Z.rn || A.rn ? note(x0 + 14, y + Math.max(A.t, Z.t) * s + Math.max(A.hr, Z.hr) * s + 18 > low + 6 ? low + 6 : y + Math.max(A.t, Z.t) * s + Math.max(A.rn && A.hr, Z.rn && Z.hr) * s + 18, 'リブ', A.rn ? p.old.hr : n.hr, `p.${A.rn ? 'old' : 'neu'}.hr`, 'リブの高さ', 'start', A.rn ? n.hr : undefined) : ''}`);
}

function frame(p, n) {
  const c = p.load, L = 380, x0 = 40, x1 = x0 + L, y = 130, ch = diffs(p).length, q = o => { const sec = o.sec || 'H', H = get(o, 'H', 100), B = sec === 'P' ? H : get(o, 'B', H * .5); return { sec, H, B, t1: Math.min(get(o, 't1', H * .06), Math.min(H, B) * .45), t2: Math.min(get(o, 't2', H * .08), H * .45), hn: clamp(Math.round(zero(o, 'hn', 0)), 0, 6), hd: get(o, 'hd', B * .2) }; }, A = q(p.old), Z = q(n), s = 120 / Math.max(A.H, Z.H, A.B, Z.B), sx = 535, h = 13;
  const sect = (o, cl) => { const w = o.B * s, H = o.H * s, a = o.t1 * s, b = o.t2 * s, X = sx - w / 2, Y = y - H / 2, P = (d, r = '') => `<path class="${cl}" ${r} d="${d}"/>`; let v = o.sec === 'H' ? P(`M${n1(X)} ${n1(Y)}h${n1(w)}v${n1(b)}h${n1(-(w - a) / 2)}v${n1(H - 2 * b)}h${n1((w - a) / 2)}v${n1(b)}h${n1(-w)}v${n1(-b)}h${n1((w - a) / 2)}v${n1(-(H - 2 * b))}h${n1(-(w - a) / 2)}z`) : o.sec === 'C' ? P(`M${n1(X)} ${n1(Y)}h${n1(w)}v${n1(b)}h${n1(-(w - a))}v${n1(H - 2 * b)}h${n1(w - a)}v${n1(b)}h${n1(-w)}z`) : o.sec === 'P' ? circ(sx, y, H / 2, cl) + circ(sx, y, H / 2 - a, cl === 'im' ? 'im' : 'ol sheet') : rect(X, Y, w, H, cl) + (o.sec === 'S' ? rect(X + a, Y + a, w - 2 * a, H - 2 * a, cl === 'im' ? 'im' : 'ol sheet') : '');
    if (o.sec !== 'P' && o.sec !== 'F') { const f = o.sec === 'S' ? a : b; for (let i = 0; i < o.hn; i++) for (const t of [Y, Y + H - f]) { const m = X + w * (i + 1) / (o.hn + 1) + (o.sec === 'C' && o.hn === 1 ? w * .1 : 0); v += rect(m - o.hd * s / 2, t, o.hd * s, f, cl === 'im' ? 'im' : 'ol sheet'); } } return v; };
  const fix = (x, d) => line(x, y - 34, x, y + 34, 'ol') + Array.from({ length: 6 }, (_, i) => line(x, y - 30 + i * 12, x + d * 8, y - 24 + i * 12)).join(''), pin = x => `<path class="ol sheet" d="M${x} ${y + h}l-9 15h18z"/>${line(x - 13, y + h + 18, x + 13, y + h + 18, 'ol')}`;
  const load = c.dist === 'u' ? Array.from({ length: 9 }, (_, i) => arrow(x0 + L * i / 8, y - 58, x0 + L * i / 8, y - h - 3)).join('') + line(x0, y - 58, x1, y - 58, 'fc') : arrow(c.sup === 'cn' ? x1 : x0 + L / 2, y - 66, c.sup === 'cn' ? x1 : x0 + L / 2, y - h - 3);
  const bow = c.sup === 'cn' ? `M${x0} ${y}Q${x0 + L * .5} ${y} ${x1} ${y + 44}` : `M${x0} ${y}Q${x0 + L / 2} ${y + 80} ${x1} ${y}`;
  return sheet(640, 300, '梁の図', `${rect(x0, y - h, L, 2 * h, 'ol fill')}${line(x0, y - h + 4, x1, y - h + 4)}${line(x0, y + h - 4, x1, y + h - 4)}<path class="cl" d="${bow}"/>${c.sup === 'cn' ? fix(x0, -1) : c.sup === 'ff' ? fix(x0, -1) + fix(x1, 1) : pin(x0 + 4) + pin(x1 - 4)}${load}${text((c.sup === 'cn' ? x1 - 8 : x0 + L / 2 + 10), c.dist === 'u' ? y - 66 : y - 54, `W ${num(c.W) ? `${c.W} kN` : '？'}`, 'rd', c.sup === 'cn' ? 'end' : 'start')}
    ${num(c.N) ? arrow(x1 + 40, y, x1 + 4, y) + text(x1 + 22, y - 8, `N ${c.N}`, 'rd') : ''}${dimH(x0, x1, 212, y + h + 22, ...D(p, n, 'L', 'L', '長さ'))}${sect(A, 'ol fill')}${ch ? over(sect(Z, 'im')) : ''}${text(sx, 24, '断面', 'cap')}
    ${dimV(y - A.H * s / 2, y + A.H * s / 2, sx - Math.max(A.B, Z.B) * s / 2 - 16, sx - A.B * s / 2 - 3, ...D(p, n, 'H', A.sec === 'P' ? 'φ' : '', '高さ'))}${A.sec === 'P' ? '' : dimH(sx - A.B * s / 2, sx + A.B * s / 2, 212, y + A.H * s / 2 + 4, ...D(p, n, 'B', '', '幅'))}
    ${A.sec === 'F' ? '' : note(sx, 240, ...D(p, n, 't1', 't1', '厚さ').slice(0, 4), 'middle', n.t1)}${A.sec === 'H' || A.sec === 'C' ? note(sx, 264, ...D(p, n, 't2', 't2', 'フランジの厚さ').slice(0, 4), 'middle', n.t2) : ''}`);
}

function rotor(p, n) {
  const c = p.load, R = c.kind === 'roller', ch = diffs(p).length, q = o => { const Dd = get(o, 'D', R ? 60 : 140), d = Math.min(get(o, 'd', Dd * .3), Dd); return { D: Dd, bw: get(o, 'bw', R ? 600 : Dd * .15), ts: Math.min(get(o, 'ts', Dd * .06), Dd * .45), d, Dh: Math.max(d, Math.min(get(o, 'Dh', d * 1.6), Dd)), kb: get(o, 'kb', keyFor(d)?.b || d * .28), kh: get(o, 'kh', keyFor(d)?.h || d * .2), kl: get(o, 'kl', d * 1.2) }; }, A = q(p.old), Z = q(n), Dm = Math.max(A.D, Z.D), y = 145;
  if (R) {
    const s = Math.min(150 / Dm, 150), bm = Math.max(A.bw, Z.bw), sx = 400 / bm, k = Math.min(90 / Dm, 2), body = (o, cl) => rect(40, y - o.D * k / 2, o.bw * sx, o.D * k, cl) + line(40, y - (o.D / 2 - o.ts) * k, 40 + o.bw * sx, y - (o.D / 2 - o.ts) * k, cl === 'im' ? 'im' : 'hid') + line(40, y + (o.D / 2 - o.ts) * k, 40 + o.bw * sx, y + (o.D / 2 - o.ts) * k, cl === 'im' ? 'im' : 'hid'), end = (o, cl) => circ(550, y, o.D * s / 2 * .95, cl) + circ(550, y, (o.D / 2 - o.ts) * s * .95, cl === 'im' ? 'im' : 'ol sheet');
    return sheet(640, 300, 'ローラーの図', `${body(A, 'ol fill')}${ch ? over(body(Z, 'im')) : ''}${line(24, y, 456, y, 'cl')}${Array.from({ length: 7 }, (_, i) => arrow(40 + A.bw * sx * i / 6, y - Dm * k / 2 - 40, 40 + A.bw * sx * i / 6, y - Dm * k / 2 - 3)).join('')}${text(40 + A.bw * sx / 2, y - Dm * k / 2 - 50, `W ${num(c.W) ? `${c.W} kN` : '？'}`, 'rd')}${end(A, 'ol fill')}${ch ? over(end(Z, 'im')) : ''}
      ${dimH(40, 40 + A.bw * sx, 240, y + A.D * k / 2 + 4, ...D(p, n, 'bw', '', '幅'))}${note(550, 250, ...D(p, n, 'D', 'φ', '外径').slice(0, 4), 'middle', n.D)}${note(550, 274, ...D(p, n, 'ts', 't', '筒の肉厚').slice(0, 4), 'middle', n.ts)}`);
  }
  const s = 200 / Dm, x = 210, sx = 480, face = (o, cl) => { const r = o.d * s / 2, b = o.kb * s, f = cl === 'im' ? 'im' : 'ol sheet'; return circ(x, y, o.D * s / 2, cl) + circ(x, y, o.Dh * s / 2, cl === 'im' ? 'im' : 'ol fill') + circ(x, y, r, f) + rect(x - b / 2, y - r - o.kh * s * .45, b, o.kh * s * .45 + 3, f); }, side = (o, cl) => rect(sx - o.kl * s / 2, y - o.Dh * s / 2, o.kl * s, o.Dh * s, cl) + rect(sx - o.bw * s / 2, y - o.D * s / 2, o.bw * s, o.D * s, cl) + line(sx - o.kl * s / 2, y - o.d * s / 2, sx + o.kl * s / 2, y - o.d * s / 2, cl === 'im' ? 'im' : 'hid') + line(sx - o.kl * s / 2, y + o.d * s / 2, sx + o.kl * s / 2, y + o.d * s / 2, cl === 'im' ? 'im' : 'hid');
  return sheet(640, 320, 'スプロケット・車輪の図', `${face(A, 'ol fill')}${ch ? over(face(Z, 'im')) : ''}${line(x - 118, y, x + 118, y, 'cl')}${line(x, y - 118, x, y + 118, 'cl')}${side(A, 'ol fill')}${ch ? over(side(Z, 'im')) : ''}${line(sx - 80, y, sx + 80, y, 'cl')}
    ${dimH(x - A.D * s / 2, x + A.D * s / 2, 292, y + 8, ...D(p, n, 'D', 'φ', '外径'))}${note(x, y + Math.max(A.d, Z.d) * s / 2 + 18, ...D(p, n, 'd', 'φ', '軸穴の径').slice(0, 4), 'middle', n.d)}${dimV(y - A.Dh * s / 2, y + A.Dh * s / 2, sx + Math.max(A.kl, A.bw, Z.kl) * s / 2 + 34, sx + A.kl * s / 2 + 3, ...D(p, n, 'Dh', 'φ', 'ボスの外径'))}${dimH(sx - A.kl * s / 2, sx + A.kl * s / 2, 292, y + A.Dh * s / 2 + 4, ...D(p, n, 'kl', '', 'キーの有効長さ'))}`);
}
const DRAW = { shaft, plate, frame, rotor };
export const partDrawing = p => DRAW[p.type](p, after(p));
