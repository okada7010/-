import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';
import { loadConfig } from '../src/config.mjs';
import { createFakeBrain } from '../src/fakeBrain.mjs';

const TOKEN = 'a'.repeat(48);
const HOOK_TOKEN = 'h'.repeat(48);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(t, { script, confirmTimeoutMs = 60000, voicevoxUrl = 'http://127.0.0.1:1', saveLogDir, loadRules, confirmMode = 'standard', whisper, wordsFile, countsFile, logDir = '', startUpdate = null, stateStore = null, now, morningPrompt = '', startLogin = null } = {}) {
  const brain = createFakeBrain(script ? { script } : {});
  const config = { port: 0, workDir: '/work', extraDirs: [], claudeCommand: 'claude', speechRate: 1.1, voicevoxUrl, logDir, confirmMode, morningPrompt };
  const app = createApp({ config, brain, token: TOKEN, hookToken: HOOK_TOKEN, confirmTimeoutMs, saveSetting: (k, v) => { if (k === 'logDir') saveLogDir?.(v); }, loadRules, whisper, wordsFile, countsFile, startUpdate, stateStore, startLogin, ...(now ? { now } : {}) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const streams = [];
  t.after(() => { streams.forEach((s) => s.destroy()); app.close(); });
  const post = (p, body, headers = {}) => fetch(base + p, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': TOKEN, ...headers }, body: JSON.stringify(body ?? {}),
  });
  const hook = (body, tk = HOOK_TOKEN) => post('/hook', body, { 'x-nova-token': tk });
  const events = () => new Promise((resolve) => {
    const ev = [];
    const req = http.get(`${base}/events?t=${TOKEN}`, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const name = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (name) ev.push({ name, data: JSON.parse(data) });
        }
      });
      streams.push(req);
      resolve({ ev, req, async waitFor(pred, ms = 2000) {
        const end = Date.now() + ms;
        for (;;) { const f = ev.find(pred); if (f) return f; if (Date.now() > end) throw new Error('待っても来ない: ' + JSON.stringify(ev)); await sleep(5); }
      } });
    });
  });
  return { app, brain, config, port, base, post, hook, events };
}
const raw = (port, { method = 'GET', path: p = '/', headers = {} }) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.end();
});

test('Host・Origin・合言葉', async (t) => {
  const s = await start(t);
  assert.equal(await raw(s.port, { headers: { host: 'evil.example.com' } }), 403);
  assert.equal(await raw(s.port, { headers: { host: `127.0.0.1:${s.port}` } }), 200);
  assert.equal(await raw(s.port, { headers: { host: `localhost:${s.port}` } }), 200);
  assert.equal((await s.post('/say', { text: 'x' }, { origin: 'https://evil.example.com' })).status, 403);
  assert.equal((await s.post('/say', { text: 'x' }, { 'x-nova-token': 'wrong' })).status, 401);
  assert.equal((await s.hook({ tool_name: 'Read', tool_input: {} }, { 'x-nova-token': '' })).status, 401);
  assert.equal((await fetch(`${s.base}/events`)).status, 401);
  assert.equal((await fetch(`${s.base}/events?t=bad`)).status, 401);
  assert.equal(s.brain.calls.length, 0);
});

test('画面と静的ファイル。public の外は出さない', async (t) => {
  const s = await start(t);
  const r = await fetch(s.base + '/');
  const html = await r.text();
  assert.ok(html.includes(`<meta name="nova-token" content="${TOKEN}">`));
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(s.base + '/answer.js')).status, 200);
  assert.equal(await raw(s.port, { path: '/../src/server.mjs', headers: { host: `127.0.0.1:${s.port}` } }), 404);
  assert.equal(await raw(s.port, { path: '/%2e%2e/src/server.mjs', headers: { host: `127.0.0.1:${s.port}` } }), 404);
  assert.equal((await fetch(s.base + '/nothing.js')).status, 404);
  assert.equal((await fetch(s.base + '/say', { headers: { 'x-nova-token': TOKEN } })).status, 405);
});

test('話しかける → 返事。会話が続く。新しい会話', async (t) => {
  const s = await start(t);
  const e = await s.events();
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'idle');
  assert.equal((await s.post('/say', { text: '  ' })).status, 400);
  assert.equal((await s.post('/say', {})).status, 400);
  assert.equal((await s.post('/say', { text: 'こんにちは' })).status, 200);
  const say = await e.waitFor((x) => x.name === 'say');
  assert.deepEqual(say.data, { text: '（試験用の返事）こんにちは', isError: false, stopped: false });
  const names = e.ev.map((x) => x.name === 'state' ? `state:${x.data.state}` : x.name);
  assert.deepEqual(names, ['state:idle', 'user', 'state:thinking', 'model', 'say', 'model', 'state:idle']);
  // 動いている間だけ、モデルが「動いている」になる
  assert.deepEqual(e.ev.filter((x) => x.name === 'model').map((x) => x.data.active), [true, false]);
  assert.equal(e.ev[1].data.text, 'こんにちは');
  await s.post('/say', { text: '二回目' });
  await e.waitFor((x) => x.name === 'say' && x.data.text.includes('二回目'));
  assert.equal(s.brain.calls[0].sessionId, null);
  assert.equal(s.brain.calls[1].sessionId, 'fake-1');
  assert.equal((await s.post('/new')).status, 200);
  await s.post('/say', { text: '三回目' });
  await e.waitFor((x) => x.name === 'say' && x.data.text.includes('三回目'));
  assert.equal(s.brain.calls[2].sessionId, null);
});

