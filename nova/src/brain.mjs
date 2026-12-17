// 頭脳：PC に入っている Claude Code（claude -p）を動かす。
// ふだんは起動しっぱなしにして（--input-format stream-json）、頼みを 1 行ずつ送る。起動の待ちが頼むたびに無くなる。
// 日報のような別の頼みは、これまでどおり 1 回ごとに起動する（oneShot）。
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
  '天気や気温を聞かれたら、ウェブ検索ではなく、気象庁の予報データを WebFetch で読んで答えてください。予報は https://www.jma.go.jp/bosai/forecast/data/forecast/地域コード.json（例：東京都は 130000）、地域コードは https://www.jma.go.jp/bosai/common/const/area.json の offices で調べられます。',
  'ウェブで調べたときも、出典の一覧は付けず、要点だけを話し言葉で答えてください。',
].join('\n');

// よく使う言葉（words.txt）を、聞き違いを直す手がかりとして指示に足す。
// 声で言った消込・決定・変更を書き残すファイルについての指示
export function notesPrompt(file) {
  if (!file) return '';
  return [
    '',
    `利用者がタスクや案件について、終わった・保留・追加して・日程が決まった・変わった・金額・出欠・方針などを話したら、それを次のファイルの末尾に1行ずつ書き足してください：${file}`,
    '書く前に、話した案件が既存のどの案件か（タスク一覧や案件の一覧、記録にある正式な案件名・番号）を確かめ、その名前で書きます。音声の聞き違いがあるので、直前に話していた案件や一覧の名前と照らします。どれか分からないときは書かずに「〇〇のことですか」と聞き返します。',
    '1行の形：「- yyyy年MM月dd日 HH:mm｜種類｜案件名（番号があれば番号）｜内容｜利用者の言葉」。種類は 完了／保留／追加／進捗／日程／金額／出欠／メモ／取消 のどれか。ファイルが無ければ、1行目を「# NOVA からの連絡（声で話した消込・決定・変更）」にして作ります。前の行は消さず、書き換えません。',
    '書いたら「記録しました。一覧には次の自動更新で反映されます」と短く伝えます。「完了として扱います」とだけ言って書かずに終えることはしません。',
    'タスクや案件の状況を答えるときは、一覧に加えてこのファイルも読み、一覧の更新日時より新しい行を反映して答えます（完了した項目は外し、追加は含め、日程・金額は新しいほうを使います）。',
  ].join('\n');
}

export function voicePrompt(words, { weatherArea = '', about = '', notes = '' } = {}) {
  const area = (weatherArea ? `\n天気で地域の指定がなければ「${weatherArea}」の予報を答えてください。` : '') + notesPrompt(notes);
  // 利用者が自分用に書いた設定（about-me.txt）。上の決まり（確認・安全）より優先しない
  const me = about ? `\n利用者について（利用者が書いた設定）：\n${about}` : '';
  if (!words || words.length === 0) return VOICE_PROMPT + area + me;
  return `${VOICE_PROMPT}${area}${me}\n利用者がよく使う言葉：${words.join('、')}。音声の聞き取りで、これらに音が近い別の言葉になっていたら、これらの言葉として受け取ってください。`;
}

// いくつかの言葉のファイル（配られた my-words.txt と、自分の words.txt）を合わせる。重なりは 1 つにする
export function loadWords(files) {
  const all = [];
  for (const f of files ?? []) {
    if (!f) continue;
    try { all.push(...parseWords(fs.readFileSync(f, 'utf8'))); } catch { /* 無ければ飛ばす */ }
  }
  return [...new Set(all)].slice(0, 200);
}

// 自分用の指示（about-me.txt）。# で始まる行は読まない。長すぎる分は切る
export function readAbout(file) {
  if (!file) return '';
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
      .filter((l) => !l.trim().startsWith('#')).join('\n').trim().slice(0, 4000);
  } catch { return ''; }
}

