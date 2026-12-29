import test from 'node:test';
import assert from 'node:assert/strict';
import { readZac, zacText, zacFound, zacOf, linkZac, unlinkZac, refreshZac, searchZac, zacPrompt, zacUrl, zacRows, zacMore, addZac, dropZac, setZacUrl, cleanZac, zacUrls, caseUrl, zacTalk } from '../src/core/zac.js';
import { zacPage, textRows } from '../src/core/zac_page.js';
import { INFO_FIELDS, newSite, normalizeSite } from '../src/core/model.js';
import { readInbox } from '../src/core/inbox.js';
import { labelPairs, parseCSV } from '../src/core/table.js';
import { siteFromTemplate } from '../src/core/copy_site.js';

// ZAC の案件 CSV と同じ見出しの並び（一部）。中身は架空
const HEAD = 'JOBNo.,旧JOBNo.,案件名,営業担当者,契約先名,契約先名(仮登録),エンドユーザー名,エンドユーザー名(仮登録),集計区分,進捗,受注予定日,受注日,売上予定日,完了予定日,売上計上(予定実績)額,粗利(予定実績)額,案件内容,メモ';
const CSV = `${HEAD}
9000001,AB0000001,サンプル物流_第一物流センター_自動倉庫_走行ﾚｰﾙ交換工事,営業 四郎,サンプル商事,,ｻﾝﾌﾟﾙ物流,,保全工事,受承,2026/12/1,2026/12/8,2027/1/29,2027/2/28,1234567,234567,"走行レール交換
車輪交換",社外秘のメモ
9000002,,コンベヤ年間保守,営業 四郎,見本,,見本,,保全工事,引承,2027/1/15,,2027/3/31,2027/4/30,7654321,1,見積 100万円で提出,
9000003,,見本_第二倉庫_ソータ改造,営業 五郎,,,,見本運輸,保全工事,引未,2027/2/1,,2027/5/31,2027/6/30,1,1,,`;
const list = () => readZac(parseCSV(CSV));

test('ZAC の案件一覧：要る列だけを読み、金額とメモは持たない', () => {
  const l = list();
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { no: '9000001', name: 'サンプル物流_第一物流センター_自動倉庫_走行レール交換工事', user: 'サンプル物流', kyaku: 'サンプル商事', tanto: '営業 四郎', stage: '受承', juchuY: '2026-12-01', juchu: '2026-12-08', uriageY: '2027-01-29', kanryoY: '2027-02-28', naiyo: '走行レール交換\n車輪交換' });
  assert.ok(!/1234567|234567|社外秘|AB0000001/.test(JSON.stringify(l)));
  assert.equal(l[1].naiyo, '', '金額・見積のことが書いてある案件内容は、読まない');
  assert.equal(l[2].user, '見本運輸', 'エンドユーザー名が空なら、仮登録の名前');
});

test('ZAC の案件一覧：見出しの前に行があっても、数・日付のセルでも読む。違う表は null、同じ番号は1つにする', () => {
  const l = readZac([['案件一覧'], [], ['JOBNo', '案件名', '受注日'], [9000001, '工事A', 46364], ['9000001', '工事A', ''], ['', '合計', '']]);
  assert.deepEqual([l.length, l[0].no, l[0].juchu], [1, '9000001', '2026-12-08']);
  assert.equal(readZac([['作業', '開始'], ['a', 'b']]), null);
  assert.deepEqual(readZac([['JOBNo.', '案件名']]), []);
});

test('ZAC の案件一覧：貼り付けた文（CSV・表のコピー・Claude の答え）を読む', () => {
  assert.equal(readZac(zacText(`見つかりました。\n\`\`\`csv\n${CSV}\n\`\`\`\n以上です。`)).length, 3);
  assert.equal(readZac(zacText('JOBNo.\t案件名\n9000001\t工事, A')).at(0).name, '工事, A');
  assert.equal(readZac(zacText('わかりました')), null);
});