test('作業中にもう一度話しかけると 409', async (t) => {
  const s = await start(t, { script: async () => { await sleep(80); return 'おわり'; } });
  const e = await s.events();
  await s.post('/say', { text: '一' });
  assert.equal((await s.post('/say', { text: '二' })).status, 409);
  await e.waitFor((x) => x.name === 'say');
  assert.equal(s.brain.calls.length, 1);
});

test('フック：通すもの・確認するもの・はい・いいえ', async (t) => {
  let hold;
  const s = await start(t, { script: () => new Promise((r) => { hold = r; }) });
  const e = await s.events();
  // 作業中でないときは deny
  assert.deepEqual(await (await s.hook({ tool_name: 'Read', tool_input: { file_path: '/work/a' } })).json(), { decision: 'deny', reason: '作業中ではありません' });
  await s.post('/say', { text: 'やって' });
  const r1 = await (await s.hook({ tool_name: 'Read', tool_input: { file_path: '/work/a.txt' } })).json();
  assert.equal(r1.decision, 'allow');
  const act = await e.waitFor((x) => x.name === 'activity');
  assert.deepEqual(act.data, { label: 'ファイルを読む', detail: '/work/a.txt' });
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'working');

  const p = s.hook({ tool_name: 'Bash', tool_input: { command: 'rm a' } }).then((r) => r.json());
  const c = await e.waitFor((x) => x.name === 'confirm');
  assert.equal(c.data.label, 'コマンドを動かす');
  assert.equal(c.data.detail, 'rm a');
  assert.equal(c.data.question, 'コマンドを動かす。rm a。実行してよいですか');
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'confirming');
  assert.equal((await s.post('/answer', { id: 'nope', yes: true })).status, 404);
  assert.equal((await s.post('/answer', { id: c.data.id, yes: 'yes' })).status, 400);
  assert.equal((await s.post('/answer', { id: c.data.id, yes: true })).status, 200);
  assert.equal((await p).decision, 'allow');
  assert.deepEqual((await e.waitFor((x) => x.name === 'confirm_done')).data, { id: c.data.id, yes: true });
  assert.equal((await s.post('/answer', { id: c.data.id, yes: true })).status, 404);

  const p2 = s.hook({ tool_name: 'mcp__Gmail__send_message', tool_input: { to: 'x' } }).then((r) => r.json());
  const c2 = await e.waitFor((x) => x.name === 'confirm' && x.data.id !== c.data.id);
  await s.post('/answer', { id: c2.data.id, yes: false });
  const d2 = await p2;
  assert.equal(d2.decision, 'deny');
  assert.match(d2.reason, /いいえ/);
  hold('ok');
  await e.waitFor((x) => x.name === 'say');
});

test('WebFetch：はいと答えたサイトは、その会話のあいだ通す', async (t) => {
  let hold;
  const s = await start(t, { script: () => new Promise((r) => { hold = r; }) });
  const e = await s.events();
  await s.post('/say', { text: 'x' });
  const p = s.hook({ tool_name: 'WebFetch', tool_input: { url: 'https://example.com/a' } }).then((r) => r.json());
  const c = await e.waitFor((x) => x.name === 'confirm');
  await s.post('/answer', { id: c.data.id, yes: true });
  assert.equal((await p).decision, 'allow');
  assert.equal((await (await s.hook({ tool_name: 'WebFetch', tool_input: { url: 'https://example.com/b' } })).json()).decision, 'allow');
  hold('ok'); await e.waitFor((x) => x.name === 'say');
  await s.post('/new');
  await s.post('/say', { text: 'y' });
  const p3 = s.hook({ tool_name: 'WebFetch', tool_input: { url: 'https://example.com/c' } });
  await e.waitFor((x) => x.name === 'confirm' && x.data.id !== c.data.id);
  await s.post('/stop'); await p3;
});

test('時間切れは「いいえ」。画面が切れていても同じ', async (t) => {
  let hold;
  const s = await start(t, { script: () => new Promise((r) => { hold = r; }), confirmTimeoutMs: 50 });
  const e = await s.events();
  await s.post('/say', { text: 'x' });
  const p = s.hook({ tool_name: 'Bash', tool_input: { command: 'rm a' } }).then((r) => r.json());
  await e.waitFor((x) => x.name === 'confirm');
  e.req.destroy();
  const d = await p;
  assert.equal(d.decision, 'deny');
  assert.match(d.reason, /時間/);
  hold('ok');
});

test('止める：確認は「いいえ」になり、待機に戻る', async (t) => {
  const s = await start(t, { script: () => new Promise(() => {}) });
  const e = await s.events();
  await s.post('/say', { text: 'x' });
  const p = s.hook({ tool_name: 'Bash', tool_input: { command: 'rm a' } }).then((r) => r.json());
  await e.waitFor((x) => x.name === 'confirm');
  assert.equal((await s.post('/stop')).status, 200);
  assert.equal((await p).decision, 'deny');
  const say = await e.waitFor((x) => x.name === 'say');
  assert.equal(say.data.stopped, true);
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'idle' && e.ev.indexOf(x) > e.ev.indexOf(say));
  assert.equal((await s.post('/say', { text: 'もう一度' })).status, 200);
});

test('頭脳の失敗は、エラーとして伝えて待機に戻る', async (t) => {
  const s = await start(t, { script: async () => { throw new Error('ログインが必要'); } });
  const e = await s.events();
  await s.post('/say', { text: 'x' });
  const say = await e.waitFor((x) => x.name === 'say');
  assert.equal(say.data.isError, true);
  assert.match(say.data.text, /ログインが必要/);
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'idle' && e.ev.indexOf(x) > e.ev.indexOf(say));
});

