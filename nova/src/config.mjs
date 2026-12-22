// 設定を読む。config.local.json が無ければ既定で動く。
import fs from 'node:fs';
import path from 'node:path';
import { checkLogDir } from './convlog.mjs';

// 配る人が用意する既定（defaults.local.json）。リポジトリには入れない。読めなければ無いものとする
function readDefaults(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'defaults.local.json'), 'utf8').replace(/^\uFEFF/, ''));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch { return {}; }
}

// 2 つのフォルダの並びを合わせる（重なりは 1 つ）。自分の設定が並びでなければ、そのまま返して下で断る
function mergeDirs(mine, given) {
  if (mine !== undefined && !Array.isArray(mine)) return mine;
  const extra = Array.isArray(given) ? given.filter((d) => typeof d === 'string' && d.trim() !== '') : [];
  const out = [];
  for (const d of [...(mine ?? []), ...extra]) if (!out.some((x) => String(x).toLowerCase() === String(d).toLowerCase())) out.push(d);
  return out;
}

// タスクの連絡ファイルとして受け付けるか。空は「書かない」。この PC のドライブの .md だけ
export function checkTaskNotes(v) {
  if (typeof v !== 'string') return { ok: false, error: 'ファイルの場所を文字で入れてください' };
  const file = v.trim();
  if (file === '') return { ok: true, file: '' };
  if (file.length > 400) return { ok: false, error: 'ファイルの場所が長すぎます' };
  if (file.startsWith('\\\\') || file.startsWith('//')) return { ok: false, error: 'ネットワークの場所は使えません' };
  if (!(path.win32.isAbsolute(file) && /^[A-Za-z]:[\\/]/.test(file)) && !path.posix.isAbsolute(file)) return { ok: false, error: 'G:\\… のように、ドライブから書いてください' };
  if (!/\.md$/i.test(file)) return { ok: false, error: '.md のファイルにしてください' };
  return { ok: true, file };
}

