// 道具（dwgcheck・dwgprobe）で共通に使うもの：CSV の読み書き・フォルダをたどる
import { opendirSync, readFileSync, existsSync, appendFileSync } from 'node:fs';
import { join, extname } from 'node:path';

export const cell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const line = arr => arr.map(cell).join(',') + '\r\n';

// CSV を行の配列にする（" で囲んだ中の , と改行に対応）
export function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

// 済んだファイル（CSV の 1 列め）。retry に結果の名前を渡すと、その結果の行は「済み」にしない（やり直す）
export function doneSet(outPath, retry = []) {
  const done = new Set();
  if (!existsSync(outPath)) return done;
  const rows = parseCsv(readFileSync(outPath, 'utf8'));
  const iRes = (rows[0] || []).indexOf('結果');
  for (const r of rows.slice(1)) { if (retry.length && iRes >= 0 && retry.includes(r[iRes])) done.delete(r[0]); else done.add(r[0]); }
  return done;
}

// CSV に 1 行足す。Excel で開いているなどで書けないときは、少し待ってやり直す（まとめての確認を止めないため）
export function appendRow(outPath, text) {
  for (let k = 0; ; k++) {
    try { appendFileSync(outPath, text); return; } catch (err) {
      if (k >= 60 || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      if (k === 0) console.log(`  結果のファイルに書けません（${err.code}）。開いていたら閉じてください。待ってやり直します…`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
    }
  }
}

// フォルダをたどって DWG・DXF を順に返す（読めないフォルダは飛ばす）
export function* walk(dir) {
  let d;
  try { d = opendirSync(dir); } catch (e) { return; }
  const subs = [];
  try {
    for (let ent = d.readSync(); ent; ent = d.readSync()) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) subs.push(full);
      else if (ent.isFile() && /^\.(dwg|dxf)$/i.test(extname(ent.name)) && !ent.name.startsWith('~$')) yield full;
    }
  } finally { d.closeSync(); }
  for (const s of subs.sort()) yield* walk(s);
}

// 引数：--名前 値
export function argReader(args) {
  // --名前 のあとに値が無い（次も --名前、または終わり）ときは、黙って進まずに止める
  const opt = name => {
    const i = args.indexOf(name);
    if (i < 0) return null;
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) { console.error(`${name} のあとに値がありません`); process.exit(2); }
    return v;
  };
  const root = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  return { opt, root };
}
