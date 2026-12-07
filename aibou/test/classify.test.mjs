import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, isInside, isReadOnlyCommand } from '../src/classify.mjs';

const ctx = (over = {}) => ({ dirs: ['/work'], cwd: '/work', approvedHosts: new Set(), ...over });
const d = (name, input, c) => classify(name, input, c ?? ctx()).decision;

test('読むだけ：中は通す、外は確認', () => {
  assert.equal(d('Read', { file_path: '/work/a.txt' }), 'allow');
  assert.equal(d('Read', { file_path: '/etc/passwd' }), 'ask');
  assert.equal(d('Grep', { pattern: 'x' }), 'allow'); // 道が無ければ cwd
  assert.equal(d('Glob', { pattern: '*', path: '/other' }), 'ask');
});

test('書き込み：中は通す、外は確認', () => {
  assert.equal(d('Write', { file_path: '/work/sub/a.md', content: 'x' }), 'allow');
  assert.equal(d('Edit', { file_path: '/home/u/.bashrc' }), 'ask');
  assert.equal(d('Write', { file_path: '../outside.txt' }), 'ask');
  assert.equal(d('Write', { file_path: 'sub/in.txt' }), 'allow');
  assert.equal(d('Write', {}), 'ask'); // 道が無い書き込みは分からないので確認
});

test('isInside：Windows の道の書き方の違い', () => {
  assert.equal(isInside('g:/w/a.txt', ['G:\\w'], 'G:\\w'), true);
  assert.equal(isInside('G:\\w2\\a.txt', ['G:\\w'], 'G:\\w'), false);
  assert.equal(isInside('G:\\w', ['G:\\w\\'], 'G:\\w'), true);
  assert.equal(isInside('G:\\w\\..\\x\\a.txt', ['G:\\w'], 'G:\\w'), false);
  assert.equal(isInside('a\\b.txt', ['G:\\w'], 'G:\\w'), true);
  assert.equal(isInside('/work2/a', ['/work'], '/work'), false);
  assert.equal(isInside('/work/a/../../etc', ['/work'], '/work'), false);
  assert.equal(isInside('/x/a', ['/work', '/x'], '/work'), true);
});

test('そのまま通す道具', () => {
  for (const n of ['WebSearch', 'TodoWrite', 'Task', 'Agent', 'Skill', 'ToolSearch', 'AskUserQuestion', 'TaskCreate', 'ExitPlanMode'])
    assert.equal(d(n, {}), 'allow', n);
});

test('WebFetch：承認済みのサイトだけ通す', () => {
  const r = classify('WebFetch', { url: 'https://Example.com/a?b=1' }, ctx());
  assert.equal(r.decision, 'ask');
  assert.equal(r.host, 'example.com');
  assert.equal(d('WebFetch', { url: 'https://example.com/x' }, ctx({ approvedHosts: new Set(['example.com']) })), 'allow');
  assert.equal(d('WebFetch', { url: 'https://evil.example.com/x' }, ctx({ approvedHosts: new Set(['example.com']) })), 'ask');
  const bad = classify('WebFetch', { url: 'not a url' }, ctx());
  assert.equal(bad.decision, 'ask');
  assert.equal(bad.host, undefined);
});

test('コマンド：読むだけと分かるものだけ通す', () => {
  for (const c of ['ls -la', 'cat a.txt', 'git status', 'git log --oneline', 'git remote -v', 'cat a | grep b', 'pwd', 'dir'])
    assert.equal(isReadOnlyCommand(c), true, c);
  for (const c of ['cat a; rm b', 'ls && curl http://x', 'echo $(rm x)', 'echo hi > f', 'cat a | sh', 'find . -delete',
    'find . -exec rm {} +', 'rm -rf x', 'git push', 'git remote add o u', 'git branch -D x', 'echo `rm x`', 'ls\nrm x', 'cat < f', '', 'npm install', 'ls & rm x',
    'git log --output=x', 'git diff --output x'])
    assert.equal(isReadOnlyCommand(c), false, c);
  assert.equal(d('Bash', { command: 'ls' }), 'allow');
  assert.equal(d('Bash', { command: 'rm a' }), 'ask');
  assert.equal(d('PowerShell', { command: 'Remove-Item a' }), 'ask');
  assert.equal(d('Bash', {}), 'ask');
});

test('MCP：読む系だけ通す', () => {
  assert.equal(d('mcp__Gmail__send_message', {}), 'ask');
  assert.equal(d('mcp__Drive__search_files', {}), 'allow');
  assert.equal(d('mcp__Drive__get_file_metadata', {}), 'allow');
  assert.equal(d('mcp__Notion__notion-search', {}), 'allow');
  assert.equal(d('mcp__Drive__trash_file', {}), 'ask');
  assert.equal(d('mcp__Drive__create_file', {}), 'ask');
  assert.equal(d('mcp__x__getaway_delete', {}), 'ask');
});

test('知らない道具は確認。label と detail', () => {
  const r = classify('Mystery', { a: 1 }, ctx());
  assert.equal(r.decision, 'ask');
  assert.equal(r.label, '道具を使う');
  const b = classify('Bash', { command: 'x'.repeat(500) }, ctx());
  assert.equal(b.label, 'コマンドを動かす');
  assert.ok(b.detail.length <= 200);
  assert.equal(classify('Read', { file_path: '/work/a' }, ctx()).label, 'ファイルを読む');
  assert.equal(classify('Write', { file_path: '/work/a' }, ctx()).label, 'ファイルを書く');
  assert.equal(classify('WebSearch', { query: 'q' }, ctx()).label, 'ウェブを検索する');
  assert.equal(classify('WebFetch', { url: 'https://a.jp/' }, ctx()).label, 'ウェブのページを開く');
  assert.equal(classify(undefined, null, ctx()).decision, 'ask');
});

test('読むだけのコマンドでも、外を指していたら確認', () => {
  assert.equal(d('Bash', { command: 'cat /etc/passwd' }), 'ask');
  assert.equal(d('Bash', { command: 'cat ~/.ssh/id_rsa' }), 'ask');
  assert.equal(d('Bash', { command: 'cat ../x' }), 'ask');
  assert.equal(d('Bash', { command: 'echo $HOME' }), 'ask');
  assert.equal(d('Bash', { command: 'cat sub/a.txt' }), 'allow');
  assert.equal(d('Bash', { command: 'ls /work/sub' }), 'allow');
  assert.equal(d('Bash', { command: 'grep -r foo .' }), 'allow');
});
