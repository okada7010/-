// 単一HTML（denki/index.html）を作る。実行： npm run build
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const VER = '2.3';

// 画面とは別の処理（Worker）で動かす部分を先にまとめ、文字列として画面の側に埋め込む（単一 HTML のまま配れるように）
const worker = await build({
  entryPoints: [join(here, 'src/worker/dxfworker.js')],
  bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
  legalComments: 'none', charset: 'utf8'
});
const result = await build({
  entryPoints: [join(here, 'src/ui/app.js')],
  bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
  legalComments: 'none', charset: 'utf8',
  define: { __DXF_WORKER__: JSON.stringify(worker.outputFiles[0].text) }
});
const js = result.outputFiles[0].text.replaceAll('__VER__', VER).replace(/<\/script/gi, '<\\/script');
const css = readFileSync(join(here, 'src/ui/style.css'), 'utf8');
const html = readFileSync(join(here, 'src/ui/index.template.html'), 'utf8')
  .replaceAll('__VER__', VER)
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => js);
writeFileSync(join(here, 'index.html'), html);
// DWG を読む部品（LibreDWG の WebAssembly 版、GPL-3.0）を dwg/ に写す。index.html と同じ場所に置いて配る
const dwgSrc = join(here, 'node_modules/@mlightcad/libredwg-web/wasm');
mkdirSync(join(here, 'dwg'), { recursive: true });
for (const f of ['libredwg-web.js', 'libredwg-web.wasm']) copyFileSync(join(dwgSrc, f), join(here, 'dwg', f));
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB（Ver${VER}）`);
