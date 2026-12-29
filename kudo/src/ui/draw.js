// 図面：入れた寸法のとおりに描く（SVG の文字列）。分からない寸法は、仮の形で描いて「？」を付ける。
// 線の決まり：太い線＝外形、細い線＝寸法、一点鎖線＝中心線、二点鎖線（橙）＝新しい品
import { fmt, isBlank } from '../core/calc.js';
import { CHAINS, RAILS, keyFor } from '../core/tables.js';
import { pitchDia } from '../core/chain.js';

export const n1 = v => Math.round(v * 10) / 10;
export const num = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const line = (x1, y1, x2, y2, c = 'th') => `<line class="${c}" x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}"/>`;
export const rect = (x, y, w, h, c = 'ol', r = 0) => `<rect class="${c}" x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(w, .5))}" height="${n1(Math.max(h, .5))}" rx="${r}"/>`;
export const circ = (x, y, r, c = 'ol') => `<circle class="${c}" cx="${n1(x)}" cy="${n1(y)}" r="${n1(Math.max(r, .5))}"/>`;
export const text = (x, y, s, c = '', a = 'middle') => `<text class="${c}" x="${n1(x)}" y="${n1(y)}" text-anchor="${a}">${s}</text>`;
export const arrow = (x1, y1, x2, y2, c = 'fc') => { const L = Math.hypot(x2 - x1, y2 - y1) || 1, u = (x2 - x1) / L, v = (y2 - y1) / L, bx = x2 - u * 9, by = y2 - v * 9; return `${line(x1, y1, bx, by, c)}<path class="${c}h" d="M${n1(x2)} ${n1(y2)}L${n1(bx - v * 4)} ${n1(by + u * 4)}L${n1(bx + v * 4)} ${n1(by - u * 4)}z"/>`; };
const tick = (x, y, dx, dy) => `<path class="dh" d="M${n1(x)} ${n1(y)}L${n1(x + dx * 8 - dy * 2.6)} ${n1(y + dy * 8 - dx * 2.6)}L${n1(x + dx * 8 + dy * 2.6)} ${n1(y + dy * 8 + dx * 2.6)}z"/>`;
// 寸法。f：押すと移る入力欄（data-k）。v が空なら「？」。alt：新しい品の値（違うときだけ出す）
const label = (name, v, alt) => `${name ? name + ' ' : ''}${num(v) || v === 0 ? fmt(v) : '？'}${alt != null && num(alt) && alt !== v ? `<tspan class="alt" dx="5">${fmt(alt)}</tspan>` : ''}`;
const wrap = (f, v, s, title) => `<g class="dim${isBlank(v) || (!num(v) && v !== 0) ? ' unk' : ''}" ${f ? `data-f="${f}" tabindex="0" role="button" aria-label="${title}を入れる"` : ''}>${s}</g>`;
export const dimH = (x1, x2, y, from, name, v, f, title, alt) => { const m = (x1 + x2) / 2; return wrap(f, v, `${line(x1, from, x1, y + 4)}${line(x2, from, x2, y + 4)}${line(x1, y, x2, y)}${tick(x1, y, 1, 0)}${tick(x2, y, -1, 0)}<rect class="hit" x="${n1(m - 45)}" y="${n1(y - 19)}" width="90" height="26"/>${text(m, y - 5, label(name, v, alt))}`, title); };
export const dimV = (y1, y2, x, from, name, v, f, title, alt) => { const m = (y1 + y2) / 2; return wrap(f, v, `${line(from, y1, x + 4, y1)}${line(from, y2, x + 4, y2)}${line(x, y1, x, y2)}${tick(x, y1, 0, 1)}${tick(x, y2, 0, -1)}<g transform="rotate(-90 ${n1(x)} ${n1(m)})"><rect class="hit" x="${n1(x - 45)}" y="${n1(m - 19)}" width="90" height="26"/>${text(x, m - 5, label(name, v, alt))}</g>`, title); };
export const note = (x, y, name, v, f, title, a = 'middle', alt) => wrap(f, v, `<rect class="hit" x="${n1(a === 'start' ? x - 6 : a === 'end' ? x - 94 : x - 50)}" y="${n1(y - 15)}" width="100" height="22"/>${text(x, y, label(name, v, alt), '', a)}`, title);
export const balloon = (no, x, y, tx, ty) => `<g class="bl" data-g="${no}">${line(x, y, tx, ty)}${circ(tx, ty, 2, 'bd')}${circ(x, y, 11, 'bc')}${text(x, y + 4.5, no)}</g>`;
export const sheet = (w, h, title, body, cls = '') => `<svg class="dwg ${cls}" viewBox="0 0 ${w} ${h}" role="group" aria-label="${title}">${body}</svg>`;
const val = (rows, id) => rows.find(r => r.id === id)?.value ?? null;

