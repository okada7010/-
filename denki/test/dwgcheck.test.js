// まとめて確認（tools/dwgcheck.mjs）の確認。実際の DWG は使わない（客先の図面をリポジトリに入れないため）
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'dwgcheck.mjs');
const P = list => list.map(([c, v]) => `${String(c).padStart(3, ' ')}\r\n${v}\r\n`).join('');
const DXF = P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'],
  [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 10], [21, 0], [0, 'TEXT'], [8, '0'], [10, 0], [20, 5], [40, 2], [1, '制御,電源'], [0, 'HATCH'], [8, '0'], [0, 'ENDSEC'], [0, 'EOF']]);
const parseCsv = text => text.replace(/^﻿/, '').trim().split(/\r?\n/).map(ln => { const out = []; let cur = '', q = false; for (let i = 0; i < ln.length; i++) { const ch = ln[i]; if (q) { if (ch === '"' && ln[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; });

test('dwgcheck：フォルダの中の DWG・DXF を1つずつ読み、結果を CSV にする。続きから再開できる', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dk-check-'));
  mkdirSync(join(dir, 'あ：サンプル工業', '図面', '地上盤'), { recursive: true });
  const d = join(dir, 'あ：サンプル工業', '図面', '地上盤');
  writeFileSync(join(d, '10.dxf'), DXF);
  writeFileSync(join(d, 'こわれた.dxf'), 'これは DXF ではありません');
  writeFileSync(join(d, '20.dwg'), Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(5, 0), Buffer.alloc(300, 7)]));
  writeFileSync(join(d, 'からっぽ.dwg'), Buffer.alloc(0));
  writeFileSync(join(d, 'メモ.txt'), 'x');
  const out = join(dir, '結果.csv');
  const run = extra => execFileSync('node', [tool, dir, '--out', out, ...extra], { encoding: 'utf8', timeout: 120000 });
  const log = run([]);
  assert.match(log, /4 個/);
  let rows = parseCsv(readFileSync(out, 'utf8'));
  assert.deepEqual(rows[0].slice(0, 6), ['ファイル', '種類', '大きさ(バイト)', '結果', '版', '形の数']);
  const by = Object.fromEntries(rows.slice(1).map(r => [r[0].split(/[\\/]/).pop(), r]));
  assert.equal(Object.keys(by).length, 4);
  assert.equal(by['10.dxf'][3], '読めた'); assert.equal(by['10.dxf'][4], 'AC1027'); assert.equal(by['10.dxf'][5], '2');
  assert.match(by['10.dxf'].join('|'), /HATCH:1/);
  assert.equal(by['こわれた.dxf'][3], '読めない');
  assert.equal(by['20.dwg'][3], '変換できない'); assert.equal(by['20.dwg'][4], 'AC1032');
  assert.equal(by['からっぽ.dwg'][3], '読めない');
  assert.ok(rows.slice(1).every(r => r[0].includes('あ：サンプル工業')), '場所が分かるよう、フォルダからの道筋を書く');
  // もう一度動かすと、済んだものは飛ばす（途中で止めても続きからできる）
  writeFileSync(join(d, '11.dxf'), DXF);
  const log2 = run([]);
  assert.match(log2, /済み 4/);
  rows = parseCsv(readFileSync(out, 'utf8'));
  assert.equal(rows.length, 1 + 5);
  // 道筋の文字で絞れる
  const out2 = join(dir, '結果2.csv');
  execFileSync('node', [tool, dir, '--out', out2, '--match', '11.dxf,なし'], { encoding: 'utf8', timeout: 120000 });
  assert.equal(parseCsv(readFileSync(out2, 'utf8')).length, 2);
});
