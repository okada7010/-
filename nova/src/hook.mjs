#!/usr/bin/env node
// Claude Code の PreToolUse フック。道具を使う前に必ず呼ばれ、NOVA のサーバーに可否を聞く。
// サーバーに聞けないときは、必ず「deny」にする。
import http from 'node:http';

const DENY_REASON = 'NOVA のサーバーに確認できませんでした';
let finished = false;

function finish(decision, reason) {
  if (finished) return;
  finished = true;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason },
  }) + '\n', () => process.exit(0));
}
const deny = () => finish('deny', DENY_REASON);

const port = Number(process.env.NOVA_PORT);
const token = process.env.NOVA_TOKEN;
setTimeout(deny, 110_000).unref();

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('error', deny);
process.stdin.on('end', () => {
  let j;
  try { j = JSON.parse(input); } catch { return deny(); }
  if (!j || typeof j !== 'object' || !Number.isInteger(port) || port <= 0 || !token) return deny();
  const body = JSON.stringify({ tool_name: j.tool_name, tool_input: j.tool_input });
  const req = http.request({
    host: '127.0.0.1', port, path: '/hook', method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-nova-token': token },
  }, (res) => {
    let out = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { out += d; });
    res.on('end', () => {
      if (res.statusCode !== 200) return deny();
      try {
        const r = JSON.parse(out);
        if (r.decision === 'allow' || r.decision === 'deny') return finish(r.decision, String(r.reason ?? ''));
      } catch { /* 下で deny */ }
      deny();
    });
    res.on('error', deny);
  });
  req.on('error', deny);
  req.end(body);
});