// words.txt の中身を、言葉の並びにする。
// Claude Code のログイン切れ・認証エラーか
export function isAuthError(text) {
  if (!text) return false;
  return /Failed to authenticate|claude auth login|Please run \/login|OAuth token (has )?expired|Invalid API key|authentication_error|not logged in|reached its time limit/i.test(String(text));
}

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
    if (j.parent_tool_use_id) return []; // 下請け（サブエージェント）の言葉は、返事にしない
    return j.message.content.filter((c) => c?.type === 'text' && typeof c.text === 'string' && c.text !== '')
      .map((c) => ({ type: 'text', text: c.text }));
  }
  // 返事を書き終えた印（道具を使わずに終わった）。このあと Claude Code は後片付け（要約など）をするので、
  // 終わりの知らせ（result）を待たずに、ここで返事を出す
  // 書いている途中の返事（文ごとに読み上げるため）。text ブロックの始まりで区切る
  if (j.type === 'stream_event' && !j.parent_tool_use_id && j.event?.type === 'content_block_start' && j.event.content_block?.type === 'text') {
    return [{ type: 'block_start' }];
  }
  if (j.type === 'stream_event' && !j.parent_tool_use_id && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta' && typeof j.event.delta.text === 'string') {
    return [{ type: 'delta', text: j.event.delta.text }];
  }
  if (j.type === 'stream_event' && !j.parent_tool_use_id && j.event?.type === 'message_delta' && j.event.delta?.stop_reason === 'end_turn') {
    return [{ type: 'end_turn' }];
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
// live：起動しっぱなしにする（頼みは標準入力に 1 行ずつ JSON で送る）
export function buildArgs({ sessionId, settingsFile, promptFile, extraDirs, model = '', effort = '', live = false }) {
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none',
    ...(live ? ['--input-format', 'stream-json', '--include-partial-messages'] : []),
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

// 起動しっぱなしの Claude Code に送る 1 行
export const userLine = (text) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`;
export const controlLine = (id, request) => `${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`;

export function createClaudeBrain({ command = 'claude', cwd, extraDirs = [], port, token, spawn = childProcess.spawn, stopGraceMs = 3000, wordsFile = null, model = '', effort = '', keepAlive = true, weatherArea = '', wordsFiles = null, aboutFile = null, taskNotes = '' }) {
  let files = null;
  let wordsNow = ''; // いまの声向けの指示（言葉が変わったら、起動しっぱなしの Claude Code を起動し直す）
  const prepare = () => {
    // よく使う言葉は、書き足したらすぐ効くように、毎回読み直す
    const words = loadWords(wordsFiles ?? [wordsFile]);
    wordsNow = voicePrompt(words, { weatherArea: typeof weatherArea === 'function' ? weatherArea() : weatherArea, about: readAbout(aboutFile), notes: typeof taskNotes === 'function' ? taskNotes() : taskNotes });
    if (files) { fs.writeFileSync(files.promptFile, wordsNow); return files; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-'));
    files = { dir, settingsFile: path.join(dir, 'settings.json'), promptFile: path.join(dir, 'voice.txt') };
    fs.writeFileSync(files.settingsFile, JSON.stringify(hookSettings(process.execPath, HOOK_PATH)));
    fs.writeFileSync(files.promptFile, wordsNow);
    return files;
  };
  const startChild = (args) => {
    const env = { ...process.env, NOVA_PORT: String(port), NOVA_TOKEN: token };
    const opts = { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
    // Windows の .cmd は直接は起動できないので、cmd を経由する（shell:true は使わない）
    return /\.(cmd|bat)$/i.test(command)
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${winCommandLine(command, args)}"`], { ...opts, windowsVerbatimArguments: true })
      : spawn(command, args, opts);
  };
  const killChild = (child) => {
    try {
      // Windows では、cmd の先で動いている claude まで止める
      if (process.platform === 'win32' && child.pid) childProcess.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
      else child.kill();
    } catch { /* すでに終わっている */ }
  };
  const pick = (v, text) => (typeof v === 'function' ? v(text) : v) ?? '';

  // ── 起動しっぱなしの Claude Code
  let live = null; // { child, key, model, sessionId, turns, queue: [turn], dead }
  let reqN = 0;
  function closeLive() {
    const l = live; live = null;
    if (!l) return;
    l.dead = true;
    try { l.child.stdin.end(); } catch { /* 無視 */ }
    killChild(l.child);
  }
  function openLive(sessionId, key, firstModel) {
    const args = buildArgs({ sessionId, ...prepare(), extraDirs, model: firstModel, effort: key.effort, live: true });
    const l = { key, model: firstModel, sessionId: sessionId ?? null, turns: 0, queue: [], dead: false, buf: '', errText: '' };
    l.child = startChild(args);
    const out = new StringDecoder('utf8');
    const err = new StringDecoder('utf8');
    l.child.stdin.on('error', () => { /* 落ちたときは close で伝える */ });
    const onLine = (line) => {
      const t = l.queue[0];
      for (const e of parseStreamLine(line)) {
        if (e.type === 'session') l.sessionId = e.id;
        if (!t) continue;
        if (e.type === 'done') { l.queue.shift(); t.finish(e); } else t.event(e);
      }
    };
    l.child.stdout.on('data', (d) => {
      l.buf += out.write(d);
      let i;
      while ((i = l.buf.indexOf('\n')) >= 0) { onLine(l.buf.slice(0, i)); l.buf = l.buf.slice(i + 1); }
    });
    l.child.stderr.on('data', (d) => { if (l.errText.length < 2000) l.errText += err.write(d); });
    const gone = (why) => {
      if (live === l) live = null;
      l.dead = true;
      for (const t of l.queue.splice(0)) t.lost(why);
    };
    l.child.on('error', (e) => gone(e?.code === 'ENOENT' ? 'Claude Code が見つかりません。インストールとログインを確かめてください。' : String(e?.message ?? e)));
    l.child.on('close', (code) => {
      if (l.buf.trim()) onLine(l.buf);
      const tail = l.errText.trim().split('\n').slice(-3).join(' ').slice(0, 300);
      gone(code === 0 ? '返事がないまま終わりました。' : `終了コード ${code}。${tail}`);
    });
    return l;
  }

  function runLive({ text, sessionId, onEvent }) {
    const emit = (e) => { try { onEvent(e); } catch { /* 画面側の失敗で頭脳を落とさない */ } };
    let doneSent = false;
    let stopped = false;
    let lastText = '';
    const done = (e) => { if (doneSent) return; doneSent = true; emit({ type: 'done', sessionId: null, ...e }); };
    const turn = {
      event(e) {
        if (doneSent) return;
        if (e.type === 'text') lastText = e.text;
        if (e.type === 'end_turn') { if (lastText && !stopped) emit({ type: 'final', text: lastText, sessionId: live?.sessionId ?? null }); return; }
        emit(e);
      },
      finish(e) { if (e.isError && isAuthError(e.text)) setTimeout(closeLive, 0); if (stopped) done({ text: '止めました。', isError: false, stopped: true, sessionId: e.sessionId }); else done(e); },
      lost(why) { if (stopped) done({ text: '止めました。', isError: false, stopped: true }); else done({ text: `Claude Code を動かせませんでした。${why}`, isError: true }); },
    };
    let l;
    try {
      const want = pick(model, text);
      prepare();
      const key = { effort: pick(effort), prompt: wordsNow, model: want === '' ? '' : '*' };
      const same = live && !live.dead && live.key.effort === key.effort && live.key.prompt === key.prompt && live.key.model === key.model
        && (live.sessionId === (sessionId ?? null) || (!sessionId && live.turns === 0 && !live.sessionId));
      if (!same) { closeLive(); live = openLive(sessionId, key, want); }
      l = live;
      if (want && l.model !== want) { l.child.stdin.write(controlLine(`m${++reqN}`, { subtype: 'set_model', model: want })); l.model = want; }
      l.turns += 1;
      l.queue.push(turn);
      l.child.stdin.write(userLine(text));
    } catch (e) {
      done({ text: `Claude Code を動かせませんでした。${String(e?.message ?? e)}`, isError: true });
      return { stop() {} };
    }
    return {
      stop() {
        if (stopped || doneSent) return;
        stopped = true;
        try { l.child.stdin.write(controlLine(`i${++reqN}`, { subtype: 'interrupt' })); } catch { /* 下で片づける */ }
        // 止まった知らせが来なければ、起動し直す（次の頼みは、会話の続きから始める）
        setTimeout(() => {
          if (doneSent) return;
          if (live === l) closeLive();
          done({ text: '止めました。', isError: false, stopped: true });
        }, stopGraceMs).unref?.();
      },
    };
  }

  return {
    // 前の会話を先に読み込んでおく（最初の頼みを速くする）
    warm(sessionId = null) {
      if (!keepAlive || (live && !live.dead)) return;
      try { prepare(); live = openLive(sessionId, { effort: pick(effort), prompt: wordsNow, model: pick(model, '') === '' ? '' : '*' }, ''); } catch { live = null; }
    },
    // 動いている Claude Code を閉じる（ログインし直したあと、次の頼みで新しく起動する）
    reset() { closeLive(); },
    cleanup() {
      closeLive();
      if (!files?.dir) return;
      const d = files.dir;
      files = null;
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* 消せなくても終了は続ける */ }
    },
    run({ text, sessionId, onEvent, oneShot = false }) {
      if (keepAlive && !oneShot) return runLive({ text, sessionId, onEvent });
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

// 書いている途中の返事から、読み上げてよいところ（文の終わりまで）を返す。
// コードの囲み（```）の中・出典の一覧（Sources: のあと）は読まない。まだ文が終わっていなければ ''
export function speakableSoFar(text) {
  let s = String(text ?? '');
  const src = s.search(/(^|\n)\s*(Sources|出典|参考)\s*[:：]/);
  if (src >= 0) s = s.slice(0, src);
  const end = Math.max(...['。', '！', '？', '!', '?', '\n'].map((c) => s.lastIndexOf(c)));
  if (end < 0) return '';
  const done = s.slice(0, end + 1);
  if ((done.match(/```/g) ?? []).length % 2 === 1) return done.slice(0, done.lastIndexOf('```'));
  return done;
}