test('ZAC の案件：現場情報に入れる項目。案件名は、社内の決まり（_ 区切り）のときだけ分ける', () => {
  const [a, b, c] = list();
  assert.deepEqual(zacFound(a), { jobNo: '9000001', kyaku: 'サンプル物流', genba: '第一物流センター', koji: '自動倉庫　走行レール交換工事', gaiyo: '走行レール交換\n車輪交換' });
  assert.deepEqual(zacFound(b), { jobNo: '9000002', kyaku: '見本', koji: 'コンベヤ年間保守' });
  assert.deepEqual(zacFound(c), { jobNo: '9000003', kyaku: '見本運輸', genba: '第二倉庫', koji: 'ソータ改造' });
});

test('ZAC の案件：紐づけ、はずす、番号を書き換えたら古い内容は出さない', () => {
  const s = newSite(), [a] = list();
  assert.equal(zacOf(s), null);
  linkZac(s, a, '2026-12-29');
  assert.equal(s.info.jobNo, '9000001'); assert.equal(zacOf(s).at, '2026-12-29');
  const back = normalizeSite(JSON.parse(JSON.stringify(s))); assert.equal(zacOf(back).stage, '受承');
  assert.ok(zacRows(back).some(([k, v]) => k === '進捗' && v === '受注'));
  assert.ok(zacRows(back).some(([k, v]) => k === '受注日' && v === '2026年12月08日'));
  s.info.jobNo = '9000002'; assert.equal(zacOf(s), null);
  s.info.jobNo = ' ９０００００１ '; assert.equal(zacOf(s).no, '9000001');
  unlinkZac(s); assert.equal(s.info.jobNo, ''); assert.equal(s.zac, undefined);
  assert.equal(normalizeSite({ zac: 'x' }).zac, undefined);
  assert.equal(normalizeSite({ info: { jobNo: '1' }, zac: { no: '1', stage: { a: 1 } } }).zac.stage, '');
});

test('ZAC の案件：一覧を読み直すと、紐づいた現場の内容だけが新しくなり、変わった所が分かる。現場情報は変えない', () => {
  const [a, b] = list(), s1 = newSite(), s2 = newSite(), s3 = newSite(), s4 = newSite();
  linkZac(s1, a, '2026-12-01'); s1.info.koji = '手で直した名前'; linkZac(s2, b, '2026-12-01'); s4.info.jobNo = '9000003';
  const now = list(); now[0].stage = '売確'; now[0].uriageY = '2027-02-10';
  const r = refreshZac([s1, s2, s3, s4], now, '2026-12-29');
  assert.deepEqual(r.map(x => [x.site.id, x.diffs.map(d => [d.label, d.from, d.to])]), [
    [s1.id, [['進捗', '受注', '売上確定'], ['売上予定日', '2027年01月29日', '2027年02月10日']]], [s2.id, []], [s4.id, []]]);
  assert.equal(s1.info.koji, '手で直した名前'); assert.equal(zacOf(s1).at, '2026-12-29'); assert.equal(zacOf(s4).stage, '引未'); assert.equal(s3.zac, undefined);
});

test('ZAC の案件：言葉で探す（全角半角・空白で区切った全部の言葉）。新しい番号が上', () => {
  const l = list();
  assert.deepEqual(searchZac(l, '').map(p => p.no), ['9000003', '9000002', '9000001']);
  assert.deepEqual(searchZac(l, 'ｻﾝﾌﾟﾙ レール').map(p => p.no), ['9000001']);
  assert.deepEqual(searchZac(l, '株式会社見本').map(p => p.no), ['9000003', '9000002']);
  assert.deepEqual(searchZac(l, '９００００02').map(p => p.no), ['9000002']);
  assert.deepEqual(searchZac(l, '無い言葉'), []);
});

test('ZAC の案件：Claude に頼む文は、見るだけにして、読める形で返してもらう', () => {
  const p = zacPrompt({ words: 'サンプル物流', url: 'https://zac.example.com/x' });
  assert.ok(p.includes('サンプル物流') && p.includes('https://zac.example.com/x'));
  assert.ok(/ログインは、?私が/.test(p) && /パスワード/.test(p) && /登録・変更・申請・承認/.test(p) && /金額/.test(p));
  const head = p.split('\n').find(l => l.startsWith('JOBNo.,')); assert.deepEqual(readZac(parseCSV(head)), []);
  assert.equal(head.split(',').length, 11);
});

