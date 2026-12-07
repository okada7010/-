// DWG を DXF に変換する（LibreDWG の WebAssembly 版。GPL-3.0）。
// 部品（dwg/libredwg-web.js・libredwg-web.wasm、約 8MB）は、DWG を選んだときにだけ読み込む。
// 変換は画面とは別の所（Worker）で行う：壊れた DWG で画面が固まらないよう、時間で打ち切れる。
// 終わったら Worker ごと片づけるので、変換用のメモリ（1GB の枠）を持ち続けない。
// index.html だけを手元で開いたとき（file://）は読み込めない → 手順を案内する。

const WORKER_SRC = `
self.onmessage = async e => {
  const { base, bytes } = e.data;
  let m;
  try {
    const mod = await import(base + 'libredwg-web.js');
    m = await mod.default({ locateFile: name => base + name, print() {}, printErr() {} });
  } catch (err) { self.postMessage({ load: String((err && err.message) || err) }); return; }
  try {
    m.FS.writeFile('in.dwg', bytes);
    const code = m.dwg_write_dxf('in.dwg', 'out.dxf');
    const out = m.FS.analyzePath('out.dxf', false).exists ? m.FS.readFile('out.dxf') : null;
    // 128 以上は重大な誤り（LibreDWG の DWG_ERR_CRITICAL）。それ未満は、読めない部分があっても続けられる
    if (!out || !out.length || code >= 128) { self.postMessage({ fail: 'この DWG は変換できませんでした（コード ' + code + '）' }); return; }
    // 変換用の記憶（wasm）の上にあるときだけ写す（写さずに渡せるなら、大きな図面で記憶を二重に使わない）
    const copy = m.HEAPU8 && out.buffer === m.HEAPU8.buffer ? out.slice() : out;
    self.postMessage({ dxf: copy }, [copy.buffer]);
  } catch (err) { self.postMessage({ fail: '変換の途中で止まりました' }); }
};`;

const mkErr = (code, message) => { const e = new Error(message); e.code = code; return e; };
export const DWG_TIMEOUT_MS = 45000;

// DWG のバイト列 → DXF のバイト列。失敗は Error（code：'unavailable'＝この開き方では使えない、
// 'loadfail'＝部品を読み込めない、'failed'＝変換できない・時間切れ、'cancelled'＝途中でやめた）
// signal（AbortSignal）を渡すと、途中でやめられる
export function dwgToDxf(bytes, { timeoutMs = DWG_TIMEOUT_MS, signal } = {}) {
  // ファイルを直接開いたとき（file://）は、ブラウザの決まりで部品を読み込めない
  if (location.protocol === 'file:') return Promise.reject(mkErr('unavailable', 'file:// では読み込めません'));
  if (signal && signal.aborted) return Promise.reject(mkErr('cancelled', 'やめました'));
  return new Promise((resolve, reject) => {
    const base = new URL('dwg/', document.baseURI).href;
    let url, worker;
    try {
      url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
      worker = new Worker(url, { type: 'module' });
    } catch (err) { if (url) URL.revokeObjectURL(url); reject(mkErr('loadfail', String((err && err.message) || err))); return; }
    let timer = null;
    const onAbort = () => done(reject, mkErr('cancelled', 'やめました'));
    const done = (fn, v) => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); worker.terminate(); URL.revokeObjectURL(url); fn(v); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => done(reject, mkErr('failed', '変換に時間がかかりすぎたので、止めました')), timeoutMs);
    worker.onmessage = e => {
      const d = e.data || {};
      if (d.dxf) done(resolve, d.dxf instanceof Uint8Array ? d.dxf : new Uint8Array(d.dxf));
      else if (d.fail) done(reject, mkErr('failed', d.fail));
      else done(reject, mkErr('loadfail', d.load || '読み込めませんでした'));
    };
    worker.onerror = e => done(reject, mkErr('loadfail', (e && e.message) || 'Worker を始められませんでした'));
    worker.postMessage({ base, bytes });
  });
}
