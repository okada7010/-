// Ver1.69 の見直しで見つかったこと：読み戻し（シート名・行の追加・空欄）、並びの突き合わせ、1シートに下請が2社以上、縦書きの字、種類の取り違え ほか
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { book, toBuffer, readWorkbook } from '../src/core/xlsx.js';
import { yoshikiWorkbook } from '../src/core/yoshiki_xlsx.js';
import { taiseiPages } from '../src/core/taisei.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { newSite } from '../src/core/model.js';
import { newDoc } from '../src/core/docs.js';
import { pageSvg } from '../src/core/grid.js';
import { readDocSheets, readDocAnswer, docAskPrompt, docReadRows, mergeRead, guessTpl } from '../src/core/docread.js';

const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '自動倉庫 保全工事', sekinin: '現場 太郎', tanto: '施工 花子', sekosha: '株式会社APT' }); return s; };
const doc = (k, s, o) => newDoc({ group: 'shiryo', type: TEMPLATES[k].type, title: TEMPLATES[k].name, tpl: k, by: '施工 花子', date: '2026-12-30', body: { ...Object.fromEntries(Object.entries(newBody(k, s, {})).map(([f, v]) => [f, Array.isArray(v) ? [] : ''])), ...o } });
const load = async wb => readWorkbook(await toBuffer(wb));
const sheet = (list, name = 'Sheet1') => { const wb = book(), ws = wb.addWorksheet(name); for (const [r, c, h, w, v] of list) { if (h > 1 || w > 1) ws.mergeCells(r, c, r + h - 1, c + w - 1); ws.getCell(r, c).value = v; } return wb; };
const full = o => (Array.isArray(o) ? o.map(full) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : String(v ?? '') !== '')).map(([k, v]) => [k, full(v)])) : o);
const DAICHO = { kaisha: '見本建設', koji: '見本工事', sakusei: '2026-12-30', from: '2026-12-01', to: '2026-12-29', k1gyo: '機械器具設置工事業', k1no: '12345', genba: '現場 太郎', hosa: '', keiyaku: '', subs: [{ name: 'サンプル工業', daihyo: '協力 一郎' }] };
const insert = (sheets, at, n = 1) => sheets.map((s, i) => (i ? s : { ...s, rows: [...s.rows.slice(0, at), ...Array.from({ length: n }, () => s.rows[0].map(() => '')), ...s.rows.slice(at)], merges: (s.merges || []).map(m => m.replace(/\d+/g, r => (+r > at ? +r + n : r))) }));
const taisei = (k, b) => load(yoshikiWorkbook(taiseiPages(k, { ...newBody(k, site(), {}), ...b }), { tpl: k }));

test('このツールの Excel：シート名を変えても、上に行を足しても、値がずれない・空欄で上書きしない', async () => {
  const sheets = await taisei('daicho', DAICHO), names = sheets.map((s, n) => (n < sheets.length - 1 ? { ...s, name: `台帳（提出用）${n}` } : s));
  for (const [t, s] of [['シート名', names], ['先頭に1行', insert(sheets, 0)], ['途中に1行', insert(sheets, 8)]]) {
    const { values: v } = readDocSheets(s);
    for (const k of ['kaisha', 'koji', 'k1gyo', 'from', 'to', 'genba']) assert.equal(v[k], DAICHO[k], `${t}：${k}`);
    for (const k of ['hosa', 'keiyaku', 'kantoku']) assert.equal(v[k] || '', '', `${t}：${k}`);
    assert.equal(v.subs[0].name, 'サンプル工業', t);
  }
});

test('このツールの Excel：書いてある項目が空欄になるものは、はじめはチェックを付けない', () => {
  const rows = docReadRows('daicho', { kaisha: '見本建設', koji: '前の工事' }, { kaisha: '', koji: '次の工事' }, true);
  assert.deepEqual(rows.map(r => [r.k, r.on]), [['kaisha', false], ['koji', true]]);
});

