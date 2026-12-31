// Ver1.71：第三者の確認（Ver1.70）で挙がった所。Excel の読み戻し・照合・作業者の枠・済んだ印
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { book, toBuffer, readWorkbook } from '../src/core/xlsx.js';
import { yoshikiWorkbook, MAP_SHEET } from '../src/core/yoshiki_xlsx.js';
import { taiseiPages } from '../src/core/taisei.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { newSite } from '../src/core/model.js';
import { newDoc } from '../src/core/docs.js';
import { readDocSheets, readDocAnswer, docReadRows, mergeRead } from '../src/core/docread.js';
import { mergePlan, applyMerge } from '../src/core/merge.js';
import { hkNames } from '../src/core/houkoku.js';
import { bubbleAt, doneTarget } from '../src/core/micro.js';

const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '自動倉庫 保全工事', tanto: '施工 花子' }); return s; };
const doc = (k, s, o) => newDoc({ group: 'shiryo', type: TEMPLATES[k].type, title: TEMPLATES[k].name, tpl: k, by: '施工 花子', date: '2026-12-30', body: { ...newBody(k, s, { date: '2026-12-10' }), ...o } });
const load = async wb => readWorkbook(await toBuffer(wb));
const rows = (list, title) => { const wb = book(), ws = wb.addWorksheet('Sheet1'); for (const r of [[title], [], ...list]) ws.addRow(r); return wb; };
// 画面と同じ流れ：読む → いまの内容と合わせる → 違う所
const back = async (k, cur, wb) => { const r = readDocSheets(await load(wb), { tpl: k }), v = mergeRead(k, cur, r.values, true); return { r, v, diff: docReadRows(k, cur, v, true) }; };
const cellOf = (wb, key) => { let a; wb.getWorksheet(MAP_SHEET).eachRow(r => { if (!a && r.getCell(3).value === key) a = [r.getCell(1).value, r.getCell(2).value]; }); return wb.getWorksheet(a[0]).getCell(a[1]); };

test('見出しで読む Excel：選ぶ欄の ○・◯・－ は、値として残る（横棒の字が違っても）', async () => {
  const wb = rows([['区分', 'チェックポイント', '結果', '備考'], ['台帳', '見本の項目1', '○', ''], ['', '見本の項目2', '×', ''], ['', '見本の項目3', '－', ''], ['', '見本の項目4', '◯', '－'], ['', '見本の項目5', '-', ''], ['', '見本の項目6', '', '']], '施工体制台帳等のチェックリスト');
  const r = readDocSheets(await load(wb), { tpl: 'taiseichk' });
  assert.equal(r.how, 'label'); assert.deepEqual(r.values.rows.map(x => x.kekka), ['○', '×', '－', '○', '－', '']); assert.deepEqual(r.notes, []);
});

test('見出しで読む KYシート：危険項目の ○ も残る', async () => {
  const s = site(), d = doc('ky', s, { rows: undefined }), f = TEMPLATES.ky.fields.find(x => x.type === 'table' && x.cols.some(c => c.k === 'mark'));
  d.cur.body[f.k] = [{ mark: '○', danger: '見本の危険1', juten: '', taisaku: '見本の対策1' }, { mark: '◎', danger: '見本の危険2', juten: '◎', taisaku: '見本の対策2' }];
  const wb = docWorkbook(s, d); const m = wb.getWorksheet(MAP_SHEET); if (m) wb.removeWorksheet(m.id);
  const r = readDocSheets(await load(wb), { tpl: 'ky' });
  assert.deepEqual(r.values[f.k].filter(x => x.danger).map(x => x.mark), ['○', '◎']);
});

test('作業員名簿：計算で出した年齢は、読み戻しても入力した年齢にならない。Excel で打ち直した年齢は入る', async () => {
  const cur = { ...newBody('meibo', site(), {}), sakusei: '2026-12-30', people: [{ name: '現場 太郎', birth: '1990-05-05', age: '' }, { name: '協力 一郎', birth: '1980-01-01', age: '46' }] };
  const make = () => yoshikiWorkbook(taiseiPages('meibo', cur), { tpl: 'meibo' });
  const a = await back('meibo', cur, make());
  assert.equal(a.r.how, 'own'); assert.deepEqual(a.diff, []); assert.deepEqual(a.v.people.map(p => p.age || ''), ['', '46']);
  let wb = make(); cellOf(wb, 'people.0.age').value = 40; assert.equal((await back('meibo', cur, wb)).v.people[0].age, '40');
  wb = make(); cellOf(wb, 'sakusei').value = '2027年6月1日'; assert.equal((await back('meibo', cur, wb)).v.people[0].age, '');          // 作成日だけを直した
});

