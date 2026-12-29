// なぞり：画像・DXF の上の点から、寸法（mm）を出す
// 縮尺 cal：{ t:'k', k }（DXF。1単位が何 mm）／{ t:'2', p:[2点], L }／{ t:'4', p:[左上,右上,右下,左下], W, H }（斜めの写真を、長方形をもとに直す）
export function solveLinear(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// 4点を4点へ写す（写真の傾きを直す）
function homography(from, to) {
  const s = Math.max(...from.flat().map(Math.abs)) || 1, A = [], b = [];
  from.forEach(([px, py], i) => { const x = px / s, y = py / s, [u, v] = to[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(u, v); });
  const h = solveLinear(A, b);
  return h && (([px, py]) => { const x = px / s, y = py / s, w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; });
}
// 画像の点 → mm（back：mm → 画像の点）。使えない縮尺なら null
export function mapper(cal, back = false) {
  if (!cal) return null;
  const flat = k => Number.isFinite(k) && k > 0 ? ([x, y]) => [x * (back ? 1 / k : k), y * (back ? 1 / k : k)] : null;
  if (cal.t === 'k') return flat(cal.k);
  if (cal.t === '2') return flat(cal.L / Math.hypot(cal.p[1][0] - cal.p[0][0], cal.p[1][1] - cal.p[0][1]));
  const P = cal.p, turn = P.map((a, i) => { const b = P[(i + 1) % 4], c = P[(i + 2) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); });
  if (!(cal.W > 0 && cal.H > 0) || !(turn.every(v => v > 1e-6) || turn.every(v => v < -1e-6))) return null;   // へこんだ四角・ねじれた順は使えない
  const to = [[0, 0], [cal.W, 0], [cal.W, cal.H], [0, cal.H]];
  return back ? homography(to, P) : homography(P, to);
}
export function circle3([a, b, c]) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const q = ([x, y]) => x * x + y * y, x = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, y = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}
// 印の寸法 mm（0.1 mm 単位。DXF は 0.001）。len：2点の長さ、cir：円の上の3点から直径、rad：同じ3点から半径
export function measure(mark, cal) {
  const f = mapper(cal);
  if (!f) return null;
  const q = mark.p.map(f), v = mark.t === 'len' ? Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) : (circle3(q)?.r ?? NaN) * (mark.t === 'cir' ? 2 : 1), e = cal.t === 'k' ? 1000 : 10;
  return Number.isFinite(v) && v > 0 && v < 1e7 ? Math.round(v * e) / e : null;
}
export const NEED = { len: 2, cir: 3, rad: 3 };
// なぞって入れたまま、手で直していない項目
export const tracedKeys = part => new Set(part.traces.flatMap(t => t.marks.filter(m => measure(m, t.cal) === part.old[m.f]).map(m => m.f)));
// 縮尺が変わったら、なぞりで入れた値だけを直す（手で直した値は、そのまま）
export function recal(part, t, cal) {
  for (const m of t.marks) { const a = measure(m, t.cal), b = measure(m, cal); if (b != null && (part.old[m.f] === a || part.old[m.f] === '')) part.old[m.f] = b; }
  t.cal = cal;
}