test('ZAC の場所：https だけを使う', () => {
  assert.equal(zacUrl(' https://zac.example.com/a '), 'https://zac.example.com/a');
  for (const v of ['javascript:alert(1)', 'zac', '', null, 'https://u:p@zac.example.com/']) assert.equal(zacUrl(v), '', String(v));
});

test('現場情報の JOBNo.：案件No（管理No）とは別の欄に入る。ひな型にするときは引き継がない', () => {
  assert.equal(INFO_FIELDS.find(f => f.k === 'jobNo').group, '基本');
  assert.deepEqual(labelPairs([['JOBNo.', '9000001'], ['管理No', 'E26-001']], INFO_FIELDS), { jobNo: '9000001', ankenNo: 'E26-001' });
  assert.deepEqual(readInbox('■ JOBNo.（ZAC）：9000001\n■ 案件No：E26-001').found, { jobNo: '9000001', ankenNo: 'E26-001' });
  const s = newSite(); linkZac(s, list()[0]); const n = siteFromTemplate(s, {}); assert.equal(n.info.jobNo, ''); assert.equal(n.zac, undefined);
});

// ── 画面から読む（Ver1.52）。画面の形は架空
test('ZAC の画面：一覧の画面。並べ替えの印が付いた見出しと、一覧の外の表は、じゃまにならない', () => {
  const r = zacPage([['案件検索'], ['JOBNo./案件名', ''], ['検索', 'クリア'], ['', 'JOBNo.▼', '案件名▲', 'エンドユーザー', '進捗', '売上金額'],
    ['', '9000001', '見本_第二倉庫_ソータ_改造', '見本', '受注', '1,234,567'], ['', '9000002', '点検', '見本', '引合承認済', '1'], ['', '合計', '', '', '', '2'], ['1 / 3 ページ']]);
  assert.deepEqual(r.list.map(p => [p.no, p.name, p.user, p.stage]), [['9000001', '見本_第二倉庫_ソータ_改造', '見本', '受承'], ['9000002', '点検', '見本', '引承']]);
  assert.ok(!/1234567|1,234/.test(JSON.stringify(r)));
});

test('ZAC の画面：案件の画面。見出しの右・下・「見出し：値」のどれでも読む。空の欄に、となりの見出しを入れない', () => {
  const want = { no: '9000001', name: 'サンプル物流_第一物流センター_自動倉庫_点検', user: 'サンプル物流', kyaku: 'サンプル商事', tanto: '営業 四郎', stage: '受承', juchuY: '2026-12-01', juchu: '', uriageY: '2027-01-29' };
  const side = [['案件基本'], ['JOB No.', '9000001', '旧JOBNo.', '1234'], ['案件名 必須', 'ｻﾝﾌﾟﾙ物流_第一物流センター_自動倉庫_点検'], ['クライアント（エンドユーザー）', 'サンプル物流', '得意先（代理店）', 'サンプル商事'], ['請求先', '見本商事'],
    ['営業担当者', '営業 四郎', '進捗', '受注承認済'], ['受注予定日', '2026/12/01', '受注日', '', '売上予定日', '2027/01/29(金)'], ['受注金額', '1,234,567']];
  const pick = l => Object.fromEntries(Object.keys(want).map(k => [k, l[0][k]]));
  assert.deepEqual(pick(zacPage(side).list), want);
  assert.deepEqual(pick(zacPage(side.flat().map(x => [x])).list), want, '1つずつの行');
  assert.deepEqual(pick(zacPage([['JOB No.：9000001'], ['案件名：サンプル物流_第一物流センター_自動倉庫_点検'], ['エンドユーザー: サンプル物流'], ['得意先：サンプル商事'], ['営業担当：営業 四郎'], ['進捗：受注'], ['受注予定日：2026/12/1'], ['受注日：'], ['売上予定日：2027/1/29']]).list), want);
  assert.deepEqual(pick(zacPage([['JOBNo.', '案件名', '進捗'], ['9000001', want.name, '受承'], ['エンドユーザー', '得意先', '営業担当者'], ['サンプル物流', 'サンプル商事', '営業 四郎'], ['受注予定日', '受注日', '売上予定日'], ['2026/12/1', '', '2027/1/29']]).list), want, '見出しの下に値');
  assert.ok(!/1,234|見本商事/.test(JSON.stringify(zacPage(side))));
});

