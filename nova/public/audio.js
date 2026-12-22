// 録音した音の下ごしらえ（話し始め・話し終わりの判定、16kHz への変換、WAV にする）。ブラウザと node の両方で動く。

export function rms(frame) {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / (frame.length || 1));
}

// 声が始まった・終わったを決める。frameMs ごとの音の大きさ（rms）を順に渡す。
// 周りの音の大きさ（floor）を覚えておき、それより十分大きい音を声とみなす。
// floor：前の聞き取りで覚えた周りの音の大きさ。無ければ、最初の calibrateFrames フレームで測る
export function createVad({ frameMs, pauseMs = 1300, startFrames = 2, minSpeechMs = 250, maxSpeechMs = 30000, minLevel = 0.012, floor: initFloor = null, calibrateFrames = 4 }) {
  let floor = initFloor ?? 0;
  let calib = initFloor == null ? calibrateFrames : 0;
  let run = 0; // 声らしい音が続いたフレームの数
  let speaking = false;
  let speechMs = 0;
  let quietMs = 0;
  let quiet = false; // 話している途中の、いまのフレームが静かか（息つぎ）
  return {
    get speaking() { return speaking; },
    get quiet() { return quiet; },
    get quietMs() { return speaking ? quietMs : 0; },
    get floor() { return floor; },
    // 話し終わったと分かったとき、無音を pauseMs 待たずに締める。'end'・'short'・null（話していない）を返す
    finish() {
      if (!speaking) return null;
      speaking = false; run = 0;
      return speechMs - quietMs >= minSpeechMs ? 'end' : 'short';
    },
    // 'start'（話し始め）・'end'（話し終わり）・'short'（短すぎて捨てる）・null を返す
    push(level) {
      if (calib > 0) { floor += Math.min(level, 0.2) / calibrateFrames; calib--; return null; }
      const th = Math.max(minLevel, floor * 3);
      if (!speaking) {
        if (level > th) { run++; } else { run = 0; floor = floor * 0.95 + Math.min(level, 0.2) * 0.05; }
        if (run >= startFrames) { speaking = true; speechMs = run * frameMs; quietMs = 0; return 'start'; }
        return null;
      }
      speechMs += frameMs;
      quiet = level < th * 0.7;
      if (quiet) quietMs += frameMs; else quietMs = 0;
      if (quietMs >= pauseMs || speechMs >= maxSpeechMs) {
        speaking = false; run = 0;
        return speechMs - quietMs >= minSpeechMs ? 'end' : 'short';
      }
      return null;
    },
  };
}

// 話している途中で、息つぎごとに区切る（区切った分は話し終わる前に文字にしておき、待ち時間を短くする）
// push(フレーム, 静かか) は、区切れたらそこまでのフレームの配列を返す。rest() は残りを返す
// minChunkMs より短いうちは切らない。gapMs 続けて静かなら切る。maxChunkMs を超えたら、間がなくても切る
export function createChunker({ frameMs, minChunkMs = 2000, gapMs = 300, maxChunkMs = 12000 }) {
  let frames = [];
  let gap = 0;
  return {
    // o：この 1 回だけ区切り方を変える（NOVA が話している間は、割り込みに早く気づくよう短く区切る）
    push(frame, quiet, o = null) {
      frames.push(frame);
      gap = quiet ? gap + frameMs : 0;
      const len = frames.length * frameMs;
      if ((len >= (o?.minChunkMs ?? minChunkMs) && gap >= (o?.gapMs ?? gapMs)) || len >= (o?.maxChunkMs ?? maxChunkMs)) {
        const out = frames; frames = []; gap = 0;
        return out;
      }
      return null;
    },
    rest() { const out = frames; frames = []; gap = 0; return out; },
    // いままでの分を、区切らずに見る（話し終わりそうなとき、先に文字にしておくため）
    peek() { return frames.slice(); },
  };
}

// 文字にした言葉が、言い終わった形か（「〜です」「〜ください」「はい」など）。
// 言い終わっていれば、無音を長く待たずに締める。迷う形（「〜して」「〜けど」など）は false にして、いつもどおり待つ
const FINISHED = /(です|ます|ました|でした|ません|ですか|ますか|ましたか|でしたか|ですね|ますね|ですよ|ますよ|でしょうか|ましょう|ください|下さい|お願い|おねがい|ありがとう|よろしく|はい|いいえ|オッケー|おっけー|OK|ok|大丈夫|だいじょうぶ|やめて|止めて|とめて|ストップ|終了|教えて|見せて)$/;
export function looksFinished(text) {
  const t = String(text ?? '').replace(/[。．、，！!？?…\s]+$/u, '');
  return t.length >= 2 && FINISHED.test(t);
}

// 区間ごとの平均で 16kHz にする（折り返しの雑音を抑える）
export function downsample(input, fromRate, toRate = 16000) {
  if (fromRate === toRate) return Float32Array.from(input);
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio); const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0; for (let j = a; j < b; j++) s += input[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

export function encodeWav(samples, rate = 16000) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Uint8Array(buf);
}
