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

// 先頭を見て、種類の誤り（バイナリ DXF・DWG）と文字コードを調べる。encoding が null なら手がかりなし
function sniffDxf(bytes) {
  if (!bytes || !bytes.length) throw new Error('ファイルが空です');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('バイナリ形式の DXF は読めません。AutoCAD で「DXF（ASCII）」を選んで保存してください');
  if (isDwg(bytes)) throw new Error('DWG は読めません。AutoCAD で「名前を付けて保存」→ 種類「DXF」で保存してから読み込んでください');
  const ver = /\$ACADVER\s+1\s+(AC\d{4})/.exec(head);
  const cp = /\$DWGCODEPAGE\s+3\s+(\S+)/.exec(head);
  let encoding = null;
  if (ver && ver[1] >= 'AC1021') encoding = 'utf-8';
  else if (cp && CODEPAGES[cp[1].toUpperCase()]) encoding = CODEPAGES[cp[1].toUpperCase()];
  else if (cp && /^ANSI_125\d$/i.test(cp[1])) encoding = 'windows-1252';
  return encoding;
}
export const tooBig = max => `ファイルが大きすぎます（${Math.round(max / 1024 / 1024)}MB まで）。AutoCAD で要らない画層・ブロックを消してから保存してください`;

export function decodeDxf(bytes) {
  if (bytes && bytes.length > DXF_MAX_BYTES) throw new Error(tooBig(DXF_MAX_BYTES));
  const encoding = sniffDxf(bytes);
  if (encoding) {
    try { return { text: new TextDecoder(encoding).decode(bytes).replace(/^\uFEFF/, ''), encoding }; } catch (e) { /* 知らない文字コードなら下へ */ }
  }
  // 手がかりなし：UTF-8 として読め、だめなら Shift_JIS
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''), encoding: 'utf-8' }; } catch (e) { /* 下へ */ }
  return { text: new TextDecoder('shift_jis').decode(bytes), encoding: 'shift_jis' };
}

