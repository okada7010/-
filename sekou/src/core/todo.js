// TODO（課題管理）：番号、期限切れ、絞り込み、取り込み
import { uid, today, num } from './util.js';
import { TODO_STATUS, TODO_BUNRUI } from './model.js';
import { parseDateNear } from './table.js';

export const TODO_COLS = [
  { k: 'no', label: 'No.', type: 'number', w: 56 },
  { k: 'date', label: '起票日', type: 'date', w: 132 },
  { k: 'place', label: '場所', w: 110 },
  { k: 'bunrui', label: '分類', type: 'select', opts: ['', ...TODO_BUNRUI], w: 104 },
  { k: 'kihyo', label: '起票者', w: 90 },
  { k: 'content', label: '内容', type: 'area', w: 300 },
  { k: 'tanto', label: '対応者', w: 90 },
  { k: 'due', label: '期限', type: 'date', w: 132 },
  { k: 'joukyo', label: '対応状況', type: 'area', w: 220 },
  { k: 'status', label: '状態', type: 'select', opts: TODO_STATUS, w: 92 },
  { k: 'done', label: '完了日', type: 'date', w: 132 },
  { k: 'memo', label: '備考', w: 160 }
];

export const TODO_TARGETS = [
  { k: 'no', label: 'No.', alias: ['No', '№', '番号', '項番'] },
  { k: 'date', label: '起票日', alias: ['日付', '発生日', '登録日', '記入日'] },
  { k: 'place', label: '場所', alias: ['対象', '箇所', 'エリア'] },
  { k: 'bunrui', label: '分類', alias: ['区分', '種別', 'カテゴリ'] },
  { k: 'kihyo', label: '起票者', alias: ['記入者', '依頼元', '発信者'] },
  { k: 'content', label: '内容', alias: ['課題', '課題内容', '宿題', 'TODO', '件名', '事象'] },
  { k: 'tanto', label: '対応者', alias: ['担当', '担当者', '依頼先', '実施担当'] },
  { k: 'due', label: '期限', alias: ['期日', '実施期限', '納期', '対応期限'] },
  { k: 'joukyo', label: '対応状況', alias: ['対応内容', '進捗', '経過', '回答'] },
  { k: 'status', label: '状態', alias: ['状況', 'ステータス', '完了'] },
  { k: 'done', label: '完了日', alias: ['完了日付', '対応日'] },
  { k: 'memo', label: '備考', alias: ['メモ', '特記'] }
];

export function nextTodoNo(todos) { return todos.reduce((m, t) => Math.max(m, num(t.no)), 0) + 1; }

export function newTodo(todos, init) {
  return { id: uid(), no: nextTodoNo(todos), date: today(), place: '', bunrui: '', kihyo: '', content: '', tanto: '', due: '', joukyo: '', status: '未着手', done: '', memo: '', ...init };
}

export function isOverdue(t, todayIso) { return t.status !== '完了' && !!t.due && t.due < todayIso; }

// status：'open'（完了以外）・''（すべて）・状態の名前
export function matchTodo(t, f = {}) {
  if (f.status === 'open' ? t.status === '完了' : f.status && t.status !== f.status) return false;
  if (f.tanto && t.tanto !== f.tanto) return false;
  if (f.text) {
    const q = f.text.toLowerCase();
    if (![t.content, t.joukyo, t.place, t.memo, t.kihyo, t.tanto].some(v => String(v || '').toLowerCase().includes(q))) return false;
  }
  return true;
}
export function filterTodos(todos, f) { return todos.filter(t => matchTodo(t, f)); }

export function todoStats(todos, todayIso) {
  return {
    total: todos.length, done: todos.filter(t => t.status === '完了').length,
    open: todos.filter(t => t.status !== '完了').length, overdue: todos.filter(t => isOverdue(t, todayIso)).length
  };
}

// 取り込んだ文字を、状態の名前に読み替える
export function readStatus(v, hasDone) {
  const s = String(v ?? '').normalize('NFKC').trim();
  if (/未着手|未対応|未完|未$/.test(s)) return '未着手';
  if (/完了|済|クローズ|close|done|^[○◯〇✓✔]$/i.test(s)) return '完了';
  if (/保留|待ち|ペンディング|pending|hold/i.test(s)) return '保留';
  if (/対応中|進行|着手|作業中|確認中|調整中|中$/.test(s)) return '対応中';
  return hasDone ? '完了' : '未着手';
}

// 取り込み。mode は 'add'（追加）か 'replace'（置き換え）。No. は、空・重複なら振り直す
// 年のない日付は、起票日は今日に、期限・完了日は起票日（無ければ今日）にいちばん近い年にする
export function importTodos(site, records, mode, todayIso = today()) {
  const base = mode === 'replace' ? [] : site.todos;
  const used = new Set(base.map(t => num(t.no)));
  const added = [];
  for (const r of records) {
    const content = String(r.content ?? '').trim();
    if (!content) continue;
    const date = parseDateNear(r.date, todayIso);
    const done = parseDateNear(r.done, date || todayIso);
    let no = Math.floor(num(r.no));
    if (!(no > 0) || used.has(no)) no = Math.max(0, ...used) + 1;
    used.add(no);
    const bunrui = String(r.bunrui ?? '').trim();
    added.push({
      id: uid(), no, date, place: String(r.place ?? '').trim(), bunrui,
      kihyo: String(r.kihyo ?? '').trim(), content, tanto: String(r.tanto ?? '').trim(), due: parseDateNear(r.due, date || todayIso),
      joukyo: String(r.joukyo ?? '').trim(), status: readStatus(r.status, !!done), done, memo: String(r.memo ?? '').trim()
    });
  }
  site.todos = [...base, ...added];
  return added.length;
}