const N = 24;   // 開いたとき、チェーンが送られるリンク数（歯車の回り方と合わせる）
function sprocket(x, y, z, p, s, id) {
  const rp = pitchDia(p, z) / 2 * s, ro = rp + .32 * p * s, rr = rp - .3 * p * s, st = 2 * Math.PI / z, pts = [];
  for (let k = 0; k < z; k++) for (const [r, a] of [[rr, .32], [rr, .68], [ro, .87], [ro, 1.13]]) { const t = (k + a) * st - Math.PI / 2; pts.push(`${n1(x + r * Math.cos(t))} ${n1(y + r * Math.sin(t))}`); }
  const holes = rr > 34 ? [0, 1, 2, 3, 4].map(k => circ(x + rr * .62 * Math.cos(k * 1.2566), y + rr * .62 * Math.sin(k * 1.2566), rr * .15, 'hole')).join('') : '';
  return `<g class="spin" style="transform-origin:${n1(x)}px ${n1(y)}px;--turn:${n1(N / z * 360)}deg"><path class="ol fill" d="M${pts.join('L')}z"/>${holes}</g>${circ(x, y, rp, 'cl')}<g class="spin" style="transform-origin:${n1(x)}px ${n1(y)}px;--turn:${n1(N / z * 360)}deg" id="${id}">`;
}
const bore = (x, y, r) => `${circ(x, y, r, 'ol sheet')}${rect(x - r * .28, y - r * 1.3, r * .56, r * .5, 'ol sheet')}</g>`;
export const cross = (x, y, r) => line(x - r, y, x + r, y, 'cl') + line(x, y - r, x, y + r, 'cl');

