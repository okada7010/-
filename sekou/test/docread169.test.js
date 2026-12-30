// Ver1.69：施工資料の読み込み。このツールの Excel・国の様式・配置の違う会社の様式を、型の項目に入れる。読めないものは、Claude に変えてもらった答えから入れる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { book, toBuffer, readWorkbook } from '../src/core/xlsx.js';
import { yoshikiWorkbook, MAP_SHEET } from '../src/core/yoshiki_xlsx.js';
import { taiseiPages, isTaisei } from '../src/core/taisei.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { newSite } from '../src/core/model.js';
import { newDoc } from '../src/core/docs.js';
import { readDocSheets, guessTpl, readDocAnswer, docAskPrompt, docReadRows } from '../src/core/docread.js';

const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '自動倉庫 保全工事', from: '2026-12-01', to: '2026-12-29', sekinin: '現場 太郎', tanto: '施工 花子' }); return s; };
const CO = (name, jisu, o) => ({ jisu, name, daihyo: '協力 一郎', addr: '○○県○○市見本町 1-2-3', koji: '据付・調整工事', from: '2026-12-01', to: '2026-12-20', keiyaku: '2026-11-20', k1gyo: '機械器具設置工事業', k1dai: '知事', k1toku: '一般', k1no: '般-5 012345', k1date: '2024-05-10',
  kenko: '加入', nenkin: '未加入', koyo: '適用除外', hoEi: '本社', hoKenko: 'AB-1234', genba: '設備 次郎', genbaKen: '契約書記載のとおり', shunin: '検査 三郎', shuninSen: '非専任', shuninShikaku: '実務経験10年', anzen: '設備 次郎', suishin: '営業 四郎', koyoKanri: '営業 五郎', senmon: '見本 専門', senmonShikaku: '第二種電気工事士', senmonKoji: '配線工事', tokutei: '無', gino: '有', ...o });
const BODY = {
  daicho: { sakusei: '2026-12-30', kaisha: '株式会社APT', jigyosho: '第一物流センター', k1gyo: '機械器具設置工事業', k1dai: '大臣', k1toku: '特定', k1no: '特-3 98765', k1date: '2025-04-01', koji: '自動倉庫 保全工事', hacchu: 'サンプル物流株式会社\n○○県○○市見本町 5-5', from: '2026-12-01', to: '2026-12-29', keiyaku: '2026-11-10',
    motoName: '本社', motoAddr: '○○県○○市見本町 9-9', shitaName: '支店', shitaAddr: '○○県○○市見本町 8-8', kenko: '加入', nenkin: '加入', koyo: '加入', moEi: '本社', moKenko: 'CD-1', siEi: '支店', hKantoku: '客先 監督', hKantokuKen: '文書による', kantoku: '施工 花子', kantokuKen: '下請契約書のとおり',
    genba: '現場 太郎', genbaKen: '契約書のとおり', kanri: '現場 次郎', kanriSen: '専任', kanriShikaku: '監理技術者資格者証 第000000号', hosa: '補佐 三郎', hosaShikaku: '一級技士補', senmon1: '専門 一', senmon1Shikaku: '電気工事士', senmon1Koji: '電気', senmon2: '専門 二', senmon2Shikaku: '溶接', senmon2Koji: '鉄骨', tokutei: '無', gino: '無', subs: [CO('サンプル工業株式会社', '1'), CO('サンプル電機株式会社', '1', { koji: '電気配線工事' })] },
  saishita: { sakusei: '2026-12-30', chumon: 'サンプル工業株式会社', moto: '株式会社APT', addr: '○○県○○市見本町 7-7', kaisha: '見本搬送', daihyo: '協力 二郎', koji: '搬入工事', from: '2026-12-02', to: '2026-12-10', keiyaku: '2026-11-21', kenko: '加入', kantoku: '監督 四郎', genba: '設備 次郎', shunin: '検査 三郎', shuninSen: '専任', subs: [CO('見本鳶', '2')] },
  taikeizu: { keishiki: '樹状図', hacchu: 'サンプル物流株式会社', koji: '自動倉庫 保全工事', from: '2026-12-01', to: '2026-12-29', moto: '株式会社APT', kantoku: '施工 花子', kanri: '現場 太郎', kaicho: '現場 太郎', motokata: '施工 花子', fuku1: '協力 一郎',
    subs: [['サンプル工業株式会社', '1'], ['見本搬送', '2'], ['見本鳶', '3'], ['サンプル電機株式会社', '1'], ['見本電工', '2']].map(([n, j]) => CO(n, j)) },
  meibo: { sakusei: '2026-12-30', teishutsu: '2026-12-31', jigyosho: '第一物流センター', shocho: '現場 太郎', ichiji: '株式会社APT', people: Array.from({ length: 10 }, (_, n) => ({ kana: 'げんば たろう', name: `現場 ${'一二三四五六七八九十'[n]}郎`, shoku: '機械工', birth: `19${70 + n}-05-10`, kenko: '協会けんぽ', nenkin: '厚生年金', koyoNo: '0001', kentai: '無', chutai: '有', tokubetsu: '職長教育', ginokoshu: '玉掛け', menkyo: '電気工事士', nyujo: '2026-12-01', ukeire: '2026-12-02' })) },
  keiji: { bun: '見本の本文です。', shogo: '株式会社APT', basho: '現場事務所' }
};
const doc = (k, s, o) => newDoc({ group: 'shiryo', type: TEMPLATES[k].type, title: TEMPLATES[k].name, tpl: k, by: '施工 花子', date: '2026-12-30', body: { ...newBody(k, s, { date: '2026-12-10' }), ...o } });
const load = async wb => readWorkbook(await toBuffer(wb));
const full = o => (Array.isArray(o) ? o.map(full) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : String(v ?? '') !== '')).map(([k, v]) => [k, full(v)])) : o);
// want の項目が、got に同じ値で入っているか（違うものだけを返す）
const miss = (want, got, p = '') => Object.entries(want).flatMap(([k, v]) => (v && typeof v === 'object' ? miss(v, got?.[k] || {}, `${p}${k}.`) : String(got?.[k] ?? '') === String(v) ? [] : [`${p}${k}: ${v} → ${got?.[k] ?? '（なし）'}`]));

