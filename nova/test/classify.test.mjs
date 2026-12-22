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
'rm -rf x', 'git push', 'git remote add o u', 'git branch -D x', 'echo `rm x`', 'ls\nrm x', 'cat < f', '', 'npm install', 'ls & rm x',
    'git log --output=x', 'git diff --output x'])
    assert.equal(isReadOnlyCommand(c), false, c);
  assert.equal(d('Bash', { command: 'ls' }), 'allow');
  assert.equal(d('Bash', { command: 'rm a' }), 'ask');
  assert.equal(d('PowerShell', { command: 'Remove-Item a' }), 'ask');
  assert.equal(d('Bash', {}), 'ask');
});

test('MCP：既定はすべて確認', () => {
  assert.equal(d('mcp__Gmail__send_message', {}), 'ask');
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

// ── 最終レビューで見つかった抜け道
test('引用符・バックスラッシュ・波かっこ・ワイルドカードを含むコマンドは確認', () => {
  for (const c of ['find . -del\\ete', 'find . -de""lete', "find . -ex''ec rm {} +", 'cat ""/etc/hostname', 'cat {/etc/passwd,x}',
    'cat *', 'ls ?', 'cat a[b]', 'echo ~root', 'echo %USERPROFILE%', 'echo !x', 'cat (a)', 'echo a^b'])
    assert.equal(isReadOnlyCommand(c), false, c);
});
test('find・rg は通さない。値つきのオプションも通さない', () => {
  for (const c of ['find .', 'rg --pre bash x evil.sh', 'rg foo', 'date -f/etc/passwd', 'date -s 2020', 'date +%s', 'wc --files0-from=/etc/x',
    'git diff --outp=x', 'git log --output x', 'git show --ext-diff', 'tree -o out', 'git -c core.pager=x log', 'git log -p --exec=x'])
    assert.equal(isReadOnlyCommand(c), false, c);
  for (const c of ['date', 'git log --oneline -5', 'git diff --stat', 'git show HEAD', 'git status --short', 'head -n 5 a.txt', 'tree', 'wc -l a.txt', 'grep -rn foo .'])
    assert.equal(isReadOnlyCommand(c), true, c);
});
test('オプションの後ろの値も道として調べる', () => {
  assert.equal(d('Bash', { command: 'grep -f /etc/passwd a.txt' }), 'ask');
  assert.equal(d('Bash', { command: 'git diff /etc/passwd' }), 'ask');
});
test('Glob・Grep の pattern・glob が外を指していたら確認', () => {
  assert.equal(d('Glob', { pattern: '/etc/**' }), 'ask');
  assert.equal(d('Glob', { pattern: '../**/*.md' }), 'ask');
  assert.equal(d('Glob', { pattern: 'C:\\Users\\**' }), 'ask');
  assert.equal(d('Glob', { pattern: '~/**' }), 'ask');
  assert.equal(d('Glob', { pattern: '**/*.md' }), 'allow');
  assert.equal(d('Glob', { pattern: '/work/sub/*.md' }), 'allow');
  assert.equal(d('Grep', { pattern: 'x', glob: '/etc/*' }), 'ask');
  assert.equal(d('Grep', { pattern: '/etc/passwd' }), 'allow'); // Grep の pattern は探す言葉
});
test('Windows のドライブ相対の道は外とみなす', () => {
  assert.equal(isInside('C:foo', ['C:\\w'], 'C:\\w'), false);
  assert.equal(isInside('C:Users\\x\\Startup\\a.bat', ['C:\\'], 'C:\\w'), false);
  assert.equal(isInside('C:\\w\\a', ['C:\\w'], 'C:\\w'), true);
});
test('MCP は、設定で許した道具だけ通す', () => {
  for (const n of ['mcp__postgres__query', 'mcp__fetch__fetch', 'mcp__dc__read_file', 'mcp__x__get_and_delete', 'mcp__Drive__search_files'])
    assert.equal(d(n, {}), 'ask', n);
  const c = ctx({ allowedMcpTools: ['mcp__Drive__search_files', 'mcp__Notion__*'] });
  assert.equal(d('mcp__Drive__search_files', {}, c), 'allow');
  assert.equal(d('mcp__Drive__trash_file', {}, c), 'ask');
  assert.equal(d('mcp__Notion__notion-search', {}, c), 'allow');
  assert.equal(d('mcp__NotionX__a', {}, c), 'ask');
  assert.equal(d('mcp__Notion', {}, c), 'ask');
});
test('動きを変えるファイルと、NOVA自身への書き込みは確認', () => {
  for (const p of ['/work/CLAUDE.md', '/work/sub/claude.md', '/work/CLAUDE.local.md', '/work/.claude/skills/a/SKILL.md', '/work/.claude/settings.json',
    '/work/.git/hooks/pre-commit', '/work/.mcp.json', '/work/nova/src/hook.mjs', '/work/nova/config.local.json'])
    assert.equal(d('Write', { file_path: p }, ctx({ protectedDirs: ['/work/nova'] })), 'ask', p);
  assert.equal(d('Edit', { file_path: '/work/nova2/a.txt' }, ctx({ protectedDirs: ['/work/nova'] })), 'allow');
  assert.equal(d('Read', { file_path: '/work/CLAUDE.md' }), 'allow');
  assert.equal(d('Write', { file_path: '/work/メモ/claude.md.txt' }), 'allow');
});

test('WebFetch：気象庁の予報データは確認なしで読む', () => {
  assert.equal(d('WebFetch', { url: 'https://www.jma.go.jp/bosai/forecast/data/forecast/130000.json' }), 'allow');
  assert.equal(d('WebFetch', { url: 'https://www.jma.go.jp.evil.example/x' }), 'ask');
});

test('タスクの連絡ファイル：そのファイルだけ聞かずに書く', () => {
  const base = { dirs: ['C:\\work'], cwd: 'C:\\work', approvedHosts: new Set(), taskNotes: 'G:\\Drive\\タスク\\NOVA_連絡.md' };
  assert.equal(classify('Edit', { file_path: 'G:\\Drive\\タスク\\NOVA_連絡.md' }, base).decision, 'allow');
  assert.equal(classify('Write', { file_path: 'g:/drive/タスク/nova_連絡.md' }, base).decision, 'allow');
  assert.equal(classify('Read', { file_path: 'G:\\Drive\\タスク\\NOVA_連絡.md' }, base).decision, 'allow');
  // ほかのファイル・となりのファイル・抜け道は聞く
  assert.equal(classify('Write', { file_path: 'G:\\Drive\\タスク\\未完了タスク一覧.md' }, base).decision, 'ask');
  assert.equal(classify('Write', { file_path: 'G:\\Drive\\タスク\\x\\..\\..\\タスク\\other.md' }, base).decision, 'ask');
  assert.equal(classify('Write', { file_path: 'G:NOVA_連絡.md' }, base).decision, 'ask');
  // 設定が無ければ、いつもどおり聞く
  assert.equal(classify('Write', { file_path: 'G:\\Drive\\タスク\\NOVA_連絡.md' }, { ...base, taskNotes: '' }).decision, 'ask');
});

test('タスクの連絡ファイル：Claude Code の設定ファイルを指していたら聞く', () => {
  const ctx = { dirs: ['C:\\work'], cwd: 'C:\\work', approvedHosts: new Set(), taskNotes: 'C:\\x\\CLAUDE.md' };
  assert.equal(classify('Write', { file_path: 'C:\\x\\CLAUDE.md' }, ctx).decision, 'ask');
});
