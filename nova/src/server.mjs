// NOVA のサーバー。画面を配り、発話を頭脳に渡し、道具の可否を決める。127.0.0.1 だけで使う。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { classify } from './classify.mjs';
import { isAuthError, speakableSoFar } from './brain.mjs';
import { createConvLog, checkLogDir } from './convlog.mjs';
import { pickModel, resolveModel } from './modelPick.mjs';
import { mergeLimits } from './usage.mjs';
import { findWordCommand, applyWordCommand, addWord, createWordCounter } from './learnWords.mjs';
import { dayKey, findLastReport, greeting } from './morning.mjs';
import { quickAnswer } from './quick.mjs';
import { createLoopGuard } from './loopGuard.mjs';
import { isReportCommand, readTodayLog, reportPrompt, saveReport } from './report.mjs';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const MAX_BODY = 1024 * 1024;
const USER_NO = '利用者が「いいえ」と答えました';
const MODEL_NAME = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// token は画面用、hookToken はフック用。分けておくと、承認されたコマンドが自分で確認に「はい」と答えられない。
// saveLogDir：会話の記録の保存先を、設定ファイルに書き残す（起動側が渡す）
export function createApp({ config, brain, token, hookToken, confirmTimeoutMs = 60000, saveSetting = () => {}, loadRules = () => undefined, whisper = null, wordsFile = null, countsFile = null, usage = null, startUpdate = null, now = () => new Date(), stateStore = null, version = '', onQuit = null, startLogin = null, loginEveryMs = 10 * 60 * 1000 }) {
  // stateStore：前の会話の ID と、朝のあいさつをした日を覚える（src/state.mjs）。無ければ覚えない
  // startUpdate：画面の「入れ替える」で UPDATE.bat を起こす（Windows だけ）。true を返したら NOVA を閉じる
  // usage：使用量を数分おきに読む仕組み（src/usage.mjs）。無ければ作業中の知らせだけで表示する
  // wordsFile：聞き違えやすい言葉（words.txt）。言い直した言葉をここに覚える
  // whisper：PC の中の聞き取り（src/whisper.mjs）。無ければブラウザの聞き取りだけ
  // loadRules：この PC の Claude Code の許可設定を返す（道具を使うたびに読み直す）
  // ログイン切れのとき：直し方を伝え、ログインの窓を開く（何度も開かないよう、しばらくは 1 回だけ）
  let lastLoginAt = -Infinity;
  function loginMessage() {
    try { brain.reset?.(); } catch { /* 閉じられなくても返事は出す */ }
    let opened = false;
    const at = Date.now();
    if (startLogin && at - lastLoginAt >= loginEveryMs) {
      lastLoginAt = at;
      try { opened = startLogin() !== false; } catch { opened = false; }
    }
    return opened
      ? 'Claude Code のログインが切れています。ログインの窓を開いたので、そこで claude auth login を進めてブラウザーでログインし直してから、もう一度話しかけてください。'
      : 'Claude Code のログインが切れています。コマンドプロンプトで claude auth login を実行してログインし直してから、もう一度話しかけてください。';
  }
  const clients = new Set();
  const confirms = new Map(); // id → { info, finish(yes, why) }
  let approvedHosts = new Set();
  let sessionId = stateStore?.get().sessionId ?? null; // 前に閉じたときの会話から続ける
  let restored = !!sessionId; // 前の会話を読み込んだまま、まだ話していない
  const keepSession = () => stateStore?.set({ sessionId });
  let current = null; // 動いている作業 { handle }
  let state = 'idle';
  let runningModel = ''; // 最後に動いたときのモデル（Claude Code が知らせる）
  let modelActive = false; // いまモデルが動いているか
  let modelPick = null; // 自動のとき、この頼みに選んだモデル { model, why }
  const modelInfo = () => ({ setting: config.model ?? '', running: runningModel, active: modelActive, pick: modelPick });
  let usageInfo = { limits: [], at: null, error: null };
  let updateInfo = null; // 新しい版の知らせ { current, latest, notes, canUpdate }

  const send = (res, name, data) => { try { res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 切れた画面は close で外れる */ } };
  const broadcast = (name, data) => { for (const res of clients) send(res, name, data); };
  const setState = (s) => { if (state !== s) { state = s; broadcast('state', { state }); } };
  // 会話の記録。書けなかったら、続けて失敗している間は 1 回だけ画面に知らせる
  const convLog = createConvLog({ getDir: () => config.logDir });
  let logFailing = false;
  const record = (err) => {
    if (err && !logFailing) broadcast('activity', { label: '記録', detail: `会話の記録を保存できませんでした：${err.code ?? err.message}` });
    logFailing = !!err;
  };
  const refreshState = () => { if (current) setState(confirms.size > 0 ? 'confirming' : 'working'); };

  function safeRules() { try { return loadRules(); } catch { return undefined; } }

  function denyAllConfirms(why) {
    for (const c of [...confirms.values()]) c.finish(false, why);
  }

  // 道具を使ってよいかを決める。フック（/hook）と偽の頭脳の両方が、ここを通る。
  function decide(toolName, toolInput) {
    if (!current) return Promise.resolve({ decision: 'deny', reason: '作業中ではありません' });
    // 同じ操作を何度もくり返していたら止めて、やり方を変えてもらう
    current.guard ??= createLoopGuard();
    const loop = current.guard.note(toolName, toolInput);
    if (loop !== 'ok') {
      broadcast('activity', { label: 'くり返し', detail: `同じ操作（${toolName}）を ${loop.count} 回くり返そうとしたので止めました` });
      return Promise.resolve({ decision: 'deny', reason: `NOVA：同じ操作（${toolName}）をもう ${loop.count - 1} 回くり返しています。同じことをくり返さず、やり方を変えるか、うまくいかない理由を利用者に伝えてください。` });
    }
    const r = classify(toolName, toolInput, {
      dirs: [config.workDir, ...config.extraDirs], cwd: config.workDir, approvedHosts,
      protectedDirs: [ROOT], allowedMcpTools: config.allowedMcpTools ?? [],
      home: os.homedir(), userRules: safeRules(), confirmMode: config.confirmMode, taskNotes: config.taskNotes ?? '',
    });
    if (r.decision === 'deny') {
      broadcast('activity', { label: r.label, detail: r.detail });
      return Promise.resolve({ decision: 'deny', reason: `NOVA：${r.label}` });
    }
    if (r.decision === 'allow') {
      broadcast('activity', { label: r.label, detail: r.detail });
      refreshState();
      return Promise.resolve({ decision: 'allow', reason: 'NOVA：確認のいらない操作です' });
    }
    return new Promise((resolve) => {
      const id = crypto.randomBytes(8).toString('hex');
      const info = { id, label: r.label, detail: r.detail, question: `${r.label}。${r.detail}。実行してよいですか` };
      const timer = setTimeout(() => finish(false, '時間内に答えがなかったので、取りやめました'), confirmTimeoutMs);
      function finish(yes, why) {
        if (!confirms.has(id)) return;
        clearTimeout(timer);
        confirms.delete(id);
        if (yes && r.host) approvedHosts.add(r.host);
        record(convLog.confirm(r.label, r.detail, yes));
        broadcast('confirm_done', { id, yes });
        if (yes) broadcast('activity', { label: r.label, detail: r.detail });
        refreshState();
        resolve({ decision: yes ? 'allow' : 'deny', reason: yes ? '利用者が「はい」と答えました' : why });
      }
      confirms.set(id, { info, finish });
      broadcast('confirm', info);
      refreshState();
    });
  }
  brain.setAsk?.(decide);

  // 言い直しの回数（words.txt の横の word-counts.json）。3 回目で「覚えますか」と聞く
  const counter = wordsFile && countsFile ? createWordCounter({ countsFile, wordsFile }) : null;
  const askWords = []; // 作業が終わったら聞く言葉

  function stopWork() {
    askWords.length = 0;
    denyAllConfirms('利用者が止めました');
    current?.handle.stop();
  }

  function say(text) {
    // stream・streamSpoken：書いている途中の返事と、そのうち読み上げに回した分（文ごとに読み上げる）
    const mine = { fromRestored: restored, stream: '', streamSpoken: '' };
    current = mine;
    broadcast('user', { text });
    record(convLog.user(text));
    setState('thinking');
    // どのモデルで動くかを、すぐ画面に出す（名前は Claude Code が知らせたら正しいものに替わる）
    modelPick = config.model === 'auto' ? pickModel(text) : null;
    if (modelPick) runningModel = '';
    modelActive = true;
    broadcast('model', modelInfo());
    if (modelPick) broadcast('activity', { label: 'モデル', detail: `${MODEL_NAME[modelPick.model] ?? modelPick.model}（${modelPick.why}）` });
    mine.handle = brain.run({
      text, sessionId,
      onEvent(e) {
        if (current !== mine) return;
        if (e.type === 'session') { if (!mine.discard) sessionId = e.id; }
        else if (e.type === 'model') { runningModel = e.model; broadcast('model', modelInfo()); }
        else if (e.type === 'rate') { usageInfo = { ...usageInfo, limits: mergeLimits(usageInfo.limits, [e.limit]), at: new Date().toISOString(), error: null }; broadcast('usage', usageInfo); }
        else if (e.type === 'block_start') { mine.stream = ''; mine.streamSpoken = ''; }
        else if (e.type === 'delta') {
          // 書き終わった文から先に読み上げる（返事を全部書き終えるのを待たない）
          mine.stream += e.text;
          const can = speakableSoFar(mine.stream);
          if (can.length > mine.streamSpoken.length && can.startsWith(mine.streamSpoken)) {
            const part = can.slice(mine.streamSpoken.length);
            mine.streamSpoken = can;
            if (part.trim()) broadcast('say-part', { text: part });
          }
        }
        else if (e.type === 'text') {
          // 途中の言葉だけを作業の様子に出す（最後の言葉は返事として出るので、重ねない）
          if (mine.lastText) broadcast('activity', { label: 'NOVA', detail: mine.lastText.slice(0, 200) });
          mine.lastText = e.text;
        }
        // final：返事を書き終えた（Claude Code の後片付けを待たずに返事を出す）。そのあとの done は、ここに来ない
        else if (e.type === 'done' || e.type === 'final') {
          if (e.sessionId && !mine.discard) sessionId = e.sessionId;
          // 前の会話を読み込めなかったら（消えた・別の PC など）、次は新しい会話で始める
          // Claude Code のログイン切れは、会話のせいではないので会話は残す
          const authErr = !!e.isError && !e.stopped && isAuthError(e.text);
          const lost = !authErr && mine.fromRestored && e.isError && !e.stopped && !mine.discard;
          if (lost) sessionId = null;
          if (!mine.discard) { restored = false; keepSession(); }
          current = null;
          denyAllConfirms('作業が終わりました');
          let t = e.text || (e.isError ? 'うまくいきませんでした。' : 'おわりました。');
          if (authErr) t = loginMessage();
          else if (lost) t += ' 前の会話の続きを読み込めなかったので、次は新しい会話で始めます。もう一度話してください。';
          else if (e.isError) t += ' 続かないときは「新しい会話」を押してください。';
          // speakFrom：ここまでは、書いている途中にもう読み上げた（残りだけ読む）
          const spoken = mine.streamSpoken;
          const speakFrom = !e.isError && !e.stopped && spoken && t.startsWith(spoken) ? spoken.length : 0;
          broadcast('say', { text: t, isError: !!e.isError, stopped: !!e.stopped, ...(speakFrom ? { speakFrom } : {}) });
          record(convLog.bot(t));
          modelActive = false;
          broadcast('model', modelInfo());
          usage?.refresh();
          setState('idle');
          askNextWord();
        }
      },
    });
  }

  // その日はじめて画面を開いたら、あいさつと前回の日報の「次のアクション」を伝える（1 日 1 回）
  // morningPrompt があれば、続けてそれを Claude Code に頼む（例：今日の予定をカレンダーで調べて）
  function maybeGreet() {
    if (!stateStore || config.morningGreeting === false || current || state !== 'idle') return;
    const d = now();
    const key = dayKey(d);
    if (stateStore.get().greetedDay === key) return;
    stateStore.set({ greetedDay: key });
    const text = greeting(d, findLastReport(config.logDir, d));
    setTimeout(() => {
      if (current) return;
      broadcast('say', { text, isError: false, stopped: false, greeting: true });
      record(convLog.bot(text));
      if (config.morningPrompt) say(config.morningPrompt);
    }, 1500);
  }

  // 「終了」「日報を作って」：今日の会話の記録から日報を作り、記録と同じ月のフォルダに保存する
  function makeReport(text) {
    const d = now();
    broadcast('user', { text });
    record(convLog.user(text));
    const reply = (msg, isError = false) => { broadcast('say', { text: msg, isError, stopped: false }); record(convLog.bot(msg)); };
    if (!config.logDir) return reply('会話の記録の保存先が決まっていないので、日報を作れません。画面の「設定」で保存先を決めてください。');
    const log = readTodayLog(config.logDir, d);
    if (!log.trim()) return reply('今日の会話の記録がありません。');
    const mine = { report: true };
    const prompt = reportPrompt(log, d);
    current = mine;
    setState('thinking');
    modelPick = config.model === 'auto' ? pickModel(prompt) : null;
    if (modelPick) runningModel = '';
    modelActive = true;
    broadcast('model', modelInfo());
    broadcast('activity', { label: '日報', detail: '今日の会話の記録から日報を作っています' });
    mine.handle = brain.run({
      text: prompt, sessionId: null, oneShot: true, // 日報は今の会話とは別に、1 回だけ起動して作る
      onEvent(e) {
        if (current !== mine) return;
        if (e.type === 'model') { runningModel = e.model; broadcast('model', modelInfo()); }
        else if (e.type === 'rate') { usageInfo = { ...usageInfo, limits: mergeLimits(usageInfo.limits, [e.limit]), at: new Date().toISOString(), error: null }; broadcast('usage', usageInfo); }
        else if (e.type === 'done') {
          current = null;
          denyAllConfirms('作業が終わりました');
          modelActive = false;
          broadcast('model', modelInfo());
          if (e.stopped) reply('日報づくりを止めました。', false);
          else if (e.isError || !String(e.text ?? '').trim()) reply('日報を作れませんでした。もう一度「日報を作って」と言ってください。', true);
          else {
            try {
              const p = saveReport(config.logDir, d, e.text);
              broadcast('activity', { label: '日報', detail: p });
              reply(`今日の日報を保存しました。${path.basename(p)} です。`);
            } catch (err) { reply(`日報を保存できませんでした（${err.code ?? err.message}）。`, true); }
          }
          usage?.refresh();
          setState('idle');
        }
      },
    });
  }

  // 「〇〇を覚えて」なら words.txt に覚え、NOVA だけで答えて true。
  // 「△△じゃなくて〇〇」なら回数を数え（3 回目は作業のあとで聞く）、false（頼みとして渡す）
  function learnWord(text) {
    const c = wordsFile ? findWordCommand(text) : null;
    if (!c) return false;
    if (!c.only) {
      if (!counter) return false;
      try {
        const r = counter.note(c.word);
        if (r === 'ask' && !askWords.includes(c.word)) askWords.push(c.word);
        if (r === 'ask' || r === 'counted') broadcast('activity', { label: '言葉', detail: `「${c.word}」の言い直し ${counter.count(c.word)} 回目` });
      } catch { /* 数えられなくても頼みは続ける */ }
      return false;
    }
    let msg;
    try { msg = applyWordCommand(wordsFile, c); if (counter) counter.settle(c.word, c.action === 'add'); }
    catch (e) { msg = `言葉を覚えられませんでした（${e.code ?? e.message}）。`; }
    broadcast('user', { text });
    record(convLog.user(text));
    broadcast('say', { text: msg, isError: false, stopped: false });
    record(convLog.bot(msg));
    return true;
  }

  // 3 回言い直した言葉を「覚えますか」と聞く。答えが無い・止めたときは決めず、次の言い直しでまた聞く
  function askNextWord() {
    if (current || !counter || askWords.length === 0 || [...confirms.values()].some((c) => c.info.kind === 'word')) return;
    const word = askWords.shift();
    const id = crypto.randomBytes(8).toString('hex');
    const info = { id, kind: 'word', label: '言葉を覚える', detail: `「${word}」を words.txt に覚えます`,
      question: `「${word}」と ${counter.threshold} 回言い直されました。この言葉を覚えますか` };
    const timer = setTimeout(() => finish(false, '時間切れ'), confirmTimeoutMs);
    function finish(yes, why) {
      if (!confirms.has(id)) return;
      clearTimeout(timer);
      confirms.delete(id);
      broadcast('confirm_done', { id, yes });
      const decided = yes || why === USER_NO;
      let msg = null;
      try {
        if (yes) { addWord(wordsFile, word); msg = `「${word}」を覚えました。次から聞き取りやすくなります。`; }
        else if (decided) msg = `わかりました。「${word}」は覚えません。`;
        if (decided) counter.settle(word, yes);
      } catch (e) { msg = `言葉を覚えられませんでした（${e.code ?? e.message}）。`; }
      if (msg) { broadcast('say', { text: msg, isError: false, stopped: false }); record(convLog.bot(msg)); }
      if (!current) setState('idle');
      askNextWord();
    }
    confirms.set(id, { info, finish });
    record(convLog.bot(info.question));
    setState('confirming');
    broadcast('confirm', info);
  }

  const json = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const tokenOk = (t, want = token) => {
    if (typeof t !== 'string' || typeof want !== 'string') return false;
    const a = Buffer.from(t); const b = Buffer.from(want);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on('data', (d) => {
        size += d.length;
        if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.resume(); return; }
        chunks.push(d);
      });
      req.on('end', () => {
        if (size > MAX_BODY) return;
        try {
          const j = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not object');
          resolve(j);
        } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }

  const files = new Map(fs.readdirSync(PUBLIC).filter((f) => TYPES[path.extname(f)]).map((f) => [`/${f}`, f]));
  const SECURITY = {
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  };

  const post = {
    async '/say'(req, res) {
      const b = await readBody(req);
      if (typeof b.text !== 'string' || b.text.trim() === '') return json(res, 400, { error: '話す内容がありません' });
      if (current) return json(res, 409, { error: 'いま作業中です。終わるまで待つか、止めてください' });
      if (confirms.size > 0) { askWords.length = 0; denyAllConfirms('次の話に進みました'); }
      const text = b.text.trim().slice(0, 4000);
      if (learnWord(text)) return json(res, 200, { ok: true });
      if (isReportCommand(text)) { makeReport(text); return json(res, 200, { ok: true }); }
      // 時刻・日付は、Claude Code に聞かずにその場で答える（速い）
      const quick = quickAnswer(text, now());
      if (quick) {
        record(convLog.user(text));
        broadcast('say', { text: quick, isError: false, stopped: false });
        record(convLog.bot(quick));
        return json(res, 200, { ok: true });
      }
      say(text);
      json(res, 200, { ok: true });
    },
    async '/answer'(req, res) {
      const b = await readBody(req);
      if (typeof b.id !== 'string' || typeof b.yes !== 'boolean') return json(res, 400, { error: '答えの形が違います' });
      const c = confirms.get(b.id);
      if (!c) return json(res, 404, { error: 'その確認は、もう終わっています' });
      c.finish(b.yes, USER_NO);
      json(res, 200, { ok: true });
    },
    async '/stop'(req, res) { await readBody(req); stopWork(); json(res, 200, { ok: true }); },
    async '/new'(req, res) {
      await readBody(req);
      if (current) current.discard = true;
      stopWork();
      sessionId = null;
      restored = false;
      keepSession();
      brain.warm?.(null); // 次の会話の Claude Code を先に起動しておく
      approvedHosts = new Set();
      record(convLog.newConversation());
      json(res, 200, { ok: true });
    },
    // VOICEVOX（この PC の中の読み上げエンジン）の声の一覧。動いていなければ空
    async '/voices'(req, res) {
      await readBody(req);
      try {
        const r = await fetch(`${config.voicevoxUrl}/speakers`, { signal: AbortSignal.timeout(2000) });
        if (!r.ok) throw new Error('bad status');
        const voices = [];
        for (const sp of await r.json()) for (const st of sp.styles ?? []) {
          if (Number.isInteger(st.id) && voices.length < 500) voices.push({ id: st.id, name: `${String(sp.name).slice(0, 40)}（${String(st.name).slice(0, 40)}）` });
        }
        json(res, 200, { ok: true, voices });
      } catch { json(res, 200, { ok: true, voices: [] }); }
    },
    // VOICEVOX で 1 文を音にする
    async '/tts'(req, res) {
      const b = await readBody(req);
      if (typeof b.text !== 'string' || b.text.trim() === '' || !Number.isInteger(b.speaker) || b.speaker < 0) return json(res, 400, { error: '読み上げの形が違います' });
      const num = (v, d, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
      try {
        const sig = () => AbortSignal.timeout(20000);
        const q = await fetch(`${config.voicevoxUrl}/audio_query?${new URLSearchParams({ text: b.text.slice(0, 300), speaker: String(b.speaker) })}`, { method: 'POST', signal: sig() });
        if (!q.ok) throw new Error('query');
        const query = await q.json();
        query.speedScale = num(b.speed, 1, 0.5, 2);
        query.pitchScale = (num(b.pitch, 1, 0.5, 1.6) - 1) * 0.15; // 画面の「高さ」1 が、VOICEVOX の 0
        const s = await fetch(`${config.voicevoxUrl}/synthesis?speaker=${b.speaker}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(query), signal: sig() });
        if (!s.ok) throw new Error('synthesis');
        const wav = Buffer.from(await s.arrayBuffer());
        res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(wav);
      } catch { json(res, 502, { error: 'VOICEVOX で読み上げられませんでした' }); }
    },
    // 聞き取りの方法。engine が無ければ今の値と Whisper の状態を返す
    async '/stt-engine'(req, res) {
      const b = await readBody(req);
      // engine：browser（ブラウザ）・whisper（PC の中・Whisper）・sensevoice（PC の中・SenseVoice。速い）
      if (b.engine !== undefined) {
        if (!['browser', 'whisper', 'sensevoice'].includes(b.engine)) return json(res, 400, { error: '聞き取りの方法の値が違います' });
        if (b.engine !== 'browser' && !whisper) return json(res, 400, { error: 'Whisper を使えません' });
        const engine = b.engine === 'browser' ? 'browser' : 'whisper';
        let model = config.whisperModel;
        if (b.engine === 'sensevoice') model = 'sensevoice';
        else if (b.engine === 'whisper' && /^sensevoice$/i.test(model ?? '')) model = 'large-v3-turbo';
        try {
          saveSetting('speechEngine', engine);
          if (model !== config.whisperModel) saveSetting('whisperModel', model);
        } catch (e) { return json(res, 400, { error: `設定を保存できませんでした（${e.code ?? e.message}）` }); }
        config.speechEngine = engine;
        config.whisperModel = model;
        if (engine === 'whisper') { whisper.setModel?.(model); whisper.start(); }
      }
      const st = whisper ? await whisper.status() : { state: 'off', error: null };
      const now = config.speechEngine === 'whisper' && /^sensevoice$/i.test(config.whisperModel ?? '') ? 'sensevoice' : (config.speechEngine ?? 'browser');
      json(res, 200, { ok: true, engine: now, whisper: st });
    },
    // 自分の声だけに反応する（Whisper のとき）。on が無ければ今の値を返す
    async '/voice-only'(req, res) {
      const b = await readBody(req);
      if (b.on !== undefined) {
        if (typeof b.on !== 'boolean') return json(res, 400, { error: '値が違います' });
        try { saveSetting('voiceOnly', b.on); } catch (e) { return json(res, 400, { error: `設定を保存できませんでした（${e.code ?? e.message}）` }); }
        config.voiceOnly = b.on;
        broadcast('activity', { label: '声', detail: b.on ? '登録した声だけに反応します' : 'だれの声にも反応します' });
      }
      json(res, 200, { ok: true, on: !!config.voiceOnly });
    },
    // 登録した声を消す
    async '/voice-forget'(req, res) {
      await readBody(req);
      if (!whisper) return json(res, 503, { error: 'Whisper を使えません' });
      try { await whisper.forget(); json(res, 200, { ok: true }); }
      catch (e) { json(res, 502, { error: `消せませんでした：${e.message}` }); }
    },
    // 確認の多さ。mode が無ければ今の値を返す。standard：これまでどおり／less：消す操作と外への書き込みだけ聞く
    // 使うモデル。model が無ければ、今の設定と最後に動いたモデルを返す。空にすると Claude Code の既定
    async '/model'(req, res) {
      const b = await readBody(req);
      if (b.model === undefined) return json(res, 200, { ok: true, ...modelInfo() });
      if (typeof b.model !== 'string' || !/^[A-Za-z0-9._\-\[\]]{0,80}$/.test(b.model)) return json(res, 400, { error: 'モデルの名前が違います' });
      try { saveSetting('model', b.model); } catch (e) { return json(res, 400, { error: `設定を保存できませんでした（${e.code ?? e.message}）` }); }
      config.model = b.model;
      broadcast('model', modelInfo());
      json(res, 200, { ok: true, ...modelInfo() });
    },
    // 考える深さ。effort が無ければ今の値を返す
    async '/effort'(req, res) {
      const b = await readBody(req);
      if (b.effort === undefined) return json(res, 200, { ok: true, effort: config.effort ?? '' });
      if (!['', 'low', 'medium', 'high', 'xhigh', 'max'].includes(b.effort)) return json(res, 400, { error: '考える深さの値が違います' });
      try { saveSetting('effort', b.effort); } catch (e) { return json(res, 400, { error: `設定を保存できませんでした（${e.code ?? e.message}）` }); }
      config.effort = b.effort;
      json(res, 200, { ok: true, effort: b.effort });
    },
    // 使用量（プランの上限に対する割合）。最後に読んだ値を返す
    async '/usage'(req, res) { await readBody(req); json(res, 200, { ok: true, ...usageInfo }); },
    // 新しい版に入れ替える：UPDATE.bat を起こしてから、NOVA を閉じる（UPDATE.bat が新しい NOVA を開く）
    async '/update-now'(req, res) {
      await readBody(req);
      if (!updateInfo?.canUpdate || !startUpdate) return json(res, 400, { error: 'この PC では、画面から入れ替えられません。UPDATE.bat を押してください' });
      if (current) return json(res, 409, { error: 'いま作業中です。終わってから入れ替えてください' });
      let ok = false;
      try { ok = startUpdate() !== false; } catch { ok = false; }
      if (!ok) return json(res, 500, { error: 'UPDATE.bat を起動できませんでした。NOVA を閉じて UPDATE.bat を押してください' });
      json(res, 200, { ok: true });
      broadcast('activity', { label: '更新', detail: `${updateInfo.latest} に入れ替えます。NOVA をいったん閉じます` });
    },
    async '/confirm-mode'(req, res) {
      const b = await readBody(req);
      if (b.mode === undefined) return json(res, 200, { ok: true, mode: config.confirmMode ?? 'standard' });
      if (!['standard', 'less'].includes(b.mode)) return json(res, 400, { error: '確認の多さの値が違います' });
      try { saveSetting('confirmMode', b.mode); } catch (e) { return json(res, 400, { error: `設定を保存できませんでした（${e.code ?? e.message}）` }); }
      config.confirmMode = b.mode;
      json(res, 200, { ok: true, mode: b.mode });
    },
    // 会話の記録の保存先。dir が無ければ今の値を返す。空にすると記録しない。フォルダが無ければ作る
    async '/log-dir'(req, res) {
      const b = await readBody(req);
      if (b.dir === undefined) return json(res, 200, { ok: true, dir: config.logDir ?? '' });
      const c = checkLogDir(b.dir);
      if (!c.ok) return json(res, 400, { error: c.error });
      try {
        if (c.dir) fs.mkdirSync(c.dir, { recursive: true });
        saveSetting('logDir', c.dir);
      } catch (e) { return json(res, 400, { error: `そのフォルダを使えません（${e.code ?? e.message}）` }); }
      config.logDir = c.dir;
      logFailing = false;
      json(res, 200, { ok: true, dir: c.dir });
    },
    async '/hook'(req, res) {
      const b = await readBody(req);
      json(res, 200, await decide(b.tool_name, b.tool_input));
    },
  };

  const server = http.createServer((req, res) => {
    const port = server.address()?.port;
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes(req.headers.host)) { res.writeHead(403); return res.end('forbidden'); }
    const origin = req.headers.origin;
    if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) { res.writeHead(403); return res.end('forbidden'); }
    let url;
    try { url = new URL(req.url, `http://${req.headers.host}`); } catch { res.writeHead(400); return res.end(); }
    const p = url.pathname;

    // 2 つ目の NOVA を開いたとき、もう動いている NOVA かを見分ける（秘密は返さない）
    if (p === '/nova-info') {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      return json(res, 200, { nova: true, version });
    }
    // 新しく開いた NOVA から「閉じて」と頼まれたら閉じる。ブラウザのページからは送れない見出しを要る
    if (p === '/quit') {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      if (req.headers['x-nova-quit'] !== '1' || !onQuit) { res.writeHead(403); return res.end('forbidden'); }
      json(res, 200, { ok: true });
      setTimeout(() => onQuit(), 0);
      return;
    }
    if (p === '/' || files.has(p)) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      const name = p === '/' ? 'index.html' : files.get(p);
      let body = fs.readFileSync(path.join(PUBLIC, name));
      if (name === 'index.html') {
        body = Buffer.from(body.toString('utf8')
          .replace('__NOVA_TOKEN__', escAttr(token))
          .replace('__NOVA_RATE__', escAttr(config.speechRate)));
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(name)], ...SECURITY });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (p === '/events') {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      if (!tokenOk(url.searchParams.get('t'))) { res.writeHead(401); return res.end('unauthorized'); }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-content-type-options': 'nosniff' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      send(res, 'state', { state });
      for (const c of confirms.values()) send(res, 'confirm', c.info);
      if (updateInfo) send(res, 'update', updateInfo);
      if (restored && !current) send(res, 'activity', { label: '会話', detail: '前の会話の続きから話せます（切り替えるときは「新しい会話」）' });
      maybeGreet();
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* close で片づく */ } }, 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    // 音声（WAV）を受ける：/stt は文字にする、/voice-enroll は自分の声を登録する
    if (p === '/stt' || p === '/voice-enroll') {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      if (!tokenOk(req.headers['x-nova-token'])) { res.writeHead(401); return res.end('unauthorized'); }
      if (!whisper) return json(res, 503, { error: 'Whisper を使えません' });
      const chunks = []; let size = 0; let tooBig = false;
      req.on('data', (d) => { size += d.length; if (size > 20 * 1024 * 1024) tooBig = true; else chunks.push(d); });
      req.on('end', async () => {
        if (tooBig) return json(res, 413, { error: '音声が長すぎます' });
        const wav = Buffer.concat(chunks);
        if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF') return json(res, 400, { error: 'WAV ではありません' });
        if (p === '/voice-enroll') {
          try { const j = await whisper.enroll(wav); json(res, 200, { ok: true, seconds: j.seconds ?? null }); }
          catch (e) { json(res, e.status === 400 || e.status === 503 ? e.status : 502, { error: `声を登録できませんでした：${e.message}` }); }
          return;
        }
        try {
          let prev = '';
          try { prev = decodeURIComponent(String(req.headers['x-nova-prev'] ?? '')).slice(-200); } catch { prev = ''; }
          const r = await whisper.transcribe(wav, { voiceOnly: !!config.voiceOnly, ...(prev ? { prev } : {}), ...(req.headers['x-nova-part'] === '1' ? { part: true } : {}) });
          const out = typeof r === 'string' ? { text: r } : r;
          if (out.rejected) broadcast('activity', { label: '声', detail: `登録した声と違うので聞き流しました（似ている度合い ${out.score}）` });
          json(res, 200, { text: out.text ?? '', rejected: !!out.rejected });
        } catch (e) { json(res, e.status === 503 ? 503 : 502, { error: `Whisper で文字にできませんでした：${e.message}` }); }
      });
      return;
    }
    if (post[p]) {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      if (!tokenOk(req.headers['x-nova-token'], p === '/hook' ? hookToken : token)) { res.writeHead(401); return res.end('unauthorized'); }
      post[p](req, res).catch((e) => { if (!res.headersSent) json(res, e.status ?? 500, { error: e.status ? '受け取れない内容です' : 'サーバーの中で失敗しました' }); });
      return;
    }
    res.writeHead(404); res.end('not found');
  });

  return {
    server,
    decide,
    // 使用量を読んだ結果（src/usage.mjs から）。読めなかったときは、前の値を残して理由だけ足す
    setUsage(u) {
      usageInfo = u.limits ? { limits: mergeLimits(usageInfo.limits, u.limits), at: u.at, error: null } : { ...usageInfo, error: u.error };
      broadcast('usage', usageInfo);
    },
    // 新しい版の知らせ（src/update.mjs の checkUpdate の結果）。null なら知らせを消す
    setUpdate(u) {
      const next = u ? { current: u.current, latest: u.latest, notes: u.notes ?? '', canUpdate: !!(startUpdate && u.canUpdate !== false) } : null;
      if (JSON.stringify(next) === JSON.stringify(updateInfo)) return;
      updateInfo = next;
      broadcast('update', updateInfo ?? { latest: null });
    },
    // 最初の頼みを速くするため、Claude Code を先に起動して前の会話を読み込んでおく（ポートが取れてから呼ぶ）
    warm() { brain.warm?.(sessionId); },
    close() {
      usage?.stop();
      stopWork();
      for (const res of clients) res.end();
      server.close();
      server.closeAllConnections?.();
    },
  };
}
