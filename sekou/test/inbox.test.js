import test from 'node:test';
import assert from 'node:assert/strict';
import { readInbox, inboxPrompt, inboxTasks } from '../src/core/inbox.js';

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
  const r = readInbox(p, NOW);                         // 頼む文をそのまま貼っても、書き方の説明を値にしない
  assert.deepEqual([r.found, r.equip, r.tasks], [{}, [], []]);
  assert.ok(!inboxPrompt({ words: 'x', from: '' }).includes('以降'));
});
