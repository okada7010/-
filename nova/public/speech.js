// 声の入力（聞き取り）と出力（読み上げ）。ブラウザ標準の機能だけを使う。

// 読み上げ用に、記号や URL を取り除き、文ごとに分ける。
export function toSpeakable(text) {
  const s = String(text ?? '')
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

export function createSpeech({ rate = 1.1, pitch = 1 } = {}) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const supported = { listen: !!Rec, speak: !!synth && typeof window.SpeechSynthesisUtterance === 'function' };
  let rec = null;
  let speakRun = 0;
  let voiceName = '';

  // 日本語の声。自然な声（Natural / Online）を先に並べる
  const natural = (v) => (/natural|online/i.test(v.name) ? 0 : 1);
  const voices = () => (supported.speak ? synth.getVoices().filter((v) => /^ja/i.test(v.lang)).sort((a, b) => natural(a) - natural(b)) : []);
  const pickVoice = () => voices().find((v) => v.name === voiceName) ?? voices()[0] ?? null;

  return {
    supported,
    voices,
    setVoice(name) { voiceName = name; },
    setRate(r) { rate = r; },
    setPitch(p) { pitch = p; },
    onVoices(fn) { if (supported.speak) synth.addEventListener('voiceschanged', fn); },

    // 1 回聞き取る。聞き取れなければ ''。onInterim には途中の文字が届く。
    // pauseMs：話し終わったとみなす、無音の長さ。文の途中の息つぎで切れないよう、少し長めに待つ。
    listen(onInterim = () => {}, { pauseMs = 1300 } = {}) {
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
    stopListening() { if (rec) { const r = rec; rec = null; try { r.abort(); } catch { /* すでに止まっている */ } } },
    get listening() { return rec !== null; },

    // 読み上げる。止められたら途中で終わる。
    async speak(text) {
      if (!supported.speak) return;
      const run = ++speakRun;
      synth.cancel();
      for (const part of toSpeakable(text)) {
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
    stopSpeaking() { speakRun++; if (supported.speak) synth.cancel(); },
  };
}
