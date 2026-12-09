// 確認を少なくするモード（confirmMode: "less"）。聞くのは「消す操作」「作業フォルダの外への書き込み」
// 「外のサービスへ送る・共有する・作る」と、NOVA 自身・Claude Code の設定に触れるものだけ。
const DELETE_WORDS = /(^|[\s;&|(])(rm|rmdir|rd|del|erase|unlink|shred|format|remove-item|ri|rmtree)(?=$|[\s;&|)])|git\s+(clean|rm)\b|git\s+reset\s+--hard|git\s+branch\s+-D\b|(^|\s)-delete\b|--delete\b|\bdrop\s+(table|database)\b|\btruncate\b|\b(?:os\.remove|os\.unlink|shutil\.rmtree|rmSync|unlinkSync)\s*\(/i;
const WRITE_VERBS = /(^|[\s;&|(])(cp|mv|copy|move|xcopy|robocopy|copy-item|move-item|new-item|set-content|add-content|out-file|tee|mkdir|md|touch|ren|rename|rename-item)(?=$|[\s;&|)])/i;
const RISKY_EXEC = /(^|[\s;&|(])(curl|wget|invoke-webrequest|invoke-restmethod|iwr|irm)(?=$|[\s;&|)])|(^|\s)-(?:enc|encodedcommand|ec)\b/i;
const PROTECTED_TEXT = /(^|[\\/\s"'])\.claude([\\/\s"']|$)|claude(\.local)?\.md|\.mcp\.json/i;
const MCP_RISKY = /(delete|trash|remove|destroy|purge|drop|send|share|publish|post|create|upload|update|move|write|reply|forward|invite|transfer|pay)/i;

const unquote = (s) => s.replace(/^["']|["']$/g, '');
// 道に見える言葉（絶対の道・..・~・\\server）を拾う。引用符で囲まれた空白入りの道も 1 つとして扱う
export function pathTokens(cmd) {
  const tokens = String(cmd ?? '').match(/"[^"]*"|'[^']*'|[^\s;&|()=]+/g) ?? [];
  return tokens.map(unquote).filter((t) => /^[a-zA-Z]:[\\/]/.test(t) || /^(\\\\|\/\/)/.test(t) || t.startsWith('/') || t.startsWith('~') || /(^|[\\/])\.\.([\\/]|$)/.test(t));
}
function redirectTargets(cmd) {
  const out = [];
  const re = /\d?>>?\s*("[^"]*"|'[^']*'|[^\s;&|]+)/g;
  let m;
  while ((m = re.exec(cmd))) { const t = unquote(m[1]); if (!/^&\d$/.test(t) && !/^(\/dev\/null|nul)$/i.test(t)) out.push(t); }
  return out;
}

// コマンドが NOVA 自身や Claude Code の設定に触れるか（userRules の許可より優先して守る）
export function touchesProtected(cmd, ctx, isInside) {
  if (typeof cmd !== 'string' || cmd.trim() === '') return false;
  if (PROTECTED_TEXT.test(cmd)) return true;
  const dirs = ctx.protectedDirs ?? [];
  if (dirs.length === 0) return false;
  return pathTokens(cmd).some((p) => isInside(p, dirs, ctx.cwd));
}

export function lessMode(name, input, ctx, { isInside, isProtected }) {
  const inside = (p) => isInside(p, ctx.dirs, ctx.cwd);
  if (['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch'].includes(name)) return 'allow';
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)) {
    const p = input.file_path ?? input.notebook_path;
    return inside(p) && !isProtected(p, ctx) ? 'allow' : 'ask';
  }
  if (name === 'Bash' || name === 'PowerShell') {
    const c = typeof input.command === 'string' ? input.command : '';
    if (c.trim() === '') return 'ask';
    if (DELETE_WORDS.test(c)) return 'ask';
    if (RISKY_EXEC.test(c)) return 'ask';
    if (/\bgit\s+push\b/i.test(c)) return 'ask';
    // NOVA 自身・Claude Code の設定に触れるもの
    if (touchesProtected(c, ctx, isInside)) return 'ask';
    const paths = pathTokens(c);
    if (redirectTargets(c).some((t) => !inside(t) || isProtected(t, ctx))) return 'ask';
    if (WRITE_VERBS.test(c) && paths.some((p) => !inside(p))) return 'ask';
    // 外のフォルダへ移ってから書くもの
    const writes = WRITE_VERBS.test(c) || redirectTargets(c).length > 0;
    if (writes && /(^|[\s;&|(])(cd|pushd|chdir|set-location|sl)(?=$|[\s;&|)])/i.test(c) && paths.some((p) => !inside(p))) return 'ask';
    return 'allow';
  }
  if (name.startsWith('mcp__')) return MCP_RISKY.test(name.split('__').slice(2).join('__')) ? 'ask' : 'allow';
  return null; // そのほかの道具は、ふつうの決まりのまま
}
