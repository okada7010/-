// 元に戻す・やり直す（Ver1.46）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUndo, changedPaths } from '../src/core/undo.js';
import { newSite } from '../src/core/model.js';
import { splitDrops } from '../src/core/undo.js';

const site = () => { const s = newSite(); s.info.koji = 'A'; return s; };

test('元に戻す：変更の前の内容に戻り、やり直すと、また進む', () => {
  const u = createUndo(), s = site();
  u.open(s); s.info.koji = 'B'; u.note(s, 0); s.todos.push({ id: 't', naiyo: 'x' }); u.note(s, 9e4);
  assert.deepEqual([u.canUndo(s.id), u.canRedo(s.id)], [true, false]);
  const a = u.undo(s); assert.deepEqual([a.site.todos.length, a.site.info.koji, a.key], [0, 'B', 'todos']);
  const b = u.undo(a.site); assert.deepEqual([b.site.info.koji, b.key], ['A', 'info']); assert.equal(u.undo(b.site), null);
  const c = u.redo(b.site); assert.equal(c.site.info.koji, 'B'); assert.equal(u.redo(c.site).site.todos.length, 1);
});
test('元に戻す：戻したあとに直すと、やり直しは消える。更新日だけの違い・変更なしは、数えない', () => {
  const u = createUndo(), s = site();
  u.open(s); s.updated = '2030-01-01'; u.note(s, 0); assert.equal(u.canUndo(s.id), false);
  s.info.koji = 'B'; u.note(s, 1); const a = u.undo(s).site; a.info.koji = 'C'; u.note(a, 9e4);
  assert.equal(u.canRedo(s.id), false); assert.equal(u.undo(a).site.info.koji, 'A');
});
test('元に戻す：同じ欄に続けて打った文字は、1回で戻る。別の欄・時間が空いたものは、分ける', () => {
  const u = createUndo(), s = site();
  u.open(s); for (const [v, t] of [['B', 0], ['BC', 1000], ['BCD', 2000]]) { s.info.koji = v; u.note(s, t); }
  s.info.biko = 'x'; u.note(s, 3000); s.info.biko = 'xy'; u.note(s, 60000);
  const a = u.undo(s).site; assert.equal(a.info.biko, 'x'); const b = u.undo(a).site; assert.deepEqual([b.info.biko || '', b.info.koji], ['', 'BCD']); assert.equal(u.undo(b).site.info.koji, 'A');
});
test('元に戻す：覚えるのは決めた数まで。現場ごとに分ける。覚えている写真の id を返す', () => {
  const u = createUndo({ max: 3 }), s = site(), o = site();
  u.open(s); u.open(o); s.album.items.push({ id: 'p1' }); u.note(s, 0);
  s.album.items = []; u.note(s, 1e5); assert.ok(u.fileIds().has('p1')); assert.equal(u.canUndo(o.id), false);
  for (let k = 0; k < 4; k++) { s.info.koji = `K${k}`; u.note(s, 1e6 * (k + 2)); }
  let n = 0, x = s, r; while ((r = u.undo(x))) { x = r.site; n++; } assert.equal(n, 3);
  u.forget(s.id); assert.equal(u.fileIds().has('p1'), false); assert.equal(u.canRedo(s.id), false);
});
test('変わった所：1か所なら その道、2か所以上なら 2つまで', () => {
  assert.deepEqual(changedPaths({ a: { b: 1 }, c: [1, 2] }, { a: { b: 2 }, c: [1, 2] }), ['a.b']);
  assert.equal(changedPaths({ a: 1, b: 1, c: 1 }, { a: 2, b: 2, c: 2 }).length, 2);
  assert.deepEqual(changedPaths({ c: [1] }, { c: [1, 2] }), ['c']);
});
test('消すのを待つファイル：使っているものは外し、1日を過ぎたものだけ消す', () => {
  const now = 10 * 864e5, r = splitDrops({ a: now - 2 * 864e5, b: now - 1000, c: now - 3 * 864e5 }, new Set(['c']), now);
  assert.deepEqual(r, { del: ['a'], keep: { b: now - 1000 } });
  assert.deepEqual(splitDrops(null, new Set(), now), { del: [], keep: {} });
});

test('区切ると、同じ欄の続きの変更でも、別の1回になる（棒を続けて動かしたとき）', () => {
  const u = createUndo(), s = { id: 'a', x: 0 }; u.open(s);
  s.x = 1; u.note(s, 1000); s.x = 2; u.note(s, 2000); u.cut('a'); s.x = 3; u.note(s, 3000);
  assert.equal(u.undo(s).site.x, 2); assert.equal(u.undo(s).site.x, 0); u.cut('無い現場');
});

test('元に戻す：続けて消した行・写真は、1つずつ戻る（文字の続きだけをまとめる）', () => {
  const u = createUndo(), s = site(); s.todos.push({ id: 'a' }, { id: 'b' }, { id: 'c' }); u.open(s);
  s.todos.pop(); u.note(s, 0); s.todos.pop(); u.note(s, 1000);
  assert.deepEqual(u.undo(s).site.todos.map(t => t.id), ['a', 'b']);
});
