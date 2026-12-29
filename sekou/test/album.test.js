// Ver1.45：工事写真台帳・撮影日の読み取り・まとめて出す
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSite, normalizeSite } from '../src/core/model.js';
import { newDaily } from '../src/core/daily.js';
import { newDoc, fileIdsOf } from '../src/core/docs.js';
import { newBody } from '../src/core/templates.js';
import { bundleJobs } from '../src/core/bundle.js';
import { sampleSite } from '../src/core/sample.js';

const A = await import('../src/core/album.js').catch(() => ({}));
const { exifDate } = await import('../src/core/exif.js').catch(() => ({}));
const { outSets } = await import('../src/core/bundle.js');

const ph = (id, x) => ({ id, name: `${id}.jpg`, cap: '', w: 1600, h: 1200, ...x });
function site() {
  const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', koji: 'レール<交換>', sekosha: 'サンプル電機' });
  s.daily.push({ ...newDaily('2026-12-27'), naiyo: '芯出し', photos: [ph('b', { cap: '芯出し後', taken: '2026-12-26T16:40' })] }, { ...newDaily('2026-12-26'), naiyo: 'レール搬入', photos: [ph('a')] });
  const d = newDoc({ group: 'shiryo', type: '作業報告書', tpl: 'houkoku', body: { ...newBody('houkoku', s), date1: '2026-12-28', naiyo: '試運転', photos: [ph('c'), ph('a')] } }); s.docs.push(d);
  return s;
}

// 撮影日の入った JPEG の頭（APP1・Exif）を作る
function jpeg({ le = true, date = '2026:12:26 16:40:12', tag = 0x9003 } = {}) {
  const t = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 12 + 4 + 20), w16 = (v, o) => (le ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o)), w32 = (v, o) => (le ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  t.write(le ? 'II' : 'MM', 0, 'latin1'); w16(42, 2); w32(8, 4);
  w16(1, 8); w16(0x8769, 10); w16(4, 12); w32(1, 14); w32(26, 18); w32(0, 22);
  w16(1, 26); w16(tag, 28); w16(2, 30); w32(20, 32); w32(44, 36); w32(0, 40); t.write(date + '\0', 44, 'latin1');
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]), len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2);
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xe1]), len, body, Buffer.from([0xff, 0xda, 0, 2])]));
}
test('撮影日：写真（JPEG）の Exif から読む。無い・壊れている・日付でないときは空', () => {
  assert.equal(exifDate(jpeg()), '2026-12-26T16:40'); assert.equal(exifDate(jpeg({ le: false })), '2026-12-26T16:40');
  assert.equal(exifDate(jpeg({ date: '0000:00:00 00:00:00' })), ''); assert.equal(exifDate(jpeg({ tag: 0x9999 })), '');
  for (const b of [new Uint8Array(), new Uint8Array([0x89, 0x50, 0x4e, 0x47]), jpeg().slice(0, 40), jpeg().slice(0, 70), new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])]) assert.equal(exifDate(b), '');
});

