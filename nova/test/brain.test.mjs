import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseStreamLine, buildArgs, hookSettings, winCommandLine, createClaudeBrain, VOICE_PROMPT, voicePrompt, parseWords } from '../src/brain.mjs';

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

test('buildArgs：model があれば --model を付け、無ければ付けない', () => {
  const base = { sessionId: null, settingsFile: '/t/s.json', promptFile: '/t/v.txt', extraDirs: [] };
  assert.ok(!buildArgs(base).includes('--model'));
  const a = buildArgs({ ...base, model: 'opus' });
  assert.equal(a[a.indexOf('--model') + 1], 'opus');
});

test('buildArgs：発話も設定の中身も、引数に入れない', () => {
  const a = buildArgs({ sessionId: null, settingsFile: '/t/settings.json', promptFile: '/t/voice.txt', extraDirs: ['/d1'] });
  assert.deepEqual(a, ['-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none',
    '--settings', '/t/settings.json', '--append-system-prompt-file', '/t/voice.txt', '--add-dir', '/d1']);
  const b = buildArgs({ sessionId: 'abc', settingsFile: '/t/s', promptFile: '/t/v', extraDirs: [] });
  assert.deepEqual(b.slice(-2), ['--resume', 'abc']);
  assert.ok(VOICE_PROMPT.length > 50);
});

test('hookSettings：node は絶対の道、フックは / 区切り', () => {
  const s = hookSettings('C:\\Program Files\\nodejs\\node.exe', 'C:\\a b\\hook.mjs');
  const h = s.hooks.PreToolUse[0];
  assert.equal(h.matcher, '*');
  assert.equal(h.hooks[0].type, 'command');
  assert.equal(h.hooks[0].timeout, 120);
  assert.equal(h.hooks[0].command, '"C:/Program Files/nodejs/node.exe" "C:/a b/hook.mjs"');
});

test('winCommandLine：cmd に渡す 1 行。危ない字のある道は断る', () => {
  assert.equal(winCommandLine('claude.cmd', ['-p', '--settings', 'C:\\t m p\\s.json']), '"claude.cmd" -p --settings "C:\\t m p\\s.json"');
  for (const bad of ['a"b', 'a%b', 'a&b', 'a^b', 'a|b', 'a<b', 'a>b', 'a\nb'])
    assert.throws(() => winCommandLine('claude.cmd', ['--add-dir', bad]), /使えない字/, bad);
});

function fakeSpawn(script) {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.stdin = { written: '', on() {}, end(t) { this.written += t ?? ''; } };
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
  assert.equal(o.env.NOVA_PORT, '1234');
  assert.equal(o.env.NOVA_TOKEN, 'tok');
  assert.equal(o.stdio[0], 'pipe');
  assert.notEqual(o.shell, true);
  assert.equal(f.calls[0].p.stdin.written, 'x');
  assert.equal(f.calls[0].args.includes('x'), false);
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

test('日本語がチャンクの境目で切れても化けない', async () => {
  const line = Buffer.from('{"type":"result","result":"日報を作りました","is_error":false,"session_id":"s"}\n');
  for (let cut = 1; cut < line.length; cut++) {
    const f = fakeSpawn((p) => { p.stdout.emit('data', line.subarray(0, cut)); p.stdout.emit('data', line.subarray(cut)); p.emit('close', 0, null); });
    const ev = [];
    mk(f.spawn).run({ text: 'x', sessionId: null, onEvent: (e) => ev.push(e) });
    await new Promise((r) => setTimeout(r, 2));
    assert.equal(ev[0]?.text, '日報を作りました', `cut=${cut}`);
  }
});

test('止めても close が来ないとき、時間で「止めました」を出す', async () => {
  const calls = [];
  const spawn = (cmd, args, opts) => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.stdin = { on() {}, end() {} }; p.kill = () => {}; calls.push(p); return p; };
  const ev = [];
  const h = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn, stopGraceMs: 20 }).run({ text: 'x', sessionId: null, onEvent: (e) => ev.push(e) });
  h.stop();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ev.length, 1); assert.equal(ev[0].stopped, true);
});

test('voicePrompt：よく使う言葉を、聞き違いの手がかりとして足す', () => {
  assert.equal(voicePrompt([]), VOICE_PROMPT);
  const p = voicePrompt(['スタッカークレーン', '日報']);
  assert.ok(p.startsWith(VOICE_PROMPT));
  assert.match(p, /スタッカークレーン、日報/);
  assert.match(p, /聞き取り/);
});

test('parseWords：1 行に 1 つ。# の行と空行は飛ばす。多すぎる・長すぎるものは切る', () => {
  assert.deepEqual(parseWords('﻿スタッカークレーン\r\n# メモ\n\n  日報  \n日報\n'), ['スタッカークレーン', '日報']);
  assert.equal(parseWords(Array.from({ length: 500 }, (_, i) => `語${i}`).join('\n')).length, 200);
  assert.equal(parseWords('あ'.repeat(100))[0].length, 40);
  assert.deepEqual(parseWords(''), []);
});

test('parseStreamLine：最初の行からモデルの名前も取る', () => {
  const ev = parseStreamLine(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', model: 'claude-example-1' }));
  assert.deepEqual(ev, [{ type: 'session', id: 's1' }, { type: 'model', model: 'claude-example-1' }]);
});

test('buildArgs：effort があれば --effort を付ける', () => {
  const a = buildArgs({ sessionId: null, settingsFile: '/t/s.json', promptFile: '/t/v.txt', extraDirs: [], effort: 'medium' });
  assert.equal(a[a.indexOf('--effort') + 1], 'medium');
});
