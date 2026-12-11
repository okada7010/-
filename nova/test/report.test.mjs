import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isReportCommand, readTodayLog, reportPrompt, reportPath, saveReport } from '../src/report.mjs';
import { logFilePath } from '../src/convlog.mjs';

test('日報を作る言い方', () => {
  for (const t of ['終了', '終了。', '今日はここまで', '日報', '日報を作って', '日報まとめて', '今日の日報をお願い']) assert.ok(isReportCommand(t), t);
  for (const t of ['終了した案件を探して', 'ファイルの作業を終了して', '日報のテンプレートを直して', '']) assert.ok(!isReportCommand(t), t);
});

test('今日の記録を読む。無ければ空。長すぎれば後ろを残す', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-rp-'));
  const d = new Date(2026, 11, 9);
  assert.equal(readTodayLog(dir, d), '');
  const f = logFilePath(dir, d);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, 'あ'.repeat(70000) + '最後');
  const s = readTodayLog(dir, d);
  assert.ok(s.length < 61000);
  assert.ok(s.endsWith('最後'));
});

test('日報の頼み方：日付と見出しと記録を入れる', () => {
  const p = reportPrompt('記録の中身', new Date(2026, 11, 9));
  assert.match(p, /# 【ナレッジ】NOVA日報_2026年12月09日/);
  for (const h of ['背景', '決定事項', '成果物名と保存先', '課題', '次のアクション']) assert.ok(p.includes(`## ${h}`), h);
  assert.ok(p.endsWith('記録の中身'));
});

test('保存先：同じ名前があれば _v2、_v3（上書きしない）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-rp-'));
  const d = new Date(2026, 11, 9);
  const p1 = saveReport(dir, d, '一つ目');
  const p2 = saveReport(dir, d, '二つ目');
  assert.equal(path.basename(p1), '【ナレッジ】NOVA日報_2026年12月09日.md');
  assert.equal(path.basename(p2), '【ナレッジ】NOVA日報_2026年12月09日_v2.md');
  assert.equal(path.dirname(p1), path.dirname(logFilePath(dir, d)));
  assert.equal(fs.readFileSync(p1, 'utf8'), '一つ目\n');
  assert.equal(path.basename(reportPath(dir, d)), '【ナレッジ】NOVA日報_2026年12月09日_v3.md');
});
