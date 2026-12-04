// DXF（ASCII）を読んで、ページに置く「下絵」の形にする。
// 流れ：decodeDxf（バイト列→文字列）→ parseDxf（構造）→ flattenDxf（DXF 座標の形）→ placeShapes（用紙の座標）
import { DRAFT_MAX, DRAFT_POLY_MAX } from './model.js';

export const DXF_MAX_BYTES = 20 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_WORK = 3_000_000;   // 図形をたどる回数の上限
const MAX_POINTS = 600_000;   // 点の合計の上限
const ARC_STEPS = 48; // 1 周の分割

// ---------- 文字コード ----------
const CODEPAGES = { ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5', ANSI_1252: 'windows-1252' };

// DWG（AutoCAD の専用の形式）かどうか：先頭が「AC10xx」で、文字の DXF ではない
export function isDwg(bytes) {
  if (!bytes || bytes.length < 6) return false;
  // 先頭が「AC10xx」で、その次が 0（DWG の見出し）。文字のファイルなら、ここは空白か改行になる
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 6));
  return /^AC10\d\d$/.test(head) && bytes.length > 6 && bytes[6] === 0;
}

export function decodeDxf(bytes) {
  if (!bytes || !bytes.length) throw new Error('ファイルが空です');
  if (bytes.length > DXF_MAX_BYTES) throw new Error('ファイルが大きすぎます（20MB まで）。AutoCAD で要らない画層・ブロックを消してから保存してください');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('バイナリ形式の DXF は読めません。AutoCAD で「DXF（ASCII）」を選んで保存してください');
  if (isDwg(bytes)) throw new Error('DWG は読めません。AutoCAD で「名前を付けて保存」→ 種類「DXF」で保存してから読み込んでください');
  const ver = /\$ACADVER\s+1\s+(AC\d{4})/.exec(head);
  const cp = /\$DWGCODEPAGE\s+3\s+(\S+)/.exec(head);
  let encoding = null;
  if (ver && ver[1] >= 'AC1021') encoding = 'utf-8';
  else if (cp && CODEPAGES[cp[1].toUpperCase()]) encoding = CODEPAGES[cp[1].toUpperCase()];
  else if (cp && /^ANSI_125\d$/i.test(cp[1])) encoding = 'windows-1252';
  if (encoding) {
    try { return { text: new TextDecoder(encoding).decode(bytes).replace(/^﻿/, ''), encoding }; } catch (e) { /* 知らない文字コードなら下へ */ }
  }
  // 手がかりなし：UTF-8 として読め、だめなら Shift_JIS
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''), encoding: 'utf-8' }; } catch (e) { /* 下へ */ }
  return { text: new TextDecoder('shift_jis').decode(bytes), encoding: 'shift_jis' };
}

// 文字の中の記号：\U+XXXX、%%d（°）、%%p（±）、%%c（φ）、%%u・%%o（下線・上線の切り替え）
export function decodeText(s) {
  return String(s)
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%([dDpPcCuUoO%]|\d{3})/g, (_, c) => {
      const k = c.toLowerCase();
      if (k === 'd') return '°';
      if (k === 'p') return '±';
      if (k === 'c') return 'φ';
      if (k === '%') return '%';
      if (k === 'u' || k === 'o') return '';
      return String.fromCharCode(Number(c));
    });
}