for (const k of ['daicho', 'saishita', 'taikeizu', 'meibo', 'keiji']) test(`このツールの Excel は、そのまま読み戻せる：${TEMPLATES[k].name}`, async () => {
  const b = { ...newBody(k, site(), {}), ...BODY[k] }, sheets = await load(yoshikiWorkbook(taiseiPages(k, b), { tpl: k })), r = readDocSheets(sheets);
  assert.equal(r.tpl, k); assert.equal(r.how, 'own');
  const want = structuredClone(BODY[k]);
  if (k === 'taikeizu') want.subs = want.subs.map(({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin }) => ({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin }));
  else (want.subs || []).forEach(s => delete s.jisu);
  assert.deepEqual(miss(want, r.values), []);
});

test('Excel で直した内容が入る（■ の付け替え・日付の打ち直し・空にした欄も）', async () => {
  const b = { ...newBody('daicho', site(), {}), ...BODY.daicho }, wb = yoshikiWorkbook(taiseiPages('daicho', b), { tpl: 'daicho' }), map = wb.getWorksheet(MAP_SHEET);
  const at = k => { let a; map.eachRow(r => { if (!a && r.getCell(3).value === k) a = [r.getCell(1).value, r.getCell(2).value]; }); return wb.getWorksheet(a[0]).getCell(a[1]); };
  at('subs.0.kenko').value = '□加入 ■未加入 □適用除外'; at('subs.0.keiyaku').value = '令和8年11月25日'; at('kantoku').value = '見本 花子'; at('genba').value = '';
  const { values } = readDocSheets(await load(wb));
  assert.equal(values.subs[0].kenko, '未加入'); assert.equal(values.subs[0].keiyaku, '2026-11-25'); assert.equal(values.kantoku, '見本 花子'); assert.equal(values.genba, '');
});

for (const k of ['daicho', 'saishita', 'taikeizu', 'meibo']) test(`対応表の無い、国の様式のならび：${TEMPLATES[k].name}`, async () => {
  const b = { ...newBody(k, site(), {}), ...BODY[k] }, wb = yoshikiWorkbook(taiseiPages(k, b), { tpl: k }); wb.removeWorksheet(wb.getWorksheet(MAP_SHEET).id);
  const r = readDocSheets(await load(wb)), want = structuredClone(BODY[k]);
  assert.equal(r.tpl, k); assert.equal(r.how, 'label');
  if (k === 'taikeizu') { delete want.keishiki; want.subs = want.subs.map(({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin }) => ({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin })); }
  else (want.subs || []).forEach(s => delete s.jisu);
  assert.deepEqual(miss(want, r.values), []);
});

