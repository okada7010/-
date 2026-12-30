// Ver1.70：小さな動き。知らせの印（済んだ・注意・お知らせ）の決め方
import test from 'node:test';
import assert from 'node:assert/strict';
import { toastMark, bubbleAt } from '../src/core/micro.js';

test('知らせの印：済んだことだけ、チェックにする', () => {
  for (const t of ['件名をコピーしました。メールに貼り付けてください。', '新しい現場を作りました。', '下書きファイル「a.eml」を保存しました。開くと…', '変更を1つ、戻しました。', '標準に戻しました']) assert.equal(toastMark(t), 'ok', t);
});
test('知らせの印：できなかったこと・赤い知らせには、チェックを付けない', () => {
  assert.equal(toastMark('本文をコピーできませんでした。欄の中を選んで、コピーしてください。'), 'note');
  assert.equal(toastMark('出しましたが、2 件は作れませんでした：工程表'), 'note');
  assert.equal(toastMark('保存しました。', 'err'), 'err');
  assert.equal(toastMark('出す資料を選んでください。'), 'note');
  assert.equal(toastMark(''), 'note'); assert.equal(toastMark(undefined), 'note');
});
test('値の吹き出し：つまみの真上に出す（端でも、つまみの中心）', () => {
  const r = { left: 100, width: 218 };
  assert.equal(bubbleAt(r, 0, 100, 0, 18), 109);
  assert.equal(bubbleAt(r, 0, 100, 100, 18), 309);
  assert.equal(bubbleAt(r, 0, 100, 50, 18), 209);
  assert.equal(bubbleAt(r, 5, 5, 5, 18), 109);   // 幅の無い範囲
});