export function loadConfig(dir) {
  const file = path.join(dir, 'config.local.json');
  let user = {};
  if (fs.existsSync(file)) {
    try { user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch (e) { throw new Error(`config.local.json を読めません（JSON の書き方を確かめてください）：${e.message}`); }
    if (!user || typeof user !== 'object' || Array.isArray(user)) throw new Error('config.local.json の中身は { } の形にしてください');
  }
  const c = {
    port: user.port ?? 8765,
    workDir: user.workDir ?? process.cwd(),
    // 作業フォルダのほかに使うフォルダ。自分の設定と、配られた既定（物件の記録先など）を合わせる
    extraDirs: mergeDirs(user.extraDirs, readDefaults(dir).extraDirs),
    claudeCommand: user.claudeCommand ?? 'claude',
    speechRate: user.speechRate ?? 1.1,
    allowedMcpTools: user.allowedMcpTools ?? [],
    voicevoxUrl: user.voicevoxUrl ?? 'http://127.0.0.1:50021',
    logDir: user.logDir ?? readDefaults(dir).logDir ?? '',
    followClaudeSettings: user.followClaudeSettings ?? true,
    confirmMode: user.confirmMode ?? readDefaults(dir).confirmMode ?? 'standard',
    speechEngine: user.speechEngine ?? readDefaults(dir).speechEngine ?? 'browser',
    whisperModel: user.whisperModel ?? 'large-v3-turbo',
    whisperPort: user.whisperPort ?? 0, // 0 は空いているポートを自動で選ぶ
    pythonCommand: user.pythonCommand ?? '',
    // 使うモデル（"opus" など）。空なら Claude Code の既定のモデル
    model: user.model ?? readDefaults(dir).model ?? '',
    // 考える深さ（low／medium／high／xhigh／max）。空なら Claude Code の既定
    effort: user.effort ?? readDefaults(dir).effort ?? 'medium',
    // 使用量を読む間隔（秒）。読みすぎると上限の問い合わせ自体が止められるので、60 秒より短くしない
    usageIntervalSec: user.usageIntervalSec ?? 180,
    // その日はじめて画面を開いたときに、あいさつと前回の日報の「次のアクション」を読み上げる
    morningGreeting: user.morningGreeting ?? readDefaults(dir).morningGreeting ?? true,
    // あいさつのあとに Claude Code へ頼むこと（例：「今日の予定をカレンダーで確かめて、短く教えて」）。空なら頼まない
    morningPrompt: user.morningPrompt ?? readDefaults(dir).morningPrompt ?? '',
    // 天気で地域を言わなかったときの地域（例：東京都、大阪府）。空なら Claude Code が聞き返す
    weatherArea: user.weatherArea ?? readDefaults(dir).weatherArea ?? '',
    // 自分の声だけに反応する（Whisper のとき）。voiceThreshold は「同じ人」とみなす似ている度合い（0.2〜0.9）
    voiceOnly: user.voiceOnly ?? false,
    // Claude Code を起動しっぱなしにして、返事を速くする（うまく動かないときは false で、頼むたびに起動する）
    keepClaudeRunning: user.keepClaudeRunning ?? true,
    voiceThreshold: user.voiceThreshold ?? 0.5,
    // 声で言ったタスクの消込・追加を書き残すファイル（.md）。空なら書かない
    taskNotes: user.taskNotes ?? readDefaults(dir).taskNotes ?? '',
  };
  if (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535) throw new Error('config.local.json の port は 1〜65535 の数にしてください');
  if (typeof c.workDir !== 'string' || !fs.existsSync(c.workDir) || !fs.statSync(c.workDir).isDirectory())
    throw new Error(`config.local.json の workDir のフォルダが見つかりません：${c.workDir}`);
  if (!Array.isArray(c.extraDirs) || c.extraDirs.some((d) => typeof d !== 'string')) throw new Error('config.local.json の extraDirs は、フォルダの道の並びにしてください');
  if (typeof c.claudeCommand !== 'string' || c.claudeCommand === '') throw new Error('config.local.json の claudeCommand は文字で書いてください');
  if (typeof c.speechRate !== 'number' || !(c.speechRate >= 0.5 && c.speechRate <= 2)) throw new Error('config.local.json の speechRate は 0.5〜2 の数にしてください');
  if (!Array.isArray(c.allowedMcpTools) || c.allowedMcpTools.some((d) => typeof d !== 'string' || !d.startsWith('mcp__')))
    throw new Error('config.local.json の allowedMcpTools は、mcp__ で始まる道具の名前の並びにしてください');
  // VOICEVOX は、この PC の中で動いているものだけを使う（読み上げる文を外へ送らない）
  let vv = null;
  try { vv = new URL(c.voicevoxUrl); } catch { /* 下で断る */ }
  if (typeof c.voicevoxUrl !== 'string' || !vv || vv.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(vv.hostname))
    throw new Error('config.local.json の voicevoxUrl は、http://127.0.0.1:50021 のように、この PC の中の場所にしてください');
  c.voicevoxUrl = vv.origin;
  if (!['browser', 'whisper'].includes(c.speechEngine)) throw new Error('config.local.json の speechEngine は "browser" か "whisper" にしてください');
  if (typeof c.whisperModel !== 'string' || !/^[A-Za-z0-9._\-/]+$/.test(c.whisperModel)) throw new Error('config.local.json の whisperModel は、small や large-v3-turbo のような名前にしてください');
  if (!Number.isInteger(c.whisperPort) || c.whisperPort < 0 || c.whisperPort > 65535 || c.whisperPort === c.port) throw new Error('config.local.json の whisperPort は、0（自動）か、port と違う 1〜65535 の数にしてください');
  if (typeof c.model !== 'string' || !/^[A-Za-z0-9._\-\[\]]*$/.test(c.model)) throw new Error('config.local.json の model は、opus のようなモデルの名前にしてください');
  if (!['', 'low', 'medium', 'high', 'xhigh', 'max'].includes(c.effort)) throw new Error('config.local.json の effort は low／medium／high／xhigh／max のどれかにしてください');
  if (!Number.isInteger(c.usageIntervalSec) || c.usageIntervalSec < 60) throw new Error('config.local.json の usageIntervalSec は 60 以上の整数にしてください');
  if (typeof c.keepClaudeRunning !== 'boolean') throw new Error('config.local.json の keepClaudeRunning は true か false にしてください');
  if (typeof c.voiceOnly !== 'boolean') throw new Error('config.local.json の voiceOnly は true か false にしてください');
  if (typeof c.voiceThreshold !== 'number' || !(c.voiceThreshold >= 0.2 && c.voiceThreshold <= 0.9)) throw new Error('config.local.json の voiceThreshold は 0.2〜0.9 の数にしてください');
  if (typeof c.morningGreeting !== 'boolean') throw new Error('config.local.json の morningGreeting は true か false にしてください');
  if (typeof c.weatherArea !== 'string' || c.weatherArea.length > 40) throw new Error('config.local.json の weatherArea は 40 文字までの地域名で書いてください（例：東京都）');
  if (typeof c.morningPrompt !== 'string' || c.morningPrompt.length > 1000) throw new Error('config.local.json の morningPrompt は 1000 文字までの文字で書いてください');
  if (typeof c.pythonCommand !== 'string') throw new Error('config.local.json の pythonCommand は文字で書いてください');
  if (!['standard', 'less'].includes(c.confirmMode)) throw new Error('config.local.json の confirmMode は "standard" か "less" にしてください');
  if (typeof c.followClaudeSettings !== 'boolean') throw new Error('config.local.json の followClaudeSettings は true か false にしてください');
  const tn = checkTaskNotes(c.taskNotes);
  if (!tn.ok) throw new Error(`config.local.json の taskNotes：${tn.error}`);
  c.taskNotes = tn.file;
  const ld = checkLogDir(c.logDir);
  if (!ld.ok) throw new Error(`config.local.json の logDir：${ld.error}`);
  c.logDir = ld.dir;
  return c;
}
