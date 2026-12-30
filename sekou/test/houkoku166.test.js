// Ver1.66：作業報告書の写真の枠・部品使用明細（ページの下の表）・2ページ目（題と「詳細」だけ）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as HK from '../src/core/houkoku.js';
import * as HD from '../src/core/houkoku_draft.js';
import * as Q from '../src/core/quote.js';
import { houkokuWorkbook } from '../src/core/houkoku_xlsx.js';
import { newDoc } from '../src/core/docs.js';
import { newSite } from '../src/core/model.js';
import { hkPrompt } from '../src/core/ask.js';

const body = (over = {}) => ({
  yoshiki: 'kouji', hakko: '2026-12-30', kanriNo: 'E26-999', kokyaku: 'サンプル物流株式会社', tanto: '設備', basho: 'サンプル物流株式会社第一物流センター', setsubi: '自動倉庫 1/2号機', naiyo: 'センサー交換工事',
  date1: '2026-12-26', dateTo: '2026-12-29', sagyosha: '現場\n協力', sagyo: 'クレーン×2基\n→ センサー交換\n※ 台車は除く\n《内訳》\n◎ 12月26日\n1号機', kekka: '', biko: '', shiunten: 'した', shita: '', buhin: [], photos: [], ...over
});
const doc = over => newDoc({ group: 'shiryo', type: '作業報告書', title: '作業報告書', tpl: 'houkoku', body: body(over), by: '施工 花子', date: '2026-12-30' });
const site = () => newSite();
const cell = (sh, r, c) => sh.cells.find(x => x.r1 === r && x.c1 === c);
const photos = n => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: 'a.jpg', cap: `交換箇所${k + 1}`, w: 1600, h: 1200 }));
const part = (n, over) => ({ name: `部品${n}`, kata: `AB-${n}`, maker: 'サンプル電機', qty: '1', biko: '', kubun: '', ...over });
const PARTS = [part(1, { kubun: '昇降部' }), part(2), part(3, { kubun: '走行部' }), part(4), part(5), part(6, { kubun: 'フォーク' })];
const flat = html => html.replace(/<\/?nobr>/g, '');

test('2ページ目から：題・発行日・管理No と「詳細」だけ。1ページ目の頭（押印・顧客・作業者など）は繰り返さない', () => {
  const [a, b] = HK.hkSheets(site(), doc({ photos: photos(7), buhin: PARTS }));
  assert.equal(cell(a, 3, 1).v, '顧客/担当者'); assert.equal(cell(a, 4, 22).r2, 10);
  assert.deepEqual(b.cells.filter(x => x.r1 <= 5).map(x => [x.r1, x.c1, x.r2, x.c2, x.v]), [[1, 1, 2, 26, '作業報告書'], [1, 27, 1, 29, '発行日'], [1, 30, 1, 34, '2026年12月30日'], [2, 27, 2, 29, '管理No'], [2, 30, 2, 34, 'E26-999'], [3, 1, 4, 34, '詳　　　細']]);
  assert.equal(b.hline(4, 10), 'W'); assert.equal(b.hline(2, 10), 'M'); assert.equal(b.hline(58, 10), 'M'); assert.equal(b.vline(0, 30), 'M'); assert.equal(b.vline(34, 30), 'M');
  assert.equal(b.bottom, 58); assert.equal(b.name, '2ページ目');
});