// 会社の様式（配置が違う）。入れ物は [行, 列, 行の数, 列の数, 文字]
const sheet = (list, name = 'Sheet1') => { const wb = book(), ws = wb.addWorksheet(name); for (const [r, c, h, w, v] of list) { if (h > 1 || w > 1) ws.mergeCells(r, c, r + h - 1, c + w - 1); ws.getCell(r, c).value = v; } return wb; };
const OLD_DAICHO = [
  [1, 1, 1, 20, '施　工　体　制　台　帳'], [2, 14, 1, 7, '２０２６年　１２月　３０日'], [2, 24, 1, 10, '≪下請負人に関する事項≫'],
  [4, 1, 2, 3, '［会社名］'], [4, 4, 2, 10, '株式会社ＡＰＴ'], [6, 1, 2, 3, '［事業所名］'], [6, 4, 2, 10, '第一物流センター'],
  [8, 1, 4, 3, '建設業の\n許可'], [8, 4, 1, 4, '許可業種'], [8, 8, 1, 6, '許　可　番　号'], [8, 14, 1, 7, '許可（更新）年月日'],
  [9, 4, 1, 4, '機械器具設置　工事業'], [9, 8, 1, 6, '大臣　特定\n知事　一般　第　１２３４５　号'], [9, 14, 1, 7, '令和７年４月１日'],
  [10, 4, 1, 4, '　　　　　　工事業'], [10, 8, 1, 6, '大臣　特定\n知事　一般　第　　　　　号'], [10, 14, 1, 7, '　　年　　月　　日'],
  [12, 1, 2, 3, '工事名称\n及び\n工事内容'], [12, 4, 2, 17, '自動倉庫　保全工事'], [14, 1, 2, 3, '発注者名\n及び\n住所'], [14, 4, 2, 17, 'サンプル物流株式会社'],
  [16, 1, 2, 3, '工　　期'], [16, 4, 2, 8, '自２０２６年　１２月　０１日\n至２０２６年　１２月　２９日'], [16, 12, 2, 2, '契約日'], [16, 14, 2, 7, '　　年　　月　　日'],
  [18, 1, 2, 3, '健康保険等の\n加入状況'], [18, 4, 1, 3, '保険加入の有無'], [18, 7, 1, 4, '健康保険'], [18, 11, 1, 5, '厚生年金保険'], [18, 16, 1, 5, '雇用保険'],
  [19, 7, 1, 4, '加入　未加入　適用除外'], [19, 11, 1, 5, '加入　未加入　適用除外'], [19, 16, 1, 5, '■加入　□未加入　□適用除外'],
  [21, 1, 1, 3, '監督員名'], [21, 4, 1, 7, '施工　花子'], [21, 11, 1, 3, '権限及び\n意見申出方法'],
  [22, 1, 1, 3, '監理技術者名\n主任技術者名'], [22, 4, 1, 2, '専　任\n非専任'], [22, 6, 1, 5, '現場　太郎'], [22, 11, 1, 3, '資格内容'], [22, 14, 1, 7, '実務経験１０年'],
  [23, 1, 1, 5, '外国人建設就労者の従事の状況（有無）'], [23, 6, 1, 3, '有　　無'],
  [4, 24, 2, 3, '会社名'], [4, 27, 2, 6, 'サンプル工業株式会社'], [4, 33, 2, 3, '代表者名'], [4, 36, 2, 5, '協力　一郎'],
  [6, 24, 2, 3, '住　所\n電話番号'], [6, 27, 2, 14, '○○県○○市見本町1-2-3'], [16, 24, 2, 3, '主任技術者名'], [16, 27, 2, 2, '専　任\n非専任'], [16, 29, 2, 4, '検査　三郎'], [18, 24, 1, 3, '資格内容']
];
test('会社の様式（台帳）：配置が違っても見出しで読む。印刷された選択肢と、書いていない日付は入れない', async () => {
  const { tpl, values: v } = readDocSheets(await load(sheet(OLD_DAICHO)));
  assert.equal(tpl, 'daicho');
  assert.deepEqual(miss({ sakusei: '2026-12-30', kaisha: '株式会社ＡＰＴ', jigyosho: '第一物流センター', k1gyo: '機械器具設置　工事業', k1no: '１２３４５', k1date: '2025-04-01', koji: '自動倉庫　保全工事', hacchu: 'サンプル物流株式会社', from: '2026-12-01', to: '2026-12-29', koyo: '加入', kantoku: '施工　花子', kanri: '現場　太郎', kanriShikaku: '実務経験１０年',
    subs: { 0: { name: 'サンプル工業株式会社', daihyo: '協力　一郎', addr: '○○県○○市見本町1-2-3', shunin: '検査　三郎' } } }, v), []);
  for (const k of ['k1dai', 'k1toku', 'k2gyo', 'k2no', 'k2dai', 'k2date', 'keiyaku', 'kenko', 'nenkin', 'kantokuKen', 'kanriSen', 'tokutei', 'gino']) assert.equal(v[k] || '', '', k);
  assert.equal(v.subs.length, 1); assert.equal(v.subs[0].shuninSen || '', '');
});

