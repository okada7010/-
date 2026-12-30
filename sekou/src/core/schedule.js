// 工程表：日の並び、棒の位置、警告、取り込み
import { splitRows, taskSame, taskText, spanText } from './same.js';
import { uid, today, addDays, dayDiff, toMin, safeName, parseYmd } from './util.js';
import { parseDateCell, parseDateNear, parseTimeCell, endNear } from './table.js';
import { holidayName } from './holidays.js';
import { sekoshaOf } from './model.js';

export const DEFAULT_NOTES = [
  '作業工程は予定であり、現地の状況により前後する場合があります。'
];

export const TASK_TARGETS = [
  { k: 'no', label: 'No', alias: ['No.', '№', '番号', '項番'] },
  { k: 'kubun', label: '区分', alias: ['分類', '大項目', '工種'] },
  { k: 'name', label: '作業内容', alias: ['作業名', '作業項目', '項目', '内容', '工程', 'タスク'] },
  { k: 'yj', label: '予/実', alias: ['予実', '予定/実績', '予定・実績'] },
  // 別名は、先に書いたものを優先して当てる（「日付」と「開始」がある表は、日付＝開始日、開始＝開始時刻）
  { k: 'sd', label: '開始日', alias: ['開始日時', '着手日', '日付', '月日', '作業日', '実施日', '開始', '着手', 'start'] },
  { k: 'st', label: '開始時刻', alias: ['開始時間', '開始'] },
  { k: 'ed', label: '終了日', alias: ['終了日時', '完了日', '終了', '完了', 'end'] },
  { k: 'et', label: '終了時刻', alias: ['終了時間', '終了'] },
  { k: 'tanto', label: '担当', alias: ['協力会社・担当', '担当者', '作業者', '責任者', '協力会社'] },
  { k: 'nin', label: '人員', alias: ['人員(人/日)', '人数', '人工'] },
  { k: 'prog', label: '進捗率', alias: ['進捗', '進捗(%)'] },
  { k: 'memo', label: '備考', alias: ['メモ', '特記', '特記事項'] }
];

export const MAX_DAYS = 400;

export function newSchedule(name, unit = 'hour') {
  return {
    id: uid(), name: name || '工程表', unit: unit === 'day' ? 'day' : 'hour', hourFrom: 9, hourTo: 18,
    tasks: [], notes: [...DEFAULT_NOTES], crew: [], holidays: [], rev: '第1版', author: '', created: today(), updated: today()
  };
}

export function newTask(init) {
  // nin：人員（人/日）　asd・aed：実績の開始・終了　prog：進捗率（0〜100）
  return { id: uid(), kubun: '', name: '', sd: '', st: '', ed: '', et: '', tanto: '', memo: '', nin: '', asd: '', aed: '', prog: '', ...init };
}

// 工程表に出す日の並び（作業と入場人数の、いちばん早い日〜遅い日）
// 工程に使える日付か（打ちかけの「0002-12-26」などを外す）
export function validDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d >= '1990-01-01' && d <= '2100-12-31'; }

