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
  let proc;
  const w = createWhisper({ python: 'py', spawn: () => (proc = fakeProc()), fetchImpl });
  assert.deepEqual(await w.status(), { state: 'off', error: null });
  w.start();
  // ポートを知らせてくるまでは「読み込み中」
  assert.equal((await w.status()).state, 'loading');
  proc.stdout.emit('data', 'NOVA_STT_PORT 50123\nWhisper の聞き取りを起動しました\n');
  assert.deepEqual(await w.status(), { state: 'ready', model: 'small', device: 'cpu', speaker: null });
  assert.ok(seen.every((s) => s.url.startsWith('http://127.0.0.1:50123/')));
  assert.deepEqual(await w.transcribe(Buffer.from('RIFF')), { text: 'こんにちは', rejected: false, score: null });
  await w.transcribe(Buffer.from('RIFF'), { voiceOnly: true });
  assert.ok(seen.at(-1).url.endsWith('/transcribe?speaker=1'));
  await w.transcribe(Buffer.from('RIFF'), { part: true });
  assert.ok(seen.at(-1).url.endsWith('/transcribe?part=1'));
  await w.transcribe(Buffer.from('RIFF'), { prev: '見積書を' });
  assert.ok(seen.at(-1).url.endsWith(`/transcribe?prev=${encodeURIComponent('見積書を')}`));
  assert.ok(seen.every((s) => s.token === w.token));
});

test('前の Whisper が同じポートに残っていたら（合言葉が合わない）、そう知らせる', async () => {
  let proc;
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) });
  const w = createWhisper({ python: 'py', port: 8766, spawn: () => (proc = fakeProc()), fetchImpl });
  w.start();
  const st = await w.status();
  assert.equal(st.state, 'error');
  assert.match(st.error, /前の Whisper が残っています/);
});

test('faster-whisper が入っていないときは、SETUP_WHISPER.bat を案内する', async () => {
  let proc;
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ready: false, error: "No module named 'faster_whisper'" }) });
  const w = createWhisper({ python: 'py', spawn: () => (proc = fakeProc()), fetchImpl });
  w.start();
  proc.stdout.emit('data', 'NOVA_STT_PORT 50124\n');
  const st = await w.status();
  assert.equal(st.state, 'error');
  assert.match(st.error, /SETUP_WHISPER\.bat/);
});

test('起動：言葉の一覧は、配られた言葉（my-words.txt）と自分の言葉（words.txt）の両方を渡す', async () => {
  const calls = [];
  const w = createWhisper({ python: 'py', wordsFiles: ['/a/my-words.txt', '/a/words.txt'], spawn: (cmd, args) => { calls.push(args); return fakeProc(); } });
  w.start();
  await new Promise((r) => setTimeout(r, 10));
  const a = calls[0];
  const idx = a.map((x, i) => (x === '--words' ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(idx.map((i) => a[i + 1]), ['/a/my-words.txt', '/a/words.txt']);
});

test('setModel：モデルを変えると、動いていれば起動し直す', () => {
  const runs = [];
  const w = createWhisper({ python: 'py', spawn: (cmd, args) => { runs.push(args[args.indexOf('--model') + 1]); return fakeProc(); } });
  assert.equal(w.setModel('sensevoice'), true); // 動いていないので、起動はしない
  assert.deepEqual(runs, []);
  w.start();
  assert.deepEqual(runs, ['sensevoice']);
  assert.equal(w.setModel('sensevoice'), false);
  assert.equal(w.setModel('large-v3-turbo'), true);
  assert.deepEqual(runs, ['sensevoice', 'large-v3-turbo']);
  assert.equal(w.model, 'large-v3-turbo');
  w.stop();
});