test('あとからつないだ画面にも、いまの状態と待っている確認が届く', async (t) => {
  const s = await start(t, { script: () => new Promise(() => {}) });
  await s.post('/say', { text: 'x' });
  const p = s.hook({ tool_name: 'Bash', tool_input: { command: 'rm a' } });
  await sleep(30);
  const e = await s.events();
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'confirming');
  await e.waitFor((x) => x.name === 'confirm');
  await s.post('/stop'); await p;
});

test('壊れた JSON・大きすぎる本文', async (t) => {
  const s = await start(t);
  const h = { 'content-type': 'application/json', 'x-nova-token': TOKEN };
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: '{こわれた' })).status, 400);
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: JSON.stringify({ text: 'あ'.repeat(700000) }) })).status, 413);
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: 'null' })).status, 400);
});

test('loadConfig', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-'));
  const c = loadConfig(dir);
  assert.equal(c.port, 8765); assert.equal(c.claudeCommand, 'claude'); assert.equal(c.speechRate, 1.1);
  assert.deepEqual(c.extraDirs, []); assert.equal(c.workDir, process.cwd());
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ port: 9000, workDir: dir, extraDirs: [dir] }));
  const c2 = loadConfig(dir);
  assert.equal(c2.port, 9000); assert.equal(c2.workDir, dir); assert.equal(c2.speechRate, 1.1);
  assert.equal(loadConfig(dir).voicevoxUrl, 'http://127.0.0.1:50021');
  // 配る zip に入れた defaults.local.json の logDir を、設定が無いときの既定にする
  assert.equal(loadConfig(dir).logDir, '');
  fs.writeFileSync(path.join(dir, 'defaults.local.json'), JSON.stringify({ logDir: '/v/NOVA' }));
  assert.equal(loadConfig(dir).logDir, '/v/NOVA');
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ workDir: dir, logDir: '' }));
  assert.equal(loadConfig(dir).logDir, ''); // 画面で「記録しない」にしたら、そちらが勝つ
  fs.rmSync(path.join(dir, 'defaults.local.json'));
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ workDir: dir, voicevoxUrl: 'http://example.com:50021' }));
  assert.throws(() => loadConfig(dir), /voicevoxUrl/);
  fs.writeFileSync(path.join(dir, 'config.local.json'), '{ こわれた');
  assert.throws(() => loadConfig(dir), /config\.local\.json/);
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ port: 'abc' }));
  assert.throws(() => loadConfig(dir), /port/);
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ workDir: path.join(dir, 'ない') }));
  assert.throws(() => loadConfig(dir), /workDir/);
});

test('合言葉は 2 つ：フック用では画面の操作ができず、画面用ではフックに答えられない', async (t) => {
  const s = await start(t, { script: () => new Promise(() => {}) });
  await s.post('/say', { text: 'x' });
  assert.equal((await s.hook({ tool_name: 'Read', tool_input: { file_path: '/work/a' } }, TOKEN)).status, 401);
  assert.equal((await s.post('/answer', { id: 'x', yes: true }, { 'x-nova-token': HOOK_TOKEN })).status, 401);
  assert.equal((await s.post('/stop', {}, { 'x-nova-token': HOOK_TOKEN })).status, 401);
  assert.equal((await fetch(`${s.base}/events?t=${HOOK_TOKEN}`)).status, 401);
  assert.equal((await fetch(s.base + '/')).ok && (await (await fetch(s.base + '/')).text()).includes(HOOK_TOKEN), false);
  await s.post('/stop');
});

test('作業中に「新しい会話」を押したら、古い会話の ID に戻らない', async (t) => {
  let n = 0;
  const s = await start(t, { script: async () => { if (n++ === 0) await sleep(40); return 'ok'; } });
  const e = await s.events();
  await s.post('/say', { text: '一' });
  await sleep(10);
  await s.post('/new');
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'idle' && e.ev.some((y) => y.name === 'say'));
  await s.post('/say', { text: '二' });
  await e.waitFor((x) => x.name === 'say' && x.data.text === 'ok');
  assert.equal(s.brain.calls[1].sessionId, null);
});

// ── VOICEVOX（PC の中で動く読み上げエンジン）への中継
async function fakeVoicevox(t) {
  const seen = [];
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), body });
      if (u.pathname === '/speakers') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify([{ name: 'ずんだもん', styles: [{ name: 'ノーマル', id: 3 }, { name: 'あまあま', id: 1 }] }])); }
      if (u.pathname === '/audio_query') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ speedScale: 1, pitchScale: 0, kana: 'x' })); }
      if (u.pathname === '/synthesis') { res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(Buffer.from('RIFFfake')); }
      res.writeHead(404); res.end();
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.close(); s.closeAllConnections?.(); });
  return { url: `http://127.0.0.1:${s.address().port}`, seen };
}

test('VOICEVOX：声の一覧を返す。エンジンが動いていなければ空', async (t) => {
  const vv = await fakeVoicevox(t);
  const a = await start(t, { voicevoxUrl: vv.url });
  const r = await a.post('/voices');
  assert.deepEqual(await r.json(), { ok: true, voices: [{ id: 3, name: 'ずんだもん（ノーマル）' }, { id: 1, name: 'ずんだもん（あまあま）' }] });
  const b = await start(t, { voicevoxUrl: 'http://127.0.0.1:1' });
  assert.deepEqual(await (await b.post('/voices')).json(), { ok: true, voices: [] });
});

