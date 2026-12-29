// PC とスマホの同期（Ver1.56〜）：それぞれの人の Google ドライブを通して、同じ現場を、どの端末でも出せるようにする
//   置き場所の形：現場は site:（現場の id）の JSON、写真・取り込んだファイルは file:（ファイルの id）。file: は、中身が変わらない（1回だけ送る）
//   base（端末ごとに覚える、前に合わせたときの内容）：{ rh: 置き場所の内容の印, lh: この端末の内容の印, json }。これと比べて、どちらが変わったかを見分ける
import { clone } from './util.js';
import { fileIdsOf } from './docs.js';

export const keepBlobDays = 30;
const isObj = v => v !== null && typeof v === 'object';
// 項目の並びと更新日に関わらない形
const canon = v => (Array.isArray(v) ? v.map(canon) : isObj(v) ? Object.fromEntries(Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => [k, canon(v[k])])) : v);
const flat = v => JSON.stringify(canon(v)) ?? '';
const same = (a, b) => flat(a) === flat(b);
export async function hashOf(site) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(flat({ ...site, updated: undefined })));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const NONE = Symbol('無い');
const byId = a => Array.isArray(a) && a.every(x => isObj(x) && typeof x.id === 'string' && x.id) && new Set(a.map(x => x.id)).size === a.length;
// 前の内容（base）から、両方の変更を合わせる。同じ所を両方で変えていたら、prefer の方を採り、places に場所を入れる
export function merge3(base, mine, theirs, prefer = 'mine') {
  const places = [];
  const go = (b, m, t, at) => {
    if (m === t || (m !== NONE && t !== NONE && same(m, t))) return m;
    if (b !== NONE && m !== NONE && same(m, b)) return t;
    if (b !== NONE && t !== NONE && same(t, b)) return m;
    if (b === NONE && (m === NONE || t === NONE)) return m === NONE ? t : m;       // 片方だけにある、新しいもの
    const list = byId(m) && byId(t) && (b === NONE || byId(b) || !isObj(b));
    if (list) {
      const map = a => new Map((byId(a) ? a : []).map(x => [x.id, x])), bm = map(b), mm = map(m), tm = map(t), ids = a => a.map(x => x.id).join('\n');
      const both = a => a.filter(x => bm.has(x.id) && mm.has(x.id) && tm.has(x.id));
      const first = byId(b) && ids(both(m)) === ids(both(b)) ? t : m;               // 並べ替えたのが相手だけなら、相手の順
      const order = [...first.map(x => x.id), ...(first === m ? t : m).map(x => x.id)].filter((x, i, a) => a.indexOf(x) === i), pick = (x, k) => (x.has(k) ? x.get(k) : NONE);
      return order.map(k => go(pick(bm, k), pick(mm, k), pick(tm, k), [...at, k])).filter(x => x !== NONE);
    }
    if (isObj(m) && isObj(t) && !Array.isArray(m) && !Array.isArray(t)) {
      const has = (o, k) => (isObj(o) && !Array.isArray(o) && Object.hasOwn(o, k) && o[k] !== undefined ? o[k] : NONE), out = {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
        const v = k === 'updated' && !at.length ? [m[k], t[k]].filter(Boolean).sort().pop() : go(has(b, k), has(m, k), has(t, k), [...at, k]);
        if (v !== NONE && v !== undefined) out[k] = v;
      }
      return out;
    }
    places.push(at.join('.'));
    return prefer === 'mine' ? m : t;
  };
  const value = clone(go(base ?? NONE, mine, theirs, []));
  return { value, places };
}

