import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConvLog, logFilePath, checkLogDir } from '../src/convlog.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nova-log-'));

test('logFilePath：月のフォルダと、日ごとのファイル名', () => {
  const p = logFilePath('/v/NOVA', new Date(2026, 11, 9, 8, 5, 3));
  assert.equal(p, path.join('/v/NOVA', '2026年12月', '【ナレッジ】NOVA会話_2026年12月09日.md'));
});

test('会話を日ごとの .md に追記する。フォルダが無ければ作る', () => {
  const dir = path.join(tmp(), 'NOVA');
  let now = new Date(2026, 11, 9, 9, 15, 2);
  const log = createConvLog({ getDir: () => dir, now: () => now });
  log.user('見積書のフォルダを\n調べて');
  log.confirm('ファイルを消す', 'rm old.txt', true);
  log.bot('調べました。\n要点は 3 つです。');
  log.newConversation();
  log.user('# 見出しにしない');
  const f = logFilePath(dir, now);
  const s = fs.readFileSync(f, 'utf8');
  assert.match(s, /^# NOVA 会話の記録 2026年12月09日\n/);
  assert.match(s, /- \*\*あなた\*\*（09:15:02）：見積書のフォルダを 調べて\n/);
  assert.match(s, /- 確認：ファイルを消す（rm old\.txt）→ 実行した\n/);
  assert.match(s, /- \*\*NOVA\*\*（09:15:02）：調べました。\n {2}要点は 3 つです。\n/);
  assert.match(s, /\n---\n（新しい会話）\n/);
  assert.match(s, /：# 見出しにしない/);
  // 次の日は別のファイル。前の日のファイルは書き換えない
  now = new Date(2026, 11, 10, 7, 0, 0);
  log.user('おはよう');
  assert.equal(fs.readFileSync(f, 'utf8'), s);
  assert.match(fs.readFileSync(logFilePath(dir, now), 'utf8'), /おはよう/);
});

test('フォルダが決まっていなければ何もしない。書けなければ、エラーを返して止まらない', () => {
  const off = createConvLog({ getDir: () => '' });
  assert.equal(off.user('あ'), null);
  const file = path.join(tmp(), 'ふつうのファイル');
  fs.writeFileSync(file, 'x');
  const bad = createConvLog({ getDir: () => path.join(file, 'NOVA') });
  assert.ok(bad.user('あ') instanceof Error);
});

test('checkLogDir：絶対パスだけ受け付け、前後の空白と引用符を取る。空は「保存しない」', () => {
  assert.deepEqual(checkLogDir(''), { ok: true, dir: '' });
  assert.equal(checkLogDir('  "/v/NOVA"  ').dir, '/v/NOVA');
  assert.equal(checkLogDir('G:\\マイドライブ\\ナレッジ\\NOVA').ok, true);
  assert.equal(checkLogDir('NOVA').ok, false);
  assert.equal(checkLogDir('\\\\server\\share\\NOVA').ok, false); // ネットワークの場所は使わない
  assert.equal(checkLogDir(3).ok, false);
});