test('写真：2枚1組で枠に入れ、入らない組は次のページへ。説明は書いた文だけ。写真の無い枠は斜線。下に「※」の文', () => {
  const d = doc({ photos: photos(7), shita: '撤去品は、予備品として保管願います。\n※ 写真は代表の箇所です。' }), L = HK.hkLayout(d.cur.body);
  assert.deepEqual(L.photo.list.map(p => [p.p, p.row, p.col, p.id]), [[0, 31, 3, 'p0'], [0, 31, 20, 'p1'], [0, 45, 3, 'p2'], [0, 45, 20, 'p3'], [1, 6, 3, 'p4'], [1, 6, 20, 'p5'], [1, 20, 3, 'p6'], [1, 20, 20, '']]);
  assert.equal(L.photo.list[0].cap, '交換箇所1');                                 // 工事：「状況写真①」は付けない
  assert.equal(HK.hkLayout(body({ photos: photos(1).map(p => ({ ...p, cap: '' })) })).photo.list[0].cap, '状況写真①');   // 説明が無いときだけ、番号
  assert.deepEqual(L.rows.filter(x => x.p === 1).map(x => [x.r, x.kind, x.text]), [[34, 'sub', '※ 撤去品は、予備品として保管願います。'], [35, 'sub', '※ 写真は代表の箇所です。']]);
  const sh = HK.hkSheets(site(), d)[1];
  assert.equal(sh.hline(6, 10), 't'); assert.equal(sh.hline(10, 10), ''); assert.equal(sh.hline(18, 10), 't'); assert.equal(sh.hline(10, 17), 't');   // 枠の中には、行の線を引かない
  assert.equal(sh.vline(2, 10), 't'); assert.equal(sh.vline(15, 10), 't');
  assert.equal((flat(HK.houkokuHtml(site(), d)).match(/aria-label="写真なし"/g) || []).length, 1);
  const ws = houkokuWorkbook(site(), d, null, {}).worksheets[1];
  assert.equal(ws.getCell('T21').border.diagonal.down, true); assert.equal(ws.getCell('C20').value, '交換箇所7'); assert.equal(ws.getCell('C34').value, '※ 撤去品は、予備品として保管願います。');
});

test('作業内容：「→」「※」で始まる行には「・」を付けない。「《」「◎」は見出し', () => {
  const sh = HK.hkSheets(site(), doc())[0], row = r => sh.cells.filter(x => x.r1 === r && x.c1 > 1).map(x => [x.c1, x.v]);
  assert.deepEqual([13, 14, 15, 16, 17, 18, 19].map(row), [[[2, '■'], [3, '作業内容']], [[3, '・'], [4, 'クレーン×2基']], [[4, '→ センサー交換']], [[4, '※ 台車は除く']], [[3, '《内訳》']], [[3, '◎ 12月26日']], [[3, '・'], [4, '1号機']]]);
});

