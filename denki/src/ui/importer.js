// DXF・DWG の読み込みを、画面とは別の処理（Worker）で進める。
// - DWG は、変換用の Worker（dwgload.js）で DXF にしてから、読む用の Worker に渡す（変換用の記憶は、変換が済んだら手放す）
// - 読む用の Worker は、読み込みの画面を閉じるまで生かしておく（シートを選んでから、その分だけ形にするため）
// - Worker を始められないとき（古いブラウザなど）は、画面の側で読む（そのときは 20MB まで）
import { openDxf, buildSheets, convertTimeout } from '../core/dxfjob.js';
import { isDwg, DXF_MAX_BYTES } from '../core/dxfin.js';
import { dwgToDxf } from './dwgload.js';

// 作るとき（build.mjs）に、Worker の中身（src/worker/dxfworker.js をまとめたもの）が入る
const WORKER_SRC = typeof __DXF_WORKER__ === 'string' ? __DXF_WORKER__ : '';
// 選べるファイルの大きさ（別の処理で読むとき）。これを超えると、ブラウザの記憶に収まらないことが多い
export const IMPORT_MAX_BYTES = 600 * 1024 * 1024;
const PING_MS = 4000;
const mkErr = (code, message) => { const e = new Error(message); e.code = code; return e; };
const CANCELLED = () => mkErr('cancelled', 'やめました');
// 読む・調べるのを待つ時間：大きさに合わせて延ばす（1MB あたり 3 秒。短くても 2 分、長くても 15 分）
const openTimeout = bytes => Math.min(900_000, Math.max(120_000, Math.round(bytes / 1048576 * 3) * 1000));

// 読む用の Worker とのやり取り。call(op, 中身, 渡すバッファ, { timeoutMs, onStage }) → Promise
function startWorker() {
  if (!WORKER_SRC || typeof Worker !== 'function') return null;
  let url, worker;
  try {
    url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    worker = new Worker(url);
  } catch (err) { if (url) URL.revokeObjectURL(url); return null; }
  let seq = 0, dead = false;
  const waiting = new Map();
  const fail = err => { for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(err); } waiting.clear(); };
  const kill = () => { if (dead) return; dead = true; worker.terminate(); URL.revokeObjectURL(url); };
  worker.onmessage = e => {
    const d = e.data || {}, w = waiting.get(d.id);
    if (!w) return;
    if (d.stage) { if (w.onStage) w.onStage(d.stage); return; }
    clearTimeout(w.timer); waiting.delete(d.id);
    if (d.ok) w.resolve(d); else w.reject(mkErr('failed', d.error || '読み込めませんでした'));
  };
  worker.onerror = e => { if (e && e.preventDefault) e.preventDefault(); kill(); fail(mkErr('crashed', '読み込みの途中で止まりました（図面が大きすぎて、記憶が足りないのかもしれません）')); };
  return {
    call(op, body = {}, transfer = [], { timeoutMs = 120_000, onStage } = {}) {
      if (dead) return Promise.reject(mkErr('crashed', '読み込みの処理が止まっています'));
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => { waiting.delete(id); kill(); reject(mkErr('crashed', '時間がかかりすぎたので、止めました')); }, timeoutMs);
        waiting.set(id, { resolve, reject, timer, onStage });
        worker.postMessage({ id, op, ...body }, transfer);
      });
    },
    kill() { kill(); fail(CANCELLED()); }
  };
}

// 読み込みを始める。返すのは { opened: Promise<info>, build(opts): Promise<{drafts, empty, total}>, cancel(), close() }
// info には fromDwg（DWG を変換して読んだ）・inWorker（別の処理で読んだ）も入る
export function startImport(bytes, { onStage = () => {} } = {}) {
  const abort = new AbortController();
  let worker = null, local = null, closed = false;
  const check = () => { if (closed) throw CANCELLED(); };
  const opened = (async () => {
    let fromDwg = false;
    if (isDwg(bytes)) {
      onStage('convert');
      // 変換の誤りには印（dwg）を付ける：画面で、DXF にする手順を案内するため
      try { bytes = await dwgToDxf(bytes, { timeoutMs: convertTimeout(bytes.length), signal: abort.signal }); } catch (err) { err.dwg = true; throw err; }
      fromDwg = true;
      check();
    }
    // 先に、Worker が動くか確かめる（動かなければ、バイト列を渡す前に画面の側へ切り替える）
    worker = startWorker();
    if (worker) {
      try { await worker.call('ping', {}, [], { timeoutMs: PING_MS }); } catch (err) { if (err.code === 'cancelled') throw err; worker.kill(); worker = null; }
      check();
    }
    if (worker) {
      const size = bytes.length;
      // バイト列は写さずに渡す（大きな図面で、記憶を二重に使わないように）
      const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
      bytes = null;
      const r = await worker.call('open', { bytes: buf }, [buf.buffer], { timeoutMs: openTimeout(size), onStage });
      return { ...r.info, fromDwg, inWorker: true };
    }
    onStage('parse');
    // 画面を描き直す間を空けてから、画面の側で読む
    await new Promise(r => setTimeout(r, 30));
    check();
    local = openDxf(bytes, { maxBytes: DXF_MAX_BYTES });
    return { ...local.info, fromDwg, inWorker: false };
  })();
  const stop = () => { closed = true; abort.abort(); if (worker) worker.kill(); local = null; };
  return {
    opened,
    async build(opts) {
      check();
      if (worker) return (await worker.call('build', { opts }, [], { timeoutMs: 600_000 })).result;
      if (!local) throw mkErr('failed', '先にファイルを開いてください');
      return buildSheets(local, opts);
    },
    cancel: stop,
    close: stop
  };
}
