// 単一HTML（kudo/index.html）を作る。実行： npm run build
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
// 版は package.json の version（1.0.0 → Ver1.0）
const VER = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version.split('.').slice(0, 2).join('.');
const bundle = async name => (await build({
  entryPoints: [join(here, 'src/ui', name)],
  bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
  legalComments: 'none', charset: 'utf8'
})).outputFiles[0].text.replaceAll('__VER__', VER).replace(/<\/script/gi, '<\\/script');
const [js, early] = await Promise.all(['app.js', 'early.js'].map(bundle));
const css = readFileSync(join(here, 'src/ui/style.css'), 'utf8')
  .replace('url(bg.webp)', () => `url("data:image/webp;base64,${readFileSync(join(here, 'src/ui/bg.webp')).toString('base64')}")`);
const html = readFileSync(join(here, 'src/ui/index.template.html'), 'utf8')
  .replace('/*__EARLY__*/', () => early.trim()).replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
writeFileSync(join(here, 'index.html'), html);
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB（Ver${VER}）`);