test('部品使用明細：最後のページのいちばん下に付く。区分が同じ行は1つにまとめ（空欄は上と同じ）、名称と型式のあいだは点線', () => {
  const d = doc({ photos: photos(7), buhin: PARTS }), L = HK.hkLayout(d.cur.body), sh = HK.hkSheets(site(), d)[1];
  assert.deepEqual(L.parts.map(x => [x.p, x.row]), [[1, 51]]);
  assert.ok(L.rows.some(x => x.text === '部品の種類・型式は、2ページ目の「部品使用明細」をご確認ください。（計6明細）'));
  assert.deepEqual(sh.cells.filter(x => x.r1 >= 51 && x.r1 <= 53).map(x => [x.r1, x.c1, x.r2, x.c2, x.v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), [
    [51, 1, 51, 34, '部品使用明細'], [52, 1, 52, 20, '種別'], [52, 21, 52, 24, 'メーカー'], [52, 25, 52, 27, '数量'], [52, 28, 52, 34, '備考'],
    [53, 1, 54, 3, '昇降部'], [53, 4, 53, 10, '部品1'], [53, 11, 53, 20, 'AB-1'], [53, 21, 53, 24, 'サンプル電機'], [53, 25, 53, 27, '1'], [53, 28, 53, 34, '']
  ]);
  assert.deepEqual([[55, 57, '走行部'], [58, 58, 'フォーク']], [cell(sh, 55, 1), cell(sh, 58, 1)].map(x => [x.r1, x.r2, x.v]));
  assert.equal(sh.vline(10, 54), 'd'); assert.equal(sh.vline(3, 54), 't'); assert.equal(sh.hline(52, 5), 'W'); assert.equal(sh.hline(50, 5), 'M'); assert.equal(sh.hline(53, 5), 't');
  const ws = houkokuWorkbook(site(), d, null, {}).worksheets[1];
  assert.ok(['A53:C54', 'A55:C57', 'A52:T52'].every(m => ws.model.merges.includes(m))); assert.equal(ws.getCell('A55').value, '走行部'); assert.equal(ws.getCell('J53').border.right.style, 'dotted');
  // 区分を1つも書かなければ、区分の欄は作らない
  const p = HK.hkSheets(site(), doc({ buhin: PARTS.map(x => ({ ...x, kubun: '' })) }))[0];
  assert.deepEqual([cell(p, 53, 1).c2, cell(p, 53, 1).v, p.vline(3, 54)], [10, '部品1', '']);
});

test('部品使用明細：残りの行に入らないときは次のページへ。1ページより多いときは分けて、行は落とさない', () => {
  const many = n => Array.from({ length: n }, (_, k) => part(k + 1));
  // 4枚なら、写真を少し小さくすれば1ページに入る。6枚は入らないので、表は次のページ（写真と表だけのときは、表は「詳細」のすぐ下）
  const a4 = HK.hkLayout(body({ photos: photos(4), buhin: PARTS })), a6 = HK.hkLayout(body({ photos: photos(6), buhin: PARTS }));
  assert.deepEqual([a4.pages.length, a4.parts[0].p, a4.parts[0].row], [1, 0, 51]); assert.ok(a4.photo.rows >= 8);
  assert.deepEqual([a6.pages.length, a6.parts[0].p], [2, 1]);
  const b = HK.hkLayout(body({ buhin: many(60) }));
  assert.deepEqual(b.parts.map(x => [x.p, x.row, x.items.length, x.more]), [[1, 6, 51, false], [2, 6, 9, true]]);
  const shs = HK.hkSheets(site(), doc({ buhin: many(60) }));
  assert.equal(shs.flatMap(s => s.cells).filter(x => /^部品\d+$/.test(x.v)).length, 60); assert.equal(cell(shs[2], 6, 1).v, '部品使用明細（続き）');
  assert.ok(shs.every(s => s.cells.every(x => x.r2 <= s.bottom)));
});

test('いろいろな量で：欄が重ならず、どの行も 34 列ぶんあり、写真・文・部品が1つも落ちない（帳票と Excel）', () => {
  for (const [w, p, n, f] of [[1, 0, 0, 'kouji'], [3, 2, 4, 'kouji'], [12, 5, 6, 'kouji'], [40, 8, 12, 'kouji'], [70, 3, 60, 'kouji'], [20, 7, 5, 'jikan'], [46, 1, 30, 'jikan']]) {
    const d = doc({ yoshiki: f, date2: f === 'jikan' && w > 30 ? '2026-12-27' : '', sagyo: Array.from({ length: w }, (_, k) => `作業${k + 1}を実施`).join('\n'), photos: photos(p), buhin: Array.from({ length: n }, (_, k) => part(k + 1, { kubun: k % 4 ? '' : `区${k}` })), shita: '※ 注記' });
    const name = `${f} 文${w} 写真${p} 部品${n}`, shs = HK.hkSheets(site(), d), html = flat(HK.houkokuHtml(site(), d));
    for (const s of shs) { const seen = new Set(); for (const x of s.cells) for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) { const k = `${r},${c}`; assert.ok(!seen.has(k), `${name}：${s.name} ${k} が重なる`); seen.add(k); } }
    for (const [i, h] of html.split('<div class="sheet">').slice(1).entries()) {
      const rows = [...h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td([^>]*)>/g)].map(t => [+(/rowspan="(\d+)"/.exec(t[1])?.[1] || 1), +(/colspan="(\d+)"/.exec(t[1])?.[1] || 1)])), fill = rows.map(() => 0);
      rows.forEach((tds, r) => tds.forEach(([rs, cs]) => { for (let k = r; k < r + rs; k++) fill[k] += cs; }));
      assert.deepEqual([...new Set(fill)], [34], name); assert.equal(rows.length, shs[i].bottom); assert.ok(h.includes(`<b>${i + 1}</b><i>株式会社　ＡＰＴ</i>`));
    }
    const all = shs.flatMap(s => s.cells.map(x => x.v));
    assert.equal(all.filter(v => /^作業\d+を実施$/.test(v)).length, w, name); assert.equal(all.filter(v => /^部品\d+(　|$)/.test(v) || /^区\d+　部品/.test(v)).length, n, name); assert.equal(shs.flatMap(s => s.photos).length, p, name);
    const wb = houkokuWorkbook(site(), d, null, {}); assert.deepEqual(wb.worksheets.filter(x => x.state !== 'hidden').map(x => [x.name, x.headerFooter.oddFooter]), shs.map((s, i) => [s.name, `&C${i + 1}&R株式会社　ＡＰＴ`]), name);
    const texts = wb.worksheets.flatMap(x => { const o = []; x.eachRow(r => r.eachCell(c => { if (c.master === c && typeof c.value === 'string') o.push(c.value); })); return o; });
    assert.equal(texts.filter(v => /^作業\d+を実施$/.test(v)).length, w, name);
  }
});

