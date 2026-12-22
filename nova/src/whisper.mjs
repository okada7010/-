// Whisper の聞き取り（stt/whisper_server.py）を起動し、音声を渡して文字を受け取る。
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn as nodeSpawn } from 'node:child_process';

const NOT_INSTALLED = 'Whisper がまだ入っていません。NOVA を閉じて、NOVA のフォルダの SETUP_WHISPER.bat を実行してから、もう一度起動してください';

export const WHISPER_SCRIPT = fileURLToPath(new URL('../stt/whisper_server.py', import.meta.url));

export function pythonCandidates(configured, platform = process.platform) {
  if (configured) return [configured];
  return platform === 'win32' ? ['py', 'python'] : ['python3', 'python'];
}

// port：0 なら空いているポートを Whisper が選んで知らせる（前の Whisper が残っていても、ぶつからない）
export function createWhisper({ python, port = 0, model = 'large-v3-turbo', wordsFile = '', wordsFiles = null, voiceFile = '', voiceThreshold = 0.5, spawn = nodeSpawn, log = () => {}, fetchImpl = fetch }) {
  const token = crypto.randomBytes(24).toString('hex');
  let child = null;
  let started = false;
  let lastError = null; // 起動や読み込みの失敗
  let livePort = port; // Whisper が知らせたポート（0 のうちは、まだ知らない）
  const base = () => `http://127.0.0.1:${livePort}`;
  const headers = { 'x-nova-token': token };

  function start() {
    if (started) return;
    started = true;
    lastError = null;
    livePort = port;
    const tries = pythonCandidates(python);
    const attempt = (i) => {
      if (i >= tries.length) { lastError = 'python が見つかりません'; started = false; return; }
      let p;
      try {
        p = spawn(tries[i], [WHISPER_SCRIPT, '--port', String(port), '--model', model, ...(wordsFiles ?? [wordsFile]).filter(Boolean).flatMap((f) => ['--words', f]), ...(voiceFile ? ['--voice-file', voiceFile] : []), '--speaker-threshold', String(voiceThreshold)],
          { env: { ...process.env, NOVA_STT_TOKEN: token, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        // 標準入力は開けたままにする。NOVA が終わると閉じ、Whisper もそれを見て終わる
        p.stdin?.on?.('error', () => {});
      } catch { return attempt(i + 1); }
      child = p;
      let errText = '';
      p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
      p.stdout.on('data', (d) => {
        for (const line of String(d).split(/\r?\n/)) {
          const m = /^NOVA_STT_PORT (\d+)$/.exec(line.trim());
          if (m) livePort = Number(m[1]); else if (line.trim()) log(line.trim());
        }
      });
      p.stderr.on('data', (d) => { errText = (errText + d).slice(-2000); });
      p.on('error', (e) => { if (child === p) child = null; if (e.code === 'ENOENT') attempt(i + 1); else { lastError = e.message; started = false; } });
      p.on('exit', (code) => {
        if (child !== p) return;
        child = null; started = false;
        if (/No module named ['"]?(faster_whisper|numpy)/.test(errText)) lastError = NOT_INSTALLED;
        else lastError = `Whisper が止まりました（${code}）${errText ? '：' + errText.trim().split('\n').at(-1) : ''}`;
        log(lastError);
      });
    };
    attempt(0);
  }

  async function status() {
    if (!started && !child) return { state: lastError ? 'error' : 'off', error: lastError };
    if (!livePort) return lastError ? { state: 'error', error: lastError } : { state: 'loading', model };
    try {
      const r = await fetchImpl(`${base()}/health`, { headers, signal: AbortSignal.timeout(1500) });
      // 合言葉が合わない：前に起動した Whisper が、同じポートに残っている
      if (r.status === 401) return { state: 'error', error: `ポート ${livePort} に前の Whisper が残っています。PC を再起動するか、設定の whisperPort を 0 にしてください` };
      const j = await r.json();
      if (j.error) {
        // faster-whisper が入っていない（SETUP_WHISPER.bat をまだ実行していない）
        if (/No module named ['"]?(faster_whisper|ctranslate2|numpy|sherpa_onnx)/.test(j.error)) return { state: 'error', error: NOT_INSTALLED };
        return { state: 'error', error: `モデルを読み込めませんでした：${j.error}` };
      }
      const speaker = j.speaker ? { available: !!j.speaker.available, enrolled: !!j.speaker.enrolled, error: j.speaker.error ?? null } : null;
      return j.ready ? { state: 'ready', model: j.model, device: j.device, speaker } : { state: 'loading', model, speaker };
    } catch { return lastError ? { state: 'error', error: lastError } : { state: 'loading', model }; }
  }

  async function call(p, body, ms = 60000) {
    if (!livePort) throw Object.assign(new Error('まだ準備中です'), { status: 503 });
    const r = await fetchImpl(`${base()}${p}`, { method: 'POST', headers: { ...headers, 'content-type': 'audio/wav' }, body, signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? `whisper ${r.status}`), { status: r.status });
    return j;
  }

  // voiceOnly：登録した声と比べ、ほかの人の声なら文字にしない（{ text: '', rejected: true }）
  // prev：話の途中で区切ったとき、直前に文字にした言葉（続きの手がかり）。part：区切った一部
  async function transcribe(wav, { voiceOnly = false, prev = '', part = false } = {}) {
    const q = new URLSearchParams();
    if (voiceOnly) q.set('speaker', '1');
    if (prev) q.set('prev', String(prev).slice(-200));
    if (part) q.set('part', '1');
    const qs = q.toString();
    const j = await call(`/transcribe${qs ? `?${qs}` : ''}`, wav);
    return { text: String(j.text ?? ''), rejected: j.rejected === true, score: typeof j.score === 'number' ? j.score : null };
  }
  // 自分の声を登録する（10 秒ほどの WAV）／消す
  const enroll = async (wav) => call('/enroll', wav);
  const forget = async () => call('/forget', Buffer.alloc(0), 5000);

  function stop() { const p = child; child = null; started = false; try { p?.kill(); } catch { /* 止まっている */ } }
  // 聞き取りのモデルを変える（large-v3-turbo・sensevoice など）。動いていれば、起動し直す
  function setModel(m) {
    if (!m || m === model) return false;
    const wasOn = started || !!child;
    model = m;
    if (wasOn) { stop(); start(); }
    return true;
  }

  return { start, stop, setModel, status, transcribe, enroll, forget, get model() { return model; }, get token() { return token; } };
}
