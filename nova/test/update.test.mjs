import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findLatestZip, compareVersion, parseVersion, newerHistory, planCopy, runUpdate, readUpdateDir, checkUpdate, latestInHistory } from '../src/update.mjs';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nova-up-test-')); }
function write(dir, rel, text) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); }

test('NOVA.zip を先に選び、無ければ一番新しい NOVA_Ver*.zip', () => {
  assert.equal(findLatestZip(['NOVA_Ver2_3.zip', 'NOVA.zip', 'x.zip']), 'NOVA.zip');
  assert.equal(findLatestZip(['NOVA_Ver2_3.zip', 'NOVA_Ver2_10.zip', 'NOVA_Ver1_9.zip']), 'NOVA_Ver2_10.zip');
  assert.equal(findLatestZip(['メモ.md']), null);
});

test('版の比べ方', () => {
  assert.equal(compareVersion(parseVersion('2.10.0'), parseVersion('2.9.0')), 1);
  assert.equal(compareVersion(parseVersion('2.3'), parseVersion('2.3.0')), 0);
});

test('更新履歴から今より新しい節だけを取り出す', () => {
  const text = '# NOVA 更新履歴\n\n説明\n\n## 2.5.0（日付）\n\n- 五\n\n## 2.4.0（日付）\n\n- 四\n\n## 2.3.0（日付）\n\n- 三\n';
  const h = newerHistory(text, '2.3.0');
  assert.match(h, /2\.5\.0/); assert.match(h, /四/);
  assert.doesNotMatch(h, /三/); assert.doesNotMatch(h, /説明/);
});

test('置き場所は config.local.json が defaults.local.json より先', () => {
  const app = tmp();
  write(app, 'defaults.local.json', JSON.stringify({ updateDir: 'D:\\配布' }));
  assert.equal(readUpdateDir(app), 'D:\\配布');
  write(app, 'config.local.json', JSON.stringify({ updateDir: 'E:\\自分' }));
  assert.equal(readUpdateDir(app), 'E:\\自分');
});

test('変わったファイルだけ書き換え、利用者のファイルは残す', () => {
  const src = tmp(), app = tmp();
  write(src, 'a.js', 'new'); write(src, 'b.js', 'same'); write(src, 'sub/c.js', 'add'); write(src, 'words.txt', '配布の言葉');
  write(app, 'a.js', 'old'); write(app, 'b.js', 'same'); write(app, 'words.txt', '自分の言葉');
  const p = planCopy(src, app);
  assert.deepEqual(p.change, ['a.js']);
  assert.deepEqual(p.add, [path.join('sub', 'c.js')]);
  assert.deepEqual(p.kept, ['words.txt']);
});

function fakeZip(updateDir, version, files) {
  // 展開の代わりに、zip の名前の横に置いた「中身のフォルダ」を写す
  const content = path.join(updateDir, '_content');
  write(content, 'NOVA/package.json', JSON.stringify({ version }));
  for (const [k, v] of Object.entries(files)) write(content, `NOVA/${k}`, v);
  fs.writeFileSync(path.join(updateDir, 'NOVA.zip'), 'zip');
  return (_zip, dest) => fs.cpSync(content, dest, { recursive: true });
}

test('新しい版に入れ替え、前のファイルを _backup に残す', async () => {
  const app = tmp(), up = tmp(), logs = [];
  write(app, 'package.json', JSON.stringify({ version: '2.3.0' }));
  write(app, 'src/x.mjs', 'old'); write(app, 'config.local.json', '{"port":8765}');
  const extract = fakeZip(up, '2.4.0', { 'src/x.mjs': 'new', 'config.local.json': '{}', '更新履歴.md': '# 履歴\n\n## 2.4.0（今日）\n\n- 新しい\n\n## 2.3.0\n\n- 前\n' });
  const code = await runUpdate({ appDir: app, updateDir: up, extract, log: (m) => logs.push(m), running: async () => false, now: new Date(2026, 11, 9, 8, 30, 0) });
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(path.join(app, 'src/x.mjs'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(app, 'config.local.json'), 'utf8'), '{"port":8765}');
  assert.equal(fs.readFileSync(path.join(app, '_backup', 'Ver2.3.0_20261209_083000', 'src', 'x.mjs'), 'utf8'), 'old');
  assert.match(logs.join('\n'), /新しい/);
  assert.doesNotMatch(logs.join('\n'), /- 前/);
});

test('もう最新なら何も書き換えない', async () => {
  const app = tmp(), up = tmp();
  write(app, 'package.json', JSON.stringify({ version: '2.4.0' })); write(app, 'a.js', 'mine');
  const extract = fakeZip(up, '2.4.0', { 'a.js': 'other' });
  assert.equal(await runUpdate({ appDir: app, updateDir: up, extract, log: () => {}, running: async () => false }), 2);
  assert.equal(fs.readFileSync(path.join(app, 'a.js'), 'utf8'), 'mine');
});

test('NOVA が動いているときは入れ替えない', async () => {
  const app = tmp(), up = tmp();
  write(app, 'package.json', JSON.stringify({ version: '2.3.0' }));
  const extract = fakeZip(up, '2.4.0', {});
  assert.equal(await runUpdate({ appDir: app, updateDir: up, extract, log: () => {}, running: async () => true }), 3);
});

test('置き場所が無いときは止まる', async () => {
  assert.equal(await runUpdate({ appDir: tmp(), updateDir: '', log: () => {}, running: async () => false }), 1);
});

test('NOVA が閉じるのを待ってから入れ替える（画面の「入れ替える」から）', async () => {
  const app = tmp(), up = tmp();
  write(app, 'package.json', JSON.stringify({ version: '2.3.0' }));
  const extract = fakeZip(up, '2.4.0', { 'a.js': 'new' });
  let n = 0;
  const code = await runUpdate({ appDir: app, updateDir: up, extract, log: () => {}, running: async () => ++n < 4, waitMs: 20000, sleep: async () => {} });
  assert.equal(code, 0);
  assert.equal(fs.readFileSync(path.join(app, 'a.js'), 'utf8'), 'new');
});

test('置き場所の 更新履歴.md で、新しい版が来ているかを見る', () => {
  assert.equal(latestInHistory('# 履歴\n\n## 2.9.0（今日）\n- a\n## 2.8.2\n'), '2.9.0');
  assert.equal(latestInHistory('なし'), null);
  const app = tmp(), up = tmp();
  write(app, 'package.json', JSON.stringify({ version: '2.8.2' }));
  assert.equal(checkUpdate({ appDir: app, updateDir: up }), null); // 更新履歴が無い
  write(up, '更新履歴.md', '# 履歴\n\n## 2.9.0（今日）\n\n- 日報\n\n## 2.8.2\n\n- 前\n');
  const u = checkUpdate({ appDir: app, updateDir: up });
  assert.equal(u.current, '2.8.2');
  assert.equal(u.latest, '2.9.0');
  assert.match(u.notes, /日報/);
  assert.doesNotMatch(u.notes, /- 前/);
  write(app, 'package.json', JSON.stringify({ version: '2.9.0' }));
  assert.equal(checkUpdate({ appDir: app, updateDir: up }), null);
  assert.equal(checkUpdate({ appDir: app, updateDir: '' }), null);
});