const FORMS = {
  houkoku: [{ hakko: '2026-12-30', kokyaku: 'サンプル物流株式会社', basho: 'サンプル物流株式会社第一工場', setsubi: 'サンプル電機製 AB-100', naiyo: '保全工事', date1: '2026-12-10', dateTo: '2026-12-12', sagyosha: '施工\n現場', sagyo: `レール搬入\n${'とても長い作業の文'.repeat(8)}\n◎ 2号機\n芯出し`, kekka: '往復動作を確認しました。', shiunten: 'した' }, {}, { yoshiki: 'jikan', kanriNo: 'E26-001', kokyaku: 'サンプル物流株式会社', tanto: '検査', setsubi: 'AB-100', date1: '2026-12-10', start1: '09:00', end1: '12:30', sagyo: '交換した' }],
  meisai: [{ basho: '第一工場', setsubi: 'サンプル電機製 AB-100', kokyaku: 'サンプル物流株式会社', buhin: [{ kubun: '走行部', name: 'リレー', kata: 'SR-30', maker: 'サンプル電機', qty: '1', biko: '' }] }, { setsubi: 'AB-100', date1: '2026-12-10', dateTo: '2026-12-12' }],
  shiji: [{ date: '2026-12-10', sagyo: '据付工事', rows: [{ day: '1日目', time: '9:00〜12:00', leader: '見本 太郎', nin: '3', work: 'レール搬入', workers: '施工', safety: '足元注意' }, { time: '', leader: '見本 次郎', nin: '', work: '片付け', workers: '', safety: '' }] }, { rows: [{ time: '', leader: '見本 太郎', nin: '', work: '芯出し', workers: '', safety: '' }], chui: '工具を戻す' }],
  ky: [{ date: '2026-12-10', basho: '第一倉庫', shiki: '見本 太郎', sagyo: '搬入作業\n芯出し', mokuhyo: '足元確認ヨシ', onepoint: '指差呼称', hiyari: '有', hiyariMemo: '通路', chuurei: '無', kantoku: '足元注意', rounds: [{ mark: '◎', danger: '足を滑らせて転倒する', juten: '◎', taisaku: '足元を確認する' }, { mark: '○', danger: '指を挟む', juten: '', taisaku: '声を掛け合う' }, { mark: '', danger: '頭をぶつける', juten: '', taisaku: '保護帽' }], shikakusha: [{ gyomu: '高所作業者', name: '見本 三郎' }] }, {}]
};
for (const [k, list] of Object.entries(FORMS)) test(`${TEMPLATES[k].name}：出した Excel をそのまま読み戻すと、変わる項目が無い（空欄があっても）`, async () => {
  for (const [n, w] of list.entries()) {
    const s = site(), d = doc(k, s, w), r = readDocSheets(await load(docWorkbook(s, d)));
    assert.equal(r.tpl, k); assert.equal(r.how, 'own');
    const v = mergeRead(k, d.cur.body, r.values, true);
    assert.deepEqual(docReadRows(k, d.cur.body, v, true).map(x => `${n} ${x.k}：${x.cur} → ${x.next}`), []);
    const e = readDocSheets(await load(docWorkbook(s, d))).values, b = full(w); for (const f of Object.keys(b)) if (!['shiunten', 'yoshiki', 'sagyo', 'buhin'].includes(f)) assert.deepEqual(full(e[f] ?? ''), b[f], `${n} ${f}`);
  }
});
test('作業指示書：Excel で直した所・足した枠も読む。危険予知の数が違っても、行動目標が混ざらない', async () => {
  const s = site(), sheets = await load(docWorkbook(s, doc('shiji', s, FORMS.shiji[0]))), rows = sheets[0].rows, at = rows.findIndex(r => r.includes('片付け')); rows[at] = rows[at].map(v => (v === '片付け' ? '清掃と片付け' : v));
  assert.equal(readDocSheets(sheets).values.rows[1].work, '清掃と片付け');
  const more = insert(sheets, at + 2, 2), row = more[0].rows[at + 2]; row[0] = '13：00　～　15：00'; row[2] = '試運転'; more[0].rows[at + 3][0] = '見本 四郎';
  const v = readDocSheets(more).values.rows; assert.ok(v.some(x => x.work === '試運転' && x.leader === '見本 四郎'), JSON.stringify(v));
});

test('並び（下請負人・作業員）：名前で突き合わせて、ファイルに無い欄は、いまの値を残す。無くなる会社は知らせる', async () => {
  const cur = { keishiki: '樹状図', subs: [{ jisu: '1', name: 'サンプル工業', k1no: '1', k2no: '222', addr: '見本町' }, { jisu: '1', name: '見本搬送', k2no: '333', addr: '別町' }] };
  const v = readDocSheets(await taisei('taikeizu', cur)).values, m = mergeRead('taikeizu', cur, v, true);
  assert.deepEqual(m.subs.map(x => [x.name, x.k2no, x.addr]), [['サンプル工業', '222', '見本町'], ['見本搬送', '333', '別町']]);
  assert.deepEqual(docReadRows('taikeizu', cur, m, true).filter(r => r.k === 'subs'), []);
  const a = mergeRead('taikeizu', cur, { subs: [{ name: '見本搬送', daihyo: '協力 二郎' }, { name: '見本鳶' }] }, false);
  assert.equal(a.subs[0].k2no, '333'); assert.equal(a.subs[1].k2no, undefined);
  assert.match(docReadRows('taikeizu', cur, a, false).find(r => r.k === 'subs').next, /無くなる[：:]サンプル工業/);
});

