// 工程表：日の並び、棒の位置、警告、取り込み
import { uid, today, addDays, dayDiff, toMin, safeName } from './util.js';
import { parseDateCell, parseDateNear, parseTimeCell } from './table.js';

export const DEFAULT_NOTES = [
  '作業工程は予定であり、現地の状況により前後する場合があります。'
];

export const TASK_TARGETS = [
  { k: 'kubun', label: '区分', alias: ['分類', '大項目', '工種'] },
  { k: 'name', label: '作業内容', alias: ['作業名', '作業項目', '項目', '内容', '工程', 'タスク'] },
  // 別名は、先に書いたものを優先して当てる（「日付」と「開始」がある表は、日付＝開始日、開始＝開始時刻）
  { k: 'sd', label: '開始日', alias: ['開始日時', '着手日', '日付', '月日', '作業日', '実施日', '開始', '着手', 'start'] },
  { k: 'st', label: '開始時刻', alias: ['開始時間', '開始'] },
  { k: 'ed', label: '終了日', alias: ['終了日時', '完了日', '終了', '完了', 'end'] },
  { k: 'et', label: '終了時刻', alias: ['終了時間', '終了'] },
  { k: 'tanto', label: '担当', alias: ['担当者', '作業者', '責任者'] },
  { k: 'memo', label: '備考', alias: ['メモ', '特記', '特記事項'] }
];

const MAX_DAYS = 400;

export function newSchedule(name, unit = 'hour') {
  return {
    id: uid(), name: name || '工程表', unit: unit === 'day' ? 'day' : 'hour', hourFrom: 9, hourTo: 18,
    tasks: [], notes: [...DEFAULT_NOTES], crew: [], created: today(), updated: today()
  };
}

export function newTask(init) {
  return { id: uid(), kubun: '', name: '', sd: '', st: '', ed: '', et: '', tanto: '', memo: '', ...init };
}

// 工程表に出す日の並び（作業と入場人数の、いちばん早い日〜遅い日）
// 工程に使える日付か（打ちかけの「0002-12-26」などを外す）
export function validDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d >= '1990-01-01' && d <= '2100-12-31'; }

function allDates(s) {
  const ds = [];
  for (const t of s.tasks) { if (validDate(t.sd)) ds.push(t.sd); if (validDate(t.ed)) ds.push(t.ed); }
  for (const c of s.crew || []) if (validDate(c.date)) ds.push(c.date);
  return ds.sort();
}

// 工程の、いちばん早い日と遅い日（上限で切る前）。日付が無ければ null
export function scheduleSpan(s) {
  const ds = allDates(s);
  return ds.length ? { from: ds[0], to: ds[ds.length - 1] } : null;
}

export function scheduleDays(s) {
  const ds = allDates(s);
  if (!ds.length) return [];
  const from = ds[0], n = Math.min(dayDiff(from, ds[ds.length - 1]) + 1, MAX_DAYS);
  const out = [];
  for (let i = 0; i < n; i++) out.push(addDays(from, i));
  return out;
}

// 1日ぶんのマスの数
export function slotsPerDay(s) { return s.unit === 'day' ? 1 : Math.max(1, s.hourTo - s.hourFrom); }

// 作業の棒の範囲（マスの番号。to は終わりの次）。描けない作業は null
export function barRange(s, t, days) {
  if (!t.sd || !days.length) return null;
  const ed = t.ed || t.sd;
  const i0 = dayDiff(days[0], t.sd), i1 = dayDiff(days[0], ed);
  if (Number.isNaN(i0) || Number.isNaN(i1) || i1 < i0) return null;
  const spd = slotsPerDay(s);
  let from, to;
  if (s.unit === 'day') { from = i0; to = i1 + 1; }
  else {
    const clampH = min => Math.min(spd, Math.max(0, (min - s.hourFrom * 60) / 60));
    const sm = toMin(t.st), em = toMin(t.et);
    from = i0 * spd + clampH(Number.isNaN(sm) ? s.hourFrom * 60 : sm);
    to = i1 * spd + clampH(Number.isNaN(em) ? s.hourTo * 60 : em);
  }
  const max = days.length * spd;
  from = Math.max(0, from); to = Math.min(max, to);
  return to > from ? { from, to } : null;
}

