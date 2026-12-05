#!/usr/bin/env node
// くわしく調べる：読めなかった DWG・DXF について、「なぜ大きいか・シート（図枠）ごとに分けられるか」を調べて CSV にする。
// 使い方： node denki/tools/dwgprobe.mjs <フォルダ> [--from 前の結果.csv] [--results 大きすぎ,図形が多すぎ,読めない]
//                                        [--out くわしい結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒] [--mem MB] [--retry]
//   --from     dwgcheck.mjs の結果の CSV。この中で、結果が --results のどれかのファイルだけを調べる（省くと、フォルダの全部）
//   --timeout  1 個にかける時間の上限（既定 300 秒）。--mem は、1 個に使うメモリの上限（既定 4096MB）
//   もう一度動かすと、CSV に書いてあるファイルは飛ばす（途中で止めても、続きからできる）
//   --retry    時間切れ・メモリ不足・道具の誤り・読めない だった図面を、もう一度調べる（--timeout・--mem を増やしたとき。行は足すので、同じ図面は下の行が新しい）
// 図面のファイルは読むだけで、書き換えない・外へ送らない。結果の CSV には道筋・ブロック名・属性（客先名を含む）が入るので、リポジトリに入れない。
import { Worker } from 'node:worker_threads';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, extname, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { line, parseCsv, doneSet, appendRow, walk, argReader } from './common.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter(a => a !== '--retry');
const retry = process.argv.includes('--retry');
const { opt, root } = argReader(argv);
if (!root || !existsSync(root)) { console.error('使い方： node denki/tools/dwgprobe.mjs <フォルダ> [--from 前の結果.csv] [--results 大きすぎ,図形が多すぎ,読めない] [--out くわしい結果.csv] [--match 文字,文字] [--limit 個数] [--timeout 秒] [--mem MB] [--retry]'); process.exit(2); }
const outPath = opt('--out') || 'dwgprobe_くわしい結果.csv';
const from = opt('--from');
const results = (opt('--results') || '大きすぎ,図形が多すぎ,読めない').split(',').map(s => s.trim()).filter(Boolean);
const match = (opt('--match') || '').split(',').map(s => s.trim()).filter(Boolean);
const limit = Number(opt('--limit')) || Infinity;
const timeoutMs = (Number(opt('--timeout')) || 300) * 1000;
const memMb = Number(opt('--mem')) || 4096;
if (from && !existsSync(from)) { console.error(`--from のファイルがありません：${from}`); process.exit(2); }

const COLS = [
  ['ファイル', 'file'], ['種類', 'kind'], ['大きさ(バイト)', 'size'], ['結果', 'result'], ['版', 'ver'], ['変換後(バイト)', 'dxfSize'], ['変換(ms)', 'convMs'], ['解析(ms)', 'parseMs'],
  ['区画ごとの大きさ', 'sections'], ['モデルの図形', 'ents'], ['図形の種類', 'types'], ['ブロックの数', 'blocks'], ['形の数', 'shapes'], ['点の数', 'points'], ['形の種類', 'kinds'], ['読めなかった図形', 'skipped'], ['範囲', 'extent'],
  ['途中で切れ', 'truncated'], ['ペーパー空間の図形', 'paper'],
  ['シートの見つけ方', 'method'], ['シートの数', 'sheets'], ['シートの大きさ', 'sheetSize'], ['並び', 'grid'], ['囲めた割合(%)', 'covered'], ['枠の外の形', 'outside'], ['1枚の形(最大)', 'perMax'], ['1枚の形(中央)', 'perMed'],
  ['札の例', 'labels'], ['属性の例', 'attrs'], ['属性のある挿入', 'titled'], ['枠の候補', 'frames'], ['長い横線', 'longLines'], ['形の多いブロック', 'heavy'], ['1つで形の多い図形', 'maxOne'], ['画層ごとの形', 'layers'], ['理由', 'why']
];
const done = doneSet(outPath, retry ? ['時間切れ', 'メモリ不足', '道具の誤り', '読めない'] : []);
if (!existsSync(outPath)) writeFileSync(outPath, '﻿' + line(COLS.map(c => c[0])));