// UTF-8 として正しい並びか（大きなファイルを、文字列にせずに確かめる）
function isUtf8(b) {
  const n = b.length;
  for (let i = 0; i < n;) {
    const c = b[i];
    if (c < 0x80) { i++; continue; }
    let k;
    if (c >= 0xc2 && c <= 0xdf) k = 1; else if (c >= 0xe0 && c <= 0xef) k = 2; else if (c >= 0xf0 && c <= 0xf4) k = 3; else return false;
    if (i + k >= n) return false;
    for (let j = 1; j <= k; j++) if ((b[i + j] & 0xc0) !== 0x80) return false;
    // 長すぎる形・サロゲート・範囲の外は UTF-8 ではない
    const d = b[i + 1];
    if ((c === 0xe0 && d < 0xa0) || (c === 0xed && d > 0x9f) || (c === 0xf0 && d < 0x90) || (c === 0xf4 && d > 0x8f)) return false;
    i += k + 1;
  }
  return true;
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
// 記録（図形 1 つ）。p は [コード, 値, コード, 値, …] と平らに並べる（大きな図面で覚える量を減らすため）
class Rec {
  constructor(type) { this.type = type; this.p = []; }
  get(code) { const p = this.p; for (let i = 0; i < p.length; i += 2) if (p[i] === code) return p[i + 1]; return undefined; }
  all(code) { const p = this.p, out = []; for (let i = 0; i < p.length; i += 2) if (p[i] === code) out.push(p[i + 1]); return out; }
  num(code, dflt = NaN) { const v = this.get(code); if (v === undefined) return dflt; const n = parseFloat(v); return Number.isFinite(n) ? n : NaN; }
  int(code, dflt = 0) { const v = this.get(code); const n = parseInt(v, 10); return Number.isFinite(n) ? n : dflt; }
}

// 読む区画は HEADER・TABLES（LAYER・STYLE）・BLOCKS・ENTITIES。中身まで読む種類は次のとおり。ほかの種類は、画層（8）と表示の印（60・67）だけ覚える
const FULL_TYPES = new Set(['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'VERTEX', 'ELLIPSE', 'SPLINE', 'LEADER', 'SOLID', 'TRACE', 'TEXT', 'ATTRIB', 'MTEXT', 'INSERT', 'DIMENSION', 'HATCH', 'MULTILEADER', 'MLEADER', 'ACAD_TABLE', 'BLOCK']);
// 覚えない組：ハンドル・サブクラスの印・Z 座標・押し出しの x,y・バイナリ・所有者などの参照・線の太さ・拡張データ（色の直接指定 420 は、塗りの色を見るので残す）
const junk = c => c === 5 || c === 100 || c === 102 || c === 105 || (c >= 30 && c <= 39) || c === 210 || c === 220 || (c >= 310 && c <= 369) || (c >= 370 && c <= 499 && c !== 420) || c >= 999;
const NOT_DXF = 'DXF ではありません（SECTION がありません）。AutoCAD で「DXF（ASCII）」で保存したファイルを選んでください';
const SECTION_RE = /(^|[\r\n])[ \t]*0[ \t]*(\r\n|\r|\n)[ \t]*SECTION[ \t]*(\r\n|\r|\n|$)/;

// 組（コード・値）を順に受け取って、図面の構造を作る。文字列から読むときも、バイト列から読むときも同じ
function makeBuilder() {
  // truncated：EOF まで読めなかった（途中で切れている・読めない行がある）
  const doc = { version: '', units: 0, layers: new Map(), styles: new Map(), blocks: new Map(), ents: [], truncated: true, sectionBytes: {} };
  let section = '', secStart = 0, block = null, holder = null, cur = null, mode = 0; // mode 0：覚えない、1：全部、2：要るものだけ、3：画層と印だけ
  let headerName = '';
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
  const finish = () => {
    const r = cur;
    cur = null;
    if (!r) return;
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
  };
  return {
    doc,
    // この組の値が要るか（要らなければ、バイト列を文字にしない）
    wants(code) {
      if (mode === 0) return false;
      if (mode === 1) return true;
      if (cur && cur.closed) return false;
      if (code === 101) return true;
      if (mode === 3) return code === 8 || code === 60 || code === 67;
      return !junk(code);
    },
    // 組を 1 つ受け取る。false を返したら、そこで終わり（EOF）
    pair(code, raw, offset) {
      if (code === 0) {
        finish();
        const type = raw.trim().toUpperCase();
        if (type === 'SECTION') { section = '?'; secStart = offset; block = null; holder = null; mode = 1; headerName = ''; return true; }
        if (type === 'ENDSEC') { if (section && section !== '?' && offset !== undefined) doc.sectionBytes[section] = (doc.sectionBytes[section] || 0) + (offset - secStart); section = ''; block = null; holder = null; mode = 0; return true; }
        if (type === 'EOF') { doc.truncated = false; return false; }
        if (section === 'TABLES') mode = type === 'LAYER' || type === 'STYLE' ? 2 : 0;
        else if (section === 'BLOCKS' || section === 'ENTITIES') mode = FULL_TYPES.has(type) ? 2 : 3;
        else mode = 0;
        // 読まない種類（mode 3）も、種類と画層だけは覚える（読めなかった図形として数えるため）。ENDBLK・SEQEND もここ
        cur = mode ? new Rec(type) : null;
        return true;
      }
      if (section === '?') {
        // SECTION の名前（2）。HEADER だけ中身を読む
        if (code === 2) { section = raw.trim().toUpperCase(); mode = section === 'HEADER' ? 1 : 0; }
        return true;
      }
      if (section === 'HEADER') {
        if (code === 9) headerName = raw.trim();
        else if (headerName === '$ACADVER' && code === 1) doc.version = raw.trim();
        else if (headerName === '$INSUNITS' && code === 70) doc.units = parseInt(raw, 10) || 0;
        return true;
      }
      if (!cur || cur.closed) return true;
      // 101（埋め込みの図形の始まり）から後ろは読まない：同じコードが別の意味で出てくるため
      if (code === 101) { cur.closed = true; return true; }
      if (mode === 3 ? code === 8 || code === 60 || code === 67 : !junk(code)) cur.p.push(code, code === 1 || code === 3 ? raw : raw.trim());
      return true;
    },
    end() { finish(); return doc; }
  };
}

export function parseDxf(text) {
  if (typeof text !== 'string' || !SECTION_RE.test(text)) throw new Error(NOT_DXF);
  const lines = text.split(/\r\n|\r|\n/);
  const b = makeBuilder();
  // [コード, 値] の組にする。コードが数字でなければ、そこで終わりとみなす
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const codeText = lines[i].trim();
    if (!/^-?\d+$/.test(codeText)) break;
    if (b.pair(Number(codeText), lines[i + 1]) === false) break;
  }
  return b.end();
}

// バイト列のまま読む：全体を 1 つの文字列にしない（数十〜数百 MB の DXF でも、覚えるのは要る組だけ）
export function parseDxfBytes(bytes, opts = {}) {
  let encoding = opts.encoding || sniffDxf(bytes);
  if (!encoding) encoding = isUtf8(bytes) ? 'utf-8' : 'shift_jis';
  const n = bytes.length;
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  if (!SECTION_RE.test(new TextDecoder('latin1').decode(bytes.subarray(bom, Math.min(n, 1 << 20))))) throw new Error(NOT_DXF);
  let dec;
  try { dec = new TextDecoder(encoding); } catch (e) { encoding = 'utf-8'; dec = new TextDecoder('utf-8'); }
  const value = (a, z) => {
    let ascii = z - a <= 4096;
    if (ascii) for (let k = a; k < z; k++) if (bytes[k] >= 0x80) { ascii = false; break; }
    return ascii ? String.fromCharCode.apply(null, bytes.subarray(a, z)) : dec.decode(bytes.subarray(a, z));
  };
  const b = makeBuilder();
  let i = bom;
  while (i < n) {
    // コードの行
    const start = i;
    let j = i;
    while (j < n && bytes[j] !== 10 && bytes[j] !== 13) j++;
    if (j >= n) break; // 値の行が無い
    let k = i;
    while (k < j && (bytes[k] === 32 || bytes[k] === 9)) k++;
    const neg = bytes[k] === 45;
    if (neg) k++;
    let code = 0, digits = 0;
    while (k < j && bytes[k] >= 48 && bytes[k] <= 57) { code = code * 10 + (bytes[k] - 48); k++; digits++; }
    while (k < j && (bytes[k] === 32 || bytes[k] === 9)) k++;
    if (!digits || k !== j) break; // 数字でない → ここで終わり
    if (neg) code = -code;
    i = bytes[j] === 13 && bytes[j + 1] === 10 ? j + 2 : j + 1;
    // 値の行
    j = i;
    while (j < n && bytes[j] !== 10 && bytes[j] !== 13) j++;
    if (code === 0 || b.wants(code)) { if (b.pair(code, value(i, j), start) === false) break; }
    i = j >= n ? n : bytes[j] === 13 && bytes[j + 1] === 10 ? j + 2 : j + 1;
  }
  return { doc: b.end(), encoding };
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

// 形の範囲 [x0, y0, x1, y1] を広げる（文字は基準の点だけ）
function growBox(box, s) {
  let x0, y0, x1, y1;
  if (s.k === 'line') { x0 = Math.min(s.x1, s.x2); x1 = Math.max(s.x1, s.x2); y0 = Math.min(s.y1, s.y2); y1 = Math.max(s.y1, s.y2); }
  else if (s.k === 'circle' || s.k === 'arc') { x0 = s.cx - s.r; x1 = s.cx + s.r; y0 = s.cy - s.r; y1 = s.cy + s.r; }
  else if (s.k === 'poly') { x0 = y0 = Infinity; x1 = y1 = -Infinity; for (const q of s.pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } }
  else { x0 = x1 = s.x; y0 = y1 = s.y; }
  if (!box) return [x0, y0, x1, y1];
  if (x0 < box[0]) box[0] = x0;
  if (y0 < box[1]) box[1] = y0;
  if (x1 > box[2]) box[2] = x1;
  if (y1 > box[3]) box[3] = y1;
  return box;
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const ringArea = pts => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]; return a / 2; };
const inRing = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

// 多角形の中の点（頂点や辺の上ではなく、確かに内側の点）。無ければ null
function innerPoint(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const m = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    if (inRing(pts, m[0], m[1])) return m;
  }
  return null;
}
const HATCH_LOOPS_MAX = 200;

// HATCH の境界を読む。塗りつぶし（70=1）でなければ null。返すのは [{ pts, circle: [cx, cy, r]｜null }]
// 穴（ほかの境界の内側にある境界）は、外側の多角形に切れ目でつないで 1 つにする。
// 間違って塗ると図面を隠すので、読めない境界が 1 つでもあれば全体をやめる（null を返し、読めなかった図形として数える）
function hatchLoops(e) {
  const p = e.p, n = p.length;
  let i = 0, solid = false, found = false, style = 0;
  for (; i < n; i += 2) {
    if (p[i] === 70) solid = parseInt(p[i + 1], 10) === 1;
    else if (p[i] === 91) { found = true; i += 2; break; }
  }
  if (!solid || !found) return null;
  const raw = [];
  let cur = null, edge = null;
  for (; i < n; i += 2) {
    const c = p[i], v = p[i + 1];
    if (c === 92) { const flag = parseInt(v, 10) || 0; cur = { poly: (flag & 2) !== 0, verts: [], edges: [] }; raw.push(cur); edge = null; continue; }
    // 境界の並びの終わり（このあとは模様・種の点）。75 は塗り方：0＝ふつう（1 つおき）、1＝いちばん外だけ、2＝内側を無視
    if (c === 75) { style = parseInt(v, 10) || 0; break; }
    if (c === 76 || c === 98) break;
    if (!cur) continue;
    if (cur.poly) {
      if (c === 10) cur.verts.push([parseFloat(v), NaN, 0]);
      else if (c === 20 && cur.verts.length) cur.verts[cur.verts.length - 1][1] = parseFloat(v);
      else if (c === 42 && cur.verts.length) cur.verts[cur.verts.length - 1][2] = parseFloat(v) || 0;
      else if (c === 97) cur = null; // 元の図形の数 → この境界は終わり
      continue;
    }
    if (c === 72) { edge = { t: parseInt(v, 10), v: {}, x: [], y: [], fx: [], fy: [], fit: false }; cur.edges.push(edge); continue; }
    if (!edge) { if (c === 97) cur = null; continue; }
    if (c === 97) {
      // スプラインの辺の中の 97 は「通る点の数」。境界の終わりの 97 と、次の組で見分ける
      const nx = p[i + 2];
      if (edge.t === 4 && !edge.fit && (nx === 11 || nx === 72 || nx === 97)) { edge.fit = true; continue; }
      cur = null; edge = null;
      continue;
    }
    if (edge.t === 4) {
      if (c === 10) edge.x.push(parseFloat(v)); else if (c === 20) edge.y.push(parseFloat(v));
      else if (c === 11) edge.fx.push(parseFloat(v)); else if (c === 21) edge.fy.push(parseFloat(v));
    } else if (edge.v[c] === undefined) edge.v[c] = parseFloat(v);
  }
  if (!raw.length || raw.length > HATCH_LOOPS_MAX) return null;
  const ok = pts => pts.length >= 3 && pts.length <= DRAFT_POLY_MAX && pts.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  const loops = [];
  for (const r of raw) {
    let pts, circle = null;
    if (r.poly) {
      const vs = r.verts;
      if (vs.length === 2 && Math.abs(Math.abs(vs[0][2]) - 1) < 1e-6 && Math.abs(vs[0][2] - vs[1][2]) < 1e-6) {
        circle = [(vs[0][0] + vs[1][0]) / 2, (vs[0][1] + vs[1][1]) / 2, Math.hypot(vs[1][0] - vs[0][0], vs[1][1] - vs[0][1]) / 2];
      }
      pts = bulgePath(vs, true);
    } else {
      pts = [];
      const parts = r.edges.map(edgePoints);
      if (!parts.length || parts.some(q => q.length < 2)) return null;
      if (r.edges.length === 1 && r.edges[0].t === 2) {
        const v = r.edges[0].v;
        if (Math.abs(Math.abs(v[51] - v[50]) - 360) < 1e-6) circle = [v[10], v[20], v[40]];
      }
      parts.forEach(part => {
        let q = part;
        if (!pts.length) {
          // 最初の辺：次の辺につながる側を終わりにする
          const next = parts[1];
          if (next && Math.min(dist2(q[0], next[0]), dist2(q[0], next[next.length - 1])) < Math.min(dist2(q[q.length - 1], next[0]), dist2(q[q.length - 1], next[next.length - 1]))) q = [...q].reverse();
        } else if (dist2(pts[pts.length - 1], q[q.length - 1]) < dist2(pts[pts.length - 1], q[0])) q = [...q].reverse();
        for (const pt of q) { const last = pts[pts.length - 1]; if (!last || dist2(last, pt) > 1e-18) pts.push(pt); }
      });
    }
    if (pts.length > 1 && dist2(pts[0], pts[pts.length - 1]) < 1e-18) pts.pop();
    if (circle && !(circle.every(Number.isFinite) && circle[2] > 0)) circle = null;
    if (!ok(pts)) return null;
    loops.push({ pts, circle });
  }
  if (loops.length === 1) return loops;
  // 入れ子の深さ（ほかの境界の内側にいくつ入っているか）。確かに内側の点で調べる（頂点は、ほかの境界に触れていることがある）
  const inner = loops.map(lp => innerPoint(lp.pts));
  if (inner.some(q => !q)) return null;
  // k が m の内側か：k の内側の点が m の中にあり、k のほうが小さい（外側の境界の内側の点が、穴の中に落ちることがあるため、面積も見る）
  const area = loops.map(lp => Math.abs(ringArea(lp.pts)));
  const within = (k, m) => m !== k && area[k] < area[m] && inRing(loops[m].pts, inner[k][0], inner[k][1]);
  const depth = loops.map((_, k) => loops.reduce((d, __, m) => d + (within(k, m) ? 1 : 0), 0));
  const out = [];
  for (let k = 0; k < loops.length; k++) {
    const lp = loops[k];
    // ふつう：深さが偶数の所を塗る。いちばん外だけ・内側を無視：深さ 0 だけ
    if (style === 0 ? depth[k] % 2 : depth[k] > 0) continue;
    const holes = style === 2 ? [] : loops.filter((_, m) => depth[m] === depth[k] + 1 && within(m, k));
    if (!holes.length) { out.push(lp); continue; }
    let ring = ringArea(lp.pts) < 0 ? [...lp.pts].reverse() : [...lp.pts];
    for (const h of holes) {
      const hole = ringArea(h.pts) > 0 ? [...h.pts].reverse() : [...h.pts];
      // いちばん近い頂点どうしを切れ目でつなぐ
      let bi = 0, bj = 0, best = Infinity;
      for (let a = 0; a < ring.length; a++) for (let b = 0; b < hole.length; b++) { const d = dist2(ring[a], hole[b]); if (d < best) { best = d; bi = a; bj = b; } }
      ring = [...ring.slice(0, bi + 1), ...hole.slice(bj), ...hole.slice(0, bj + 1), ...ring.slice(bi)];
    }
    // つないだ結果が長すぎると、塗った多角形にできない
    if (ring.length > DRAFT_POLY_MAX) return null;
    out.push({ pts: ring, circle: null });
  }
  return out;
}

// HATCH の境界の辺（線・円弧・楕円弧・スプライン）を点の並びに
function edgePoints(ed) {
  const v = ed.v;
  if (ed.t === 1) return [[v[10], v[20]], [v[11], v[21]]];
  if (ed.t === 2) {
    // 時計回り（73=0）の円弧は、角度が左右を裏返した向きで書かれている
    const ccw = v[73] !== 0;
    return ccw ? arcPoints(v[10], v[20], v[40], v[50], v[51]) : arcPoints(v[10], v[20], v[40], -v[51], -v[50]);
  }
  if (ed.t === 3) {
    const a = Math.hypot(v[11], v[21]), ang = Math.atan2(v[21], v[11]), ccw = v[73] !== 0;
    // DXF の 50/51 は中心から見た角度。点を並べるには、楕円の媒介変数に直す
    const param = deg => { const r = rad(deg), turn = Math.floor(r / (Math.PI * 2) + 0.5) * Math.PI * 2, q = r - turn; return Math.atan2(Math.sin(q) / v[40], Math.cos(q)) + turn; };
    let t0 = param(ccw ? v[50] : -v[51]), t1 = param(ccw ? v[51] : -v[50]);
    while (t1 <= t0 + 1e-12) t1 += Math.PI * 2;
    const steps = Math.max(2, Math.ceil(((t1 - t0) / (Math.PI * 2)) * ARC_STEPS)), pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = t0 + ((t1 - t0) * i) / steps, px = a * Math.cos(t), py = a * v[40] * Math.sin(t);
      pts.push([v[10] + px * Math.cos(ang) - py * Math.sin(ang), v[20] + px * Math.sin(ang) + py * Math.cos(ang)]);
    }
    return pts;
  }
  if (ed.t === 4) {
    const X = ed.fx.length >= 2 ? ed.fx : ed.x, Y = ed.fx.length >= 2 ? ed.fy : ed.y;
    return X.map((x, i) => [x, Y[i]]);
  }
  return [];
}

