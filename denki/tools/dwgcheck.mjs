#!/usr/bin/env node
// まとめて確認：フォルダの中の DWG・DXF を、電気図面CAD と同じ読み方で1つずつ読み、結果を CSV にする。
// 使い方： node denki/tools/dwgcheck.mjs <フォルダ> [--out 結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒]
//   --match  道筋（フォルダ名・ファイル名）にこの文字のどれかを含むものだけ。例 --match 図面,制御更新
//   もう一度動かすと、CSV に書いてあるファイルは飛ばす（途中で止めても、続きからできる）
// 図面のファイルは読むだけで、書き換えない・外へ送らない。結果の CSV には道筋（客先名を含む）が入るので、リポジトリに入れない。
import { Worker } from 'node:worker_threads';
import { statSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, extname, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDxf, buildDraft, isDwg, DXF_MAX_BYTES } from '../src/core/dxfin.js';
import { line, doneSet, appendRow, walk, argReader } from './common.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { opt, root } = argReader(process.argv.slice(2));
if (!root || !existsSync(root)) { console.error('使い方： node denki/tools/dwgcheck.mjs <フォルダ> [--out 結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒]'); process.exit(2); }
const outPath = opt('--out') || 'dwgcheck_結果.csv';
const match = (opt('--match') || '').split(',').map(s => s.trim()).filter(Boolean);
const limit = Number(opt('--limit')) || Infinity;
const timeoutMs = (Number(opt('--timeout')) || 60) * 1000;

const HEAD = ['ファイル', '種類', '大きさ(バイト)', '結果', '版', '形の数', '線', '折れ線', '円', '円弧', '文字', '画層の数', '読めなかった図形', '途中で切れ', '文字コード', '変換後(バイト)', '時間(ms)', '理由'];

// 済んだファイル（CSV の1列目）
const done = doneSet(outPath);
if (!existsSync(outPath)) writeFileSync(outPath, '\uFEFF' + line(HEAD));

// DWG → DXF（別スレッド。時間切れなら止めて作り直す）
let worker = null, seq = 0;
function convert(bytes) {
  return new Promise(resolve => {
    if (!worker) worker = new Worker(join(here, 'dwgcheck-worker.mjs'));
    const id = ++seq, w = worker;
    const finish = v => { clearTimeout(timer); w.off('message', onMsg); w.off('error', onErr); resolve(v); };
    // 変換の途中で止まったあとは、変換の部品の中身が当てにならないので、下請けを作り直す
    const onMsg = m => { if (m.id !== id) return; if (m.trap) { w.terminate(); worker = null; } finish(m); };
    const onErr = err => { worker = null; finish({ load: String((err && err.message) || err) }); };
    const timer = setTimeout(() => { w.terminate(); worker = null; finish({ timeout: true }); }, timeoutMs);
    w.on('message', onMsg); w.on('error', onErr);
    w.postMessage({ id, bytes });
  });
}

const stats = {}, skippedAll = {}, failures = [];
let n = 0, skippedDone = 0;
const t00 = Date.now();
for (const file of walk(root)) {
  const rel = relative(root, file);
  if (match.length && !match.some(m => file.includes(m))) continue;
  if (done.has(rel)) { skippedDone += 1; continue; }
  if (n >= limit) break;
  n += 1;
  const t0 = Date.now();
  const row = { file: rel, kind: extname(file).slice(1).toUpperCase(), size: '', result: '', ver: '', shapes: '', c: {}, layers: '', skipped: '', truncated: '', enc: '', dxfSize: '', why: '' };
  try {
    row.size = statSync(file).size;
    let bytes = new Uint8Array(readFileSync(file));
    if (!bytes.length) throw Object.assign(new Error('ファイルが空'), { result: '読めない' });
    if (isDwg(bytes)) {
      row.ver = new TextDecoder('latin1').decode(bytes.subarray(0, 6));
      const r = await convert(bytes);
      if (r.timeout) throw Object.assign(new Error(`変換が ${timeoutMs / 1000} 秒で終わらない`), { result: '時間切れ' });
      if (r.load) throw Object.assign(new Error(`変換の部品を読み込めない：${r.load}`), { result: '道具の誤り' });
      if (r.fail) throw Object.assign(new Error(r.fail), { result: '変換できない' });
      bytes = new Uint8Array(r.dxf);
      row.dxfSize = bytes.length;
      if (r.code) row.why = `変換のコード ${r.code}（読めない部分あり）`;
      if (bytes.length > DXF_MAX_BYTES) throw Object.assign(new Error('変換後の DXF が 20MB を超える'), { result: '大きすぎ' });
    }
    const { doc, info } = readDxf(bytes);
    if (!row.ver) row.ver = info.version;
    row.enc = info.encoding; row.layers = info.layers.length; row.truncated = info.truncated ? 'はい' : '';
    row.c = info.counts;
    row.skipped = Object.entries(info.skipped).map(([k, v]) => `${k}:${v}`).join(' ');
    for (const [k, v] of Object.entries(info.skipped)) skippedAll[k] = (skippedAll[k] || 0) + v;
    const built = buildDraft(doc, info, {});
    row.shapes = built.item.shapes.length;
    row.result = '読めた';
  } catch (err) {
    row.result = err.result || (/多すぎ/.test(err.message) ? '図形が多すぎ' : /図形がありません/.test(err.message) ? '図形なし' : '読めない');
    row.why = [row.why, String(err.message || err).slice(0, 200)].filter(Boolean).join('／');
  }
  stats[row.result] = (stats[row.result] || 0) + 1;
  if (row.result !== '読めた' && failures.length < 50) failures.push(`${row.result}：${rel}（${row.why}）`);
  appendRow(outPath, line([row.file, row.kind, row.size, row.result, row.ver, row.shapes, row.c.line ?? '', row.c.poly ?? '', row.c.circle ?? '', row.c.arc ?? '', row.c.text ?? '', row.layers, row.skipped, row.truncated, row.enc, row.dxfSize, Date.now() - t0, row.why]));
  if (n % 25 === 0) console.log(`  ${n} 個め… ${Object.entries(stats).map(([k, v]) => `${k} ${v}`).join('・')}（${Math.round((Date.now() - t00) / 1000)} 秒）`);
}
if (worker) await worker.terminate();

console.log(`確認した図面：${n} 個（済み ${skippedDone} 個は飛ばした）。結果：${outPath}`);
console.log('内訳：' + (Object.entries(stats).map(([k, v]) => `${k} ${v}`).join('・') || 'なし'));
const top = Object.entries(skippedAll).sort((a, b) => b[1] - a[1]).slice(0, 15);
if (top.length) console.log('読めなかった図形の種類（多い順）：' + top.map(([k, v]) => `${k} ${v}`).join('・'));
if (failures.length) { console.log('読めなかった図面（50 個まで）：'); for (const f of failures) console.log('  ' + f); }
