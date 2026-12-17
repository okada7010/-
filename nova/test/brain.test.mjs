import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { userLine, controlLine, parseStreamLine, buildArgs, hookSettings, winCommandLine, createClaudeBrain, VOICE_PROMPT, voicePrompt, parseWords, speakableSoFar } from '../src/brain.mjs';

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
const mk = (spawn) => createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1234, token: 'tok', spawn, keepAlive: false });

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
  const h = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn, stopGraceMs: 20, keepAlive: false }).run({ text: 'x', sessionId: null, onEvent: (e) => ev.push(e) });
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

// ── 起動しっぱなしの Claude Code
function liveSpawn() {
  const procs = [];
  const spawn = (cmd, args, opts) => {
    const p = new EventEmitter();
    p.args = args;
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    p.lines = [];
    p.stdin = { on() {}, write(t) { p.lines.push(...String(t).trim().split('\n').map((x) => JSON.parse(x))); }, end() { p.ended = true; } };
    p.kill = () => { p.killed = true; queueMicrotask(() => p.emit('close', null)); };
    p.say = (...objs) => p.stdout.emit('data', Buffer.from(objs.map((o) => JSON.stringify(o)).join('\n') + '\n'));
    procs.push(p);
    return p;
  };
  return { spawn, procs };
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const endTurn = { type: 'stream_event', event: { type: 'message_delta', delta: { stop_reason: 'end_turn' } } };
const said = (t, sid = 's1') => [{ type: 'system', subtype: 'init', session_id: sid, model: 'claude-x' }, { type: 'assistant', message: { content: [{ type: 'text', text: t }] } }, endTurn];
const result = (t, sid = 's1') => ({ type: 'result', result: t, is_error: false, session_id: sid });

test('起動しっぱなし：1 回だけ起動し、頼みは 1 行ずつ送る。返事は後片付けを待たずに final で出す', async () => {
  const f = liveSpawn();
  const models = ['sonnet', 'haiku'];
  const b = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn: f.spawn, model: () => models.shift() ?? 'haiku', effort: () => 'medium' });
  const ev1 = [];
  b.run({ text: 'こんにちは', sessionId: null, onEvent: (e) => ev1.push(e) });
  assert.equal(f.procs.length, 1);
  const p = f.procs[0];
  assert.ok(p.args.includes('--input-format') && p.args.includes('--include-partial-messages'));
  assert.deepEqual(p.lines.at(-1), { type: 'user', message: { role: 'user', content: 'こんにちは' } });
  p.say(...said('どうも'));
  await tick();
  assert.deepEqual(ev1.map((e) => e.type), ['session', 'model', 'text', 'final']);
  assert.equal(ev1.at(-1).text, 'どうも');
  p.say(result('どうも'));
  await tick();
  assert.equal(ev1.at(-1).type, 'done');
  // 2 回目：同じ会話なら起動し直さない。モデルが変われば set_model を送る
  const ev2 = [];
  b.run({ text: 'つぎ', sessionId: 's1', onEvent: (e) => ev2.push(e) });
  assert.equal(f.procs.length, 1);
  assert.deepEqual(p.lines.at(-2), { type: 'control_request', request_id: p.lines.at(-2).request_id, request: { subtype: 'set_model', model: 'haiku' } });
  assert.equal(p.lines.at(-1).message.content, 'つぎ');
  p.say(...said('はい'), result('はい'));
  await tick();
  assert.deepEqual(ev2.filter((e) => e.type === 'final').map((e) => e.text), ['はい']);
  // 別の会話（新しい会話）なら、起動し直す
  b.run({ text: 'あたらしく', sessionId: null, onEvent: () => {} });
  assert.equal(f.procs.length, 2);
  assert.ok(p.killed);
  b.cleanup();
});

test('起動しっぱなし：前の会話を先に読み込み（warm）、その会話の頼みでそのまま使う', async () => {
  const f = liveSpawn();
  const b = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn: f.spawn, model: '', effort: '' });
  b.warm('old');
  assert.equal(f.procs.length, 1);
  const a = f.procs[0].args;
  assert.equal(a[a.indexOf('--resume') + 1], 'old');
  b.run({ text: 'つづき', sessionId: 'old', onEvent: () => {} });
  assert.equal(f.procs.length, 1);
  b.cleanup();
});

test('起動しっぱなし：止めると interrupt を送り、終わりの知らせで「止めました」。来なければ起動し直す', async () => {
  const f = liveSpawn();
  const b = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn: f.spawn, stopGraceMs: 20 });
  const ev = [];
  const h = b.run({ text: 'ながい', sessionId: null, onEvent: (e) => ev.push(e) });
  const p = f.procs[0];
  h.stop();
  assert.equal(p.lines.at(-1).request.subtype, 'interrupt');
  p.say(result('とちゅう'));
  await tick();
  assert.deepEqual(ev.map((e) => [e.type, e.stopped]), [['done', true]]);
  const ev2 = [];
  const h2 = b.run({ text: 'また', sessionId: null, onEvent: (e) => ev2.push(e) });
  h2.stop();
  await tick(60);
  assert.equal(ev2.length, 1); assert.equal(ev2[0].stopped, true);
  assert.ok(p.killed); // 知らせが来ないので、起動し直す
  b.cleanup();
});

