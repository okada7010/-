// DWG を直接読む確認（公開URLと同じく http で開く）。
// 実行： npm run build && NODE_PATH=$(npm root -g) node test/e2e-dwg.mjs [手元の DWG ファイル]
// DWG のファイルはリポジトリに入れない（客先の図面のため）。渡さなければ、壊れた DWG の確認だけ行う。
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dwgPath = process.argv[2] || null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8' };

const server = createServer((req, res) => {
  const rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[/\\]+/, '') || 'index.html';
  const file = join(root, rel);
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('dialog', d => d.accept());
const ok = msg => console.log('  ok  ' + msg);
try {
  await page.goto(base + 'index.html');
  await page.waitForFunction(() => window.__denki);

  // 壊れた DWG：読めない理由と、DXF にする手順を出す
  await page.setInputFiles('#dxfFile', { name: 'こわれた.dwg', mimeType: 'application/octet-stream', buffer: Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(200, 7)]) });
  await page.waitForFunction(() => document.querySelector('#dlg').open && /DWG を読めませんでした/.test(document.querySelector('#dlgTitle').textContent), null, { timeout: 60000 });
  const guide = await page.textContent('#dlgBody');
  for (const w of ['こわれた.dwg', 'AutoCAD', 'ODA File Converter']) assert.ok(guide.includes(w), w);
  await page.click('#dlgFoot button.primary');
  ok('壊れた DWG は、読めなかったことと、DXF にする手順を出す');

  if (dwgPath) {
    const before = await page.evaluate(() => window.__denki.S.project.sheets.length);
    await page.setInputFiles('#dxfFile', dwgPath);
    await page.waitForSelector('#dxLayers', { timeout: 60000 });
    assert.match(await page.textContent('#dlgTitle'), /DWG/);
    assert.match(await page.textContent('#dlgBody'), /LibreDWG/);
    await page.click('#dlgFoot button.primary');
    await page.waitForFunction(n => window.__denki.S.project.sheets.length === n + 1, before);
    const info = await page.evaluate(() => { const z = window.__denki; const s = z.S.project.sheets.find(x => x.id === z.S.sheetId); const d = s.items.find(i => i.t === 'draft'); return { n: d.shapes.length, texts: d.shapes.filter(x => x.k === 'text').length, frame: s.frame }; });
    assert.ok(info.n > 50 && info.texts > 5, JSON.stringify(info));
    // 2回目は、読み込み済みの部品を使う（すぐに出る）
    const t0 = Date.now();
    await page.setInputFiles('#dxfFile', dwgPath);
    await page.waitForSelector('#dxLayers', { timeout: 20000 });
    await page.click('#dlgFoot button:has-text("やめる")');
    ok(`DWG を選ぶと、DXF と同じ画面が出て、下絵として置ける（形 ${info.n} 個、文字 ${info.texts} 個。2回目 ${Date.now() - t0}ms）`);
    if (process.argv[3]) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); await (await page.$('#paperHost')).screenshot({ path: process.argv[3] }); }
  } else console.log('  --  DWG のファイルを渡していないので、実際の DWG の確認は飛ばした');

  assert.deepEqual(errors, [], 'コンソールにエラーが出ていない');
  ok('コンソールのエラーなし');
  console.log('e2e-dwg: すべて確認できました');
} finally {
  await browser.close();
  server.close();
}
