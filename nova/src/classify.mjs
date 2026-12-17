import { matchRule } from './userRules.mjs';
import { lessMode, touchesProtected } from './lessMode.mjs';

// 道具の分け方：そのまま通す（allow）か、利用者に確認する（ask）か。
// 分からないものは必ず ask にする。

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead']);
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const PASS_TOOLS = new Set(['TodoWrite', 'Task', 'Agent', 'Skill', 'ToolSearch', 'AskUserQuestion',
  'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ExitPlanMode']);
// find と rg は入れない（-exec・--pre などでコードが動く。探すのは Glob・Grep の道具でできる）
const READ_COMMANDS = new Set(['ls', 'dir', 'pwd', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'findstr',
  'where', 'which', 'whoami', 'date', 'echo', 'tree', 'stat']);
const GIT_READ = new Set(['status', 'log', 'diff', 'show']);
const GIT_FLAGS = new Set(['--oneline', '--stat', '--name-only', '--name-status', '--cached', '--staged', '--graph',
  '--all', '--short', '-s', '-p', '-n']);
const GIT_BRANCH_FLAGS = new Set(['-a', '-r', '-v', '-vv', '--list', '--all']);
// シェルが特別に扱う字。1 つでもあれば、読むだけとはみなさない（引用符で禁止の語を隠す手を防ぐ）
const SHELL_SPECIAL = /[;&><`\n\r\\"'{}*?[\]~$%!^()]/;
const PROTECTED_NAMES = new Set(['claude.md', 'claude.local.md', '.mcp.json']);
const PROTECTED_DIRS = new Set(['.claude', '.git']);

const cut = (s, n = 200) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// 道を、比べられる形（部分の並び）にする。相対の道は cwd から解く。
function parts(p, cwd) {
  let s = String(p).replace(/\\/g, '/');
  const abs = (x) => x.startsWith('/') || /^[a-zA-Z]:\//.test(x) || /^[a-zA-Z]:$/.test(x);
  if (!abs(s)) s = String(cwd).replace(/\\/g, '/') + '/' + s;
  const win = /^[a-zA-Z]:/.test(s);
  const out = [];
  for (const seg of s.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (out.length > (win ? 1 : 0)) out.pop(); continue; }
    out.push(win ? seg.toLowerCase() : seg);
  }
  return out;
}

export function isInside(p, dirs, cwd) {
  if (typeof p !== 'string' || p === '' || p.includes('\0')) return false;
  if (p.startsWith('~')) return false;
  if (/^[a-zA-Z]:(?![\\/])/.test(p)) return false; // 「C:foo」は、そのドライブの今いる場所からの道。どこを指すか分からない
  const a = parts(p, cwd);
  return dirs.some((dir) => {
    const b = parts(dir, cwd);
    return b.length > 0 && b.length <= a.length && b.every((seg, i) => seg === a[i]);
  });
}

function words(seg) {
  return seg.trim().split(/\s+/).filter(Boolean);
}

const isFlag = (a) => /^-[a-zA-Z0-9]+$/.test(a) || /^--[a-z][a-z-]*$/.test(a);

function segmentIsReadOnly(seg) {
  const w = words(seg);
  if (w.length === 0) return false;
  const cmd = w[0];
  const args = w.slice(1);
  if (cmd === 'git') {
    const sub = args[0];
    const rest = args.slice(1);
    if (sub === 'remote') return rest.length === 0 || (rest.length === 1 && rest[0] === '-v');
    if (sub === 'branch') return rest.every((a) => GIT_BRANCH_FLAGS.has(a));
    if (!GIT_READ.has(sub)) return false;
    return rest.every((a) => (a.startsWith('-') ? GIT_FLAGS.has(a) || /^-\d+$/.test(a) : /^[\w./@:-]+$/.test(a)));
  }
  if (!READ_COMMANDS.has(cmd)) return false;
  if (cmd === 'date') return args.length === 0;
  if (cmd === 'tree') return args.every((a) => (a.startsWith('-') ? /^-[adfL]+$/.test(a) : true));
  return args.every((a) => !a.startsWith('-') || isFlag(a));
}

export function isReadOnlyCommand(cmd) {
  if (typeof cmd !== 'string' || cmd.trim() === '') return false;
  if (SHELL_SPECIAL.test(cmd)) return false;
  return cmd.split('|').every(segmentIsReadOnly);
}

// 読むだけのコマンドでも、引数が作業フォルダの外を指していたら確認する。
function commandStaysInside(cmd, ctx) {
  for (const seg of cmd.split('|')) {
    for (const a of words(seg).slice(1)) {
      if (a.startsWith('-')) continue;
      if (!isInside(a, ctx.dirs, ctx.cwd)) return false;
    }
  }
  return true;
}

// Glob の pattern などが、作業フォルダの外を指していないか。
function patternInside(pat, ctx) {
  if (pat === undefined || pat === null) return true;
  if (typeof pat !== 'string') return false;
  const s = pat.replace(/\\/g, '/');
  if (s.startsWith('~') || s.split('/').includes('..')) return false;
  if (/^[a-zA-Z]:/.test(s) || s.startsWith('/')) {
    const fixed = s.slice(0, s.search(/[*?[{]|$/));
    const dir = fixed.slice(0, fixed.lastIndexOf('/') + 1) || '/';
    return isInside(dir, ctx.dirs, ctx.cwd);
  }
  return true;
}

// タスクの連絡ファイル（config の taskNotes）そのものか。同じ道のときだけ
export function isTaskNotes(p, ctx) {
  if (!ctx.taskNotes || typeof p !== 'string' || p === '' || p.includes('\0') || p.startsWith('~')) return false;
  if (/^[a-zA-Z]:(?![\\/])/.test(p)) return false;
  const a = parts(p, ctx.cwd);
  const b = parts(ctx.taskNotes, ctx.cwd);
  if (!/\.md$/i.test(b.at(-1) ?? '')) return false;
  const win = /^[a-zA-Z]:/.test(ctx.taskNotes);
  return a.length === b.length && a.every((seg, i) => (win ? seg.toLowerCase() === b[i].toLowerCase() : seg === b[i]));
}

// 書き換えると Claude Code やNOVA の動きが変わる場所か。
function isProtected(p, ctx) {
  if (typeof p !== 'string') return true;
  const segs = p.replace(/\\/g, '/').split('/').map((x) => x.toLowerCase());
  if (segs.some((x) => PROTECTED_DIRS.has(x))) return true;
  if (PROTECTED_NAMES.has(segs.at(-1))) return true;
  return isInside(p, ctx.protectedDirs ?? [], ctx.cwd);
}

function mcpAllowed(name, list) {
  return (list ?? []).some((pat) => (pat.endsWith('__*') ? name.startsWith(pat.slice(0, -1)) && name.length > pat.length - 1 : pat === name));
}

const TRUSTED_HOSTS = new Set(['www.jma.go.jp']);

export function classify(toolName, toolInput, ctx) {
  const name = typeof toolName === 'string' ? toolName : '';
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {};
  const res = (decision, label, detail, extra = {}) => ({ decision, label, detail: cut(detail), ...extra });
  let base = baseClassify(name, input, ctx, res);
  // 確認を少なくするモード：消す操作と、作業フォルダの外への書き込みだけ聞く
  if (ctx.confirmMode === 'less' && base.decision === 'ask' && lessMode(name, input, ctx, { isInside, isProtected }) === 'allow') base = { ...base, decision: 'allow' };
  const rules = ctx.userRules;
  if (!rules) return base;
  // ふだんの Claude Code の設定に合わせる。禁止は許可より強い
  const opt = { cwd: ctx.cwd, home: ctx.home ?? '', base: ctx.cwd };
  const hit = (list, forDeny) => list.some((r) => { try { return matchRule(r.rule, name, input, { ...opt, base: r.base }, { forDeny }); } catch { return false; } });
  if (hit(rules.deny, true)) return { ...base, decision: 'deny', label: `${base.label}（Claude Code の設定で禁止）` };
  if (base.decision === 'allow') return base;
  // NOVA の仕組みと、Claude Code の設定ファイルを書き換えるものは、許可の規則があっても聞く
  if (WRITE_TOOLS.has(name) && isProtected(input.file_path ?? input.notebook_path, ctx)) return base;
  if ((name === 'Bash' || name === 'PowerShell') && touchesProtected(input.command, ctx, isInside)) return base;
  if (rules.mode === 'bypassPermissions' || hit(rules.allow, false)) return { ...base, decision: 'allow', label: `${base.label}（Claude Code の設定で許可済み）` };
  return base;
}

function baseClassify(name, input, ctx, res) {

  if (READ_TOOLS.has(name)) {
    const p = input.file_path ?? input.path ?? input.notebook_path ?? ctx.cwd;
    if (name === 'Read' && isTaskNotes(p, ctx)) return res('allow', 'ファイルを読む', p);
    const ok = isInside(p, ctx.dirs, ctx.cwd) && patternInside(input.glob, ctx) && (name !== 'Glob' || patternInside(input.pattern, ctx));
    return res(ok ? 'allow' : 'ask', 'ファイルを読む', input.pattern ? `${p}（${input.pattern}）` : p);
  }
  if (WRITE_TOOLS.has(name)) {
    const p = input.file_path ?? input.notebook_path;
    // 声で言ったタスクの消込・追加を書き残すファイルは、聞かずに書く（そのファイルだけ）
    if (name !== 'NotebookEdit' && isTaskNotes(p, ctx) && !isProtected(p, ctx)) return res('allow', 'タスクの消込・追加を書き残す', p);
    const ok = isInside(p, ctx.dirs, ctx.cwd) && !isProtected(p, ctx);
    return res(ok ? 'allow' : 'ask', 'ファイルを書く', p ?? '（場所が分かりません）');
  }
  if (name === 'WebSearch') return res('allow', 'ウェブを検索する', input.query);
  if (PASS_TOOLS.has(name)) return res('allow', '段取りをする', input.description ?? input.skill ?? name);
  if (name === 'WebFetch') {
    let host;
    try {
      const u = new URL(input.url);
      if (u.protocol === 'http:' || u.protocol === 'https:') host = u.hostname.toLowerCase();
    } catch { /* 壊れた URL は確認へ */ }
    if (!host) return res('ask', 'ウェブのページを開く', input.url ?? '（URL が分かりません）');
    // 気象庁の予報データ（天気を答えるのに使う。読むだけの公開データ）は確認なしで読む
    const trusted = TRUSTED_HOSTS.has(host);
    return res(trusted || ctx.approvedHosts.has(host) ? 'allow' : 'ask', 'ウェブのページを開く', input.url, { host });
  }
  if (name === 'Bash' || name === 'PowerShell') {
    const c = input.command;
    const ok = name === 'Bash' && isReadOnlyCommand(c) && commandStaysInside(c, ctx);
    return res(ok ? 'allow' : 'ask', 'コマンドを動かす', c ?? '（中身が分かりません）');
  }
  if (name.startsWith('mcp__')) {
    const read = mcpAllowed(name, ctx.allowedMcpTools);
    return res(read ? 'allow' : 'ask', read ? '外のサービスを使う（設定で許可済み）' : '外のサービスを使う', `${name} ${JSON.stringify(input)}`);
  }
  return res('ask', '道具を使う', `${name} ${JSON.stringify(input)}`);
}
