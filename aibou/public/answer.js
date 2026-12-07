// 確認への声の答えを判定する。言葉の全体が一覧と一致したときだけ答えとみなす。
const YES = ['はい', 'はいお願いします', 'お願い', 'お願いします', '実行して', '実行してください', 'いいよ', 'いいです', 'オーケー', 'ok'];
const NO = ['いいえ', 'やめて', 'やめてください', 'キャンセル', 'だめ', 'ダメ', '中止'];

export function parseAnswer(text) {
  if (typeof text !== 'string') return null;
  const s = text.replace(/[\s、。！？!?.，,]/g, '').toLowerCase();
  if (YES.includes(s)) return 'yes';
  if (NO.includes(s)) return 'no';
  return null;
}
