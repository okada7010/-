import test from 'node:test';
import assert from 'node:assert/strict';
import { readInbox, inboxPrompt, inboxTasks, addKeika, addTodos } from '../src/core/inbox.js';
import { newSite, normalizeSite } from '../src/core/model.js';
import { infoHtml } from '../src/core/report.js';

const NOW = '2026-12-28';

test('取り込み（メール・Teams）：Claude の答え（■ 項目名：内容）を読む', () => {
  const r = readInbox(`了解しました。まとめます。
\`\`\`
■ 客先名称：サンプル物流株式会社
■ **現場名**：第一物流センター
■ 工事名称：2号機 制御盤更新工事
■ 工期（開始）：2027/01/12
■ 工期（終了）：2027年1月15日
■ 客先担当：設備 次郎 様
■ 客先連絡先：00-0000-0000
■ メーカー：不明
■ 工事概要：
・既設制御盤の撤去

・新設制御盤の据付、配線
■ 設備概要：
名称／数量／号機／備考
スタッカークレーン／1台／2号機／
■ 工程：
作業内容／開始日／終了日／担当
既設盤の撤去／2027/01/12／2027/01/12／サンプル電機
試運転／2027/01/15
■ 確認すること：
・搬入時間が、メールでは 9 時、Teams では 10 時
■ 出どころ：
・2026/12/24　設備 次郎　制御盤更新の件
\`\`\`
ほかに必要な点はありますか。`, NOW);
  assert.deepEqual(r.found, {
    kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '2号機 制御盤更新工事', from: '2027-01-12', to: '2027-01-15',
    kyakuTanto: '設備 次郎 様', kyakuTel: '00-0000-0000', gaiyo: '・既設制御盤の撤去\n・新設制御盤の据付、配線'
  });
  assert.deepEqual(r.equip, [{ name: 'スタッカークレーン', qty: '1台', goki: '2号機', memo: '' }]);
  assert.deepEqual(r.tasks, [
    { name: '既設盤の撤去', sd: '2027-01-12', ed: '2027-01-12', tanto: 'サンプル電機' },
    { name: '試運転', sd: '2027-01-15', ed: '2027-01-15', tanto: '' }]);
  assert.deepEqual(r.checks, ['搬入時間が、メールでは 9 時、Teams では 10 時']);
  assert.deepEqual(r.sources, ['2026/12/24　設備 次郎　制御盤更新の件']);
});

test('取り込み：ふつうのメールの「項目：内容」も読む。見出し・署名は、現場情報にしない', () => {
  const r = readInbox(`差出人: 設備 次郎 <a@example.com>
送信日時: 2026年12月24日 10:15
宛先: 現場 太郎
件名: RE: 年始の工事について

お世話になっております。下記のとおりお願いします。

工事名：コンベヤ増設工事
工事場所　：　千葉県見本市1-2-3
【工期】1/12（火）～15（金）
工事概要：
・コンベヤの据付
・試運転調整

以上、よろしくお願いいたします。
--------------------
サンプル物流株式会社
担当：設備 次郎
住所：東京都見本区9-9-9
TEL：00-1111-2222`, NOW);
  assert.deepEqual(r.found, { koji: 'コンベヤ増設工事', jusho: '千葉県見本市1-2-3', from: '2027-01-12', to: '2027-01-15', gaiyo: '・コンベヤの据付\n・試運転調整' });
});

test('取り込み：工期の書き方いろいろ', () => {
  const k = t => { const { from, to } = readInbox(t, NOW).found; return [from, to]; };
  assert.deepEqual(k('工期：2026/12/28〜2027/1/5'), ['2026-12-28', '2027-01-05']);
  assert.deepEqual(k('工期：12月28日から1月5日まで'), ['2026-12-28', '2027-01-05']);
  assert.deepEqual(k('工期：2026-12-26'), ['2026-12-26', undefined]);
  assert.deepEqual(k('作業日：1/12 9:00-17:00'), ['2027-01-12', undefined]);
});

test('取り込み：同じ項目に違う内容があれば、上のものを使って知らせる。読めない日付も知らせる', () => {
  const r = readInbox('工事名称：A工事\n工事名称：B工事\n工事名称：A工事\n■ 工期（開始）：未定', NOW);
  assert.equal(r.found.koji, 'A工事'); assert.equal(r.found.from, undefined);
  assert.equal(r.notes.length, 2); assert.match(r.notes[0], /工事名称.*B工事/); assert.match(r.notes[1], /工期（開始）.*未定/);
});

test('取り込み：引用（>）の中も読む。項目の無い文・空は、何も見つからない', () => {
  assert.equal(readInbox('> 工事名：C工事', NOW).found.koji, 'C工事');
  for (const t of ['', null, 'お疲れさまです。明日は 9:00 集合です。\nhttps://example.com/a:b']) {
    const r = readInbox(t, NOW); assert.deepEqual([r.found, r.equip, r.tasks], [{}, [], []]);
  }
});

