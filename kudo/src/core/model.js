// 案件のデータの形
import { CHAIN_GROUPS } from './chain.js';
import { WHEEL_GROUPS } from './wheel.js';
import { FIT_ITEMS, MOUNTS, newCand } from './fit.js';

export const APP = 'kudobu-kentou';
export const MAX_CANDS = 3;
export const TOOLS = [['c', '取り合い'], ['b', 'チェーン・軸'], ['a', '車輪・レール']];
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

export function normalize(src) {
  const s = isObj(src) ? src : {}, c = isObj(s.c) ? s.c : {}, use = isObj(s.use) ? s.use : {};
  const cands = (Array.isArray(c.cands) ? c.cands : []).filter(isObj).slice(0, MAX_CANDS).map(x => ({ name: String(scalar(x.name) ?? ''), mount: mountOf(x.mount), v: fill(FIT_ITEMS, x.v) }));
  const info = fill(INFO_FIELDS, s.info);
  for (const k in info) info[k] = String(info[k]);
  return {
    id: typeof s.id === 'string' && s.id ? s.id : newId(), info,
    use: Object.fromEntries(TOOLS.map(([k]) => [k, use[k] !== false])),
    c: { mount: mountOf(c.mount), old: fill(FIT_ITEMS, c.old), room: fill(FIT_ITEMS.filter(i => i.rule === 'max'), c.room), cands: cands.length ? cands : [{ ...newCand(''), v: fill(FIT_ITEMS, {}) }] },
    b: fill(fields(CHAIN_GROUPS), s.b), a: fill(fields(WHEEL_GROUPS), s.a)
  };
}
export const newProject = (info = {}) => normalize({ info: { date: today(), ...info } });

export const fileText = projects => JSON.stringify({ app: APP, ver: 1, projects }, null, 1);
export function parseFile(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('ファイルを読めませんでした（中身が壊れています）。'); }
  if (!isObj(o) || o.app !== APP || !Array.isArray(o.projects) || !o.projects.length) throw new Error('このツールで保存したファイルではありません。');
  return o.projects.map(normalize);
}

// サンプル（架空の内容）
export const sample = () => normalize({
  info: { name: '走行駆動部の更新（サンプル）', customer: 'サンプル物流株式会社', machine: 'スタッカークレーン 1号機', part: '走行', author: '', date: today(), note: '架空の内容です。' },
  c: { mount: 'foot', old: { d: 35, kb: 10, sl: 60, H: 110, pa: 165, pb: 180, e: 85, hd: 13, hn: 4, L: 480, W: 210, T: 260, m: 38, tb: '上' }, room: { L: 60, W: '', T: 30 },
    cands: [{ name: 'A社 0.75kW 1/30', mount: 'foot', v: { d: 35, kb: 10, sl: 60, H: 100, pa: 165, pb: 180, e: 85, hd: 13, hn: 4, L: 512, W: 205, T: 268, m: 36, tb: '上' } }, { name: 'B社 0.75kW 1/30', mount: 'foot', v: { d: 38, kb: 10, sl: 70, H: 110, pa: 150, pb: 180, e: 90, hd: 13, hn: 4, L: 455, W: 222, T: '', m: 44, tb: '左（軸の側から見て）' } }] },
  b: { P: 0.75, nm: 1730, i: 30, size: '80', z1: 12, z2: 17, lk: 'on', C: 399, el: 'on', eN: 10, eL: 256.5, sd: 50, sL: 180, sa: 90, kl: 40, bC: 35, bC0: 23.2 },
  a: { m1: 4200, x1: 1300, h1: 3500, m2: 1000, x2: 1400, h2: 9000, Lw: 2800, v: 80, ac: 0.3, dr: '1', D: 250, bw: 60, rail: '軽レール 22kg', rr: 8, Hw: 260, Hr: '', sd: 70, sL: 180, sa: 90, kl: 60, bC: 61.5, bC0: 45, g1on: 'on', g1m: 1100, g1e: 1200, g1L: 11000, g1v: 80, g1D: 90, g1b: 20, g1HB: '', g1C: 30.5, g1C0: 52 }
});
