// Ver1.65：作業報告書の「工事」の様式（期間だけ・時刻なし・設備名称2段・作業者10名）、書き方のそろえ、引用
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as HK from '../src/core/houkoku.js';
import * as HD from '../src/core/houkoku_draft.js';
import * as Q from '../src/core/quote.js';
import { houkokuWorkbook } from '../src/core/houkoku_xlsx.js';
import { newBody, migrateBody, TEMPLATES } from '../src/core/templates.js';
import { newDoc } from '../src/core/docs.js';
import { newSite } from '../src/core/model.js';
import { newDaily } from '../src/core/daily.js';
import { hkPrompt } from '../src/core/ask.js';

const body = (over = {}) => ({
  yoshiki: 'kouji', hakko: '2026-12-30', kanriNo: '', kokyaku: 'サンプル物流株式会社', tanto: '設備', basho: 'サンプル物流株式会社第一物流センター(北棟)', setsubi: 'サンプル工業製　スタッカークレーン(AB12)',
  naiyo: '保全工事', date1: '2026-12-26', dateTo: '2026-12-29', sagyosha: '現場\n協力', sagyo: 'レール搬入\n駆動側盤解線', kekka: '', biko: '', shiunten: '', buhin: [], photos: [], ...over
});
const doc = (over, by = '施工 花子') => newDoc({ group: 'shiryo', type: '作業報告書', title: '作業報告書', tpl: 'houkoku', body: body(over), by, date: '2026-12-30' });
const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター　北棟', koji: 'サンプル物流 第一物流センター スタッカークレーン保全工事＋レール交換', tanto: '施工 花子', kyakuTanto: '設備課　設備 次郎', maker: 'サンプル工業株式会社', kata: 'AB12 定格1000kg' }); return s; };
const daily = (date, over) => ({ ...newDaily(date), ...over });
const cell = (sh, r, c) => sh.cells.find(x => x.r1 === r && x.c1 === c);

test('工事の様式：期間（開始日～終了日）だけを出し、時刻・作業時間は出さない。設備名称は2段、作業者は10名まで', () => {
  const sh = HK.hkSheets(site(), doc({ start1: '08:00', end1: '17:00' }))[0];
  assert.equal(sh.bottom, 58); assert.equal(sh.name, '工事');
  const at = (r, c) => { const x = cell(sh, r, c); return x && [x.r2, x.c2, x.v]; };
  assert.deepEqual(at(3, 5), [4, 21, 'サンプル物流株式会社　御中／設備　様']);
  assert.deepEqual(at(5, 5), [5, 21, 'サンプル物流株式会社第一物流センター(北棟)']);
  assert.deepEqual(at(6, 5), [6, 21, 'サンプル工業製　スタッカークレーン(AB12)']);
  assert.deepEqual(at(7, 5), [8, 21, '保全工事']);
  assert.deepEqual([[9, 5], [9, 7], [9, 12], [9, 15], [9, 17]].map(x => at(...x)), [[10, 6, '開始：'], [10, 11, '2026年12月26日'], [10, 14, '～'], [10, 16, '終了：'], [10, 21, '2026年12月29日']]);
  assert.deepEqual(at(4, 22), [10, 26, '']);                                   // ご確認印の枠は、作業日の下まで
  assert.deepEqual(at(5, 27), [5, 34, '作業者']); assert.deepEqual(at(6, 27), [6, 30, '現場']); assert.deepEqual(at(6, 31), [6, 34, '協力']); assert.deepEqual(at(10, 31), [10, 34, '']);
  assert.ok(!sh.cells.some(x => /時\d\d分|作業時間|^分$/.test(x.v)));
  assert.equal(sh.hline(5, 6), 't'); assert.equal(sh.hline(9, 28), 'd'); assert.equal(sh.hline(10, 30), 't'); assert.equal(sh.hline(8, 28), 'd'); assert.equal(sh.hline(8, 23), '');
  // 11名いたら、10個めを「他2名」にする
  assert.equal(HK.hkWorkers({ sagyosha: 'abcdefghijk'.split('').join('\n') }, HK.hkForm(body())).at(-1), '他2名');
  // 上の段が空なら、1つの欄にする
  const one = HK.hkSheets(site(), doc({ basho: '' }))[0]; assert.deepEqual([cell(one, 5, 5).r2, cell(one, 5, 5).v], [6, 'サンプル工業製　スタッカークレーン(AB12)']); assert.equal(one.hline(5, 6), '');
});

