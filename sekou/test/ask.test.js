// Claude に頼む文と、答えの読み取り
import test from 'node:test';
import assert from 'node:assert/strict';
import { hkPrompt, dailyPrompt, mailPrompt, unfence, readDaily, readMail } from '../src/core/ask.js';
import { hkMemo } from '../src/core/houkoku_draft.js';
import { newSite } from '../src/core/model.js';
import { newDaily, newWorker } from '../src/core/daily.js';
import { newSchedule, newTask } from '../src/core/schedule.js';

const D = '2026-12-22';
const make = () => {
  const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: 'バッテリー交換工事', kyakuTanto: '検査 三郎', genbaTel: '000-0000-0000', maker: 'サンプル工業', kata: '1号機' });
  const d = newDaily(D); Object.assign(d, { weather: '晴', work: '・バッテリー交換', issues: '社内だけの課題', workers: [newWorker({ company: '株式会社APT', name: '施工 花子', from: '09:00', to: '12:30' })] });
  s.daily.push(d);
  const sc = newSchedule('工程表', 'day'); sc.tasks = [newTask({ name: '据付調整', sd: D, ed: D }), newTask({ name: '試運転', sd: '2026-12-23', ed: '2026-12-23' })]; s.schedules.push(sc);
  return { s, d };
};

test('作業報告書を頼む文：分かっている事実・メモ・書き方の決まりが入る。社内の課題と電話番号は入れない', () => {
  const { s } = make(), b = { yoshiki: 'jikan', date1: D, kekka: '', buhin: [{ name: 'バッテリー', kata: 'BT-1', maker: 'サンプル電機', qty: '1', biko: '' }], photos: [{ id: 'a', cap: '作業前' }] };
  const p = hkPrompt(s, b, 'エラーが出ないことを確認した');
  for (const t of ['サンプル物流株式会社', '2026/12/22', '9:00', '12:30', '施工 花子', 'バッテリー交換', 'BT-1', '作業前', 'エラーが出ないことを確認した', '推測しない', '原因', '■ 作業結果', '■ 使用部品']) assert.ok(p.includes(t), t);
  for (const t of ['社内だけの課題', '000-0000-0000', '据付調整']) assert.ok(!p.includes(t), t);        // 工程表の予定は、行ったこととして渡さない
});

test('作業報告書の答え：コードブロックの印を取って、メモと同じ読み取りに通る', () => {
  const t = unfence('はい、まとめました。\n```text\n■ 内容：バッテリー交換\n■ 作業内容：\nバッテリーを交換しました。\n■ 使用部品：\nバッテリー／BT-1／サンプル電機／1／\n```\nご確認ください：お願いします');
  const { values } = hkMemo(t, D);
  assert.equal(values.naiyo, 'バッテリー交換'); assert.equal(values.sagyo, 'バッテリーを交換しました。'); assert.equal(values.buhin.length, 1);
  assert.equal(unfence('■ 内容：**交換**'), '■ 内容：交換'); assert.equal(unfence('```\n■ 内容：閉じていない'), '■ 内容：閉じていない');
});

test('日報を頼む文と答え：予定は「予定」と分けて渡す。3つの欄だけを読む', () => {
  const { s, d } = make(), p = dailyPrompt(s, d, '搬入が30分遅れた');
  for (const t of ['2026年12月22日', '・バッテリー交換', '予定', '据付調整', '試運転', '搬入が30分遅れた', '社内だけの課題', '■ 本日の作業内容：', '■ 次回作業：', '■ 課題等：']) assert.ok(p.includes(t), t);
  assert.deepEqual(readDaily('```\n■ 本日の作業内容：\n・バッテリーを交換\n\n・清掃：床面\n■ 次回作業：・試運転\n■ 課題等：\nなし\n```'), { work: '・バッテリーを交換\n・清掃：床面', next: '・試運転' });
  assert.deepEqual(readDaily('お疲れさまです。'), {});
});

test('報告メールを頼む文と答え：いまの件名・本文を渡し、本文の中の見出しと空行は、そのまま残す', () => {
  const p = mailPrompt({ subject: '【作業報告】見本', body: 'お疲れ様です。\n■ 作業内容\n・交換', kind: 'kyaku' }, '短くして');
  for (const t of ['【作業報告】見本', '・交換', '客先', '短くして', '数字', '■ 件名：', '■ 本文：']) assert.ok(p.includes(t), t);
  assert.ok(mailPrompt({ subject: '', body: '', kind: 'naibu' }, '').includes('社内'));
  assert.deepEqual(readMail('まとめました。\n```\n■ 件名：【作業報告】見本\n■ 本文：\nお疲れ様です。\n\n■ 作業内容\n・交換\n\n-- \n株式会社APT\n```\n以上です'), { subject: '【作業報告】見本', body: 'お疲れ様です。\n\n■ 作業内容\n・交換\n\n-- \n株式会社APT' });
  assert.equal(readMail('本文だけ'), null);
});
