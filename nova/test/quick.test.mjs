import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickAnswer } from '../src/quick.mjs';

const now = new Date(2026, 11, 15, 14, 5);

test('quickAnswer：時刻と日付は、その場で答える', () => {
  for (const t of ['今何時？', 'いま何時', '何時', '今、何時ですか', 'ねえ、今何時だっけ']) assert.equal(quickAnswer(t, now), '今は14時5分です。', t);
  for (const t of ['今日は何日？', '今日何曜日', '何曜日ですか', '日付', 'きょうはなんにち']) assert.equal(quickAnswer(t, now), '今日は2026年12月15日、火曜日です。', t);
});

test('quickAnswer：ほかの頼みは Claude Code に回す（null）', () => {
  for (const t of ['何時に会議があるか調べて', '今日のタスク', '明日は何日？', '佐川印刷の打ち合わせは何日だっけ', '']) assert.equal(quickAnswer(t, now), null, t);
});