export function chainDrawing(o, rows) {
  const p = CHAINS[o.size]?.p || 25.4, int = (v, d) => { const x = num(v); return x ? clamp(Math.round(x), 6, 90) : d; }, z2 = int(o.z2, 19), pw = o.mode !== 'force', F = val(rows, 'b.F'), d2 = pitchDia(p, z2);
  if (!pw) {   // 張力を直接入れるとき：上のスプロケットから吊る
    const s = Math.min(1.4, 110 / d2), x = 300, y = 96, r = d2 / 2 * s;
    return sheet(640, 320, 'チェーンの図', `<path class="chain" style="--p:${n1(p * s)};--w:${n1(p * s * .55)}" d="M${n1(x - r)} 250V${y}A${n1(r)} ${n1(r)} 0 0 1 ${n1(x + r)} ${y}V230"/>${sprocket(x, y, z2, p, s, 's2')}${bore(x, y, clamp((num(o.sd) || 40) / 2 * s, 5, r * .55))}${cross(x, y, r + 22)}
      ${rect(x - r - 40, 250, 80, 40, 'ol fill')}${text(x - r, 275, '荷')}${arrow(x + r, 230, x + r, 292)}${note(x + r + 16, 270, 'F', o.F0, 'b.F0', 'チェーンの張力', 'start')}${text(x + r + 80, 270, 'kN', '', 'start')}
      ${note(x + r + 40, y - 30, 'Z2', o.z2, 'b.z2', '従動側の歯数', 'start')}${balloon(1, x + r + 70, 210, x + r, 240)}${balloon(2, x - r - 70, 150, x - r, 170)}`, 'run');
  }
  const z1 = int(o.z1, 13), d1 = pitchDia(p, z1), real = o.lk === 'on' ? num(o.C) : null, min = (d1 + d2) / 2 + p, C = clamp(real || (d1 + d2) * 1.25, min, (d1 + d2) * 4), s = Math.min(480 / (C + (d1 + d2) / 2), 170 / Math.max(d1, d2));
  const r1 = d1 / 2 * s, r2 = d2 / 2 * s, c = C * s, x1 = 320 - (c + r1 + r2) / 2 + r1, x2 = x1 + c, y = 142, sb = (r2 - r1) / c, cb = Math.sqrt(1 - sb * sb), P = (x, r, k) => `${n1(x - r * sb)} ${n1(y + k * r * cb)}`, own = o.side === '1', sr = (num(o.sd) || 40) / 2 * s;
  const low = y + Math.max(r1, r2) + 18;
  return sheet(640, 320, 'チェーンの図', `<path class="chain" style="--p:${n1(p * s)};--w:${n1(p * s * .55)}" d="M${P(x1, r1, -1)}L${P(x2, r2, -1)}A${n1(r2)} ${n1(r2)} 0 ${r2 >= r1 ? 1 : 0} 1 ${P(x2, r2, 1)}L${P(x1, r1, 1)}A${n1(r1)} ${n1(r1)} 0 ${r1 > r2 ? 1 : 0} 1 ${P(x1, r1, -1)}z"/>
    ${sprocket(x1, y, z1, p, s, 's1')}${bore(x1, y, clamp(own ? sr : r1 * .3, 4, r1 * .55))}${sprocket(x2, y, z2, p, s, 's2')}${bore(x2, y, clamp(own ? r2 * .3 : sr, 4, r2 * .55))}${cross(x1, y, r1 + 16)}${cross(x2, y, r2 + 16)}
    ${dimH(x1, x2, low + 26, y + 6, 'C', o.lk === 'on' ? o.C : null, o.lk === 'on' ? 'b.C' : 'b.lk', '軸の心間距離')}
    ${note(x1, y - r1 - 24, 'Z1', o.z1, 'b.z1', '駆動側の歯数')}${note(x2, y - r2 - 24, 'Z2', o.z2, 'b.z2', '従動側の歯数')}
    ${text(x1, low + 58, `駆動側${own ? '（調べる軸）' : ''}`, 'cap')}${text(x2, low + 58, `従動側${own ? '' : '（調べる軸）'}`, 'cap')}
    ${F ? `${arrow((x1 + x2) / 2 + 34, y + (r1 + r2) / 2 - 16, (x1 + x2) / 2 - 34, y + (r1 + r2) / 2 - 16)}${text((x1 + x2) / 2, y + (r1 + r2) / 2 - 24, `F ${fmt(F, 'kN')}`, 'rd')}` : ''}
    ${balloon(1, Math.max(18, x1 - r1 - 44), y - 34, x1 - r1 * .5, y - r1 * .2)}${balloon(2, (x1 + x2) / 2, 22, (x1 + x2) / 2, y - (r1 + r2) / 2)}`, 'run');
}

