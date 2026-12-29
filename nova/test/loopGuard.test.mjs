import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoopGuard } from '../src/loopGuard.mjs';

test('createLoopGuard：同じ操作が max 回を超えたら止める。中身が違えば別に数える', () => {
  const g = createLoopGuard({ max: 3 });
  for (let i = 0; i < 3; i++) assert.equal(g.note('Bash', { command: 'ls', timeout: 5 }), 'ok');
  assert.equal(g.note('Bash', { command: 'ls -la' }), 'ok');
  assert.deepEqual(g.note('Bash', { timeout: 5, command: 'ls' }), { blocked: true, count: 4 }); // 項目の順番が違っても同じ操作
});

test('createLoopGuard：様子を見る道具は数えない', () => {
  const g = createLoopGuard({ max: 1 });
  for (let i = 0; i < 5; i++) assert.equal(g.note('BashOutput', { bash_id: 'a' }), 'ok');
});