test('ZAC の画面：読めないときは、見つかった見出しだけを知らせる（値は出さない）', () => {
  assert.deepEqual(zacPage([['案件名', 'ひみつの工事'], ['進捗', '受注']]), { list: null, labels: ['案件名', '進捗'] });
  assert.deepEqual(zacPage([['日報'], ['作業']]), { list: null, labels: [] });
  assert.equal(zacPage([['JOBNo.', '案件名'], ['検索', '']]).list, null, '検索の欄だけの画面は、案件ではない');
});

test('ZAC の画面：文字だけの貼り付け（タブ・改行）', () => {
  assert.equal(zacPage(textRows('案件基本\r\nJOBNo.\t9000001\r\n案件名\t見本の工事\r\n')).list[0].name, '見本の工事');
});

test('ZAC の案件：無い列は、前に読んだ内容を消さない。リンクは、読み直しても残る', () => {
  const s = newSite(); linkZac(s, { ...list()[0], url: 'https://zac.example.com/a/1' }, '2026-12-01');
  const [r] = refreshZac([s], readZac([['JOBNo.', '案件名', '進捗'], ['9000001', '新しい名前', '売確']]), '2026-12-29');
  assert.deepEqual(r.diffs.map(d => d.label), ['案件名', '進捗']);
  assert.deepEqual([zacOf(s).user, zacOf(s).url, zacOf(s).at], ['サンプル物流', 'https://zac.example.com/a/1', '2026-12-29']);
  linkZac(s, list()[1]); assert.equal(zacOf(s).url, '', '別の案件に替えたら、リンクは引き継がない');
});

test('ZAC の案件：1つの現場に、案件を足せる。読み直しは足した案件にも効く。主の案件をはずすと、次の案件が主になる', () => {
  const [a, b, c] = list(), s = newSite();
  addZac(s, a, '2026-12-01'); assert.equal(s.info.jobNo, '9000001', '最初の1つは、主の案件になる');
  addZac(s, b, '2026-12-01'); addZac(s, c, '2026-12-01'); addZac(s, { ...b, name: '直した名前' }, '2026-12-02'); addZac(s, a, '2026-12-02');
  assert.deepEqual([s.info.jobNo, zacMore(s).map(z => [z.no, z.name])], ['9000001', [['9000002', '直した名前'], ['9000003', '見本_第二倉庫_ソータ改造']]]);
  const back = normalizeSite(JSON.parse(JSON.stringify(s))); assert.deepEqual(zacMore(back).map(z => z.no), ['9000002', '9000003']);
  const now = list(); now[1].stage = '受承'; now[1].name = '直した名前';
  assert.deepEqual(refreshZac([s], now, '2026-12-29')[0].diffs, [{ label: '9000002 の進捗', from: '引合（承認済）', to: '受注' }]);
  linkZac(s, c); assert.deepEqual([s.info.jobNo, zacMore(s).map(z => z.no)], ['9000003', ['9000002']], '足した案件を主にしたら、二重に持たない');
  dropZac(s, '9000002'); assert.deepEqual(zacMore(s), []);
  addZac(s, b); unlinkZac(s); assert.deepEqual([s.info.jobNo, zacOf(s).name, zacMore(s)], ['9000002', 'コンベヤ年間保守', []]);
  unlinkZac(s); assert.deepEqual([s.info.jobNo, s.zac, s.zacMore], ['', undefined, undefined]);
  assert.equal(normalizeSite({ zacMore: 'x' }).zacMore, undefined);
  addZac(s, a); addZac(s, b); assert.equal(siteFromTemplate(s, {}).zacMore, undefined);
});

