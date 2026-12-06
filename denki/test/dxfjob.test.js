// 読み込みの手順（開く → 調べる → シートを選んで下絵にする）の確認。画面とは別の処理（Worker）と画面で同じものを使う。実行： npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readDxf, buildDraft } from '../src/core/dxfin.js';
import { openDxf, buildSheets, pageCodes, convertTimeout, IMPORT_MAX_SHEETS, IMPORT_MAX_SHAPES } from '../src/core/dxfjob.js';

const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
const dxf = (ents, blocks = []) => P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [0, 'LAYER'], [2, 'HIDE'], [70, 0], [62, -7], [0, 'ENDTAB'], [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'BLOCKS'], ...blocks, [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'ENTITIES'], ...ents, [0, 'ENDSEC'], [0, 'EOF']]);
const bytesOf = text => new TextEncoder().encode(text);
// 3 列 × 2 行の図面集。1 枚は 400×277 の枠（閉じた折れ線）、札は TITLE ブロックの属性 PAGE
const book = ({ pages = ['01', '02', '03', '04', '05', '06'], perSheet = 20, hidden = 0 } = {}) => {
  const ents = [];
  pages.forEach((pg, k) => {
    const ox = (k % 3) * 450, oy = (1 - Math.floor(k / 3)) * 320;
    ents.push([0, 'LWPOLYLINE'], [8, 'AUX'], [90, 4], [70, 1], [10, ox + 10], [20, oy + 10], [10, ox + 410], [20, oy + 10], [10, ox + 410], [20, oy + 287], [10, ox + 10], [20, oy + 287]);
    if (pg) ents.push([0, 'INSERT'], [8, 'TITLE'], [2, 'TITLE'], [10, ox], [20, oy], [66, 1], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 395], [20, oy + 14], [40, 3], [1, pg], [2, 'PAGE'], [0, 'SEQEND'], [8, '0']);
    for (let i = 0; i < perSheet; i++) ents.push([0, 'LINE'], [8, 'WIRE'], [10, ox + 30 + i * 10], [20, oy + 60], [11, ox + 30 + i * 10], [21, oy + 200]);
    for (let i = 0; i < hidden; i++) ents.push([0, 'LINE'], [8, 'HIDE'], [10, ox + 30], [20, oy + 30 + i], [11, ox + 300], [21, oy + 30 + i]);
  });
  ents.push([0, 'LINE'], [8, '0'], [10, -200], [20, -200], [11, -150], [21, -200], [0, 'TEXT'], [8, '0'], [10, -200], [20, -190], [40, 5], [1, 'メモ']);
  return bytesOf(dxf(ents, [[0, 'BLOCK'], [2, 'TITLE'], [10, 0], [20, 0], [0, 'ATTDEF'], [8, '0'], [10, 395], [20, 14], [40, 3], [1, ''], [2, 'PAGE'], [0, 'ENDBLK']]));
};
const single = () => bytesOf(dxf([[0, 'LINE'], [8, 'WIRE'], [10, 0], [20, 0], [11, 100], [21, 0], [0, 'CIRCLE'], [8, 'WIRE'], [10, 50], [20, 50], [40, 10], [0, 'TEXT'], [8, 'HIDE'], [10, 5], [20, 5], [40, 3], [1, 'A']]));

test('開く：版・文字コード・画層・形の数と、見つけたシート（札・形の数）を返す。進み具合を知らせる', () => {
  const notes = [];
  const job = openDxf(book(), { note: s => notes.push(s) });
  const i = job.info;
  assert.deepEqual(notes, ['parse', 'index', 'sheets']);
  assert.equal(i.version, 'AC1027');
  assert.equal(i.encoding, 'utf-8');
  assert.equal(i.unitMm, 1);
  assert.equal(i.total, 6 * (1 + 1 + 20) + 2);
  assert.deepEqual(i.counts, { line: 121, poly: 6, circle: 0, arc: 0, text: 7 });
  assert.equal(i.layers.find(l => l.name === 'WIRE').count, 120);
  assert.equal(i.method, 'rect');
  assert.deepEqual(i.sheets.map(s => s.label), ['01', '02', '03', '04', '05', '06']);
  assert.deepEqual(i.sheets.map(s => s.shapes), [22, 22, 22, 22, 22, 22]);
  assert.ok(i.sheets.every(s => s.tagged === true), '札は図面の属性から');
  // 札の無い図面集：通し番号を振るが、属性の札ではないと分かる
  const bare = openDxf(book({ pages: ['', '', '', ''] })).info;
  assert.deepEqual(bare.sheets.map(s => [s.label, s.tagged]), [['1', false], ['2', false], ['3', false], ['4', false]]);
  assert.equal(buildSheets(openDxf(book({ pages: ['', '', '', ''] })), {}).drafts[0].tagged, false);
  assert.deepEqual(i.sheetSize, [400, 277]);
  assert.equal(i.outside, 2);
  // 画面へ送れる形（数・文字・配列だけ）であること
  assert.deepEqual(JSON.parse(JSON.stringify(i)), i);
});

