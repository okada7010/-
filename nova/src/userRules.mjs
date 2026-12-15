// この PC の Claude Code の許可設定（settings.json の permissions）を読み、道具に当てはまるかを調べる。
// NOVA でも、ふだんの Claude Code と同じものを聞かずに通し、同じものを断るため。
import fs from 'node:fs';
import path from 'node:path';

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead']);
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

// 利用者の設定（~/.claude/settings.json）と、作業フォルダの設定（.claude/settings.json・settings.local.json）を合わせる
export function loadClaudeRules({ home, workDir }) {
  const out = { allow: [], deny: [], mode: 'default' };
  const files = [
    [path.join(home, '.claude', 'settings.json'), home],
    [path.join(workDir, '.claude', 'settings.json'), workDir],
    [path.join(workDir, '.claude', 'settings.local.json'), workDir],
  ];
  for (const [file, base] of files) {
    let j;
    try { j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { continue; }
    const p = j && typeof j === 'object' ? j.permissions : null;
    if (!p || typeof p !== 'object') continue;
    for (const k of ['allow', 'deny']) {
      if (Array.isArray(p[k])) for (const rule of p[k]) if (typeof rule === 'string' && rule.trim()) out[k].push({ rule: rule.trim(), base });
    }
    if (typeof p.defaultMode === 'string') out.mode = p.defaultMode;
  }
  return out;
}

// 道を「/」区切り・Windows なら小文字にそろえる
function norm(p, cwd) {
  let s = String(p).replace(/\\/g, '/');
  if (/^\/[a-zA-Z]\//.test(s) && /^[a-zA-Z]:/.test(String(cwd))) s = `${s[1]}:${s.slice(2)}`; // /c/Users → c:/Users
  const abs = s.startsWith('/') || /^[a-zA-Z]:\//.test(s);
  if (!abs) s = String(cwd).replace(/\\/g, '/').replace(/\/$/, '') + '/' + s;
  const win = /^[a-zA-Z]:/.test(s);
  const segs = [];
  for (const seg of s.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (segs.length > (win ? 1 : 0)) segs.pop(); continue; }
    segs.push(seg);
  }
  const r = (win ? '' : '/') + segs.join('/');
  return win ? r.toLowerCase() : r;
}

// gitignore 風の道の型を、正規表現にする（** はいくつものフォルダ、* は 1 つの名前の中）
function globToRe(pat) {
  let re = '';
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '*' && pat[i + 1] === '*') { re += '.*'; i++; if (pat[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // 型に * が無ければ、そのフォルダの中身も含める。* があれば、型のとおりのものだけ
  return new RegExp(`^${re}${/[*?]/.test(pat) ? '' : '(/.*)?'}$`);
}

function pathMatches(spec, filePath, { cwd, home, base }) {
  if (typeof filePath !== 'string' || filePath === '') return false;
  let pat;
  if (spec.startsWith('//')) pat = spec.slice(1).replace(/^\/([a-zA-Z]:\/)/, '$1'); // //C:/x → C:/x
  else if (spec.startsWith('~/')) pat = String(home).replace(/\\/g, '/') + spec.slice(1);
  else if (spec.startsWith('/')) pat = String(base).replace(/\\/g, '/') + spec;
  else pat = spec;
  const np = norm(pat, cwd);
  const nf = norm(filePath, cwd);
  return globToRe(np).test(nf);
}

// コマンドを、つないだ部分ごとに分ける。別のコマンドを中で動かすもの・ファイルへの書き出しは null（許可の規則では通さない）
function commandParts(cmd) {
  if (typeof cmd !== 'string' || cmd.trim() === '') return null;
  if (/`|\$\(|<\(|>\(|\r|\n/.test(cmd)) return null;
  const cleaned = cmd.replace(/\s*\d?>&\d/g, '').replace(/\s*\d?>\s*(\/dev\/null|nul)\b/gi, '');
  if (/[<>]/.test(cleaned)) return null;
  return cleaned.split(/\s*(?:&&|\|\||;|\||&)\s*/).map((s) => s.trim()).filter(Boolean);
}

function commandMatches(spec, c) {
  if (spec.endsWith(':*')) { const pre = spec.slice(0, -2); return c === pre || c.startsWith(pre + ' '); }
  if (spec.includes('*')) return new RegExp('^' + spec.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(c);
  return c === spec;
}

// rule が道具に当てはまるか。forDeny のときは、つないだコマンドのどれか 1 つに当てはまれば当てはまるとする
export function matchRule(rule, toolName, input = {}, { cwd, home, base }, { forDeny = false } = {}) {
  const m = /^([A-Za-z0-9_\-*]+)(?:\((.*)\))?$/s.exec(String(rule).trim());
  if (!m) return false;
  const [, tool, spec] = m;
  if (tool.startsWith('mcp__')) {
    if (!toolName.startsWith('mcp__')) return false;
    const t = tool.endsWith('__*') ? tool.slice(0, -3) : tool;
    return toolName === t || toolName.startsWith(t + '__');
  }
  const sameTool = tool === toolName || (tool === 'Edit' && WRITE_TOOLS.has(toolName)) || (tool === 'Read' && READ_TOOLS.has(toolName));
  if (!sameTool) return false;
  if (spec === undefined || spec === '' || spec === '*') return true;
  if (toolName === 'Bash') {
    if (forDeny) {
      const whole = String(input.command ?? '');
      const pieces = whole.split(/\s*(?:&&|\|\||;|\||&|\n)\s*/).map((s) => s.trim()).filter(Boolean);
      return [whole.trim(), ...pieces].some((c) => commandMatches(spec, c));
    }
    const parts = commandParts(input.command);
    return !!parts && parts.length > 0 && parts.every((c) => commandMatches(spec, c));
  }
  if (toolName === 'WebFetch') {
    const d = /^domain:(.+)$/.exec(spec);
    if (!d) return false;
    let host;
    try { host = new URL(input.url).hostname.toLowerCase(); } catch { return false; }
    const want = d[1].toLowerCase();
    return want.startsWith('*.') ? host.endsWith(want.slice(1)) : host === want;
  }
  if (READ_TOOLS.has(toolName) || WRITE_TOOLS.has(toolName)) {
    const p = input.file_path ?? input.notebook_path ?? input.path ?? (READ_TOOLS.has(toolName) ? cwd : undefined);
    return pathMatches(spec, p, { cwd, home, base });
  }
  return false;
}