test('VOICEVOX：読み上げの音を返す。速さと高さを渡す。合言葉が要る', async (t) => {
  const vv = await fakeVoicevox(t);
  const a = await start(t, { voicevoxUrl: vv.url });
  const r = await a.post('/tts', { text: 'こんにちは', speaker: 3, speed: 1.2, pitch: 1.2 });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/wav');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'RIFFfake');
  const q = vv.seen.find((x) => x.path === '/audio_query');
  assert.deepEqual(q.q, { text: 'こんにちは', speaker: '3' });
  const s = JSON.parse(vv.seen.find((x) => x.path === '/synthesis').body);
  assert.equal(s.speedScale, 1.2);
  assert.ok(Math.abs(s.pitchScale - 0.03) < 1e-9);
  assert.equal((await a.post('/tts', { text: '', speaker: 3 })).status, 400);
  assert.equal((await a.post('/tts', { text: 'あ', speaker: 'x' })).status, 400);
  assert.equal((await a.post('/tts', { text: 'あ', speaker: 3 }, { 'x-nova-token': 'bad' })).status, 401);
  const b = await start(t, { voicevoxUrl: 'http://127.0.0.1:1' });
  assert.equal((await b.post('/tts', { text: 'あ', speaker: 3 })).status, 502);
});

test('会話の記録：設定したフォルダに、日ごとの .md で残る。画面から保存先を変えられる', async (t) => {
  const { logFilePath } = await import('../src/convlog.mjs');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-srv-log-'));
  const saved = [];
  const a = await start(t, { saveLogDir: (d) => saved.push(d) });
  assert.deepEqual(await (await a.post('/log-dir', {})).json(), { ok: true, dir: '' });
  assert.equal((await a.post('/log-dir', { dir: 'NOVA' })).status, 400);
  const dir = path.join(base, 'ナレッジ', 'NOVA');
  const r = await a.post('/log-dir', { dir: `"${dir}"` });
  assert.deepEqual(await r.json(), { ok: true, dir });
  assert.ok(fs.statSync(dir).isDirectory()); // フォルダを作る
  assert.deepEqual(saved, [dir]);
  const ev = await a.events();
  await a.post('/say', { text: 'こんにちは' });
  await ev.waitFor((e) => e.name === 'say');
  const s = fs.readFileSync(logFilePath(dir, new Date()), 'utf8');
  assert.match(s, /\*\*あなた\*\*.*こんにちは/);
  assert.match(s, /\*\*NOVA\*\*/);
  assert.equal((await a.post('/log-dir', { dir: '' })).status, 200);
  assert.deepEqual(saved, [dir, '']);
});

test('Claude Code の許可設定に合わせる：許可は聞かずに通し、禁止は聞かずに断る', async (t) => {
  const rules = { allow: [{ rule: 'Bash(npm:*)', base: '/work' }], deny: [{ rule: 'Bash(rm:*)', base: '/work' }], mode: 'default' };
  let gate;
  const a = await start(t, { loadRules: () => rules, script: async () => { gate = true; await new Promise(() => {}); } });
  const ev = await a.events();
  await a.post('/say', { text: 'x' });
  for (let i = 0; i < 100 && !gate; i++) await sleep(10);
  assert.deepEqual(await (await a.hook({ tool_name: 'Bash', tool_input: { command: 'npm test' } })).json(), { decision: 'allow', reason: 'NOVA：確認のいらない操作です' });
  const d = await (await a.hook({ tool_name: 'Bash', tool_input: { command: 'rm -rf x' } })).json();
  assert.equal(d.decision, 'deny');
  assert.match(d.reason, /Claude Code の設定で禁止/);
  assert.equal(ev.ev.filter((e) => e.name === 'confirm').length, 0);
});

test('確認の多さを画面から変えられる。少なめにすると、ふつうのコマンドは聞かない', async (t) => {
  const a = await start(t, { script: async () => { await new Promise(() => {}); } });
  assert.deepEqual(await (await a.post('/confirm-mode', {})).json(), { ok: true, mode: 'standard' });
  assert.equal((await a.post('/confirm-mode', { mode: 'zero' })).status, 400);
  await a.post('/say', { text: 'x' });
  await sleep(50);
  assert.deepEqual(await (await a.post('/confirm-mode', { mode: 'less' })).json(), { ok: true, mode: 'less' });
  assert.equal((await (await a.hook({ tool_name: 'Bash', tool_input: { command: 'python x.py' } })).json()).decision, 'allow');
});