// MULTILEADER の中身：文字（内容・位置・高さ・向き・寄せ）と、引出線（頂点 → 着地点）
function mleaderParts(e) {
  const p = e.p, m = { text: null, x: NaN, y: NaN, h: NaN, dx: NaN, dy: NaN, at: 1, lines: [] };
  let state = '', leader = null, line = null;
  const num = v => parseFloat(v);
  for (let i = 0; i < p.length; i += 2) {
    const c = p[i], v = p[i + 1];
    if (state === '') { if (c === 300) state = 'ctx'; continue; }
    if (state === 'ctx') {
      if (c === 301) break;
      if (c === 302) { leader = { has: true, seen: false, x: NaN, y: NaN, lines: [] }; state = 'leader'; }
      else if (c === 304 && m.text === null) m.text = v;
      else if (c === 12 && Number.isNaN(m.x)) m.x = num(v);
      else if (c === 22 && Number.isNaN(m.y)) m.y = num(v);
      else if (c === 41 && Number.isNaN(m.h)) m.h = num(v);
      else if (c === 13 && Number.isNaN(m.dx)) m.dx = num(v);
      else if (c === 23 && Number.isNaN(m.dy)) m.dy = num(v);
      else if (c === 171) { const a = parseInt(v, 10); if (a >= 1 && a <= 3) m.at = a; }
    } else if (state === 'leader') {
      if (c === 303) {
        // 引出線の終わり：頂点の並びに、着地点をつなぐ
        const land = leader.has && Number.isFinite(leader.x) && Number.isFinite(leader.y) ? [leader.x, leader.y] : null;
        for (const ln of leader.lines) { const pts = ln.filter(q => Number.isFinite(q[0]) && Number.isFinite(q[1])); if (land) pts.push(land); m.lines.push(pts); }
        leader = null; state = 'ctx';
      } else if (c === 304) { line = []; leader.lines.push(line); state = 'line'; }
      else if (c === 290 && !leader.seen) { leader.seen = true; leader.has = String(v).trim() !== '0'; }
      else if (c === 10 && Number.isNaN(leader.x)) leader.x = num(v);
      else if (c === 20 && Number.isNaN(leader.y)) leader.y = num(v);
    } else if (state === 'line') {
      if (c === 305) state = 'leader';
      else if (c === 10) line.push([num(v), NaN]);
      else if (c === 20 && line.length) line[line.length - 1][1] = num(v);
    }
  }
  return m;
}

