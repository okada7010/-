import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseStreamLine, buildArgs, createClaudeBrain, VOICE_PROMPT } from '../src/brain.mjs';

test('parseStreamLine', () => {
  assert.deepEqual(parseStreamLine('{"type":"system","subtype":"init","session_id":"s1"}'), [{ type: 'session', id: 's1' }]);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'こん' }, { type: 'tool_use', name: 'Read', input: {} }, { type: 'text', text: 'にちは' }] } })),
    [{ type: 'text', text: 'こん' }, { type: 'text', text: 'にちは' }]);
  assert.deepEqual(parseStreamLine('{"type":"result","subtype":"success","result":"おわり","is_error":false,"session_id":"s1"}'),
    [{ type: 'done', text: 'おわり', isError: false, sessionId: 's1' }]);
  assert.deepEqual(parseStreamLine('{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"s1"}'),
    [{ type: 'done', text: '', isError: true, sessionId: 's1' }]);
  for (const l of ['', 'Warning: x', '{"type":"stream_event"}', '{"type":"system","subtype":"hook_started","session_id":"s"}', 'null', '[1]', '{"type":"assistant"}'])
    assert.deepEqual(parseStreamLine(l), [], l);
});

test('buildArgs', () => {
  const a = buildArgs({ text: 'やあ', sessionId: null, hookPath: '/x/hook.mjs', extraDirs: ['/d1'], voicePrompt: 'VP' });
  assert.deepEqual(a.slice(0, 7), ['-p', 'やあ', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none']);
  const s = JSON.parse(a[a.indexOf('--settings') + 1]);
  const h = s.hooks.PreToolUse[0];
  assert.equal(h.matcher, '*');
  assert.equal(h.hooks[0].type, 'command');
  assert.equal(h.hooks[0].timeout, 120);
  assert.ok(h.hooks[0].command.includes('/x/hook.mjs'));
  assert.equal(a[a.indexOf('--append-system-prompt') + 1], 'VP');
  assert.equal(a.includes('--resume'), false);
  assert.deepEqual(a.slice(a.indexOf('--add-dir'), a.indexOf('--add-dir') + 2), ['--add-dir', '/d1']);
  const b = buildArgs({ text: 't', sessionId: 'abc', hookPath: '/x/hook.mjs', extraDirs: [], voicePrompt: 'VP' });
  assert.equal(b[b.indexOf('--resume') + 1], 'abc');
  assert.equal(b.includes('--add-dir'), false);
  // 「-」で始まる発話が、オプションとして読まれない
  const c = buildArgs({ text: '--help', sessionId: null, hookPath: '/x/hook.mjs', extraDirs: [], voicePrompt: 'VP' });
  assert.notEqual(c[1], '--help');
  assert.ok(VOICE_PROMPT.length > 50);
});

function fakeSpawn(script) {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    p.killed = false; p.kill = () => { p.killed = true; queueMicrotask(() => p.emit('close', null, 'SIGTERM')); };
    calls.push({ cmd, args, opts, p });
    queueMicrotask(() => script(p));
    return p;
  };
  return { spawn, calls };
}
const run = (brain, text = 'x', sessionId = null) => new Promise((resolve) => {
  const ev = [];
  const h = brain.run({ text, sessionId, onEvent: (e) => { ev.push(e); } });
  setTimeout(() => resolve({ ev, h }), 30);
});
const mk = (spawn) => createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1234, token: 'tok', spawn });

test('正常：done は 1 回、env と stdin', async () => {
  const f = fakeSpawn((p) => {
    p.stdout.emit('data', Buffer.from('{"type":"system","subtype":"init","session_id":"s9"}\n{"type":"assis'));
    p.stdout.emit('data', Buffer.from('tant","message":{"content":[{"type":"text","text":"はい"}]}}\n{"type":"result","result":"はい","is_error":false,"session_id":"s9"}\n'));
    p.emit('close', 0, null);
  });
  const { ev } = await run(mk(f.spawn));
  assert.deepEqual(ev.map((e) => e.type), ['session', 'text', 'done']);
  assert.equal(ev[2].isError, false);
  const o = f.calls[0].opts;
  assert.equal(o.cwd, '/w');
  assert.equal(o.env.AIBOU_PORT, '1234');
  assert.equal(o.env.AIBOU_TOKEN, 'tok');
  assert.equal(o.stdio[0], 'ignore');
  assert.notEqual(o.shell, true);
});

test('claude が無い：done（isError）1 回', async () => {
  const f = fakeSpawn((p) => { p.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })); p.emit('close', -2, null); });
  const { ev } = await run(mk(f.spawn));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, 'done'); assert.equal(ev[0].isError, true);
  assert.match(ev[0].text, /Claude Code を動かせませんでした/);
});

test('spawn が例外を投げても done（isError）', async () => {
  const { ev } = await run(mk(() => { throw new Error('boom'); }));
  assert.equal(ev.length, 1); assert.equal(ev[0].isError, true);
});

test('result なしで 0 以外：done（isError）1 回。result のあとなら増えない', async () => {
  const f = fakeSpawn((p) => { p.stderr.emit('data', Buffer.from('ログインが必要です')); p.emit('close', 1, null); });
  const r1 = await run(mk(f.spawn));
  assert.equal(r1.ev.length, 1); assert.equal(r1.ev[0].isError, true);
  assert.match(r1.ev[0].text, /ログインが必要です/);
  const g = fakeSpawn((p) => { p.stdout.emit('data', Buffer.from('{"type":"result","result":"ok","is_error":false,"session_id":"s"}\n')); p.emit('close', 1, null); });
  const r2 = await run(mk(g.spawn));
  assert.equal(r2.ev.filter((e) => e.type === 'done').length, 1);
});

test('result なしで 0 終了でも、止まったままにしない', async () => {
  const f = fakeSpawn((p) => { p.emit('close', 0, null); });
  const { ev } = await run(mk(f.spawn));
  assert.equal(ev.length, 1); assert.equal(ev[0].type, 'done'); assert.equal(ev[0].isError, true);
});

test('stop：kill され、done は「止めました」1 回', async () => {
  const f = fakeSpawn(() => {});
  const ev = [];
  const h = mk(f.spawn).run({ text: 'x', sessionId: null, onEvent: (e) => ev.push(e) });
  await new Promise((r) => setTimeout(r, 5));
  h.stop(); h.stop();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(f.calls[0].p.killed, true);
  assert.equal(ev.length, 1); assert.equal(ev[0].type, 'done'); assert.equal(ev[0].stopped, true);
});

test('onEvent が例外を投げても落ちない', async () => {
  const f = fakeSpawn((p) => { p.stdout.emit('data', Buffer.from('{"type":"result","result":"ok","is_error":false,"session_id":"s"}\n')); p.emit('close', 0, null); });
  mk(f.spawn).run({ text: 'x', sessionId: null, onEvent: () => { throw new Error('x'); } });
  await new Promise((r) => setTimeout(r, 20));
});
