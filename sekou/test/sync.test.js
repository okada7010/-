// Ver1.56：PC とスマホの同期（Google ドライブ）。ドライブの代わりに、覚えるだけの置き場所で確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3, hashOf, syncAll, keepBlobDays } from '../src/core/sync.js';
import { newSite, normalizeSite } from '../src/core/model.js';
import { clone } from '../src/core/util.js';

// 置き場所（ドライブの代わり）
function cloud() {
  let n = 0; const m = new Map(), log = [];
  const meta = f => ({ id: f.id, name: f.name, props: { ...f.props }, created: f.created });
  return {
    m, log, hook: null,
    async list(name) { return [...m.values()].filter(f => !name || f.name === name).map(meta); },
    async get(id) { return m.has(id) ? meta(m.get(id)) : null; },
    async read(id) { return m.get(id).body; },
    async create(name, props, body) { const f = { id: `r${++n}`, name, props, body, created: new Date(Date.now() + n).toISOString() }; m.set(f.id, f); log.push(`create ${name}`); return meta(f); },
    async update(id, props, body) { const f = m.get(id); Object.assign(f, { props: { ...f.props, ...props } }, body === undefined ? {} : { body }); log.push(`update ${f.name}`); return meta(f); },
    async del(id) { log.push(`del ${m.get(id).name}`); m.delete(id); }
  };
}
// 端末1台分
function device(sites = []) {
  const d = {
    sites: sites.map(s => normalizeSite(clone(s))), gone: {}, bases: new Map(), blobs: new Map(), asked: [], pick: 'mine', busy: false,
    local: {
      sites: () => d.sites, gone: () => d.gone, clearGone: id => { delete d.gone[id]; },
      base: async id => d.bases.get(id) || null, setBase: async (id, b) => { if (b) d.bases.set(id, clone(b)); else d.bases.delete(id); },
      blobIds: async () => new Set(d.blobs.keys()), blob: async id => d.blobs.get(id), putBlob: async (id, b) => { d.blobs.set(id, b); },
      canApply: () => !d.busy,
      put: async site => { const s = normalizeSite(site), k = d.sites.findIndex(x => x.id === s.id); if (k < 0) d.sites.push(s); else d.sites[k] = s; return s; },
      remove: async id => { d.sites = d.sites.filter(s => s.id !== id); return true; },
      ask: async (site, places) => { d.asked.push(places); return d.pick; }
    }
  };
  d.sync = c => syncAll({ remote: c, local: d.local });
  d.del = id => { d.sites = d.sites.filter(s => s.id !== id); d.gone[id] = Date.now(); };
  return d;
}
const site1 = () => { const s = newSite('昇降ワイヤ交換工事'); s.info.kyaku = 'サンプル物流株式会社'; s.todos = [{ id: 't1', text: '養生' }, { id: 't2', text: '片付け' }]; return normalizeSite(s); };

test('同期：PC で作った現場が、写真ごと、まっさらなスマホに出る。もう一度しても、何も送らない', async () => {
  const s = site1(); s.daily = [{ id: 'd1', date: '2026-12-29', photos: [{ id: 'p1', name: 'a.jpg' }] }];
  const c = cloud(), pc = device([s]), sp = device(); pc.blobs.set('p1', 'JPEG');
  await pc.sync(c); const r = await sp.sync(c);
  assert.equal(sp.sites[0].info.kyaku, 'サンプル物流株式会社'); assert.equal(sp.blobs.get('p1'), 'JPEG'); assert.equal(r.pulled, 1);
  c.log.length = 0; await pc.sync(c); await sp.sync(c); assert.deepEqual(c.log, []);
});

test('同期：片方だけの変更は、もう片方に入る。別々の所の変更は、両方残る（聞かない）', async () => {
  const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
  sp.sites[0].info.genba = '第一物流センター'; await sp.sync(c); await pc.sync(c); assert.equal(pc.sites[0].info.genba, '第一物流センター');
  pc.sites[0].todos[0].text = '養生（PC）'; pc.sites[0].todos.push({ id: 't3', text: 'PC で足した' });
  sp.sites[0].todos[1].text = '片付け（スマホ）'; sp.sites[0].todos.push({ id: 't4', text: 'スマホで足した' });
  await pc.sync(c); await sp.sync(c); await pc.sync(c);
  for (const d of [pc, sp]) { assert.deepEqual(d.sites[0].todos.map(t => t.text).sort(), ['PC で足した', 'スマホで足した', '片付け（スマホ）', '養生（PC）'].sort()); assert.deepEqual(d.asked, []); }
});

test('同期：同じ欄を両方で変えたときだけ聞く。選んだ方が、両方に入る', async () => {
  for (const [pick, want] of [['mine', 'スマホ'], ['theirs', 'PC']]) {
    const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
    pc.sites[0].info.biko = 'PC'; sp.sites[0].info.biko = 'スマホ'; sp.pick = pick;
    await pc.sync(c); await sp.sync(c); await pc.sync(c);
    assert.deepEqual(sp.asked, [['info.biko']]); assert.deepEqual([pc.sites[0].info.biko, sp.sites[0].info.biko], [want, want]);
  }
  // 選ばずに閉じたら、その現場は、何も変えない
  const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
  pc.sites[0].info.biko = 'PC'; sp.sites[0].info.biko = 'スマホ'; sp.pick = null; await pc.sync(c); const r = await sp.sync(c);
  assert.equal(r.left, 1); assert.equal(sp.sites[0].info.biko, 'スマホ'); await pc.sync(c); assert.equal(pc.sites[0].info.biko, 'PC');
});

