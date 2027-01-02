// Ver1.73：数の動きの、計算だけの所（どの桁が、どの数字を通って変わるか。増えた・減った の札）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollPlan, spinPlan, deltaOf } from '../src/core/num.js';

test('桁送り：変わった桁だけが動く。増えるときは上へ、減るときは下へ', () => {
  assert.deepEqual(rollPlan('16%', '18%'), [{ i: 1, seq: ['6', '7', '8'], up: true }]);
  assert.deepEqual(rollPlan('16%', '24%'), [{ i: 0, seq: ['1', '2'], up: true }, { i: 1, seq: ['6', '7', '8', '9', '0', '1', '2', '3', '4'], up: true }]);
  assert.deepEqual(rollPlan('遅れ 6', '遅れ 5'), [{ i: 3, seq: ['6', '5'], up: false }]);
  assert.deepEqual(rollPlan('5件', '5件'), []);
});
test('桁送り：桁が増えた所は、空から。桁が減っても、残りの桁が合う', () => {
  assert.deepEqual(rollPlan('9件', '10件'), [{ i: 0, seq: ['', '1'], up: true }, { i: 1, seq: ['9', '0'], up: true }]);
  assert.deepEqual(rollPlan('10件', '9件'), [{ i: 0, seq: ['0', '9'], up: false }]);
  assert.deepEqual(rollPlan('999円', '1,000円').map(p => p.i), [0, 2, 3, 4]);
  assert.deepEqual(rollPlan('7.5h', '8h'), [{ i: 0, seq: ['7', '8'], up: true }]);
  assert.deepEqual(rollPlan('8h', '8.5h'), [{ i: 2, seq: ['', '5'], up: true }]);
});
test('桁送り：マイナスの数は、大きさの向きで決める（−58% から −50% は、増えた）', () => {
  assert.ok(rollPlan('-58%', '-50%').every(p => p.up)); assert.ok(rollPlan('+3%', '-3%').length === 0); assert.ok(rollPlan('-3%', '2%').every(p => p.up));
});
test('桁送り：数のまわりの字が違うときは、動かさない', () => {
  assert.deepEqual(rollPlan('今日 まだ', '未作成 2日'), []); assert.deepEqual(rollPlan('', '3'), []); assert.deepEqual(rollPlan(undefined, '3'), []);
  assert.deepEqual(rollPlan('全 5 件　未完了 3 件', '全 5 件　未完了 2 件').map(p => p.i), [10]);
});
test('はじめに出すとき：数で始まる短い字だけ、5つ前の数字から回る。日付・名前は回さない', () => {
  assert.deepEqual(spinPlan('16%'), [{ i: 0, seq: ['6', '7', '8', '9', '0', '1'], up: true }, { i: 1, seq: ['1', '2', '3', '4', '5', '6'], up: true }]);
  assert.deepEqual(spinPlan('2／11件').map(p => p.i), [0]); assert.deepEqual(spinPlan('-58%').map(p => p.i), [1, 2]); assert.deepEqual(spinPlan('3人日').map(p => p.i), [0]); assert.deepEqual(spinPlan('7.5h').map(p => p.i), [0, 2]);
  for (const t of ['0件', '—', '1/4（月）　本稼働立会', '予定なし', '', undefined]) assert.deepEqual(spinPlan(t), [], t);
});
test('増減の札：良くなった・悪くなった を、項目の意味で決める', () => {
  assert.deepEqual(deltaOf('進捗', '16%', '24%'), { text: '▲8', tone: 'good' }); assert.deepEqual(deltaOf('遅れている作業', '6件', '5件'), { text: '▼1', tone: 'good' });
  assert.deepEqual(deltaOf('遅延工程', '5件', '6件'), { text: '▲1', tone: 'bad' }); assert.deepEqual(deltaOf('残り', '3日', '5日'), { text: '▲2', tone: '' });
  assert.deepEqual(deltaOf('差異（実績−予定）', '-58%', '-50%'), { text: '▲8', tone: 'good' }); assert.deepEqual(deltaOf('予定進捗', '70%', '74%'), { text: '▲4', tone: '' });
  assert.deepEqual(deltaOf('完了した作業', '2／11件', '3／11件'), { text: '▲1', tone: 'good' }); assert.deepEqual(deltaOf('時間外', '1h', '2.5h'), { text: '▲1.5', tone: 'bad' });
  for (const [a, b] of [['16%', '16%'], ['—', '16%'], ['1/4（月）', '1/5（火）'], [undefined, '3件'], ['3日', '3件']]) assert.equal(deltaOf('残り', a, b), null, `${a} ${b}`);
});
