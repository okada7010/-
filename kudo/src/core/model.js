// 案件のデータの形
import { CHAIN_GROUPS } from './chain.js';
import { WHEEL_GROUPS } from './wheel.js';
import { FIT_ITEMS, MOUNTS, newCand } from './fit.js';
import { MAX_PARTS, PART_TYPES } from './parts.js';
import { NEED } from './trace.js';

export const APP = 'kudobu-kentou';
export const MAX_CANDS = 3;
export const MAX_TRACES = 6;
export const TOOLS = [['p', '部品'], ['c', '取り合い'], ['b', 'チェーン・軸'], ['a', '車輪・レール']];
export const INFO_FIELDS = [
  { k: 'name', label: '案件名' }, { k: 'customer', label: '客先名' }, { k: 'machine', label: '設備・号機' }, { k: 'part', label: '部位', type: 'select', opts: ['', '走行', '昇降', 'フォーク', 'コンベヤ', 'その他'] },
  { k: 'author', label: '作成者' }, { k: 'date', label: '作成日', type: 'date' }, { k: 'note', label: '備考', type: 'area' }
];

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fmtDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? `${m[1]}年${m[2]}月${m[3]}日` : ''; };
export const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const labelOf = p => p.info.name.trim() || p.info.customer.trim() || '（名前のない案件）';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const scalar = v => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? v : null;
// 決めた項目だけを、欠けていれば既定の値で補って写す
const fill = (fields, src) => Object.fromEntries(fields.map(f => {
  const v = scalar(isObj(src) ? src[f.k] : null), d = f.d ?? '';
  if (v === null) return [f.k, d];
  if (f.type === 'select' && !f.opts.some(o => (Array.isArray(o) ? o[0] : o) === String(v))) return [f.k, d];
  return [f.k, f.type === 'select' ? String(v) : v];
}));
const fields = groups => groups.flatMap(g => g.fields);
const mountOf = v => MOUNTS.some(m => m[0] === v) ? v : 'foot';

// 部品。neu（変更後）は、空欄が「既設のまま」なので、既定の値で補わない
const pt = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : null;
const pts = (v, n) => { const a = Array.isArray(v) ? v.map(pt) : []; return a.length === n && a.every(Boolean) ? a : null; };
const pos = v => typeof v === 'number' && v > 0 && Number.isFinite(v);
function calOf(c) {
  if (!isObj(c)) return null;
  if (c.t === 'k' && pos(c.k)) return { t: 'k', k: c.k };
  if (c.t === '2' && pos(c.L) && pts(c.p, 2)) return { t: '2', p: pts(c.p, 2), L: c.L };
  return c.t === '4' && pos(c.W) && pos(c.H) && pts(c.p, 4) ? { t: '4', p: pts(c.p, 4), W: c.W, H: c.H } : null;
}
export function normalizePart(s) {
  const type = Object.hasOwn(PART_TYPES, s.type) ? s.type : 'shaft', { dims, load } = PART_TYPES[type], known = new Set(dims.filter(f => f.type !== 'select').map(f => f.k));
  const neu = dims.map(f => ({ ...f, d: '', opts: f.opts && [['', ''], ...f.opts] }));
  return {
    id: typeof s.id === 'string' && /^[a-z0-9]+$/i.test(s.id) ? s.id : newId(), type, name: String(scalar(s.name) ?? ''), old: fill(dims, s.old), neu: fill(neu, s.neu), load: fill(load, s.load),
    traces: (Array.isArray(s.traces) ? s.traces : []).filter(t => isObj(t) && typeof t.img === 'string' && /^[a-z0-9]+$/i.test(t.img) && pos(t.w) && pos(t.h)).slice(0, MAX_TRACES).map(t => ({
      img: t.img, kind: t.kind === 'dxf' ? 'dxf' : 'img', name: String(scalar(t.name) ?? ''), w: t.w, h: t.h, cal: calOf(t.cal),
      marks: (Array.isArray(t.marks) ? t.marks : []).filter(m => isObj(m) && known.has(m.f) && Object.hasOwn(NEED, m.t) && pts(m.p, NEED[m.t])).map(m => ({ f: m.f, t: m.t, p: pts(m.p, NEED[m.t]) })) }))
  };
}
export const newPart = type => normalizePart({ type });
export const copyPart = p => normalizePart({ ...JSON.parse(JSON.stringify(p)), id: '', name: `${p.name || PART_TYPES[p.type].label}（写し）` });
export function normalize(src) {
  const s = isObj(src) ? src : {}, c = isObj(s.c) ? s.c : {}, use = isObj(s.use) ? s.use : {};
  const cands = (Array.isArray(c.cands) ? c.cands : []).filter(isObj).slice(0, MAX_CANDS).map(x => ({ name: String(scalar(x.name) ?? ''), mount: mountOf(x.mount), v: fill(FIT_ITEMS, x.v) }));
  const info = fill(INFO_FIELDS, s.info);
  for (const k in info) info[k] = String(info[k]);
  return {
    id: typeof s.id === 'string' && s.id ? s.id : newId(), info,
    use: Object.fromEntries(TOOLS.map(([k]) => [k, use[k] !== false])),
    p: (() => { const ids = new Set(); return (Array.isArray(s.p) ? s.p : []).filter(isObj).slice(0, MAX_PARTS).map(normalizePart).map(x => { if (ids.has(x.id)) x.id = newId(); ids.add(x.id); return x; }); })(),
    c: { mount: mountOf(c.mount), old: fill(FIT_ITEMS, c.old), room: fill(FIT_ITEMS.filter(i => i.rule === 'max'), c.room), cands: cands.length ? cands : [{ ...newCand(''), v: fill(FIT_ITEMS, {}) }] },
    b: fill(fields(CHAIN_GROUPS), s.b), a: fill(fields(WHEEL_GROUPS), s.a)
  };
}
export const newProject = (info = {}) => normalize({ info: { date: today(), ...info } });