export function scheduleWarnings(s) {
  const w = [];
  s.tasks.forEach((t, i) => {
    const who = `${i + 1}行目「${t.name || '（作業内容なし）'}」`;
    if (!t.name) w.push(`${i + 1}行目：作業内容が空です`);
    if (!t.sd) { w.push(`${who}：開始日がありません（ガントに出ません）`); return; }
    if (!validDate(t.sd) || (t.ed && !validDate(t.ed))) { w.push(`${who}：日付が正しくありません（ガントに出ません）`); return; }
    const ed = t.ed || t.sd;
    if (ed < t.sd) { w.push(`${who}：終了日が開始日より前です`); return; }
    if (s.unit === 'hour') {
      const sm = toMin(t.st), em = toMin(t.et);
      if (ed === t.sd && !Number.isNaN(sm) && !Number.isNaN(em) && em <= sm) w.push(`${who}：終了時刻が開始時刻より前です`);
      if ((!Number.isNaN(sm) && (sm < s.hourFrom * 60 || sm > s.hourTo * 60)) || (!Number.isNaN(em) && (em < s.hourFrom * 60 || em > s.hourTo * 60)))
        w.push(`${who}：表示する時間帯（${s.hourFrom}〜${s.hourTo}時）の外にかかっています（棒は時間帯の中だけ描きます）`);
    }
  });
  const ds = allDates(s);
  if (ds.length && dayDiff(ds[0], ds[ds.length - 1]) + 1 > MAX_DAYS) w.push(`工期が ${MAX_DAYS} 日を超えています。${MAX_DAYS} 日めまでを表示します`);
  return w;
}

// その日にかかる作業（開始の早い順）
export function tasksOnDate(s, iso) {
  return s.tasks.filter(t => t.sd && t.sd <= iso && (t.ed || t.sd) >= iso)
    .sort((a, b) => (a.sd + (a.st || '')).localeCompare(b.sd + (b.st || '')));
}

// 区分の並び（出てきた順。区分なしは '' で先頭）
export function kubunList(s) {
  const out = [];
  for (const t of s.tasks) if (!out.includes(t.kubun || '')) out.push(t.kubun || '');
  return out.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
}

// 【工程表】客先名_工事名_工程表_yyyymmdd～dd.xlsx
export function scheduleFileName(site, s, ext = 'xlsx') {
  const i = site.info || {};
  const head = ['【工程表】' + safeName(i.kyaku || '客先名'), safeName(i.koji || s.name || '工事名'), '工程表'].join('_');
  const sp = scheduleSpan(s);
  if (!sp) return `${head}.${ext}`;
  const a = sp.from.replace(/-/g, ''), b = sp.to.replace(/-/g, '');
  const span = a === b ? a : a.slice(0, 6) === b.slice(0, 6) ? `${a}～${b.slice(6)}` : `${a}～${b}`;
  return `${head}_${span}.${ext}`;
}

// 取り込み：表の行（セルの値のまま）を作業にする。mode は 'add'（追加）か 'replace'（置き換え）
// 開始・終了の列に日時が入っていれば、日付と時刻の両方を読む。
// 区分の列が無く、作業内容だけの行が日付つきの行の前にあれば、その行を区分の見出しとみなす
export function importTasks(s, records, mode) {
  // 年のない日付（12/28）は、前の行の開始日（最初は、いまの作業か今日）にいちばん近い年にする
  let ref = s.tasks.find(t => validDate(t.sd))?.sd || today();
  const baseYear = +ref.slice(0, 4);
  const hasKubunCol = records.some(r => String(r.kubun ?? '').trim() !== '');
  const anyDate = records.some(r => parseDateCell(r.sd, baseYear));
  const tasks = [];
  let kubun = '';
  for (const r of records) {
    const name = String(r.name ?? '').trim();
    const solo = String(r._solo ?? '').trim();
    if (/^[＜<【\[]?備考/.test(name || solo)) break;
    const sd = parseDateNear(r.sd, ref);
    let ed = parseDateNear(r.ed, sd || ref);
    if (sd) ref = sd;
    const st = parseTimeCell(r.st) || (sd ? parseTimeCell(dateTimeOnly(r.sd)) : parseTimeCell(r.sd));
    const et = parseTimeCell(r.et) || (ed ? parseTimeCell(dateTimeOnly(r.ed)) : parseTimeCell(r.ed));
    // 区分の見出し：作業内容だけの行、または1つのセルだけの行（見出しが別の列に入っている表）
    if (!name) { if (solo && !hasKubunCol && anyDate) kubun = solo; continue; }
    if (!sd && !hasKubunCol && anyDate) { kubun = name; continue; }
    if (!ed && sd) ed = sd;
    // 区分の列が縦に結合されている表は、2行め以降が空になるので、上の行の区分を引き継ぐ
    if (hasKubunCol) kubun = String(r.kubun ?? '').trim() || kubun;
    tasks.push(newTask({ kubun, name, sd, st, ed, et, tanto: String(r.tanto ?? '').trim(), memo: String(r.memo ?? '').trim() }));
  }
  if (mode === 'replace') s.tasks = tasks; else s.tasks.push(...tasks);
  s.updated = today();
  return tasks.length;
}

// 日付だけのセル（時刻が 0:00）から時刻を読まないようにする
function dateTimeOnly(v) {
  if (v instanceof Date) return v.getHours() || v.getMinutes() ? v : '';
  if (typeof v === 'number') return v - Math.floor(v) > 0 ? v : '';
  const s = String(v ?? '');
  return /\d{1,2}:\d{2}|\d時/.test(s) ? s : '';
}
