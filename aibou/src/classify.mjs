// 道具の分け方：そのまま通す（allow）か、利用者に確認する（ask）か。
// 分からないものは必ず ask にする。

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead']);
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const PASS_TOOLS = new Set(['TodoWrite', 'Task', 'Agent', 'Skill', 'ToolSearch', 'AskUserQuestion',
  'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ExitPlanMode']);
const READ_COMMANDS = new Set(['ls', 'dir', 'pwd', 'cat', 'type', 'head', 'tail', 'wc', 'find', 'grep', 'rg',
  'findstr', 'where', 'which', 'whoami', 'date', 'echo', 'tree', 'stat']);
const GIT_READ = new Set(['status', 'log', 'diff', 'show', 'branch']);
const MCP_READ = /^(get|list|search|read|fetch|query|find|view|describe|who_am_i)(?![a-z])/i;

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
  const a = parts(p, cwd);
  return dirs.some((dir) => {
    const b = parts(dir, cwd);
    return b.length > 0 && b.length <= a.length && b.every((seg, i) => seg === a[i]);
  });
}

function words(seg) {
  return seg.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/^["']|["']$/g, ''));
}

function segmentIsReadOnly(seg) {
  const w = words(seg);
  if (w.length === 0) return false;
  const cmd = w[0];
  const args = w.slice(1);
  if (cmd === 'git') {
    if (args.some((a) => a.startsWith('--output') || a === '-o')) return false;
    if (GIT_READ.has(args[0])) {
      if (args[0] === 'branch') return args.slice(1).every((a) => ['-a', '-r', '-v', '-vv', '--list', '--all'].includes(a));
      return true;
    }
    return args[0] === 'remote' && (args.length === 1 || (args.length === 2 && args[1] === '-v'));
  }
  if (!READ_COMMANDS.has(cmd)) return false;
  if (cmd === 'find' && args.some((a) => /^-(delete|exec|execdir|ok|okdir|fls|fprint.*)$/.test(a))) return false;
  if (cmd === 'date' && args.some((a) => a === '-s' || a.startsWith('--set'))) return false;
  if (cmd === 'tree' && args.some((a) => a === '-o')) return false;
  return true;
}

export function isReadOnlyCommand(cmd) {
  if (typeof cmd !== 'string' || cmd.trim() === '') return false;
  if (/[;&><`\n\r]|\$\(/.test(cmd)) return false;
  return cmd.split('|').every(segmentIsReadOnly);
}

// 読むだけのコマンドでも、作業フォルダの外を指していたら確認する。
function commandStaysInside(cmd, ctx) {
  for (const seg of cmd.split('|')) {
    for (const a of words(seg).slice(1)) {
      if (a.startsWith('-')) continue;
      if (/^[~$%]/.test(a) || a.includes('$')) return false;
      const looksLikePath = a.includes('/') || a.includes('\\') || a === '..' || /^[a-zA-Z]:/.test(a);
      if (looksLikePath && !isInside(a, ctx.dirs, ctx.cwd)) return false;
    }
  }
  return true;
}

export function classify(toolName, toolInput, ctx) {
  const name = typeof toolName === 'string' ? toolName : '';
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {};
  const res = (decision, label, detail, extra = {}) => ({ decision, label, detail: cut(detail), ...extra });

  if (READ_TOOLS.has(name)) {
    const p = input.file_path ?? input.path ?? input.notebook_path ?? ctx.cwd;
    return res(isInside(p, ctx.dirs, ctx.cwd) ? 'allow' : 'ask', 'ファイルを読む', input.pattern ? `${p}（${input.pattern}）` : p);
  }
  if (WRITE_TOOLS.has(name)) {
    const p = input.file_path ?? input.notebook_path;
    return res(isInside(p, ctx.dirs, ctx.cwd) ? 'allow' : 'ask', 'ファイルを書く', p ?? '（場所が分かりません）');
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
    return res(ctx.approvedHosts.has(host) ? 'allow' : 'ask', 'ウェブのページを開く', input.url, { host });
  }
  if (name === 'Bash' || name === 'PowerShell') {
    const c = input.command;
    const ok = name === 'Bash' && isReadOnlyCommand(c) && commandStaysInside(c, ctx);
    return res(ok ? 'allow' : 'ask', 'コマンドを動かす', c ?? '（中身が分かりません）');
  }
  if (name.startsWith('mcp__')) {
    const last = name.split('__').pop();
    const read = MCP_READ.test(last) || /[_-]search/i.test(last);
    return res(read ? 'allow' : 'ask', read ? '外のサービスを見る' : '外のサービスを操作する', `${name} ${JSON.stringify(input)}`);
  }
  return res('ask', '道具を使う', `${name} ${JSON.stringify(input)}`);
}
