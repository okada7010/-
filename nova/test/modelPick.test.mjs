import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickModel, resolveModel } from '../src/modelPick.mjs';

test('深く考える頼みは Opus、簡単な頼みは Sonnet', () => {
  assert.equal(pickModel('コンベヤの設計の考え方を比較して').model, 'opus');
  assert.equal(pickModel('このエラーの原因は？').model, 'opus');
  assert.equal(pickModel('あ'.repeat(81)).model, 'opus');
  assert.equal(pickModel('今日の予定を教えて').model, 'sonnet');
  assert.equal(pickModel('フォルダを開いて').model, 'sonnet');
});

test('設定が auto のときだけ自動で決める', () => {
  assert.equal(resolveModel('auto', 'フォルダを開いて'), 'sonnet');
  assert.equal(resolveModel('opus', 'フォルダを開いて'), 'opus');
  assert.equal(resolveModel('', 'x'), '');
});

test('あいさつ・ひとことは Haiku。道具を使いそうな頼みは Haiku にしない', () => {
  assert.equal(pickModel('おはよう').model, 'haiku');
  assert.equal(pickModel('ありがとう、助かったよ').model, 'haiku');
  assert.equal(pickModel('今何時？').model, 'haiku');
  assert.equal(pickModel('ファイルを開いて').model, 'sonnet');
  assert.equal(pickModel('おはよう、今日の予定を教えて').model, 'sonnet');
  assert.equal(pickModel('昨日の現場の写真を見せて').model, 'sonnet');
  assert.equal(pickModel('おはよう、見積を比較して').model, 'opus');
});