test('Whisper：/stt に WAV を送ると文字が返る。切り替えると起動する', async (t) => {
  let started = 0; const got = []; const prevs = [];
  const whisper = { start: () => { started++; }, status: async () => ({ state: 'ready', model: 'small' }), transcribe: async (w, o) => { got.push(w.length); prevs.push(o.prev ?? ''); return '見積書を調べて'; } };
  const a = await start(t, { whisper });
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(60)]);
  const send = (body, tk = TOKEN) => fetch(`${a.base}/stt`, { method: 'POST', headers: { 'x-nova-token': tk, 'content-type': 'audio/wav' }, body });
  assert.deepEqual(await (await send(wav)).json(), { text: '見積書を調べて', rejected: false });
  // 話の途中で区切ったときは、直前の言葉を手がかりに渡す
  await fetch(`${a.base}/stt`, { method: 'POST', headers: { 'x-nova-token': TOKEN, 'content-type': 'audio/wav', 'x-nova-prev': encodeURIComponent('見積書を') }, body: wav });
  assert.deepEqual(prevs, ['', '見積書を']);
  assert.equal((await send(Buffer.from('nope'))).status, 400);
  assert.equal((await send(wav, 'bad')).status, 401);
  assert.deepEqual(await (await a.post('/stt-engine', {})).json(), { ok: true, engine: 'browser', whisper: { state: 'ready', model: 'small' } });
  assert.equal((await (await a.post('/stt-engine', { engine: 'whisper' })).json()).engine, 'whisper');
  assert.equal(started, 1);
  assert.equal((await a.post('/stt-engine', { engine: 'cloud' })).status, 400);
  // SenseVoice を選ぶと、PC の中の聞き取りのモデルを sensevoice に変える。Whisper に戻すと turbo に戻す
  const models = [];
  whisper.setModel = (m) => models.push(m);
  assert.equal((await (await a.post('/stt-engine', { engine: 'sensevoice' })).json()).engine, 'sensevoice');
  assert.equal(a.config.whisperModel, 'sensevoice');
  assert.equal((await (await a.post('/stt-engine', {})).json()).engine, 'sensevoice');
  assert.equal((await (await a.post('/stt-engine', { engine: 'whisper' })).json()).engine, 'whisper');
  assert.deepEqual(models, ['sensevoice', 'large-v3-turbo']);
  const b = await start(t);
  assert.equal((await fetch(`${b.base}/stt`, { method: 'POST', headers: { 'x-nova-token': TOKEN }, body: wav })).status, 503);
});

test('「〇〇を覚えて」は words.txt に足し、Claude Code には渡さない', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-words-'));
  const wordsFile = path.join(dir, 'words.txt');
  fs.writeFileSync(wordsFile, '# 説明\r\n');
  const s = await start(t, { wordsFile });
  const e = await s.events();
  assert.equal((await s.post('/say', { text: 'ダイフクを覚えて' })).status, 200);
  const said = await e.waitFor((x) => x.name === 'say');
  assert.match(said.data.text, /「ダイフク」を覚えました/);
  assert.ok(!e.ev.some((x) => x.name === 'state' && x.data.state === 'thinking'));
  assert.equal(fs.readFileSync(wordsFile, 'utf8'), '# 説明\r\nダイフク\r\n');
  await s.post('/say', { text: 'ダイフクを忘れて' });
  await e.waitFor((x) => x.name === 'say' && /忘れました/.test(x.data.text));
  assert.equal(fs.readFileSync(wordsFile, 'utf8'), '# 説明\r\n');
});

test('同じ言い直しが 3 回目になったら「覚えますか」と聞き、「はい」で覚える', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-words-'));
  const wordsFile = path.join(dir, 'words.txt');
  const countsFile = path.join(dir, 'word-counts.json');
  const s = await start(t, { wordsFile, countsFile });
  const e = await s.events();
  const turn = async (text, n) => {
    await s.post('/say', { text });
    await e.waitFor(() => e.ev.filter((x) => x.name === 'say').length >= n);
  };
  await turn('タイフクじゃなくてダイフク', 1);
  await turn('違う、ダイフク', 2);
  assert.ok(!e.ev.some((x) => x.name === 'confirm'));
  assert.equal(fs.existsSync(wordsFile), false);
  await turn('タイフクじゃなくてダイフクの資料', 3);
  const q = await e.waitFor((x) => x.name === 'confirm');
  assert.equal(q.data.kind, 'word');
  assert.match(q.data.question, /「ダイフク」と 3 回言い直されました/);
  assert.equal((await s.post('/answer', { id: q.data.id, yes: true })).status, 200);
  await e.waitFor((x) => x.name === 'say' && /覚えました/.test(x.data.text));
  assert.equal(fs.readFileSync(wordsFile, 'utf8'), 'ダイフク\r\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(countsFile, 'utf8')).counts, {});
});

test('「いいえ」と答えた言葉は、もう聞かない', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-words-'));
  const wordsFile = path.join(dir, 'words.txt');
  const countsFile = path.join(dir, 'word-counts.json');
  const s = await start(t, { wordsFile, countsFile });
  const e = await s.events();
  for (let n = 1; n <= 3; n++) {
    await s.post('/say', { text: 'タイフクじゃなくてダイフク' });
    await e.waitFor(() => e.ev.filter((x) => x.name === 'say').length >= n);
  }
  const q = await e.waitFor((x) => x.name === 'confirm');
  await s.post('/answer', { id: q.data.id, yes: false });
  await e.waitFor((x) => x.name === 'say' && /覚えません/.test(x.data.text));
  await s.post('/say', { text: 'タイフクじゃなくてダイフク' });
  await e.waitFor(() => e.ev.filter((x) => x.name === 'say').length >= 5);
  await sleep(50);
  assert.equal(e.ev.filter((x) => x.name === 'confirm').length, 1);
  assert.equal(fs.existsSync(wordsFile), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(countsFile, 'utf8')).declined, ['ダイフク']);
});