test('ZAC の案件：リンクを張る。https だけ。番号だけの現場にも張れる。空にすると外れる', () => {
  const s = newSite(); s.info.jobNo = '9000001';
  assert.equal(setZacUrl(s, '9000001', 'javascript:alert(1)'), false); assert.equal(s.zac, undefined);
  assert.equal(setZacUrl(s, '9000001', ' https://zac.example.com/a?id=1 '), true);
  assert.deepEqual([zacOf(s).url, zacRows(s), zacOf(s).at], ['https://zac.example.com/a?id=1', [], '']);
  addZac(s, list()[1]); setZacUrl(s, '9000002', 'https://zac.example.com/b'); assert.equal(zacMore(s)[0].url, 'https://zac.example.com/b');
  setZacUrl(s, '9000002', ''); assert.equal(zacMore(s)[0].url, '');
  assert.equal(normalizeSite({ info: { jobNo: '1' }, zac: { no: '1', url: 'javascript:alert(1)' } }).zac.url, '');
});

test('ZAC の案件：ボタンから届いた内容は、決まった項目だけにする', () => {
  assert.deepEqual(cleanZac([{ no: ' 9000001 ', name: '工事', stage: '受注', juchu: '2026/12/8', kin: '100', url: 'ftp://x.example.com', naiyo: '見積 100万円' }, { no: '' }, null, 'x', { no: { a: 1 } }]),
    [{ no: '9000001', name: '工事', stage: '受承', juchu: '2026-12-08', url: '', naiyo: '' }]);
  assert.deepEqual(cleanZac('x'), []);
});

// 案件の画面の上の見出し：「進捗の印」「番号 案件名」「営業担当者 社員番号 名前 売上予定日 …」。JOBNo. という見出しは無い
const HEADING = ['受承', '9000001 サンプル物流第一工場 保全工事＋更新'], SUBLINE = '営業担当者 1007 営業 四郎 売上予定日 2027/01/31 売上金額 12,345,678 与信残高 9,876,543';
test('ZAC の画面：案件の画面の、上の見出しから読む（どのタブでも。金額は読まない）', () => {
  const rest = [['案件基本'], ['利益計画'], ['売上項目', '売上進捗', '売上予定日', '売上区分'], ['001 保全工事', '未計上', '2027/03/31', '001 その他'], ['2026年12月', '4,314,190']];
  const want = { no: '9000001', name: 'サンプル物流第一工場 保全工事＋更新', stage: '受承', tanto: '営業 四郎', uriageY: '2027-01-31' };
  const forms = {
    '見出しが1つずつ': [[HEADING[0]], [HEADING[1]], ['営業担当者', '1007 営業 四郎', '売上予定日', '2027/01/31', '売上金額', '12,345,678']],
    '番号と名前が別': [[HEADING[0], '9000001', 'サンプル物流第一工場 保全工事＋更新'], ['営業担当者', '1007 営業 四郎', '売上予定日', '2027/01/31']],
    '文字だけ': [[HEADING[0]], [HEADING[1]], [SUBLINE]],
    '全部1行': [[HEADING.join(' '), SUBLINE]]
  };
  for (const [k, rows] of Object.entries(forms)) assert.deepEqual(zacPage([['進捗'], ...rows, ...rest]).list, [want], k);
  assert.ok(!/12,345|9,876|4,314/.test(JSON.stringify(zacPage([...forms['文字だけ'], ...rest]))));
});

test('ZAC の画面：案件基本のタブでは、上の見出しに、下の項目を足して読む', () => {
  const [p] = zacPage([[HEADING[0]], [HEADING[1]], [SUBLINE], ['エンドユーザー', 'サンプル物流'], ['得意先', ''], ['受注予定日', '2026/12/01']]).list;
  assert.deepEqual([p.no, p.user, p.juchuY, p.tanto, 'kyaku' in p], ['9000001', 'サンプル物流', '2026-12-01', '営業 四郎', false], '空の欄は持たない（前に読んだ内容を消さない）');
});