// MTEXT の書式を取る（\P＝改行）
export function cleanMtext(s) {
  // ^I（タブ）・^J（改行）・^M、段落の書式（\\pxqc; など）も取る。改行は大文字の \\P（と \\N・\\X）だけ
  const t = decodeText(s).replace(/\^I|\t/g, ' ').replace(/\^J/g, '\n').replace(/\^M/g, '');
  return t.replace(/\\(?:([\\{}])|(~)|([PNX])|p[^;]*;|[LlOoKk]|[fFHhCcAaWwQqTt][^;]*;|[Ss]([^;]*);)|[{}]/g, (m, lit, sp, nl, stack) => {
    if (lit) return lit;
    if (sp) return ' ';
    if (nl) return '\n';
    if (stack !== undefined) return stack.replace(/\^/g, '/').replace(/#/g, '/');
    return '';
  });
}

// ---------- 構造 ----------
class Rec {
  constructor(type) { this.type = type; this.p = []; }
  get(code) { for (const [c, v] of this.p) if (c === code) return v; return undefined; }
  all(code) { const out = []; for (const [c, v] of this.p) if (c === code) out.push(v); return out; }
  num(code, dflt = NaN) { const v = this.get(code); if (v === undefined) return dflt; const n = parseFloat(v); return Number.isFinite(n) ? n : NaN; }
  int(code, dflt = 0) { const v = this.get(code); const n = parseInt(v, 10); return Number.isFinite(n) ? n : dflt; }
}

export function parseDxf(text) {
  if (typeof text !== 'string' || !/(^|\n)\s*0\s*\r?\n\s*SECTION\s*(\r?\n|$)/.test(text)) throw new Error('DXF ではありません（SECTION がありません）。AutoCAD で「DXF（ASCII）」で保存したファイルを選んでください');
  const lines = text.split(/\r\n|\r|\n/);
  // [コード, 値] の組にする。コードが数字でなければ、そこで終わりとみなす
  const recs = [];
  let cur = null, sawEof = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const codeText = lines[i].trim();
    if (!/^-?\d+$/.test(codeText)) break;
    const code = Number(codeText);
    const raw = lines[i + 1];
    if (code === 0) { cur = new Rec(raw.trim().toUpperCase()); recs.push(cur); if (cur.type === 'EOF') { sawEof = true; break; } }
    // 101（埋め込みの図形の始まり）から後ろは読まない：同じコードが別の意味で出てくるため
    else if (cur && !cur.closed) { if (code === 101) cur.closed = true; else cur.p.push([code, code === 1 || code === 3 ? raw : raw.trim()]); }
  }
  // truncated：EOF まで読めなかった（途中で切れている・読めない行がある）
  const doc = { version: '', units: 0, layers: new Map(), styles: new Map(), blocks: new Map(), ents: [], truncated: !sawEof };
  let section = '', block = null, holder = null;
  const pushEnt = r => {
    // 頂点・属性は、直前の POLYLINE・INSERT に付ける
    if (r.type === 'VERTEX') { if (holder && holder.type === 'POLYLINE') holder.vertices.push(r); return; }
    if (r.type === 'ATTRIB') { if (holder && holder.type === 'INSERT') { holder.attribs.push(r); return; } }
    if (r.type === 'SEQEND') { holder = null; return; }
    holder = null;
    if (r.type === 'POLYLINE') { r.vertices = []; holder = r; }
    if (r.type === 'INSERT') { r.attribs = []; if (r.int(66) === 1) holder = r; }
    (block ? block.ents : doc.ents).push(r);
  };
  for (const r of recs) {
    if (r.type === 'SECTION') { section = String(r.get(2) || '').toUpperCase(); block = null; holder = null; if (section === 'HEADER') readHeader(r, doc); continue; }
    if (r.type === 'ENDSEC') { section = ''; block = null; holder = null; continue; }
    if (r.type === 'EOF') break;
    if (section === 'TABLES') {
      // 文字スタイルの幅の倍率（41）
      if (r.type === 'STYLE' && r.get(2) !== undefined) { const w = r.num(41, 1); if (w >= 0.1 && w <= 10) doc.styles.set(String(r.get(2)).toUpperCase(), w); }
      if (r.type === 'LAYER') {
        const name = r.get(2);
        if (name !== undefined) { const col = r.int(62, 7); doc.layers.set(name, { color: Math.abs(col), ltype: r.get(6) || 'CONTINUOUS', off: col < 0 || (r.int(70) & 1) === 1 }); }
      }
    } else if (section === 'BLOCKS') {
      if (r.type === 'BLOCK') { block = { name: r.get(2) || '', base: [r.num(10, 0) || 0, r.num(20, 0) || 0], ents: [] }; holder = null; }
      else if (r.type === 'ENDBLK') { if (block) doc.blocks.set(block.name, block); block = null; holder = null; }
      else if (block) pushEnt(r);
    } else if (section === 'ENTITIES') pushEnt(r);
  }
  return doc;
}