export function shaftDrawing(o, rows, k) {
  const over = o.sup === 'over', L = num(o.sL) || 180, a = num(o.sa) || (over ? 70 : 90), d = num(o.sd) || 50, bad = !over && a >= L, aa = bad ? L * .5 : a, tot = over ? L + aa : L, s = Math.min(400 / tot, 90 / d), y = 104, w = tot * s, x0 = 320 - w / 2 + (over ? aa * s : 0), xb = x0 + L * s, xl = over ? x0 - aa * s : x0 + aa * s, r = clamp(d * s / 2, 5, 44);
  const F = val(rows, k === 'a' ? 'a.Rmax' : 'b.F') ?? (k === 'b' ? num(o.F0) : null), big = k === 'a' ? clamp((num(o.D) || 250) * s / 2, r + 14, 74) : clamp(r * 2, r + 14, 70), hw = k === 'a' ? clamp((num(o.bw) || 60) * s / 2, 8, 50) : 9;
  const kl = clamp((num(o.kl) || 40) * s / 2, 5, 60), kb = (num(o.kb) || keyFor(d)?.b || 10) * s / 2, g = k === 'a' ? 4 : 6, up = k === 'a';
  const brg = x => rect(x - 11, y - r - 17, 22, 17, 'ol sheet') + rect(x - 11, y + r, 22, 17, 'ol sheet') + [[-1, y - r - 17], [1, y + r]].map(([, t]) => line(x - 11, t, x + 11, t + 17) + line(x + 11, t, x - 11, t + 17)).join('');
  const xs = Math.min(xl, x0) - 34, xe = xb + 34, bm = 226, mh = 40, M = over ? [[xl, 0], [x0, mh], [xb, 0]] : [[x0, 0], [xl, mh], [xb, 0]];
  return sheet(640, 320, '軸の図', `${rect(xl - hw, y - big, hw * 2, big * 2, 'ol fill')}${rect(xs, y - r, xe - xs, r * 2, 'ol sheet')}${o.kw === 'なし' ? '' : rect(xl - kl, y - kb, kl * 2, kb * 2, 'ol key', n1(kb))}${brg(x0)}${brg(xb)}${line(xs - 14, y, xe + 14, y, 'cl')}
    ${up ? arrow(xl, y + big + 34, xl, y + big + 4) : arrow(xl, y - big - 32, xl, y - big - 4)}${F ? text(xl + 12, up ? y + big + 26 : y - big - 16, `F ${fmt(F, 'kN')}`, 'rd', 'start') : ''}
    ${note(xe + 12, y - r - 8, 'φ', o.sd, `${k}.sd`, '軸径', 'start')}
    <path class="bmd" d="M${M.map(([x, m]) => `${n1(x)} ${bm + m}`).join('L')}z"/>${line(xs, bm, xe, bm)}${text(xs - 6, bm + 5, '曲げ', 'cap', 'end')}
    ${dimH(Math.min(xl, x0), Math.max(xl, x0), 290, bm + 4, 'a', o.sa, `${k}.sa`, '軸受から荷重までの距離')}${over ? dimH(x0, xb, 290, bm + 4, 'L', o.sL, `${k}.sL`, '軸受の間隔') : dimH(x0, xb, 312, bm + 4, 'L', o.sL, `${k}.sL`, '軸受の間隔')}
    ${balloon(g, xe + 30, y + 40, xe - 8, y + r * .5)}${o.kw === 'なし' ? '' : balloon(g + 1, xl - 52, y - big - 16, xl - kl * .5, y)}${balloon(g + 2, xb + 40, y - r - 44, xb + 6, y - r - 9)}`);
}

