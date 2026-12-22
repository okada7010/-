import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadClaudeRules, matchRule } from '../src/userRules.mjs';
import { classify } from '../src/classify.mjs';

const m = (rule, tool, input, cwd = '/w') => matchRule(rule, tool, input, { cwd, home: '/home/me', base: '/w' });

test('Bash の規則：まるごと・前方一致・ワイルドカード・ぴったり', () => {
  assert.equal(m('Bash', 'Bash', { command: 'rm -rf x' }), true);
  assert.equal(m('Bash(npm run test:*)', 'Bash', { command: 'npm run test -- --watch' }), true);
  assert.equal(m('Bash(npm run test:*)', 'Bash', { command: 'npm run test' }), true);
  assert.equal(m('Bash(npm run test:*)', 'Bash', { command: 'npm run testx' }), false);
  assert.equal(m('Bash(git commit *)', 'Bash', { command: 'git commit -m "a"' }), true);
  assert.equal(m('Bash(git status)', 'Bash', { command: 'git status' }), true);
  assert.equal(m('Bash(git status)', 'Bash', { command: 'git status -s' }), false);
  // つないだコマンドは、全部が規則に合うときだけ
  assert.equal(m('Bash(npm run test:*)', 'Bash', { command: 'npm run test && rm -rf /' }), false);
  assert.equal(m('Bash(npm:*)', 'Bash', { command: 'npm ci && npm test' }), true);
  // $( ) や ` ` で別のコマンドを動かすもの、ファイルへの書き出しは、許可の規則では通さない
  assert.equal(m('Bash(echo:*)', 'Bash', { command: 'echo $(rm -rf x)' }), false);
  assert.equal(m('Bash(echo:*)', 'Bash', { command: 'echo a > ~/.bashrc' }), false);
  assert.equal(m('Bash(npm:*)', 'Bash', { command: 'npm test 2>&1' }), true);
  assert.equal(m('Bash(npm:*)', 'PowerShell', { command: 'npm test' }), false);
});

test('Read・Edit の規則：場所で決める。Edit は書く道具全部に効く', () => {
  assert.equal(m('Read(//data/**)', 'Read', { file_path: '/data/a/b.txt' }), true);
  assert.equal(m('Read(//data/**)', 'Read', { file_path: '/datax/b.txt' }), false);
  assert.equal(m('Read(~/docs/*)', 'Read', { file_path: '/home/me/docs/a.md' }), true);
  assert.equal(m('Read(~/docs/*)', 'Read', { file_path: '/home/me/docs/sub/a.md' }), false);
  assert.equal(m('Edit(src/**)', 'Write', { file_path: '/w/src/x.js' }), true);
  assert.equal(m('Edit(./src/**)', 'MultiEdit', { file_path: 'src/x.js' }), true);
  assert.equal(m('Edit(/src/**)', 'Edit', { file_path: '/w/src/x.js' }), true); // 設定ファイルの場所から
  assert.equal(m('Edit', 'NotebookEdit', { notebook_path: '/any/x.ipynb' }), true);
  assert.equal(m('Read', 'Grep', { pattern: 'x' }), true);
  // Windows の道（大文字小文字・区切りの違いは同じとみなす）
  assert.equal(matchRule('Edit(//C:/Users/me/仕事/**)', 'Write', { file_path: 'c:\\users\\ME\\仕事\\a.xlsx' }, { cwd: 'C:\\x', home: 'C:\\Users\\me', base: 'C:\\x' }), true);
  assert.equal(matchRule('Edit(//c/Users/me/仕事/**)', 'Write', { file_path: 'C:\\Users\\me\\仕事\\a.xlsx' }, { cwd: 'C:\\x', home: 'C:\\Users\\me', base: 'C:\\x' }), true);
  // .. が多くてもドライブ文字は消えない
  assert.equal(matchRule('Edit(//C:/b)', 'Write', { file_path: 'C:\\a\\..\\..\\..\\b' }, { cwd: 'C:\\x', home: 'C:\\Users\\me', base: 'C:\\x' }), true);
  assert.equal(matchRule('Edit(//D:/b)', 'Write', { file_path: 'C:\\a\\..\\..\\..\\b' }, { cwd: 'C:\\x', home: 'C:\\Users\\me', base: 'C:\\x' }), false);
});