// HEADER は「9 $名前」のあとに値が並ぶ（SECTION の記録の中に全部入っている）
function readHeader(rec, doc) {
  let name = '';
  for (const [c, v] of rec.p) {
    if (c === 9) { name = v; continue; }
    if (name === '$ACADVER' && c === 1) doc.version = v.trim();
    if (name === '$INSUNITS' && c === 70) doc.units = parseInt(v, 10) || 0;
  }
}

// ---------- 図形にする ----------
// 色番号（ACI）→ 黒・赤・青
export function aciColor(n) {
  if (n === 1 || (n >= 10 && n <= 19) || (n >= 240 && n <= 249)) return 'r';
  if (n === 4 || n === 5 || (n >= 140 && n <= 179)) return 'b';
  return 'k';
}

// 変換 [a,b,c,d,e,f]：x' = a x + c y + e、y' = b x + d y + f
const IDENT = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const MIRROR_X = [-1, 0, 0, 1, 0, 0];
const rad = d => (d * Math.PI) / 180;
const norm360 = a => { const r = ((a % 360) + 360) % 360; return Math.abs(r - 360) < 1e-9 ? 0 : r; };
const tidy = v => Math.round(v * 1e6) / 1e6;

// 円弧（中心・半径・反時計回りに a0→a1 度）を点の並びに
function arcPoints(cx, cy, r, a0, a1) {
  let sweep = norm360(a1 - a0);
  if (sweep === 0) sweep = 360;
  const n = Math.max(2, Math.ceil((sweep / 360) * ARC_STEPS));
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = rad(a0 + (sweep * i) / n); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}

// ふくらみ（bulge）つきの頂点の並びを、点の並びに
function bulgePath(verts, closed) {
  const pts = [];
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1, b] = verts[i];
    pts.push([x1, y1]);
    const last = i === n - 1;
    if (last && !closed) break;
    if (!b) continue;
    const [x2, y2] = verts[(i + 1) % n];
    const dx = x2 - x1, dy = y2 - y1, chord = Math.hypot(dx, dy);
    if (chord < 1e-12) continue;
    const k = (1 - b * b) / (4 * b);
    const cx = (x1 + x2) / 2 - dy * k, cy = (y1 + y2) / 2 + dx * k;
    const r = Math.hypot(x1 - cx, y1 - cy);
    const theta = 4 * Math.atan(b), start = Math.atan2(y1 - cy, x1 - cx);
    const steps = Math.max(2, Math.ceil((Math.abs(theta) / (2 * Math.PI)) * ARC_STEPS));
    for (let j = 1; j < steps; j++) { const a = start + (theta * j) / steps; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  }
  return pts;
}