export function craneDrawing(o, rows) {
  const Lw = num(o.Lw) || 2800, x1 = num(o.x1) ?? Lw * .46, x2 = num(o.x2) ?? Lw * .5, h1 = num(o.h1) ?? Lw * 1.2, h2 = num(o.h2) ?? Lw * 2.4, D = num(o.D) || Lw * .09;
  const H = Math.max(h1, h2) * 1.08, s = Math.min(230 / Lw, 235 / H), g = 282, L = Lw * s, xa = 210 - L / 2, xb = xa + L, r = clamp(D * s / 2, 8, 20), base = g - 2 * r - 4, mx = clamp(xa + x1 * s, xa + 12, xb - 12), Y = h => clamp(g - h * s, 26, base - 16), cg = (x, y) => `${circ(x, y, 7, 'ol sheet')}<path class="cgf" d="M${n1(x)} ${n1(y)}v-7a7 7 0 0 1 7 7zM${n1(x)} ${n1(y)}v7a7 7 0 0 1 -7 -7z"/>`;
  const top = Math.min(Y(H), Y(h2) - 24), R = val(rows, 'a.Rmax'), load = o.m2 !== 0, dr = i => o.dr === 'both' || o.dr === String(i), wh = (x, i) => `${circ(x, g - r, r, dr(i) ? 'ol drv' : 'ol fill')}${circ(x, g - r, 2.5, 'bd')}`;
  const lx = xa + x2 * s, rail = RAILS[o.rail] || num(o.rb), bw = num(o.bw) || 60, hd = rail || 50, q = Math.min(2.2, 92 / Math.max(bw, hd)), cx = 535, ry = 196, rr = clamp((num(o.rr) || 0) * q, 0, hd * q / 2 - 1), crown = num(o.rc) ? 5 : 0, hw = hd * q / 2;
  return sheet(640, 340, '走行部の図', `${line(40, g, 385, g, 'ol')}${Array.from({ length: 17 }, (_, i) => line(46 + i * 21, g + 8, 54 + i * 21, g)).join('')}
    ${rect(xa - 22, base - 12, L + 44, 14, 'ol fill')}${wh(xa, 1)}${wh(xb, 2)}${rect(mx - 6, top, 12, base - 12 - top, 'ol fill')}
    ${load ? rect(Math.min(lx, mx) - 20, Y(h2) + 12, Math.abs(lx - mx) + 40, 5, 'ol fill') + rect(lx - 17, Y(h2) - 12, 34, 24, 'ol sheet') : ''}${cg(mx, Y(h1))}${load ? cg(lx, Y(h2)) : ''}
    ${note(mx + 14, Y(h1) - 7, 'm1', o.m1, 'a.m1', '機体の質量', 'start')}${load ? note(lx + 24, Y(h2) - 14, 'm2', o.m2, 'a.m2', '荷の質量', 'start') : ''}
    ${load ? dimV(Y(h2), g, 26, lx - 20, 'h2', o.h2, 'a.h2', '荷の重心の高さ') : ''}${dimV(Y(h1), g, 366, mx + 8, 'h1', o.h1, 'a.h1', '機体の重心の高さ')}${dimH(xa, xb, 318, g + 10, 'Lw', o.Lw, 'a.Lw', 'ホイールベース')}
    ${o.v ? arrow(mx + 22, base - 32, mx + 66, base - 32) + text(mx + 44, base - 40, `${fmt(num(o.v), 'm/min')}`, 'rd') : ''}
    ${balloon(1, 60, base - 40, xa - 14, base - 6)}${balloon(3, xa - 48 > 40 ? xa - 48 : 60, base + 12, xa - r * .7, g - r)}
    ${line(410, 20, 410, 320, 'fr')}${text(cx, 26, '車輪とレールの当たり', 'cap')}
    ${rect(cx - bw * q / 2, 62, bw * q, ry - 62, 'ol fill')}${line(cx, 66, cx, 298, 'cl')}
    <path class="ol sheet" d="M${n1(cx - hw)} ${n1(ry + rr + crown)}Q${n1(cx - hw)} ${n1(ry + crown)} ${n1(cx - hw + rr)} ${n1(ry + crown)}Q${cx} ${n1(ry - crown)} ${n1(cx + hw - rr)} ${n1(ry + crown)}Q${n1(cx + hw)} ${n1(ry + crown)} ${n1(cx + hw)} ${n1(ry + rr + crown)}V${ry + 34}L${cx + 9} ${ry + 46}V${ry + 74}H${n1(cx + hw * 1.1)}V${ry + 86}H${n1(cx - hw * 1.1)}V${ry + 74}H${cx - 9}V${ry + 46}L${n1(cx - hw)} ${ry + 34}z"/>
    ${dimH(cx - bw * q / 2, cx + bw * q / 2, 56, 62, '幅', o.bw, 'a.bw', '車輪の踏面の幅')}${note(cx, 120, 'φ', o.D, 'a.D', '車輪の踏面の径')}
    ${arrow(cx - Math.max(hw, bw * q / 2) - 24, ry - 44, cx - Math.max(hw, bw * q / 2) - 24, ry - 4)}${R ? text(cx - bw * q / 2 - 7, ry - 52, fmt(R, 'kN'), 'rd', 'end') : ''}${text(cx, 316, rail ? `頭部の幅 ${fmt(rail)}` : 'レールを選ぶ', rail ? 'cap' : 'cap unkt')}`);
}

