// くわしく調べる：DXF のバイト列から、「なぜ大きいか・どう分けられるか」を見るための数字を取り出す。
// 画面の上限（20MB・6 万個）はかけない。図面は読むだけ。
import { parseDxfBytes } from '../src/core/dxfin.js';
import { indexEntities, detectSheets, frameGroups } from '../src/core/sheets.js';

const LIMITS = { maxShapes: 5_000_000, maxPoints: 200_000_000, maxWork: 200_000_000 };
const top = (map, n, fmt) => [...map].sort((a, b) => (b[1].w ?? b[1]) - (a[1].w ?? a[1])).slice(0, n).map(fmt).join(' ');
const r1 = v => Math.round(v * 10) / 10;
const short = (s, n) => { const t = String(s).replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n) + '…' : t; };

export function probeDxf(bytes) {
  const t0 = Date.now();
  const { doc, encoding } = parseDxfBytes(bytes);
  const out = { ver: doc.version, enc: encoding, truncated: doc.truncated };
  out.sections = Object.entries(doc.sectionBytes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
  // モデル空間の図形（ペーパー空間のものは別に数える）
  const types = new Map();
  let paper = 0;
  for (const e of doc.ents) { if (e.int(67) === 1) { paper += 1; continue; } types.set(e.type, (types.get(e.type) || 0) + 1); }
  out.ents = doc.ents.length - paper; out.paper = paper;
  out.types = top(types, 10, ([k, v]) => `${k}:${v}`);
  out.blocks = doc.blocks.size;

  const ix = indexEntities(doc, LIMITS);
  out.shapes = ix.total; out.points = ix.seen.points;
  out.kinds = `線:${ix.seen.line} 折れ線:${ix.seen.poly} 円:${ix.seen.circle} 円弧:${ix.seen.arc} 文字:${ix.seen.text}`;
  out.skipped = Object.entries(ix.skipped).map(([k, v]) => `${k}:${v}`).join(' ');
  out.extent = ix.extents ? `${r1(ix.extents[2] - ix.extents[0])}×${r1(ix.extents[3] - ix.extents[1])}` : '';
  out.layers = top(ix.byLayer, 8, ([k, v]) => `${short(k, 20)}:${v}`);

  // 1 つで形の多い図形・形の多いブロック
  const heavy = new Map();
  let maxOne = 0, maxType = '';
  for (let i = 0; i < ix.n; i++) {
    const n = ix.shapes[i], e = doc.ents[i];
    if (n > maxOne) { maxOne = n; maxType = e.type === 'INSERT' ? `INSERT ${short(e.get(2) || '', 24)}` : e.type; }
    if (e.type === 'INSERT' && n) { const name = e.get(2) || ''; const h = heavy.get(name) || { w: 0, n: 0 }; h.w += n; h.n += 1; heavy.set(name, h); }
  }
  out.maxOne = maxOne ? `${maxOne}（${maxType}）` : '';
  out.heavy = top(heavy, 6, ([k, v]) => `${short(k, 24)}:${v.n}個:${v.w}形`);

  // 枠の候補（同じ大きさの長方形・ブロックの組）と、長い横線の組
  out.frames = frameGroups(doc, ix).filter(g => g.members.length >= 2).slice(0, 5)
    .map(g => `${g.key}:${g.members.length}個（長方形${g.rect}・ブロック${g.block}${g.names.size ? '：' + [...g.names].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => short(k, 16)).join('/') : ''}）`).join(' ');
  const longs = new Map();
  let longest = 0;
  for (const e of doc.ents) {
    if (e.type !== 'LINE' || e.int(67) === 1) continue;
    const dx = e.num(11) - e.num(10), dy = e.num(21) - e.num(20), len = Math.hypot(dx, dy);
    if (!(len > 0) || Math.abs(dy) > len * 1e-6) continue;
    const key = Number(len.toPrecision(3));
    longs.set(key, (longs.get(key) || 0) + 1);
    if (len > longest) longest = len;
  }
  out.longLines = [...longs].filter(([k, v]) => v >= 2 && k >= longest * 0.2).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([k, v]) => `${k}:${v}本`).join(' ');

  // シート
  const d = detectSheets(doc, ix);
  out.method = d.method === 'rect' ? '長方形の枠' : d.method === 'block' ? 'ブロックの枠' : '見つからない（全体で1枚）';
  out.sheets = d.sheets.length;
  out.sheetSize = d.sheets.length ? `${r1(d.size[0])}×${r1(d.size[1])}` : '';
  out.grid = d.sheets.length ? `${d.cols}列×${d.rows}行` : '';
  out.covered = Math.round(d.covered * 1000) / 10;
  out.outside = d.outside;
  const per = d.sheets.map(s => s.shapes).sort((a, b) => a - b);
  out.perMax = per.length ? per[per.length - 1] : '';
  out.perMed = per.length ? per[Math.floor(per.length / 2)] : '';
  out.labels = d.method === 'none' ? '' : d.sheets.slice(0, 8).map(s => short(s.label, 10)).join(' ');
  const first = d.method === 'none' ? null : d.sheets.find(s => Object.keys(s.attrs).length);
  out.attrs = first ? Object.entries(first.attrs).slice(0, 14).map(([k, v]) => `${short(k, 12)}=${short(v, 16)}`).join(' ') : '';
  // 属性を持つ挿入（図枠・表題の候補）：名前と個数
  const titled = new Map();
  for (const e of doc.ents) if (e.type === 'INSERT' && e.attribs && e.attribs.length && e.int(67) !== 1) { const k = e.get(2) || ''; titled.set(k, (titled.get(k) || 0) + 1); }
  out.titled = top(titled, 5, ([k, v]) => `${short(k, 20)}:${v}`);
  out.parseMs = Date.now() - t0;
  return out;
}
