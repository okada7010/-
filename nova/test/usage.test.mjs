import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseUsageLines, parseUsageText, parseRateLimitEvent, mergeLimits, createUsageWatcher } from '../src/usage.mjs';

test('構造化した報告（usage_report）から割合を読む', () => {
  const line = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: '...' }], usage_report: { rate_limits: { limits: [
    { kind: 'session', group: '', percent: 23.4, resets_at: '2026-12-09T05:00:00Z' },
    { kind: 'weekly_all', group: '', percent: 41, resets_at: null },
  ] } } } });
  assert.deepEqual(parseUsageLines([line]).map((l) => [l.label, l.percent]), [['5時間', 23.4], ['週', 41]]);
});

test('文字の報告から割合を読む', () => {
  const text = 'Current session\n█████░░░ 23% used\nResets 3pm\n\nCurrent week (all models)\n██ 41% used\n\nCurrent week (Opus)\n7% used';
  assert.deepEqual(parseUsageText(text).map((l) => [l.label, l.percent]), [['5時間', 23], ['週', 41], ['週・Opus', 7]]);
  const res = JSON.stringify({ type: 'result', result: text });
  assert.equal(parseUsageLines([res]).length, 3);
});

test('割合が無い報告（API キーでのログインなど）は null', () => {
  assert.equal(parseUsageLines([JSON.stringify({ type: 'result', result: 'Estimated cost: $0.0000' })]), null);
});

test('作業中の上限の知らせ（0〜1）を割合にする', () => {
  const r = parseRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'five_hour', utilization: 0.82, resetsAt: 1765256400 } });
  assert.equal(r.label, '5時間'); assert.equal(r.percent, 82);
  assert.equal(parseRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }), null);
  assert.deepEqual(mergeLimits([{ label: '5時間', percent: 10 }, { label: '週', percent: 5 }], [r]).map((l) => l.percent), [82, 5]);
});

test('/usage を標準入力で渡し、結果を知らせる', async () => {
  const calls = [];
  const spawn = (cmd, args) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stdin = { on() {}, end(t) { calls.push({ cmd, args, t }); setImmediate(() => { c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', result: 'Current session\n12% used' }) + '\n')); c.emit('close', 0); }); } };
    c.kill = () => {};
    return c;
  };
  const got = await new Promise((resolve) => createUsageWatcher({ spawn, onUpdate: resolve }).refresh());
  assert.equal(calls[0].t, '/usage');
  assert.ok(calls[0].args.includes('-p') && !calls[0].args.includes('--model'));
  assert.equal(got.limits[0].percent, 12);
  assert.equal(got.error, null);
});
