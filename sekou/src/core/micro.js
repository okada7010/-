// 小さな動きの、計算だけの所（画面の部品は ui/micro.js）
// 知らせの印：'ok'（済んだ。チェック）／'err'（赤い知らせ）／'note'（お知らせ）。できなかったことに、チェックは付けない
export function toastMark(msg, kind) {
  if (kind === 'err') return 'err';
  const t = String(msg ?? '');
  return /(まし|でき)た/.test(t) && !/(ません|ください$|できない)/.test(t.split(/[。（]/)[0]) && !/ませんでした/.test(t) ? 'ok' : 'note';
}
// 横の帯のつまみの中心の位置（画面の左からの px）。r：帯の枠　w：つまみの幅　wide：画面の幅（渡すと、吹き出し（半分の幅 half）が端からはみ出さない所に寄せる）
export function bubbleAt(r, min, max, v, w, wide = 0, half = 28) {
  const k = max > min ? (v - min) / (max - min) : 0, x = r.left + w / 2 + k * (r.width - w);
  return wide ? Math.max(half, Math.min(wide - half, x)) : x;
}
// 「済んだ」の印を付けるボタン。running：処理の途中のボタン　last：最後に押したボタン　front：last が、手前の画面（ダイアログ）の中か
//   書き出しの途中で別のボタンを押しても、押した別のボタンには付けない。どれが済んだのか決められないときは、付けない
export function doneTarget(running, last, front = false) {
  if (!running.length || (front && running.includes(last))) return last || null;
  return running.length === 1 ? running[0] : null;
}