test('WebFetch・MCP・そのほかの道具の規則', () => {
  assert.equal(m('WebFetch(domain:example.com)', 'WebFetch', { url: 'https://example.com/a' }), true);
  assert.equal(m('WebFetch(domain:example.com)', 'WebFetch', { url: 'https://evil.com/?example.com' }), false);
  assert.equal(m('WebFetch(domain:*.example.com)', 'WebFetch', { url: 'https://docs.example.com/' }), true);
  assert.equal(m('mcp__drive', 'mcp__drive__search', {}), true);
  assert.equal(m('mcp__drive__*', 'mcp__drive__search', {}), true);
  assert.equal(m('mcp__drive__search', 'mcp__drive__create', {}), false);
  assert.equal(m('mcp__drive', 'mcp__drivex__search', {}), false);
  assert.equal(m('Mystery', 'Mystery', {}), true);
});

test('loadClaudeRules：利用者の設定と、作業フォルダの設定を合わせて読む。壊れたファイルは飛ばす', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-home-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-work-'));
  fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(work, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(npm:*)'], deny: ['Bash(rm:*)'], defaultMode: 'acceptEdits' } }));
  fs.writeFileSync(path.join(work, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['mcp__drive'] } }));
  fs.writeFileSync(path.join(work, '.claude', 'settings.local.json'), '{ こわれた');
  const r = loadClaudeRules({ home, workDir: work });
  assert.deepEqual(r.allow.map((x) => x.rule), ['Bash(npm:*)', 'mcp__drive']);
  assert.deepEqual(r.deny.map((x) => x.rule), ['Bash(rm:*)']);
  assert.equal(r.mode, 'acceptEdits');
  assert.deepEqual(loadClaudeRules({ home: '/nai', workDir: '/nai' }), { allow: [], deny: [], mode: 'default' });
});

const ctx = (rules) => ({ dirs: ['/w'], cwd: '/w', approvedHosts: new Set(), protectedDirs: ['/nova'], allowedMcpTools: [], home: '/home/me', userRules: rules });
const R = (allow = [], deny = [], mode = 'default') => ({ allow: allow.map((rule) => ({ rule, base: '/w' })), deny: deny.map((rule) => ({ rule, base: '/w' })), mode });

test('classify：Claude Code の設定に合わせる', () => {
  // 許可の規則にあれば聞かない
  assert.equal(classify('Bash', { command: 'npm test' }, ctx(R())).decision, 'ask');
  const a = classify('Bash', { command: 'npm test' }, ctx(R(['Bash(npm:*)'])));
  assert.equal(a.decision, 'allow');
  assert.match(a.label, /Claude Code の設定/);
  assert.equal(classify('mcp__drive__search', {}, ctx(R(['mcp__drive']))).decision, 'allow');
  // 禁止の規則にあれば、聞かずに断る（許可より強い）
  assert.equal(classify('Bash', { command: 'rm -rf x' }, ctx(R(['Bash'], ['Bash(rm:*)']))).decision, 'deny');
  assert.equal(classify('Read', { file_path: '/w/.env' }, ctx(R([], ['Read(./.env)']))).decision, 'deny');
  // NOVA の仕組みと Claude Code の設定ファイルを書き換えるものは、許可の規則があっても聞く
  assert.equal(classify('Write', { file_path: '/nova/src/hook.mjs' }, ctx(R(['Edit']))).decision, 'ask');
  assert.equal(classify('Edit', { file_path: '/w/.claude/settings.json' }, ctx(R(['Edit']))).decision, 'ask');
  // 「確認しない」モード（bypassPermissions）なら、守る場所以外は聞かない
  assert.equal(classify('Bash', { command: 'python x.py' }, ctx(R([], [], 'bypassPermissions'))).decision, 'allow');
  assert.equal(classify('Write', { file_path: '/nova/x' }, ctx(R([], [], 'bypassPermissions'))).decision, 'ask');
  // Bash / PowerShell 経由でも、NOVA 自身や Claude Code の設定に触れる操作は許可より優先して聞く
  assert.equal(classify('Bash', { command: 'cat /nova/src/hook.mjs' }, ctx(R(['Bash'], [], 'default'))).decision, 'ask');
  assert.equal(classify('Bash', { command: 'echo x >> /w/CLAUDE.md' }, ctx(R([], [], 'bypassPermissions'))).decision, 'ask');
  assert.equal(classify('PowerShell', { command: 'Set-Content .claude\\settings.json x' }, ctx(R([], [], 'bypassPermissions'))).decision, 'ask');
  // acceptEdits は、作業フォルダの中の書き込みだけ聞かない（NOVA は元からそう）。外は聞く
  assert.equal(classify('Write', { file_path: '/w/a.txt' }, ctx(R([], [], 'acceptEdits'))).decision, 'allow');
  assert.equal(classify('Write', { file_path: '/other/a.txt' }, ctx(R([], [], 'acceptEdits'))).decision, 'ask');
  // 設定が無いときは、これまでどおり
  assert.equal(classify('Bash', { command: 'ls' }, ctx(undefined)).decision, 'allow');
});
