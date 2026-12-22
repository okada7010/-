import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findWordCommand, addWord, removeWord } from '../src/learnWords.mjs';

test('覚える・忘れるの言い方', () => {
  assert.deepEqual(findWordCommand('ダイフクを覚えて'), { action: 'add', word: 'ダイフク', only: true });
  assert.deepEqual(findWordCommand('新潟工場って覚えといて。'), { action: 'add', word: '新潟工場', only: true });
  assert.deepEqual(findWordCommand('ソーターを忘れて'), { action: 'remove', word: 'ソーター', only: true });
});

test('言い直しから言葉を拾う', () => {
  assert.deepEqual(findWordCommand('タイフクじゃなくてダイフク'), { action: 'add', word: 'ダイフク', only: false });
  assert.deepEqual(findWordCommand('三森じゃなくて、三守のフォルダを調べて'), { action: 'add', word: '三守', only: false });
  assert.deepEqual(findWordCommand('違う違う、ピッキングカートのこと'), { action: 'add', word: 'ピッキングカート', only: false });
});

test('ふつうの頼みは拾わない', () => {
  for (const t of ['フォルダを消して', 'この手順を覚えて', 'それを覚えておいて', 'そうじゃなくて、もっと短くして', '違う、もっと短くして', '今日の予定を教えて', 'ありがとうを覚えて'])
    assert.equal(findWordCommand(t), null, t);
});

test('words.txt に足す・外す（同じ言葉は 2 回足さない）', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nova-lw-')), 'words.txt');
  fs.writeFileSync(f, '# 説明\r\nソーター');
  assert.equal(addWord(f, 'ダイフク'), 'added');
  assert.equal(addWord(f, 'ダイフク'), 'exists');
  assert.equal(fs.readFileSync(f, 'utf8'), '# 説明\r\nソーター\r\nダイフク\r\n');
  assert.equal(removeWord(f, 'ソーター'), 'removed');
  assert.equal(removeWord(f, 'ソーター'), 'missing');
  assert.equal(fs.readFileSync(f, 'utf8'), '# 説明\r\nダイフク\r\n');
});
