// 確認への声の答えを判定する。言葉の全体が一覧と一致したときだけ答えとみなす。
// 「いいです」のように、断りにも使う言葉は入れない。
const YES_STRICT = ['実行して', '実行してください', 'はい実行して', 'はい実行してください'];
const YES = [...YES_STRICT, 'はい', 'はいお願いします', 'お願い', 'お願いします'];
const NO = ['いいえ', 'やめて', 'やめてください', 'キャンセル', 'だめ', 'ダメ', '中止'];
const STOP = ['止めて', 'とめて', '止めてください', 'とめてください', 'ストップ', 'やめて', 'やめてください', '中止', '中止して'];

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
