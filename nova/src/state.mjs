// NOVA が覚えておくこと（前の会話の ID・朝のあいさつをした日）。nova-state.json に保存する。
// 利用者ごとのファイルなので、新しい版に入れ替えても残す（update.mjs の KEEP）。
import fs from 'node:fs';
import path from 'node:path';

export function createStateStore(file) {
  let data = {};
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (j && typeof j === 'object' && !Array.isArray(j)) data = j;
  } catch { /* 無ければ空から */ }
  return {
    get: () => ({ ...data }),
    // 一部だけ書き換えて保存する。保存できなくても NOVA は止めない（覚えていないだけ）
    set(patch) {
      data = { ...data, ...patch };
      const tmp = path.join(path.dirname(file), `.nova-state.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`);
      try { fs.writeFileSync(tmp, JSON.stringify(data, null, 2)); fs.renameSync(tmp, file); }
      catch { try { fs.rmSync(tmp, { force: true }); } catch { /* 無視 */ } }
    },
  };
}