const LEFT = [[1, 1, 1, 10, '施工体制台帳'], [3, 1, 1, 2, '会社名'], [3, 3, 1, 5, '見本建設'], [4, 1, 1, 2, '工事名称'], [4, 3, 1, 5, '見本工事'], [5, 1, 1, 2, '現場代理人名'], [5, 3, 1, 5, '見本 太郎']];
const SUB = (r, c, n) => [[r, c, 1, 6, '《下請負人に関する事項》'], [r + 1, c, 1, 2, '会社名'], [r + 1, c + 2, 1, 4, `サンプル下請${n}`], [r + 2, c, 1, 2, '代表者名'], [r + 2, c + 2, 1, 4, `見本 代表${n}`], [r + 4, c, 1, 2, '主任技術者名'], [r + 4, c + 2, 1, 4, `見本 主任${n}`]];
test('会社の様式（台帳）：1シートに下請が2社以上あっても、全部読む。下請が元請の下にあっても、元請を読む', async () => {
  for (const [t, a, b] of [['縦', [2, 12], [11, 12]], ['下', [8, 1], [17, 1]], ['横', [2, 12], [2, 20]]]) {
    const v = readDocSheets(await load(sheet([...LEFT, ...SUB(...a, 1), ...SUB(...b, 2)]))).values;
    assert.deepEqual([v.kaisha, v.koji, v.genba], ['見本建設', '見本工事', '見本 太郎'], t);
    assert.deepEqual(v.subs.map(x => [x.name, x.daihyo, x.shunin]), [1, 2].map(n => [`サンプル下請${n}`, `見本 代表${n}`, `見本 主任${n}`]), t);
  }
});

test('印刷の字：縦書きは重ならない。区切りをそろえたあとの欄からも、はみ出さない', () => {
  const long = '機械器具設置工事（据付・調整・試運転）', [p] = taiseiPages('taikeizu', { keishiki: '樹状図', subs: [{ jisu: '1', name: 'サンプル工業', koji: long }] }), v = p.boxes.find(b => b.k === 'subs.0.koji');
  assert.ok(v.pt * 0.35278 * [...long].length <= v.h + 0.3, `${v.pt}pt × ${[...long].length} 字 ＞ ${v.h}mm`);
  assert.ok(taiseiPages('taikeizu', { keishiki: '樹状図', subs: [{ jisu: '1', name: 'サンプル工業', koji: long.repeat(3) }] })[0].boxes.find(b => b.k === 'subs.0.koji').over);
  for (const k of ['daicho', 'saishita', 'taikeizu', 'meibo', 'taiseichk']) for (const sh of taiseiPages(k, { ...newBody(k, site(), {}), subs: [{ name: '見本' }], people: [{ name: '見本 太郎', kana: 'みほん' }] })) for (const b of sh.boxes) if (b.v && b.t !== 'seal' && !b.vert && !b.over) assert.ok(b.lines.length * b.pt * 0.35278 * 1.18 <= b.h + 0.25, `${k} ${b.v.slice(0, 12)} ${b.pt}pt ${b.h}mm`);
  assert.ok(pageSvg(p).includes('機'));
});

test('種類の取り違え：表題が別の資料なら、読まずに知らせる', async () => {
  const r = readDocSheets(await load(sheet([[1, 1, 1, 5, '作業員名簿'], [3, 1, 1, 1, '会社名'], [3, 2, 1, 1, '見本搬送']])), { tpl: 'daicho' });
  assert.equal(r.tpl, 'meibo'); assert.equal(r.values, null);
  const m = readDocSheets(await load(sheet([[1, 1, 1, 5, '作業指示書'], [3, 1, 1, 1, '作業名'], [3, 2, 1, 1, '据付']])), { tpl: 'tejun', fileName: 'x.xlsx' }); assert.equal(m.values, null);
  assert.equal(guessTpl([{ name: 'a', rows: [['作業員名簿（全建統一様式第5号）']] }]), 'meibo');
  assert.equal(guessTpl([{ name: 'a', rows: [['']] }], 'Tokyo_作業手順書.xlsx'), 'tejun'); assert.equal(guessTpl([{ name: 'a', rows: [['']] }], 'KYシート_1210.xlsx'), 'ky');
});