test('工事の様式：すべての行が 34 列ぶんあり、Excel も同じ割り付けになる', () => {
  const html = HK.houkokuHtml(site(), doc()).replace(/<\/?nobr>/g, '');
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td([^>]*)>/g)].map(t => [+(/rowspan="(\d+)"/.exec(t[1])?.[1] || 1), +(/colspan="(\d+)"/.exec(t[1])?.[1] || 1)]));
  const fill = rows.map(() => 0); rows.forEach((tds, r) => tds.forEach(([rs, cs]) => { for (let k = r; k < r + rs; k++) fill[k] += cs; }));
  assert.equal(rows.length, 58); assert.deepEqual([...new Set(fill)], [34]);
  const ws = houkokuWorkbook(site(), doc(), null, {}).worksheets[0];
  assert.equal(ws.name, '工事'); assert.equal(ws.getCell('G9').numFmt, 'yyyy"年"mm"月"dd"日"'); assert.equal(ws.getCell('G9').value.toISOString().slice(0, 10), '2026-12-26'); assert.equal(ws.getCell('Q9').value.toISOString().slice(0, 10), '2026-12-29');
  assert.equal(ws.getCell('E5').value, 'サンプル物流株式会社第一物流センター(北棟)'); assert.equal(ws.getCell('E6').value, 'サンプル工業製　スタッカークレーン(AB12)');
  assert.ok(ws.model.merges.includes('V4:Z10')); assert.equal(ws.pageSetup.printArea.replace(/\$/g, ''), 'A1:AH58');
});

test('工事の様式：2ページ目・別紙の作業日は「開始～終了」。ファイル名は開始日', () => {
  const sagyo = Array.from({ length: 60 }, (_, n) => `作業${n}`).join('\n');
  const shs = HK.hkSheets(site(), doc({ sagyo, buhin: Array.from({ length: 5 }, (_, n) => ({ name: `部品${n}` })) }));
  assert.equal(cell(shs[1], 5, 26).v, '2026年12月26日～2026年12月29日'); assert.equal(cell(shs.at(-1), 5, 26).v, '2026年12月26日～2026年12月29日');
  assert.match(cell(shs[1], 4, 5).v, /^サンプル物流株式会社第一物流センター\(北棟\)　サンプル工業製/);
  assert.equal(HK.hkSpan(body({ dateTo: '2026-12-26' })), '2026年12月26日');
  assert.equal(HK.hkFileName(body()), '【作業報告書】サンプル物流株式会社_K261226_保全工事_20261226');
});

test('工事の様式：渡す前の確認。時刻の空欄は言わない。終了日・書き方を知らせる', () => {
  const t = over => HK.hkChecks(body(over), '施工 花子').map(x => x.text).join('\n');
  assert.doesNotMatch(t(), /作業時間|終了日|会社名だけ|姓だけ|工事の名前だけ/);
  assert.match(t({ dateTo: '' }), /終了日が空欄/); assert.match(t({ dateTo: '2026-12-25' }), /終了日が、開始日より前/); assert.match(t({ hakko: '2026-12-28' }), /発行日が、作業日より前/);
  assert.match(t({ start1: '08:00' }), /時刻は、この様式では出ません/);
  assert.match(t({ sagyo: 'レール搬入（完了）' }), /進み具合/); assert.doesNotMatch(t(), /進み具合/);
  assert.match(t({ kokyaku: 'サンプル物流株式会社　第一物流センター' }), /会社名だけ/); assert.match(t({ tanto: '設備課　設備 次郎' }), /姓だけ/); assert.match(t({ naiyo: '保全工事＋レール交換' }), /工事の名前だけ/);
});

