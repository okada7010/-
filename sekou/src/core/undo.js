// 元に戻す・やり直す（Ver1.46〜）：ブラウザに保存するたびに、変更の前の内容を、現場ごとに覚える（このページを開いている間だけ）
//   ・同じ欄に続けて打った文字は、1回分にまとめる　・写真などのファイルは、id だけを覚える（中身を消すのは、あとまわしにする。splitDrops）
import { fileIdsOf } from './docs.js';

const GROUP = 10000;            // 同じ欄の変更を、1回分にまとめる間（ミリ秒）
const DAY = 86400000;
const snap = site => JSON.stringify({ ...site, updated: '' });
const isObj = v => v !== null && typeof v === 'object';

// 変わった所の道（'info.koji' など）。2つ見つけたら、そこでやめる。配列の数が変わったときは、その配列の道
export function changedPaths(a, b, at = '', out = []) {
  if (out.length > 1 || Object.is(a, b)) return out;
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) { out.push(at); return out; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) changedPaths(a[k], b[k], at ? `${at}.${k}` : k, out);
  return out;
}

// その道の値
const valueAt = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);

export function createUndo({ max = 30 } = {}) {
  const all = new Map();        // 現場の id → { now, back: [{ json, key }], fwd: [...], path, at }
  const move = (site, from, to) => {
    const r = all.get(site.id);
    if (!r || !r[from].length) return null;
    const { json, key } = r[from].pop();
    r[to].push({ json: r.now, key }); r.now = json; r.path = '';
    return { site: { ...JSON.parse(json), updated: site.updated }, key };
  };
  return {
    // 現場を開いたとき：いまの内容を、はじめの内容として覚える（もう覚えていれば、何もしない）
    open(site) { if (!all.has(site.id)) all.set(site.id, { now: snap(site), back: [], fwd: [], path: '', at: 0 }); },
    // 保存のとき：前に覚えた内容から変わっていれば、1回分として覚える
    note(site, at = Date.now()) {
      const r = all.get(site.id), json = snap(site);
      if (!r) { this.open(site); return; }
      if (json === r.now) return;
      const ps = changedPaths(JSON.parse(r.now), JSON.parse(json)), one = ps.length === 1 ? ps[0] : '', path = one && !isObj(valueAt(site, one)) ? one : '';   // 行・写真の数が変わったときは、続けて消しても、1つずつ戻せるようにする
      const ks = [...new Set(ps.map(p => p.split('.')[0]))], keys = ks.some(k => /^zac/.test(k)) && ks.every(k => /^(info|zac|zacMore)$/.test(k)) ? ['zac'] : ks;   // 案件を読むと、JOBNo.（現場情報）も一緒に変わる
      if (!(path && path === r.path && at - r.at < GROUP && r.back.length)) { r.back.push({ json: r.now, key: keys.length === 1 ? keys[0] : '' }); if (r.back.length > max) r.back.shift(); }
      Object.assign(r, { now: json, fwd: [], path, at });
    },
    // 次の変更は、同じ欄の続きでも、別の1回にする（棒を動かす・並べ替えるなど、1回ずつ戻したい操作の前に呼ぶ）
    cut(id) { const r = all.get(id); if (r) r.path = ''; },
    // 戻した内容を整え直したとき：それを、いまの内容として覚え直す
    rebase(site) { const r = all.get(site.id); if (r) r.now = snap(site); },
    undo: site => move(site, 'back', 'fwd'),
    redo: site => move(site, 'fwd', 'back'),
    canUndo: id => !!all.get(id)?.back.length,
    canRedo: id => !!all.get(id)?.fwd.length,
    forget(id) { all.delete(id); },
    // 覚えている内容が指しているファイルの id
    fileIds() { return new Set([...all.values()].flatMap(r => [...r.back, ...r.fwd].flatMap(x => fileIdsOf(JSON.parse(x.json))))); }
  };
}

// 消すのを待っているファイル { id: 頼まれた時刻 } を、「いま消すもの」と「まだ待つもの」に分ける。また使われているものは、待ちから外す
export function splitDrops(wait, used, now = Date.now()) {
  const del = [], keep = {};
  for (const [id, t] of Object.entries(wait || {})) { if (used.has(id)) continue; if (now - t > DAY) del.push(id); else keep[id] = t; }
  return { del, keep };
}
