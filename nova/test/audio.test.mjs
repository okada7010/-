import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVad, createChunker, looksFinished, downsample, encodeWav, rms } from '../public/audio.js';

test('createVad：静かな所から声が始まり、黙ったら終わる', () => {
  const v = createVad({ frameMs: 100, pauseMs: 500 });
  const out = [];
  for (let i = 0; i < 10; i++) out.push(v.push(0.003));
  for (let i = 0; i < 10; i++) out.push(v.push(0.1));
  for (let i = 0; i < 4; i++) out.push(v.push(0.004));
  assert.equal(out.filter(Boolean).join(','), 'start');
  // 息つぎ（短い無音）では終わらない
  for (let i = 0; i < 3; i++) out.push(v.push(0.1));
  for (let i = 0; i < 5; i++) out.push(v.push(0.004));
  assert.equal(out.filter(Boolean).join(','), 'start,end');
});

test('createVad：短すぎる音（咳・物音）は捨てる。周りがうるさければ基準を上げる', () => {
  const v = createVad({ frameMs: 100, pauseMs: 300, minSpeechMs: 400, floor: 0.003 });
  const out = [];
  for (const l of [0.003, 0.1, 0.1, 0.003, 0.003, 0.003]) out.push(v.push(l));
  assert.deepEqual(out.filter(Boolean), ['start', 'short']);
  const n = createVad({ frameMs: 100 });
  const r = [];
  for (let i = 0; i < 60; i++) r.push(n.push(0.02)); // ずっと続く雑音
  assert.equal(r.filter(Boolean).length, 0);
});

test('downsample と encodeWav：16kHz・モノラル・16bit の WAV になる', () => {
  const x = new Float32Array(48000).fill(0.5);
  const d = downsample(x, 48000);
  assert.equal(d.length, 16000);
  assert.ok(Math.abs(d[100] - 0.5) < 1e-6);
  const w = encodeWav(d);
  const v = new DataView(w.buffer);
  assert.equal(String.fromCharCode(...w.slice(0, 4)), 'RIFF');
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint16(22, true), 1);
  assert.equal(w.length, 44 + 32000);
  assert.ok(Math.abs(rms([0.5, -0.5]) - 0.5) < 1e-9);
});

test('createVad：話している途中の小さな間（quiet）が分かる', () => {
  const v = createVad({ frameMs: 100, pauseMs: 900, floor: 0.01 });
  v.push(0.2); v.push(0.2);
  assert.equal(v.speaking, true);
  assert.equal(v.quiet, false);
  v.push(0.001);
  assert.equal(v.quiet, true);
});

test('createChunker：2 秒以上話して息つぎがあれば、そこまでを先に渡す', () => {
  const c = createChunker({ frameMs: 100, minChunkMs: 2000, gapMs: 300, maxChunkMs: 10000 });
  const out = [];
  for (let i = 0; i < 25; i++) { const r = c.push(i, false); if (r) out.push(r); }
  assert.equal(out.length, 0); // 間がないので、まだ切らない
  for (let i = 25; i < 28; i++) { const r = c.push(i, true); if (r) out.push(r); }
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], Array.from({ length: 28 }, (_, i) => i));
  c.push(28, false); c.push(29, true);
  assert.deepEqual(c.rest(), [28, 29]);
  assert.deepEqual(c.rest(), []);
});

test('createChunker：短いうちの息つぎでは切らない。長く続けば区切る', () => {
  const c = createChunker({ frameMs: 100, minChunkMs: 2000, gapMs: 300, maxChunkMs: 3000 });
  const out = [];
  for (let i = 0; i < 5; i++) c.push(i, false);
  for (let i = 5; i < 8; i++) { const r = c.push(i, true); if (r) out.push(r); }
  assert.equal(out.length, 0);
  for (let i = 8; i < 30; i++) { const r = c.push(i, false); if (r) out.push(r); }
  assert.equal(out.length, 1);
  assert.equal(out[0].length, 30);
});

test('createVad：finish で、無音を待たずに締められる。quietMs で静かな長さが分かる', () => {
  const v = createVad({ frameMs: 100, pauseMs: 900, floor: 0.01 });
  assert.equal(v.finish(), null); // 話していない
  v.push(0.2); assert.equal(v.push(0.2), 'start');
  for (let i = 0; i < 5; i++) v.push(0.2);
  assert.equal(v.quietMs, 0);
  for (let i = 0; i < 5; i++) assert.equal(v.push(0.001), null);
  assert.equal(v.quietMs, 500);
  assert.equal(v.finish(), 'end');
  assert.equal(v.speaking, false);
  assert.equal(v.quietMs, 0);
  // 短すぎる音は、締めても捨てる
  const s = createVad({ frameMs: 100, pauseMs: 900, minSpeechMs: 400, floor: 0.01 });
  s.push(0.2); s.push(0.2); s.push(0.001);
  assert.equal(s.finish(), 'short');
});

test('createChunker：peek は、区切らずにいままでの分を見る', () => {
  const c = createChunker({ frameMs: 100 });
  c.push('a', false); c.push('b', true);
  assert.deepEqual(c.peek(), ['a', 'b']);
  c.push('c', false);
  assert.deepEqual(c.rest(), ['a', 'b', 'c']);
  assert.deepEqual(c.peek(), []);
});

test('looksFinished：言い終わった形だけ true（迷う形は待つ）', () => {
  for (const t of ['今日の予定を教えてください。', 'それでお願いします', 'はい。', '完了です', 'これは何ですか？', 'やめて', 'ありがとう！'])
    assert.equal(looksFinished(t), true, t);
  for (const t of ['', '。', '今日の予定は', 'それをして、', '見積もりなんだけど', 'えーと', '関内陵苑の', 'す'])
    assert.equal(looksFinished(t), false, t);
});

test('createChunker：その回だけ区切り方を変えられる（NOVA が話している間は短く区切る）', () => {
  const c = createChunker({ frameMs: 100, minChunkMs: 2000, gapMs: 300, maxChunkMs: 12000 });
  const o = { minChunkMs: 1500, gapMs: 200, maxChunkMs: 3000 };
  let out = null;
  for (let i = 0; i < 29; i++) assert.equal(c.push(i, false, o), null);
  out = c.push(29, false, o); // 間がなくても、3 秒で区切る
  assert.equal(out.length, 30);
  for (let i = 0; i < 29; i++) assert.equal(c.push(i, false), null); // ふだんは区切らない
});