test('前に作った作業報告書：様式の印が無くても、時刻・2日目があれば前の形のまま出る。様式を切り替えると工事の形になり、値は消えない', () => {
  const old = { hakko: '2026-12-26', date1: '2026-12-22', start1: '9:00', end1: '10:00', date2: '2026-12-23', setsubi: '1号機' };
  assert.equal(HK.hkForm(old), 'jikan'); assert.equal(HK.hkForm({ date1: '2026-12-22' }), 'kouji'); assert.equal(HK.hkLayout(old).ver, 2);
  assert.equal(migrateBody('houkoku', { ...old }).yoshiki, 'jikan');               // 開いただけで、出す形を変えない
  const m = HK.hkSetForm({ ...old }, 'kouji'); assert.deepEqual([m.yoshiki, m.dateTo, m.start1, m.date2], ['kouji', '2026-12-23', '9:00', '2026-12-23']);   // 前の値は消さない
  assert.equal(migrateBody('houkoku', { date1: '2026-12-22', date2: '' }).dateTo, '2026-12-22');
  assert.equal(migrateBody('houkoku', { ...old, yoshiki: 'jikan' }).yoshiki, 'jikan');
});

test('書き方：会社名だけ・姓だけ・設備名称は2段・内容は工事の名前だけ', () => {
  assert.equal(HD.kaisha('サンプル物流株式会社　第一物流センター'), 'サンプル物流株式会社'); assert.equal(HD.kaisha('株式会社 見本　東工場 御中'), '株式会社 見本'); assert.equal(HD.kaisha('サンプル物流'), 'サンプル物流'); assert.equal(HD.kaisha('サンプル物流株式会社第一物流センター'), 'サンプル物流株式会社'); assert.equal(HD.kaisha('株式会社見本'), '株式会社見本');
  assert.deepEqual(['設備 次郎', '設備課　設備 次郎 様', '服部 一郎', '服部 一郎（次長）', '施設部 課長 阿部 花', '設備次郎', ''].map(HD.sei), ['設備', '設備', '服部', '服部', '阿部', '設備次郎', '']);
  assert.deepEqual(HD.seiList(['現場 太郎', '現場 次郎', '協力 一郎', '協力 一郎']), ['現場 太郎', '現場 次郎', '協力']);       // 同じ姓の人がいたら、名まで書く
  const i = site().info;
  assert.equal(HD.bashoOf(i), 'サンプル物流株式会社第一物流センター(北棟)'); assert.equal(HD.bashoOf({ kyaku: 'サンプル物流株式会社', genba: 'サンプル物流株式会社第一物流センター（北棟）' }), 'サンプル物流株式会社第一物流センター(北棟)'); assert.equal(HD.bashoOf({ kyaku: 'サンプル物流株式会社' }), '');
  assert.equal(HD.setsubiOf(site(), ''), 'サンプル工業製　スタッカークレーン(AB12)');
  assert.equal(HD.setsubiOf({ info: { maker: 'ムラタ', kata: 'スタッカークレーン' } }, ''), '村田機械製　スタッカークレーン');
  assert.equal(HD.setsubiOf({ info: { maker: 'ムラタ', kata: 'AB12' } }, '別の設備製　コンベヤ（C-1） 2号機'), '別の設備製　コンベヤ(C-1) 2号機');            // 日報に「○○製」と書いてあれば、それを使う
  assert.equal(HD.setsubiOf({ info: { maker: 'サンプル工業', kata: '特注の機械' } }, ''), 'サンプル工業製　特注の機械');
  assert.equal(HD.naiyoOf(i), 'スタッカークレーン保全工事'); assert.equal(HD.naiyoOf({ koji: '走行レール交換工事' }), '走行レール交換工事'); assert.equal(HD.naiyoOf({ kyaku: '見本', koji: '見本' }), '見本');
});

const three = () => {
  const s = site();
  s.schedules.push({ id: 's', name: '全体工程', unit: 'day', crew: [], tasks: [
    { id: 't1', name: 'レール搬入', sd: '2026-12-26', ed: '2026-12-26', asd: '2026-12-26', aed: '2026-12-26', prog: 100, tanto: '' },
    { id: 't2', name: '駆動側盤解線', sd: '2026-12-26', ed: '2026-12-29', asd: '2026-12-27', aed: '', prog: 90, tanto: '' },
    { id: 't3', name: '試運転', sd: '2026-12-30', ed: '2026-12-31', asd: '', aed: '', prog: 0, tanto: '' }] });
  s.daily.push(daily('2026-12-26', { work: '・工具類の受け取り\n・レール搬入', workers: [{ name: '現場 太郎', from: '08:00', to: '17:00' }] }), daily('2026-12-27', { work: '・駆動側盤解線（50%）\n・ブレーキパッド BP-1 2個 交換', workers: [{ name: '協力 一郎' }] }), daily('2026-12-29', { work: '・駆動側盤解線（90%）', workers: [{ name: '現場 太郎' }] }), daily('2027-01-05', { work: '期間のあとの作業', workers: [{ name: '検査 三郎' }] }));
  return s;
};

