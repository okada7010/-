#!/usr/bin/env node
// まとめて確認：フォルダの中の DWG・DXF を、電気図面CAD と同じ読み方で1つずつ読み、結果を CSV にする。
// 使い方： node denki/tools/dwgcheck.mjs <フォルダ> [--out 結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒]
//   --match  道筋（フォルダ名・ファイル名）にこの文字のどれかを含むものだけ。例 --match 図面,制御更新
//   もう一度動かすと、CSV に書いてあるファイルは飛ばす（途中で止めても、続きからできる）
// 図面のファイルは読むだけで、書き換えない・外へ送らない。結果の CSV には道筋（客先名を含む）が入るので、リポジトリに入れない。
import { Worker } from 'node:worker_threads';
import { opendirSync, statSync, readFileSync, existsSync, appendFileSync, writeFileSync } from 'node:fs';
import { join, extname, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDxf, buildDraft, isDwg, DXF_MAX_BYTES } from '../src/core/dxfin.js';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const root = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!root || !existsSync(root)) { console.error('使い方： node denki/tools/dwgcheck.mjs <フォルダ> [--out 結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒]'); process.exit(2); }
const outPath = opt('--out') || 'dwgcheck_結果.csv';
const match = (opt('--match') || '').split(',').map(s => s.trim()).filter(Boolean);
const limit = Number(opt('--limit')) || Infinity;
const timeoutMs = (Number(opt('--timeout')) || 60) * 1000;

const HEAD = ['ファイル', '種類', '大きさ(バイト)', '結果', '版', '形の数', '線', '折れ線', '円', '円弧', '文字', '画層の数', '読めなかった図形', '途中で切れ', '文字コード', '変換後(バイト)', '時間(ms)', '理由'];
const cell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const line = arr => arr.map(cell).join(',') + '\r\n';

// 済んだファイル（CSV の1列目）
const done = new Set();
if (existsSync(outPath)) {
  const text = readFileSync(outPath, 'utf8').replace(/^﻿/, '');
  for (const ln of text.split(/\r?\n/).slice(1)) {
    if (!ln) continue;
    let first = '';
    if (ln[0] === '"') { let i = 1; for (; i < ln.length; i++) { if (ln[i] === '"' && ln[i + 1] === '"') { first += '"'; i++; } else if (ln[i] === '"') break; else first += ln[i]; } } else first = ln.split(',')[0];
    done.add(first);
  }
} else writeFileSync(outPath, '﻿' + line(HEAD));

// フォルダをたどる（読めないフォルダは飛ばす）
function* walk(dir) {
  let d;
  try { d = opendirSync(dir); } catch (e) { return; }
  const subs = [];
  for (let ent = d.readSync(); ent; ent = d.readSync()) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) subs.push(full);
    else if (ent.isFile() && /^\.(dwg|dxf)$/i.test(extname(ent.name)) && !ent.name.startsWith('~$')) yield full;
  }
  d.closeSync();
  for (const s of subs.sort()) yield* walk(s);
}

// DWG → DXF（別スレッド。時間切れなら止めて作り直す）
let worker = null, seq = 0;
function convert(bytes) {
  return new Promise(resolve => {
    if (!worker) worker = new Worker(join(here, 'dwgcheck-worker.mjs'));
    const id = ++seq, w = worker;
    const finish = v => { clearTimeout(timer); w.off('message', onMsg); w.off('error', onErr); resolve(v); };
    const onMsg = m => { if (m.id === id) finish(m); };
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
  appendFileSync(outPath, line([row.file, row.kind, row.size, row.result, row.ver, row.shapes, row.c.line ?? '', row.c.poly ?? '', row.c.circle ?? '', row.c.arc ?? '', row.c.text ?? '', row.layers, row.skipped, row.truncated, row.enc, row.dxfSize, Date.now() - t0, row.why]));
  if (n % 25 === 0) console.log(`  ${n} 個め… ${Object.entries(stats).map(([k, v]) => `${k} ${v}`).join('・')}（${Math.round((Date.now() - t00) / 1000)} 秒）`);
}
if (worker) await worker.terminate();

console.log(`確認した図面：${n} 個（済み ${skippedDone} 個は飛ばした）。結果：${outPath}`);
console.log('内訳：' + (Object.entries(stats).map(([k, v]) => `${k} ${v}`).join('・') || 'なし'));
const top = Object.entries(skippedAll).sort((a, b) => b[1] - a[1]).slice(0, 15);
if (top.length) console.log('読めなかった図形の種類（多い順）：' + top.map(([k, v]) => `${k} ${v}`).join('・'));
if (failures.length) { console.log('読めなかった図面（50 個まで）：'); for (const f of failures) console.log('  ' + f); }