test('会社の様式（作業員名簿）：1名3行・10名でも読む。昭和の生年月日・1つの欄に2つの項目も', async () => {
  const head = [[1, 1, 1, 24, '作　業　員　名　簿'], [2, 1, 1, 3, '事業所の名称'], [2, 4, 1, 6, '第一物流センター'], [3, 1, 1, 3, '所長名'], [3, 4, 1, 6, '現場　太郎'],
    [5, 1, 3, 1, '番号'], [5, 2, 1, 3, 'ふりがな'], [6, 2, 2, 3, '氏　　名'], [5, 5, 3, 1, '職種'], [5, 6, 3, 1, '※'], [5, 7, 1, 2, '雇入年月日'], [6, 7, 2, 2, '経験年数'], [5, 9, 1, 2, '生年月日'], [6, 9, 2, 2, '年　齢'], [5, 11, 1, 3, '現住所　TEL'], [6, 11, 2, 3, '家族連絡先　TEL'],
    [5, 14, 1, 3, '教育・資格・免許'], [6, 14, 2, 1, '雇入・職長\n特別教育'], [6, 15, 2, 1, '技能講習'], [6, 16, 2, 1, '免　許'], [5, 17, 1, 2, '入場年月日'], [6, 17, 2, 2, '受入教育\n実施年月日']];
  const men = Array.from({ length: 10 }, (_, n) => { const r = 8 + n * 3; return [[r, 1, 3, 1, n + 1], ...(n < 3 ? [[r, 2, 1, 3, 'げんば　たろう'], [r + 1, 2, 2, 3, `現場　${'一二三'[n]}郎`], [r, 5, 3, 1, '機械工'], [r, 9, 1, 2, '昭和５０年５月１０日'], [r + 1, 9, 2, 2, '51歳'], [r, 11, 1, 3, '○○県○○市見本町'], [r, 14, 3, 1, '職長教育'], [r, 15, 3, 1, '玉掛け'], [r, 17, 1, 2, '2026/12/1'], [r + 1, 17, 2, 2, '2026/12/2']] : [[r, 9, 1, 2, '　年　月　日']])]; }).flat();
  const { tpl, values: v } = readDocSheets(await load(sheet([...head, ...men])));
  assert.equal(tpl, 'meibo'); assert.equal(v.jigyosho, '第一物流センター'); assert.equal(v.shocho, '現場　太郎'); assert.equal(v.people.length, 3);
  assert.deepEqual(miss({ kana: 'げんば　たろう', name: '現場　二郎', shoku: '機械工', birth: '1975-05-10', tokubetsu: '職長教育', ginokoshu: '玉掛け', nyujo: '2026-12-01', ukeire: '2026-12-02' }, v.people[1]), []);
});