test('工事の下書き：期間の全部の日報から。会社名・姓・2段の設備名称で入る。同じ作業は1行にし、進み具合の印は付けない', () => {
  const s = three(), v = HD.hkDraft(s, { yoshiki: 'kouji', date1: '2026-12-26', dateTo: '2026-12-29' }, '2026-12-30');
  assert.deepEqual(v, { hakko: '2026-12-30', kokyaku: 'サンプル物流株式会社', tanto: '設備', basho: 'サンプル物流株式会社第一物流センター(北棟)', setsubi: 'サンプル工業製　スタッカークレーン(AB12)', naiyo: 'スタッカークレーン保全工事', sagyosha: '現場\n協力', sagyo: '工具類の受け取り\nレール搬入\n駆動側盤解線\nブレーキパッド BP-1 2個 交換' });
  const b = newBody('houkoku', s, { date: '2026-12-26' });
  assert.deepEqual([b.yoshiki, b.date1, b.dateTo, b.kokyaku, b.sagyosha, b.start1], ['kouji', '2026-12-26', '2026-12-26', 'サンプル物流株式会社', '現場', '']);
  const j = newBody('houkoku', s, { date: '2026-12-26', yoshiki: 'jikan' }); assert.deepEqual([j.yoshiki, j.start1, j.end1], ['jikan', '08:00', '17:00']);
  assert.ok(TEMPLATES.houkoku.fields.some(f => f.k === 'dateTo') && TEMPLATES.houkoku.fields.some(f => f.k === 'basho'));
});

test('工事のメモ：作業日の2つめは終了日になる。時刻は読まない。頼む文にも期間を書く', () => {
  const m = HD.hkMemo('■ 作業日：2026/12/26〜12/29\n■ 作業時間：8:00〜17:00\n■ 設置場所：第一物流センター\n■ 内容：保全工事', '2026-12-30', 'kouji');
  assert.deepEqual(m.values, { basho: '第一物流センター', naiyo: '保全工事', date1: '2026-12-26', dateTo: '2026-12-29' }); assert.ok(m.notes.some(n => /時刻/.test(n)));
  assert.equal(HD.hkMemo('■ 作業日：2026/12/26', '2026-12-30', 'kouji').values.dateTo, '2026-12-26');
  assert.equal(HD.hkMemo('■ 作業日：2026/12/26、12/27、12/29', '2026-12-30', 'kouji').values.dateTo, '2026-12-29');
  const p = hkPrompt(three(), body({ start1: '08:00', end1: '17:00' })); assert.match(p, /作業日：2026\/12\/26〜2026\/12\/29/); assert.doesNotMatch(p, /作業時間：|8:00/); assert.match(p, /工事の名前だけ/);
});

test('引用（作業内容）：日報・月報・工程表から。まだ始まっていない予定は出さない', () => {
  const s = three(); s.monthly['2026-12'] = { shoken: '・予定どおり進んでいます。', yotei: '試運転の予定' };
  const { items, skipped } = Q.quoteTexts(s, body()), of = g => items.filter(x => x.group === g);
  assert.deepEqual(of('日報').map(x => [x.from, x.text, x.note, x.inside]).slice(0, 3), [['日報 2026年12月26日', '工具類の受け取り', '', true], ['日報 2026年12月26日', 'レール搬入', '', true], ['日報 2026年12月27日', '駆動側盤解線', '50%', true]]);
  assert.equal(of('日報').at(-1).inside, false);
  assert.deepEqual(of('月報').map(x => x.text), ['工具類の受け取り', 'レール搬入', '駆動側盤解線', 'ブレーキパッド BP-1 2個 交換', '予定どおり進んでいます。', '期間のあとの作業']);
  assert.deepEqual(of('工程表').map(x => [x.from, x.text, x.note]), [['工程表 全体工程', 'レール搬入', '完了'], ['工程表 全体工程', '駆動側盤解線', '90%']]); assert.equal(skipped, 1);
  assert.ok(!items.some(x => /試運転/.test(x.text)));
  assert.equal(new Set(items.map(x => x.id)).size, items.length);
});