test('開く：枠が並んでいない図面は、シートなし（全体で 1 枚）。いままでの読み方（readDxf）と同じ数になる', () => {
  const job = openDxf(single());
  const old = readDxf(single()).info;
  assert.equal(job.info.method, 'none');
  assert.deepEqual(job.info.sheets, []);
  assert.equal(job.info.outside, 0);
  for (const k of ['version', 'encoding', 'unitMm', 'layers', 'counts', 'total', 'skipped', 'truncated']) assert.deepEqual(job.info[k], old[k], k);
  assert.equal(job.info.layers.find(l => l.name === 'HIDE').off, true);
});

test('開く：大きさの上限は呼ぶ側が決める（別の処理では上限なし、画面で読むときは 20MB）。図形が多すぎて調べきれないときは、わけを言う', () => {
  assert.throws(() => openDxf(book(), { maxBytes: 100 }), /大きすぎます/);
  assert.throws(() => openDxf(book(), { index: { maxWork: 10 } }), /図形が多すぎて、調べきれません/);
  assert.throws(() => openDxf(bytesOf('abc')), /DXF ではありません/);
});

test('下絵にする：選んだシートを 1 枚ずつ、用紙に合わせて置く。札・形の数・倍率を返す', () => {
  const job = openDxf(book());
  const ids = job.info.sheets.filter(s => ['02', '05'].includes(s.label)).map(s => s.id);
  const r = buildSheets(job, { sheetIds: ids });
  assert.deepEqual(r.drafts.map(d => d.label), ['02', '05']);
  assert.deepEqual(r.empty, []);
  for (const d of r.drafts) {
    assert.equal(d.item.shapes.length, 22);
    // 枠（400×277）が、置く範囲（390×245）に収まる
    assert.ok(d.box.w <= 390.01 && d.box.h <= 245.01, `${d.box.w}×${d.box.h}`);
    assert.ok(d.scale > 0.8 && d.scale < 0.9);
    assert.ok(d.item.x >= 15 && d.item.y >= 15);
  }
  assert.equal(r.total, 44);
  // 省くと全部のシート（枠の外は入れない）
  assert.equal(buildSheets(job, {}).drafts.length, 6);
  // 原寸・倍率
  const real = buildSheets(job, { sheetIds: [ids[0]], mode: 'scale', scale: 0.5 });
  assert.equal(real.drafts[0].scale, 0.5);
});

test('下絵にする：画層で絞る（配列でも Set でも）。省くと、表示されている画層の全部。枠の外の図形（−1）も選べる', () => {
  const job = openDxf(book({ hidden: 3 }));
  const id = job.info.sheets[0].id;
  assert.equal(buildSheets(job, { sheetIds: [id] }).drafts[0].item.shapes.length, 22);
  assert.equal(buildSheets(job, { sheetIds: [id], layers: ['WIRE'] }).drafts[0].item.shapes.length, 20);
  assert.equal(buildSheets(job, { sheetIds: [id], layers: new Set(['WIRE', 'HIDE']) }).drafts[0].item.shapes.length, 23);
  const out = buildSheets(job, { sheetIds: [-1] });
  assert.equal(out.drafts.length, 1);
  assert.equal(out.drafts[0].label, '枠の外');
  assert.equal(out.drafts[0].item.shapes.length, 2);
  // 選んだ画層に図形が無いシートは、作らずに知らせる
  const part = buildSheets(job, { sheetIds: [id, -1], layers: ['WIRE'] });
  assert.deepEqual(part.drafts.map(d => d.label), ['01']);
  assert.deepEqual(part.empty, ['枠の外']);
  assert.throws(() => buildSheets(job, { sheetIds: [id], layers: [] }), /読み込める図形がありません/);
  assert.throws(() => buildSheets(job, { sheetIds: [] }), /シートを選んでください/);
  // 分けずに、全体を 1 枚として読む（シートの見つけ方が合わないとき）
  const whole = buildSheets(job, { whole: true });
  assert.equal(whole.drafts.length, 1);
  assert.equal(whole.drafts[0].item.shapes.length, 6 * 22 + 2);
});

