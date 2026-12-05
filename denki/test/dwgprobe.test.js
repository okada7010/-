// くわしく調べる道具（tools/dwgprobe.mjs・probe.mjs）の確認。実際の DWG は使わない（客先の図面をリポジトリに入れないため）
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeDxf } from '../tools/probe.mjs';
import { parseCsv, line } from '../tools/common.mjs';

const tool = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'dwgprobe.mjs');
const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
// 2 列 × 2 行の図面集（枠は 400×277 の閉じた長方形、札は TITLE の属性 PAGE）
const book = pages => {
  const ents = [];
  pages.forEach((pg, k) => {
    const ox = (k % 2) * 450, oy = -Math.floor(k / 2) * 320;
    ents.push([0, 'LWPOLYLINE'], [8, 'AUX'], [90, 4], [70, 1], [10, ox + 10], [20, oy + 10], [10, ox + 410], [20, oy + 10], [10, ox + 410], [20, oy + 287], [10, ox + 10], [20, oy + 287]);
    ents.push([0, 'INSERT'], [8, 'TITLE'], [2, 'TITLE'], [10, ox], [20, oy], [66, 1], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 395], [20, oy + 14], [40, 3], [1, pg], [2, 'PAGE'], [0, 'ATTRIB'], [8, 'TITLE'], [10, ox + 200], [20, oy + 14], [40, 3], [1, 'サンプル工業 地上盤'], [2, 'ZITEM1'], [0, 'SEQEND'], [8, '0']);
    for (let i = 0; i < 12; i++) ents.push([0, 'LINE'], [8, 'WIRE'], [10, ox + 30], [20, oy + 40 + i * 10], [11, ox + 390], [21, oy + 40 + i * 10]);
    ents.push([0, 'INSERT'], [8, '0'], [2, 'INV'], [10, ox + 100], [20, oy + 200]);
  });
  ents.push([0, 'HATCH'], [8, '0'], [70, 0], [91, 0], [75, 0]);
  const inv = [];
  for (let i = 0; i < 50; i++) inv.push([0, 'CIRCLE'], [8, '0'], [10, i], [20, 0], [40, 0.4]);
  return P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [2, 'TITLE'], [10, 0], [20, 0], [0, 'ENDBLK'], [0, 'BLOCK'], [2, 'INV'], [10, 0], [20, 0], ...inv, [0, 'ENDBLK'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'], ...ents, [0, 'ENDSEC'], [0, 'EOF']]);
};

test('probeDxf：大きさの内訳・図形の種類・シートの分け方・枠の候補・形の多いブロックを出す', () => {
  const r = probeDxf(new TextEncoder().encode(book(['10', '11', '20', '21'])));
  assert.equal(r.ver, 'AC1027');
  assert.match(r.sections, /^ENTITIES:\d+ BLOCKS:\d+ HEADER:\d+$/);
  assert.equal(r.ents, 4 * 15 + 1);
  assert.match(r.types, /LINE:48/); assert.match(r.types, /INSERT:8/);
  assert.equal(r.shapes, 4 * (1 + 2 + 12 + 50));
  assert.match(r.kinds, /線:48 折れ線:4 円:200 円弧:0 文字:8/);
  assert.equal(r.skipped, 'HATCH:1');
  assert.equal(r.method, '長方形の枠');
  assert.equal(r.sheets, 4); assert.equal(r.sheetSize, '400×277'); assert.equal(r.grid, '2列×2行');
  assert.equal(r.covered, 100); assert.equal(r.outside, 0);
  assert.equal(r.perMax, 65); assert.equal(r.perMed, 65);
  assert.equal(r.labels, '10 11 20 21');
  assert.match(r.attrs, /PAGE=10 ZITEM1=サンプル工業 地上盤/);
  assert.match(r.titled, /TITLE:4/);
  assert.match(r.frames, /^400x277:4個（長方形4・ブロック0）/);
  assert.match(r.longLines, /360:48本/);
  assert.match(r.heavy, /^INV:4個:200形/);
  assert.equal(r.maxOne, '50（INSERT INV）');
  assert.match(r.layers, /0:200/); assert.match(r.layers, /WIRE:48/);
});

