// 2D の計算。座標は用紙上の mm（x 右向き、y 下向き）。回転は時計回り（画面で見て）、0/90/180/270。

export const rnd = (v, d = 3) => {
  const k = 10 ** d;
  const r = Math.round(v * k) / k;
  return r === 0 ? 0 : r;
};

// 図記号の中の点 p を、置いた位置へ。左右反転 → 回転 → 平行移動 の順
export function xform(inst, p) {
  let x = inst.mir ? -p[0] : p[0];
  let y = p[1];
  switch (((inst.rot || 0) % 360 + 360) % 360) {
    case 90: [x, y] = [-y, x]; break;
    case 180: [x, y] = [-x, -y]; break;
    case 270: [x, y] = [y, -x]; break;
    default: break;
  }
  return [rnd(x + inst.x), rnd(y + inst.y)];
}

// 角度（度、時計回り）も同じ変換に通す（文字・円弧の向き用）
export function xformAngle(inst, deg) {
  let a = inst.mir ? 180 - deg : deg;
  a += inst.rot || 0;
  return ((a % 360) + 360) % 360;
}

export function bboxOf(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export function distPointSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function onSegment(p, a, b, eps = 0.01) {
  return distPointSeg(p, a, b) <= eps;
}

export const samePt = (a, b, eps = 0.01) => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
