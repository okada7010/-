// 頭脳：PC に入っている Claude Code（claude -p）を、発話 1 回ごとに子プロセスで動かす。
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseRateLimitEvent } from './usage.mjs';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

export const HOOK_PATH = fileURLToPath(new URL('./hook.mjs', import.meta.url));

export const VOICE_PROMPT = [
  'あなたはいま、声で話す相手として使われています。利用者は声で頼み、あなたの返事は音声で読み上げられます。',
  '返事は短く、話し言葉の、です・ます調にしてください。まず結論を言い、長くても3文か4文にまとめます。',
  '見出し、箇条書き、表、コード、URL、絵文字、記号は使わないでください。読み上げると聞き取れません。',
  '長い結果（一覧、文書、調べた内容）は作業フォルダのファイルに保存し、声では要点と保存した場所だけを伝えてください。',
  '道具の使用が断られたときは、利用者が「いいえ」と答えたか、確認できなかったということです。別の道具や別のやり方で同じことをしようとせず、断られたことをそのまま伝えてください。',
  'ファイルを探す、読む、中身を検索するときは、コマンドではなく専用の道具（Read、Glob、Grep）を使ってください。コマンドの実行は、ほとんどの場合、利用者への確認が要るので、必要なときだけにします。',
  '聞き取りの誤りで意味が通らない頼みごとは、推測で実行せず、短く聞き返してください。',
].join('\n');

// よく使う言葉（words.txt）を、聞き違いを直す手がかりとして指示に足す。
export function voicePrompt(words) {
  if (!words || words.length === 0) return VOICE_PROMPT;
  return `${VOICE_PROMPT}\n利用者がよく使う言葉：${words.join('、')}。音声の聞き取りで、これらに音が近い別の言葉になっていたら、これらの言葉として受け取ってください。`;
}

// words.txt の中身を、言葉の並びにする。
export function parseWords(text) {
  const seen = new Set();
  for (const line of String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const w = line.trim().slice(0, 40);
    if (w === '' || w.startsWith('#')) continue;
    seen.add(w);
    if (seen.size >= 200) break;
  }
  return [...seen];
}

// stream-json の 1 行を、使う出来事だけに直す。知らない行は無視する。
export function parseStreamLine(line) {
  let j;
  try { j = JSON.parse(line); } catch { return []; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return [];
  if (j.type === 'system' && j.subtype === 'init' && typeof j.session_id === 'string') {
    const out = [{ type: 'session', id: j.session_id }];
    if (typeof j.model === 'string' && j.model) out.push({ type: 'model', model: j.model.slice(0, 80) });
    return out;
  }
  if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
    return j.message.content.filter((c) => c?.type === 'text' && typeof c.text === 'string' && c.text !== '')
      .map((c) => ({ type: 'text', text: c.text }));
  }
  if (j.type === 'rate_limit_event') { const r = parseRateLimitEvent(j); return r ? [{ type: 'rate', limit: r }] : []; }
  if (j.type === 'result') {
    return [{ type: 'done', text: typeof j.result === 'string' ? j.result : '', isError: j.is_error === true, sessionId: j.session_id ?? null }];
  }
  return [];
}

// 発話も設定の中身も、引数には入れない（発話は標準入力、設定と声向けの指示はファイルで渡す）。
// こうしておくと、Windows の cmd を経由しても、発話の中の & や > が命令として読まれない。
// model：使うモデル（空なら Claude Code の既定のモデル）。頼むたびに読む関数でもよい
// effort：考える深さ（low／medium／high／xhigh／max。空なら Claude Code の既定）
export function buildArgs({ sessionId, settingsFile, promptFile, extraDirs, model = '', effort = '' }) {
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none',
    ...(model ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    '--settings', settingsFile, '--append-system-prompt-file', promptFile,
    ...extraDirs.flatMap((d) => ['--add-dir', d]),
    ...(sessionId ? ['--resume', sessionId] : []),
  ];
}

// node は絶対の道で呼ぶ（PATH に node が無くてフックが起動に失敗すると、可否を聞けなくなる）。
export function hookSettings(execPath, hookPath) {
  const q = (p) => `"${p.replace(/\\/g, '/')}"`;
  return { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `${q(execPath)} ${q(hookPath)}`, timeout: 120 }] }] } };
}

