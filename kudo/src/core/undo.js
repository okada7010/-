// 元に戻す・やり直す（案件ごと。このページを開いている間だけ）。同じ欄に続けて打った文字は、1回分にまとめる（solo：選ぶ欄・ボタンは、まとめない）
const GROUP = 10000;
const isObj = v => v !== null && typeof v === 'object';
export function changedPaths(a, b, at = '', out = []) {
  if (out.length > 1 || Object.is(a, b)) return out;
  if (!isObj(a) || !isObj(b) || (Array.isArray(a) && a.length !== b.length)) { out.push(at); return out; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) changedPaths(a[k], b[k], at ? `${at}.${k}` : k, out);
  return out;
}
export function createUndo({ max = 50 } = {}) {
  const all = new Map();
  const move = (id, from, to) => {
    const r = all.get(id);
    if (!r?.[from].length) return null;
    r[to].push(r.now); r.now = r[from].pop(); r.path = '';
    return JSON.parse(r.now);
  };
  return {
    open(p) { if (!all.has(p.id)) all.set(p.id, { now: JSON.stringify(p), back: [], fwd: [], path: '', at: 0 }); },
    note(p, at = Date.now(), solo = false) {
      this.open(p);
      const r = all.get(p.id), json = JSON.stringify(p);
      if (json === r.now) return;
      const ps = changedPaths(JSON.parse(r.now), JSON.parse(json)), path = ps.length === 1 && !solo ? ps[0] : '';
      if (!(path && path === r.path && at - r.at < GROUP && r.back.length)) { r.back.push(r.now); if (r.back.length > max) r.back.shift(); }
      Object.assign(r, { now: json, fwd: [], path, at });
    },
    undo: id => move(id, 'back', 'fwd'), redo: id => move(id, 'fwd', 'back'),
    canUndo: id => !!all.get(id)?.back.length, canRedo: id => !!all.get(id)?.fwd.length, forget: id => all.delete(id)
  };
}
