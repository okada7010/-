// 単一HTML（sekou/index.html）を作る。実行： npm run build
import { build } from 'esbuild';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
// 版は package.json の version（1.9.0 → Ver1.9）。版を上げるときは、package.json と README の「版の履歴」を直す
const VER = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version.split('.').slice(0, 2).join('.');

const bundle = async name => (await build({
  entryPoints: [join(here, 'src/ui', name)],
  bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
  legalComments: 'none', charset: 'utf8'
})).outputFiles[0].text.replaceAll('__VER__', VER).replace(/<\/script/gi, '<\\/script');
const [js, early] = await Promise.all(['app.js', 'early.js'].map(bundle)); // early：画面が出る前に、設定の色を当てる
// 背景の絵（倉庫の通路。もとの図は src/ui/bg.svg）は、HTML の中に入れる（1つのファイルで動くように）
const css = readFileSync(join(here, 'src/ui/style.css'), 'utf8')
  .replace('url(bg.webp)', () => `url("data:image/webp;base64,${readFileSync(join(here, 'src/ui/bg.webp')).toString('base64')}")`);
const html = readFileSync(join(here, 'src/ui/index.template.html'), 'utf8')
  .replaceAll('__VER__', VER)
  .replace('/*__EARLY__*/', () => early.trim())
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => js);
writeFileSync(join(here, 'index.html'), html);
// 公開ページだけで使うファイル（アプリとして入れる・電波のない所で開く）。index.html だけでも動く
writeFileSync(join(here, 'sw.js'), readFileSync(join(here, 'src/pwa/sw.js'), 'utf8').replaceAll('__VER__', VER));
for (const f of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png']) copyFileSync(join(here, 'src/pwa', f), join(here, f));
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB（Ver${VER}）`);