test('取り込み：工程を、新しい工程表（1日刻み）にする', () => {
  const s = inboxTasks([{ name: '撤去', sd: '2027-01-12', ed: '2027-01-13', tanto: 'サンプル電機' }, { name: '試運転', sd: '', ed: '', tanto: '' }]);
  assert.equal(s.unit, 'day'); assert.equal(s.tasks.length, 2);
  assert.deepEqual([s.tasks[0].name, s.tasks[0].sd, s.tasks[0].ed, s.tasks[0].tanto], ['撤去', '2027-01-12', '2027-01-13', 'サンプル電機']);
});

test('Claude への頼み方：探す言葉・期間・決まりが入り、その形のまま読める', () => {
  const p = inboxPrompt({ words: 'サンプル物流 コンベヤ', from: '2026-12-01' });
  for (const w of ['サンプル物流 コンベヤ', '2026年12月01日', 'Outlook', 'Teams', '推測', '送信', 'パスワード', '■ 客先名称：', '■ 工程：', '■ 出どころ：']) assert.ok(p.includes(w), w);
  for (const w of ['Box', '工事仕様書', '契約書', 'つながっていない', 'SharePoint', '予定表', 'Google ドライブ', '添付', 'インターネット', '■ 経過：', '■ やること：']) assert.ok(p.includes(w), w);
  assert.match(p, /探す期間.*資料は期間で絞らない/);   // 資料は、古い仕様書・図面もあるので、期間で絞らない
  const r = readInbox(p, NOW);                         // 頼む文をそのまま貼っても、書き方の説明を値にしない
  assert.deepEqual([r.found, r.equip, r.tasks, r.keika, r.todos], [{}, [], [], [], []]);
  assert.ok(!inboxPrompt({ words: 'x', from: '' }).includes('以降'));
});

test('取り込み：経過（日付／内容／出どころ）と、やること（内容／期限／担当）を読む', () => {
  const r = readInbox(`■ 経過：
日付／内容／出どころ
2026/11/05／見積依頼を受けた。据付／試運転まで／メール　設備 次郎
・2026/11/20／現地調査
2026年10月ごろ／引き合い／Box　現場カルテ.xlsx
■ やること：
内容／期限／担当
搬入経路の確認／1/8／施工 花子
入場者名簿を出す／年内／
■ 備考：`, NOW);
  assert.deepEqual(r.keika, [
    { date: '2026-11-05', text: '見積依頼を受けた。据付／試運転まで', src: 'メール　設備 次郎' },
    { date: '2026-11-20', text: '現地調査', src: '' },
    { date: '', text: '2026年10月ごろ　引き合い', src: 'Box　現場カルテ.xlsx' }]);
  assert.deepEqual(r.todos, [{ content: '搬入経路の確認', due: '2027-01-08', tanto: '施工 花子', memo: '' }, { content: '入場者名簿を出す', due: '', tanto: '', memo: '期限：年内' }]);
  // 印の無い文の「経過：」「やること：」は、読まない
  const f = readInbox('経過：順調です\nやること：なし', NOW); assert.deepEqual([f.keika, f.todos], [[], []]);
});

test('取り込み：経過・やることは、いまあるものを残して足す。同じものは、2回入れない', () => {
  const site = newSite();
  const k = [{ date: '2026-11-20', text: '現地調査', src: 'メール' }, { date: '', text: '引き合い', src: '' }, { date: '2026-11-05', text: '見積依頼', src: '' }];
  assert.equal(addKeika(site, k), 3); assert.deepEqual(site.info.keika.map(x => x.text), ['引き合い', '見積依頼', '現地調査']);
  assert.equal(addKeika(site, [...k, { date: '2026-11-10', text: '打合せ', src: '' }]), 1); assert.deepEqual(site.info.keika.map(x => x.text), ['引き合い', '見積依頼', '打合せ', '現地調査']);
  const t = [{ content: '搬入経路の確認', due: '2027-01-08', tanto: '施工 花子', memo: '' }];
  assert.equal(addTodos(site, t), 1); assert.equal(addTodos(site, t), 0);
  assert.deepEqual([site.todos.length, site.todos[0].no, site.todos[0].status, site.todos[0].due], [1, 1, '未着手', '2027-01-08']);
});

test('経過：古いファイル・形の違うものを開いても落ちない。印刷には、あるときだけ出る', () => {
  assert.deepEqual(newSite().info.keika, []);
  assert.deepEqual(normalizeSite({ info: { keika: [null, 'x', { date: '2026-11-05', text: 5 }] } }).info.keika, [{ date: '2026-11-05', text: '5', src: '' }]);
  const s = newSite(); assert.ok(!infoHtml(s).includes('これまでの経過'));
  s.info.keika = [{ date: '2026-11-05', text: '<b>見積</b>', src: 'メール' }];
  const h = infoHtml(s); assert.ok(h.includes('これまでの経過') && h.includes('2026年11月05日') && h.includes('&lt;b&gt;見積') && !h.includes('<b>見積'));
});