export function flattenDxf(doc, opts = {}) {
  const want = opts.layers instanceof Set ? opts.layers : null;
  const countOnly = opts.countOnly === true; // 数えるだけ（画層の一覧用）。形は作らず、個数の上限も見ない
  let work = 0, points = 0;
  const TOO_MANY = `図形が多すぎます（${DRAFT_MAX.toLocaleString()} 個まで）。読み込む画層を減らすか、AutoCAD で図面を分けてから保存してください`;
  const shapes = [], skipped = {}, byLayer = new Map();
  const counts = { line: 0, poly: 0, circle: 0, arc: 0, text: 0 };
  const skip = name => { skipped[name] = (skipped[name] || 0) + 1; };
  const BAD = '数値が読めない図形';

  const out = (shape, st) => {
    const flatNums = shape.k === 'poly' ? shape.pts.flat() : Object.values(shape).filter(v => typeof v === 'number');
    if (!flatNums.every(Number.isFinite)) { skip(BAD); return; }
    byLayer.set(st.layer, (byLayer.get(st.layer) || 0) + 1);
    points += shape.k === 'poly' ? shape.pts.length : 2;
    if (points > MAX_POINTS) throw new Error(TOO_MANY);
    if (want && !want.has(st.layer)) return;
    if (countOnly) { counts[shape.k] += 1; return; }
    if (st.color !== 'k') shape.c = st.color;
    if (st.dash && shape.k !== 'text') shape.dash = true;
    shape.layer = st.layer;
    shapes.push(shape);
    counts[shape.k] += 1;
    if (shapes.length > DRAFT_MAX) throw new Error(TOO_MANY);
  };
  const polyOut = (pts, T, st, closed = false, fill = false) => {
    let p = pts.map(q => { const r = apply(T, q[0], q[1]); return [tidy(r[0]), tidy(r[1])]; });
    if (p.length < 2) return;
    if (p.length === 2 && !closed) { out({ k: 'line', x1: p[0][0], y1: p[0][1], x2: p[1][0], y2: p[1][1] }, st); return; }
    // 長すぎる折れ線は分ける
    for (let i = 0; i < p.length - 1; i += DRAFT_POLY_MAX - 1) {
      const part = p.slice(i, i + DRAFT_POLY_MAX);
      const whole = p.length <= DRAFT_POLY_MAX;
      const s = { k: 'poly', pts: part };
      if (closed && whole) s.closed = true;
      if (fill && whole) s.fill = true;
      out(s, st);
    }
  };

  // 画層・色・線種を決める（ブロックの中の画層 0・BYBLOCK は、挿入した側のもの）
  const style = (e, ctx) => {
    let layer = e.get(8) || '0';
    if (ctx && layer === '0') layer = ctx.layer;
    const L = doc.layers.get(layer);
    const cn = e.get(62) === undefined ? 256 : e.int(62, 256);
    let color;
    if (cn === 256) color = aciColor(L ? L.color : 7);
    else if (cn === 0) color = ctx ? ctx.color : 'k';
    else color = aciColor(Math.abs(cn));
    const lt = String(e.get(6) || 'BYLAYER').toUpperCase();
    let dash;
    if (lt === 'BYLAYER') dash = !!L && !/^CONTINUOUS$/i.test(L.ltype || 'CONTINUOUS');
    else if (lt === 'BYBLOCK') dash = ctx ? ctx.dash : false;
    else dash = lt !== 'CONTINUOUS';
    return { layer, color, dash };
  };

  const textOut = (e, T, st, s, mtext) => {
    const h0 = e.num(40);
    const sy = Math.hypot(T[2], T[3]) || 1;
    const baseRot = rad(e.num(50, 0) || 0);
    let rot = baseRot;
    if (mtext && e.get(11) !== undefined) { const dx = e.num(11, 1), dy = e.num(21, 0); if (Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy)) rot = Math.atan2(dy, dx); }
    // 変換の回転（鏡像は無視して、読める向きのままにする）
    const tRot = Math.atan2(T[1], T[0]);
    const worldRot = rot + tRot;
    const h = h0 * sy;
    const up = [-Math.sin(rot), Math.cos(rot)];
    // 幅の倍率：TEXT・属性は 41、無ければ文字スタイル。MTEXT の 41 は枠の幅なので、スタイルだけ
    let wf = mtext ? NaN : e.num(41, NaN);
    if (!(wf >= 0.1 && wf <= 10)) wf = doc.styles.get(String(e.get(7) || 'STANDARD').toUpperCase()) || 1;
    const place = (lx, ly, str, anchor) => {
      const [x, y] = apply(T, lx, ly);
      const shape = { k: 'text', x: tidy(x), y: tidy(y), s: str, h: tidy(h), anchor };
      if (Math.abs(wf - 1) > 1e-6) shape.wf = tidy(wf);
      const deg = norm360((worldRot * 180) / Math.PI);
      if (deg > 1e-6) shape.rot = tidy(deg);
      out(shape, st);
    };
    if (!mtext) {
      const ha = e.int(72), va = e.type === 'ATTRIB' ? e.int(74) : e.int(73);
      // 両端そろえ（3・5）は始点から左寄せ。ほかの寄せは、そろえ点（11/21）を使う
      const useAlign = (ha !== 0 || va !== 0) && ha !== 3 && ha !== 5 && e.get(11) !== undefined;
      const x = useAlign ? e.num(11) : e.num(10), y = useAlign ? e.num(21) : e.num(20);
      const anchor = ha === 1 || ha === 4 ? 'middle' : ha === 2 ? 'end' : 'start';
      const off = va === 3 ? -0.5 : va === 2 || ha === 4 ? 0 : 0.5; // 基線・下 → 中心は上へ半分
      if (!String(s).trim()) return;
      place(x + up[0] * h0 * off, y + up[1] * h0 * off, s, anchor);
      return;
    }
    const lines = s.split('\n');
    const at = e.int(71, 1);
    const anchor = at % 3 === 2 ? 'middle' : at % 3 === 0 ? 'end' : 'start';
    const step = h0 * 1.67, n = lines.length;
    // 1 行目の中心までの、上方向のずれ
    const first = at <= 3 ? -0.5 * h0 : at <= 6 ? ((n - 1) * step) / 2 : (n - 1) * step + 0.5 * h0;
    const x = e.num(10), y = e.num(20);
    lines.forEach((ln, i) => {
      if (!ln.trim()) return;
      const d = first - i * step;
      place(x + up[0] * d, y + up[1] * d, ln, anchor);
    });
  };

  // 2点・ふくらみ ±1 の閉じた折れ線＝円。幅が半径まであれば塗った丸（接続の黒丸・ドーナツ）
  const dotOut = (verts, closed, width, T, st, uniform, scale) => {
    if (!closed || verts.length !== 2 || !uniform) return false;
    const [a, b] = verts;
    if (Math.abs(Math.abs(a[2]) - 1) > 1e-6 || Math.abs(a[2] - b[2]) > 1e-6) return false;
    const R = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    if (!(R > 0)) return false;
    const [cx, cy] = apply(T, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const outer = R + Math.max(0, width) / 2, inner = R - Math.max(0, width) / 2;
    if (width > 0 && inner <= outer * 0.05) out({ k: 'circle', cx: tidy(cx), cy: tidy(cy), r: tidy(outer * scale), fill: true }, st);
    else out({ k: 'circle', cx: tidy(cx), cy: tidy(cy), r: tidy(R * scale) }, st);
    return true;
  };

  const emit = (e, T0, ctx, depth, stack) => {
    // 小さなファイルでも、ブロックの入れ子を展開すると膨大になることがある：仕事の量で打ち切る
    if (++work > MAX_WORK) throw new Error(TOO_MANY);
    if (e.int(67) === 1) return; // ペーパー空間
    if (e.int(60) === 1) return; // 見えない図形
    if (e.type === 'ATTRIB' && (e.int(70) & 1) === 1) return; // 見えない属性
    const st = style(e, ctx);
    // 押し出し方向が負の図形は、x を反転した座標で書かれている
    const ocs = ['CIRCLE', 'ARC', 'TEXT', 'ATTRIB', 'MTEXT', 'INSERT', 'LWPOLYLINE', 'POLYLINE', 'SOLID', 'TRACE', 'ELLIPSE'].includes(e.type) && e.num(230, 1) < 0;
    const T = ocs ? mul(T0, MIRROR_X) : T0;
    const det = T[0] * T[3] - T[1] * T[2];
    const sx = Math.hypot(T[0], T[1]), sy2 = Math.hypot(T[2], T[3]);
    const uniform = det > 0 && Math.abs(sx - sy2) < 1e-9 * Math.max(1, sx) && Math.abs(T[0] * T[2] + T[1] * T[3]) < 1e-9 * Math.max(1, sx * sx);
    switch (e.type) {
      case 'LINE':
        polyOut([[e.num(10), e.num(20)], [e.num(11), e.num(21)]], T, st);
        break;
      case 'CIRCLE': {
        const cx = e.num(10), cy = e.num(20), r = e.num(40);
        if (!(r > 0)) { skip(BAD); break; }
        if (uniform) { const [x, y] = apply(T, cx, cy); out({ k: 'circle', cx: tidy(x), cy: tidy(y), r: tidy(r * sx) }, st); }
        else polyOut(arcPoints(cx, cy, r, 0, 360).slice(0, -1), T, st, true);
        break;
      }
      case 'ARC': {
        const cx = e.num(10), cy = e.num(20), r = e.num(40), a0 = e.num(50), a1 = e.num(51);
        if (!(r > 0) || !Number.isFinite(a0) || !Number.isFinite(a1)) { skip(BAD); break; }
        if (uniform) {
          const [x, y] = apply(T, cx, cy), rot = (Math.atan2(T[1], T[0]) * 180) / Math.PI;
          out({ k: 'arc', cx: tidy(x), cy: tidy(y), r: tidy(r * sx), a0: tidy(norm360(a0 + rot)), a1: tidy(norm360(a1 + rot)) }, st);
        } else polyOut(arcPoints(cx, cy, r, a0, a1), T, st);
        break;
      }
      case 'LWPOLYLINE': {
        const verts = [];
        let width = e.num(43, 0) || 0;
        for (const [c, v] of e.p) {
          if (c === 10) verts.push([parseFloat(v), NaN, 0]);
          else if (c === 20 && verts.length) verts[verts.length - 1][1] = parseFloat(v);
          else if (c === 42 && verts.length) verts[verts.length - 1][2] = parseFloat(v) || 0;
          else if (c === 40 && verts.length && !width) width = parseFloat(v) || 0;
        }
        const closed = (e.int(70) & 1) === 1;
        if (!dotOut(verts, closed, width, T, st, uniform, sx)) polyOut(bulgePath(verts, closed), T, st, closed);
        break;
      }
      case 'POLYLINE': {
        const flags = e.int(70);
        if (flags & (16 | 64)) { skip('POLYLINE'); break; }
        const verts = (e.vertices || []).map(v => [v.num(10), v.num(20), v.num(42, 0) || 0]);
        const closed = (flags & 1) === 1;
        if (!dotOut(verts, closed, e.num(40, 0) || 0, T, st, uniform, sx)) polyOut(bulgePath(verts, closed), T, st, closed);
        break;
      }
      case 'ELLIPSE': {
        const cx = e.num(10), cy = e.num(20), mx = e.num(11), my = e.num(21), ratio = e.num(40), t0 = e.num(41, 0), t1 = e.num(42, Math.PI * 2);
        const a = Math.hypot(mx, my), ang = Math.atan2(my, mx);
        if (!(a > 0) || !(ratio > 0)) { skip(BAD); break; }
        let sweep = t1 - t0;
        while (sweep <= 0) sweep += Math.PI * 2;
        const full = Math.abs(sweep - Math.PI * 2) < 1e-9;
        const n = Math.max(2, Math.ceil((sweep / (Math.PI * 2)) * ARC_STEPS));
        const pts = [];
        for (let i = 0; i <= n - (full ? 1 : 0); i++) {
          const t = t0 + (sweep * i) / n, px = a * Math.cos(t), py = a * ratio * Math.sin(t);
          pts.push([cx + px * Math.cos(ang) - py * Math.sin(ang), cy + px * Math.sin(ang) + py * Math.cos(ang)]);
        }
        polyOut(pts, T, st, full);
        break;
      }
      case 'SPLINE': {
        const xs = e.all(11).length >= 2 ? [e.all(11), e.all(21)] : [e.all(10), e.all(20)];
        const pts = xs[0].map((v, i) => [parseFloat(v), parseFloat(xs[1][i])]);
        polyOut(pts, T, st, (e.int(70) & 1) === 1 && pts.length > 2);
        break;
      }
      case 'LEADER': {
        const X = e.all(10), Y = e.all(20);
        polyOut(X.map((v, i) => [parseFloat(v), parseFloat(Y[i])]), T, st);
        break;
      }
      case 'SOLID': case 'TRACE': {
        const p = [[e.num(10), e.num(20)], [e.num(11), e.num(21)], [e.num(13, e.num(12)), e.num(23, e.num(22))], [e.num(12), e.num(22)]];
        polyOut(p, T, st, true, true);
        break;
      }
      case 'TEXT': case 'ATTRIB':
        textOut(e, T, st, decodeText(e.get(1) ?? ''), false);
        break;
      case 'MTEXT':
        textOut(e, T, st, cleanMtext(e.all(3).join('') + (e.get(1) ?? '')), true);
        break;
      case 'INSERT': case 'DIMENSION': {
        const name = e.get(2);
        const blk = name === undefined ? null : doc.blocks.get(name);
        if (!blk) { if (e.type === 'INSERT') skip('INSERT（ブロックなし）'); else skip('DIMENSION'); break; }
        if (depth >= MAX_DEPTH) { skip('入れ子が深すぎるブロック'); break; }
        if (stack.includes(name)) { skip('自分自身を呼ぶブロック'); break; }
        let M = T;
        if (e.type === 'INSERT') {
          const ix = e.num(10), iy = e.num(20), kx = e.num(41, 1), ky = e.num(42, 1), r = rad(e.num(50, 0));
          if (![ix, iy, kx, ky, r].every(Number.isFinite)) { skip(BAD); break; }
          const c = Math.cos(r), s = Math.sin(r);
          M = mul(T, [c * kx, s * kx, -s * ky, c * ky, ix, iy]);
          M = mul(M, [1, 0, 0, 1, -blk.base[0], -blk.base[1]]);
        }
        const inner = { layer: st.layer, color: st.color, dash: st.dash };
        for (const c of blk.ents) emit(c, M, inner, depth + 1, [...stack, name]);
        for (const a of e.attribs || []) emit(a, T0, inner, depth + 1, stack);
        break;
      }
      case 'ATTDEF': case 'VIEWPORT': case 'SEQEND': case 'VERTEX':
        break;
      default:
        skip(e.type);
    }
  };
  for (const e of doc.ents) emit(e, IDENT, null, 0, []);
  return { shapes, counts, byLayer, skipped };
}