function allDates(s) {
  const ds = [];
  // 実績の日付は、1日刻み（ガントチャート）のときだけ日の並びに入れる
  for (const t of s.tasks) for (const k of s.unit === 'day' ? ['sd', 'ed', 'asd', 'aed'] : ['sd', 'ed']) if (validDate(t[k])) ds.push(t[k]);
  for (const c of s.crew || []) if (validDate(c.date) && ['people', 'cars', 'memo', 'weather'].some(k => c[k] || c[k] === 0)) ds.push(c.date);   // 日付だけの空の行は、数えない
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
    if (s.unit === 'day' && validDate(t.asd) && validDate(t.aed) && t.aed < t.asd) w.push(`${who}：実績の終了日が開始日より前です（実績の棒が出ません）`);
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
// 登録した休工日で、前の日から続いているだけの作業（その日は動かない）
export const restOn = (s, t, iso) => t.sd < iso && (s.holidays || []).some(h => h.date === iso);

export function tasksOnDate(s, iso) {
  return s.tasks.filter(t => t.sd && t.sd <= iso && (t.ed || t.sd) >= iso)
    .sort((a, b) => (a.sd + (a.st || '')).localeCompare(b.sd + (b.st || '')));
}

// 日付順に並べ替える（開始日 → 開始時刻 → 終了日 → 終了時刻。日付の無い作業は最後、同じなら今の順のまま）。並びが変わったら true
export function sortTasks(s) {
  const key = t => (validDate(t.sd) ? [t.sd, t.st || '', validDate(t.ed) ? t.ed : t.sd, t.et || ''].join(' ') : '~');
  const old = [...s.tasks];
  s.tasks.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
  return s.tasks.some((t, i) => t !== old[i]);
}

// 棒を days 日だけ動かしたときの、予定の日付。mode：'move' 全体／'from' 始まり／'to' 終わり
export function dragDates(t, mode, days) {
  const ed = validDate(t.ed) ? t.ed : t.sd, on = d => addDays(d, days);
  if (mode === 'from') return { sd: on(t.sd) > ed ? ed : on(t.sd), ed };
  if (mode === 'to') return { sd: t.sd, ed: on(ed) < t.sd ? t.sd : on(ed) };
  return { sd: on(t.sd), ed: validDate(t.ed) ? on(t.ed) : t.ed };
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
// 　'new'（照合して、いまの表に無い作業だけを、並びの所に足す。いまの作業は変えない）
export function importTasks(s, records, mode) {
  const tasks = readTasks(s, records);
  s.updated = today();
  if (mode === 'replace') { s.tasks = tasks; return tasks.length; }
  if (mode !== 'new') { s.tasks.push(...tasks); return tasks.length; }
  const r = splitRows(s.tasks, tasks, taskSame), mate = new Map(r.pairs.map(x => [x.row, x.cur]));
  let at = -1;                                                         // 前の行の作業の次に入れる（前の行が無ければ、最後）
  for (const t of tasks) if (mate.has(t)) at = s.tasks.indexOf(mate.get(t)); else { at = at < 0 ? s.tasks.length : at + 1; s.tasks.splice(at, 0, t); }
  return r.fresh.length;
}
// 照合の結果（画面に出す文）：{ fresh: [無い作業], diff: [あるが、日付などが違う作業], same: 同じ作業の数 }
export function compareTasks(s, records) {
  const r = splitRows(s.tasks, readTasks(s, records), taskSame);
  return { fresh: r.fresh.map(taskText), diff: r.diff.map(({ row, cur }) => `${row.name}（いま ${spanText(cur)}／取り込む表 ${spanText(row)}）`), same: r.same };
}
function readTasks(s, records) {
  // 年のない日付（12/28）は、前の行の開始日（最初は、いまの作業か今日）にいちばん近い年にする
  let ref = s.tasks.find(t => validDate(t.sd))?.sd || today();
  const baseYear = +ref.slice(0, 4);
  const hasKubunCol = records.some(r => String(r.kubun ?? '').trim() !== '');
  const anyDate = records.some(r => parseDateCell(r.sd, baseYear));
  const twoRows = records.some(r => /^[予実]/.test(String(r.yj ?? '').trim()));
  const progMode = progressMode(records.map(r => r.prog));
  const tasks = [];
  let kubun = '';
  let prev = null; // 直前の「予定」の行の作業（次の「実績」の行を、この作業に付ける）
  for (const r of records) {
    const name = String(r.name ?? '').trim();
    const solo = String(r._solo ?? '').trim();
    // 予定・実績の2段の表の「予定」の行は、作業の行（「備考…」で始まる作業で止めない・日付のない作業を区分の見出しにしない）
    const planRow = twoRows && /^予/.test(String(r.yj ?? '').trim());
    if (!planRow && /^[＜<【\[]?備考/.test(name || solo)) break;
    // 予定・実績の2段の工程表：表の下の、人員の行で終わる。注記（※…）・天候・凡例の行は、作業にも区分にもしない
    const lead = String(r.no ?? '').trim() || solo;
    if (/^(予定人員|実績人員)/.test(lead)) break;
    if (!name && /^(天候|凡例|入力(する欄)?[：:]|※)/.test(lead)) continue;
    // 実績の行（作業内容が空、または上の予定の行と同じ）は、上の作業の実績にする
    if (/^実/.test(String(r.yj ?? '').trim()) && (!name || (prev && name === prev.name))) {
      if (prev) { prev.asd = parseDateNear(r.sd, prev.sd || ref); prev.aed = endNear(r.ed, prev.asd || prev.sd || ref); }
      prev = null;
      continue;
    }
    prev = null;
    const sd = parseDateNear(r.sd, ref);
    let ed = endNear(r.ed, sd || ref);
    if (sd) ref = sd;
    const st = parseTimeCell(r.st) || (sd ? parseTimeCell(dateTimeOnly(r.sd)) : parseTimeCell(r.sd));
    const et = parseTimeCell(r.et) || (ed ? parseTimeCell(dateTimeOnly(r.ed)) : parseTimeCell(r.ed));
    // 区分の見出し：作業内容だけの行、または1つのセルだけの行（見出しが別の列に入っている表）
    if (!name && !(planRow && sd)) { if (solo && !hasKubunCol && anyDate && !/^\d{4}-\d{2}-\d{2}|^[日月火水木金土]$|^\d+月$/.test(solo)) kubun = solo; continue; }
    if (!sd && !hasKubunCol && anyDate && !planRow && ['sd', 'ed', 'st', 'et', 'tanto', 'nin', 'prog', 'memo'].every(k => String(r[k] ?? '').trim() === '')) { kubun = name; continue; }
    if (!ed && sd) ed = sd;
    // 区分の列が縦に結合されている表は、2行め以降が空になるので、上の行の区分を引き継ぐ
    // （予定・実績の2段の表は、行ごとに区分を持つので引き継がない。空の区分を、上の「検査・立会」などに変えないため）
    if (hasKubunCol) kubun = String(r.kubun ?? '').trim() || (twoRows ? '' : kubun);
    prev = newTask({ kubun, name, sd, st, ed, et, tanto: String(r.tanto ?? '').trim(), memo: String(r.memo ?? '').trim(), nin: readNumber(r.nin), prog: readProgress(r.prog, progMode) });
    tasks.push(prev);
  }
  return tasks;
}

// 日付だけのセル（時刻が 0:00）から時刻を読まないようにする
function dateTimeOnly(v) {
  if (v instanceof Date) return v.getHours() || v.getMinutes() ? v : '';
  if (typeof v === 'number') return v - Math.floor(v) > 0 ? v : '';
  const s = String(v ?? '');
  return /\d{1,2}:\d{2}|\d時/.test(s) ? s : '';
}

// ── 予定・実績のガントチャート（1日刻みの工程表） ──
// 基準日（その日の時点で、進み具合を見る日）：いつも今日。画面で別の日を選んだときは、見るあいだだけ覚える（現場のデータには入れない）
let picked = new WeakMap();
export function setBase(s, day) { if (validDate(day) && day !== today()) picked.set(s, day); else picked.delete(s); }
export function resetBase() { picked = new WeakMap(); }
export const pickedBase = s => picked.get(s) || '';
export function baseDate(s) { return pickedBase(s) || today(); }

// 検査・立会は、棒ではなく ◆ で出す。人員・進捗の計算にも入れる（日数ぶん）
export function isMilestone(t) { return /検査|立会/.test(t.kubun || ''); }

// 予定の日数（開始〜終了。両方の日を数える）。日付が無ければ 0
export function planDays(t) {
  if (!validDate(t.sd)) return 0;
  const n = dayDiff(t.sd, validDate(t.ed) ? t.ed : t.sd) + 1;
  return n > 0 ? n : 0;
}
const progOf = t => Math.min(1, Math.max(0, (Number.isFinite(+t.prog) ? +t.prog : 0) / 100));
// 基準日の時点で、予定ではどこまで進んでいるはずか（0〜1）
function planRatio(t, base) {
  const n = planDays(t);
  return n ? Math.min(1, Math.max(0, (dayDiff(t.sd, base) + 1) / n)) : 0;
}

// 状態：完了（進捗 100%）／未着手（実績の開始が無く、基準日が予定の開始より前）／
//       遅延（基準日が予定の終了を過ぎた、または予定より 20 ポイントを超えて遅れている）／進行中
export function taskStatus(t, base) {
  if (!String(t.name || '').trim() || !planDays(t)) return '';
  if (progOf(t) >= 1) return '完了';
  if (!validDate(t.asd) && base < t.sd) return '未着手';
  const ed = validDate(t.ed) ? t.ed : t.sd;
  // 「20 ポイントを超えて」遅れたら遅延（ちょうど 20 は遅延にしない。0.8-0.6 が 0.2000…07 になる誤差をまるめる）
  if (base > ed || Math.round((planRatio(t, base) - progOf(t)) * 1e9) / 1e9 > 0.2) return '遅延';
  return '進行中';
}

// 実績の棒の範囲。終了が空なら、基準日まで。出せなければ null
export function actualRange(t, base) {
  if (!validDate(t.asd)) return null;
  const to = validDate(t.aed) ? t.aed : base;
  return to >= t.asd ? { from: t.asd, to } : null;
}

// 進捗率だけが入っていて、実績の日付が無い作業（実績の棒が出ない）
export const noActual = t => progOf(t) > 0 && !validDate(t.asd) && planDays(t) > 0 && !!String(t.name || '').trim();
// そのうち、予定の日付で埋められるもの：[{ t, asd, aed }]（書き換えはしない）。終わりは 100% のときだけで、今日より先にはしない。まだ始まる日になっていない作業は、除く
export function actualFromPlan(s, day = today()) {
  return s.tasks.filter(t => noActual(t) && t.sd <= day).map(t => { const ed = validDate(t.ed) ? t.ed : t.sd; return { t, asd: t.sd, aed: progOf(t) >= 1 ? (ed < day ? ed : day) : '' }; });
}
// 予定の日付を、実績に入れる。byPlan：予定から入れた印（あとから日報で進捗率を入れたら、日報の日付に直す。link.js）
export function fillActual(list) { for (const { t, asd, aed } of list) Object.assign(t, { asd, aed, byPlan: { asd, aed } }); }

// その日の種類：'off'（日曜・祝日・休工日）、'sat'（土曜）、''（平日）
export function dayKind(s, d) {
  const w = parseYmd(d)?.getDay();
  if (w === 0 || holidayName(d) || (s.holidays || []).some(h => h.date === d)) return 'off';
  return w === 6 ? 'sat' : '';
}
export function dayName(s, d) { return (s.holidays || []).find(h => h.date === d)?.name || holidayName(d); }

// その日の予定人員（検査・立会を除く作業の、人員の合計）
export function planPeople(s, d) {
  let n = 0;
  for (const t of s.tasks) {
    if (isMilestone(t) || !validDate(t.sd)) continue;
    const ed = validDate(t.ed) ? t.ed : t.sd;
    if (t.sd <= d && d <= ed && Number.isFinite(+t.nin)) n += +t.nin;
  }
  return Math.round(n * 100) / 100;
}

// 工期・経過日数・残日数・進捗・遅延工程・次の検査（工期は現場情報。無ければ工程の最初〜最後）
export function scheduleKpi(site, s, base = baseDate(s)) {
  // 工期は、現場情報の工期と、工程の予定（開始〜終了）の両方が入る範囲
  const i = site?.info || {};
  const ds = [];
  for (const t of s.tasks) { if (validDate(t.sd)) ds.push(t.sd, validDate(t.ed) && t.ed >= t.sd ? t.ed : t.sd); }
  if (validDate(i.from)) ds.push(i.from);
  if (validDate(i.to)) ds.push(i.to);
  ds.sort();
  const from = ds[0] || '', to = ds[ds.length - 1] || '';
  const k = { base, from, to, total: 0, elapsed: 0, remain: 0, plan: 0, actual: 0, diff: 0, late: 0, next: null };
  if (from && to) {
    k.total = Math.max(0, dayDiff(from, to) + 1);
    k.elapsed = Math.max(0, dayDiff(from, base < to ? base : to) + 1);
    k.remain = Math.min(k.total, Math.max(0, dayDiff(base, to)));
  }
  let sumN = 0, sumL = 0, sumM = 0;
  for (const t of s.tasks) {
    const n = planDays(t);
    if (!n || !String(t.name || '').trim()) continue;
    sumN += n; sumL += n * planRatio(t, base); sumM += n * progOf(t);
    if (taskStatus(t, base) === '遅延') k.late++;
    if (isMilestone(t) && t.sd >= base && (!k.next || t.sd < k.next.date)) k.next = { date: t.sd, name: t.name };
  }
  if (sumN) { k.plan = sumL / sumN; k.actual = sumM / sumN; k.diff = k.actual - k.plan; }
  return k;
}

// 人員などの数：数、または「2人」「３名」のような文字。「2〜3」のような幅は読まない
function readNumber(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : '';
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:人|名)?\s*$/.exec(String(v).normalize('NFKC'));
  return m ? +m[1] : '';
}
// 進捗率の列の書き方を、列の値から見分ける（% の付かない数だけを見る）。
//   'pct'：30・50 のような数がある → 数は % の値そのもの（1 は 1%）
//   'ratio'：0.3・0.5 のような小数だけ → 割合（1 は 100%）
//   ''：どちらとも言えない（0 と 1 だけ・数が無い）
export function progressMode(values) {
  const ns = (values || []).map(v => {
    if (typeof v === 'number') return v;
    const t = String(v ?? '').normalize('NFKC').trim();
    return /^\d+(?:\.\d+)?$/.test(t) ? +t : NaN;
  }).filter(n => !Number.isNaN(n));
  return ns.some(n => n > 1) ? 'pct' : ns.some(n => n > 0 && n < 1) ? 'ratio' : '';
}
// 進捗率：数（60・0.6）、文字（60%）を、0〜100 の整数にする。読めなければ ''。mode は progressMode の結果
//   % の付いた文字（Excel の % の書式のセルも、読むときにこの形になる）は、その値のまま。
//   数は、'pct' ならその値のまま、それ以外は 1 以下を割合として読む。
//   % のない文字は、'pct' ならその値のまま、'ratio' なら 1 以下を割合、どちらでもなければ 1 以下の小数（0.6）だけを割合として読む。
export function readProgress(v, mode = '') {
  if (v === '' || v == null) return '';
  const fit = n => Math.round(Math.min(100, Math.max(0, n)));
  if (typeof v === 'number') return fit(mode !== 'pct' && v <= 1 ? v * 100 : v);
  const m = /(\d+(?:\.\d+)?)\s*(%?)/.exec(String(v).normalize('NFKC'));
  if (!m) return '';
  const n = +m[1];
  if (m[2] || mode === 'pct') return fit(n);
  return fit(n <= 1 && (mode === 'ratio' || m[1].includes('.')) ? n * 100 : n);
}

const nk = v => String(v ?? '').normalize('NFKC').replace(/[\s　]/g, '');
// 予定・実績の2段の工程表（施工管理工程表）から、作業の表のほかの中身を読む：
// 日ごとの実績人員・天候、会社休日（別シート）、工事の項目（工事件名・工事場所・発注者・工期）
export function readGanttExtras(sheets, si, headIdx) {
  const rows = sheets[si]?.rows || [], head = rows[headIdx] || [];
  const out = { isGantt: head.some(c => /^予[\/・]?実$|^予定[\/・]実績$/.test(nk(c))), crew: [], holidays: [], info: {}, sched: {} };
  if (!out.isGantt) return out;
  // 日付の行（見出しの下の数行のうち、左の項目の列より右に、日付が並ぶ行。1日だけの工程もある）
  let fix = 0;
  head.forEach((c, n) => { if (/^(No|区分|作業内容|協力会社.*|担当.*|人員.*|予[\/・]?実|予定[\/・]実績|開始.*|終了.*|日数|進捗率?|状態|備考)$/i.test(nk(c))) fix = n; });
  let dates = null;
  for (let r = headIdx + 1; r <= headIdx + 3 && r < rows.length && !dates; r++) {
    const ds = (rows[r] || []).map((c, n) => (n > fix && typeof c === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c) ? c.slice(0, 10) : ''));
    if (ds.some(Boolean)) dates = ds;
  }
  if (dates) {
    const first = r => nk((r || []).find(c => String(c ?? '').trim() !== ''));
    const people = rows.slice(headIdx + 1).find(r => first(r).startsWith('実績人員')) || [];
    const weather = rows.slice(headIdx + 1).find(r => first(r).startsWith('天候')) || [];
    dates.forEach((d, c) => {
      if (!d) return;
      const p = people[c], w = String(weather[c] ?? '').trim();
      const has = p !== '' && p != null;
      if (has || w) out.crew.push({ date: d, people: !has ? '' : Number.isFinite(+p) ? +p : String(p).trim(), weather: w });
    });
  }
  // 会社休日・現場の休工日（種別が「祝日」の行は、計算で出すので入れない。祝日と同じ日の休工日は残す）
  for (const sh of sheets) {
    if (!/休日|祝日|休工/.test(sh.name)) continue;
    for (const r of sh.rows) {
      const d = typeof r[0] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r[0]) ? r[0].slice(0, 10) : '';
      const kind = nk(r[2]);
      if (!d || /祝日/.test(kind) || (!kind && holidayName(d))) continue;
      if (!out.holidays.some(h => h.date === d)) out.holidays.push({ date: d, name: String(r[1] ?? '').trim() });
    }
  }
  // 工事の項目（見出しの右で、最初に値のあるセル）
  const LABELS = { 工事件名: 'koji', 工事名: 'koji', 工事場所: 'jusho', 発注者: 'kyaku', 施工者: 'sekosha', 工期: 'from' };
  const SLABELS = { 作成日: 'created', 改訂: 'rev', 作成者: 'author' }; // 工程表ごとの項目
  const isLabel = v => !!LABELS[nk(v)] || !!SLABELS[nk(v)] || /^基準日$/.test(nk(v));
  for (const row of rows.slice(0, headIdx)) {
    for (let c = 0; c < row.length; c++) {
      const sk = SLABELS[nk(row[c])];
      if (sk && !(sk in out.sched)) {
        for (let j = c + 1; j < row.length && j <= c + 12 && !isLabel(row[j]); j++) {
          if (String(row[j] ?? '').trim() === '') continue;
          const v = sk === 'created' ? parseDateCell(row[j]) : String(row[j]).trim();
          if (v) out.sched[sk] = v;
          break;
        }
      }
      const k = LABELS[nk(row[c])];
      if (!k || k in out.info) continue;
      const vals = [];
      for (let j = c + 1; j < row.length && j <= c + 6 && !LABELS[nk(row[j])] && !/^(基準日|作成日|改訂|作成者)$/.test(nk(row[j])); j++) if (String(row[j] ?? '').trim() !== '') vals.push(row[j]);
      if (!vals.length) continue;
      if (k === 'from') {
        const ds = vals.map(v => parseDateCell(v)).filter(Boolean);
        if (ds[0]) out.info.from = ds[0];
        if (ds[1]) out.info.to = ds[1];
      } else if (k === 'sekosha' && String(vals[0]).trim() === sekoshaOf()) continue; // 標準の社名は、空のまま（空なら、この社名で出る）
      else out.info[k] = String(vals[0]).trim().replace(/[\s　]*(様|御中)$/, '');
    }
  }
  return out;
}