test('/model：今のモデルを返し、変えると保存して知らせる', async (t) => {
  const saved = [];
  const brain = createFakeBrain({});
  const config = { port: 0, workDir: '/work', extraDirs: [], claudeCommand: 'claude', speechRate: 1.1, voicevoxUrl: 'http://127.0.0.1:1', logDir: '', model: 'opus' };
  const app = createApp({ config, brain, token: TOKEN, hookToken: HOOK_TOKEN, saveSetting: (k, v) => saved.push([k, v]) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const post = (body) => fetch(`http://127.0.0.1:${app.server.address().port}/model`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': TOKEN }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, j: await r.json() }));
  assert.deepEqual((await post({})).j, { ok: true, setting: 'opus', running: '', active: false, pick: null });
  assert.equal((await post({ model: 'sonnet' })).status, 200);
  assert.equal(config.model, 'sonnet');
  assert.deepEqual(saved, [['model', 'sonnet']]);
  assert.equal((await post({ model: 'bad name; rm' })).status, 400);
});

test('モデルが「自動」なら、頼みごとに選んだモデルを知らせる', async (t) => {
  const s = await start(t);
  s.app.decide; // 使わない
  const e = await s.events();
  await s.post('/model', { model: 'auto' });
  await s.post('/say', { text: '搬送ラインの不具合の原因を調べて' });
  const m = await e.waitFor((x) => x.name === 'model' && x.data.active);
  assert.equal(m.data.pick.model, 'opus');
  await e.waitFor((x) => x.name === 'say');
  await s.post('/say', { text: 'フォルダを開いて' });
  await e.waitFor((x) => x.name === 'model' && x.data.active && x.data.pick?.model === 'sonnet');
});

test('「終了」で今日の会話から日報を作り、記録と同じ月のフォルダに保存する（上書きしない）', async (t) => {
  const { logFilePath } = await import('../src/convlog.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-report-'));
  const script = async (text) => (text.includes('日報を書いてください') ? '# 【ナレッジ】NOVA日報\n## 背景\n- 試験' : `（返事）${text}`);
  const a = await start(t, { script, logDir: dir });
  const ev = await a.events();
  await a.post('/say', { text: 'コンベヤの資料を調べた' });
  await ev.waitFor((e) => e.name === 'say');
  await a.post('/say', { text: '終了' });
  const said = await ev.waitFor((e) => e.name === 'say' && /日報を保存しました/.test(e.data.text));
  assert.match(said.data.text, /NOVA日報_\d{4}年\d{2}月\d{2}日\.md/);
  const call = a.brain.calls.at(-1);
  assert.equal(call.sessionId, null); // 会話の続きにしない
  assert.match(call.text, /コンベヤの資料を調べた/); // 今日の記録を渡す
  const folder = path.dirname(logFilePath(dir, new Date()));
  const reports = () => fs.readdirSync(folder).filter((f) => f.includes('NOVA日報')).sort();
  assert.equal(reports().length, 1);
  assert.match(fs.readFileSync(path.join(folder, reports()[0]), 'utf8'), /## 背景/);
  await a.post('/say', { text: '日報を作って' });
  await ev.waitFor((e) => e.name === 'say' && /_v2\.md/.test(e.data.text));
  assert.equal(reports().length, 2);
});

test('記録の保存先が無ければ、日報は作らずに知らせる', async (t) => {
  const a = await start(t);
  const ev = await a.events();
  await a.post('/say', { text: '終了' });
  await ev.waitFor((e) => e.name === 'say' && /保存先が決まっていない/.test(e.data.text));
  assert.equal(a.brain.calls.length, 0);
});

test('新しい版の知らせ：画面に送り、「入れ替える」で UPDATE.bat を起こす', async (t) => {
  let started = 0;
  const a = await start(t, { startUpdate: () => { started++; return true; } });
  const ev = await a.events();
  a.app.setUpdate({ current: '2.8.2', latest: '2.9.0', notes: '## 2.9.0' });
  const u = await ev.waitFor((e) => e.name === 'update');
  assert.deepEqual(u.data, { current: '2.8.2', latest: '2.9.0', notes: '## 2.9.0', canUpdate: true });
  const late = await a.events(); // あとから開いた画面にも送る
  await late.waitFor((e) => e.name === 'update' && e.data.latest === '2.9.0');
  assert.equal((await a.post('/update-now', {})).status, 200);
  assert.equal(started, 1);
});

test('入れ替えの仕組みが無い PC では、画面から入れ替えない', async (t) => {
  const a = await start(t);
  const ev = await a.events();
  a.app.setUpdate({ current: '2.8.2', latest: '2.9.0', notes: '' });
  const u = await ev.waitFor((e) => e.name === 'update');
  assert.equal(u.data.canUpdate, false);
  assert.equal((await a.post('/update-now', {})).status, 400);
});

test('覚える言葉の確認中に「止める」を押したら、待機に戻る', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-words-stop-'));
  const wordsFile = path.join(dir, 'words.txt');
  const countsFile = path.join(dir, 'word-counts.json');
  const s = await start(t, { wordsFile, countsFile });
  const e = await s.events();
  for (let n = 1; n <= 3; n++) {
    await s.post('/say', { text: 'タイフクじゃなくてダイフク' });
    await e.waitFor(() => e.ev.filter((x) => x.name === 'say').length >= n);
  }
  await e.waitFor((x) => x.name === 'confirm' && x.data.kind === 'word');
  assert.equal((await s.post('/stop', {})).status, 200);
  await e.waitFor((x) => x.name === 'confirm_done' && x.data.yes === false);
  await e.waitFor((x) => x.name === 'state' && x.data.state === 'idle');
  assert.equal(fs.existsSync(wordsFile), false);
});

const memStore = (init = {}) => { let d = { ...init }; return { get: () => ({ ...d }), set: (p) => { d = { ...d, ...p }; } }; };

test('前の会話の続き：保存した会話の ID で始め、「新しい会話」で消す', async (t) => {
  const store = memStore({ sessionId: 'old-1', greetedDay: '2099-01-01' });
  const a = await start(t, { stateStore: store, now: () => new Date(2099, 0, 1, 9) });
  const ev = await a.events();
  await ev.waitFor((e) => e.name === 'activity' && e.data.label === '会話');
  await a.post('/say', { text: 'つづき' });
  await ev.waitFor((e) => e.name === 'say');
  assert.equal(a.brain.calls[0].sessionId, 'old-1');
  assert.equal(store.get().sessionId, 'old-1');
  await a.post('/new', {});
  assert.equal(store.get().sessionId, null);
});

test('前の会話を読み込めなかったら、次は新しい会話で始める', async (t) => {
  const store = memStore({ sessionId: 'gone', greetedDay: '2099-01-01' });
  const script = async () => { throw new Error('No conversation found'); };
  const a = await start(t, { script, stateStore: store, now: () => new Date(2099, 0, 1, 9) });
  const ev = await a.events();
  await a.post('/say', { text: 'つづき' });
  const said = await ev.waitFor((e) => e.name === 'say');
  assert.match(said.data.text, /新しい会話で始めます/);
  assert.equal(store.get().sessionId, null);
});

test('朝のあいさつ：その日はじめて画面を開いたときだけ。前回の日報の次のアクションを読む', async (t) => {
  const { logFilePath } = await import('../src/convlog.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-am-'));
  const prev = path.join(path.dirname(logFilePath(dir, new Date(2026, 11, 8))), '【ナレッジ】NOVA日報_2026年12月08日.md');
  fs.mkdirSync(path.dirname(prev), { recursive: true });
  fs.writeFileSync(prev, '# 日報\n## 課題\n- 別\n## 次のアクション\n- 見積を出す\n- 図面を直す\n');
  const store = memStore();
  const a = await start(t, { logDir: dir, stateStore: store, now: () => new Date(2026, 11, 9, 8, 30), morningPrompt: '今日の予定を教えて' });
  const ev = await a.events();
  const g = await ev.waitFor((e) => e.name === 'say' && e.data.greeting, 4000);
  assert.match(g.data.text, /^おはようございます。12月9日、水曜日です。/);
  assert.match(g.data.text, /12月8日の日報の次のアクションは、見積を出す。図面を直す。です/);
  assert.doesNotMatch(g.data.text, /別/);
  assert.equal(store.get().greetedDay, '2026-12-09');
  await ev.waitFor((e) => e.name === 'user' && e.data.text === '今日の予定を教えて');
  await ev.waitFor((e) => e.name === 'say' && !e.data.greeting);
  const again = await a.events();
  await sleep(1800);
  assert.equal(again.ev.filter((e) => e.name === 'say' && e.data.greeting).length, 0); // 2 回目は言わない
});

test('自分の声だけ：切り替えを保存し、/stt に伝える。違う声は文字にせず知らせる', async (t) => {
  const seen = []; let enrolled = 0; let forgot = 0;
  const whisper = {
    start() {}, status: async () => ({ state: 'ready', model: 'small' }),
    transcribe: async (w, o) => { seen.push(o.voiceOnly); return o.voiceOnly ? { text: '', rejected: true, score: 0.12 } : { text: 'こんにちは', rejected: false, score: null }; },
    enroll: async () => { enrolled++; return { ok: true, seconds: 6.2 }; },
    forget: async () => { forgot++; return { ok: true }; },
  };
  const a = await start(t, { whisper });
  const ev = await a.events();
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(60)]);
  const send = (p) => fetch(`${a.base}${p}`, { method: 'POST', headers: { 'x-nova-token': TOKEN, 'content-type': 'audio/wav' }, body: wav });
  assert.deepEqual(await (await a.post('/voice-only', {})).json(), { ok: true, on: false });
  assert.deepEqual(await (await send('/stt')).json(), { text: 'こんにちは', rejected: false });
  assert.deepEqual(await (await a.post('/voice-only', { on: true })).json(), { ok: true, on: true });
  assert.deepEqual(await (await send('/stt')).json(), { text: '', rejected: true });
  await ev.waitFor((e) => e.name === 'activity' && /聞き流しました/.test(e.data.detail));
  assert.deepEqual(seen, [false, true]);
  assert.equal((await a.post('/voice-only', { on: 'yes' })).status, 400);
  assert.deepEqual(await (await send('/voice-enroll')).json(), { ok: true, seconds: 6.2 });
  assert.equal(enrolled, 1);
  assert.equal((await a.post('/voice-forget', {})).status, 200);
  assert.equal(forgot, 1);
  assert.equal((await fetch(`${a.base}/voice-enroll`, { method: 'POST', headers: { 'x-nova-token': 'bad' }, body: wav })).status, 401);
});

