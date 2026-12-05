// まとめて確認の下請け：DWG を DXF に変換する（別スレッド。時間切れのときは親が止める）
import { parentPort } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const dwgDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dwg');
let mod = null;
async function load() {
  if (!mod) {
    const glue = await import(pathToFileURL(join(dwgDir, 'libredwg-web.js')).href);
    mod = await glue.default({ locateFile: name => join(dwgDir, name), print() {}, printErr() {} });
  }
  return mod;
}

parentPort.on('message', async ({ id, bytes }) => {
  let m;
  try { m = await load(); } catch (err) { parentPort.postMessage({ id, load: String((err && err.message) || err) }); return; }
  const rm = name => { try { if (m.FS.analyzePath(name, false).exists) m.FS.unlink(name); } catch (e) { /* 消せなくてもよい */ } };
  try {
    m.FS.writeFile('in.dwg', bytes);
    const code = m.dwg_write_dxf('in.dwg', 'out.dxf');
    const out = m.FS.analyzePath('out.dxf', false).exists ? m.FS.readFile('out.dxf') : null;
    if (!out || !out.length || code >= 128) parentPort.postMessage({ id, fail: `コード ${code}` });
    else { const copy = out.slice(); parentPort.postMessage({ id, dxf: copy, code }, [copy.buffer]); }
  } catch (err) { parentPort.postMessage({ id, fail: '変換の途中で止まった', trap: true }); } finally { rm('in.dwg'); rm('out.dxf'); }
});