test('dwgprobe：前の結果の CSV から、読めなかった図面だけを選んで調べる。続きから再開できる', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dk-probe-'));
  const d = join(dir, 'あ：サンプル工業', '図面');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '制御盤.dxf'), book(['01', '02', '03', '04']));
  writeFileSync(join(d, '10.dxf'), book(['10']));
  writeFileSync(join(d, 'こわれた.dwg'), Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(5, 0), Buffer.alloc(300, 7)]));
  const rel = name => join('あ：サンプル工業', '図面', name);
  const prev = join(dir, '前の結果.csv');
  writeFileSync(prev, '﻿' + line(['ファイル', '種類', '大きさ(バイト)', '結果']) + line([rel('制御盤.dxf'), 'DXF', 1, '大きすぎ']) + line([rel('10.dxf'), 'DXF', 1, '読めた'])
    + line([rel('こわれた.dwg'), 'DWG', 1, '図形が多すぎ']) + line([rel('無い.dwg'), 'DWG', 1, '読めない']));
  const out = join(dir, 'くわしい.csv');
  const run = extra => execFileSync('node', [tool, dir, '--out', out, ...extra], { encoding: 'utf8', timeout: 120000 });
  const log = run(['--from', prev]);
  assert.match(log, /調べた図面：3 個/);
  let rows = parseCsv(readFileSync(out, 'utf8'));
  const col = name => rows[0].indexOf(name);
  assert.ok(col('シートの数') > 0 && col('枠の候補') > 0 && col('形の多いブロック') > 0);
  const by = Object.fromEntries(rows.slice(1).map(r => [r[0].split(/[\\/]/).pop(), r]));
  assert.deepEqual(Object.keys(by).sort(), ['こわれた.dwg', '制御盤.dxf', '無い.dwg']);
  assert.equal(by['制御盤.dxf'][col('結果')], '調べた');
  assert.equal(by['制御盤.dxf'][col('シートの数')], '4');
  assert.equal(by['制御盤.dxf'][col('札の例')], '01 02 03 04');
  assert.equal(by['こわれた.dwg'][col('結果')], '変換できない');
  assert.equal(by['こわれた.dwg'][col('版')], 'AC1032');
  assert.equal(by['無い.dwg'][col('結果')], '読めない');
  assert.match(by['無い.dwg'][col('理由')], /見つからない/);
  // もう一度動かすと、済んだものは飛ばす
  assert.match(run(['--from', prev]), /済み 3/);
  assert.equal(parseCsv(readFileSync(out, 'utf8')).length, 1 + 3);
  // --from を省くと、フォルダの全部（読めた図面も）を調べる
  const out2 = join(dir, '全部.csv');
  execFileSync('node', [tool, dir, '--out', out2], { encoding: 'utf8', timeout: 120000 });
  rows = parseCsv(readFileSync(out2, 'utf8'));
  assert.equal(rows.length, 1 + 3);
  assert.equal(rows.slice(1).find(r => r[0].endsWith('10.dxf'))[col('シートの数')], '1');
});

test('dwgprobe：時間切れの図面は、--retry でやり直せる。--from の指定の誤りは、黙って進まずに止める', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dk-probe2-'));
  writeFileSync(join(dir, '制御盤.dxf'), book(['01', '02', '03', '04']));
  const out = join(dir, 'くわしい.csv');
  const run = extra => execFileSync('node', [tool, dir, '--out', out, ...extra], { encoding: 'utf8', timeout: 120000 });
  // 1 ミリ秒では終わらない → 時間切れとして書き、次へ進む
  assert.match(run(['--timeout', '0.001']), /時間切れ 1/);
  let rows = parseCsv(readFileSync(out, 'utf8'));
  const iRes = rows[0].indexOf('結果'), iWhy = rows[0].indexOf('理由');
  assert.equal(rows[1][iRes], '時間切れ');
  assert.match(rows[1][iWhy], /--retry/);
  // そのままやり直しても飛ばす。--retry を付けると、もう一度調べて行を足す
  assert.match(run([]), /済み 1/);
  assert.match(run(['--retry']), /調べた 1/);
  rows = parseCsv(readFileSync(out, 'utf8'));
  assert.equal(rows.length, 3);
  assert.equal(rows[2][iRes], '調べた');
  assert.match(run(['--retry']), /済み 1/, '調べ終えたものは、--retry でも飛ばす');
  // --from：値が無い・見出しが読めない CSV
  const bad = args => spawnSync('node', [tool, dir, '--out', join(dir, 'x.csv'), ...args], { encoding: 'utf8', timeout: 60000 });
  let r = bad(['--from']);
  assert.equal(r.status, 2); assert.match(r.stderr, /--from のあとに値がありません/);
  const sj = join(dir, 'excel.csv');
  writeFileSync(sj, Buffer.from([0x83, 0x74, 0x83, 0x40, 0x83, 0x43, 0x83, 0x8b, 0x2c, 0x8c, 0x8b, 0x89, 0xca, 0x0d, 0x0a, 0x61, 0x2c, 0x62, 0x0d, 0x0a]));
  r = bad(['--from', sj]);
  assert.equal(r.status, 2); assert.match(r.stderr, /列が見つかりません/);
});
