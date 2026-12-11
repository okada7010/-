import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVad, downsample, encodeWav, rms } from '../public/audio.js';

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
