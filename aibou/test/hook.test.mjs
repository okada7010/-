import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../src/hook.mjs', import.meta.url));

function runHook(env, input = { tool_name: 'Read', tool_input: { file_path: 'a' } }) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [HOOK], { env: { ...process.env, ...env } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
    p.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}
function serve(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}
const decision = (out) => JSON.parse(out).hookSpecificOutput;

test('allow / deny をそのまま伝える。合言葉と中身を送る', async () => {
  let seen;
  const s = await serve((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }).on('end', () => {
      seen = { url: req.url, token: req.headers['x-aibou-token'], body: JSON.parse(b) };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(seen.body.tool_name === 'Write' ? { decision: 'deny', reason: 'いいえ' } : { decision: 'allow', reason: 'ok' }));
    });
  });
  const env = { AIBOU_PORT: String(s.address().port), AIBOU_TOKEN: 'tk' };
  const a = await runHook(env);
  assert.equal(a.code, 0);
  assert.equal(decision(a.out).hookEventName, 'PreToolUse');
  assert.equal(decision(a.out).permissionDecision, 'allow');
  assert.deepEqual(seen, { url: '/hook', token: 'tk', body: { tool_name: 'Read', tool_input: { file_path: 'a' } } });
  const d = await runHook(env, { tool_name: 'Write', tool_input: {} });
  assert.equal(decision(d.out).permissionDecision, 'deny');
  assert.equal(decision(d.out).permissionDecisionReason, 'いいえ');
  s.close();
});

test('500・おかしな答え・サーバーなし・壊れた入力・環境変数なしは deny', async () => {
  const s500 = await serve((req, res) => { res.statusCode = 500; res.end('x'); });
  const sBad = await serve((req, res) => { res.end(JSON.stringify({ decision: 'maybe' })); });
  const sTxt = await serve((req, res) => { res.end('not json'); });
  const cases = [
    await runHook({ AIBOU_PORT: String(s500.address().port), AIBOU_TOKEN: 't' }),
    await runHook({ AIBOU_PORT: String(sBad.address().port), AIBOU_TOKEN: 't' }),
    await runHook({ AIBOU_PORT: String(sTxt.address().port), AIBOU_TOKEN: 't' }),
    await runHook({ AIBOU_PORT: '1', AIBOU_TOKEN: 't' }),
    await runHook({ AIBOU_PORT: String(s500.address().port), AIBOU_TOKEN: 't' }, 'こわれた'),
    await runHook({ AIBOU_PORT: '', AIBOU_TOKEN: '' }),
  ];
  for (const c of cases) {
    assert.equal(decision(c.out).permissionDecision, 'deny');
    assert.match(decision(c.out).permissionDecisionReason, /相棒のサーバーに確認できませんでした/);
  }
  s500.close(); sBad.close(); sTxt.close();
});
