import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createWhisper, pythonCandidates } from '../src/whisper.mjs';

test('pythonCandidates：Windows は py → python、ほかは python3 → python。設定があればそれだけ', () => {
  assert.deepEqual(pythonCandidates('', 'win32'), ['py', 'python']);
  assert.deepEqual(pythonCandidates('', 'linux'), ['python3', 'python']);
  assert.deepEqual(pythonCandidates('C:\\Python\\python.exe', 'win32'), ['C:\\Python\\python.exe']);
});

function fakeProc() {
  const p = new EventEmitter();
  p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
  p.stdout.setEncoding = () => {}; p.stderr.setEncoding = () => {};
  p.kill = () => {};
  return p;
}

test('起動：見つからない python は飛ばして次を試す。合言葉を渡す', async () => {
  const calls = [];
  const w = createWhisper({ python: '', spawn: (cmd, args, opts) => {
    calls.push({ cmd, args, token: opts.env.NOVA_STT_TOKEN });
    const p = fakeProc();
    if (calls.length === 1) setImmediate(() => p.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' })));
    return p;
  } });
  w.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].token, w.token);
  assert.ok(calls[1].args.includes('--model'));
});

test('faster-whisper が入っていなければ、入れ方を知らせる', async () => {
  let p;
  const w = createWhisper({ python: 'py', spawn: () => (p = fakeProc()) });
  w.start();
  p.stderr.emit('data', "ModuleNotFoundError: No module named 'faster_whisper'\n");
  p.emit('exit', 1);
  const s = await w.status();
  assert.equal(s.state, 'error');
  assert.match(s.error, /SETUP_WHISPER\.bat/);
});

test('状態と文字起こし：Whisper のサーバーに合言葉つきで聞く', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url, token: opts.headers['x-nova-token'] });
    if (url.endsWith('/health')) return { ok: true, json: async () => ({ ready: true, model: 'small', device: 'cpu' }) };
    return { ok: true, status: 200, json: async () => ({ text: 'こんにちは' }) };
  };
  const w = createWhisper({ python: 'py', spawn: () => fakeProc(), fetchImpl });
  assert.deepEqual(await w.status(), { state: 'off', error: null });
  w.start();
  assert.deepEqual(await w.status(), { state: 'ready', model: 'small', device: 'cpu' });
  assert.equal(await w.transcribe(Buffer.from('RIFF')), 'こんにちは');
  assert.ok(seen.every((s) => s.token === w.token));
});