// 読んだ中身を工程表に入れる：1日刻みにする。人員・天候は日付で合わせる。現場情報は、空の欄だけ埋める
// 「置き換える」で取り込んだときは、前の人員・天候・休工日も入れ替える（古い日付が残って、表が間延びしないように）
export function applyGanttExtras(site, s, x, mode = 'add') {
  if (!x?.isGantt) return;
  s.unit = 'day';
  if (mode === 'replace') { s.crew = []; s.holidays = []; }
  s.crew = s.crew || []; s.holidays = s.holidays || [];
  for (const c of x.crew) {
    const have = s.crew.find(e => e.date === c.date);
    if (have && mode === 'new') { if (have.people === '' || have.people == null) have.people = c.people; have.weather = have.weather || c.weather || ''; }
    else if (have) { have.people = c.people === '' ? have.people : c.people; have.weather = c.weather || have.weather || ''; }
    else s.crew.push({ date: c.date, people: c.people, cars: '', memo: '', weather: c.weather });
  }
  s.crew.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const h of x.holidays) if (!s.holidays.some(e => e.date === h.date)) s.holidays.push({ ...h });
  s.holidays.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const [k, v] of Object.entries(x.info)) if (site?.info && !String(site.info[k] || '').trim()) site.info[k] = v;
  // 改訂・作成者・作成日：置き換えのときは読んだ値に、追加のときは空の欄だけ
  const sc = x.sched || {};
  for (const k of ['rev', 'author']) if (sc[k] && (mode === 'replace' || !String(s[k] || '').trim())) s[k] = sc[k];
  if (mode === 'replace' && validDate(sc.created)) s.created = sc.created;
  s.updated = today();
}

// 日別の車両台数・備考（ガントチャートの帳票では、表の下に1行で出す）
export function crewNote(s) {
  const xs = (s.crew || []).filter(c => validDate(c.date) && (String(c.cars ?? '').trim() || String(c.memo ?? '').trim()))
    .map(c => `${+c.date.slice(5, 7)}/${+c.date.slice(8, 10)}${String(c.cars ?? '').trim() ? ` 車両 ${String(c.cars).trim()} 台` : ''}${String(c.memo ?? '').trim() ? ` ${String(c.memo).trim()}` : ''}`);
  return xs.length ? `車両・備考：${xs.join('、')}` : '';
}