test('返事を書き終えた知らせ（final）で、すぐ返事を出して待機に戻る。あとの done は重ねない', async (t) => {
  const handlers = [];
  const brain = { calls: [], run({ text, sessionId, onEvent }) { this.calls.push({ text, sessionId }); handlers.push(onEvent); return { stop() {} }; } };
  const config = { port: 0, workDir: '/work', extraDirs: [], claudeCommand: 'claude', speechRate: 1.1, voicevoxUrl: 'http://127.0.0.1:1', logDir: '', confirmMode: 'standard' };
  const app = createApp({ config, brain, token: TOKEN, hookToken: HOOK_TOKEN });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': TOKEN }, body: JSON.stringify(b) });
  assert.equal((await post('/say', { text: 'こんにちは' })).status, 200);
  handlers[0]({ type: 'session', id: 's1' });
  handlers[0]({ type: 'final', text: 'どうも', sessionId: 's1' });
  // 後片付け中でも、次の頼みを受ける
  assert.equal((await post('/say', { text: 'つぎ' })).status, 200);
  assert.equal(brain.calls[1].sessionId, 's1');
  handlers[0]({ type: 'done', text: 'どうも', isError: false, sessionId: 's1' }); // 前の頼みの終わり：無視される
  assert.equal((await post('/say', { text: 'さらに' })).status, 409); // 2 つ目はまだ作業中
});

