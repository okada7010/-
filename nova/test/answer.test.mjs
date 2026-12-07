import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnswer } from '../public/answer.js';

test('はい・いいえ', () => {
  for (const s of ['はい', 'はい。', 'はい、お願いします', 'お願い', 'お願いします', '実行して', '実行してください', ' はい ！'])
    assert.equal(parseAnswer(s), 'yes', s);
  for (const s of ['いいえ', 'やめて', 'やめてください', 'キャンセル', 'だめ', 'ダメ', '中止', 'いいえ。'])
    assert.equal(parseAnswer(s), 'no', s);
});

test('聞き違いは答えにしない', () => {
  for (const s of ['はい、でもやっぱりやめて', '配送して', 'はいはい待って', '', '   ', 'はいいいえ', 'いいです', 'いいよ', 'OK', 'オーケー', 'けっこうです', undefined, null, 42])
    assert.equal(parseAnswer(s), null, String(s));
});
