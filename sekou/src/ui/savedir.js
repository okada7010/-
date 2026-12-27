// 保存先のフォルダ（Ver1.46〜。Chrome・Edge だけ）：「保存」「全現場を保存」のファイルを、決めたフォルダに直接書く
//   フォルダの指定（ハンドル）は、このブラウザの中（db.js の kv）に覚える。ブラウザが、保存のときに許可を確かめることがある
import * as db from './db.js';

export const canPick = () => typeof window.showDirectoryPicker === 'function';
export const savedDir = () => (canPick() ? db.getKv('dir').catch(() => null) : Promise.resolve(null)).then(d => d || null);
export const clearDir = () => db.putKv('dir', null);
const RW = { mode: 'readwrite' };

// フォルダを選ぶ。やめたら null
export async function pickDir() {
  let d;
  try { d = await window.showDirectoryPicker({ id: 'sekou', ...RW }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
  await db.putKv('dir', d);
  return d;
}
// 書ける状態のフォルダ。決めていない・許可されない・使えないブラウザなら null（いつものダウンロードにする）
export async function readyDir() {
  const d = await savedDir();
  if (!d) return null;
  try { return (await d.queryPermission(RW)) === 'granted' || (await d.requestPermission(RW)) === 'granted' ? d : null; } catch { return null; }
}
// 同じ名前のファイルがあれば、置き換える（書き終わるまで、前のファイルは残る）
export async function writeTo(dir, name, data) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try { await w.write(data); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; }
}