export function flattenDxf(doc, opts = {}) {
  const want = opts.layers instanceof Set ? opts.layers : null;
  const countOnly = opts.countOnly === true; // 数えるだけ（画層の一覧用）。形は作らず、個数の上限も見ない
  // 上限は呼ぶ側で変えられる（画面は既定のまま。調べる道具は大きくする）
  const maxShapes = opts.maxShapes > 0 ? opts.maxShapes : DRAFT_MAX;
  const maxPoints = opts.maxPoints > 0 ? opts.maxPoints : MAX_POINTS;
  const maxWork = opts.maxWork > 0 ? opts.maxWork : MAX_WORK;
  // only(i)：モデル空間の i 番めの図形を展開するか。pick(i, 範囲, 形の数)：展開した形を残すか
  const only = typeof opts.only === 'function' ? opts.only : null;
  const pick = typeof opts.pick === 'function' ? opts.pick : null;
  let work = 0, points = 0, buf = null, bufPoints = 0;
  const custom = opts.maxShapes > 0 || opts.maxPoints > 0 || opts.maxWork > 0;
  const TOO_MANY = custom ? '図形が多すぎます（決めた上限を超えました）' : `図形が多すぎます（${DRAFT_MAX.toLocaleString()} 個まで）。読み込む画層を減らすか、AutoCAD で図面を分けてから保存してください`;
  const tooMany = () => Object.assign(new Error(TOO_MANY), { budget: true });
  const shapes = [], skipped = {}, byLayer = new Map();
  const counts = { line: 0, poly: 0, circle: 0, arc: 0, text: 0 };
  // seen：選ぶ前（画層・only・pick で絞る前）の全部の数
  const seen = { line: 0, poly: 0, circle: 0, arc: 0, text: 0, points: 0 };
  const skip = name => { skipped[name] = (skipped[name] || 0) + 1; };
  const BAD = '数値が読めない図形';

  const out = (shape, st) => {
    const flatNums = shape.k === 'poly' ? shape.pts.flat() : Object.values(shape).filter(v => typeof v === 'number');
    if (!flatNums.every(Number.isFinite)) { skip(BAD); return; }
    byLayer.set(st.layer, (byLayer.get(st.layer) || 0) + 1);
    const np = shape.k === 'poly' ? shape.pts.length : 2;
    seen[shape.k] += 1; seen.points += np;
    // pick で選ぶときは、図形 1 つぶんをためてから決める
    if (buf) { bufPoints += np; if (bufPoints > maxPoints) throw tooMany(); buf.push(shape, st); return; }
    keep(shape, st, np);
  };
  const keep = (shape, st, np) => {
    // 選ばなかった画層の形は持たないので、点の数にも入れない（画層で絞れば、大きな図面も読めるように）
    if (want && !want.has(st.layer)) return;
    points += np;
    if (points > maxPoints) throw tooMany();
    if (countOnly) { counts[shape.k] += 1; return; }
    if (st.color !== 'k') shape.c = st.color;
    if (st.dash && shape.k !== 'text') shape.dash = true;
    shape.layer = st.layer;
    shapes.push(shape);
    counts[shape.k] += 1;
    if (shapes.length > maxShapes) throw tooMany();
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

  // 塗りつぶしの HATCH：境界を塗った多角形（丸は塗った円）にする。描けたら true
  const hatchOut = (e, T, st, uniform, scale) => {
    const loops = hatchLoops(e);
    if (!loops || !loops.length) return false;
    let drawn = false;
    for (const lp of loops) {
      if (lp.circle && uniform) { const [x, y] = apply(T, lp.circle[0], lp.circle[1]); out({ k: 'circle', cx: tidy(x), cy: tidy(y), r: tidy(lp.circle[2] * scale), fill: true }, st); drawn = true; }
      else if (lp.pts.length >= 3) { polyOut(lp.pts, T, st, true, true); drawn = true; }
    }
    return drawn;
  };
  // MULTILEADER：文字は MTEXT と同じ置き方、引出線は折れ線。描けたら true
  const mleaderOut = (e, T, st) => {
    const m = mleaderParts(e);
    let drawn = false;
    for (const ln of m.lines) if (ln.length >= 2) { polyOut(ln, T, st); drawn = true; }
    if (m.text !== null && Number.isFinite(m.x) && Number.isFinite(m.y) && m.h > 0) {
      const t = new Rec('MTEXT');
      t.p.push(10, String(m.x), 20, String(m.y), 40, String(m.h), 71, String(m.at));
      if (Number.isFinite(m.dx) && Number.isFinite(m.dy) && (m.dx || m.dy)) t.p.push(11, String(m.dx), 21, String(m.dy));
      const s = cleanMtext(m.text);
      if (s.trim()) { textOut(t, T, st, s, true); drawn = true; }
    }
    return drawn;
  };

  // 塗りの色が淡いか：色の直接指定（420）は明るさで、色番号は 8・9・252〜255（灰色・白）で見る。7（白黒）は黒として描く
  const paleFill = (e, layer) => {
    const rgb = e.get(420);
    if (rgb !== undefined) { const v = parseInt(rgb, 10); if (Number.isFinite(v)) return (((v >> 16) & 255) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000 > 150; }
    let cn = e.get(62) === undefined ? 256 : Math.abs(e.int(62, 256));
    if (cn === 256) { const L = doc.layers.get(layer); cn = L ? L.color : 7; }
    return cn === 8 || cn === 9 || (cn >= 252 && cn <= 255);
  };

  const emit = (e, T0, ctx, depth, stack) => {
    // 小さなファイルでも、ブロックの入れ子を展開すると膨大になることがある：仕事の量で打ち切る
    if (++work > maxWork) throw tooMany();
    if (e.int(67) === 1) return; // ペーパー空間
    if (e.int(60) === 1) return; // 見えない図形
    if (e.type === 'ATTRIB' && (e.int(70) & 1) === 1) return; // 見えない属性
    const st = style(e, ctx);
    // 押し出し方向が負の図形は、x を反転した座標で書かれている
    const ocs = ['CIRCLE', 'ARC', 'TEXT', 'ATTRIB', 'MTEXT', 'INSERT', 'LWPOLYLINE', 'POLYLINE', 'SOLID', 'TRACE', 'ELLIPSE', 'HATCH', 'ACAD_TABLE'].includes(e.type) && e.num(230, 1) < 0;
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
        for (let i = 0; i < e.p.length; i += 2) {
          const c = e.p[i], v = e.p[i + 1];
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
      case 'INSERT': case 'DIMENSION': case 'ACAD_TABLE': {
        // ACAD_TABLE は、表の見た目を持つ匿名ブロック（*T…）を、位置（10/20）と横の向き（11/21）で描く
        const name = e.get(2);
        const blk = name === undefined ? null : doc.blocks.get(name);
        if (!blk) { if (e.type === 'INSERT') skip('INSERT（ブロックなし）'); else skip(e.type); break; }
        if (depth >= MAX_DEPTH) { skip('入れ子が深すぎるブロック'); break; }
        if (stack.includes(name)) { skip('自分自身を呼ぶブロック'); break; }
        let M = T;
        if (e.type === 'INSERT') {
          const ix = e.num(10), iy = e.num(20), kx = e.num(41, 1), ky = e.num(42, 1), r = rad(e.num(50, 0));
          if (![ix, iy, kx, ky, r].every(Number.isFinite)) { skip(BAD); break; }
          const c = Math.cos(r), s = Math.sin(r);
          M = mul(T, [c * kx, s * kx, -s * ky, c * ky, ix, iy]);
          M = mul(M, [1, 0, 0, 1, -blk.base[0], -blk.base[1]]);
        } else if (e.type === 'ACAD_TABLE') {
          const ix = e.num(10), iy = e.num(20), dx = e.num(11, 1), dy = e.num(21, 0);
          if (![ix, iy, dx, dy].every(Number.isFinite)) { skip(BAD); break; }
          const r = dx || dy ? Math.atan2(dy, dx) : 0, c = Math.cos(r), s = Math.sin(r);
          M = mul(mul(T, [c, s, -s, c, ix, iy]), [1, 0, 0, 1, -blk.base[0], -blk.base[1]]);
        }
        const inner = { layer: st.layer, color: st.color, dash: st.dash };
        for (const c of blk.ents) emit(c, M, inner, depth + 1, [...stack, name]);
        for (const a of e.attribs || []) emit(a, T0, inner, depth + 1, stack);
        break;
      }
      case 'HATCH':
        // 白・灰色の塗り（文字の下地や網かけ）は、黒で塗ると下の文字を隠すので描かない
        if (e.int(70) === 1 && paleFill(e, st.layer)) { skip('HATCH（淡い色の塗り）'); break; }
        // 形が読めなくても、この図形を数えるだけにする（図面全体は読めるように）
        try { if (!hatchOut(e, T, st, uniform, sx)) skip('HATCH'); } catch (err) { if (err && err.budget) throw err; skip('HATCH'); }
        break;
      case 'MULTILEADER': case 'MLEADER':
        try { if (!mleaderOut(e, T, st)) skip('MULTILEADER'); } catch (err) { if (err && err.budget) throw err; skip('MULTILEADER'); }
        break;
      case 'POINT':
        // Defpoints 画層の点は、寸法の基準点（印刷しない）。黙って捨てる
        if (!/^defpoints$/i.test(e.get(8) || '')) skip('POINT');
        break;
      case 'ATTDEF': case 'VIEWPORT': case 'SEQEND': case 'VERTEX':
        break;
      default:
        skip(e.type);
    }
  };
  for (let i = 0; i < doc.ents.length; i++) {
    if (only && !only(i)) continue;
    if (!pick) { emit(doc.ents[i], IDENT, null, 0, []); continue; }
    buf = []; bufPoints = 0;
    emit(doc.ents[i], IDENT, null, 0, []);
    const got = buf;
    buf = null;
    let box = null;
    for (let k = 0; k < got.length; k += 2) box = growBox(box, got[k]);
    if (pick(i, box, got.length / 2)) for (let k = 0; k < got.length; k += 2) keep(got[k], got[k + 1], got[k].k === 'poly' ? got[k].pts.length : 2);
  }
  return { shapes, counts, byLayer, skipped, seen };
}

// ---------- 用紙に置く ----------
export const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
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
// opts.maxBytes：大きさの上限（省くと 20MB）。バイト列のまま読むので、上限を外しても全体を文字列にはしない
export function readDxf(bytes, opts = {}) {
  const maxBytes = opts.maxBytes === undefined ? DXF_MAX_BYTES : opts.maxBytes;
  if (bytes && bytes.length > maxBytes) throw new Error(tooBig(maxBytes));
  const { doc, encoding } = parseDxfBytes(bytes);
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
