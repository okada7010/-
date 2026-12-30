// 小さな動きの、計算だけの所（画面の部品は ui/micro.js）
// 知らせの印：'ok'（済んだ。チェック）／'err'（赤い知らせ）／'note'（お知らせ）。できなかったことに、チェックは付けない
export function toastMark(msg, kind) {
  if (kind === 'err') return 'err';
  const t = String(msg ?? '');
  return /(まし|でき)た/.test(t) && !/(ません|ください$|できない)/.test(t.split(/[。（]/)[0]) && !/ませんでした/.test(t) ? 'ok' : 'note';
}
// 横の帯のつまみの中心の位置（画面の左からの px）。r：帯の枠　w：つまみの幅
export function bubbleAt(r, min, max, v, w) {
  const k = max > min ? (v - min) / (max - min) : 0;
  return r.left + w / 2 + k * (r.width - w);
}