test('写真台帳：日報・作業報告書の写真を、撮った順に選べる。同じ写真は1回だけ', () => {
  const s = site(), p = A.photoPool(s);
  assert.deepEqual(p.map(x => [x.id, x.date, x.koshu, x.cap, x.used]), [['a', '2026-12-26', 'レール搬入', '', false], ['b', '2026-12-26', '芯出し', '芯出し後', false], ['c', '2026-12-28', '試運転', '', false]]);
  assert.match(p[0].from, /^日報/); assert.match(p[2].from, /^作業報告書/);
  assert.equal(A.addToAlbum(s, p.slice(1)), 2); assert.equal(A.addToAlbum(s, [p[0], p[1]]), 1);             // もう入っているものは足さない
  assert.deepEqual(s.album.items.map(x => x.id), ['b', 'a', 'c'], '撮影日の順に入る（同じ日は、あとから足したものが後ろ）'); assert.deepEqual(A.photoPool(s).map(x => x.used), [true, true, true]);
  // 日報から外しても、台帳が使っている間は、写真のファイルを残す
  s.daily = []; s.docs = []; assert.deepEqual(fileIdsOf(s).sort(), ['a', 'b', 'c']);
});
test('写真台帳：1枚に3枚（または2枚）ずつ。工種・場所・説明・撮影日が入り、文字はそのまま出る', () => {
  const s = site(); A.addToAlbum(s, A.photoPool(s)); for (let k = 0; k < 4; k++) s.album.items.push({ ...ph(`x${k}`), date: '', koshu: '', basho: '', cap: '' });
  Object.assign(s.album.items[0], { basho: '1番レーン', cap: '1行目\n<b>' });
  const t = A.albumHtml(s, { urls: { a: 'data:image/jpeg;base64,AA' } });
  assert.equal((t.match(/class="sheet/g) || []).length, 3); assert.match(t, /1／3/); assert.match(t, /工事写真台帳/);
  assert.ok(t.includes('レール&lt;交換&gt;') && t.includes('1行目<br>&lt;b&gt;') && t.includes('1番レーン') && t.includes('data:image/jpeg;base64,AA')); assert.match(t, /写真のファイルが見つかりません/);
  s.album.per = 2; assert.equal((A.albumHtml(s).match(/class="sheet/g) || []).length, 4);
  assert.deepEqual(A.boardLines(s, s.album.items[0]), [['工事名', 'レール<交換>'], ['工種', 'レール搬入'], ['場所', '1番レーン'], ['撮影日', '2026年12月26日'], ['施工者', 'サンプル電機']]);
});
test('写真台帳：古い現場・壊れた値でも、空の台帳として開ける', () => {
  for (const a of [undefined, null, 'x', { items: 'x', per: 9 }, { items: [null, { name: 'なし' }] }]) assert.deepEqual(normalizeSite({ album: a }).album, { per: 3, board: false, items: [] });
  assert.deepEqual(normalizeSite({ album: { per: 2, board: true, items: [{ id: 'q' }] } }).album, { per: 2, board: true, items: [{ id: 'q', name: '写真.jpg', date: '', koshu: '', basho: '', cap: '', w: 0, h: 0 }] });
});

test('まとめて出す：着工前・完了の組を選べる。写真台帳も、資料として出る', () => {
  const s = sampleSite(); s.album = { per: 3, board: false, items: [{ ...ph('a'), date: '', koshu: '', basho: '' }] };
  const jobs = bundleJobs(s), al = jobs.find(j => j.kind === 'album'); assert.ok(al && al.html && al.xl && al.name.includes('工事写真台帳') && al.photos.length === 1);
  assert.ok(jobs.every(j => j.kind && j.id)); assert.equal(new Set(jobs.map(j => j.id)).size, jobs.length);
  const sets = outSets(jobs), by = k => sets.find(x => x.k === k).ids.map(id => jobs.find(j => j.id === id).kind);
  assert.deepEqual(sets.map(x => x.k), ['before', 'after', 'all']);
  assert.ok(by('before').includes('sched') && by('before').every(k => ['info', 'sched', 'keikaku', 'youryou', 'tejun', 'shiji', 'ky'].includes(k)));
  assert.ok(by('after').includes('album') && by('after').includes('daily') && by('after').every(k => ['sched', 'daily', 'monthly', 'houkoku', 'kanryo', 'album'].includes(k)));
  assert.equal(by('all').length, jobs.length);
});

test('黒板の欄：長い文・縦長の写真でも、写真の半分より低い。短い文は、いままでの大きさ', () => {
  const measure = (f, t) => [...t].length * f, ls = v => [['工事名', v], ['工種', '機械'], ['場所', v], ['撮影日', '2026年12月29日'], ['施工者', '株式会社APT']];
  const a = A.boardLayout(measure, 1000, 750, ls('見本の工事')); assert.equal(a.f, 23); assert.equal(a.y + a.bh + a.m, 750);
  for (const [w, h] of [[1000, 750], [750, 1000], [1000, 420], [320, 240]]) for (const n of [40, 120, 600]) {
    const b = A.boardLayout(measure, w, h, ls('あ'.repeat(n)));
    assert.ok(b.bh <= h * 0.5 && b.y >= 0, `${w}x${h} ${n}字 高さ ${b.bh}`); assert.ok(b.x + b.bw <= w);
    assert.deepEqual(b.rows.map(r => r[0]), ['工事名', '工種', '場所', '撮影日', '施工者']);
  }
  assert.match(A.boardLayout(measure, 1000, 750, ls('あ'.repeat(600))).rows[0][1].at(-1), /…$/);
});