test('許可番号：印刷されただけの欄は空のまま。「国土交通大臣許可（特－5）第012345号」は、番号だけにする', async () => {
  const at = async v => readDocSheets(await load(sheet([[1, 1, 1, 9, '施工体制台帳'], [3, 1, 1, 2, '許可業種'], [3, 3, 1, 3, '許可番号'], [3, 6, 1, 3, '許可（更新）年月日'], [4, 1, 1, 2, '機械器具設置工事業'], [4, 3, 1, 3, v], [5, 1, 1, 2, '会社名'], [5, 3, 1, 3, '見本建設']]))).values;
  assert.equal((await at('大臣・知事　特定・一般　第　　号')).k1no || '', '');
  const v = await at('国土交通大臣許可（特－5）第012345号'); assert.equal(v.k1no, '特－5 012345'); assert.equal(v.k1dai, '大臣'); assert.equal(v.k1toku, '特定');
});

test('Claude の答え・細工したファイル：直せない時刻は知らせる。◯も選択肢として読む。多すぎる行・おかしな対応表でも止まらない', () => {
  const a = readDocAnswer('houkoku', JSON.stringify({ 型: 'houkoku', start1: '25:00', end1: '9:5', sagyo: 'x' })); assert.equal(a.values.start1, undefined); assert.match(a.notes.join(), /25:00/);
  const k = readDocAnswer('taiseichk', JSON.stringify({ rows: [{ item: '見本', kekka: '◯' }] })); assert.equal(k.values?.rows?.[0].kekka, '○');
  const m = readDocAnswer('meibo', JSON.stringify({ people: Array.from({ length: 5000 }, (_, n) => ({ name: `見本${n}` })) })); assert.equal(m.values.people.length, 500); assert.match(m.notes.join(), /500/);
  const map = rows => [{ name: 'A', rows: [['見本']] }, { name: '取り込み用の対応表', rows: [['施工管理資料ツールの様式', 'daicho'], ...rows] }];
  for (const rows of [[['A', 'A1', 'subs.0', 'text'], ['A', 'A1', 'subs.0.name', 'text']], [['A', 'A1', 'subs.90000000.name', 'text']], [['A', 'A1', '__proto__.x', 'text'], ['A', 'A1', 'kaisha.x', 'text']]]) { const t = Date.now(); readDocSheets(map(rows)); assert.ok(Date.now() - t < 500); }
  assert.equal({}.x, undefined);
  const p = docAskPrompt('daicho'); assert.doesNotMatch(p, /分かっていること/); assert.doesNotMatch(p, /元のまま変えない/);
});

test('掲示文：2段落めからの頭の空白が、読み戻しで増えない。樹状図で親の無い3次も、次数を変えない', async () => {
  const b = { ...newBody('keiji', site(), {}) }; assert.equal(mergeRead('keiji', b, readDocSheets(await taisei('keiji', b)).values, true).bun ?? b.bun, b.bun);
  const v = readDocSheets(await taisei('taikeizu', { keishiki: '樹状図', subs: [{ jisu: '3', name: '見本鳶' }] })).values; assert.equal(v.subs[0].jisu, '3');
});

test('1つのファイルに、種類の違う様式のシートが並ぶとき：選んだ種類のシートだけを読む。選ばなければ、はじめの様式を読んで、ほかの様式を知らせる', async () => {
  const wb = sheet(LEFT, '台帳'), ws = wb.addWorksheet('名簿');
  for (const [r, c, v] of [[1, 1, '作業員名簿'], [3, 1, '会社名'], [3, 2, '見本搬送'], [4, 1, '事業所の名称'], [4, 2, '見本の事業所']]) ws.getCell(r, c).value = v;
  const sheets = await load(wb), a = readDocSheets(sheets), b = readDocSheets(sheets, { tpl: 'meibo' });
  assert.equal(a.tpl, 'daicho'); assert.equal(a.values.kaisha, '見本建設'); assert.match(a.notes.join(), /作業員名簿/);
  assert.equal(b.tpl, 'meibo'); assert.ok(b.values); assert.doesNotMatch(JSON.stringify(b.values), /見本建設/);
});

test('作業報告書の様式：前の版（様式の指定なし）の資料に読み戻しても、変わる項目に「様式」が出ない', async () => {
  assert.deepEqual(docReadRows('houkoku', { naiyo: 'x' }, { yoshiki: 'kouji', naiyo: 'x' }, true), []);
});