test('作業報告書：行の頭の「・」は、2行目からも違いにしない', async () => {
  const s = site(), d = doc('houkoku', s, { sagyo: '・見本の作業A\n・見本の作業B', kekka: '・見本の結果A\n・見本の結果B' });
  assert.deepEqual((await back('houkoku', d.cur.body, docWorkbook(s, d))).diff.map(x => x.k), []);
  assert.equal(docReadRows('houkoku', { ...d.cur.body }, { sagyo: '見本の作業A\n見本の作業C' }, true).length, 1);
});

test('部品使用明細：複数日を1日に直したら、終了日が消える。1日の明細は、違いにならない', async () => {
  const s = site(), d = doc('meisai', s, { date1: '2026-12-20', dateTo: '2026-12-25', buhin: [{ name: '見本の部品', kata: 'AB-100', qty: '1個' }] }), wb = docWorkbook(s, d);
  cellOf(wb, 'date1').value = '2026年12月20日';
  const a = await back('meisai', d.cur.body, wb); assert.equal(a.v.dateTo, ''); assert.deepEqual(a.diff.map(x => [x.k, x.on]), [['dateTo', true]]);
  assert.deepEqual((await back('meisai', d.cur.body, docWorkbook(s, d))).diff, []);
  const one = doc('meisai', s, { date1: '2026-12-20', dateTo: '2026-12-20', buhin: d.cur.body.buhin }); assert.deepEqual((await back('meisai', one.cur.body, docWorkbook(s, one))).diff, []);
  const w2 = docWorkbook(s, one); cellOf(w2, 'date1').value = '2026年12月21日'; assert.deepEqual((await back('meisai', one.cur.body, w2)).diff.map(x => x.k), ['date1', 'dateTo']);
});

test('作業者の名前：「・」では分けない（紙と画面で同じ分け方）', () => {
  assert.deepEqual(hkNames('見本・太郎、施工 花子\n協力 一郎'), ['見本・太郎', '施工 花子', '協力 一郎']);
});

test('月報の照合：押印だけの月は「所見・予定」として出さない。いまの月に押印だけがあっても、所見・予定を足せて、押印は残る', () => {
  const a = site(), b = site(); a.monthly = { '2026-12': { shoken: '', yotei: '', stamps: { 作成: '施工 花子' } } };
  b.monthly = { '2026-11': { shoken: '', yotei: '', stamps: { 作成: '施工 花子' } }, '2026-12': { shoken: '見本の所見', yotei: '', stamps: { 確認: '現場 太郎' } } };
  const p = mergePlan(a, b, ['month']); assert.deepEqual(p.rows.map(r => r.item.ym), ['2026-12']);
  applyMerge(a, b, p.rows); assert.deepEqual(a.monthly['2026-12'], { shoken: '見本の所見', yotei: '', stamps: { 確認: '現場 太郎', 作成: '施工 花子' } });
});

test('済んだ印：動いているボタンに付ける。どれの分か決められないときは、付けない', () => {
  const [x, y, z] = ['x', 'y', 'z'];
  assert.equal(doneTarget([], x), x); assert.equal(doneTarget([x], y), x);                 // 書き出しの途中で、別のボタンを押した
  assert.equal(doneTarget([x, y], y), null); assert.equal(doneTarget([x, y], y, true), y);  // 画面の上のボタン（下のボタンが、その画面を開いた）
  assert.equal(doneTarget([x, y], z), null); assert.equal(doneTarget([], null), null);
});

test('進捗の吹き出し：画面の端から、はみ出さない', () => {
  const r = { left: 300, width: 80 };
  assert.equal(bubbleAt(r, 0, 100, 100, 22, 390, 28), 362); assert.equal(bubbleAt({ left: 2, width: 100 }, 0, 100, 0, 22, 390, 28), 28); assert.equal(bubbleAt(r, 0, 100, 50, 18), 340);
});