// 調べるファイル：前の結果から選ぶか、フォルダをたどる
function* targets() {
  if (!from) { for (const f of walk(root)) yield [relative(root, f), f]; return; }
  const rows = parseCsv(readFileSync(from, 'utf8'));
  const head = rows[0] || [], iFile = head.indexOf('ファイル'), iRes = head.indexOf('結果');
  // 見出しが読めないときは、黙って 0 個にせずに止める（Excel で保存し直して、文字コードが変わったときなど）
  if (iFile < 0 || iRes < 0) { console.error('--from の CSV に「ファイル」「結果」の列が見つかりません。dwgcheck.mjs が書いた CSV（UTF-8）をそのまま指定してください'); process.exit(2); }
  for (const r of rows.slice(1)) if (r[iFile] && results.includes(r[iRes])) yield [r[iFile], join(root, r[iFile])];
}

// 下請け（別スレッド）。時間切れ・メモリ不足・大きな図面のあとは作り直す
let worker = null, seq = 0;
function run(file) {
  return new Promise(resolve => {
    if (!worker) worker = new Worker(join(here, 'dwgprobe-worker.mjs'), { resourceLimits: { maxOldGenerationSizeMb: memMb } });
    const id = ++seq, w = worker;
    let stage = '', part = {};
    const finish = v => { clearTimeout(timer); w.off('message', onMsg); w.off('error', onErr); resolve(v); };
    const onMsg = m => {
      if (m.id !== id) return;
      if (m.stage) { stage = m.stage; part = m.part || {}; return; }
      // 変換の途中で止まったあとは、変換の部品の中身が当てにならないので、下請けを作り直す
      if (m.row.trap) { w.terminate(); worker = null; }
      finish(m.row);
    };
    // 時間切れ・メモリ不足でも、そこまでに分かったこと（大きさ・変換後の大きさ・どの段階か）は残す
    const lost = (result, why) => finish({ ...part, result, why: [stage, why].filter(Boolean).join('：') });
    const onErr = err => { worker = null; const oom = err && err.code === 'ERR_WORKER_OUT_OF_MEMORY'; lost(oom ? 'メモリ不足' : '道具の誤り', oom ? `${memMb}MB では足りない（--mem を増やし、--retry を付けてやり直せます）` : String((err && err.message) || err).slice(0, 200)); };
    const timer = setTimeout(() => { w.terminate(); worker = null; lost('時間切れ', `${timeoutMs / 1000} 秒で終わらない（--timeout を増やし、--retry を付けてやり直せます）`); }, timeoutMs);
    w.on('message', onMsg); w.on('error', onErr);
    w.postMessage({ id, file });
  });
}

const stats = {};
let n = 0, skippedDone = 0, sinceNew = 0;
const t00 = Date.now();
for (const [rel, file] of targets()) {
  if (match.length && !match.some(m => file.includes(m))) continue;
  if (done.has(rel)) { skippedDone += 1; continue; }
  if (n >= limit) break;
  n += 1;
  let row;
  if (!existsSync(file)) row = { result: '読めない', why: 'ファイルが見つからない' };
  else row = await run(file);
  row.file = rel; row.kind = extname(file).slice(1).toUpperCase();
  stats[row.result] = (stats[row.result] || 0) + 1;
  if (row.truncated !== undefined) row.truncated = row.truncated ? 'はい' : '';
  appendRow(outPath, line(COLS.map(c => row[c[1]] ?? '')));
  done.add(rel);
  console.log(`  ${n} 個め：${row.result}${row.sheets ? `　シート ${row.sheets} 枚（${row.method}）・形 ${row.shapes}` : ''}${row.why ? `　${row.why}` : ''}（${Math.round((Date.now() - t00) / 1000)} 秒）`);
  // 変換に使ったメモリは減らないので、大きな図面のあと・20 個ごとに下請けを作り直す
  sinceNew += 1;
  if (!worker) sinceNew = 0;
  else if ((row.dxfSize || row.size || 0) > 30e6 || sinceNew >= 20) { await worker.terminate(); worker = null; sinceNew = 0; }
}
if (worker) await worker.terminate();
console.log(`調べた図面：${n} 個（済み ${skippedDone} 個は飛ばした）。結果：${outPath}`);
console.log('内訳：' + (Object.entries(stats).map(([k, v]) => `${k} ${v}`).join('・') || 'なし'));
// 同期の止まったファイルを読みかけた下請けが残っていても、ここで終わる
process.exit(0);