// なぞりの元（写真・DXF）は、案件とは別に持つ。images：{ 番号: 中身の文字 }
export const imageIds = projects => [...new Set(projects.flatMap(p => p.p.flatMap(x => x.traces.map(t => t.img))))];
export const goodImage = s => typeof s === 'string' && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) || /^\{"unit":/.test(s));
export const fileText = (projects, images = {}) => JSON.stringify({ app: APP, ver: 2, projects, images }, null, 1);
export function parseImages(text) {
  const o = JSON.parse(text).images;
  return isObj(o) ? Object.fromEntries(Object.entries(o).filter(([k, v]) => /^[a-z0-9]+$/i.test(k) && goodImage(v))) : {};
}
export function parseFile(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('ファイルを読めませんでした（中身が壊れています）。'); }
  if (!isObj(o) || o.app !== APP || !Array.isArray(o.projects) || !o.projects.length) throw new Error('このツールで保存したファイルではありません。');
  return o.projects.map(normalize);
}

// サンプル（架空の内容）
export const sample = () => normalize({
  info: { name: '走行駆動部の更新（サンプル）', customer: 'サンプル物流株式会社', machine: 'スタッカークレーン 1号機', part: '走行', author: '', date: today(), note: '架空の内容です。' },
  p: [
    { type: 'shaft', name: '従動軸', old: { d1: 35, l1: 40, r1: 0.5, d2: 45, l2: 180, r2: 0.5, d3: 35, l3: 40, xa: 20, xb: 240, xf: 130, kl: 40, mat: 'S45C（焼ならし）' }, neu: { r1: 2, r2: 2, d2: 50, mat: 'S45C（調質）' }, load: { n: '3', rot: 'rot', F: 2.3, T: 158, kseg: '2' } },
    { type: 'plate', name: 'センサ取付板', old: { t: 9, B: 100, e: 120, hn: 2, hd: 14, he: 25, rn: 0, bM: 'M12', bc: '8.8', bt: 4, bn: 2, bp: 70, mat: 'SS400' }, neu: { e: 150, rn: 1, tr: 6, hr: 50 }, load: { mode: 'bend', W: 0.8, bolt: 'on' } },
    { type: 'frame', name: 'モータ架台の梁', old: { sec: 'C', H: 100, B: 50, t1: 5, t2: 7.5, L: 900, mat: 'SS400' }, neu: { hn: 1, hd: 14 }, load: { sup: 'ss', dist: 'p', W: 2 } },
    { type: 'rotor', name: '従動スプロケット', old: { D: 138.23, bw: 14, d: 45, Dh: 75, kl: '', mat: 'S45C（焼ならし）' }, neu: { d: 50 }, load: { kind: 'disk', T: 158 } }],
  c: { mount: 'foot', old: { d: 35, kb: 10, sl: 60, H: 110, pa: 165, pb: 180, e: 85, hd: 13, hn: 4, L: 480, W: 210, T: 260, m: 38, tb: '上' }, room: { L: 60, W: '', T: 30 },
    cands: [{ name: 'A社 0.75kW 1/30', mount: 'foot', v: { d: 35, kb: 10, sl: 60, H: 100, pa: 165, pb: 180, e: 85, hd: 13, hn: 4, L: 512, W: 205, T: 268, m: 36, tb: '上' } }, { name: 'B社 0.75kW 1/30', mount: 'foot', v: { d: 38, kb: 10, sl: 70, H: 110, pa: 150, pb: 180, e: 90, hd: 13, hn: 4, L: 455, W: 222, T: '', m: 44, tb: '左（軸の側から見て）' } }] },
  b: { P: 0.75, nm: 1730, i: 30, size: '80', z1: 12, z2: 17, lk: 'on', C: 399, el: 'on', eN: 10, eL: 256.5, sd: 50, sL: 180, sa: 90, kl: 40, bC: 35, bC0: 23.2 },
  a: { m1: 4200, x1: 1300, h1: 3500, m2: 1000, x2: 1400, h2: 9000, Lw: 2800, v: 80, ac: 0.3, dr: '1', D: 250, bw: 60, rail: '軽レール 22kg', rr: 8, Hw: 260, Hr: '', sd: 70, sL: 180, sa: 90, kl: 60, bC: 61.5, bC0: 45, g1on: 'on', g1m: 1100, g1e: 1200, g1L: 11000, g1v: 80, g1D: 90, g1b: 20, g1HB: '', g1C: 30.5, g1C0: 52 }
});
