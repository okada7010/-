// くわしく調べる道具の下請け：DWG を DXF に変換し、調べた数字を返す（別スレッド。時間切れ・メモリ不足のときは親が作り直す）
import { parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { isDwg } from '../src/core/dxfin.js';
import { probeDxf } from './probe.mjs';

const dwgDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dwg');
let mod = null;
async function load() {
  if (!mod) {
    const glue = await import(pathToFileURL(join(dwgDir, 'libredwg-web.js')).href);
    mod = await glue.default({ locateFile: name => join(dwgDir, name), print() {}, printErr() {} });
  }
  return mod;
}
const fail = (result, message) => Object.assign(new Error(message), { result });

parentPort.on('message', async ({ id, file }) => {
  const row = { result: '', why: '' };
  try {
    let bytes = new Uint8Array(readFileSync(file));
    row.size = bytes.length;
    // 途中経過を親に知らせる（時間切れ・メモリ不足のときも、どこまで進んだかを残すため）
    const note = stage => parentPort.postMessage({ id, stage, part: { size: row.size, ver: row.ver, dxfSize: row.dxfSize, convMs: row.convMs } });
    note('変換の途中');
    if (!bytes.length) throw fail('読めない', 'ファイルが空');
    if (isDwg(bytes)) {
      row.ver = new TextDecoder('latin1').decode(bytes.subarray(0, 6));
      const t0 = Date.now();
      let m;
      try { m = await load(); } catch (err) { throw fail('道具の誤り', `変換の部品を読み込めない：${String((err && err.message) || err)}`); }
      const rm = name => { try { if (m.FS.analyzePath(name, false).exists) m.FS.unlink(name); } catch (e) { /* 消せなくてもよい */ } };
      let out = null, code = 0;
      try {
        m.FS.writeFile('in.dwg', bytes);
        code = m.dwg_write_dxf('in.dwg', 'out.dxf');
        out = m.FS.analyzePath('out.dxf', false).exists ? m.FS.readFile('out.dxf') : null;
      } catch (err) { row.trap = true; throw fail('変換できない', '変換の途中で止まった'); } finally { rm('in.dwg'); rm('out.dxf'); }
      if (!out || !out.length || code >= 128) throw fail('変換できない', `コード ${code}`);
      if (code) row.why = `変換のコード ${code}（読めない部分あり）`;
      bytes = out;
      row.dxfSize = bytes.length; row.convMs = Date.now() - t0;
    }
    note('解析の途中');
    const dwgVer = row.ver;
    Object.assign(row, probeDxf(bytes));
    if (dwgVer) row.ver = dwgVer;
    row.result = '調べた';
  } catch (err) {
    row.result = err.result || (/多すぎ/.test(err.message) ? '多すぎて調べきれない' : '読めない');
    row.why = [row.why, String(err.message || err).slice(0, 200)].filter(Boolean).join('／');
  }
  parentPort.postMessage({ id, row });
});
