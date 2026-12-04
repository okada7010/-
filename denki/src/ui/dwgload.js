// DWG を DXF に変換する（LibreDWG の WebAssembly 版。GPL-3.0）。
// 部品（dwg/libredwg-web.js・libredwg-web.wasm、約 8MB）は、DWG を選んだときにだけ読み込む。
// index.html だけを手元で開いたとき（file://）や、dwg フォルダが無い所では読み込めない → 手順を案内する。

let ready = null; // 読み込み済みの部品（Promise）

function load() {
  // ファイルを直接開いたとき（file://）は、ブラウザの決まりで部品を読み込めない
  if (location.protocol === 'file:') { const e = new Error('file:// では読み込めません'); e.code = 'unavailable'; return Promise.reject(e); }
  if (!ready) {
    const base = new URL('dwg/', document.baseURI).href;
    const url = `${base}libredwg-web.js`;
    ready = import(/* 実行時に決まる場所。まとめない */ url)
      .then(mod => mod.default({ locateFile: name => base + name, print: () => {}, printErr: () => {} }))
      .catch(err => { ready = null; const e = new Error(err && err.message ? err.message : String(err)); e.code = 'unavailable'; throw e; });
  }
  return ready;
}

// DWG のバイト列 → DXF のバイト列。失敗は Error（code：'unavailable'＝部品を読み込めない、'failed'＝変換できない）
export async function dwgToDxf(bytes) {
  const m = await load();
  const IN = 'in.dwg', OUT = 'out.dxf';
  const rm = name => { try { if (m.FS.analyzePath(name, false).exists) m.FS.unlink(name); } catch (e) { /* 消せなくてもよい */ } };
  try {
    m.FS.writeFile(IN, bytes);
    let code;
    try { code = m.dwg_write_dxf(IN, OUT); } catch (err) { const e = new Error('変換の途中で止まりました'); e.code = 'failed'; throw e; }
    const exists = m.FS.analyzePath(OUT, false).exists;
    const out = exists ? m.FS.readFile(OUT) : null;
    // 128 以上は重大な誤り（LibreDWG の DWG_ERR_CRITICAL）。それ未満は、読めない部分があっても続けられる
    if (!out || !out.length || code >= 128) { const e = new Error(`この DWG は変換できませんでした（コード ${code}）`); e.code = 'failed'; throw e; }
    return new Uint8Array(out);
  } finally { rm(IN); rm(OUT); }
}
