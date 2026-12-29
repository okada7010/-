// DXF（文字の形式）から、線・円・円弧・折れ線を取り出す。寸法・文字・ハッチングは読まない。y は下向きに直す
const UNIT = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const MAX = 60000;
export function parseDxf(text) {
  if (/^AutoCAD Binary DXF/.test(text)) throw new Error('バイナリの DXF は読めません。CAD で、テキスト（ASCII）の DXF にして保存してください。');
  if (/^AC10\d\d/.test(text)) throw new Error('DWG は読めません。CAD で DXF にして保存してください。');
  const L = text.split(/\r\n|\n|\r/), g = [];
  for (let i = 0; i + 1 < L.length; i += 2) g.push([parseInt(L[i], 10), L[i + 1].trim()]);
  let unit = 1; const blocks = {}, main = [];
  let sec = '', block = null, ent = null, wait = '';
  const put = () => { if (ent && (sec === 'ENTITIES' || block)) (block ? block.list : main).push(ent); ent = null; };
  for (let i = 0; i < g.length; i++) {
    const [c, v] = g[i];
    if (c === 0) {
      put();
      if (v === 'SECTION') { sec = g[i + 1]?.[0] === 2 ? g[i + 1][1] : ''; continue; }
      if (v === 'ENDSEC') { sec = ''; block = null; continue; }
      if (sec === 'BLOCKS' && v === 'BLOCK') { block = { x: 0, y: 0, list: [], head: true }; continue; }
      if (v === 'ENDBLK') { block = null; continue; }
      if (block) block.head = false;
      ent = { type: v, g: [] };
    } else if (sec === 'HEADER') { if (c === 9) wait = v; else if (wait === '$INSUNITS' && c === 70) unit = UNIT[parseInt(v, 10)] || 1; }
    else if (block?.head) { if (c === 2) blocks[v] = block; else if (c === 10) block.x = +v; else if (c === 20) block.y = +v; }
    else ent?.g.push([c, v]);
  }
  put();
  const out = [], one = (e, c, d = 0) => { const r = e.g.find(x => x[0] === c); return r ? +r[1] : d; };
  const add = p => { if (p.slice(1).every(Number.isFinite)) { if (out.length >= MAX) throw new Error('DXF の図形が多すぎます。要る部分だけを残した DXF にしてください。'); out.push(p); } };
  const bulge = (T, a, b, q) => {   // 折れ線の円弧
    if (!q) { add(['l', ...T(a), ...T(b)]); return; }
    const dx = b[0] - a[0], dy = b[1] - a[1], k = (1 - q * q) / (4 * q), cx = (a[0] + b[0]) / 2 - dy * k, cy = (a[1] + b[1]) / 2 + dx * k, r = Math.hypot(a[0] - cx, a[1] - cy);
    let s = Math.atan2(a[1] - cy, a[0] - cx), e = Math.atan2(b[1] - cy, b[0] - cx); if (q < 0) [s, e] = [e, s];
    arc(T, cx, cy, r, s, e);
  };
  // 円弧。拡大が縦横で違う・裏返しのときも、点を写してから作る
  const arc = (T, x, y, r, s, e) => { while (e <= s + 1e-9) e += 2 * Math.PI; const P = t => T([x + r * Math.cos(t), y + r * Math.sin(t)]), [cx, cy] = T([x, y]), a = P(s), m = P((s + e) / 2), b = P(e); add(['a', cx, cy, Math.hypot(a[0] - cx, a[1] - cy), ...a, ...m, ...b]); };
  const walk = (es, T, depth) => {
    let poly = null;
    const flush = () => { if (poly) { const { v, closed } = poly; for (let i = 0; i + 1 < v.length + (closed ? 1 : 0); i++) bulge(T, v[i], v[(i + 1) % v.length], v[i][2]); } poly = null; };
    for (const e of es) {
      if (e.type === 'VERTEX' && poly) { poly.v.push([one(e, 10), one(e, 20), one(e, 42)]); continue; }
      if (e.type === 'SEQEND') { flush(); continue; }
      flush();
      if (one(e, 60) === 1) continue;   // 見えない図形
      const x = one(e, 10), y = one(e, 20);
      if (e.type === 'LINE') add(['l', ...T([x, y]), ...T([one(e, 11), one(e, 21)])]);
      else if (e.type === 'CIRCLE') { const c = T([x, y]), q = T([x + one(e, 40), y]); add(['c', ...c, Math.hypot(q[0] - c[0], q[1] - c[1])]); }
      else if (e.type === 'ARC') arc(T, x, y, one(e, 40), one(e, 50) * Math.PI / 180, one(e, 51) * Math.PI / 180);
      else if (e.type === 'LWPOLYLINE') { const v = []; for (const [c, t] of e.g) { if (c === 10) v.push([+t, 0, 0]); else if (c === 20 && v.length) v.at(-1)[1] = +t; else if (c === 42 && v.length) v.at(-1)[2] = +t; } poly = { v, closed: one(e, 70) & 1 }; flush(); }
      else if (e.type === 'POLYLINE') poly = { v: [], closed: one(e, 70) & 1 };
      else if (e.type === 'INSERT' && depth < 6) {
        const b = blocks[e.g.find(r => r[0] === 2)?.[1]]; if (!b) continue;
        const sx = one(e, 41, 1), sy = one(e, 42, 1), a = one(e, 50) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
        walk(b.list, ([px, py]) => { const u = (px - b.x) * sx, w = (py - b.y) * sy; return T([x + u * cs - w * sn, y + u * sn + w * cs]); }, depth + 1);
      }
    }
    flush();
  };
  walk(main, p => [p[0], -p[1]], 0);
  if (!out.length) throw new Error('DXF から、線や円を読み取れませんでした。');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const see = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of out) if (p[0] === 'c') { see(p[1] - p[3], p[2] - p[3]); see(p[1] + p[3], p[2] + p[3]); } else for (let i = p[0] === 'a' ? 4 : 1; i < p.length; i += 2) see(p[i], p[i + 1]);
  // 左上を 0 にそろえる（座標が大きいと、画面の線がずれるため）
  const R = v => Math.round(v * 1e6) / 1e6;
  for (const p of out) for (let i = 1; i < p.length; i++) if (!(p[0] !== 'l' && i === 3)) p[i] = R(p[i] - ((p[0] === 'l' || i < 3 ? i % 2 : (i + 1) % 2) ? x0 : y0));
  return { unit, w: R(x1 - x0) || 1, h: R(y1 - y0) || 1, prims: out };
}