test('下絵にする：シートなしの図面は、いままでの読み方（buildDraft）と同じ下絵になる', () => {
  const job = openDxf(single());
  const { doc, info } = readDxf(single());
  const old = buildDraft(doc, info, {});
  const r = buildSheets(job, {});
  assert.equal(r.drafts.length, 1);
  assert.deepEqual(r.drafts[0].item, old.item);
  assert.equal(r.drafts[0].scale, old.scale);
  assert.deepEqual(buildSheets(job, { layers: ['WIRE', 'HIDE'] }).drafts[0].item, buildDraft(doc, info, { layers: new Set(['WIRE', 'HIDE']) }).item);
});

test('下絵にする：上限 — 1 枚の形の数、1 回で読むシートの数・形の合計。超えたら、どのシートかを言う', () => {
  const job = openDxf(book());
  const ids = job.info.sheets.map(s => s.id);
  assert.throws(() => buildSheets(job, { sheetIds: ids, perSheet: 10 }), /シート「01」は図形が多すぎます/);
  assert.throws(() => buildSheets(job, { sheetIds: ids, maxSheets: 5 }), /一度に読み込めるシートは 5 枚まで/);
  assert.throws(() => buildSheets(job, { sheetIds: ids, maxShapes: 50 }), /選んだシートの図形が多すぎます/);
  assert.equal(IMPORT_MAX_SHEETS, 100);
  assert.equal(IMPORT_MAX_SHAPES, 200000);
  // シートなしの図面は、いままでと同じ言い方
  const one = openDxf(single());
  assert.throws(() => buildSheets(one, { perSheet: 1 }), /図形が多すぎます（1 個まで）。読み込む画層を減らすか/);
});

test('下絵にする：選ばなかった画層の図形は、点の数の上限に入れない（画層で絞れば、大きな図面も読める）', () => {
  // 35 万本の線（点 70 万個。上限は 60 万個）と、残したい 3 本
  const one = P([[0, 'LINE'], [8, 'BIG'], [10, 0], [20, 0], [11, 1], [21, 1]]);
  const text = P([[0, 'SECTION'], [2, 'ENTITIES']]) + one.repeat(350000) + P([[0, 'LINE'], [8, 'KEEP'], [10, 0], [20, 0], [11, 5], [21, 5]]).repeat(3) + P([[0, 'ENDSEC'], [0, 'EOF']]);
  const job = openDxf(bytesOf(text));
  assert.equal(job.info.total, 350003);
  assert.throws(() => buildSheets(job, {}), /図形が多すぎます/);
  assert.equal(buildSheets(job, { layers: ['KEEP'] }).drafts[0].item.shapes.length, 3);
});

test('ページコード：札が使えるコード（英数字 8 文字まで）で空いていれば札、そうでなければ次の空き番号', () => {
  const used = ['01', '02', '03', '10', 'BOM001'];
  // 札 05・06 は空き → そのまま。札 10 は使用中 → 05 から探した空き番号（札に使ったものは避ける）
  assert.deepEqual(pageCodes(used, ['05', '10', '06'], 5), ['05', '07', '06']);
  // 札がコードにならない（記号・長すぎ・# つき）→ 空き番号
  assert.deepEqual(pageCodes(used, ['A-1', '#2', '123456789'], 5), ['05', '06', '07']);
  // 同じ札が 2 つ → 2 つめは空き番号
  assert.deepEqual(pageCodes([], ['20', '20'], 5), ['20', '05']);
  // 2 桁を使い切ったら 3 桁。それも無ければ空文字（コードなし）
  const full = Array.from({ length: 95 }, (_, k) => String(k + 5).padStart(2, '0'));
  assert.deepEqual(pageCodes(full, ['x-y', ''], 5), ['100', '101']);
  const all = Array.from({ length: 995 }, (_, k) => String(k + 5).padStart(2, '0'));
  assert.deepEqual(pageCodes(all, ['x-y'], 5), ['']);
});

test('DWG の変換を待つ時間：大きさに合わせて延ばす（小さくても 90 秒、長くても 10 分）', () => {
  assert.equal(convertTimeout(100_000), 90_000);
  assert.equal(convertTimeout(20 * 1024 * 1024), 160_000);
  assert.equal(convertTimeout(500 * 1024 * 1024), 600_000);
});