test('施工体系図：表形式も、枠が空いている会社の様式（4列×4段）も読む', async () => {
  const b = { ...newBody('taikeizu', site(), {}), ...BODY.taikeizu, keishiki: '表形式' }, wb = yoshikiWorkbook(taiseiPages('taikeizu', b), { tpl: 'taikeizu' }); wb.removeWorksheet(wb.getWorksheet(MAP_SHEET).id);
  const v = readDocSheets(await load(wb)).values; assert.equal(v.keishiki, '表形式');
  assert.deepEqual(miss(b.subs.map(({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin }) => ({ jisu, name, daihyo, koji, from, to, k1no, anzen, shunin })), v.subs), []);
  const box = (r, c, name, koji) => [[r, c, 1, 2, '会社名'], [r, c + 2, 1, 4, name], [r + 1, c, 1, 2, '工事内容'], [r + 1, c + 2, 1, 4, koji], [r + 2, c, 1, 2, '安全衛生責任者'], [r + 2, c + 2, 1, 4, name && '設備　次郎'], [r + 3, c, 1, 2, '主任技術者'], [r + 3, c + 2, 1, 4, ''], [r + 4, c, 1, 2, '工　期'], [r + 4, c + 2, 1, 4, name ? '２０２６年１２月１日～２０２６年１２月２０日' : '　年　月　日～　年　月　日']];
  const names = { '0,0': 'サンプル工業', '1,0': '見本搬送', '1,1': '見本鳶', '0,2': 'サンプル電機', '1,3': '見本電工' }, cells = [[1, 8, 1, 6, '施工体系図'], [3, 1, 1, 2, '工事名称'], [3, 3, 1, 4, '自動倉庫　保全工事'], [5, 1, 1, 2, '元請名'], [5, 3, 1, 3, '株式会社ＡＰＴ'], [6, 1, 1, 2, '監督員名'], [6, 3, 1, 3, '施工　花子']];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { const n = names[`${c},${r}`] || ''; cells.push(...box(5 + r * 6, 8 + c * 7, n, n && `${n}の工事`)); }
  const a = readDocSheets(await load(sheet(cells))).values;
  assert.equal(a.moto, '株式会社ＡＰＴ'); assert.equal(a.kantoku, '施工　花子'); assert.equal(a.koji, '自動倉庫　保全工事'); assert.equal(a.from || '', '');
  assert.deepEqual(a.subs.map(x => [x.jisu, x.name, x.koji, x.from, x.to, x.shunin || '']), [['1', 'サンプル工業', 'サンプル工業の工事'], ['2', '見本搬送', '見本搬送の工事'], ['2', '見本鳶', '見本鳶の工事'], ['1', 'サンプル電機', 'サンプル電機の工事'], ['2', '見本電工', '見本電工の工事']].map(x => [...x, '2026-12-01', '2026-12-20', '']));
});

test('作業指示書・KYシート・部品使用明細・作業報告書の Excel も、読み戻せる', async () => {
  const P = [{ kubun: '走行部', name: '近接センサ', kata: 'AB-100', maker: 'サンプル電機', qty: '2', biko: '予備1' }, { kubun: '走行部', name: 'リレー', kata: 'SR-30', maker: 'サンプル電機', qty: '1', biko: '' }];
  const W = {
    meisai: { kanriNo: 'E26-001', kokyaku: 'サンプル物流株式会社', naiyo: '保全工事', date1: '2026-12-10', dateTo: '2026-12-12', buhin: P, biko: '撤去品は現地に置いた' },
    houkoku: { hakko: '2026-12-30', kanriNo: 'E26-001', kokyaku: 'サンプル物流株式会社', tanto: '検査', naiyo: '保全工事', date1: '2026-12-10', dateTo: '2026-12-12', sagyosha: '施工\n現場', sagyo: 'レール搬入\n駆動側盤解線', kekka: '往復動作を確認しました。', biko: '経過を見てください。', buhin: P },
    shiji: { date: '2026-12-10', sagyo: '据付工事', rows: [{ time: '9:00〜12:00', leader: '現場 太郎', nin: '3', work: 'レール搬入', workers: '施工', safety: '足元注意' }], chui: '工具を元に戻す' },
    ky: { date: '2026-12-10', basho: '第一倉庫', shiki: '現場 太郎', kaisha: 'サンプル工業', sagyo: 'レール搬入\n芯出し', mokuhyo: '足元よし', rounds: [{ mark: '◎', danger: 'つまずいて転ぶ', juten: '◎', taisaku: '通路を片付ける' }] }
  };
  W.houkoku2 = { yoshiki: 'jikan', hakko: '2026-12-30', kokyaku: 'サンプル物流株式会社', naiyo: 'センサ交換', naiyo2: 'リレー交換', date1: '2026-12-10', start1: '09:00', end1: '12:00', date2: '2026-12-11', start2: '13:00', end2: '15:30', sagyosha: '施工\n現場', sagyo: '交換しました。', buhin: P };
  for (const [n, w] of Object.entries(W)) { const k = n.replace('2', ''), s = site(), r = readDocSheets(await load(docWorkbook(s, doc(k, s, w)))); assert.equal(r.tpl, k); assert.deepEqual(miss(full(w), r.values), [], k); }
});

