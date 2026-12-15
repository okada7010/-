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
export function isEcho(heard, spoken) {
  const h = squeeze(heard);
  const s = squeeze(spoken);
  if (h.length < 2 || s.length < 2) return false;
  for (let n = 2; n <= 6 && n <= h.length; n++) if (isStopWord(h.slice(-n))) return false;
  if (s.includes(h)) return true;
  let hit = 0;
  for (let i = 0; i < h.length - 1; i++) if (s.includes(h.slice(i, i + 2))) hit++;
  return hit / (h.length - 1) >= 0.5;
}
