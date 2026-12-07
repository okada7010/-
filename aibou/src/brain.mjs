// 頭脳：PC に入っている Claude Code（claude -p）を、発話 1 回ごとに子プロセスで動かす。
import childProcess from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HOOK_PATH = fileURLToPath(new URL('./hook.mjs', import.meta.url));

export const VOICE_PROMPT = [
  'あなたはいま、声で話す相手として使われています。利用者は声で頼み、あなたの返事は音声で読み上げられます。',
  '返事は短く、話し言葉の、です・ます調にしてください。まず結論を言い、長くても3文か4文にまとめます。',
  '見出し、箇条書き、表、コード、URL、絵文字、記号は使わないでください。読み上げると聞き取れません。',
  '長い結果（一覧、文書、調べた内容）は作業フォルダのファイルに保存し、声では要点と保存した場所だけを伝えてください。',
  '道具の使用が断られたときは、利用者が「いいえ」と答えたか、確認できなかったということです。別の道具や別のやり方で同じことをしようとせず、断られたことをそのまま伝えてください。',
  '聞き取りの誤りで意味が通らない頼みごとは、推測で実行せず、短く聞き返してください。',
].join('\n');

// stream-json の 1 行を、使う出来事だけに直す。知らない行は無視する。
export function parseStreamLine(line) {
  let j;
  try { j = JSON.parse(line); } catch { return []; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return [];
  if (j.type === 'system' && j.subtype === 'init' && typeof j.session_id === 'string') return [{ type: 'session', id: j.session_id }];
  if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
    return j.message.content.filter((c) => c?.type === 'text' && typeof c.text === 'string' && c.text !== '')
      .map((c) => ({ type: 'text', text: c.text }));
  }
  if (j.type === 'result') {
    return [{ type: 'done', text: typeof j.result === 'string' ? j.result : '', isError: j.is_error === true, sessionId: j.session_id ?? null }];
  }
  return [];
}

export function buildArgs({ text, sessionId, hookPath, extraDirs, voicePrompt }) {
  const settings = JSON.stringify({
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${hookPath.replace(/\\/g, "/")}"`, timeout: 120 }] }] },
  });
  // 「-」で始まる発話がオプションとして読まれないよう、先頭に空白を足す
  const prompt = text.startsWith('-') ? ' ' + text : text;
  return [
    '-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none',
    '--settings', settings, '--append-system-prompt', voicePrompt,
    ...(sessionId ? ['--resume', sessionId] : []),
    ...extraDirs.flatMap((d) => ['--add-dir', d]),
  ];
}

export function createClaudeBrain({ command = 'claude', cwd, extraDirs = [], port, token, spawn = childProcess.spawn }) {
  return {
    run({ text, sessionId, onEvent }) {
      let doneSent = false;
      let stopped = false;
      let child = null;
      let buf = '';
      let errText = '';
      const emit = (e) => { try { onEvent(e); } catch { /* 画面側の失敗で頭脳を落とさない */ } };
      const done = (e) => { if (doneSent) return; doneSent = true; emit({ type: 'done', sessionId: null, ...e }); };
      const fail = (why) => done({ text: `Claude Code を動かせませんでした。${why}`, isError: true });
      const handleLine = (line) => {
        for (const e of parseStreamLine(line)) {
          if (e.type === 'done') done(e); else if (!doneSent) emit(e);
        }
      };
      try {
        const args = buildArgs({ text, sessionId, hookPath: HOOK_PATH, extraDirs, voicePrompt: VOICE_PROMPT });
        const env = { ...process.env, AIBOU_PORT: String(port), AIBOU_TOKEN: token };
        const opts = { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
        // Windows の .cmd は直接は起動できないので、cmd を経由する（shell:true は使わない）
        child = /\.(cmd|bat)$/i.test(command)
          ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command, ...args], opts)
          : spawn(command, args, opts);
      } catch (e) {
        fail(String(e?.message ?? e));
        return { stop() {} };
      }
      child.stdout.on('data', (d) => {
        buf += d.toString('utf8');
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
      });
      child.stderr.on('data', (d) => { if (errText.length < 2000) errText += d.toString('utf8'); });
      child.on('error', (e) => {
        fail(e?.code === 'ENOENT' ? 'Claude Code が見つかりません。インストールとログインを確かめてください。' : String(e?.message ?? e));
      });
      child.on('close', (code) => {
        if (buf.trim()) handleLine(buf);
        if (stopped) return done({ text: '止めました。', isError: false, stopped: true });
        const tail = errText.trim().split('\n').slice(-3).join(' ').slice(0, 300);
        fail(code === 0 ? '返事がないまま終わりました。' : `終了コード ${code}。${tail}`);
      });
      return {
        stop() {
          if (stopped || doneSent) return;
          stopped = true;
          try { child.kill(); } catch { /* すでに終わっている */ }
        },
      };
    },
  };
}
