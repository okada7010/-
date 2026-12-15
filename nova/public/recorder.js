// Whisper 用の録音。マイクの音から話し始め・話し終わりを見つけ、話した部分だけを NOVA のサーバー（/stt）へ送る。
import { createVad, createChunker, rms, downsample, encodeWav } from './audio.js';

export function createRecorder({ token, onRejected = () => {} }) {
  let ctx = null;
  let stream = null;
  let nodes = null; // { src, proc, mute }
  let active = null; // 録音中の処理（フレームを受け取る）
  let cancel = null;
  let floor = null; // 周りの音の大きさ（聞き取りをまたいで覚える）

  async function ensure() {
    if (stream && stream.active) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
    }
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    // 画面に一度も触れていないと、ブラウザは音を止めたままにする。そのときは、クリックを待つよう知らせる
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 800))]);
    if (ctx.state === 'suspended') { release(); throw new Error('not-allowed'); }
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const mute = ctx.createGain(); mute.gain.value = 0; // 録音した音は鳴らさない
    src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    proc.onaudioprocess = (e) => { active?.(e.inputBuffer.getChannelData(0)); };
    nodes = { src, proc, mute };
  }

  async function toText(frames, prev = '', part = false) {
    const n = frames.reduce((s, f) => s + f.length, 0);
    const all = new Float32Array(n);
    let o = 0; for (const f of frames) { all.set(f, o); o += f.length; }
    const wav = encodeWav(downsample(all, ctx.sampleRate));
    let r;
    try { r = await fetch('/stt', { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-nova-token': token, ...(prev ? { 'x-nova-prev': encodeURIComponent(prev.slice(-80)) } : {}), ...(part ? { 'x-nova-part': '1' } : {}) }, body: wav }); }
    catch { throw new Error('stt-failed:NOVA のサーバーにつながりません'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`stt-failed:${j.error ?? r.status}`);
    if (j.rejected) onRejected();
    return String(j.text ?? '');
  }

  // 1 回聞き取る。話さないまま waitMs たつか、止められたら ''。onInterim には様子（{ pending: true }）が届く
  function listen(onInterim = () => {}, { pauseMs = 1300, waitMs = 10000 } = {}) {
    stop();
    return new Promise((resolve, reject) => {
      let done = false;
      let wait = null;
      const finish = (v, err) => { if (done) return; done = true; active = null; cancel = null; clearTimeout(wait); if (err) reject(err); else resolve(v); };
      cancel = () => finish('');
      ensure().then(() => {
        if (done) return;
        const frameMs = (4096 / ctx.sampleRate) * 1000;
        let vad = createVad({ frameMs, pauseMs, floor });
        let pre = [];
        // 話しているあいだ、息つぎごとに区切って先に文字にしておく（話し終わったら、残りだけ文字にする）
        let chunker = null;
        let pieces = []; // 区切りごとの文字（順番どおり）
        let chain = Promise.resolve();
        let failed = null;
        let restVoiced = false; // 最後の区切りのあとに、声があったか
        const said = () => pieces.filter(Boolean).join('');
        // part：区切った一部（話の途中で送る分と、区切ったあとの残り）。区切らずに話し終えたときは全体を 1 回で送る
        const send = (frames, part) => {
          const i = pieces.length; pieces.push('');
          chain = chain.then(async () => {
            if (done || failed) return;
            try { pieces[i] = (await toText(frames, said(), part)).trim(); } catch (e) { failed = e; return; }
            if (!done && said()) onInterim(`${said()}…`, { pending: true });
          });
        };
        const reset = () => { chunker = null; pieces = []; chain = Promise.resolve(); failed = null; restVoiced = false; };
        wait = setTimeout(() => { floor = vad.floor; finish(''); }, waitMs);
        active = (data) => {
          const f = Float32Array.from(data);
          const ev = vad.push(rms(f));
          if (ev === 'start') {
            clearTimeout(wait);
            reset();
            chunker = createChunker({ frameMs });
            for (const p of pre) chunker.push(p, false);
            chunker.push(f, false); restVoiced = true;
            pre = [];
            onInterim('（聞き取っています…）', { pending: true });
            return;
          }
          if (vad.speaking) {
            const quiet = vad.quiet;
            if (!quiet) restVoiced = true;
            const piece = chunker.push(f, quiet);
            if (piece) { send(piece, true); restVoiced = false; }
            return;
          }
          if (ev === 'short') { // 咳や物音。捨てて、また待つ
            floor = vad.floor; reset(); vad = createVad({ frameMs, pauseMs, floor });
            onInterim('', { pending: true });
            wait = setTimeout(() => { floor = vad.floor; finish(''); }, waitMs);
            return;
          }
          if (ev === 'end') {
            floor = vad.floor; active = null;
            const rest = chunker.rest();
            if (restVoiced && rest.length) send(rest, pieces.length > 0);
            onInterim(said() ? `${said()}…` : '（文字にしています…）', { pending: true });
            chain.then(() => { if (failed && !said()) finish('', failed); else finish(said().trim()); });
            return;
          }
          pre.push(f); if (pre.length > 4) pre.shift(); // 話し始めの直前も少し残す（頭が切れないように）
        };
      }, (e) => finish('', e));
    });
  }

  // 決まった時間だけ録音して、WAV（16kHz）を返す（自分の声の登録に使う）。onTick には残りの秒数が届く
  async function capture(ms, onTick = () => {}) {
    stop();
    await ensure();
    return new Promise((resolve) => {
      const frames = [];
      const started = Date.now();
      let last = -1;
      const finish = () => { active = null; cancel = null; resolve(encodeWav(downsample(concat(frames), ctx.sampleRate))); };
      cancel = () => { active = null; cancel = null; resolve(null); };
      active = (data) => {
        frames.push(Float32Array.from(data));
        const left = Math.ceil((ms - (Date.now() - started)) / 1000);
        if (left !== last) { last = left; onTick(Math.max(0, left)); }
        if (Date.now() - started >= ms) finish();
      };
    });
  }
  function concat(frames) {
    const all = new Float32Array(frames.reduce((s, f) => s + f.length, 0));
    let o = 0; for (const f of frames) { all.set(f, o); o += f.length; }
    return all;
  }

  function stop() { cancel?.(); }

  // マイクを完全に手放す（会話モードを「切」にしたとき、ブラウザの録音中表示を消すため）
  function release() {
    stop();
    if (nodes) {
      nodes.proc.onaudioprocess = null;
      try { nodes.src.disconnect(); nodes.proc.disconnect(); nodes.mute.disconnect(); } catch { /* 無視 */ }
      nodes = null;
    }
    if (stream) {
      for (const t of stream.getTracks()) { try { t.stop(); } catch { /* 無視 */ } }
      stream = null;
    }
  }

  return { listen, capture, stop, release, get listening() { return cancel !== null; } };
}
