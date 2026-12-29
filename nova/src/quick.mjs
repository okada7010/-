// Claude Code に聞かずに、その場で答えられる頼み（時刻・日付）。答えられないときは null。
// 「何時に会議があるか調べて」のような頼みまで拾わないよう、短い言い方だけにする。
const DAYS = ['日', '月', '火', '水', '木', '金', '土'];
const TAIL = '(です|ですか|だっけ|でしょうか|かな|か|や|？|\\?|。|！|!|、|\\s)*';
const HEAD = '(ねえ|ねぇ|ノバ|NOVA|nova|ちょっと|あの)?[、,\\s]*';
const TIME = new RegExp(`^${HEAD}(今|いま|現在)?[、\\s]*(何時|なんじ|なん時)(何分|なんぷん)?${TAIL}$`);
const DATE = new RegExp(`^${HEAD}(今日|きょう|本日)?(は|って)?[、\\s]*(何日|なんにち|何月何日|なんがつなんにち|日付|何曜日?|なんようび)${TAIL}$`);

export function quickAnswer(text, now = new Date()) {
  const t = String(text ?? '').trim();
  if (!t || t.length > 20) return null;
  if (TIME.test(t)) return `今は${now.getHours()}時${now.getMinutes()}分です。`;
  if (DATE.test(t)) return `今日は${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日、${DAYS[now.getDay()]}曜日です。`;
  return null;
}
