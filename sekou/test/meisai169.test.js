// Ver1.69：部品使用明細（単独の施工資料）。作って出せて、作業報告書へ引用できる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/core/meisai.js';
import * as Q from '../src/core/quote.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { DOC_TYPES } from '../src/core/model.js';
import { docHtml } from '../src/core/report.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { bundleJobs, outSets } from '../src/core/bundle.js';
import { newDoc } from '../src/core/docs.js';
import { newSite } from '../src/core/model.js';

const P = (name, over) => ({ kubun: '', name, kata: '', maker: '', qty: '1', biko: '', ...over });
const doc = (buhin, over = {}) => newDoc({ group: 'shiryo', type: '部品使用明細', title: '部品使用明細', tpl: 'meisai', by: '施工 花子', date: '2026-12-30', body: {
  hakko: '2026-12-30', kanriNo: 'E26-001', kokyaku: 'サンプル物流株式会社', tanto: '検査', basho: '第一物流センター', setsubi: '自動倉庫', naiyo: '保全工事', date1: '2026-12-26', dateTo: '2026-12-29', buhin, biko: '', ...over } });
const cell = (sh, r, c) => sh.cells.find(x => x.r1 === r && x.c1 === c);
const all = shs => shs.flatMap(s => s.cells.map(x => x.v));

test('部品使用明細：型にあり、作業報告書と同じ列。現場の情報が入って始まる', () => {
  const t = TEMPLATES.meisai;
  assert.equal(t.type, '部品使用明細'); assert.ok(DOC_TYPES.shiryo.includes('部品使用明細'));
  assert.deepEqual(t.fields.find(f => f.k === 'buhin').cols.map(c => c.k), TEMPLATES.houkoku.fields.find(f => f.k === 'buhin').cols.map(c => c.k));
  const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', ankenNo: 'E26-001', from: '2026-12-26', to: '2026-12-29' });
  const b = newBody('meisai', s);
  assert.equal(b.kokyaku, 'サンプル物流株式会社'); assert.match(b.hakko, /^\d{4}-\d\d-\d\d$/); assert.equal(b.kanriNo, ''); assert.equal(b.dateTo, '2026-12-29'); assert.deepEqual(b.buhin, []);
});

test('部品使用明細：頭に顧客・設備・内容・作業日と作成者の印、下に表。空の行は作らない', () => {
  const [sh, ...rest] = M.meisaiSheets(newSite(), doc([P('センサー', { kata: 'AB-100', maker: 'サンプル電機', kubun: '1号機' }), P('車輪')]));
  assert.equal(rest.length, 0);
  assert.equal(cell(sh, 1, 1).v, '部品使用明細'); assert.equal(cell(sh, 1, 30).v, '2026年12月30日'); assert.equal(cell(sh, 2, 30).v, 'E26-001');
  assert.match(cell(sh, 3, 5).v, /サンプル物流株式会社/); assert.ok(sh.cells.some(x => x.seal === '施工 花子'));
  assert.ok(all([sh]).includes('自動倉庫') && all([sh]).includes('第一物流センター') && all([sh]).includes('保全工事'));
  assert.ok(all([sh]).some(v => v.includes('2026年12月26日')) && all([sh]).some(v => v.includes('2026年12月29日')));
  const t = sh.cells.find(x => x.v === '使用部品（計2明細）'); assert.ok(t);
  const last = t.r1 + 3; assert.equal(cell(sh, last, 4).v, '車輪'); assert.equal(sh.vline(0, last), 'M'); assert.equal(sh.vline(0, last + 1), ''); assert.equal(sh.hline(last, 20), 'M');
});

test('部品使用明細：1ページに入らない分は、次のページへ（1件も落とさない・見出しも付く）', () => {
  const list = Array.from({ length: 130 }, (_, n) => P(`部品${n + 1}`, { kubun: n < 60 ? '1号機' : '2号機' })), shs = M.meisaiSheets(newSite(), doc(list, { biko: '予備品は現地に残しました。' }));
  assert.ok(shs.length >= 3);
  for (const p of list) assert.equal(all(shs).filter(v => v === p.name).length, 1, p.name);
  for (const sh of shs) { assert.equal(cell(sh, 1, 1).v, '部品使用明細'); assert.ok(sh.cells.every(x => x.r2 <= 58)); }
  assert.ok(all(shs.slice(1)).includes('使用部品（続き）')); assert.ok(all(shs.slice(-1)).includes('予備品は現地に残しました。'));
  // 備考が最後のページに入らないときは、次のページへ
  for (let n = 40; n <= 47; n++) { const s = M.meisaiSheets(newSite(), doc(list.slice(0, n), { biko: '一\n二\n三' })); assert.ok(all(s).includes('一\n二\n三')); assert.ok(s.every(sh => sh.cells.every(x => x.r2 <= 58)), String(n)); }
});

