import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTaskNotes } from '../src/config.mjs';

test('checkTaskNotes：ドライブからの .md だけ受け付ける', () => {
  assert.deepEqual(checkTaskNotes(''), { ok: true, file: '' });
  assert.equal(checkTaskNotes('G:\\マイドライブ\\NOVA_連絡.md').ok, true);
  assert.equal(checkTaskNotes('\\\\server\\x.md').ok, false);
  assert.equal(checkTaskNotes('NOVA_連絡.md').ok, false);
  assert.equal(checkTaskNotes('G:\\x\\notes.txt').ok, false);
  assert.equal(checkTaskNotes(3).ok, false);
});

test('extraDirs：自分の設定と配られた既定を合わせる', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { loadConfig } = await import('../src/config.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-cfg-'));
  fs.writeFileSync(path.join(dir, 'defaults.local.json'), JSON.stringify({ extraDirs: ['G:\\物件管理', 'C:\\a'] }));
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ workDir: dir, extraDirs: ['c:\\A'] }));
  assert.deepEqual(loadConfig(dir).extraDirs, ['c:\\A', 'G:\\物件管理']);
  fs.writeFileSync(path.join(dir, 'config.local.json'), JSON.stringify({ workDir: dir }));
  assert.deepEqual(loadConfig(dir).extraDirs, ['G:\\物件管理', 'C:\\a']);
});