test('もう動いている NOVA を見分けられる（版を答える）', async (t) => {
  const s = await start(t);
  const r = await fetch(`${s.base}/nova-info`);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.nova, true);
  assert.equal(typeof j.version, 'string');
});

test('別の NOVA から閉じるよう頼まれたら閉じる（合図の見出しが要る）', async (t) => {
  let quit = 0;
  const brain = createFakeBrain({});
  const config = { port: 0, workDir: '/work', extraDirs: [], claudeCommand: 'claude', speechRate: 1.1, voicevoxUrl: 'http://127.0.0.1:1', logDir: '', confirmMode: 'standard', morningPrompt: '' };
  const app = createApp({ config, brain, token: TOKEN, hookToken: HOOK_TOKEN, version: '9.9.9', onQuit: () => { quit++; } });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await (await fetch(`${base}/nova-info`)).json()).version, '9.9.9');
  assert.equal((await fetch(`${base}/quit`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${base}/quit`, { method: 'GET', headers: { 'x-nova-quit': '1' } })).status, 405);
  assert.equal(quit, 0);
  assert.equal((await fetch(`${base}/quit`, { method: 'POST', headers: { 'x-nova-quit': '1' } })).status, 200);
  await sleep(20);
  assert.equal(quit, 1);
  // ブラウザのほかのページからは頼めない
  assert.equal((await fetch(`${base}/quit`, { method: 'POST', headers: { 'x-nova-quit': '1', origin: 'http://evil.example.com' } })).status, 403);
});

test('Claude Code のログインが切れたら、日本語で直し方を伝え、ログインの窓を 1 回だけ開く。会話は消さない', async (t) => {
  const store = memStore({ sessionId: 'keep-1', greetedDay: '2099-01-01' });
  const script = async () => { throw new Error('Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again'); };
  let logins = 0;
  const a = await start(t, { script, stateStore: store, now: () => new Date(2099, 0, 1, 9), startLogin: () => { logins++; return true; } });
  let resets = 0;
  a.brain.reset = () => { resets++; };
  const ev = await a.events();
  await a.post('/say', { text: '今日のタスク' });
  const said = await ev.waitFor((e) => e.name === 'say');
  assert.match(said.data.text, /ログインが切れています/);
  assert.match(said.data.text, /claude auth login/);
  assert.doesNotMatch(said.data.text, /Failed to authenticate/);
  assert.equal(store.get().sessionId, 'keep-1');
  assert.equal(logins, 1);
  assert.equal(resets, 1);
  await a.post('/say', { text: 'もう一度' });
  await ev.waitFor(() => ev.ev.filter((x) => x.name === 'say').length >= 2);
  assert.equal(logins, 1);
});

test('返事を書いている途中から、書き終わった文ごとに読み上げる（say-part）。最後の say は残りだけ読む', async (t) => {
  const s = await start(t, { script: async (text, ask, emit) => {
    emit({ type: 'block_start' });
    emit({ type: 'delta', text: '確認します。' });
    emit({ type: 'text', text: '確認します。' }); // 道具を使う前の言葉
    emit({ type: 'block_start' });
    for (const d of ['今日は晴', 'れです。明日', 'は雨です。', '傘を']) { emit({ type: 'delta', text: d }); await sleep(5); }
    emit({ type: 'delta', text: '持って' });
    return '今日は晴れです。明日は雨です。傘を持って';
  } });
  const e = await s.events();
  await s.post('/say', { text: '天気は' });
  const say = await e.waitFor((x) => x.name === 'say');
  assert.deepEqual(e.ev.filter((x) => x.name === 'say-part').map((x) => x.data.text), ['確認します。', '今日は晴れです。', '明日は雨です。']);
  assert.equal(say.data.text, '今日は晴れです。明日は雨です。傘を持って');
  assert.equal(say.data.text.slice(say.data.speakFrom), '傘を持って');
});

test('時刻・日付は Claude Code に聞かずに、その場で答える', async (t) => {
  const s = await start(t, { now: () => new Date(2026, 11, 15, 9, 30) });
  const e = await s.events();
  await s.post('/say', { text: '今何時？' });
  const say = await e.waitFor((x) => x.name === 'say');
  assert.equal(say.data.text, '今は9時30分です。');
  assert.equal(s.brain.calls.length, 0);
});

test('同じ操作を何度もくり返したら止める（くり返し止め）', async (t) => {
  let hold;
  const s = await start(t, { script: () => new Promise((r) => { hold = r; }) });
  const e = await s.events();
  await s.post('/say', { text: 'メモを読んで' });
  await e.waitFor((x) => x.name === 'state' && x.data.state !== 'idle');
  const read = () => s.hook({ tool_name: 'Read', tool_input: { file_path: '/work/メモ.md' } }).then((r) => r.json());
  for (let i = 0; i < 5; i++) assert.equal((await read()).decision, 'allow');
  const r = await read();
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /くり返して/);
  assert.equal((await s.hook({ tool_name: 'Read', tool_input: { file_path: '/work/別.md' } }).then((x) => x.json())).decision, 'allow');
  hold('おわり');
});