// ---------- 用紙に置く ----------
const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const r2 = v => Math.round(v * 100) / 100;

export function placeShapes(src, { mode = 'fit', scale = 1, unitMm = 1, area = { x: 15, y: 15, w: 390, h: 245 } } = {}) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const s of src) {
    if (s.k === 'line') { add(s.x1, s.y1); add(s.x2, s.y2); }
    else if (s.k === 'circle' || s.k === 'arc') { add(s.cx - s.r, s.cy - s.r); add(s.cx + s.r, s.cy + s.r); }
    else if (s.k === 'poly') for (const q of s.pts) add(q[0], q[1]);
    else if (s.k === 'text') add(s.x, s.y);
  }
  if (!src.length || !Number.isFinite(x0)) return { shapes: [], x: area.x, y: area.y, scale: 1, box: { w: 0, h: 0 } };
  const bw = x1 - x0, bh = y1 - y0;
  let k;
  if (mode === 'fit') {
    const cands = [];
    if (bw > 0) cands.push(area.w / bw);
    if (bh > 0) cands.push(area.h / bh);
    k = cands.length ? Math.min(...cands) : 1;
  } else k = (unitMm > 0 ? unitMm : 1) * (scale > 0 ? scale : 1);
  const X = x => r2((x - x0) * k), Y = y => r2((y1 - y) * k); // y を反転
  const shapes = src.map(s => {
    let o;
    if (s.k === 'line') o = { k: 'line', x1: X(s.x1), y1: Y(s.y1), x2: X(s.x2), y2: Y(s.y2) };
    else if (s.k === 'circle') { o = { k: 'circle', cx: X(s.cx), cy: Y(s.cy), r: Math.max(0.01, r2(s.r * k)) }; if (s.fill) o.fill = true; }
    // y を反転すると回る向きが逆になる：画面（時計回りに a0→a1）では −終わり → −始まり
    else if (s.k === 'arc') o = { k: 'arc', cx: X(s.cx), cy: Y(s.cy), r: Math.max(0.01, r2(s.r * k)), a0: r2(norm360(-s.a1)), a1: r2(norm360(-s.a0)) };
    else if (s.k === 'poly') { o = { k: 'poly', pts: s.pts.map(q => [X(q[0]), Y(q[1])]) }; if (s.closed) o.closed = true; if (s.fill) o.fill = true; }
    else {
      // このCADの文字の高さは、DXF の文字の高さの 1.25 倍
      o = { k: 'text', x: X(s.x), y: Y(s.y), s: s.s, h: Math.max(0.3, r2(s.h * k * 1.25)), anchor: s.anchor || 'start' };
      if (s.rot) { const r = r2(norm360(-s.rot)); if (r) o.rot = r; }
      if (s.wf) o.wf = s.wf;
    }
    if (s.c) o.c = s.c;
    if (s.dash) o.dash = true;
    return o;
  });
  const w = bw * k, h = bh * k;
  const x = mode === 'fit' ? r2(area.x + (area.w - w) / 2) : area.x;
  const y = mode === 'fit' ? r2(area.y + (area.h - h) / 2) : area.y;
  return { shapes, x, y, scale: k, box: { w: r2(w), h: r2(h) } };
}