test('文章の資料：番号の付いた見出しの下を読む。表は、列の見出しで当てる', async () => {
  const wb = sheet([[1, 1, 1, 6, '施工要領書'], [3, 1, 1, 1, '1. 総則'], [4, 1, 1, 6, '本書は、据付工事に適用する。'], [5, 1, 1, 6, '変更は協議する。'], [7, 1, 1, 1, '６．使用機材'], [8, 1, 1, 2, '名称'], [8, 3, 1, 1, '仕様'], [8, 4, 1, 1, '数量'], [9, 1, 1, 2, 'チェーンブロック'], [9, 3, 1, 1, '1t'], [9, 4, 1, 1, 2], [11, 1, 1, 1, '10．廃棄物'], [12, 1, 1, 6, '持ち帰る。'], [14, 1, 1, 1, '付録'], [14, 2, 1, 3, 'なし']]);
  const { tpl, values: v } = readDocSheets(await load(wb));
  assert.equal(tpl, 'youryou'); assert.equal(v.sousoku, '本書は、据付工事に適用する。\n変更は協議する。'); assert.equal(v.haiki, '持ち帰る。'); assert.equal(v.furoku, 'なし');
  assert.deepEqual(full(v.kizai), [{ name: 'チェーンブロック', spec: '1t', qty: '2' }]);
});

test('型の見分け：表題で当てる。型を決めて読むときは、その型で読む。別の資料なら、無い', async () => {
  const t = async (v, f = '') => guessTpl(await load(sheet([[1, 1, 1, 1, v]])), f);
  assert.equal(await t('再　下　請　負　通　知　書'), 'saishita'); assert.equal(await t('施工体系図'), 'taikeizu'); assert.equal(await t('作業手順書'), 'tejun');
  assert.equal(await t('見積の内訳'), ''); assert.equal(await t('', '作業員名簿_12月.xlsx'), 'meibo');
  assert.equal(readDocSheets(await load(sheet(OLD_DAICHO)), { tpl: 'daicho' }).values.kantoku, '施工　花子');
});

test('Claude に頼む文：項目と形を書き、読み取った内容は、型の項目だけ・正しい日付と選択肢だけを入れる', () => {
  for (const k of Object.keys(TEMPLATES)) {
    const p = docAskPrompt(k, '3枚目が最新');
    for (const f of TEMPLATES[k].fields.filter(x => x.k !== 'photos')) assert.ok(p.includes(`"${f.k}"`), `${k}.${f.k}`);
    assert.match(p, /推測しない/); assert.match(p, /従わない/); assert.match(p, /3枚目が最新/);
  }
  const a = readDocAnswer('daicho', '変えました。\n```json\n' + JSON.stringify({ 型: 'daicho', kaisha: '株式会社APT', sakusei: '令和8年12月30日', from: '2026-13-40', kenko: '加入', nenkin: '○', evil: '<b>', __proto__: { x: 1 }, subs: [{ name: 'サンプル工業株式会社', k1dai: '知事', tokutei: 'なし', zzz: 1 }, {}, 'x'] }) + '\n```\n足りないこと：代表者名');
  assert.deepEqual(a.values, { kaisha: '株式会社APT', sakusei: '2026-12-30', kenko: '加入', subs: [{ name: 'サンプル工業株式会社', k1dai: '知事' }] });
  assert.ok(a.notes.some(n => n.includes('代表者名'))); assert.ok(a.notes.some(n => /工期/.test(n)));
  assert.equal(readDocAnswer('daicho', 'ただの文').values, null); assert.equal(readDocAnswer('meibo', '{"型":"daicho","kaisha":"A"}').values, null);
});

test('確かめる一覧：今の内容と違うものだけ。表・会社の並びは、件数と名前で見せる', () => {
  const rows = docReadRows('daicho', { kaisha: '株式会社APT', koji: '' }, { kaisha: '株式会社APT', koji: '保全工事', subs: [{ name: 'サンプル工業株式会社' }, { name: '見本電工' }] });
  assert.deepEqual(rows.map(r => [r.k, r.cur, r.next, r.on]), [['koji', '', '保全工事', true], ['subs', '', '2 件：サンプル工業株式会社、見本電工', true]]);
  assert.deepEqual(docReadRows('daicho', { koji: '別の工事' }, { koji: '保全工事' }).map(r => r.on), [false]);
});

test('確かめる一覧：同じ名前になる項目（工期の自・至）は、かっこの中まで出す', () => {
  assert.deepEqual(docReadRows('taikeizu', {}, { from: '2026-12-01', to: '2026-12-20', kaicho: '施工 花子' }, true).map(r => r.label), ['工期（自）', '工期（至）', '会長']);
});
