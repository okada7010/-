import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { whoIsOnPort, askToQuit } from '../src/already.mjs';

async function serve(t, handler) {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  return s.address().port;
}
const freePort = (port) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(port, '127.0.0.1', () => s.close(() => r(true))); });

test('新しい NOVA は版を答える', async (t) => {
  const port = await serve(t, (req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ nova: true, version: '2.12.3' })); });
  assert.deepEqual(await whoIsOnPort(port), { kind: 'nova', version: '2.12.3' });
});

test('古い NOVA は画面の印で見分ける', async (t) => {
  const port = await serve(t, (req, res) => {
    if (req.url === '/nova-info') { res.writeHead(404); return res.end(); }
    res.end('<meta name="nova-token" content="abc">');
  });
  assert.equal((await whoIsOnPort(port)).kind, 'old-nova');
});

test('ほかのアプリなら other', async (t) => {
  const port = await serve(t, (req, res) => { res.end('hello'); });
  assert.equal((await whoIsOnPort(port)).kind, 'other');
});

test('閉じてもらい、空くまで待つ', async (t) => {
  let s;
  const port = await new Promise((r) => {
    s = http.createServer((req, res) => {
      if (req.url === '/quit' && req.headers['x-nova-quit'] === '1') { res.end('{}'); setTimeout(() => { s.closeAllConnections(); s.close(); }, 50); return; }
      res.writeHead(403); res.end();
    });
    s.listen(0, '127.0.0.1', () => r(s.address().port));
  });
  assert.equal(await askToQuit(port, { isFree: () => freePort(port), waitMs: 3000 }), true);
});

test('閉じてくれなければ false', async (t) => {
  const port = await serve(t, (req, res) => { res.writeHead(403); res.end(); });
  assert.equal(await askToQuit(port, { isFree: () => freePort(port), waitMs: 300 }), false);
});