// ---------- まとめ ----------
// 画面に出す情報（版・単位・画層ごとの数・読めなかった種類）
export function readDxf(bytes) {
  const { text, encoding } = decodeDxf(bytes);
  const doc = parseDxf(text);
  const all = flattenDxf(doc, { countOnly: true });
  const layers = [...all.byLayer].map(([name, count]) => ({ name, count, off: !!(doc.layers.get(name) || {}).off }));
  const total = Object.values(all.counts).reduce((a, b) => a + b, 0);
  return { doc, info: { version: doc.version, encoding, unitMm: UNIT_MM[doc.units] || 1, layers, counts: all.counts, total, skipped: all.skipped, truncated: doc.truncated } };
}

// 置くものの元（{x, y, shapes}）を作る。opts.layers（Set）を省くと、表示されている画層の全部
export function buildDraft(doc, info, opts = {}) {
  const layers = opts.layers instanceof Set ? opts.layers : new Set(info.layers.filter(l => !l.off).map(l => l.name));
  const flat = flattenDxf(doc, { layers });
  if (!flat.shapes.length) throw new Error('読み込める図形がありません（モデル空間に図形が無いか、画層を全部外しています）');
  const placed = placeShapes(flat.shapes, { mode: opts.mode || 'fit', scale: opts.scale || 1, unitMm: info.unitMm, area: opts.area });
  return { item: { x: placed.x, y: placed.y, shapes: placed.shapes }, scale: placed.scale, box: placed.box };
}

