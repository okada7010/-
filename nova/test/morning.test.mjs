import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findLastReport, nextActions, greeting } from '../src/morning.mjs';
import { createStateStore } from '../src/state.mjs';

const put = (dir, rel, text = '') => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

test('今日より前の一番新しい日報を選ぶ（同じ日なら _v の大きい方。月をまたいでも探す）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-m-'));
  const today = new Date(2027, 0, 5);
  assert.equal(findLastReport(dir, today), null);
  put(dir, '2026年12月/【ナレッジ】NOVA日報_2026年12月28日.md');
  const v2 = put(dir, '2026年12月/【ナレッジ】NOVA日報_2026年12月28日_v2.md');
  put(dir, '2026年12月/【ナレッジ】NOVA会話_2026年12月29日.md');
  put(dir, '2027年01月/【ナレッジ】NOVA日報_2027年01月05日.md'); // 今日の分は使わない
  assert.equal(findLastReport(dir, today).file, v2);
  const jan = put(dir, '2027年01月/【ナレッジ】NOVA日報_2027年01月04日.md');
  assert.equal(findLastReport(dir, today).file, jan);
  assert.equal(findLastReport('', today), null);
});

test('次のアクションの箇条書きを 3 つまで取り出す', () => {
  const md = '## 課題\n- ちがう\n## 次のアクション\n- **一つ目**\n* 二つ目\n1. 三つ目\n- 四つ目\n## ほか\n- x';
  assert.deepEqual(nextActions(md), ['一つ目', '二つ目', '三つ目']);
  assert.deepEqual(nextActions('## 次のアクション\n- なし'), []);
  assert.deepEqual(nextActions('なにもない'), []);
});

test('あいさつは時間で変わる。日報が無ければ日付だけ', () => {
  assert.equal(greeting(new Date(2026, 11, 9, 8)), 'おはようございます。12月9日、水曜日です。');
  assert.match(greeting(new Date(2026, 11, 9, 13)), /^こんにちは/);
  assert.match(greeting(new Date(2026, 11, 9, 19)), /^おつかれさまです/);
});

test('覚えたことは nova-state.json に残り、次に起動しても読める', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nova-st-')), 'nova-state.json');
  const a = createStateStore(f);
  assert.deepEqual(a.get(), {});
  a.set({ sessionId: 's1' });
  a.set({ greetedDay: '2026-12-09' });
  assert.deepEqual(createStateStore(f).get(), { sessionId: 's1', greetedDay: '2026-12-09' });
  fs.writeFileSync(f, '壊れた');
  assert.deepEqual(createStateStore(f).get(), {});
});