test('区分：部品表（結合したセル）・部品使用明細の表・引用・下書き・Claude への頼み文でも、読み書きできる', () => {
  // 区分の列がある表。結合・空欄は、上の行と同じ
  assert.deepEqual(Q.partsFromRows([['区分', '品名', '型式', 'メーカー', '数量'], ['昇降部', 'センサー', 'AB-1', 'サンプル電機', 6], ['', 'スイッチ', 'AB-2', '', 2], ['走行部', 'センサー', 'AB-1', '', 1]]).map(x => [x.kubun, x.name, x.kata, x.qty]), [['昇降部', 'センサー', 'AB-1', '6'], ['昇降部', 'スイッチ', 'AB-2', '2'], ['走行部', 'センサー', 'AB-1', '1']]);
  // このツールで出した Excel の「部品使用明細」（見出しは「種別」1つに、区分・名称・型式の3欄）を、そのまま読める
  const ws = houkokuWorkbook(site(), doc({ buhin: PARTS }), null, {}).worksheets[0], rows = [];
  for (let r = 1; r <= 58; r++) { const o = []; for (let c = 1; c <= 34; c++) { const x = ws.getCell(r, c); o.push(x.master === x && x.value != null ? x.value : ''); } rows.push(o); }
  assert.deepEqual(Q.partsFromRows(rows).map(x => [x.kubun, x.name, x.kata, x.maker, x.qty]), [['昇降部', 1], ['昇降部', 2], ['走行部', 3], ['走行部', 4], ['走行部', 5], ['フォーク', 6]].map(([k, n]) => [k, `部品${n}`, `AB-${n}`, 'サンプル電機', '1']));
  // ほかの報告書からの引用
  const s = site(), me = doc(), b = {}; s.docs.push(doc({ buhin: PARTS.slice(0, 1) }), me);
  Q.applyParts(b, Q.quoteParts(s, me).map(x => x.part)); assert.equal(b.buhin[0].kubun, '昇降部');
  assert.equal(Q.partFromText('センサー／AB-1／サンプル電機／6個／予備／昇降部').kubun, '昇降部');
  // メモ・頼み文
  assert.equal(HD.hkMemo('■ 部品使用明細：\nセンサー／AB-1／サンプル電機／6／予備／昇降部', '2026-12-30').values.buhin[0].kubun, '昇降部');
  assert.match(HD.HK_MEMO_FORMAT, /備考／区分/); assert.match(JSON.stringify(hkPrompt(s, body({ buhin: PARTS }), '')), /昇降部/);
  // 1明細でも、表に区分が出る（Ver1.67）
  assert.ok(HK.hkSheets(newSite(), { cur: { body: body({ buhin: PARTS.slice(0, 1) }) } })[0].cells.some(x => x.v === '昇降部'));
});