test('同期：片方で消した項目は、消える。もう片方で直していたら、残して聞く', () => {
  const b = { list: [{ id: 'a', v: 1 }, { id: 'b', v: 1 }] };
  assert.deepEqual(merge3(b, { list: [{ id: 'a', v: 1 }] }, clone(b)), { value: { list: [{ id: 'a', v: 1 }] }, places: [] });
  const r = merge3(b, { list: [{ id: 'a', v: 1 }] }, { list: [{ id: 'a', v: 1 }, { id: 'b', v: 2 }] }, 'theirs');
  assert.deepEqual(r, { value: { list: [{ id: 'a', v: 1 }, { id: 'b', v: 2 }] }, places: ['list.b'] });
  // 並べ替えは、変えた方の順。id の無い表は、まるごとで比べる
  assert.deepEqual(merge3(b, { list: [...b.list].reverse() }, clone(b)).value.list.map(x => x.id), ['b', 'a']);
  assert.deepEqual(merge3({ e: [{ n: 1 }] }, { e: [{ n: 1 }] }, { e: [{ n: 2 }] }), { value: { e: [{ n: 2 }] }, places: [] });
});

test('同期：現場を削除すると、ほかの端末からも消える。ほかの端末で直していたら、消さずに戻す', async () => {
  const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
  pc.del(pc.sites[0].id); await pc.sync(c); await sp.sync(c); assert.equal(sp.sites.length, 0); await pc.sync(c); assert.equal(pc.sites.length, 0);
  pc.sites = [normalizeSite(clone(site1()))]; pc.sites[0].id = 'S9'; await pc.sync(c); await sp.sync(c); const keep = clone(pc.sites[0]); pc.del('S9'); await pc.sync(c); await sp.sync(c); pc.sites = [keep]; await pc.sync(c); await sp.sync(c); assert.equal(sp.sites[0]?.id, 'S9', '削除のあと、保存したファイルから開き直したら、また出る');
  const c2 = cloud(), a = device([site1()]), b = device(); await a.sync(c2); await b.sync(c2);
  a.del(a.sites[0].id); b.sites[0].info.biko = '直した'; await a.sync(c2); await b.sync(c2); await a.sync(c2);
  assert.equal(b.sites[0].info.biko, '直した'); assert.equal(a.sites[0].info.biko, '直した');
});

test('同期：ブラウザのデータが空になっただけでは、ドライブの現場を消さない（消したと分かるものだけ消す）', async () => {
  const c = cloud(), pc = device([site1()]); await pc.sync(c); pc.sites = []; await pc.sync(c);
  assert.equal(pc.sites.length, 1);
});

test('同期：入力の途中は、画面の内容を替えない。送っている間に直した分も、次で送る', async () => {
  const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
  pc.sites[0].info.biko = 'PC'; await pc.sync(c); sp.busy = true; const r = await sp.sync(c); assert.equal(r.left, 1); assert.equal(sp.sites[0].info.biko, '');
  sp.busy = false; await sp.sync(c); assert.equal(sp.sites[0].info.biko, 'PC');
  const up = c.update; c.update = async (...a) => { const x = await up(...a); sp.sites[0].info.rule = '送っている間'; c.update = up; return x; };
  sp.sites[0].info.biko = 'スマホ'; await sp.sync(c); await sp.sync(c); await pc.sync(c); assert.deepEqual([pc.sites[0].info.biko, pc.sites[0].info.rule], ['スマホ', '送っている間']);
});

test('同期：送る直前に、ほかの端末が先に送っていたら、上書きせずに合わせる', async () => {
  const c = cloud(), pc = device([site1()]), sp = device(); await pc.sync(c); await sp.sync(c);
  pc.sites[0].info.biko = 'PC'; sp.sites[0].info.rule = 'スマホ';
  const list = c.list; c.list = async n => { const x = await list(n); c.list = list; await pc.sync(c); return x; };   // スマホが一覧を読んだ直後に、PC が送る
  await sp.sync(c); await pc.sync(c); for (const d of [pc, sp]) assert.deepEqual([d.sites[0].info.biko, d.sites[0].info.rule], ['PC', 'スマホ']);
});

test('同期：2台が同時に同じ現場を初めて送っても、1つにまとまる', async () => {
  const s = site1(), c = cloud(), pc = device([s]), sp = device([s]); sp.sites[0].todos.push({ id: 't9', text: 'スマホ' });
  const cr = c.create; let once = true; c.create = async (...a) => { if (once) { once = false; await pc.sync(c); } return cr(...a); };
  await sp.sync(c); await pc.sync(c);
  assert.equal([...c.m.values()].filter(f => f.name.startsWith('site:')).length, 1); for (const d of [pc, sp]) assert.equal(d.sites[0].todos.length, 3);
});

test('同期：使わなくなった写真は、30日を過ぎてから、ドライブから消す。合わせ残しがあるときは消さない', async () => {
  const s = site1(); s.daily = [{ id: 'd1', date: '2026-12-29', photos: [{ id: 'p1', name: 'a.jpg' }] }];
  const c = cloud(), pc = device([s]); pc.blobs.set('p1', 'J'); await pc.sync(c); pc.sites[0].daily[0].photos = []; await pc.sync(c);
  const f = () => [...c.m.values()].find(x => x.name === 'file:p1'); assert.ok(f()); f().created = new Date(Date.now() - (keepBlobDays + 1) * 864e5).toISOString();
  await pc.sync(c); assert.equal(f(), undefined);
});

test('同期：項目の並び・更新日が違うだけなら、同じ内容とみなす', async () => {
  assert.equal(await hashOf({ a: 1, b: { c: 1, d: 2 }, updated: 'x' }), await hashOf({ b: { d: 2, c: 1 }, a: 1, updated: 'y' }));
  assert.notEqual(await hashOf({ a: 1 }), await hashOf({ a: 2 }));
});
