// Ver1.61：いろいろな入れ方で試して見つけた不具合（図面・施工資料・写真台帳）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSite } from '../src/core/model.js';
import { newDoc, revUp, waitingDoc } from '../src/core/docs.js';
import { normalizeAlbum, photoPool, addToAlbum, albumHtml } from '../src/core/album.js';
import { kyWorkbook, shijiWorkbook } from '../src/core/forms_xlsx.js';
import { hkMemo } from '../src/core/houkoku_draft.js';

const cellOf = (ws, text) => { let hit; ws.eachRow(r => r.eachCell(c => { if (!hit && c.value === text) hit = c; })); return hit; };
const tplDoc = (tpl, body) => ({ no: '施-001', type: 'x', cur: { rev: 1, date: '2026-12-29', body }, history: [] });

test('ファイル待ちの文書を改訂しても、待っているファイルの名前と置き場所は残る。あとで取り込むと、その文書に入る', () => {
  const d = newDoc({ group: 'zumen', no: '図-001', title: '配置図' }); Object.assign(d.cur, { want: '配置図.pdf', src: 'https://example.com/a' });
  revUp(d, { note: '改訂' });
  assert.deepEqual([d.cur.rev, d.cur.want, d.cur.src], [2, '配置図.pdf', 'https://example.com/a']);
  assert.equal(waitingDoc([d], 'zumen', '配置図.pdf'), d);
  revUp(d, { file: { id: 'f1', name: '配置図.pdf' } }); assert.equal(d.cur.want, undefined);   // ファイルが入ったら、待ちは終わり
});

test('写真台帳：回した写真は、もとの写真と同じものとして扱う（もう一度「まだ入っていない写真」に出さない）', () => {
  const s = newSite(); s.daily = [{ id: 'd', date: '2026-12-29', photos: [{ id: 'p1', name: 'a.jpg', w: 4, h: 3 }] }];
  s.album = normalizeAlbum({ items: [{ id: 'p9', src: 'p1', name: 'a.jpg' }] });
  assert.equal(s.album.items[0].src, 'p1');
  assert.deepEqual(photoPool(s).map(x => x.used), [true]); assert.equal(addToAlbum(s, photoPool(s)), 0);
  s.album = normalizeAlbum({ items: [{ id: 'p1' }] }); s.daily[0].photos = [{ id: 'p8', src: 'p1', name: 'a.jpg' }];   // 日報の側で回したとき
  assert.deepEqual(photoPool(s).map(x => x.used), [true]); assert.equal(addToAlbum(s, photoPool(s)), 0);
});

test('写真台帳：ほかの帳票と同じ折り返しの決まり（日本語の印）で出す。説明が長いと、字を小さくする', () => {
  const s = newSite(), it = cap => ({ id: 'p', name: 'a', cap });
  s.album = normalizeAlbum({ per: 2, items: [it('短い説明'), it('長い説明の文です。'.repeat(30))] });
  const h = albumHtml(s); assert.match(h, /^<div class="rp" lang="ja">/);
  assert.equal((h.match(/class="al-c"[^>]*style="font-size/g) || []).length, 1);
});

test('KYシートの Excel：折り返す長さの文は、行を高くする。右上の小さい欄は、字を縮めて収める', async () => {
  const long = '手すりの無い開口部のそばで作業するので、足を踏み外して、下の階に落ちるおそれがある。', memo = '台車の車輪に足をはさみそうになった。声をかけて止めた';
  const ws = kyWorkbook(newSite(), tplDoc('ky', { rounds: [{ danger: long, taisaku: '短い' }, { danger: '短い文' }], hiyariMemo: memo })).worksheets[0];
  assert.ok(ws.getRow(cellOf(ws, long).row).height >= 30); assert.equal(ws.getRow(cellOf(ws, '短い文').row).height, 18); assert.equal(cellOf(ws, memo).alignment.shrinkToFit, true);
});

test('作業指示書の Excel：下の注意書きが折り返すときは、行を高くする。1枠がとても長くても、行の高さは Excel の上限（409）を超えない', () => {
  const chui = '作業の前に、必ず電源を切り、札を掛けて、検電してから始めること。'.repeat(4), work = Array.from({ length: 45 }, (_, i) => `作業${i + 1}`).join('\n');
  const ws = shijiWorkbook(newSite(), tplDoc('shiji', { rows: [{ time: '9:00', work }], chui })).worksheets[0];
  assert.ok(ws.getRow(cellOf(ws, chui).row).height >= 30);
  const hs = []; ws.eachRow(r => hs.push(r.height || 0)); assert.ok(Math.max(...hs) <= 409, String(Math.max(...hs)));
});

test('作業報告書の下書き：24:00 は 0:00 にする（欄に入る形）。「設備停止時間：」のような文は、作業内容に残す', () => {
  const r = hkMemo('■ 設備名称：1号機\n■ 作業日：2026/12/22\n■ 作業時間：22:00〜24:00\n■ 作業内容：\n・レールを交換\n設備停止時間：90分でした。\n顧客立会い：あり\n', '2026-12-29');
  const txt = JSON.stringify(r); assert.match(txt, /設備停止時間/); assert.match(txt, /顧客立会い/); assert.match(txt, /1号機/); assert.doesNotMatch(txt, /24:00/); assert.match(txt, /00:00/);
});
