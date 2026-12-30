// Ver1.67：作業報告書の使用部品は、1明細でも表「部品使用明細」にする。長い欄は、字を小さくしすぎずに行を増やして折り返す
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as HK from '../src/core/houkoku.js';
import * as Q from '../src/core/quote.js';
import { houkokuWorkbook } from '../src/core/houkoku_xlsx.js';
import { newDoc } from '../src/core/docs.js';
import { newSite } from '../src/core/model.js';

const LONG = 'サンプル電機 3P-600V-60A、エンドフィード AB-5703、ハンガー20、集電子 AB-5746K2';
const P = (name, over) => ({ name, kata: '', maker: '', qty: '1', biko: '', kubun: '', ...over });
const doc = (buhin, over = {}) => newDoc({ group: 'shiryo', type: '作業報告書', title: '作業報告書', tpl: 'houkoku', by: '施工 花子', date: '2026-12-30', body: {
  yoshiki: 'kouji', hakko: '2026-12-30', kokyaku: 'サンプル物流株式会社', setsubi: '自動倉庫', naiyo: '保全工事', date1: '2026-12-26', dateTo: '2026-12-29', sagyosha: '現場', sagyo: 'レール搬入', photos: [], buhin, ...over } });
const cell = (sh, r, c) => sh.cells.find(x => x.r1 === r && x.c1 === c);
const grid = ws => Array.from({ length: 58 }, (_, r) => Array.from({ length: 34 }, (_, c) => { const x = ws.getCell(r + 1, c + 1); return x.master === x && x.value != null ? x.value : ''; }));

test('使用部品：1明細でも、詳細には並べず、ページの下の表にする', () => {
  for (const n of [1, 2, 3, 4]) {
    const d = doc(Array.from({ length: n }, (_, k) => P(`部品${k + 1}`, { kata: 'AB-1' }))), L = HK.hkLayout(d.cur.body), [sh] = HK.hkSheets(newSite(), d);
    assert.deepEqual(L.parts.map(x => [x.p, x.row]), [[0, 57 - n]]);
    assert.deepEqual([57 - n, 58 - n, 59 - n].map(r => cell(sh, r, 1).v), ['部品使用明細', '種別', '部品1']);
    assert.ok(L.rows.some(x => x.text === `部品の種類・型式は、下部の「部品使用明細」をご確認ください。（計${n}明細）`)); assert.ok(!L.rows.some(x => /／/.test(x.text)));
  }
  assert.deepEqual(HK.hkLayout(doc([]).cur.body).parts, []);
});

test('部品使用明細：長い備考は、行を増やして折り返す（印刷と Excel。表はページの下に付いたまま）', () => {
  const d = doc([P('給電トロリー', { qty: '15m', biko: LONG }), P('車輪')]), L = HK.hkLayout(d.cur.body), [sh] = HK.hkSheets(newSite(), d), t = L.parts[0];
  const a = cell(sh, t.row + 2, 1), b = cell(sh, t.row + 2, 28), n = b.r2 - b.r1 + 1;
  assert.ok(n >= 3 && n <= 5, String(n)); assert.equal(b.v, LONG); assert.match(b.cls, /wrap/);
  assert.equal(a.r2, b.r2);                                                      // 同じ明細の欄は、どれも同じ行数
  assert.equal(cell(sh, b.r2 + 1, 1).v, '車輪'); assert.equal(b.r2 + 1, 58);
  assert.equal(sh.hline(b.r1, 30), ''); assert.equal(sh.hline(b.r2, 30), 't');   // 折り返した欄の中に、線を引かない
  assert.ok(!HK.hkChecks(d.cur.body, '施工 花子').some(x => x.lv === 'warn' && /部品使用明細/.test(x.text)));
  assert.match(HK.hkChecks(doc([P('車輪', { biko: 'あ'.repeat(200) })]).cur.body, '施工 花子').filter(x => x.lv === 'warn').map(x => x.text).join('\n'), /部品使用明細の 1 行目の「備考」が長く/);
  const ws = houkokuWorkbook(newSite(), d, null, {}).worksheets[0], c = ws.getCell(b.r1, 28);
  assert.equal(c.value, LONG); assert.equal(c.alignment.wrapText, true);
  // 出した Excel を読み戻しても、折り返した明細の下の行を落とさない
  assert.deepEqual(Q.partsFromRows(grid(ws)).map(x => [x.name, x.qty, x.biko]), [['給電トロリー', '15m', LONG], ['車輪', '1', '']]);
});

test('部品使用明細：折り返した明細が多くても、ページからはみ出さず、1つも落とさない', () => {
  const d = doc(Array.from({ length: 30 }, (_, k) => P(`部品${k + 1}`, { kubun: k % 3 ? '' : `区${k}`, biko: k % 2 ? '' : LONG }))), shs = HK.hkSheets(newSite(), d);
  assert.equal(shs.flatMap(s => s.cells).filter(x => /^部品\d+$/.test(x.v)).length, 30);
  for (const s of shs) { const seen = new Set(); for (const x of s.cells) { assert.ok(x.r2 <= s.bottom); for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) { assert.ok(!seen.has(`${r},${c}`)); seen.add(`${r},${c}`); } } }
});