test('部品交換・調整の様式でも、下書きの作業内容に「（完了）」「（90%）」は付けない（かっこの説明は残す）', () => {
  const site = { info: {}, daily: [{ id: 'd', date: '2026-12-26', work: '・レール搬入（完了）\n・工具類の受け取り（現地直送）\n・盤解線（90%）', workers: [] }], schedules: [] };
  assert.equal(HD.hkDraft(site, body({ yoshiki: 'jikan', date1: '2026-12-26', sagyo: '' })).sagyo, 'レール搬入\n工具類の受け取り（現地直送）\n盤解線');
  assert.equal(HD.hkMemo('■ 作業内容：\nレール搬入（完了）\n盤解線（90%）', undefined, 'kouji').values.sagyo, 'レール搬入\n盤解線');
});

test('引用（作業内容）を入れる：作業だけを足す（進み具合は付けない）。同じ作業は重ねない', () => {
  const b = body({ sagyo: '・レール搬入（完了）\n手で書いた文\n' });
  assert.deepEqual(Q.applyTexts(b, ['レール搬入', '駆動側盤解線（90%）', '手で書いた文']), { added: 1, same: 2 }); assert.equal(b.sagyo, '・レール搬入（完了）\n手で書いた文\n駆動側盤解線');
  const e = body({ sagyo: '' }); Q.applyTexts(e, ['レール搬入']); assert.equal(e.sagyo, 'レール搬入');
});

test('引用（使用部品）：ほかの資料の表・現場の設備・日報や工程表の文から。元の文と出どころが分かる', () => {
  const s = three(), me = doc({ buhin: [{ name: '車輪', kata: 'W-1' }] }); s.docs.push(me);
  s.docs.push(newDoc({ group: 'shiryo', type: '作業完了報告書', no: '完-001', title: '完了', tpl: 'kanryo', body: { buhin: [{ name: 'バッテリー', kata: 'AB-100', maker: 'サンプル電機', qty: '1' }, { name: '車輪', kata: 'W-1', qty: '4' }] } }), newDoc({ group: 'shiryo', type: '施工要領書', title: '要領', tpl: 'youryou', body: { kizai: [{ name: 'チェーンブロック', spec: '1t', qty: '2', memo: '借用' }] } }));
  s.info.equip = [{ name: 'スタッカークレーン', qty: '2', goki: '1・2号機', memo: '' }];
  const list = Q.quoteParts(s, me), has = n => list.find(x => x.part.name === n);
  assert.deepEqual(has('バッテリー').part, { name: 'バッテリー', kata: 'AB-100', maker: 'サンプル電機', qty: '1', biko: '' }); assert.match(has('バッテリー').from, /作業完了報告書/);
  assert.deepEqual(has('チェーンブロック').part, { name: 'チェーンブロック', kata: '1t', maker: '', qty: '2', biko: '借用' });
  assert.deepEqual(has('ブレーキパッド').part, { name: 'ブレーキパッド', kata: 'BP-1', maker: '', qty: '2個', biko: '' }); assert.equal(has('ブレーキパッド').src, 'ブレーキパッド BP-1 2個 交換'); assert.equal(has('ブレーキパッド').from, '日報 2026年12月27日');
  assert.ok(!list.some(x => x.from.includes(me.no) && me.no)); assert.ok(has('スタッカークレーン'));
  const r = Q.applyParts(me.cur.body, [has('バッテリー').part, has('車輪').part]); assert.deepEqual(r, { added: 1, same: 1 }); assert.deepEqual(me.cur.body.buhin.map(x => x.name), ['車輪', 'バッテリー']);
});

test('引用（使用部品）：文から部品を読む。人数・回数・号機・日付は、部品にしない', () => {
  assert.deepEqual(Q.partFromText('・走行レール／SR-30／サンプル工業／2本'), { name: '走行レール', kata: 'SR-30', maker: 'サンプル工業', qty: '2本', biko: '' });
  assert.deepEqual(Q.partFromText('アンカーボルト M16×150 を 96本 取付（完了）'), { name: 'アンカーボルト', kata: 'M16×150', maker: '', qty: '96本', biko: '' });
  assert.deepEqual(Q.partFromText('ガイドローラー×8個交換'), { name: 'ガイドローラー', kata: '', maker: '', qty: '8個', biko: '' });
  for (const t of ['3名で作業', '試運転を3回実施', '2号機のレール交換', '12/26 レール搬入', '駆動側盤解線（90%）', '午前／午後で分けて作業', 'レール交換', '9:00〜10:00／搬入']) assert.equal(Q.partFromText(t), null, t);
});