export function importDxf(bytes, opts = {}) {
  const { doc, info } = readDxf(bytes);
  const built = buildDraft(doc, info, opts);
  return { item: built.item, info, scale: built.scale, box: built.box };
}

// ---------- ばらす ----------
// 下絵を、1つずつ直せる物（線・円・文字）の元に分ける。円弧・塗りは rest（下絵のまま残す形）
const charW = (s, h) => [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) < 0x100 ? 0.55 : 1), 0) * h;

export function explodeDraft(it) {
  const items = [], rest = [];
  const dx = it.x, dy = it.y;
  const X = v => r2(v + dx), Y = v => r2(v + dy);
  for (const s of it.shapes) {
    const color = s.c || it.color || 'k', dash = !!s.dash;
    if (s.k === 'line') items.push({ t: 'line', x1: X(s.x1), y1: Y(s.y1), x2: X(s.x2), y2: Y(s.y2), dash, color });
    else if (s.k === 'poly' && !s.fill) {
      const n = s.pts.length;
      for (let i = 0; i < (s.closed ? n : n - 1); i++) {
        const a = s.pts[i], b = s.pts[(i + 1) % n];
        items.push({ t: 'line', x1: X(a[0]), y1: Y(a[1]), x2: X(b[0]), y2: Y(b[1]), dash, color });
      }
    } else if (s.k === 'circle' && !s.fill) items.push({ t: 'circle', cx: X(s.cx), cy: Y(s.cy), r: s.r, dash, color });
    else if (s.k === 'text') {
      // 文字の物は左寄せ・向き 90° 刻み
      const rot = ((Math.round((s.rot || 0) / 90) * 90) % 360 + 360) % 360;
      // 文字の物は幅の倍率を持たない（倍率なしで描く）ので、寄せの基準も倍率なしの幅で決める
      const w = charW(s.s, s.h), back = s.anchor === 'middle' ? w / 2 : s.anchor === 'end' ? w : 0;
      const a = (rot * Math.PI) / 180;
      items.push({ t: 'text', x: r2(s.x + dx - Math.cos(a) * back), y: r2(s.y + dy - Math.sin(a) * back), text: s.s, h: s.h, rot, color, box: false });
    } else {
      const o = { ...s };
      if (o.k === 'poly') o.pts = o.pts.map(q => [X(q[0]), Y(q[1])]);
      else { o.cx = X(o.cx); o.cy = Y(o.cy); }
      rest.push(o);
    }
  }
  return { items, rest };
}