// 1回分の同期。返す値：{ pulled: 受け取った現場の数, pushed: 送った数, removed: 消した数, left: 次に回した数, files: 写真などの数 }
// remote：{ list(名前), get(id), read(id), create(名前, 印, 中身), update(id, 印, 中身), del(id) }　local：この端末の現場とファイル（ui/sync.js）
export async function syncAll({ remote, local, onStep = () => {} }) {
  const out = { pulled: 0, pushed: 0, removed: 0, left: 0, files: 0 };
  const all = await remote.list(), files = new Map(), sites = new Map();
  for (const f of all) {
    if (f.name.startsWith('file:')) files.set(f.name.slice(5), f);
    else if (f.name.startsWith('site:')) { const id = f.name.slice(5), x = sites.get(id); if (!x || older(f, x)) sites.set(id, f); }
  }
  const have = await local.blobIds();
  const up = async site => { for (const id of fileIdsOf(site)) if (have.has(id) && !files.has(id)) { const b = await local.blob(id); if (!b) continue; onStep('写真・ファイルを送っています…'); files.set(id, await remote.create(`file:${id}`, { k: 'file' }, b)); out.files++; } };
  const down = async site => { for (const id of fileIdsOf(site)) if (!have.has(id) && files.has(id)) { onStep('写真・ファイルを受け取っています…'); await local.putBlob(id, await remote.read(files.get(id).id)); have.add(id); out.files++; } };
  const mine = id => local.sites().find(s => s.id === id);

  // 1つの現場を合わせる。true：済んだ　false：次に回す　null：途中で変わったので、やり直す
  const one = async id => {
    const name = `site:${id}`, seen = sites.get(id), now = seen ? await remote.get(seen.id) : null, live = mine(id), base = await local.base(id);
    if (seen && !now) { sites.delete(id); return null; }
    if (now) sites.set(id, now);
    const gone = !!now && now.props.gone === '1';
    if (!live && local.gone()[id]) {                                                   // この端末で削除した
      if (now && !gone) {
        if (base && now.props.h !== base.rh) { local.clearGone(id); return null; }     // 削除のあとに、ほかの端末で直していた：戻す
        await remote.update(now.id, { gone: '1' });
      }
      await local.setBase(id, null); local.clearGone(id); return true;
    }
    if (live && local.gone()[id]) local.clearGone(id);                                 // 削除したあとで、また開いた
    if (!live && (!now || gone)) return true;
    if (!live) {                                                                       // ほかの端末で作った
      const site = JSON.parse(await textOf(await remote.read(now.id)));
      await down(site); const s = await local.put(site); if (!s) return false;
      await local.setBase(id, { rh: now.props.h, lh: await hashOf(s), json: JSON.stringify(s) }); out.pulled++; return true;
    }
    const lh = await hashOf(live), json = JSON.stringify(live), changed = !base || base.lh !== lh;
    if (gone && base && !changed) {                                                    // ほかの端末で削除した。こちらは直していない
      if (!local.canApply(id)) return false;
      if (!await local.remove(id)) return false;
      await local.setBase(id, null); out.removed++; return true;
    }
    const push = async (site, h) => {
      await up(site);
      const body = JSON.stringify(site);
      if (!now) {
        const f = await remote.create(name, { k: 'site', h }, body), twin = (await remote.list(name)).filter(x => x.id !== f.id);
        if (twin.some(x => older(x, f))) { await remote.del(f.id); sites.set(id, twin.sort((a, b) => (older(a, b) ? -1 : 1))[0]); return false; }   // 同時に、ほかの端末も作っていた
        sites.set(id, f);
      } else {
        const last = await remote.get(now.id);
        if (!last || last.props.h !== now.props.h || last.props.gone !== now.props.gone) return false;   // 送る直前に、ほかの端末が送っていた
        await remote.update(now.id, { h, gone: '' }, body);
      }
      out.pushed++; return true;
    };
    if (!now || gone) {
      if (!await push(JSON.parse(json), lh)) return null;
      await local.setBase(id, { rh: lh, lh, json }); return true;
    }
    const far = !base || now.props.h !== base.rh;
    if (!far && !changed) { await up(live); await down(live); return true; }
    if (!far) {
      if (!await push(JSON.parse(json), lh)) return null;
      await local.setBase(id, { rh: lh, lh, json }); return true;
    }
    if (now.props.h === lh) { await local.setBase(id, { rh: lh, lh, json }); return true; }
    if (!local.canApply(id)) return false;
    const site = JSON.parse(await textOf(await remote.read(now.id)));
    let next = site;
    if (changed) {
      const m = merge3(base ? JSON.parse(base.json) : null, JSON.parse(json), site);
      next = m.value;
      if (m.places.length) { const pick = await local.ask(live, m.places); if (!pick) return false; next = merge3(base ? JSON.parse(base.json) : null, JSON.parse(json), site, pick).value; }
    }
    await down(next);
    if (!mine(id) || await hashOf(mine(id)) !== lh) return null;                       // 受け取っている間に、こちらで直した
    if (!local.canApply(id)) return false;
    const s = await local.put(next); if (!s) return false;
    const h = await hashOf(s);
    out.pulled++;
    // 受け取った内容を、ここで base にする。こちらの変更も合わせたときは、次の回で送る
    await local.setBase(id, { rh: now.props.h, lh: changed ? await hashOf(site) : h, json: JSON.stringify(changed ? site : s) });
    return changed ? null : true;
  };

  const ids = [...new Set([...local.sites().map(s => s.id), ...Object.keys(local.gone()), ...sites.keys()])];
  for (const [n, id] of ids.entries()) {
    onStep(`現場を合わせています… ${n + 1} ／ ${ids.length}`);
    let r = null;
    for (let k = 0; r === null && k < 5; k++) r = await one(id);
    if (!r) out.left++;
  }
  // どの現場でも使わなくなった写真・ファイルを、しばらくしてから消す（全部の現場が合っているときだけ）
  if (!out.left) {
    const used = new Set(local.sites().flatMap(fileIdsOf));
    for (const [id, f] of files) if (!used.has(id) && Date.now() - Date.parse(f.created) > keepBlobDays * 864e5) await remote.del(f.id);
  }
  return out;
}
const older = (a, b) => (a.created === b.created ? a.id < b.id : a.created < b.created);
const textOf = async b => (typeof b === 'string' ? b : b.text());
