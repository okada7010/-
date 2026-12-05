// 道具（dwgcheck・dwgprobe）で共通に使うもの：CSV の読み書き・フォルダをたどる
import { opendirSync, readFileSync, existsSync } from 'node:fs';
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

// 済んだファイル（CSV の 1 列め）
export function doneSet(outPath) {
  const done = new Set();
  if (existsSync(outPath)) for (const r of parseCsv(readFileSync(outPath, 'utf8')).slice(1)) done.add(r[0]);
  return done;
}

// フォルダをたどって DWG・DXF を順に返す（読めないフォルダは飛ばす）
export function* walk(dir) {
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

// 引数：--名前 値
export function argReader(args) {
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const root = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  return { opt, root };
}