test('起動しっぱなし：途中で落ちたら、その頼みは失敗として終わり、次は起動し直す', async () => {
  const f = liveSpawn();
  const b = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn: f.spawn });
  const ev = [];
  b.run({ text: 'x', sessionId: null, onEvent: (e) => ev.push(e) });
  f.procs[0].stderr.emit('data', Buffer.from('boom'));
  f.procs[0].emit('close', 1);
  await tick();
  assert.equal(ev.at(-1).type, 'done'); assert.equal(ev.at(-1).isError, true);
  b.run({ text: 'y', sessionId: null, onEvent: () => {} });
  assert.equal(f.procs.length, 2);
  b.cleanup();
});

test('日報など 1 回だけの頼み（oneShot）は、起動しっぱなしの Claude Code を使わない', async () => {
  const f = liveSpawn();
  const b = createClaudeBrain({ cwd: '/w', extraDirs: [], port: 1, token: 't', spawn: f.spawn });
  b.warm(null);
  b.run({ text: '日報', sessionId: null, oneShot: true, onEvent: () => {} });
  assert.equal(f.procs.length, 2);
  assert.ok(!f.procs[1].args.includes('--input-format'));
  assert.ok(!f.procs[0].killed);
  b.cleanup();
});

test('stream-json：返事を書き終えた印。下請けの言葉は返事にしない', () => {
  assert.deepEqual(parseStreamLine(JSON.stringify(endTurn)), [{ type: 'end_turn' }]);
  assert.deepEqual(parseStreamLine(JSON.stringify({ ...endTurn, parent_tool_use_id: 't1' })), []);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'message_delta', delta: { stop_reason: 'tool_use' } } })), []);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'assistant', parent_tool_use_id: 't1', message: { content: [{ type: 'text', text: 'x' }] } })), []);
  assert.equal(userLine('a"b'), '{"type":"user","message":{"role":"user","content":"a\\"b"}}\n');
  assert.equal(JSON.parse(controlLine('r1', { subtype: 'interrupt' })).request.subtype, 'interrupt');
});

test('voicePrompt：天気は気象庁の予報データで答える。地域の決まりがあれば足す', () => {
  const p = voicePrompt([], { weatherArea: '' });
  assert.match(p, /www\.jma\.go\.jp\/bosai\/forecast\/data\/forecast\//);
  assert.doesNotMatch(p, /地域の指定がなければ/);
  assert.match(voicePrompt([], { weatherArea: '大阪府' }), /地域の指定がなければ「大阪府」/);
});

test('自分用の設定：言葉は配られたものと自分のものを合わせ（重なりは 1 つ）、about-me は指示に足す', async () => {
  const { loadWords, readAbout } = await import('../src/brain.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-personal-'));
  fs.writeFileSync(path.join(dir, 'my-words.txt'), '# 配布\nスタッカークレーン\n原価積算\n');
  fs.writeFileSync(path.join(dir, 'words.txt'), '原価積算\n自分の言葉\n');
  assert.deepEqual(loadWords([path.join(dir, 'my-words.txt'), path.join(dir, 'words.txt'), path.join(dir, 'none.txt')]), ['スタッカークレーン', '原価積算', '自分の言葉']);
  fs.writeFileSync(path.join(dir, 'about-me.txt'), '﻿# メモ\n利用者は保守の担当です。\n');
  assert.equal(readAbout(path.join(dir, 'about-me.txt')), '利用者は保守の担当です。');
  assert.equal(readAbout(path.join(dir, 'none.txt')), '');
  assert.equal(readAbout(null), '');
  const p = voicePrompt(['原価積算'], { about: '利用者は保守の担当です。' });
  assert.match(p, /利用者について（利用者が書いた設定）：\n利用者は保守の担当です。/);
  assert.match(p, /原価積算/);
});

test('isAuthError：ログイン切れの知らせを見分ける', async () => {
  const { isAuthError } = await import('../src/brain.mjs');
  assert.equal(isAuthError('Failed to authenticate: this login reached its time limit'), true);
  assert.equal(isAuthError('Invalid API key · Please run /login'), true);
  assert.equal(isAuthError('OAuth token has expired. Please obtain a new token or refresh your existing token.'), true);
  assert.equal(isAuthError('今日のタスクは3件です'), false);
  assert.equal(isAuthError(''), false);
});

test('parseStreamLine：書いている途中の返事（delta）と、text ブロックの始まり', () => {
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text', text: '' } } })), [{ type: 'block_start' }]);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '今日は' } } })), [{ type: 'delta', text: '今日は' }]);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'stream_event', parent_tool_use_id: 'x', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '下請け' } } })), []);
  assert.deepEqual(parseStreamLine(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{' } } })), []);
});

test('speakableSoFar：文の終わりまでを返す。コードの囲みと出典は読まない', () => {
  assert.equal(speakableSoFar('今日は晴れです。明日は'), '今日は晴れです。');
  assert.equal(speakableSoFar('今日は'), '');
  assert.equal(speakableSoFar('一つ目。\n```\nconst a = 1;\n'), '一つ目。\n');
  assert.equal(speakableSoFar('晴れです。\nSources:\n- [気象庁](https://www.jma.go.jp/)\n'), '晴れです。');
});

test('voicePrompt：連絡ファイルがあれば、消込・決定を書き残す指示を足す', () => {
  assert.ok(!voicePrompt([]).includes('NOVA_連絡'));
  const p = voicePrompt([], { notes: 'G:\\Drive\\NOVA_連絡.md' });
  assert.ok(p.includes('G:\\Drive\\NOVA_連絡.md'));
  assert.ok(p.includes('完了／保留／追加'));
  assert.ok(p.includes('一覧の更新日時より新しい行'));
});
