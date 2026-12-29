import test from 'node:test';
import assert from 'node:assert/strict';
import { readZac, zacText, zacFound, zacOf, linkZac, unlinkZac, refreshZac, searchZac, zacPrompt, zacUrl, zacRows } from '../src/core/zac.js';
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
  for (const v of ['javascript:alert(1)', 'http://zac.example.com', 'zac', '', null, 'https://u:p@zac.example.com/']) assert.equal(zacUrl(v), '', String(v));
});

test('現場情報の JOBNo.：案件No（管理No）とは別の欄に入る。ひな型にするときは引き継がない', () => {
  assert.equal(INFO_FIELDS.find(f => f.k === 'jobNo').group, '基本');
  assert.deepEqual(labelPairs([['JOBNo.', '9000001'], ['管理No', 'E26-001']], INFO_FIELDS), { jobNo: '9000001', ankenNo: 'E26-001' });
  assert.deepEqual(readInbox('■ JOBNo.（ZAC）：9000001\n■ 案件No：E26-001').found, { jobNo: '9000001', ankenNo: 'E26-001' });
  const s = newSite(); linkZac(s, list()[0]); const n = siteFromTemplate(s, {}); assert.equal(n.info.jobNo, ''); assert.equal(n.zac, undefined);
});
