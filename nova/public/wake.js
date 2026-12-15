// 呼びかけで動くモード（2.17 から）。「ノバ、今日のタスク」のように名前で呼んだときだけ頼みにする。
// 返事のあと followMs のあいだは、名前を呼ばなくても続けて話せる。
// 周りの会話を頼みと間違えないためのもの。名前の聞き違い（のば・ノヴァ など）も拾う。
const NAME = /^(?:ねえ|ねぇ|ねー|おい|ちょっと|あの|あのー|えっと|ヘイ|hey)?[、,。\s]*(?:ノバ|のば|ノヴァ|ノーバ|ノーヴァ|ノヴァー|nova)(?:さん|ちゃん)?(?:[、,。！!？?\s]+|$)/i;

// 名前で呼ばれたか。呼ばれたら、名前を除いた残りを返す（名前だけなら ''）。呼ばれていなければ null
export function stripWake(text) {
  const t = String(text ?? '').trim();
  const m = NAME.exec(t);
  return m ? t.slice(m[0].length).trim() : null;
}

// 頼みとして受けるか。{ ok, text, called }。called は「名前だけ呼ばれた」
export function checkWake(text, { lastTalkAt = 0, now = Date.now(), followMs = 30000 } = {}) {
  const rest = stripWake(text);
  if (rest !== null) return { ok: true, text: rest, called: rest === '' };
  if (now - lastTalkAt < followMs) return { ok: true, text: String(text ?? '').trim(), called: false };
  return { ok: false, text: '', called: false };
}
