import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripWake, checkWake } from '../public/wake.js';

test('stripWake：名前で呼ばれたら、名前を除いた残りを返す', () => {
  assert.equal(stripWake('ノバ、今日のタスク教えて'), '今日のタスク教えて');
  assert.equal(stripWake('ねえノバ 天気は？'), '天気は？');
  assert.equal(stripWake('NOVA、見積書を探して'), '見積書を探して');
  assert.equal(stripWake('のばさん、今何時'), '今何時');
  assert.equal(stripWake('ノバ'), '');
  assert.equal(stripWake('今日の会議どうする？'), null);
  assert.equal(stripWake('ノバリスの件ですが'), null); // 名前に似た別の言葉
});

test('checkWake：名前なしでも、返事のあとしばらくは受ける', () => {
  assert.deepEqual(checkWake('ノバ', { now: 100000 }), { ok: true, text: '', called: true });
  assert.deepEqual(checkWake('明日の予定は', { lastTalkAt: 90000, now: 100000 }), { ok: true, text: '明日の予定は', called: false });
  assert.deepEqual(checkWake('明日の予定は', { lastTalkAt: 10000, now: 100000 }), { ok: false, text: '', called: false });
});