// 取り合い：既設（太い線）に、新しい品（二点鎖線）を、軸の中心で重ねる
export function fitDrawing(c, cand) {
  const o = c.old, L0 = num(o.L) || 480, W0 = num(o.W) || 210, T0 = num(o.T) || 260;
  const shape = (v, mount, back) => {
    const g = (k, d) => num(v[k]) || num(back?.[k]) || d, L = g('L', L0), W = g('W', W0), T = g('T', T0), H = Math.min(g('H', T * .42), T * .95), sl = mount === 'hollow' ? 0 : Math.min(g('sl', L * .13), L * .5), e = g('e', sl + L * .05), pa = g('pa', L * .33);
    return { mount, L, W, T, H, sl, e, pa, pb: g('pb', W * .8), d: g(mount === 'hollow' ? 'd2' : 'd', 35), kb: g('kb', 10), pcd: g('pcd', W * .8), sp: g('sp', W * .6), hd: g('hd', 13), hn: clamp(Math.round(g('hn', 4)), 2, 12), hl: g('hl', L * .35), ta: g('ta', T * .6) };
  };
  const A = shape(o, c.mount), Z = cand && shape(cand.v, cand.mount, o), all = [A, Z].filter(Boolean);
  const up = Math.max(...all.map(x => x.mount === 'foot' ? x.T - x.H : x.T / 2)), dn = Math.max(...all.map(x => x.mount === 'foot' ? x.H : x.mount === 'hollow' ? Math.max(x.T / 2, x.ta + 12) : x.T / 2)), Lm = Math.max(...all.map(x => x.L)), Wm = Math.max(...all.map(x => Math.max(x.W, x.mount === 'foot' ? x.pb + 24 : x.mount === 'flange' ? x.pcd + 24 : 0)));
  const s = Math.min(340 / Lm, 150 / Wm, 190 / (up + dn)), x0 = 64, fx = 545, y = 44 + up * s;
  const one = (q, k) => {
    const t = q.mount === 'foot' ? (q.T - q.H) * s : q.T / 2 * s, b = q.mount === 'foot' ? q.H * s : q.T / 2 * s, X = v => x0 + v * s, gl = q.mount === 'hollow' ? q.hl : (q.L - q.sl) * .4, gx = q.sl, r = q.d / 2 * s, mh = Math.min(t, b, q.W / 2 * s) * .78, f = k === 'ol' ? 'ol fill' : k, w = q.W / 2 * s, ft = 9 * Math.min(1, s * 2);
    let a = `${q.mount === 'hollow' ? '' : rect(X(0), y - r, q.sl * s, r * 2, k === 'ol' ? 'ol sheet' : k)}${rect(X(gx), y - t, gl * s, t + b - (q.mount === 'foot' ? ft : 0), f, 3)}${rect(X(gx + gl), y - mh, (q.L - gx - gl) * s, mh * 2, f, 4)}`;
    let v = `${rect(fx - w, y - t, w * 2, t + b - (q.mount === 'foot' ? ft : 0), f, 3)}`;
    if (q.mount === 'foot') { a += rect(X(Math.min(q.e, gx) - 16), y + b - ft, (Math.max(q.e + q.pa, gx + gl) - Math.min(q.e, gx) + 32) * s, ft, f) + line(X(q.e), y + b - 18, X(q.e), y + b + 8, 'cl') + line(X(q.e + q.pa), y + b - 18, X(q.e + q.pa), y + b + 8, 'cl'); const p = q.pb / 2 * s; v += rect(fx - Math.max(w, p + 10), y + b - ft, Math.max(w, p + 10) * 2, ft, f) + line(fx - p, y + b - 18, fx - p, y + b + 8, 'cl') + line(fx + p, y + b - 18, fx + p, y + b + 8, 'cl'); }
    if (q.mount === 'flange') { const R = (q.pcd / 2 + q.hd) * s; a += rect(X(q.sl) - 3, y - R, 10, R * 2, f) + rect(X(q.sl) - 7, y - q.sp / 2 * s, 4, q.sp * s, k); v += circ(fx, y, R, f) + circ(fx, y, q.pcd / 2 * s, 'cl') + circ(fx, y, q.sp / 2 * s, k) + Array.from({ length: q.hn }, (_, i) => { const u = (i + .5) * 2 * Math.PI / q.hn; return circ(fx + q.pcd / 2 * s * Math.cos(u), y + q.pcd / 2 * s * Math.sin(u), Math.max(2, q.hd / 2 * s), k === 'ol' ? 'ol sheet' : k); }).join(''); }
    if (q.mount === 'hollow') { a += line(X(gx) - 10, y - r, X(gl) + 10, y - r, 'hid') + line(X(gx) - 10, y + r, X(gl) + 10, y + r, 'hid'); v += line(fx, y, fx, y + q.ta * s, 'cl') + circ(fx, y + q.ta * s, 5, k === 'ol' ? 'ol sheet' : k); }
    v += circ(fx, y, r, k === 'ol' ? 'ol sheet' : k) + rect(fx - q.kb / 2 * s, y - r - 2, q.kb * s, 4, k === 'ol' ? 'ol key' : k);
    return a + v;
  };
  const low = y + dn * s, X = v => x0 + v * s, cv = cand?.mount === c.mount ? cand.v : cand ? { L: cand.v.L, W: cand.v.W, T: cand.v.T } : {}, m = c.mount, d = (k, t, fn, name = '') => fn(name, o[k], `c.old.${k}`, t, cv[k]);
  return sheet(640, 330, '取り合いの図', `${one(A, 'ol')}${Z ? `<g class="new">${one(Z, 'im')}</g>` : ''}${line(x0 - 22, y, x0 + Lm * s + 16, y, 'cl')}${line(fx - 92, y, fx + 88, y, 'cl')}${line(fx, y - up * s - 10, fx, low + 8, 'cl')}
    ${m === 'hollow' ? '' : d('d', '出力軸の径', (n, ...r) => note(x0 - 4, y - A.d / 2 * s - 12, n, ...r.slice(0, 3), 'middle', r[3]), 'φ')}${m === 'hollow' ? d('d2', '中空軸の穴の径', (n, ...r) => note(fx, y - A.d / 2 * s - 12, n, ...r.slice(0, 3), 'middle', r[3]), 'φ') : ''}
    ${m === 'foot' ? d('H', '芯高', (n, ...r) => dimV(y, y + A.H * s, 28, x0 - 4, n, ...r), 'H') + d('pa', '取付穴のピッチ', (n, ...r) => dimH(X(A.e), X(A.e + A.pa), low + 34, low + 6, n, ...r)) + d('e', '軸の先から取付穴まで', (n, ...r) => dimH(X(0), X(A.e), low + 34, y + 10, n, ...r)) + d('pb', '取付穴のピッチ（軸と直角）', (n, ...r) => dimH(fx - A.pb / 2 * s, fx + A.pb / 2 * s, low + 34, low + 6, n, ...r)) : ''}
    ${m === 'flange' ? d('pcd', 'PCD', (n, ...r) => note(fx, low + 24, n, ...r.slice(0, 3), 'middle', r[3]), 'PCD') + d('sl', '軸の出の長さ', (n, ...r) => dimH(X(0), X(A.sl), low + 34, y + 10, n, ...r)) : ''}${m === 'hollow' ? d('ta', 'トルクアームの穴まで', (n, ...r) => dimV(y, y + A.ta * s, 456, fx - 8, n, ...r)) + d('hl', '中空軸の長さ', (n, ...r) => dimH(X(0), X(A.hl), low + 34, y + 10, n, ...r)) : ''}
    ${d('L', '全長', (n, ...r) => dimH(X(0), X(A.L), low + 66, y + 10, n, ...r), 'L')}${d('W', '全幅', (n, ...r) => dimH(fx - A.W / 2 * s, fx + A.W / 2 * s, low + 66, low + 6, n, ...r), 'W')}${d('T', '全高', (n, ...r) => dimV(y - (m === 'foot' ? A.T - A.H : A.T / 2) * s, y + (m === 'foot' ? A.H : A.T / 2) * s, 440, X(A.L) + 4, n, ...r), 'T')}`);
}
