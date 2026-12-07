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

async function start(t, { script, confirmTimeoutMs = 60000 } = {}) {
  const brain = createFakeBrain(script ? { script } : {});
  const config = { port: 0, workDir: '/work', extraDirs: [], claudeCommand: 'claude', speechRate: 1.1 };
  const app = createApp({ config, brain, token: TOKEN, hookToken: HOOK_TOKEN, confirmTimeoutMs });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const streams = [];
  t.after(() => { streams.forEach((s) => s.destroy()); app.close(); });
  const post = (p, body, headers = {}) => fetch(base + p, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-aibou-token': TOKEN, ...headers }, body: JSON.stringify(body ?? {}),
  });
  const hook = (body, tk = HOOK_TOKEN) => post('/hook', body, { 'x-aibou-token': tk });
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
  return { app, brain, port, base, post, hook, events };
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
  assert.equal((await s.post('/say', { text: 'x' }, { 'x-aibou-token': 'wrong' })).status, 401);
  assert.equal((await s.hook({ tool_name: 'Read', tool_input: {} }, { 'x-aibou-token': '' })).status, 401);
  assert.equal((await fetch(`${s.base}/events`)).status, 401);
  assert.equal((await fetch(`${s.base}/events?t=bad`)).status, 401);
  assert.equal(s.brain.calls.length, 0);
});

test('画面と静的ファイル。public の外は出さない', async (t) => {
  const s = await start(t);
  const r = await fetch(s.base + '/');
  const html = await r.text();
  assert.ok(html.includes(`<meta name="aibou-token" content="${TOKEN}">`));
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(s.base + '/answer.js')).status, 200);
  assert.equal(await raw(s.port, { path: '/../src/server.mjs', headers: { host: `127.0.0.1:${s.port}` } }), 404);
  assert.equal(await raw(s.port, { path: '/%2e%2e/src/server.mjs', headers: { host: `127.0.0.1:${s.port}` } }), 404);
  assert.equal((await fetch(s.base + '/nothing.js')).status, 404);
  assert.equal((await fetch(s.base + '/say', { headers: { 'x-aibou-token': TOKEN } })).status, 405);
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
  assert.deepEqual(names, ['state:idle', 'user', 'state:thinking', 'say', 'state:idle']);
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
  const h = { 'content-type': 'application/json', 'x-aibou-token': TOKEN };
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: '{こわれた' })).status, 400);
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: JSON.stringify({ text: 'あ'.repeat(700000) }) })).status, 413);
  assert.equal((await fetch(s.base + '/say', { method: 'POST', headers: h, body: 'null' })).status, 400);
});

test('loadConfig', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aibou-'));
  const c = loadConfig(dir);
  assert.equal(c.port, 8765); assert.equal(c.claudeCommand, 'claude'); assert.equal(c.speechRate, 1.1);
  assert.deepEqual(c.extraDirs, []); assert.equal(c.workDir, process.cwd());
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ port: 9000, workDir: dir, extraDirs: [dir] }));
  const c2 = loadConfig(dir);
  assert.equal(c2.port, 9000); assert.equal(c2.workDir, dir); assert.equal(c2.speechRate, 1.1);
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
  assert.equal((await s.post('/answer', { id: 'x', yes: true }, { 'x-aibou-token': HOOK_TOKEN })).status, 401);
  assert.equal((await s.post('/stop', {}, { 'x-aibou-token': HOOK_TOKEN })).status, 401);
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
