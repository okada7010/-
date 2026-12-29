import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { checkWorkDir, firstSetup } from '../src/setup.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nova-setup-'));

test('checkWorkDir：ある場所だけ受ける。引用符と前後の空白は取る', () => {
  const root = tmp(); const work = tmp();
  assert.deepEqual(checkWorkDir(`  "${work}"  `, root), { ok: true, dir: work });
  assert.deepEqual(checkWorkDir(work, root), { ok: true, dir: work });
  assert.equal(checkWorkDir('', root).ok, false);
  assert.match(checkWorkDir(path.join(work, 'ない'), root).why, /見つかりません/);
  const f = path.join(work, 'a.txt'); fs.writeFileSync(f, 'x');
  assert.match(checkWorkDir(f, root).why, /フォルダではなくファイル/);
  assert.match(checkWorkDir(root, root).why, /NOVA のフォルダ/);
  fs.mkdirSync(path.join(root, 'src'));
  assert.match(checkWorkDir(path.join(root, 'src'), root).why, /NOVA のフォルダ/);
  assert.match(checkWorkDir('relative/dir', root).why, /C:\\/);
});

test('firstSetup：聞き直しながら、設定ファイルを作る', async () => {
  const root = tmp(); const work = tmp();
  const input = new PassThrough(); const output = new PassThrough();
  let shown = ''; output.on('data', (d) => { shown += d; });
  const p = firstSetup({ root, input, output });
  input.write('どこか分からない\n');
  input.write(`"${work}"\n`);
  assert.equal(await p, work);
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'config.local.json'), 'utf8'));
  assert.equal(saved.workDir, work);
  assert.match(shown, /仕事用のフォルダ/);
  assert.match(shown, /もう一度/);
});

test('firstSetup：入力が閉じたら、作らずに null', async () => {
  const root = tmp();
  const input = new PassThrough(); const output = new PassThrough(); output.resume();
  const p = firstSetup({ root, input, output });
  input.end();
  assert.equal(await p, null);
  assert.equal(fs.existsSync(path.join(root, 'config.local.json')), false);
});
