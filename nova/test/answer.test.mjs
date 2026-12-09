import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnswer, isStopWord } from '../public/answer.js';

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

test('会話モード（strict）：周りの「はい」で承認されないよう、はっきりした言葉だけ受ける', () => {
  for (const s of ['実行して', '実行してください', 'はい実行して', 'はい、実行してください。'])
    assert.equal(parseAnswer(s, { strict: true }), 'yes', s);
  for (const s of ['はい', 'お願い', 'お願いします', 'はいお願いします', 'うん'])
    assert.equal(parseAnswer(s, { strict: true }), null, s);
  for (const s of ['いいえ', 'やめて', 'キャンセル', '中止'])
    assert.equal(parseAnswer(s, { strict: true }), 'no', s);
});

test('isStopWord：作業を止める言葉', () => {
  for (const s of ['止めて', 'とめて', 'ストップ', 'やめて', '中止', 'ストップ！', '止めてください'])
    assert.equal(isStopWord(s), true, s);
  for (const s of ['止めないで', 'ストップウォッチを作って', '', null, 'それは中止になった件'])
    assert.equal(isStopWord(s), false, String(s));
});

test('isEcho：NOVA 自身の声を聞き取ったものは、割り込みにしない', async () => {
  const { isEcho } = await import('../public/answer.js');
  const spoken = '承知しました。作業に入ります。見積書のフォルダを調べました。';
  assert.equal(isEcho('承知しました', spoken), true);
  assert.equal(isEcho('見積書の フォルダを 調べました', spoken), true);
  assert.equal(isEcho('ちょっと待って別の件', spoken), false);
  assert.equal(isEcho('止めて', spoken), false);
  assert.equal(isEcho('何か言った', ''), false);
  // NOVA の声に続けて「止めて」と言ったら、割り込みとして扱う
  assert.equal(isEcho('見積書のフォルダを調べました止めて', spoken), false);
});

test('isFiller：通常待機中の単独の相槌だけを弾く', async () => {
  const { isFiller } = await import('../public/answer.js');
  for (const s of ['はい', 'はい。', 'うん', 'えー', 'あの']) assert.equal(isFiller(s), true, s);
  for (const s of ['はい、調べて', '実行して', 'ダイフクを覚えて', '終了', null]) assert.equal(isFiller(s), false, String(s));
});
