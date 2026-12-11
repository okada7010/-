// Claude の使用量（プランの上限に対する割合）を読む。
// claude -p に「/usage」を渡すと、モデルを使わずに（使用量を減らさずに）使用量の報告を返す。
// 報告の取得は回数に制限があるので、数分おきに読み、作業が終わったときにも読み直す。
import childProcess from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { winCommandLine } from './brain.mjs';

const LABELS = { session: '5時間', weekly_all: '週', five_hour: '5時間', seven_day: '週', seven_day_opus: '週・Opus', seven_day_sonnet: '週・Sonnet' };

function labelOf(kind, group) {
  if (LABELS[kind]) return LABELS[kind];
  if (/scoped|opus|sonnet/i.test(kind)) return `週・${group || kind}`;
  return String(kind ?? '').slice(0, 20);
}

const clampPct = (n) => Math.max(0, Math.min(100, Math.round(n * 10) / 10));

// /usage の文字の報告から割合を拾う（構造化した報告が無いとき）
// 例："Current session" の次の行に "23% used"
export function parseUsageText(text) {
  const limits = [];
  let heading = '';
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/[█▉▊▋▌▍▎▏░▒▓■□]+/g, ' ').trim();
    if (!line) continue;
    const m = /(\d+(?:\.\d+)?)\s*%\s*used/i.exec(line);
    if (m) {
      const h = heading || line;
      const kind = /session/i.test(h) ? 'session' : /week/i.test(h) && /all/i.test(h) ? 'weekly_all' : /week/i.test(h) ? 'weekly_scoped' : h;
      const group = /opus/i.test(h) ? 'Opus' : /sonnet/i.test(h) ? 'Sonnet' : '';
      limits.push({ kind, label: labelOf(kind, group), percent: clampPct(Number(m[1])), resetsAt: null });
      heading = '';
    } else if (!/^resets?\b/i.test(line)) heading = line;
  }
  return limits;
}

// stream-json の行の並びから、使用量を取り出す。見つからなければ null
export function parseUsageLines(lines) {
  let text = '';
  for (const line of lines) {
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const rep = j?.message?.usage_report ?? j?.usage_report;
    const list = rep?.rate_limits?.limits;
    if (Array.isArray(list)) {
      const limits = list.filter((l) => l && Number.isFinite(l.percent)).map((l) => ({
        kind: String(l.kind ?? ''), label: labelOf(l.kind, l.group), percent: clampPct(l.percent),
        resetsAt: typeof l.resets_at === 'string' ? l.resets_at : null,
      }));
      if (limits.length) return limits;
    }
    if (j?.type === 'result' && typeof j.result === 'string') text = j.result;
    else if (j?.type === 'assistant' && Array.isArray(j.message?.content)) {
      for (const c of j.message.content) if (c?.type === 'text' && typeof c.text === 'string') text += `\n${c.text}`;
    }
  }
  const limits = parseUsageText(text);
  return limits.length ? limits : null;
}

// 作業中に Claude Code が知らせる上限の変化（rate_limit_event）。割合は 0〜1
export function parseRateLimitEvent(j) {
  if (j?.type !== 'rate_limit_event' || !j.rate_limit_info) return null;
  const i = j.rate_limit_info;
  const kind = i.rateLimitType ?? i.rate_limit_type ?? null;
  const u = i.utilization;
  if (!kind || !Number.isFinite(u)) return null;
  const at = i.resetsAt ?? i.resets_at;
  return { kind: String(kind), label: labelOf(kind), percent: clampPct(u <= 1 ? u * 100 : u),
    resetsAt: Number.isFinite(at) ? new Date(at * 1000).toISOString() : null };
}

// 新しい値を、今の並びに重ねる（同じ種類は置き換える。5時間と週は同じものとして扱う）
const same = (a, b) => a.label === b.label;
export function mergeLimits(cur, add) {
  const out = [...(cur ?? [])];
  for (const l of add) {
    const i = out.findIndex((x) => same(x, l));
    if (i >= 0) out[i] = l; else out.push(l);
  }
  return out;
}

// /usage を数分おきに読む
function killTree(child) {
  if (!child) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      childProcess.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => { try { child.kill(); } catch { /* もう終わった */ } });
    } else child.kill();
  } catch { /* もう終わった */ }
}

export function createUsageWatcher({ command = 'claude', cwd, intervalMs = 180000, spawn = childProcess.spawn, onUpdate = () => {}, timeoutMs = 60000 }) {
  let timer = null;
  let running = false;
  let activeChild = null;
  function readOnce() {
    if (running) return;
    running = true;
    const lines = [];
    let buf = '';
    const dec = new StringDecoder('utf8');
    let child;
    const finish = (limits, error) => {
      if (!running) return;
      running = false;
      if (activeChild === child) activeChild = null;
      clearTimeout(kill);
      onUpdate({ limits, error, at: new Date().toISOString() });
    };
    const kill = setTimeout(() => { killTree(child); finish(null, '使用量の読み取りが時間内に終わりませんでした'); }, timeoutMs);
    try {
      const args = ['-p', '--output-format', 'stream-json', '--verbose'];
      const opts = { cwd, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true };
      child = /\.(cmd|bat)$/i.test(command)
        ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${winCommandLine(command, args)}"`], { ...opts, windowsVerbatimArguments: true })
        : spawn(command, args, opts);
      activeChild = child;
      child.stdin.on('error', () => {});
      child.stdin.end('/usage');
    } catch (e) { finish(null, String(e?.message ?? e)); return; }
    child.stdout.on('data', (d) => {
      buf += dec.write(d);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    child.on('error', (e) => finish(null, e?.code === 'ENOENT' ? 'Claude Code が見つかりません' : String(e?.message ?? e)));
    child.on('close', () => {
      if (buf.trim()) lines.push(buf);
      const limits = parseUsageLines(lines);
      finish(limits, limits ? null : 'この PC の Claude Code からは、使用量の割合を読めませんでした（claude.ai のプランでログインしているときだけ読めます）');
    });
  }
  return {
    start() { if (!timer) { readOnce(); timer = setInterval(readOnce, intervalMs); } },
    refresh: readOnce,
    stop() { clearInterval(timer); timer = null; killTree(activeChild); activeChild = null; },
  };
}
