// 画面とは別の処理（Worker）で DXF を読む：大きな図面でも画面が固まらず、途中でやめられる。
// やり取り：{ id, op: 'ping' }／{ id, op: 'open', bytes }／{ id, op: 'build', opts } → { id, ok, … }｜{ id, stage }｜{ id, error }
import { openDxf, buildSheets } from '../core/dxfjob.js';

let job = null;
const say = m => self.postMessage(m);
// 記憶が足りないときの誤り（配列・文字列を作れない）は、わけが分かる言い方にする
const reason = err => {
  const m = String((err && err.message) || err);
  if (err instanceof RangeError || /out of memory|allocation failed|invalid (string|array|typed array) length/i.test(m)) return '図面が大きすぎて、記憶が足りません。AutoCAD で要らない画層・ブロックを消すか、図面を分けてから保存してください';
  return m;
};

self.onmessage = e => {
  const d = e.data || {};
  try {
    if (d.op === 'ping') say({ id: d.id, ok: true });
    else if (d.op === 'open') {
      job = null;
      const j = openDxf(d.bytes, { note: stage => say({ id: d.id, stage }) });
      job = j;
      say({ id: d.id, ok: true, info: j.info });
    } else if (d.op === 'build') {
      if (!job) throw new Error('先にファイルを開いてください');
      say({ id: d.id, ok: true, result: buildSheets(job, d.opts) });
    } else say({ id: d.id, error: '知らない指示です' });
  } catch (err) { say({ id: d.id, error: reason(err) }); }
};