test('引用（使用部品）：Excel・CSV の部品表と、貼り付けた表を読む', () => {
  const rows = [['部品表', '', '', ''], ['', '', '', ''], ['No', '部品名', '仕様', '員数', '製造元', '備考'], [1, '車輪', 'WH-250', 4, 'サンプル電機', ''], [2, 'ベアリング', '', 8, '', '予備'], ['', '合計', '', 12, '', ''], ['', '', '', '', '', ''], ['注記', 'これは部品ではない']];
  assert.deepEqual(Q.partsFromRows(rows), [{ name: '車輪', kata: 'WH-250', maker: 'サンプル電機', qty: '4', biko: '' }, { name: 'ベアリング', kata: '', maker: '', qty: '8', biko: '予備' }]);
  assert.deepEqual(Q.partsFromRows([['日付', '作業内容'], ['12/26', 'レール']]), []);
  assert.deepEqual(Q.partsFromPaste('品名\t型式\t数量\n車輪\tWH-250\t4').map(x => [x.name, x.kata, x.qty]), [['車輪', 'WH-250', '4']]);
  assert.deepEqual(Q.partsFromPaste('車輪\tWH-250\tサンプル電機\t4\nベアリング／B-1').map(x => [x.name, x.kata, x.maker, x.qty]), [['車輪', 'WH-250', 'サンプル電機', '4'], ['ベアリング', 'B-1', '', '']]);
});

test('引用（写真）：日報・工事写真台帳・ほかの資料の写真と、図面・仕様書の画像ファイル。もう入っている写真は出さない', () => {
  const s = three(), ph = (id, over) => ({ id, name: `${id}.jpg`, cap: '', w: 1600, h: 1200, ...over }), me = doc({ photos: [ph('a')] }); s.docs.push(me);
  s.daily[0].photos.push(ph('a'), ph('b', { cap: '搬入' })); s.album.items.push({ ...ph('b'), date: '2026-12-26', koshu: 'レール', basho: '北', cap: '台帳の説明' }, { ...ph('c'), date: '2026-12-27', koshu: '', basho: '', cap: '台帳だけ' });
  const file = (id, name, mime) => ({ id, name, mime, size: 1 }), z = newDoc({ group: 'zumen', type: '配置図', no: '図-001', title: '配置図', file: file('f1', '配置図.png', 'image/png') }), z2 = newDoc({ group: 'zumen', type: '仕様書', title: '仕様', file: file('f2', '仕様書.pdf', 'application/pdf') }); s.docs.push(z, z2);
  const l = Q.quotePhotos(s, me); assert.deepEqual(l.map(x => [x.id, x.group, x.cap, x.file]), [['b', '日報', '搬入', false], ['c', '工事写真', '台帳だけ', false], ['f1', '図面・仕様書', '配置図', true]]); assert.match(l[2].from, /図-001/);
  assert.deepEqual(Q.applyPhotos(me.cur.body, l.filter(x => !x.file)), { added: 2, over: 0 }); assert.deepEqual(me.cur.body.photos.map(x => [x.id, x.cap]), [['a', ''], ['b', '搬入'], ['c', '台帳だけ']]);
  assert.deepEqual(Q.applyPhotos(me.cur.body, Array.from({ length: 7 }, (_, n) => ph(`x${n}`))), { added: 5, over: 2 });
});

test('引用：取り込んだファイルのうち、表として読めるもの（Excel・CSV）だけを挙げる', () => {
  const s = three(), f = (n, g = 'zumen') => newDoc({ group: g, type: '仕様書', no: n, title: n, file: { id: n, name: n, mime: '', size: 1 } }); s.docs.push(f('a.xlsx'), f('b.pdf'), f('c.csv', 'shiryo'), f('d.xls'));
  const r = Q.partFiles(s); assert.deepEqual(r.read.map(x => x.file.name), ['a.xlsx', 'c.csv']); assert.deepEqual(r.other.map(x => x.file.name), ['b.pdf', 'd.xls']);
});
