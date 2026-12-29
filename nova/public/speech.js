// 声の入力（聞き取り）と出力（読み上げ）。聞き取りは、ブラウザの機能か、PC の中の Whisper（recorder.js）。
import { createRecorder } from './recorder.js';

// 読み上げ用に、記号や URL を取り除き、文ごとに分ける。
export function toSpeakable(text) {
  const s = String(text ?? '')
    // 調べた出典の一覧（Sources: のあと）は画面で見てもらい、読み上げない
    .replace(/(^|\n)\s*(Sources|出典|参考)\s*[:：][\s\S]*$/, '')
    .replace(/```[\s\S]*?```/g, '（コードは画面を見てください）')
    .replace(/https?:\/\/\S+/g, '（リンク）')
    .replace(/[#*`|_>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return [];
  const out = [];
  for (const part of s.split(/(?<=[。！？!?\n])/)) {
    let p = part.trim();
    while (p.length > 120) { out.push(p.slice(0, 120)); p = p.slice(120); }
    if (p) out.push(p);
  }
  return out;
}

export function createSpeech({ rate = 1.1, pitch = 1, token = '' } = {}) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const supported = { listen: !!Rec, speak: !!synth && typeof window.SpeechSynthesisUtterance === 'function' };
  let rec = null;
  let speakRun = 0;
  let voiceName = '';
  let engine = 'browser';
  let onFallback = () => {};
  const recorder = typeof navigator !== 'undefined' && navigator.mediaDevices ? createRecorder({ token, onRejected: () => onRejected() }) : null;
  let onRejected = () => {};

  // VOICEVOX（この PC の中の読み上げエンジン）。動いていれば、声の一覧に加わる。名前は「vv:番号」
  let vvVoices = [];
  let ctx = null;
  let source = null;
  const vvPost = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nova-token': token }, body: JSON.stringify(body) });
  async function vvFetch(part, speaker) {
    const r = await vvPost('/tts', { text: part, speaker, speed: rate, pitch });
    if (!r.ok) throw new Error('tts');
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') await ctx.resume();
    return ctx.decodeAudioData(await r.arrayBuffer());
  }
  function vvPlay(buffer) {
    return new Promise((resolve) => {
      const s = ctx.createBufferSource();
      source = s;
      s.buffer = buffer; s.connect(ctx.destination);
      s.onended = () => { if (source === s) source = null; resolve(); };
      s.start();
    });
  }
  const vvStop = () => { if (source) { const s = source; source = null; try { s.stop(); } catch { /* すでに止まっている */ } } };

  // 日本語の声。自然な声（Natural / Online）を先に並べる
  const natural = (v) => (/natural|online/i.test(v.name) ? 0 : 1);
  const voices = () => (supported.speak ? synth.getVoices().filter((v) => /^ja/i.test(v.lang)).sort((a, b) => natural(a) - natural(b)) : []);
  const pickVoice = () => voices().find((v) => v.name === voiceName) ?? voices()[0] ?? null;

  return {
    supported,
    voices,
    setVoice(name) { voiceName = name; },
    // 聞き取りの方法。Whisper で失敗したら、ブラウザの聞き取りに戻して fn で知らせる
    setEngine(e) {
      engine = e === 'whisper' && recorder ? 'whisper' : 'browser';
      if (engine !== 'whisper') recorder?.release();
    },
    get engine() { return engine; },
    releaseMic() { this.stopListening(); recorder?.release(); },
    // 自分の声の登録用に、ms のあいだ録音して WAV を返す（Whisper の録音を使う）
    canCapture: () => !!recorder,
    capture(ms, onTick) { this.stopListening(); return recorder.capture(ms, onTick); },
    // 登録した声と違うので聞き流したとき
    onRejected(fn) { onRejected = fn; },
    onEngineFallback(fn) { onFallback = fn; },
    vvVoices: () => vvVoices,
    async loadVvVoices() {
      try { const j = await (await vvPost('/voices', {})).json(); vvVoices = Array.isArray(j.voices) ? j.voices : []; } catch { vvVoices = []; }
      return vvVoices;
    },
    setRate(r) { rate = r; },
    setPitch(p) { pitch = p; },
    onVoices(fn) { if (supported.speak) synth.addEventListener('voiceschanged', fn); },

    // 1 回聞き取る。聞き取れなければ ''。onInterim には途中の文字が届く。
    // pauseMs：話し終わったとみなす、無音の長さ。文の途中の息つぎで切れないよう、少し長めに待つ。
    async listen(onInterim = () => {}, { pauseMs = 1300, filter, busy } = {}) {
      if (engine === 'whisper') {
        this.stopListening();
        try { return await recorder.listen(onInterim, { pauseMs, ...(filter ? { filter } : {}), ...(busy ? { busy } : {}) }); } catch (e) {
          if (!String(e.message).startsWith('stt-failed:')) throw e;
          engine = 'browser';
          onFallback(e.message.slice('stt-failed:'.length));
          return '';
        }
      }
      return this.listenBrowser(onInterim, { pauseMs });
    },
    listenBrowser(onInterim = () => {}, { pauseMs = 1300 } = {}) {
      if (!supported.listen) return Promise.reject(new Error('no-recognition'));
      this.stopListening();
      return new Promise((resolve, reject) => {
        const r = new Rec();
        rec = r;
        r.lang = 'ja-JP'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
        let finalText = '';
        let lastText = '';
        let pause = null;
        let settled = false;
        const settle = (fn, v) => { if (settled) return; settled = true; clearTimeout(pause); if (rec === r) rec = null; fn(v); };
        r.onresult = (e) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
          }
          lastText = finalText + interim;
          onInterim(lastText);
          // 言葉が届くたびに待ち直す。しばらく黙ったら、話し終わりとして締める
          clearTimeout(pause);
          pause = setTimeout(() => { try { r.stop(); } catch { /* すでに終わっている */ } }, pauseMs);
        };
        r.onerror = (e) => {
          if (e.error === 'no-speech' || e.error === 'aborted') return settle(resolve, '');
          settle(reject, new Error(e.error));
        };
        r.onend = () => settle(resolve, (finalText || lastText).trim());
        try { r.start(); } catch (e) { settle(reject, e); }
      });
    },
    stopListening() { recorder?.stop(); if (rec) { const r = rec; rec = null; try { r.abort(); } catch { /* すでに止まっている */ } } },
    get listening() { return rec !== null || !!recorder?.listening; },

    // 読み上げる。止められたら途中で終わる。
    async speak(text) {
      if (!supported.speak) return;
      const run = ++speakRun;
      synth.cancel(); vvStop();
      const parts = toSpeakable(text);
      const m = /^vv:(\d+)$/.exec(voiceName);
      if (m && parts.length > 0) {
        // 次の文の音を先に作っておき、文の間が空かないようにする。失敗したら、残りはブラウザの声で読む
        try {
          const speaker = Number(m[1]);
          let next = vvFetch(parts[0], speaker);
          while (parts.length > 0) {
            const buffer = await next;
            if (run !== speakRun) return;
            parts.shift();
            next = parts.length > 0 ? vvFetch(parts[0], speaker) : null;
            next?.catch(() => {});
            await vvPlay(buffer);
            if (run !== speakRun) return;
          }
          return;
        } catch { /* 下の、ブラウザの声に切り替える */ }
      }
      for (const part of parts) {
        if (run !== speakRun) return;
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(part);
          u.lang = 'ja-JP'; u.rate = rate; u.pitch = pitch;
          const v = pickVoice(); if (v) u.voice = v;
          u.onend = resolve; u.onerror = resolve;
          synth.speak(u);
        });
      }
    },
    stopSpeaking() { speakRun++; vvStop(); if (supported.speak) synth.cancel(); },
  };
}