test('ZAC の画面：上の見出しに見えるものが2つある画面は、案件1つとして読まない', () => {
  assert.equal(zacPage([['受承'], ['9000001 見本の工事'], ['営業担当者 1007 営業 四郎'], ['受承'], ['9000002 見本の点検'], ['営業担当者 1007 営業 四郎']]).list, null);
  assert.equal(zacPage([['1234567 電話'], ['予定表']]).list, null, '営業担当者が無い');
  assert.equal(zacPage([['番号／案件名', '営業担当者'], ['9000001 見本の工事', '営業 四郎', '受承'], ['9000002 見本の点検', '営業 五郎', '受承']]).list, null, '見出しの分からない一覧');
});

test('ZAC の案件：「…工場 工事名」の案件名は、現場名と工事名称に分ける', () => {
  const f = name => { const x = zacFound({ no: '1', name }); return [x.genba, x.koji]; };
  assert.deepEqual(f('サンプル物流第一工場 保全工事＋更新'), ['サンプル物流第一工場', '保全工事＋更新']);
  assert.deepEqual(f('見本物流センター　コンベヤ 点検'), ['見本物流センター', 'コンベヤ 点検']);
  assert.deepEqual(f('自動倉庫 点検'), [undefined, '自動倉庫 点検']);
});

// Ver1.58：レビューの指摘
test('ZAC の案件：全角の JOBNo. でも、リンクが張れる。前の版で全角のまま残った番号も、開いたときに直る', () => {
  const s = newSite(); s.info.jobNo = '９０００００１';
  assert.equal(setZacUrl(s, '９０００００１', 'https://zac.example.com/a?id=1'), true);
  assert.equal(zacOf(s)?.url, 'https://zac.example.com/a?id=1');
  const old = normalizeSite({ info: { jobNo: '９０００００１' }, zac: { no: '９０００００１', url: 'https://zac.example.com/a?id=1' } });
  assert.equal(zacOf(old)?.url, 'https://zac.example.com/a?id=1');
  assert.equal(normalizeSite({ info: {}, zac: { no: ' ' } }).zac, undefined);
});

test('ZAC の案件：はじめて読んだ案件は、変わった所ではなく、はじめて読んだと分かる', () => {
  const s = newSite(); s.info.jobNo = '9000001';
  const [r] = refreshZac([s], list(), '2026-12-29'); assert.deepEqual([r.diffs, r.first], [[], ['9000001']]);
  assert.deepEqual(refreshZac([s], list(), '2026-12-30')[0].first, []);
});

test('ZAC の案件：倉庫・デポ・ビル・棟で終わる場所も、現場名に分ける。設備の「自動倉庫」は分けない', () => {
  const f = name => { const x = zacFound({ no: '1', name }); return [x.genba, x.koji]; };
  assert.deepEqual(f('見本第二倉庫 照明更新'), ['見本第二倉庫', '照明更新']);
  assert.deepEqual(f('見本デポ コンベヤ点検'), ['見本デポ', 'コンベヤ点検']);
  assert.deepEqual(f('見本ビル　昇降機 点検'), ['見本ビル', '昇降機 点検']);
  assert.deepEqual(f('見本物流Ａ棟 レール交換'), ['見本物流Ａ棟', 'レール交換']);
  assert.deepEqual(f('立体自動倉庫 点検'), [undefined, '立体自動倉庫 点検']); assert.deepEqual(f('立体倉庫 点検'), [undefined, '立体倉庫 点検']);
});

test('ZAC の画面：売上予定日が 2027-01-31・2027年1月31日 の形でも読む', () => {
  for (const d of ['2027/01/31', '2027-01-31', '2027年1月31日']) assert.equal(zacPage([['受承'], ['9000001 見本の工事'], ['営業担当者 1234 営業 四郎'], [`売上予定日 ${d}`]]).list?.[0].uriageY, '2027-01-31', d);
});

