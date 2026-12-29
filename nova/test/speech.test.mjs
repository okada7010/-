import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSpeakable } from '../public/speech.js';

test('読み上げ用の文：記号と URL を取り、文で分ける', () => {
  assert.deepEqual(toSpeakable('# 見出し\n**日報**を作りました。保存先は `a.md` です！'), ['見出し 日報 を作りました。', '保存先は a.md です！']);
  assert.deepEqual(toSpeakable('くわしくは https://example.com/a?b=1 を見てください。'), ['くわしくは （リンク） を見てください。']);
  assert.deepEqual(toSpeakable(''), []);
  assert.deepEqual(toSpeakable(null), []);
  assert.deepEqual(toSpeakable('```js\nrm()\n```'), ['（コードは画面を見てください）']);
  const long = toSpeakable('あ'.repeat(300));
  assert.equal(long.length, 3);
  assert.ok(long.every((p) => p.length <= 120));
});

test('調べた出典（Sources: の一覧）は読み上げない', () => {
  const t = '今日のニュースです。大雨に注意してください。\n\nSources:\n- [NHK ニュース](https://www3.nhk.or.jp/news/a.html)\n- [別の記事](https://example.com/b)';
  assert.deepEqual(toSpeakable(t), ['今日のニュースです。', '大雨に注意してください。']);
  assert.deepEqual(toSpeakable('晴れです。\n出典：\n- 気象庁'), ['晴れです。']);
  // 文の途中の「Sources」は消さない
  assert.deepEqual(toSpeakable('Sources という言葉です。'), ['Sources という言葉です。']);
});