// Windows で .cmd を動かすための 1 行。空白のある道は " " で囲む。cmd が特別に扱う字のある道は断る。
export function winCommandLine(command, args) {
  return [command, ...args].map((a, i) => {
    if (/["%&^|<>\r\n!]/.test(a)) throw new Error(`フォルダやコマンドの名前に、使えない字（" % & ^ | < > !）があります：${a}`);
    return i === 0 || /[\s()]/.test(a) || a === '' ? `"${a}"` : a;
  }).join(' ');
}

export function createClaudeBrain({ command = 'claude', cwd, extraDirs = [], port, token, spawn = childProcess.spawn, stopGraceMs = 3000, wordsFile = null, model = '', effort = '' }) {
  let files = null;
  const prepare = () => {
    // よく使う言葉は、書き足したらすぐ効くように、毎回読み直す
    let words = [];
    try { if (wordsFile) words = parseWords(fs.readFileSync(wordsFile, 'utf8')); } catch { /* 無ければ使わない */ }
    if (files) { fs.writeFileSync(files.promptFile, voicePrompt(words)); return files; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-'));
    files = { dir, settingsFile: path.join(dir, 'settings.json'), promptFile: path.join(dir, 'voice.txt') };
    fs.writeFileSync(files.settingsFile, JSON.stringify(hookSettings(process.execPath, HOOK_PATH)));
    fs.writeFileSync(files.promptFile, voicePrompt(words));
    return files;
  };
  return {
    cleanup() {
      if (!files?.dir) return;
      const d = files.dir;
      files = null;
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* 消せなくても終了は続ける */ }
    },
    run({ text, sessionId, onEvent }) {
      let doneSent = false;
      let stopped = false;
      let child = null;
      let buf = '';
      let errText = '';
      const out = new StringDecoder('utf8');
      const err = new StringDecoder('utf8');
      const emit = (e) => { try { onEvent(e); } catch { /* 画面側の失敗で頭脳を落とさない */ } };
      const done = (e) => { if (doneSent) return; doneSent = true; emit({ type: 'done', sessionId: null, ...e }); };
      const fail = (why) => done({ text: `Claude Code を動かせませんでした。${why}`, isError: true });
      const stoppedDone = () => done({ text: '止めました。', isError: false, stopped: true });
      const handleLine = (line) => {
        for (const e of parseStreamLine(line)) {
          if (e.type === 'done') done(e); else if (!doneSent) emit(e);
        }
      };
      try {
        const args = buildArgs({ sessionId, ...prepare(), extraDirs, model: typeof model === 'function' ? model(text) : model, effort: typeof effort === 'function' ? effort() : effort });
        const env = { ...process.env, NOVA_PORT: String(port), NOVA_TOKEN: token };
        const opts = { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
        // Windows の .cmd は直接は起動できないので、cmd を経由する（shell:true は使わない）
        child = /\.(cmd|bat)$/i.test(command)
          ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${winCommandLine(command, args)}"`], { ...opts, windowsVerbatimArguments: true })
          : spawn(command, args, opts);
        child.stdin.on('error', () => { /* 起動に失敗したときは、下の error で伝える */ });
        child.stdin.end(text);
      } catch (e) {
        fail(String(e?.message ?? e));
        return { stop() {} };
      }
      child.stdout.on('data', (d) => {
        buf += out.write(d);
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
      });
      child.stderr.on('data', (d) => { if (errText.length < 2000) errText += err.write(d); });
      child.on('error', (e) => {
        fail(e?.code === 'ENOENT' ? 'Claude Code が見つかりません。インストールとログインを確かめてください。' : String(e?.message ?? e));
      });
      child.on('close', (code) => {
        if (buf.trim()) handleLine(buf);
        if (stopped) return stoppedDone();
        const tail = errText.trim().split('\n').slice(-3).join(' ').slice(0, 300);
        fail(code === 0 ? '返事がないまま終わりました。' : `終了コード ${code}。${tail}`);
      });
      return {
        stop() {
          if (stopped || doneSent) return;
          stopped = true;
          try {
            // Windows では、cmd の先で動いている claude まで止める
            if (process.platform === 'win32' && child.pid) childProcess.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
            else child.kill();
          } catch { /* すでに終わっている */ }
          // 止めたのに終わりの知らせが来ないとき、画面を「作業中」のままにしない
          setTimeout(stoppedDone, stopGraceMs).unref?.();
        },
      };
    },
  };
}