test('ZAC の URL：いろいろな貼り付け方でも、URL だけを取り出す', () => {
  const H = 'zac.example.com/sample/b/project/profit-plan/9319', U = 'https://' + H;
  for (const v of [U, ' ' + U + '　', H, 'http://' + H, '利益計画 | sample ' + U, '9000001 サンプル物流_点検\n' + U, '9000001 サンプル物流_点検 ' + U, `<${U}>`, `（${U}）`, `[利益計画](${U})`, `"${U}"`, '\u200b' + U, U + '。', 'ｈｔｔｐｓ：／／' + H,
    U + ' ' + U, 'view-source:' + U, 'https://zac.example.com/sample/Logon.aspx?ReturnUrl=%2fsample%2fb%2fproject%2fprofit-plan%2f9319']) assert.equal(zacUrl(v), U, v);
  // そのままで使える URL は、1文字も変えない
  for (const v of [U + '?a=(1)&b=c|d#x', 'https://zac.example.com/', U + '?back=https://zac.example.com/top']) assert.equal(zacUrl(v), v);
  for (const v of ['9000001', '9000001.5', 'あいう', 'file:///c:/a', 'a@example.com', 'ftp://zac.example.com/a', 'https://u:p@zac.example.com/a']) assert.equal(zacUrl(v), '', v);
  // 前の URL に続けて貼り付いたもの：2つと数える。ログインの画面の戻り先が、ほかのサイトなら使わない
  assert.deepEqual(zacUrls(U + 'https://zac.example.com/sample/b/project/juchu/77'), [U, 'https://zac.example.com/sample/b/project/juchu/77']);
  const evil = 'https://zac.example.com/sample/Logon.aspx?ReturnUrl=https%3a%2f%2fevil.example%2f'; assert.equal(zacUrl(evil), evil); assert.equal(zacUrl(evil.replace('https%3a', '')), evil.replace('https%3a', ''));
  const s = newSite(); assert.equal(setZacUrl(s, '9000001', '9000001 点検\n' + H), true); assert.equal(s.zac.url, U);
});

test('案件の番号の無い URL（検索の画面など）は、案件へのリンクにしない', () => {
  for (const v of ['https://zac.example.com/sample2/b/project/profit-plan/9319', 'https://zac.example.com/a?id=1', 'https://zac.example.com/x#/case/5']) assert.equal(caseUrl(v), v);
  for (const v of ['https://zac.example.com/sample2/b/project/project-search', 'https://zac.example.com/sample2/', 'x', '']) assert.equal(caseUrl(v), '', v);
});

test('Teams などの「番号 案件名」と URL の行から、案件を読む', () => {
  const U = 'https://zac.example.com/sample/b/project/profit-plan/';
  assert.deepEqual(zacTalk(`施工 花子\n9000001 サンプル物流_第一物流センター_点検(4月1日、2日) ${U}1\nとりあえず概算で。`), [{ no: '9000001', name: 'サンプル物流_第一物流センター_点検(4月1日、2日)', url: U + '1' }]);
  assert.deepEqual(zacTalk(`9000001 見本A\n${U}1\n\n9000002　見本B\r\n\r\n${U}2`).map(p => [p.no, p.name, p.url]), [['9000001', '見本A', U + '1'], ['9000002', '見本B', U + '2']]);
  for (const t of ['', '9000001 見本', U + '1', '2026 年の予定 ' + U + '1', `9000001 見本\n別の話\nつづき\n${U}1`]) assert.deepEqual(zacTalk(t), [], t);
});

test('拡張機能の「コピー」には、案件の画面の URL も付く', () => {
  const U = 'https://zac.example.com/sample/b/project/profit-plan/1', r = t => readZac(zacText(t));
  assert.deepEqual(r(`JOBNo.,案件名,案件のURL\n9000001,点検,${U}`), [{ no: '9000001', name: '点検', url: U }]);
  assert.deepEqual(r('JOBNo.,案件名,案件のURL\n9000001,点検,'), [{ no: '9000001', name: '点検' }]);
});
