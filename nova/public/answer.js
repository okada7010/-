// 確認への声の答えを判定する。言葉の全体が一覧と一致したときだけ答えとみなす。
// 「いいです」のように、断りにも使う言葉は入れない。
const YES_STRICT = ['実行して', '実行してください', 'はい実行して', 'はい実行してください'];
const YES = [...YES_STRICT, 'はい', 'はいお願いします', 'お願い', 'お願いします'];
const NO = ['いいえ', 'やめて', 'やめてください', 'キャンセル', 'だめ', 'ダメ', '中止'];
const STOP = ['止めて', 'とめて', '止めてください', 'とめてください', 'ストップ', 'やめて', 'やめてください', '中止', '中止して'];
// 会話モードの通常待機中に単独で拾っても頼みごととして送らない相槌（確認の返事「はい」とは分けて扱う）
const FILLER = ['はい', 'はいっ', 'うん', 'えー', 'えっと', 'あの', 'あのー'];

const norm = (text) => (typeof text === 'string' ? text.replace(/[\s、。！？!?.，,]/g, '').toLowerCase() : null);

// strict（会話モード）では、周りの会話の「はい」で承認されないよう、「実行して」だけを「はい」とみなす。
export function parseAnswer(text, { strict = false } = {}) {
  const s = norm(text);
  if (s === null) return null;
  if ((strict ? YES_STRICT : YES).includes(s)) return 'yes';
  if (NO.includes(s)) return 'no';
  return null;
}

// 作業を止める言葉か。
export function isStopWord(text) {
  const s = norm(text);
  return s !== null && STOP.includes(s);
}

// 単独の相槌か（通常待機中の誤送信を防ぐ）。
export function isFiller(text) {
  const s = norm(text);
  return s !== null && FILLER.includes(s);
}

// 聞き取った言葉が、NOVA 自身の読み上げ（spoken）をマイクが拾ったものかどうか。
// 2 文字ずつの並びが半分以上重なれば、自分の声とみなす。終わりが「止めて」などなら、人の声とみなす。
const squeeze = (s) => String(s ?? '').replace(/[\s、。，．,.!?！？「」・]/g, '');
// 聞き取った言葉が、読み上げ（spoken）とどれだけ重なるか（0〜1。2 文字ずつの並びで数える）
export function echoScore(heard, spoken) {
  const h = squeeze(heard);
  const s = squeeze(spoken);
  if (h.length < 2 || s.length < 2) return 0;
  if (s.includes(h)) return 1;
  let hit = 0;
  for (let i = 0; i < h.length - 1; i++) if (s.includes(h.slice(i, i + 2))) hit++;
  return hit / (h.length - 1);
}
export function isEcho(heard, spoken) {
  const h = squeeze(heard);
  const s = squeeze(spoken);
  if (h.length < 2 || s.length < 2) return false;
  for (let n = 2; n <= 6 && n <= h.length; n++) if (isStopWord(h.slice(-n))) return false;
  return echoScore(h, s) >= 0.5;
}

// NOVA が話している途中（話した直後）に、Whisper・SenseVoice で文字になった区切りを見分ける。
// マイクは NOVA の読み上げも拾うので、読み上げた文とどれだけ重なるかで決める。
//   'voice'：人の声（残す）　'stop'：読み上げにない「止めて」「ストップ」などが入っている
//   'over'：読み上げにかぶせて人が話している（読み上げは止めるが、混ざった文字は捨てる）
//   'echo'：NOVA の読み上げ　'unclear'：どちらとも言えない（捨てる。読み上げも止めない）
const STOP_IN = ['止めて', 'とめて', 'ストップ', 'やめて', '中止'];
export function heardKind(heard, spoken) {
  const h = squeeze(heard);
  const s = squeeze(spoken);
  if (s.length < 2) return 'voice';
  if (h.length < 2) return 'unclear';
  if (STOP_IN.some((w) => h.includes(w) && !s.includes(w))) return 'stop';
  const score = echoScore(h, s);
  if (score >= 0.5) return 'echo';
  if (h.length < 5) return 'unclear'; // 短い言葉は、聞き違いと見分けられない
  if (score >= 0.35) return 'unclear';
  return score >= 0.15 ? 'over' : 'voice';
}