test('部品使用明細：印刷・Excel・まとめて出力。名前は同じ', async () => {
  const d = doc([P('センサー', { kata: 'AB-100' })]), s = newSite(); s.docs.push(d);
  assert.equal(M.meisaiFileName(d.cur.body), '【部品使用明細】サンプル物流株式会社_K261226E26-001_保全工事_20261226');
  assert.equal(M.meisaiFileName(doc([], { kanriNo: '', kokyaku: '', naiyo: '', date1: '' }).cur.body), '【部品使用明細】');
  const html = docHtml(s, d); assert.match(html, /class="sheet"/); assert.match(html, /AB-100/);
  const ws = docWorkbook(s, d, null, {}).worksheets[0], v = []; ws.eachRow(r => r.eachCell(c => v.push(String(c.value)))); assert.ok(v.includes('AB-100') && v.includes('部品使用明細'));
  const jobs = bundleJobs(s), j = jobs.find(x => x.kind === 'meisai'); assert.equal(j.name, M.meisaiFileName(d.cur.body)); assert.equal(j.seal, '施工 花子');
  assert.ok(outSets(jobs).find(x => x.k === 'after').ids.includes(j.id));
  // 出した Excel は、部品の表として読み戻せる
  const g = Array.from({ length: 58 }, (_, r) => Array.from({ length: 34 }, (_, c) => { const x = ws.getCell(r + 1, c + 1); return x.master === x && x.value != null ? x.value : ''; }));
  assert.deepEqual(Q.partsFromRows(g).map(x => [x.name, x.kata, x.qty]), [['センサー', 'AB-100', '1']]);
});

test('部品使用明細：確かめること（足りない項目・はみ出す欄）', () => {
  assert.match(M.meisaiChecks(doc([]).cur.body, '施工 花子').map(x => x.text).join('\n'), /部品が1件も入っていません/);
  assert.match(M.meisaiChecks(doc([P('車輪', { biko: 'あ'.repeat(200) })]).cur.body, '施工 花子').map(x => x.text).join('\n'), /1 行目の「備考」が長く/);
  assert.deepEqual(M.meisaiChecks(doc([P('車輪')]).cur.body, '施工 花子').filter(x => x.lv !== 'info'), []);
});

test('引用：部品使用明細が先。区分が違う同じ部品は別のもの、区分が空なら同じものとする', () => {
  const s = newSite(); s.info.equip = [{ name: 'センサー', qty: '9' }];
  s.docs.push(newDoc({ group: 'shiryo', type: '施工計画書', title: '計画', tpl: 'keikaku', body: { kizai: [{ name: '車輪', spec: 'AB-7', qty: '2' }] } }));
  s.docs.push(doc([P('センサー', { kata: 'AB-100', kubun: '1号機' }), P('センサー', { kata: 'AB-100', kubun: '2号機' }), P('センサー', { kata: 'AB-100', kubun: '2号機' }), P('車輪', { kata: 'AB-7' })]));
  const got = Q.quoteParts(s, null);
  assert.deepEqual(got.slice(0, 3).map(x => [x.group, x.part.name, x.part.kubun || '']), [['部品使用明細', 'センサー', '1号機'], ['部品使用明細', 'センサー', '2号機'], ['部品使用明細', '車輪', '2号機']]);
  assert.equal(got.filter(x => x.part.name === '車輪').length, 1);
  const b = { buhin: [P('センサー', { kata: 'AB-100', kubun: '1号機' })] };
  assert.deepEqual(Q.applyParts(b, got.slice(0, 3).map(x => x.part)), { added: 2, same: 1 });
  const c = { buhin: [P('センサー', { kata: 'AB-100' })] };
  assert.deepEqual(Q.applyParts(c, got.slice(0, 1).map(x => x.part)), { added: 0, same: 1 });
});

test('部品使用明細 → 作業報告書：部品・管理No・内容・作業日が引き継がれる', () => {
  const d = doc([P('センサー', { kata: 'AB-100' })]), b = { buhin: [], naiyo: '', kanriNo: '', date1: '', dateTo: '', yoshiki: 'kouji' };
  const r = M.meisaiToHoukoku(d.cur.body, b, true);
  assert.equal(r.added, 1); assert.equal(b.kanriNo, 'E26-001'); assert.equal(b.naiyo, '保全工事'); assert.equal(b.date1, '2026-12-26'); assert.equal(b.dateTo, '2026-12-29'); assert.equal(b.setsubi, '自動倉庫');
  const e = { buhin: [], naiyo: '別の作業', kanriNo: 'E26-999' }; M.meisaiToHoukoku(d.cur.body, e, false); assert.equal(e.naiyo, '別の作業'); assert.equal(e.kanriNo, 'E26-999');
});

test('部品の表：1つのシートに表がいくつもある部品表も、全部読む。区分は表の上の「○○関係」', () => {
  const rows = [['使用部品リスト 搬送関係'], ['名称', 'メーカー', '型式', '数量', '備考'], ['センサー', 'サンプル電機', 'AB-100', '2', ''], ['車輪', 'サンプル工業', 'SR-30', '4', '予備'], [], ['使用部品リスト 昇降関係'], ['名称', 'メーカー', '型式', '数量', '備考'], ['ベルト', 'サンプル工業', 'BL-20', '1', '']];
  assert.deepEqual(Q.partsFromRows(rows).map(p => [p.kubun, p.name, p.maker, p.kata, p.qty]), [['搬送関係', 'センサー', 'サンプル電機', 'AB-100', '2'], ['搬送関係', '車輪', 'サンプル工業', 'SR-30', '4'], ['昇降関係', 'ベルト', 'サンプル工業', 'BL-20', '1']]);
});
