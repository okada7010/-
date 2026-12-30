import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtDate, addDays, dayDiff, esc, toMin, today, clone } from '../src/core/util.js';
import { normalizeSite, newSite, siteLabel, INFO_FIELDS } from '../src/core/model.js';
import { parseCSV, toCSV, guessMapping, findHeaderRow, mapRows, parseDateCell, parseTimeCell, labelPairs } from '../src/core/table.js';
import { newSchedule, newTask, scheduleDays, barRange, scheduleWarnings, tasksOnDate, scheduleFileName, importTasks, TASK_TARGETS, kubunList } from '../src/core/schedule.js';
import { colName } from '../src/core/gantt_xlsx.js';
import { newDaily, newWorker, workerHours, dailyTotals, monthlyReport, draftFromSchedule, nextFromSchedule, addLines, dailyDaysOf, nearestDaily } from '../src/core/daily.js';
import { newTodo, isOverdue, filterTodos, importTodos, readStatus, todoStats, TODO_TARGETS } from '../src/core/todo.js';
import { newDoc, autoDocNo, revUp, allRevs, newIssue, fileIdsOf, exportName } from '../src/core/docs.js';
import { TEMPLATES, newBody, shijiRows } from '../src/core/templates.js';
import * as R0 from '../src/core/report.js';
// 帳票の HTML は、折り返しの囲み（<nobr>）を外してから確かめる（文字の並び・表の形のテスト）。囲みそのものは、R0 で確かめる
const plain = h => h.replace(/<\/?nobr>/g, '');
const R = new Proxy(R0, { get: (t, k) => (typeof t[k] === 'function' && /Html$/.test(k) ? (...a) => plain(t[k](...a)) : t[k]) });
import { fixtureSite } from './fixture_site.mjs'; // 中身の決まった現場（サンプルを入れ替えても、数字が変わらない）
const hourOf = site => site.schedules.find(x => x.unit === 'hour'); // サンプルの、時間刻みの工程表
import * as X from '../src/core/xlsx.js';
import * as L from '../src/core/link.js';
import { packSite, unpackSite, zipFiles } from '../src/core/archive.js';
import { sampleSite } from '../src/core/sample.js';

test('util：日付', () => {
  assert.equal(fmtDate('2026-12-25'), '2026年12月25日');
  assert.equal(fmtDate(''), '');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dayDiff('2026-12-26', '2026-12-28'), 2);
  assert.equal(esc('<a&b>'), '&lt;a&amp;b&gt;');
  assert.ok(Number.isNaN(toMin('')));
});

test('model：足りない項目を補う', () => {
  const s = normalizeSite({ info: { kyaku: 'A社' }, schedules: [{ tasks: null }] });
  for (const k of ['schedules', 'daily', 'todos', 'docs', 'issues']) assert.ok(Array.isArray(s[k]));
  assert.equal(typeof s.monthly, 'object');
  assert.equal(s.info.koji, '');
  assert.deepEqual(s.schedules[0].tasks, []);
  assert.equal(s.schedules[0].hourFrom, 9);
  assert.equal(siteLabel(newSite()), '（名称未入力の現場）');
  assert.ok(s.id);
});

test('table：CSV', () => {
  const rows = parseCSV('\uFEFFa,b\r\n"x,1","改\n行"\r\n"q""q",\r\n');
  assert.deepEqual(rows, [['a', 'b'], ['x,1', '改\n行'], ['q"q', '']]);
  assert.deepEqual(parseCSV(toCSV(rows)), rows);
  // 番号を文字として出した形（="0001"）と、タブ区切りの .csv も読む
  assert.deepEqual(parseCSV('番号,名前\r\n="0001",="見""本"\r\n=1+2,a="b"\r\n'), [['番号', '名前'], ['0001', '見"本'], ['=1+2', 'a=b']]);
  assert.deepEqual(parseCSV('番号\t名前\r\n0001\t"a,b\tc"\r\n'), [['番号', '名前'], ['0001', 'a,b\tc']]);
  assert.deepEqual(parseCSV('a\tb,c\r\n1,2\r\n'), [['a\tb', 'c'], ['1', '2']]);
});

test('table：日付・時刻のセル', () => {
  assert.equal(parseDateCell(new Date(2026, 11, 26)), '2026-12-26');
  assert.equal(parseDateCell(46382), '2026-12-26');
  assert.equal(parseDateCell('2026/12/26'), '2026-12-26');
  assert.equal(parseDateCell('２０２６年１２月２６日'), '2026-12-26');
  assert.equal(parseDateCell('12/26', 2026), '2026-12-26');
  assert.equal(parseDateCell('12月26日（土）', 2026), '2026-12-26');
  assert.equal(parseDateCell('2026-12-26T09:00'), '2026-12-26');
  assert.equal(parseDateCell('abc'), '');
  assert.equal(parseDateCell('9:00'), '');
  assert.equal(parseDateCell('2026/02/31'), '');
  assert.equal(parseDateCell('1899-12-30T09:00'), '');
  assert.equal(parseTimeCell(0.375), '09:00');
  assert.equal(parseTimeCell('9:00'), '09:00');
  assert.equal(parseTimeCell('9時'), '09:00');
  assert.equal(parseTimeCell('15時30分'), '15:30');
  assert.equal(parseTimeCell('2026-12-26T13:00'), '13:00');
  assert.equal(parseTimeCell('abc'), '');
});

test('table：見出しの行と列を当てる', () => {
  const rows = [['工程表'], ['御客様名称', 'A社'], [], ['作業内容', '開始', '終了', '担当者'], ['搬入', '12/26 9:00', '12/26 10:00', '山田'], ['', '', '', ''], ['試運転', '12/27', '', '']];
  const h = findHeaderRow(rows, TASK_TARGETS);
  assert.equal(h, 3);
  const m = guessMapping(rows[h], TASK_TARGETS);
  assert.equal(m.name, 0); assert.equal(m.sd, 1); assert.equal(m.ed, 2); assert.equal(m.tanto, 3); assert.equal(m.kubun, -1);
  assert.equal(mapRows(rows, h, m).length, 2);
});

test('table：見出しと値の対（現場カルテの形）', () => {
  const rows = [['現場カルテ', '', ''], ['案件No', 'E26-001', '', '調査者', '', '調査 一郎'], ['客先名称', '', 'A社'], ['住所'], ['東京都○○']];
  const p = labelPairs(rows, INFO_FIELDS);
  assert.equal(p.ankenNo, 'E26-001'); assert.equal(p.kyaku, 'A社'); assert.equal(p.tanto, '調査 一郎'); assert.equal(p.jusho, '東京都○○');
});

test('工程表：棒の位置', () => {
  const s = newSchedule('工程表', 'hour');
  s.tasks.push(newTask({ name: 'a', sd: '2026-12-26', st: '09:00', ed: '2026-12-26', et: '12:00' }));
  s.tasks.push(newTask({ name: 'b', sd: '2026-12-27', st: '13:00', ed: '2026-12-27', et: '18:00' }));
  const days = scheduleDays(s);
  assert.deepEqual(days, ['2026-12-26', '2026-12-27']);
  assert.deepEqual(barRange(s, s.tasks[0], days), { from: 0, to: 3 });
  assert.deepEqual(barRange(s, s.tasks[1], days), { from: 13, to: 18 });
  const over = newTask({ name: 'c', sd: '2026-12-26', st: '15:00', ed: '2026-12-27', et: '12:00' });
  assert.deepEqual(barRange(s, over, days), { from: 6, to: 12 });
  const early = newTask({ name: 'd', sd: '2026-12-26', st: '08:00', ed: '2026-12-26', et: '20:00' });
  assert.deepEqual(barRange(s, early, days), { from: 0, to: 9 });
  const bad = newTask({ name: 'e', sd: '2026-12-27', ed: '2026-12-26' });
  assert.equal(barRange(s, bad, days), null);
  s.tasks.push(bad, early, newTask({ name: '', sd: '' }));
  const w = scheduleWarnings(s);
  assert.ok(w.some(x => x.includes('終了日が開始日より前')));
  assert.ok(w.some(x => x.includes('時間帯')));
  assert.ok(w.some(x => x.includes('作業内容が空')));
  assert.deepEqual(scheduleDays(newSchedule()), []);
  assert.equal(barRange(s, s.tasks[0], []), null);
});

test('工程表：日刻み・その日の作業・ファイル名', () => {
  const s = newSchedule('全体工程', 'day');
  s.tasks.push(newTask({ kubun: '機械工事', name: 'レール交換', sd: '2026-12-26', ed: '2026-12-28' }));
  s.tasks.push(newTask({ kubun: '', name: '搬入', sd: '2026-12-26' }));
  const days = scheduleDays(s);
  assert.deepEqual(barRange(s, s.tasks[0], days), { from: 0, to: 3 });
  assert.deepEqual(barRange(s, s.tasks[1], days), { from: 0, to: 1 });
  assert.equal(tasksOnDate(s, '2026-12-27').length, 1);
  assert.deepEqual(kubunList(s), ['', '機械工事']);
  const site = newSite(); site.info.kyaku = 'A社'; site.info.koji = 'ワイヤ交換';
  assert.equal(scheduleFileName(site, s), '【工程表】A社_ワイヤ交換_工程表_20261226～28.xlsx');
  s.tasks.push(newTask({ name: 'x', sd: '2027-01-04' }));
  assert.equal(scheduleFileName(site, s), '【工程表】A社_ワイヤ交換_工程表_20261226～20270104.xlsx');
  assert.equal(scheduleFileName(site, newSchedule()), '【工程表】A社_ワイヤ交換_工程表.xlsx');
});

test('工程表：取り込み（区分の見出し行、追加と置き換え）', () => {
  const s = newSchedule();
  const recs = [{ name: '機械工事', sd: '', ed: '' }, { name: '搬入', sd: '2026/12/26 9:00', ed: '2026/12/26 10:00' }, { name: '電気・制御', sd: '', ed: '' }, { name: '試運転', sd: '12/27', st: '15:00', ed: '', et: '18:00' }, { name: '＜備考欄＞' }, { name: 'メモ', sd: '12/30' }];
  assert.equal(importTasks(s, recs, 'replace'), 2);
  assert.equal(s.tasks[0].kubun, '機械工事'); assert.equal(s.tasks[0].st, '09:00'); assert.equal(s.tasks[0].et, '10:00');
  assert.equal(s.tasks[1].kubun, '電気・制御'); assert.equal(s.tasks[1].sd, '2026-12-27'); assert.equal(s.tasks[1].ed, '2026-12-27'); assert.equal(s.tasks[1].et, '18:00');
  importTasks(s, [{ kubun: 'K', name: '追加', sd: '2026-12-28' }], 'add');
  assert.equal(s.tasks.length, 3); assert.equal(s.tasks[2].kubun, 'K');
  // 区分の見出しが、作業内容とは別の列に入っている表（No の列がある表）
  const rows = [['No', '作業内容', '開始日', '終了日'], ['機械工事', '', '', ''], [1, '搬入', '12/26', '12/26'], ['', '', '', ''], ['電気・制御', '', '', ''], [2, '試運転', '12/27', '12/27'], ['＜備考欄＞', '', '', ''], ['・メモ', '', '', '']];
  const m2 = guessMapping(rows[0], TASK_TARGETS);
  const s2 = newSchedule();
  assert.equal(importTasks(s2, mapRows(rows, 0, m2), 'replace'), 2);
  assert.deepEqual(s2.tasks.map(t => [t.kubun, t.name]), [['機械工事', '搬入'], ['電気・制御', '試運転']]);
});

test('日報：時間と集計、月報', () => {
  assert.equal(workerHours(newWorker()), 8);
  assert.equal(workerHours(newWorker({ from: '', to: '' })), 0);
  assert.equal(workerHours(newWorker({ from: '18:00', to: '18:00' })), 0);
  const a = sampleSite();
  const t = dailyTotals(a.daily[0]);
  assert.equal(t.people, 3); assert.equal(t.byCompany['株式会社APT'], 2); assert.equal(t.overtime, 1);
  const d2 = newDaily('2026-12-27'); d2.workers = [newWorker({ company: '株式会社APT', name: '現場 太郎', fare: 500 })]; a.daily.push(d2);
  const d3 = newDaily('2027-01-05'); d3.workers = [newWorker({ company: '株式会社APT', name: '現場 太郎' })]; a.daily.push(d3);
  const m = monthlyReport(a, '2026-12');
  assert.equal(m.workDays, 2); assert.equal(m.manDays, 4); assert.equal(m.byCompany['株式会社APT'], 3); assert.equal(m.rows.length, 2);
  assert.equal(m.byPerson.find(p => p.name === '現場 太郎').days, 2);
  assert.ok(draftFromSchedule(a, '2027-01-04').includes('本稼働立会'));
  assert.equal(monthlyReport(newSite(), '2026-12').workDays, 0);
});

test('TODO：番号、期限切れ、絞り込み、取り込み', () => {
  const s = newSite();
  s.todos.push(newTodo(s.todos, { content: 'a', due: '2026-12-01' }));
  s.todos.push(newTodo(s.todos, { content: 'b', due: '2026-12-01', status: '完了' }));
  assert.equal(s.todos[1].no, 2);
  assert.equal(isOverdue(s.todos[0], '2026-12-25'), true);
  assert.equal(isOverdue(s.todos[1], '2026-12-25'), false);
  assert.equal(filterTodos(s.todos, { status: 'open' }).length, 1);
  assert.equal(filterTodos(s.todos, { text: 'B' }).length, 1);
  assert.deepEqual(todoStats(s.todos, '2026-12-25'), { total: 2, done: 1, open: 1, overdue: 1 });
  assert.equal(readStatus('済'), '完了'); assert.equal(readStatus('未着手'), '未着手'); assert.equal(readStatus('対応中'), '対応中'); assert.equal(readStatus(''), '未着手'); assert.equal(readStatus('', true), '完了');
  const n = importTodos(s, [{ no: 1, content: '取込1', status: '完了', due: '2026/12/30' }, { no: '', content: '' }, { no: 9, content: '取込2', status: '保留' }], 'add');
  assert.equal(n, 2); assert.equal(s.todos.length, 4);
  assert.equal(new Set(s.todos.map(t => t.no)).size, 4);
  assert.equal(s.todos[2].due, '2026-12-30');
  importTodos(s, [{ content: 'だけ' }], 'replace');
  assert.equal(s.todos.length, 1); assert.equal(s.todos[0].no, 1);
  const m = guessMapping(['№', '日付', '場所', '分類', '起票者', '内容', '対応者', '期限', '対応状況', '状態', '完了日', '備考'], TODO_TARGETS);
  assert.ok(Object.values(m).every(i => i >= 0));
});

test('文書：番号、改訂、発行', () => {
  const s = newSite();
  const a = newDoc({ group: 'zumen', type: '図面', title: 'レイアウト図', file: { id: 'f1', name: 'layout.pdf', size: 3, mime: 'application/pdf' } });
  a.no = autoDocNo(s.docs, a.type); s.docs.push(a);
  const b = newDoc({ group: 'zumen', type: '図面', title: '詳細図' }); b.no = autoDocNo(s.docs, b.type); s.docs.push(b);
  const c = newDoc({ group: 'zumen', type: '仕様書', title: '仕様書' }); c.no = autoDocNo(s.docs, c.type); s.docs.push(c);
  assert.deepEqual([a.no, b.no, c.no], ['図-001', '図-002', '仕-001']);
  const y = newDoc({ group: 'shiryo', type: '施工要領書', tpl: 'youryou', body: { sousoku: '初版' } }); s.docs.push(y);
  revUp(y, { note: '手順を直した', by: '施工 花子', date: '2026-12-25' });
  y.cur.body.sousoku = '改訂版';
  assert.equal(y.cur.rev, 2); assert.equal(y.history[0].rev, 1); assert.equal(y.history[0].body.sousoku, '初版'); assert.equal(y.status, '改訂中');
  revUp(a, { note: '寸法を直した', file: { id: 'f2', name: 'layout_r2.pdf', size: 4, mime: 'application/pdf' } });
  assert.equal(allRevs(a).length, 2); assert.equal(a.history[0].file.id, 'f1'); assert.equal(a.cur.file.id, 'f2');
  assert.deepEqual(fileIdsOf(s).sort(), ['f1', 'f2']);
  assert.equal(exportName(a, a.cur), '図-001_レイアウト図_第2版.pdf');
  const i1 = newIssue(s, { date: '2026-12-25', to: 'A社', purpose: '承認用', docIds: [a.id, c.id, 'none'] });
  const i2 = newIssue(s, { docIds: [y.id] });
  assert.equal(i1.no, '発-001'); assert.equal(i2.no, '発-002'); assert.equal(i1.items.length, 2); assert.equal(i1.items[0].rev, 2);
  assert.equal(a.status, '発行済'); assert.equal(a.cur.issued, '2026-12-25'); assert.equal(b.status, '作成中');
});

test('施工資料の型：下書き', () => {
  const s = sampleSite();
  for (const k of Object.keys(TEMPLATES)) {
    const b = newBody(k, s, { date: '2026-12-27' });
    for (const f of TEMPLATES[k].fields) assert.ok(f.type === 'table' ? Array.isArray(b[f.k]) : typeof b[f.k] === 'string', `${k}.${f.k}`);
  }
  const y = newBody('youryou', s);
  assert.ok(y.gaiyo.includes('サンプル物流株式会社') && y.gaiyo.includes('走行レール・車輪・昇降装置交換工事') && y.gaiyo.includes('2026年12月26日'));
  const rows = shijiRows(s, s.schedules.find(x => x.unit === 'hour'), '2026-12-27');
  assert.deepEqual(rows.map(r => r.work), ['レール交換・芯出し', '従動側組み換え・復旧', '駆動側盤解線']);
  assert.equal(rows[2].time, '9:00〜12:00');
  assert.equal(newBody('shiji', s, { date: '2026-12-27' }).rows.length, 4);
  assert.throws(() => newBody('none', s));
});

test('帳票：空の現場でも出る・文字はエスケープされる', () => {
  const e = newSite(); e.info.kyaku = '<A&B>';
  const sc = newSchedule(); const d = newDaily('2026-12-26');
  const doc = newDoc({ group: 'shiryo', type: '施工要領書', tpl: 'youryou', body: newBody('youryou', e), title: 'T' });
  e.docs.push(doc);
  const iss = newIssue(e, { docIds: [doc.id], to: 'X<社>' });
  const all = [R.infoHtml(e), R.scheduleHtml(e, sc), R.dailyHtml(e, d, 'houkoku'), R.dailyHtml(e, d, 'al'), R.monthlyHtml(e, '2026-12'),
    R.todoHtml(e, e.todos), R.ledgerHtml(e, 'zumen'), R.ledgerHtml(e, 'shiryo'), R.issueHtml(e, iss), R.docHtml(e, doc)];
  for (const h of all) { assert.equal(typeof h, 'string'); assert.ok(!h.includes('<A&B>')); assert.ok(!h.includes('undefined'), h.slice(0, 200)); assert.ok(!h.includes('NaN')); }
  assert.ok(R.infoHtml(e).includes('&lt;A&amp;B&gt;'));
  assert.ok(R.issueHtml(e, iss).includes('X&lt;社&gt;'));
  const s = sampleSite();
  const g = R.scheduleHtml(s, hourOf(s));
  assert.ok(g.includes('1日目') && g.includes('機械工事') && g.includes('class="slot gbar"'));
  revUp(s.docs[0], { note: '直した', by: 'x' });
  const dh = R.docHtml(s, s.docs[0]);
  assert.ok(dh.includes('第2版') && dh.includes('改訂履歴') && dh.includes('直した'));
  hourOf(s).unit = 'day';
  assert.ok(R.scheduleHtml(s, s.schedules[1]).includes('2026年12月'));
});

test('Excel：工程表の往復、TODO の往復、空でも書ける', async () => {
  const s = sampleSite(), sc = hourOf(s);
  const sheets = await X.readWorkbook(await X.toBuffer(X.scheduleWorkbook(s, sc)));
  const rows = sheets[0].rows;
  const h = findHeaderRow(rows, TASK_TARGETS);
  const m = guessMapping(rows[h], TASK_TARGETS);
  const back = newSchedule();
  importTasks(back, mapRows(rows, h, m), 'replace');
  const pick = t => [t.kubun, t.name.replace(/（.*）$/, ''), t.sd, t.st, t.ed, t.et];
  assert.deepEqual(back.tasks.map(pick), sc.tasks.map(pick));

  const ts = await X.readWorkbook(await X.toBuffer(X.todoWorkbook(s)));
  const th = findHeaderRow(ts[0].rows, TODO_TARGETS);
  const e = newSite();
  importTodos(e, mapRows(ts[0].rows, th, guessMapping(ts[0].rows[th], TODO_TARGETS)), 'replace');
  assert.deepEqual(e.todos.map(t => [t.no, t.content, t.due, t.status, t.done]), s.todos.map(t => [t.no, t.content, t.due, t.status, t.done]));

  const info = await X.readWorkbook(await X.toBuffer(X.infoWorkbook(s)));
  const p = labelPairs(info[0].rows, INFO_FIELDS);
  assert.equal(p.kyaku, 'サンプル物流株式会社'); assert.equal(parseDateCell(p.from), '2026-12-26');

  const empty = newSite();
  for (const wb of [X.scheduleWorkbook(empty, newSchedule()), X.scheduleWorkbook(empty, newSchedule('x', 'day')), X.todoWorkbook(empty), X.infoWorkbook(empty), X.ledgerWorkbook(empty, 'zumen'),
    X.dailyWorkbook(empty, newDaily('')), X.monthlyWorkbook(empty, '2026-12'), X.dailyWorkbook(s, s.daily[0]), X.monthlyWorkbook(s, '2026-12'), X.ledgerWorkbook(s, 'shiryo')])
    assert.ok((await X.toBuffer(wb)).length > 1000);
  sc.unit = 'day';
  assert.ok((await X.toBuffer(X.scheduleWorkbook(s, sc))).length > 1000);
  await assert.rejects(() => X.readWorkbook(new Uint8Array([1, 2, 3])), /xlsx/);
});

test('現場ファイル：書き出して読み戻す', async () => {
  const s = sampleSite();
  const data = new Uint8Array([1, 2, 3, 250]);
  const buf = await packSite(s, [{ id: 'f1', name: '図面 A/1.pdf', data }]);
  const r = await unpackSite(buf);
  assert.deepEqual(r.site, JSON.parse(JSON.stringify(s)));
  assert.equal(r.files.length, 1); assert.equal(r.files[0].id, 'f1'); assert.deepEqual([...r.files[0].data], [...data]);
  await assert.rejects(() => unpackSite(new Uint8Array([9, 9, 9])), /現場ファイル/);
  await assert.rejects(async () => unpackSite(await zipFiles([{ folder: 'a', name: 'b.txt', data }])), /genba\.json/);
  const z = await zipFiles([{ folder: '図面', name: 'a.pdf', data }, { folder: '図面', name: 'a.pdf', data }]);
  assert.ok(z.length > 50);
});

// ── レビューで見つかった点 ──
test('取り込み：年のない日付が年をまたぐ', () => {
  const s = newSchedule();
  s.tasks.push(newTask({ name: '基準', sd: '2026-12-01' }));
  importTasks(s, [{ name: '年末年始の工事', sd: '12/28', ed: '1/5' }, { name: '年明けの作業', sd: '1/6', ed: '1/7' }], 'add');
  assert.deepEqual(s.tasks.slice(1).map(t => [t.sd, t.ed]), [['2026-12-28', '2027-01-05'], ['2027-01-06', '2027-01-07']]);
  const site = newSite();
  importTodos(site, [{ content: '年明けの期限', date: '12/20', due: '1/15' }], 'add', '2026-12-25');
  assert.equal(site.todos[0].due, '2027-01-15'); assert.equal(site.todos[0].date, '2026-12-20');
  const site2 = newSite();
  importTodos(site2, [{ content: '起票日なし', due: '1/15' }, { content: '先月の期限', due: '11/30' }], 'add', '2026-12-25');
  assert.deepEqual(site2.todos.map(t => t.due), ['2027-01-15', '2026-11-30']);
});

test('取り込み：縦に結合した区分は、下の行へ引き継ぐ', () => {
  const s = newSchedule();
  importTasks(s, [{ kubun: '機械工事', name: '搬入', sd: '2026-12-26' }, { kubun: '', name: '据付', sd: '2026-12-26' }, { kubun: '電気', name: '配線', sd: '2026-12-27' }], 'replace');
  assert.deepEqual(s.tasks.map(t => t.kubun), ['機械工事', '機械工事', '電気']);
});

test('取り込み：列の対応は、同じ名前の列を先に当てる', () => {
  const a = guessMapping(['No', '工程', '作業内容', '開始日', '終了日'], TASK_TARGETS);
  assert.equal(a.name, 2); assert.equal(a.sd, 3); assert.equal(a.ed, 4);
  const b = guessMapping(['件名', '内容', '対応内容', '期限'], TODO_TARGETS);
  assert.equal(b.content, 1); assert.equal(b.joukyo, 2); assert.equal(b.due, 3);
  const c = guessMapping(['日付', '開始', '終了', '作業内容'], TASK_TARGETS);
  assert.equal(c.name, 3);
  const s = newSchedule();
  importTasks(s, mapRows([['日付', '開始', '終了', '作業内容'], ['2026/12/26', '9:00', '10:00', '搬入']], 0, c), 'replace');
  assert.deepEqual(s.tasks.map(t => [t.name, t.sd, t.st, t.ed, t.et]), [['搬入', '2026-12-26', '09:00', '2026-12-26', '10:00']]);
});

test('現場情報：値が空の見出しで、下の行の別の見出しを値にしない', () => {
  const p = labelPairs([['客先名称', ''], ['建屋名', 'A棟'], ['備考', ''], ['設備の名称', '数量', '号機', '備考'], ['クレーン', '4', '1〜4', '対象は2号機']], INFO_FIELDS);
  assert.equal(p.kyaku, undefined); assert.equal(p.biko, undefined);
  assert.equal(labelPairs([['住所'], ['東京都○○']], INFO_FIELDS).jusho, '東京都○○');
});

test('時刻：午後・PM', () => {
  assert.equal(parseTimeCell('午後1時'), '13:00'); assert.equal(parseTimeCell('PM 1:30'), '13:30');
  assert.equal(parseTimeCell('午前9時'), '09:00'); assert.equal(parseTimeCell('午後12時'), '12:00'); assert.equal(parseTimeCell('13:00'), '13:00');
});

test('工程表：打ちかけの日付（年が 0002 など）は、日の並びに入れない', () => {
  const s = newSchedule('x', 'day');
  s.tasks.push(newTask({ name: 'a', sd: '2026-12-26', ed: '2026-12-28' }), newTask({ name: 'b', sd: '0002-12-26' }));
  assert.equal(scheduleDays(s).length, 3);
  s.crew.push({ date: '2029-01-01', people: 1, cars: 0, memo: '' });
  assert.ok(scheduleWarnings(s).some(w => w.includes('400')));
  assert.ok(scheduleWarnings(s).some(w => w.includes('日付が正しくありません')));
});

test('文書：版は整数にそろえ、帳票ではエスケープする', () => {
  const site = normalizeSite({ docs: [{ group: 'zumen', type: '図面', no: '図-001', title: 't', cur: { rev: '<img src=x onerror=1>' }, history: [{ rev: '2<b>' }] }], issues: [{ no: '発-001', items: [{ docId: 'x', rev: '<i>' }] }] });
  assert.equal(site.docs[0].cur.rev, 1); assert.equal(site.docs[0].history[0].rev, 2); assert.equal(site.issues[0].items[0].rev, 1);
  site.docs[0].cur.rev = '<img>';
  assert.ok(!R.ledgerHtml(site, 'zumen').includes('<img>'));
});

test('文書：文書を削除しても、発行の記録は残って見える', () => {
  const site = newSite();
  const d = newDoc({ group: 'zumen', type: '図面', title: 'a' }); site.docs.push(d);
  const x = newIssue(site, { docIds: [d.id], group: 'zumen' });
  assert.equal(x.group, 'zumen');
  site.docs = [];
  assert.ok(R.ledgerHtml(site, 'zumen').includes('発-001') || X.ledgerWorkbook(site, 'zumen').worksheets.length === 2);
  assert.equal(X.ledgerWorkbook(site, 'zumen').worksheets.length, 2);
  assert.equal(X.ledgerWorkbook(site, 'shiryo').worksheets.length, 1);
});

test('Excel：行の多い表は、1ページに縮めない（工程表だけ1ページ）', () => {
  const s = sampleSite();
  assert.equal(X.todoWorkbook(s).worksheets[0].pageSetup.fitToHeight, 0);
  assert.equal(X.scheduleWorkbook(s, s.schedules[0]).worksheets[0].pageSetup.fitToHeight, 1);
});

test('日報：日をまたぐ勤務（夜間工事）', () => {
  assert.equal(workerHours(newWorker({ from: '22:00', to: '06:00', rest: 1 })), 7);
});

test('日付：数のままの yyyymmdd、令和の書き方', () => {
  assert.equal(parseDateCell(20261226), '2026-12-26');
  assert.equal(parseDateCell('R8/12/26'), '2026-12-26');
  assert.equal(parseDateCell('令和8年12月26日'), '2026-12-26');
  assert.equal(parseDateCell('H30.4.1'), '');
  assert.equal(parseDateCell(46382), '2026-12-26');
});

// ── Ver1.2：施工管理工程表（予定・実績のガントチャート） ──
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

// Python（openpyxl）が作る Excel と同じく、コメントを xl/comments/comment1.xml に置いたファイルにする
async function openpyxlStyle(buf) {
  const zip = await JSZip.loadAsync(buf);
  const move = async (from, to) => { zip.file(to, await zip.file(from).async('uint8array')); zip.remove(from); };
  await move('xl/comments1.xml', 'xl/comments/comment1.xml');
  const rels = 'xl/worksheets/_rels/sheet1.xml.rels';
  zip.file(rels, (await zip.file(rels).async('string')).replace('../comments1.xml', '/xl/comments/comment1.xml'));
  const ct = '[Content_Types].xml';
  zip.file(ct, (await zip.file(ct).async('string')).replace('/xl/comments1.xml', '/xl/comments/comment1.xml'));
  return zip.generateAsync({ type: 'uint8array' });
}

test('Excel：コメントつきの、Python で作られたファイルも読める', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('工程');
  ws.getCell('A1').value = '作業内容'; ws.getCell('B1').value = '開始';
  ws.getCell('A2').value = '搬入'; ws.getCell('B2').value = new Date(Date.UTC(2026, 11, 26));
  ws.getCell('B1').note = '開始日を入れる';
  const buf = await openpyxlStyle(await wb.xlsx.writeBuffer());
  await assert.rejects(new ExcelJS.Workbook().xlsx.load(buf)); // 部品だけでは読めないことを確かめる
  const sheets = await X.readWorkbook(buf);
  assert.deepEqual(sheets[0].rows, [['作業内容', '開始'], ['搬入', '2026-12-26']]);
});

import { holidayName, holidaysOfYear } from '../src/core/holidays.js';
import * as S from '../src/core/schedule.js';

test('祝日：国民の祝日・振替休日・国民の休日', () => {
  const want = { '2026-01-01': '元日', '2026-01-12': '成人の日', '2026-03-20': '春分の日', '2026-05-06': '振替休日', '2026-07-20': '海の日', '2026-09-21': '敬老の日',
    '2026-09-22': '国民の休日', '2026-09-23': '秋分の日', '2026-10-12': 'スポーツの日', '2027-03-21': '春分の日', '2027-03-22': '振替休日', '2027-02-23': '天皇誕生日' };
  for (const [d, n] of Object.entries(want)) assert.equal(holidayName(d), n, d);
  assert.equal(holidayName('2026-12-25'), '');
  assert.equal(holidaysOfYear(2026).length, 18); assert.equal(holidaysOfYear(2027).length, 17);
});

// アップロードされた「施工管理工程表」と同じ内容（架空の現場）
function ganttSample() {
  const s = newSchedule('工程表', 'day');
  const T = (kubun, name, tanto, nin, sd, ed, prog, asd = '', aed = '') => s.tasks.push(newTask({ kubun, name, tanto, nin, sd, ed, prog, asd, aed }));
  T('準備工', '施工計画書・安全書類提出', 'APT 施工管理部', 1, '2026-12-01', '2026-12-04', 100, '2026-12-01', '2026-12-04');
  T('準備工', '現場調査・墨出し', 'APT 施工管理部', 2, '2026-12-07', '2026-12-09', 100, '2026-12-07', '2026-12-10');
  T('検査・立会', '着工前打合せ・KY', '発注者立会', 0, '2026-12-10', '2026-12-10', 100, '2026-12-10', '2026-12-10');
  T('準備工', '資材搬入・仮設養生', '協力会社A', 4, '2026-12-11', '2026-12-16', 100, '2026-12-14', '2026-12-18');
  T('撤去工', '既設コンベヤ撤去', '協力会社A', 6, '2026-12-14', '2026-12-22', 60, '2026-12-17', '');
  T('撤去工', '既設制御盤撤去', '協力会社B（電気）', 3, '2026-12-21', '2026-12-25', 0);
  T('据付工', '架台・レール据付', '協力会社A', 6, '2027-01-05', '2027-01-15', 0);
  T('据付工', 'スタッカークレーン据付', 'APT・協力会社A', 8, '2027-01-12', '2027-01-22', 0);
  T('電気工事', '幹線・動力配線', '協力会社B（電気）', 4, '2027-01-13', '2027-01-22', 0);
  T('電気工事', '制御盤据付・結線', '協力会社B（電気）', 3, '2027-01-20', '2027-01-27', 0);
  T('検査・立会', '中間検査', '発注者立会', 0, '2027-01-25', '2027-01-25', 0);
  T('試運転', '単体試運転・調整', 'APT 機械制御部', 3, '2027-01-28', '2027-02-03', 0);
  T('試運転', '総合試運転・WMS連動確認', 'APT システム部', 4, '2027-02-03', '2027-02-08', 0);
  T('片付け', '清掃・片付け・取説', '協力会社A', 3, '2027-02-08', '2027-02-11', 0);
  T('検査・立会', '竣工検査・引渡し', '発注者立会', 0, '2027-02-12', '2027-02-12', 0);
  S.setBase(s, '2026-12-25');
  s.holidays = [{ date: '2026-12-29', name: '年末年始休暇' }, { date: '2026-12-30', name: '年末年始休暇' }];
  s.crew = [{ date: '2026-12-01', people: 1, cars: '', memo: '', weather: '晴' }, { date: '2026-12-08', people: 2, cars: '', memo: '', weather: '雨' }];
  return s;
}
const ganttSite = () => { const site = newSite(); Object.assign(site.info, { kyaku: '○○物流株式会社', koji: 'B物流センター　自動倉庫更新工事', from: '2026-12-01', to: '2027-02-12' }); const s = ganttSample(); site.schedules.push(s); return { site, s }; };

test('ガント：状態（完了・遅延・進行中・未着手）は、基準日と進捗率で決まる', () => {
  const s = ganttSample();
  assert.deepEqual(s.tasks.map(t => S.taskStatus(t, '2026-12-25')), ['完了', '完了', '完了', '完了', '遅延', '遅延', ...Array(9).fill('未着手')]);
  assert.equal(S.taskStatus(newTask({ name: 'a', sd: '2026-12-20', ed: '2026-12-29', prog: 50, asd: '2026-12-20' }), '2026-12-25'), '進行中'); // 予定 60% に対して 50%
  assert.equal(S.taskStatus(newTask({ name: 'a', sd: '2026-12-20', ed: '2026-12-29', prog: 30, asd: '2026-12-20' }), '2026-12-25'), '遅延');   // 20 ポイントを超える遅れ
  assert.equal(S.taskStatus(newTask({ name: 'a' }), '2026-12-25'), '');
  assert.equal(S.baseDate({}), today());
});

test('ガント：工期・経過日数・残日数・予定進捗・実績進捗・遅延工程・次の検査', () => {
  const { site, s } = ganttSite();
  const k = S.scheduleKpi(site, s);
  assert.deepEqual([k.total, k.elapsed, k.remain, k.late], [74, 25, 49, 2]);
  assert.equal(Math.round(k.plan * 100), 32); assert.equal(Math.round(k.actual * 100), 22); assert.equal(Math.round(k.diff * 100), -10);
  assert.deepEqual(k.next, { date: '2027-01-25', name: '中間検査' });
});

test('ガント：予定人員は工程から数える。休みの日、実績の棒の範囲', () => {
  const s = ganttSample();
  assert.deepEqual(['2026-12-01', '2026-12-10', '2026-12-14', '2026-12-22', '2027-01-13'].map(d => S.planPeople(s, d)), [1, 0, 10, 9, 18]);
  assert.deepEqual(['2026-12-05', '2026-12-06', '2026-12-29', '2027-01-01', '2027-01-11', '2026-12-25'].map(d => S.dayKind(s, d)), ['sat', 'off', 'off', 'off', 'off', '']);
  assert.deepEqual(S.actualRange(s.tasks[3], '2026-12-25'), { from: '2026-12-14', to: '2026-12-18' });
  assert.deepEqual(S.actualRange(s.tasks[4], '2026-12-25'), { from: '2026-12-17', to: '2026-12-25' }); // 終了が空の実績は、基準日まで
  assert.equal(S.actualRange(s.tasks[5], '2026-12-25'), null);
  assert.equal(scheduleDays(s).length, 74);
});

// 「施工管理工程表」の形の表（予定・実績の2段）
const GANTT_ROWS = [
  ['施工管理工程表'],
  ['工事件名', '', 'B物流センター　自動倉庫更新工事', '', '', '発 注 者', '', '○○物流株式会社 様'],
  ['工事場所', '', '○○県○○市○○町 1-2-3', '', '', '施 工 者', '', '株式会社APT'],
  ['工　　期', '', '2026-12-01', '2027-02-12', '', '基 準 日', '', '2026-12-22'],
  [],
  ['No', '区分', '作業内容', '協力会社・担当', '人員\n(人/日)', '予/実', '開始', '終了', '日数', '進捗率', '状態', '', '', '', '12月', '', ''],
  ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '2026-12-01', '2026-12-02', '2026-12-03'],
  ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '火', '水', '木'],
  [1, '準備工', '施工計画書・安全書類提出', 'APT 施工管理部', 1, '予定', '2026-12-01', '2026-12-04', 4, 1, '完了', 4, 4, 4, '', '', ''],
  ['', '', '', '', '', '実績', '2026-12-01', '2026-12-04', 4, '', '', '', '', '', '', '', ''],
  [2, '撤去工', '既設コンベヤ撤去', '協力会社A', 6, '予定', '2026-12-14', '2026-12-22', 9, 0.6, '遅延', 9, 5.4, 9, '', '', ''],
  ['', '', '', '', '', '実績', '2026-12-17', '', 6, '', '', '', '', '', '', '', ''],
  [3, '検査・立会', '中間検査', '発注者立会', 0, '予定', '2027-01-25', '2027-01-25', 1, 0, '未着手', 0, 0, 1, '', '', ''],
  ['', '', '', '', '', '実績', '', '', '', '', '', '', '', '', '', '', ''],
  ['', '', '', '', '', '予定', '', '', '', '', '', 0, 0, 0, '', '', ''],
  ['', '', '', '', '', '実績', '', '', '', '', '', '', '', '', '', '', ''],
  ['予定人員（人）※工程から自動集計', '', '', '', '', '', '', '', '', '', '', '', '', '', 1, 1, 1],
  ['実績人員（人）※出面を入力', '', '', '', '', '', '', '', '', '', '', '', '', '', 1, '', 2],
  ['天候（晴・曇・雨・雪）', '', '', '', '', '', '', '', '', '', '', '', '', '', '晴', '', '曇'],
  [],
  ['凡例', '', '予定', '', '実績', '', '', '実績（遅延工程）'],
  ['入力：青字の欄'], ['入力する欄：工事概要・区分'],
];

test('取り込み：予定・実績の2段の工程表（人員・進捗率・実績）を読む', () => {
  const head = findHeaderRow(GANTT_ROWS, TASK_TARGETS), map = guessMapping(GANTT_ROWS[head], TASK_TARGETS);
  assert.equal(head, 5);
  assert.deepEqual([map.kubun, map.name, map.tanto, map.nin, map.yj, map.sd, map.ed, map.prog], [1, 2, 3, 4, 5, 6, 7, 9]);
  const s = newSchedule('x', 'day');
  assert.equal(importTasks(s, mapRows(GANTT_ROWS, head, map), 'replace'), 3);
  assert.deepEqual(s.tasks.map(t => [t.kubun, t.name, t.tanto, t.nin, t.sd, t.ed, t.prog, t.asd, t.aed]), [
    ['準備工', '施工計画書・安全書類提出', 'APT 施工管理部', 1, '2026-12-01', '2026-12-04', 100, '2026-12-01', '2026-12-04'],
    ['撤去工', '既設コンベヤ撤去', '協力会社A', 6, '2026-12-14', '2026-12-22', 60, '2026-12-17', ''],
    ['検査・立会', '中間検査', '発注者立会', 0, '2027-01-25', '2027-01-25', 0, '', '']]);
  assert.equal(S.readProgress('60%'), 60); assert.equal(S.readProgress(0.6), 60); assert.equal(S.readProgress(60), 60); assert.equal(S.readProgress(1), 100); assert.equal(S.readProgress(''), '');
});

test('取り込み：実績人員・天候、会社休日、工事の項目も読む', () => {
  const sheets = [{ name: '施工工程表', rows: GANTT_ROWS }, { name: '祝日・休日', rows: [['祝日・休日マスタ（休工日）'], [], [], ['日付', '名称', '種別'], ['2026-01-01', '元日', '祝日'], ['2026-12-29', '年末年始休暇', '会社休日'], ['2027-01-04', '現場休工', '']] }];
  const x = S.readGanttExtras(sheets, 0, 5);
  assert.deepEqual(x.crew, [{ date: '2026-12-01', people: 1, weather: '晴' }, { date: '2026-12-03', people: 2, weather: '曇' }]);
  assert.deepEqual(x.holidays, [{ date: '2026-12-29', name: '年末年始休暇' }, { date: '2027-01-04', name: '現場休工' }]); // 国民の祝日は計算で出すので入れない
  assert.deepEqual(x.info, { koji: 'B物流センター　自動倉庫更新工事', jusho: '○○県○○市○○町 1-2-3', kyaku: '○○物流株式会社', from: '2026-12-01', to: '2027-02-12' });
  assert.equal(x.isGantt, true);
  assert.equal(S.readGanttExtras([{ name: 'a', rows: [['作業内容', '開始日'], ['搬入', '2026-12-26']] }], 0, 0).isGantt, false);
  // 工程表に入れる。人員と天候は日付で合わせ、現場情報は空の欄だけ埋める
  const site = newSite(); site.info.kyaku = '既にある客先';
  const s = newSchedule('x', 'hour'); s.crew.push({ date: '2026-12-01', people: '', cars: 2, memo: 'm' });
  S.applyGanttExtras(site, s, x);
  assert.equal(s.unit, 'day');
  assert.deepEqual(s.crew, [{ date: '2026-12-01', people: 1, cars: 2, memo: 'm', weather: '晴' }, { date: '2026-12-03', people: 2, cars: '', memo: '', weather: '曇' }]);
  assert.equal(s.holidays.length, 2); assert.equal(site.info.kyaku, '既にある客先'); assert.equal(site.info.koji, 'B物流センター　自動倉庫更新工事'); assert.equal(site.info.to, '2027-02-12');
});

test('基準日：いつも今日。画面で選んだ日は、見るあいだだけ（保存されず、前の版で入れた日も使わない）', () => {
  const s = newSchedule('工程表', 'day'); assert.equal('base' in s, false); assert.equal(S.baseDate(s), today());
  S.setBase(s, '2026-12-25'); assert.equal(S.baseDate(s), '2026-12-25'); assert.doesNotMatch(JSON.stringify(s), /2026-12-25/); assert.equal(S.baseDate(clone(s)), today());
  S.resetBase(); assert.equal(S.baseDate(s), today());
  for (const v of ['', '0002-12-26', today()]) { S.setBase(s, '2026-12-25'); S.setBase(s, v); assert.equal(S.baseDate(s), today()); assert.equal(S.pickedBase(s), ''); }
  const old = normalizeSite({ schedules: [{ name: '前の版の工程表', unit: 'day', base: '2026-12-01' }] }).schedules[0]; assert.equal('base' in old, false); assert.equal(S.baseDate(old), today());
  assert.equal('base' in sampleSite().schedules[0], false);
});

test('ガント（帳票）：予定・実績の2段、遅延の色、◆、休みの日、基準日、人員・天候、進捗の数字', () => {
  const { site, s } = ganttSite();
  const g = R.ganttTable(s);
  const count = re => (g.match(re) || []).length;
  assert.equal(count(/class="slot[^"]* gplan/g), 4 + 3 + 6 + 9 + 5 + 11 + 11 + 10 + 8 + 7 + 6 + 4); // 予定の棒（検査・立会を除く日数の合計）
  assert.equal(count(/class="slot[^"]* gact"/g), 4 + 4 + 5);       // 実績の棒（完了した3つ。検査・立会を除く）
  assert.equal(count(/class="slot[^"]* gact glate"/g), 9);          // 遅延の工程の実績（12/17〜基準日 12/25）
  assert.equal(count(/◆/g), 3 + 1);                                 // 検査・立会 3 つ（予定）＋ 実績 1 つ
  assert.ok(g.includes('遅延') && g.includes('未着手') && g.includes('完了') && g.includes('60%'));
  assert.ok(/class="[^"]*gbase/.test(g) && /class="[^"]*goff/.test(g) && /class="[^"]*gsat/.test(g));
  assert.ok(g.includes('予定人員') && g.includes('実績人員') && g.includes('天候') && g.includes('>晴<') && g.includes('>雨<'));
  const h = R.scheduleHtml(site, s);
  for (const w of ['工期', '74日', '経過日数', '25日', '残日数', '49日', '予定進捗', '32%', '実績進捗', '22%', '-10%', '遅延工程', '2件', '中間検査', '年末年始休暇']) assert.ok(h.includes(w), w);
  s.tasks[0].name = '<b>x</b>'; s.crew[0].weather = '<i>'; s.holidays[0].name = '<u>';
  const h2 = R.scheduleHtml(site, s);
  assert.ok(!h2.includes('<b>x</b>') && !h2.includes('<i>') && !h2.includes('<u>'));
  // 時間刻みの工程表は、これまでどおり
  const hs = hourOf(sampleSite());
  assert.equal(hs.unit, 'hour'); assert.ok(R.ganttTable(hs).includes('gbar') && !R.ganttTable(hs).includes('gplan'));
});

test('ガント（Excel）：添付の様式（施工工程表）と同じ並び・数式・条件付き書式で出る。読み戻すと元に戻る', async () => {
  const { site, s } = ganttSite();
  const wb = X.scheduleWorkbook(site, s);
  assert.deepEqual(wb.worksheets.map(w => w.name), ['施工工程表', '祝日・休日']);
  const g = wb.worksheets[0], v = a => g.getCell(a).value, res = a => g.getCell(a).value?.result ?? ''; // 空の文字の結果は、値なしで持つ
  const iso = d => d.toISOString().slice(0, 10);
  // 用紙・固定・列（A〜K が項目、L〜N はかくれた計算の列、O から日付）
  assert.deepEqual([g.pageSetup.paperSize, g.pageSetup.orientation, g.pageSetup.fitToWidth, g.pageSetup.fitToHeight, g.pageSetup.printTitlesRow], [8, 'landscape', 1, 1, '9:11']);
  assert.deepEqual([g.views[0].xSplit, g.views[0].ySplit, g.views[0].showGridLines], [14, 11, false]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 91].map(c => g.getColumn(c).width), [5, 11.5, 28, 17, 8.5, 7, 9.5, 9.5, 6.5, 9, 10, 2.7, 2.7]);
  assert.deepEqual([12, 13, 14].map(c => g.getColumn(c).hidden), [true, true, true]);
  // 題・工事の項目・押印欄
  assert.equal(v('A1'), '施工管理工程表'); assert.equal(g.getCell('A1').font.name, 'Meiryo UI'); assert.equal(g.getCell('A1').font.size, 18);
  assert.equal(g.getCell('BZ1').master.address, 'A1');
  assert.deepEqual([v('CB1'), v('CF1'), v('CJ1')], ['承認', '確認', '作成']);
  assert.deepEqual([v('A2'), v('C2'), v('F2'), v('H2'), v('A3'), v('F3'), v('A4'), v('F4'), v('AK2'), v('AK3'), v('AK4')],
    ['工事件名', site.info.koji, '発 注 者', `${site.info.kyaku} 様`, '工事場所', '施 工 者', '工　　期', '基 準 日', '作成日', '改　訂', '作成者']);
  assert.deepEqual([iso(v('C4')), iso(v('D4')), iso(v('H4'))], ['2026-12-01', '2027-02-12', '2026-12-25']);
  assert.equal(g.getCell('C2').font.color.argb, 'FF000000'); // 字は黒（Ver1.31）
  // 進み具合の数字（数式。開いたときの値も入れておく）
  assert.deepEqual([v('A6'), v('P6'), v('AA6'), v('AL6'), v('AW6'), v('BH6'), v('BS6'), v('CD6')], ['次の検査・立会', '工期', '経過日数', '残日数', '予定進捗', '実績進捗', '差異（実績−予定）', '遅延工程']);
  assert.equal(v('P7').formula, 'IF(OR($C$4="",$D$4=""),"",$D$4-$C$4+1)'); assert.equal(g.getCell('P7').numFmt, '0"日"');
  assert.deepEqual([res('P7'), res('AA7'), res('AL7'), Math.round(res('AW7') * 100), Math.round(res('BH7') * 100), Math.round(res('BS7') * 100), res('CD7')], [74, 25, 49, 32, 22, -10, 2]);
  assert.equal(iso(res('A7')), '2027-01-25'); assert.equal(res('F7'), '中間検査');
  assert.equal(g.getCell('X7').master.address, 'P7'); assert.equal(g.getCell('P7').font.size, 20);
  // 見出し：月・日・曜日（工期の開始日からの数式）
  assert.deepEqual([v('A9'), v('B9'), v('C9'), v('D9'), v('E9'), v('F9'), v('G9'), v('H9'), v('I9'), v('J9'), v('K9')], ['No', '区分', '作業内容', '協力会社・担当', '人員\n(人/日)', '予/実', '開始', '終了', '日数', '進捗率', '状態']);
  assert.equal(g.getCell('A11').master.address, 'A9');
  assert.equal(v('O10').formula, '$C$4+0'); assert.equal(iso(res('O10')), '2026-12-01'); assert.equal(iso(res('CM10')), '2027-02-15');
  assert.deepEqual([res('O9'), res('P9'), res('O11'), res('AT9')], ['12月', '', '火', '1月']);
  // 作業：2行1組。枠は作業の数だけ（15 件 → 12〜41 行。空の枠は出さない）
  assert.deepEqual([res('A12'), v('B12'), v('C12'), v('D12'), v('E12'), v('F12'), v('F13'), iso(v('G12')), iso(v('H12')), res('I12'), v('J12'), res('K12')],
    [1, '準備工', '施工計画書・安全書類提出', 'APT 施工管理部', 1, '予定', '実績', '2026-12-01', '2026-12-04', 4, 1, '完了']);
  assert.equal(g.getCell('J12').numFmt, '0%'); assert.equal(g.getCell('G12').numFmt, 'm/d'); assert.equal(g.getCell('C13').master.address, 'C12');
  assert.match(v('K12').formula, /IF\(N\(J12\)>=1,"完了",IF\(AND\(G13="",\$H\$4<G12\),"未着手",IF\(OR\(\$H\$4>H12,ROUND\(L12\/N12-N\(J12\),9\)>0\.2\),"遅延","進行中"\)\)\)/);
  assert.deepEqual([res('K20'), res('K22'), res('K24'), iso(v('G21')), v('H21'), res('I21')], ['遅延', '遅延', '未着手', '2026-12-17', null, 9]);
  assert.deepEqual([res('X16'), res('X17'), res('W16'), res('L17'), res('L13')], ['◆', '◆', '', '◆', '']); // 12/10 の着工前打合せ（予定・実績）
  assert.deepEqual([v('F40'), v('F41'), res('A40')], ['予定', '実績', 15]); assert.ok(!v('F42') || !/^(予定|実績)$/.test(String(v('F42'))));
  // 人員・天候の行、凡例、注記
  assert.match(String(v('A42')), /^予定人員（人）/); assert.match(String(v('A43')), /^実績人員（人）/); assert.match(String(v('A44')), /^天候/);
  assert.match(v('O42').formula, /^SUMPRODUCT\(/); assert.deepEqual([res('O42'), res('AB42'), v('O43'), v('O44'), v('V43'), v('V44')], [1, 10, 1, '晴', 2, '雨']);
  assert.equal(v('A46'), '凡例'); assert.equal(g.getCell('B46').fill.fgColor.argb, 'FF9DC3E6'); assert.match(String(v('A47')), /^入力する欄：/);
  // 棒・休みの日・状態の色は、条件付き書式
  const cf = g.conditionalFormattings.flatMap(c => c.rules.map(r => [c.ref, r.type, (r.formulae || [])[0] || '']));
  const has = (ref, re) => cf.some(([a, , f]) => a === ref && re.test(f));
  assert.ok(has('O12:CM41', /^AND\(\$F12="予定".*O\$10>=\$G12,O\$10<=\$H12\)$/));
  assert.ok(has('O12:CM41', /\$K11="遅延"/)); assert.ok(has('O12:CM41', /^O\$10=\$H\$4$/)); assert.ok(has('O12:CM41', /WEEKDAY\(O\$10\)=7.*COUNTIF\('祝日・休日'!/));
  assert.ok(has('O10:CM11', /^O\$10=\$H\$4$/)); assert.ok(has('K12:K41', /^K12="遅延"$/));
  assert.ok(cf.some(([a, t]) => a === 'J12:J41' && t === 'dataBar')); assert.ok(cf.some(([a, t]) => a === 'O42:CM42' && t === 'colorScale'));
  assert.equal(g.getCell('B12').dataValidation.type, 'list');
  // 祝日・休日のシート：期間の国民の祝日と、休工日
  const h = wb.worksheets[1];
  assert.deepEqual([h.getCell('A4').value, h.getCell('B4').value, h.getCell('C4').value], ['日付', '名称', '種別']);
  const hol = []; h.eachRow((row, n) => { if (n >= 5 && row.getCell(1).value instanceof Date) hol.push([iso(row.getCell(1).value), row.getCell(2).value, row.getCell(3).value]); });
  assert.ok(hol.some(x => x.join() === '2027-01-01,元日,祝日')); assert.ok(hol.some(x => x.join() === '2026-12-29,年末年始休暇,休工日'));
  // 基準日が空（＝今日）の工程表は、基準日を TODAY() にする
  const s0 = ganttSample(); S.setBase(s0, '');
  assert.equal(X.scheduleWorkbook(site, s0).worksheets[0].getCell('H4').value.formula, 'TODAY()');
  // 読み戻し
  const sheets = await X.readWorkbook(await X.toBuffer(wb));
  const rows = sheets[0].rows, head = findHeaderRow(rows, TASK_TARGETS), map = guessMapping(rows[head], TASK_TARGETS);
  assert.equal(head, 8);
  const s2 = newSchedule('y', 'hour'), site2 = newSite();
  assert.equal(importTasks(s2, mapRows(rows, head, map), 'replace'), 15);
  S.applyGanttExtras(site2, s2, S.readGanttExtras(sheets, 0, head));
  const pick = t => [t.kubun, t.name, t.tanto, t.nin, t.sd, t.ed, t.prog, t.asd, t.aed];
  assert.deepEqual(s2.tasks.map(pick), s.tasks.map(pick));
  assert.equal(s2.unit, 'day');
  assert.deepEqual(s2.crew.map(c => [c.date, c.people, c.weather]), [['2026-12-01', 1, '晴'], ['2026-12-08', 2, '雨']]);
  assert.deepEqual(s2.holidays, s.holidays);
  assert.deepEqual([site2.info.koji, site2.info.kyaku, site2.info.from, site2.info.to], [site.info.koji, site.info.kyaku, '2026-12-01', '2027-02-12']);
});

test('ガント（Excel）：作業が多い・工期が 77 日を超える・日付のない工程表でも、枠と列が伸びて崩れない', async () => {
  const site = newSite(); site.info.koji = 'A工事';
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25');
  for (let n = 0; n < 30; n++) s.tasks.push(newTask({ kubun: '据付工', name: `作業${n + 1}`, sd: addDays('2026-12-01', n * 4), ed: addDays('2026-12-01', n * 4 + 5), nin: 2, prog: 0 }));
  const g = X.scheduleWorkbook(site, s).worksheets[0];
  assert.equal(g.getCell('A70').value.result, 30); assert.match(String(g.getCell('A72').value), /^予定人員/);     // 30 件 → 12〜71 行
  assert.equal(g.getCell('O10').value.result.toISOString().slice(0, 10), '2026-12-01');
  const lastDay = g.getRow(10).cellCount; // 12/1〜4/1（122 日）→ O 列から 122 列
  assert.equal(g.getRow(10).getCell(14 + 122).value.result.toISOString().slice(0, 10), '2027-04-01'); assert.ok(lastDay >= 136);
  assert.ok(g.conditionalFormattings.some(c => /^O12:[A-Z]+71$/.test(c.ref)));
  assert.match(g.getCell('O72').value.formula, /\$F\$12:\$F\$71/);
  const e = X.scheduleWorkbook(newSite(), newSchedule('工程表', 'day')).worksheets[0];
  assert.equal(e.getCell('F12').value, '予定'); assert.equal(e.getCell('P7').model.result ?? '', ''); // 日付がなければ、工期は空
  await X.toBuffer(X.scheduleWorkbook(newSite(), newSchedule('工程表', 'day')));
  // 終了が開始より前の作業：ツールは日数なしとして扱う。Excel の数式も、同じ結果になるようにする（負の日数にしない）
  const sb = newSchedule('工程表', 'day'); S.setBase(sb, '2026-12-25');
  sb.tasks.push(newTask({ kubun: '据付工', name: '終了が前', sd: '2026-12-20', ed: '2026-12-18', prog: 50, asd: '2026-12-22', aed: '2026-12-21' }));
  const b = X.scheduleWorkbook(newSite(), sb).worksheets[0];
  assert.equal(b.getCell('I12').value.formula, 'IF(OR(G12="",H12="",H12<G12),"",H12-G12+1)'); assert.equal(b.getCell('I12').value.result ?? '', '');
  assert.equal(b.getCell('I13').value.formula, 'IF(G13="","",IF(H13="",MAX(0,$H$4-G13+1),MAX(0,H13-G13+1)))'); assert.equal(b.getCell('I13').model.result, 0); // 0 の結果は、value では見えない（model には入っている）
  assert.equal(b.getCell('K12').value.result ?? '', '');
});

// ── レビューで見つかった点（Ver1.2） ──
const roundTrip = async (site, s) => {
  const sheets = await X.readWorkbook(await X.toBuffer(X.scheduleWorkbook(site, s)));
  const rows = sheets[0].rows, head = findHeaderRow(rows, TASK_TARGETS), map = guessMapping(rows[head], TASK_TARGETS);
  const s2 = newSchedule('y', 'hour'), site2 = newSite();
  importTasks(s2, mapRows(rows, head, map), 'replace');
  S.applyGanttExtras(site2, s2, S.readGanttExtras(sheets, 0, head), 'replace');
  return { s2, site2 };
};

test('取り込み：表の途中の「※…」だけの行で、後ろの作業を落とさない', () => {
  const rows = [['作業内容', '開始日', '終了日'], ['搬入', '2026-12-26', '2026-12-26'], ['※雨天の場合は翌日に順延', '', ''], ['天候により変更あり', '', ''], ['据付', '2026-12-27', '2026-12-27']];
  const map = guessMapping(rows[0], TASK_TARGETS), s = newSchedule('x', 'hour');
  assert.equal(importTasks(s, mapRows(rows, 0, map), 'replace'), 2);
  assert.deepEqual(s.tasks.map(t => t.name), ['搬入', '据付']);
});

test('ガント（Excel）：区分が空の作業・祝日と重なる休工日・1日だけの工程・名前つきの工程表も、読み戻して変わらない', async () => {
  const site = newSite(); site.info.koji = 'A工事';
  const s = newSchedule('全体工程', 'day');
  s.tasks.push(newTask({ kubun: '検査・立会', name: '着工前打合せ', sd: '2026-12-28', ed: '2026-12-28', prog: 0 }),
    newTask({ kubun: '', name: '搬入', sd: '2026-12-28', ed: '2027-01-05', nin: 4, prog: 150 }));
  s.holidays = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map(date => ({ date, name: '年末年始休暇' }));
  s.crew = [{ date: '2026-12-28', people: '要確認', cars: '', memo: '', weather: '晴' }];
  const { s2, site2 } = await roundTrip(site, s);
  assert.deepEqual(s2.tasks.map(t => [t.kubun, t.name, t.prog]), [['検査・立会', '着工前打合せ', 0], ['', '搬入', 100]]);
  assert.equal(S.planPeople(s2, '2026-12-28'), 4);
  assert.deepEqual(s2.holidays, s.holidays);                       // 1/1（元日）も残る
  assert.deepEqual(s2.crew.map(c => [c.date, c.people, c.weather]), [['2026-12-28', '要確認', '晴']]);
  assert.equal(site2.info.koji, 'A工事');                          // 工程表の名前が、工事件名に混ざらない
  // 1日だけの工程
  const one = newSchedule('工程表', 'day');
  one.tasks.push(newTask({ kubun: '準備工', name: '搬入', sd: '2026-12-01', ed: '2026-12-01', nin: 2 }));
  one.crew = [{ date: '2026-12-01', people: 4, cars: '', memo: '', weather: '晴' }];
  assert.deepEqual((await roundTrip(site, one)).s2.crew.map(c => [c.date, c.people, c.weather]), [['2026-12-01', 4, '晴']]);
});

test('取り込み：置き換えのときは、前の人員・天候・休工日も入れ替える。追加のときは足す', () => {
  const head = 5, map = guessMapping(GANTT_ROWS[head], TASK_TARGETS), sheets = [{ name: '工程表', rows: GANTT_ROWS }];
  const mk = () => { const s = newSchedule('x', 'day'); s.crew = [{ date: '2025-06-01', people: 9, cars: '', memo: '', weather: '' }]; s.holidays = [{ date: '2025-06-02', name: '旧' }]; return s; };
  const a = mk(); importTasks(a, mapRows(GANTT_ROWS, head, map), 'replace'); S.applyGanttExtras(newSite(), a, S.readGanttExtras(sheets, 0, head), 'replace');
  assert.deepEqual(a.crew.map(c => c.date), ['2026-12-01', '2026-12-03']); assert.deepEqual(a.holidays, []);
  assert.equal(scheduleDays(a)[0], '2026-12-01');
  const b = mk(); importTasks(b, mapRows(GANTT_ROWS, head, map), 'add'); S.applyGanttExtras(newSite(), b, S.readGanttExtras(sheets, 0, head), 'add');
  assert.deepEqual(b.crew.map(c => c.date), ['2025-06-01', '2026-12-01', '2026-12-03']); assert.equal(b.holidays.length, 1);
});

test('取り込み：実績の行に作業内容がくり返し書かれていても、同じ作業の実績として読む', () => {
  const rows = [['区分', '作業内容', '予/実', '開始', '終了', '進捗率'], ['準備工', '搬入', '予定', '2026-12-01', '2026-12-02', '50%'], ['準備工', '搬入', '実績', '2026-12-01', '', ''], ['据付工', '据付', '予定', '2026-12-03', '2026-12-04', '0.6'], ['据付工', '据付', '実績', '', '', '']];
  const s = newSchedule('x', 'day');
  assert.equal(importTasks(s, mapRows(rows, 0, guessMapping(rows[0], TASK_TARGETS)), 'replace'), 2);
  assert.deepEqual(s.tasks.map(t => [t.name, t.sd, t.asd, t.prog]), [['搬入', '2026-12-01', '2026-12-01', 50], ['据付', '2026-12-03', '', 60]]);
});

test('工程表：時間刻みでは、実績の日付で日の並びを広げない。実績の終了が開始より前なら注意を出す', () => {
  const s = newSchedule('x', 'hour');
  s.tasks.push(newTask({ name: 'a', sd: '2026-12-26', st: '09:00', ed: '2026-12-27', et: '12:00', asd: '2026-12-10', aed: '2027-01-15' }));
  assert.deepEqual(scheduleDays(s), ['2026-12-26', '2026-12-27']);
  s.unit = 'day';
  assert.equal(scheduleDays(s).length, 37);
  s.tasks[0].aed = '2026-12-01';
  assert.ok(scheduleWarnings(s).some(w => /実績の終了日が開始日より前/.test(w)));
});

test('ガント：基準日が工期より前でも、残日数は工期を超えない。数字は帳票のその欄に出る', () => {
  const { site, s } = ganttSite();
  assert.equal(S.scheduleKpi(site, s, '2026-11-01').remain, 74);
  const k = R.kpiHtml(site, s).replace(/<[^>]+>/g, '|');
  for (const w of [/\|工期\|+74日/, /経過日数\|+25日/, /残日数\|+49日/, /遅延工程\|+2件/]) assert.match(k, w);
  assert.match(k, /次の検査・立会\|+1\/25（月）\s*中間検査/);
});

test('ガント（帳票・Excel）：日別の車両台数・備考も出る', async () => {
  const { site, s } = ganttSite();
  s.crew[0].cars = 3; s.crew[0].memo = 'ゲートA';
  assert.match(R.scheduleHtml(site, s).replace(/<[^>]+>/g, ''), /車両・備考：12\/1 車両 3 台 ゲートA/);
  const sheets = await X.readWorkbook(await X.toBuffer(X.scheduleWorkbook(site, s)));
  assert.ok(sheets[0].rows.flat().some(c => /車両・備考：12\/1 車両 3 台 ゲートA/.test(String(c))));
});

// ── レビューで見つかった点（Ver1.3：様式どおりの Excel） ──
test('ガント：予定より「ちょうど 20 ポイント」遅れは、遅延にしない（20 ポイントを超えたら遅延）。Excel の数式も同じ', () => {
  const t = newTask({ kubun: '据付工', name: 'A', sd: '2026-12-22', ed: '2026-12-26', prog: 60, asd: '2026-12-22' });
  assert.equal(S.taskStatus(t, '2026-12-25'), '進行中');                       // 5日の4日め：予定 80%・実績 60%
  assert.equal(S.taskStatus({ ...t, prog: 59 }, '2026-12-25'), '遅延');
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25'); s.tasks.push(t);
  assert.match(X.scheduleWorkbook(newSite(), s).worksheets[0].getCell('K12').value.formula, /ROUND\(L12\/N12-N\(J12\),9\)>0\.2/);
});

test('ガント（Excel）：とても長い工期（年の打ちまちがいなど）でも落ちない。日付の列は 400 日までで、その旨を書く', async () => {
  const site = newSite(); site.info.from = '2026-12-01'; site.info.to = '2072-03-31';
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25');
  s.tasks.push(newTask({ kubun: '据付工', name: 'A', sd: '2026-12-01', ed: '2026-12-05' }));
  const wb = X.scheduleWorkbook(site, s), g = wb.worksheets[0];
  assert.equal(g.getRow(10).getCell(14 + 400).value.result.toISOString().slice(0, 10), addDays('2026-12-01', 399));
  assert.equal(g.getRow(10).getCell(14 + 401).value, null);
  let note = ''; g.eachRow(row => { const v = row.getCell(1).value; if (typeof v === 'string' && /400 日/.test(v)) note = v; });
  assert.match(note, /日付の列は 400 日まで/);
  assert.equal(g.getCell('D4').value.toISOString().slice(0, 10), '2072-03-31'); // 工期の欄は、そのまま
  await X.toBuffer(wb);
  const s2 = ganttSample(); assert.ok(![...Array(90)].some((_, r) => /400 日/.test(String(X.scheduleWorkbook(ganttSite().site, s2).worksheets[0].getCell(r + 1, 1).value))));
});

test('ガント（Excel）：「次の検査・立会」の数式は、作業内容のない行・日数のない行を拾わない', () => {
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25');
  s.tasks.push(newTask({ kubun: '検査・立会', name: '', sd: '2027-01-10', ed: '2027-01-10' }));
  s.tasks.push(newTask({ kubun: '検査', name: '後の検査', sd: '2027-01-20', ed: '2027-01-20' }));
  const g = X.scheduleWorkbook(newSite(), s).worksheets[0];
  assert.equal(g.getCell('A7').value.result.toISOString().slice(0, 10), '2027-01-20'); assert.equal(g.getCell('F7').value.result, '後の検査');
  assert.match(g.getCell('A7').value.formula, /\$N\$12:\$N\$15,">0"/); assert.match(g.getCell('F7').value.formula, /\(\$N\$12:\$N\$15>0\)/);
});

test('ガント（Excel）：日付のない工程表は、工期を空欄にする（今日の日付を工期にしない）。読み戻しても工期が入らない', async () => {
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25'); s.tasks.push(newTask({ kubun: '据付工', name: '日付未定' }));
  const wb = X.scheduleWorkbook(newSite(), s), g = wb.worksheets[0];
  assert.deepEqual([g.getCell('C4').value, g.getCell('D4').value], [null, null]);
  assert.deepEqual(['O7', 'Z7', 'AK7'].map(a => g.getCell(a).model.result ?? ''), ['', '', '']);
  assert.match(g.getCell('AA7').value.formula, /^IF\(OR\(\$C\$4="",\$D\$4=""\),"",/); assert.match(g.getCell('AL7').value.formula, /^IF\(OR\(\$C\$4="",\$D\$4=""\),"",/);
  assert.equal(g.getCell('O10').value.toISOString().slice(0, 10), '2026-12-25'); assert.equal(g.getCell('P10').value.formula, '$O$10+1');
  const sheets = await X.readWorkbook(await X.toBuffer(wb));
  const rows = sheets[0].rows, head = findHeaderRow(rows, TASK_TARGETS);
  const s2 = newSchedule('y', 'day'), site2 = newSite();
  importTasks(s2, mapRows(rows, head, guessMapping(rows[head], TASK_TARGETS)), 'replace');
  S.applyGanttExtras(site2, s2, S.readGanttExtras(sheets, 0, head));
  assert.deepEqual([site2.info.from || '', site2.info.to || ''], ['', '']);
  assert.deepEqual(s2.tasks.map(t => t.name), ['日付未定']);
});

test('ガント（Excel）：小数の進捗率はそのまま・無効な基準日は TODAY()・空白だけの作業内容は空・印刷範囲は固定・B列の幅', () => {
  const s = newSchedule('工程表', 'day'); S.setBase(s, '0002-12-26');
  s.tasks.push(newTask({ kubun: '据付工', name: 'A', sd: '2026-12-01', ed: '2026-12-05', prog: 99.5 }));
  s.tasks.push(newTask({ kubun: '据付工', name: '  ', sd: '2026-12-01', ed: '2026-12-05' }));
  const wb = X.scheduleWorkbook(newSite(), s), g = wb.worksheets[0];
  assert.equal(g.getCell('J12').value, 0.995);
  assert.equal(g.getCell('H4').value.formula, 'TODAY()');
  assert.equal(g.getCell('C14').value, null);
  assert.match(g.pageSetup.printArea, /^A\$1:[A-Z]+\$\d+$/); assert.match(wb.worksheets[1].pageSetup.printArea, /^A\$1:C\$\d+$/);
  assert.equal(g.properties.defaultColWidth, 9);
});

test('取り込み（予定・実績の2段の表）：日付のない作業を区分の見出しにしない。「備考…」で始まる作業で止めない。作業内容のない行も、日付があれば残す', async () => {
  const s = newSchedule('工程表', 'day'); S.setBase(s, '2026-12-25');
  s.tasks.push(newTask({ name: 'A', sd: '2026-12-01', ed: '2026-12-03' }));
  s.tasks.push(newTask({ name: '日付未定の作業' }));
  s.tasks.push(newTask({ name: '備考欄の確認', sd: '2026-12-04', ed: '2026-12-05' }));
  s.tasks.push(newTask({ kubun: '撤去工', name: '', sd: '2026-12-07', ed: '2026-12-08', asd: '2026-12-07', aed: '2026-12-09' }));
  s.tasks.push(newTask({ name: 'B', sd: '2026-12-09', ed: '2026-12-10' }));
  const { s2 } = await roundTrip(newSite(), s);
  assert.deepEqual(s2.tasks.map(t => [t.kubun, t.name, t.sd, t.ed, t.asd, t.aed]), s.tasks.map(t => [t.kubun, t.name, t.sd, t.ed, t.asd, t.aed]));
});

// ── Ver1.4：改訂・作成者、人員の読み取り ──
test('ガント：改訂・作成者・作成日を工程表ごとに持ち、Excel と帳票に出る。取り込むと元に戻る', async () => {
  assert.equal(newSchedule('工程表', 'day').rev, '第1版'); assert.equal(newSchedule('工程表', 'day').author, '');
  assert.deepEqual([normalizeSite({ schedules: [{ name: 'x' }] }).schedules[0].rev, normalizeSite({ schedules: [{ name: 'x' }] }).schedules[0].author], ['', '']);
  const { site, s } = ganttSite(); site.info.tanto = '担当 一郎';
  s.rev = '第2版'; s.author = '施工管理部'; s.created = '2026-12-01';
  const wb = X.scheduleWorkbook(site, s), g = wb.worksheets[0];
  assert.deepEqual([g.getCell('AP2').value.toISOString().slice(0, 10), g.getCell('AP3').value, g.getCell('AP4').value], ['2026-12-01', '第2版', '施工管理部']);
  assert.match(R.scheduleHtml(site, s), /第2版/); assert.match(R.scheduleHtml(site, s), /施工管理部/);
  const s0 = ganttSample(); s0.author = ''; // 作成者が空なら、現場情報の担当者
  assert.equal(X.scheduleWorkbook(site, s0).worksheets[0].getCell('AP4').value, '担当 一郎');
  const sheets = await X.readWorkbook(await X.toBuffer(wb));
  const rows = sheets[0].rows, head = findHeaderRow(rows, TASK_TARGETS);
  const s2 = newSchedule('y', 'day');
  importTasks(s2, mapRows(rows, head, guessMapping(rows[head], TASK_TARGETS)), 'replace');
  S.applyGanttExtras(newSite(), s2, S.readGanttExtras(sheets, 0, head), 'replace');
  assert.deepEqual([s2.rev, s2.author, s2.created], ['第2版', '施工管理部', '2026-12-01']);
});

test('取り込み：人員の「2人」「３名」は数として読む（「2〜3」のような幅は読まない）', () => {
  const s = newSchedule('x', 'day');
  importTasks(s, [{ name: 'A', sd: '2026-12-01', ed: '2026-12-02', nin: '2人' }, { name: 'B', sd: '2026-12-03', ed: '2026-12-04', nin: '３名' },
    { name: 'C', sd: '2026-12-05', ed: '2026-12-06', nin: '2〜3' }, { name: 'D', sd: '2026-12-07', ed: '2026-12-08', nin: 1.5 }], 'replace');
  assert.deepEqual(s.tasks.map(t => t.nin), [2, 3, '', 1.5]);
});

// ── Ver1.5：印刷・PDF も、Excel と同じ様式 ──
test('ガント（帳票）：印刷・PDF も Excel の様式と同じ並び（題の帯・工事の項目・押印欄・人員の行・凡例）', () => {
  const { site, s } = ganttSite(); site.info.tanto = '担当 一郎';
  s.name = '全体工程'; s.rev = '第2版'; s.author = ''; s.created = '2026-12-01';
  const h = R.scheduleHtml(site, s), text = h.replace(/<[^>]+>/g, '|');
  assert.match(h, /<div class="gf-title">施工管理工程表　全体工程<\/div>/);
  // 項目は、様式と同じ順（工事件名・発注者・作成日／工事場所・施工者・改訂／工期・基準日・作成者）
  assert.deepEqual([...h.matchAll(/<th class="lab">([^<]*)<\/th>/g)].map(m => m[1]),
    ['工事件名', '発 注 者', '作成日', '工事場所', '施 工 者', '改　訂', '工　　期', '基 準 日', '作成者']);
  for (const w of ['|B物流センター　自動倉庫更新工事|', '株式会社APT', '2026年12月01日(火) ～ 2027年02月12日(金)', '2026年12月25日(金)', '|2026年12月01日|', '第2版', '|担当 一郎|', '承認', '確認',
    '予定人員（人）※工程から自動集計', '実績人員（人）※出面を入力', '天候（晴・曇・雨・雪）', '休工日（土日・祝日・会社休日）', '＜備考欄＞']) assert.ok(text.includes(w), w);
  assert.ok(!text.includes('（更新'));                               // 様式にない「更新日」は出さない
  // 字は黒（Ver1.31）。色を残すのは、予定・実績・状態の欄と、進み具合の数字
  assert.ok(!/#0000ff|#c55a11/.test(R.PRINT_CSS)); assert.match(R.PRINT_CSS, /td\.yp \{ color: #2e75b6; \}/); assert.match(R.PRINT_CSS, /\.st-run \{ color: #2e75b6/); assert.match(R.PRINT_CSS, /\.k-blue \{ color: #2e75b6/);
  const g = R.ganttTable(s);
  assert.ok(/<td class="in name"/.test(g) && /<td class="in c kb ms"/.test(g) && /class="in c pg"[^>]*60%/.test(g));
  s.name = '工程表';
  assert.match(R.scheduleHtml(site, s), /<div class="gf-title">施工管理工程表<\/div>/);
  // 作業の枠は、作業の数だけ（下に空の枠を出さない）。行の高さは、高い段から始めて、入りきらなければ下げる（fitRows）
  const slots = x => (x.match(/class="yj yp"/g) || []).length;
  assert.equal(slots(R.scheduleHtml(site, s)), 15); assert.ok(!R.scheduleHtml(site, s).includes('class="pad"'));
  assert.equal(slots(R.ganttTable(s)), 15);
  assert.ok(R.scheduleHtml(site, s).includes('class="gf roomy r3"'));
  s.tasks.length = 14;
  const step = n => { const c = new Set(['gf', 'roomy', 'r3']); let k = 0; R.fitRows({ querySelector: () => ({ classList: { add: x => c.add(x), remove: x => c.delete(x) } }) }, () => k++ < n); return [...c].join(' '); };
  assert.deepEqual([0, 1, 2, 3, 9].map(step), ['gf roomy r3', 'gf roomy', 'gf mid', 'gf', 'gf']);
  R.fitRows({ querySelector: () => null }, () => true);                // 時間刻みの工程表など、対象のない帳票では何もしない
  // 項目の幅：日付（12/26）・進捗率（100%）・状態（未着手）の左右に、すき間がある。日数が多いときは、日付の列に幅を回す
  const wOf = html => [...html.matchAll(/<col style="width:([\d.]+)%"/g)].slice(0, 11).map(m => +m[1]);
  const short = R.ganttTable({ ...s, tasks: [newTask({ name: '据付', sd: '2026-12-01', ed: '2026-12-10' })] }), many = R.ganttTable(s), a = wOf(short), b = wOf(many);
  assert.ok(!short.includes('dense') && a[5] >= 3.2 && a[6] >= 3.6 && a[7] >= 3.6 && a[9] >= 3.9 && a[10] >= 3.8, String(a));
  assert.ok(many.includes('class="gantt gd dense"') && b[6] < a[6] && b[6] >= 2.9, String(b));
  for (let n = 0; n < 16; n++) s.tasks.push(newTask({ name: `追加${n}`, sd: '2026-12-10', ed: '2026-12-11' }));
  assert.equal(slots(R.scheduleHtml(site, s)), 30);
});

// ── Ver1.6：工程表と日報のつながり ──
test('つながり：日報の人数と天気が、工程表の実績人員・天候に出る（工程表に入れた値が優先）', () => {
  const { site, s } = ganttSite();
  s.crew = [{ date: '2026-12-21', people: 9, cars: 1, memo: 'm', weather: '' }, { date: '2026-12-22', people: '', cars: '', memo: '', weather: '雪' }];
  const D = (date, weather, n) => { const d = newDaily(date); d.weather = weather; for (let i = 0; i < n; i++) d.workers.push(newWorker({ company: 'A社', name: `作業者${i}` })); site.daily.push(d); return d; };
  D('2026-12-21', '晴', 3); D('2026-12-22', '雨', 2); D('2026-12-23', '曇', 4); D('2026-12-23', '', 1); D('', '晴', 5);
  const c = new Map(L.crewWithDaily(site, s).map(x => [x.date, x]));
  assert.deepEqual([c.get('2026-12-21').people, c.get('2026-12-21').weather, c.get('2026-12-21').cars], [9, '晴', 1]); // 人数は工程表の値、天候は日報
  assert.deepEqual([c.get('2026-12-22').people, c.get('2026-12-22').weather], [2, '雪']);                             // 人数は日報、天候は工程表の値
  assert.deepEqual([c.get('2026-12-23').people, c.get('2026-12-23').weather], [5, '曇']);                             // 同じ日の日報が2つなら、人数は合計
  assert.equal(c.size, 3); assert.equal(s.crew.length, 2);                                                           // 日付のない日報は数えない。工程表のデータは書き換えない
  // 画面・帳票・Excel に出る
  assert.ok(/>曇</.test(R.ganttTable(s, { site })) && !/>曇</.test(R.ganttTable(s)));
  assert.ok(/>曇</.test(R.scheduleHtml(site, s)));
  const g = X.scheduleWorkbook(site, s).worksheets[0];
  const col = d => 15 + dayDiff('2026-12-01', d), rA = 12 + s.tasks.length * 2 + 1;
  assert.deepEqual([g.getCell(rA, col('2026-12-22')).value, g.getCell(rA + 1, col('2026-12-22')).value, g.getCell(rA, col('2026-12-23')).value, g.getCell(rA + 1, col('2026-12-23')).value], [2, '雪', 5, '曇']);
  // 時間刻みの工程表（入場人数は予定の数）には、つなげない
  const hs = newSchedule('短い工事', 'hour'); hs.crew = [];
  assert.deepEqual(L.crewWithDaily(site, hs), []);
});

test('つながり：日報で入れた進捗率が、工程表の進捗率・実績の開始と終了に入る（いちばん新しい日の日報が勝つ）', () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付');           // 予定 1/5〜1/15、未着手
  assert.deepEqual([t.prog, t.asd, t.aed], [0, '', '']);
  const d1 = newDaily('2027-01-06'), d2 = newDaily('2027-01-08'), d3 = newDaily('2027-01-14');
  site.daily.push(d1, d2, d3);
  assert.deepEqual(newDaily('2027-01-06').prog, {});
  // その日の日報に出す作業：予定がその日にかかる作業と、その日までに始まる予定で、まだ終わっていない作業（遅れている作業）
  const names = d => L.linkedTasks(site, d).map(x => x.t.name);
  assert.deepEqual(names(d1), ['既設コンベヤ撤去', '既設制御盤撤去', '架台・レール据付']);
  assert.deepEqual(names(newDaily('2027-01-13')), ['既設コンベヤ撤去', '既設制御盤撤去', '架台・レール据付', 'スタッカークレーン据付', '幹線・動力配線']);
  assert.deepEqual(names(newDaily('2026-12-08')), ['現場調査・墨出し']);                // 終わった作業は、予定か実績がその日にかかるときだけ
  assert.deepEqual(names(newDaily('')), []);
  L.setDailyProgress(site, d2, t.id, 40);
  assert.deepEqual([t.prog, t.asd, t.aed], [40, '2027-01-08', '']);
  L.setDailyProgress(site, d1, t.id, '15.4');                          // 前の日の日報を後から入れても、進捗率は新しい日のまま。開始は早い日に
  assert.deepEqual([t.prog, t.asd, t.aed, d1.prog[t.id]], [40, '2027-01-06', '', 15]);
  L.setDailyProgress(site, d3, t.id, 250);                             // 100 を超える値は 100。終わった日が、実績の終了に入る
  assert.deepEqual([t.prog, t.asd, t.aed, d3.prog[t.id]], [100, '2027-01-06', '2027-01-14', 100]);
  L.setDailyProgress(site, d3, t.id, 80);                              // 100 から戻したら、日報で入った終了日は消える
  assert.deepEqual([t.prog, t.aed], [80, '']);
  L.setDailyProgress(site, d3, t.id, '');                              // 消したら、ひとつ前の日報の値に戻る
  assert.deepEqual([t.prog, d3.prog[t.id]], [40, undefined]);
  // 予定の日を過ぎても終わっていない作業は、その後の日の日報にも出る。終わったら出ない
  assert.ok(names(newDaily('2027-01-20')).includes('架台・レール据付'));
  L.setDailyProgress(site, d3, t.id, 100);
  assert.ok(!names(newDaily('2027-01-20')).includes('架台・レール据付'));
  assert.ok(names(d3).includes('架台・レール据付'));
  // 工程表でじかに入れた実績の開始は、日報で上書きしない
  const u = s.tasks.find(x => x.name === 'スタッカークレーン据付'); u.asd = '2027-01-11';
  L.setDailyProgress(site, d3, u.id, 30);
  assert.deepEqual([u.prog, u.asd], [30, '2027-01-11']);
  // 読み込み直しても、日報の進捗率は残る。こわれた値は空に直す
  const again = normalizeSite(JSON.parse(JSON.stringify(site)));
  assert.equal(again.daily.find(x => x.date === '2027-01-14').prog[t.id], 100);
  assert.deepEqual(normalizeSite({ daily: [{ date: '2027-01-01', prog: 'x' }] }).daily[0].prog, {});
});

// ── Ver1.7：つながりの残り ──
test('つながり：日報の作業日を直す・日報を削除すると、工程表の進捗率・実績の開始と終了も直る', () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付');           // 予定 1/5〜1/15、未着手
  const now = x => [x.prog, x.asd, x.aed];
  const d1 = newDaily('2027-01-06'), d2 = newDaily('2027-01-14');
  site.daily.push(d1, d2);
  L.setDailyProgress(site, d1, t.id, 30); L.setDailyProgress(site, d2, t.id, 100);
  assert.deepEqual(now(t), [100, '2027-01-06', '2027-01-14']);
  // 作業日を直すと、実績の開始・終了も直る
  d1.date = '2027-01-07'; L.syncDaily(site, d1);
  assert.deepEqual(now(t), [100, '2027-01-07', '2027-01-14']);
  d2.date = '2027-01-15'; L.syncDaily(site, d2);
  assert.deepEqual(now(t), [100, '2027-01-07', '2027-01-15']);
  // 100% の日報が続いていれば、終了は 100% になった最初の日
  const d3 = newDaily('2027-01-16'); site.daily.push(d3); L.setDailyProgress(site, d3, t.id, 100);
  assert.deepEqual(now(t), [100, '2027-01-07', '2027-01-15']);
  // 日報を削除すると、残った日報の値に戻る
  site.daily = site.daily.filter(x => x !== d2 && x !== d3); L.syncDaily(site, d2); L.syncDaily(site, d3);
  assert.deepEqual(now(t), [30, '2027-01-07', '']);
  // 作業日を消した日報は数えない。日報の値が全部なくなったら、日報で入れる前の値に戻る
  d1.date = ''; L.syncDaily(site, d1);
  assert.deepEqual(now(t), [0, '', '']);
  d1.date = '2027-01-07'; L.syncDaily(site, d1);
  assert.deepEqual(now(t), [30, '2027-01-07', '']);
  site.daily = []; L.syncDaily(site, d1);
  assert.deepEqual(now(t), [0, '', '']);
  assert.equal(t.byDaily, undefined);
  // 工程表でじかに入れた値（実績の開始、あとから直した進捗率）は、作業日の修正・日報の削除では書き換えない
  const u = s.tasks.find(x => x.name === 'スタッカークレーン据付'); u.asd = '2027-01-11';
  const e1 = newDaily('2027-01-13'); site.daily.push(e1);
  L.setDailyProgress(site, e1, u.id, 50);
  assert.deepEqual(now(u), [50, '2027-01-11', '']);
  u.prog = 70;
  e1.date = '2027-01-14'; L.syncDaily(site, e1);
  assert.deepEqual(now(u), [70, '2027-01-11', '']);
  site.daily = []; L.syncDaily(site, e1);
  assert.deepEqual(now(u), [70, '2027-01-11', '']);
  // 読み込み直しても、日報で入れた印は残る。こわれた印は消す
  const v = s.tasks.find(x => x.name === '幹線・動力配線'), f1 = newDaily('2027-01-13'); site.daily.push(f1);
  L.setDailyProgress(site, f1, v.id, 100);
  const again = normalizeSite(JSON.parse(JSON.stringify(site))), v2 = again.schedules[0].tasks.find(x => x.id === v.id);
  again.daily = []; L.syncDaily(again, f1);
  assert.deepEqual(now(v2), [0, '', '']);
  const broken = normalizeSite({ schedules: [{ unit: 'day', tasks: [{ name: 'a', byDaily: 'x' }] }] });
  assert.equal(broken.schedules[0].tasks[0].byDaily, undefined);
});

test('日報：工程の進捗に、工程表の全部の作業が出る。完了は緑の字（その日の時点の進捗率・状態）', () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付'), d = newDaily('2027-01-06');
  site.daily.push(d);
  const named = s.tasks.filter(x => x.name.trim());
  let all = L.dailyAllProgress(site, d);
  assert.equal(all.length, 1); assert.equal(all[0].rows.length, named.length);          // 進捗率を入れていなくても、全部の作業が出る
  let html = R.dailyHtml(site, d, 'houkoku');
  assert.match(html, /class="gf-title[^>]*>(<[^>]+>)*日報/);                              // 題は「日報」
  assert.ok(!html.includes('作業報告書'));
  for (const x of named) assert.ok(html.includes(`>${x.name}<`), x.name);
  assert.ok(html.indexOf('工程の進捗') > html.indexOf('本日の作業内容') && html.indexOf('工程の進捗') < html.indexOf('次回作業'));
  L.setDailyProgress(site, d, t.id, 30);
  html = R.dailyHtml(site, d, 'houkoku');
  assert.match(html, /<tr><td class="n">7<\/td><td class="">据付工<\/td><td class="">架台・レール据付<\/td><td class="c">1\/5〜1\/15<\/td><td class="c">1\/6〜<\/td><td class="n">30%<\/td><td class="c">進行中<\/td><\/tr>/);
  // 完了した作業の行だけ、緑の字（class="done"）
  L.setDailyProgress(site, d, t.id, 100);
  html = R.dailyHtml(site, d, 'houkoku');
  assert.match(html, /<tr class="done"><td class="n">7<\/td><td class="">据付工<\/td><td class="">架台・レール据付<\/td><td class="c">1\/5〜1\/15<\/td><td class="c">1\/6<\/td><td class="n">100%<\/td><td class="c">完了<\/td><\/tr>/);
  const done = L.dailyAllProgress(site, d)[0];
  assert.equal((html.match(/<tr class="done">/g) || []).length, done.done);
  assert.ok(done.done >= 1 && done.done < done.rows.length);
  assert.match(html, new RegExp(`完了 ${done.done}件／${done.rows.length}件`));
  assert.match(R.PRINT_CSS, /table\.prog tr\.done td \{ color: #2e7d32; \}/);
  assert.ok(!/工程の進捗/.test(R.dailyHtml(site, d, 'al')));                              // 現場用日報（作業者の時間の表）には出さない
  // 前の日の日報には、その日の時点の値が出る（後の日報で入れた 100% は出ない）
  const d0 = newDaily('2027-01-05'); site.daily.push(d0);
  assert.equal(L.dailyAllProgress(site, d0)[0].rows.find(r => r.t === t).prog, 0);
  assert.equal(L.dailyAllProgress(site, d0)[0].rows.find(r => r.t === t).st, '進行中');   // 予定の開始日なので、工程表と同じく「進行中」
  assert.equal(L.dailyAllProgress(site, d0)[0].rows.find(r => r.t === t).asd, '');        // 実績の開始（1/6）は、まだ出ない
  L.setDailyProgress(site, d0, t.id, 20);
  assert.equal(L.dailyAllProgress(site, d0)[0].rows.find(r => r.t === t).prog, 20);
  assert.equal(L.dailyAllProgress(site, d)[0].rows.find(r => r.t === t).prog, 100);
  assert.equal(L.progressAsOf(site, t, '2027-01-04'), 0);
  // 時間刻みの工程表・名前のない作業は出さない。作業日のない日報では出さない
  s.unit = 'hour';
  assert.equal(L.dailyAllProgress(site, d).length, 0);
  assert.ok(!/工程の進捗/.test(R.dailyHtml(site, d, 'houkoku')));
  s.unit = 'day';
  assert.equal(L.dailyAllProgress(site, newDaily('')).length, 0);
});

test('ガント：Excel に、実績の終了だけ入った作業の終了日も出る（読み戻すと元に戻る）', async () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付'); t.asd = ''; t.aed = '2027-01-14';
  const wb = X.scheduleWorkbook(site, s), g = wb.worksheets[0], q = 12 + s.tasks.indexOf(t) * 2 + 1;
  assert.equal(g.getCell(q, 6).value, '実績');
  assert.ok(g.getCell(q, 7).value == null || g.getCell(q, 7).value === '');
  assert.ok(g.getCell(q, 8).value instanceof Date);
  assert.equal(g.getCell(q, 9).model.result, '');                       // 開始がないので、日数は空
  const sheets = await X.readWorkbook(await X.toBuffer(wb));
  const rows = sheets[0].rows, head = findHeaderRow(rows, TASK_TARGETS), s2 = newSchedule('y', 'day');
  importTasks(s2, mapRows(rows, head, guessMapping(rows[head], TASK_TARGETS)), 'replace');
  const t2 = s2.tasks.find(x => x.name === '架台・レール据付');
  assert.deepEqual([t2.asd, t2.aed], ['', '2027-01-14']);
});

// ── Ver1.8：残り ──
test('つながり：時間刻みの工程表の、その日の予定（作業と入場人数）が日報に出せる', () => {
  const site = newSite(), hs = newSchedule('切替工事', 'hour'), ds = newSchedule('全体', 'day');
  hs.tasks.push(newTask({ kubun: '切替', name: '旧盤の停止', sd: '2026-12-26', st: '13:00', ed: '2026-12-26', et: '15:00', tanto: 'APT' }),
    newTask({ kubun: '準備', name: '搬入', sd: '2026-12-26', st: '08:30', ed: '2026-12-26', et: '10:00', tanto: '協力会社A' }),
    newTask({ name: '夜間試験', sd: '2026-12-26', st: '22:00', ed: '2026-12-27', et: '02:00' }),
    newTask({ name: '', sd: '2026-12-26', st: '09:00' }), newTask({ name: '別の日', sd: '2026-12-28', st: '09:00' }));
  hs.crew = [{ date: '2026-12-26', people: 6, cars: 2, memo: '4t 1台' }, { date: '2026-12-28', people: 3, cars: '', memo: '' }];
  ds.tasks.push(newTask({ name: '1日刻みの作業', sd: '2026-12-26', ed: '2026-12-26' }));
  site.schedules.push(hs, ds);
  const p = L.plannedOnDate(site, newDaily('2026-12-26'));
  assert.equal(p.length, 1);                                            // 1日刻みの工程表は、進捗率の表のほうに出す
  assert.equal(p[0].s, hs);
  assert.deepEqual(p[0].rows.map(r => [r.time, r.t.name]), [['8:30〜10:00', '搬入'], ['13:00〜15:00', '旧盤の停止'], ['22:00〜', '夜間試験']]);
  assert.deepEqual([p[0].crew.people, p[0].crew.cars, p[0].crew.memo], [6, 2, '4t 1台']);
  const q = L.plannedOnDate(site, newDaily('2026-12-27'));               // 日をまたぐ作業は、次の日にも出る
  assert.deepEqual(q[0].rows.map(r => [r.time, r.t.name]), [['〜2:00', '夜間試験']]);
  assert.equal(q[0].crew, null);
  assert.deepEqual(L.plannedOnDate(site, newDaily('2026-12-29')), []);
  assert.deepEqual(L.plannedOnDate(site, newDaily('')), []);
});

test('つながり：前の版（印のない版）で日報から入れた進捗率にも、読み込んだときに印を付ける', () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付'), u = s.tasks.find(x => x.name === 'スタッカークレーン据付'), w = s.tasks.find(x => x.name === '幹線・動力配線');
  const d1 = newDaily('2027-01-06'), d2 = newDaily('2027-01-14');
  site.daily.push(d1, d2);
  // 前の版が入れた状態：進捗率＝いちばん新しい日報の値、開始＝最初の日、終了＝100% の日
  d1.prog[t.id] = 30; d2.prog[t.id] = 100; Object.assign(t, { prog: 100, asd: '2027-01-06', aed: '2027-01-14' });
  d2.prog[u.id] = 40; Object.assign(u, { prog: 65, asd: '2027-01-12', aed: '' });   // 工程表でじかに直した値
  L.adoptDailyMarks(site);
  assert.deepEqual(t.byDaily, { base: '', prog: 100, asd: '2027-01-06', aed: '2027-01-14' }); // 日報で始まった作業：入れる前は空（未着手）
  assert.deepEqual(u.byDaily, { base: 65, prog: 40, asd: '', aed: '' });
  assert.equal(w.byDaily, undefined);                                   // 日報で入れていない作業には付けない
  const before = JSON.stringify(s.tasks); L.adoptDailyMarks(site);      // 何度呼んでも同じ
  assert.equal(JSON.stringify(s.tasks), before);
  // 印が付いたので、作業日を直す・日報を削除すると、実績の日付が直る
  d1.date = '2027-01-07'; L.syncDaily(site, d1);
  assert.deepEqual([t.prog, t.asd, t.aed], [100, '2027-01-07', '2027-01-14']);
  site.daily = [d1]; L.syncDaily(site, d2);
  assert.deepEqual([t.prog, t.asd, t.aed], [30, '2027-01-07', '']);
  assert.deepEqual([u.prog, u.asd, u.aed], [65, '2027-01-12', '']);     // じかに直した値は、そのまま
});

test('ガント（Excel）：休日のシートは、最後のページが空欄だけにならないページ数に収める', () => {
  const pages = n => { const { site, s } = ganttSite(); for (let i = 0; i < n; i++) s.holidays.push({ date: addDays('2026-12-14', i), name: `休工${i}` }); return X.scheduleWorkbook(site, s).worksheets[1]; };
  for (const n of [0, 10, 40, 90]) {
    const hs = pages(n), filled = hs.rowCount - 20;                     // 題・見出し 4 行 ＋ 休日の行
    assert.equal(hs.pageSetup.fitToHeight, Math.ceil((filled + 1) / 50), `n=${n}`);
    assert.equal(hs.pageSetup.printArea, `A$1:C$${hs.rowCount}`);       // 追加用の空欄 20 行も、印刷の範囲のまま
    for (const r of [2, 5, filled, hs.rowCount]) assert.equal(hs.getRow(r).height, 15, `n=${n} r=${r}`); // 行の高さを決めて、1ページの行数を決める
  }
});


// ── Ver1.9（レビューの指摘） ──
import { carryDaily, isOvernight } from '../src/core/daily.js';
import { equipFromRows, equipFromJson, sekoshaOf } from '../src/core/model.js';
import { packAll, unpackAny } from '../src/core/archive.js';
import { appOf, fillApp } from '../src/core/appset.js';
import { createSaver } from '../src/core/saver.js';

test('日報（Excel）：「日報」のシートに、全部の作業の進捗が出る。完了の行は緑の字', async () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付'), d = newDaily('2027-01-06');
  site.daily.push(d);
  L.setDailyProgress(site, d, t.id, 100);
  const buf = await X.toBuffer(X.dailyWorkbook(site, d));
  const sheets = await X.readWorkbook(buf);
  assert.deepEqual(sheets.map(x => x.name), ['日報', '現場用日報']);
  const a = sheets[0].rows.map(r => r.join('|')).join('\n');
  for (const x of s.tasks.filter(x => x.name.trim())) assert.ok(a.includes(`|${x.name}|`), x.name);
  assert.match(a, /据付工\|架台・レール据付\|1\/5〜1\/15\|1\/6\|100%\|完了/);
  assert.ok(a.indexOf('工程の進捗') > a.indexOf('本日の作業内容') && a.indexOf('工程の進捗') < a.indexOf('次回作業'));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  let green = 0, black = 0;
  ws.eachRow(row => {
    if (!/^\d+$/.test(String(row.getCell(1).value)) || !/%$/.test(String(row.getCell(6).value))) return;
    const isGreen = row.getCell(3).font?.color?.argb === 'FF2E7D32';
    assert.equal(isGreen, row.getCell(7).value === '完了', String(row.getCell(3).value));
    isGreen ? green++ : black++;
  });
  assert.ok(green >= 1 && black >= 1);
});

test('つながり：前の版の日報で始まった作業は、その日報を全部削除すると未着手に戻る（進捗率だけが残らない）', () => {
  const { site, s } = ganttSite();
  const t = s.tasks.find(x => x.name === '架台・レール据付');
  const d = newDaily('2027-01-06'); d.prog[t.id] = 100; site.daily.push(d);
  delete t.byDaily; Object.assign(t, { prog: 100, asd: '2027-01-06', aed: '2027-01-06' }); // 印のない版が入れた値
  L.adoptDailyMarks(site);
  site.daily = []; L.syncDaily(site, d);
  assert.deepEqual([t.prog, t.asd, t.aed, t.byDaily], ['', '', '', undefined]);
});

test('つながり：工程表から消えた作業の進捗率は、日報からも消す', () => {
  const { site, s } = ganttSite();
  const t = s.tasks[0], d = newDaily('2027-01-06');
  d.prog = { [t.id]: 30, gone1: 50, gone2: 0 }; site.daily.push(d, newDaily('2027-01-07'));
  assert.equal(L.pruneDailyProgress(site), 2);
  assert.deepEqual(d.prog, { [t.id]: 30 });
  assert.equal(L.pruneDailyProgress(site), 0);
});

test('日報：作業者を引き継ぐとき、時間外は 0 に戻し、内容（その日の題）は引き継がない', () => {
  const from = newDaily('2026-12-25'); Object.assign(from, { setsubi: '2号機', naiyo: 'ワイヤ交換（1日目）', work: 'x', weather: '雨' });
  from.workers.push(newWorker({ company: 'A', name: '甲', overtime: 2, fare: 500, route: 'a〜b' }));
  from.prog = { x: 50 };
  const n = carryDaily(from, '2026-12-26');
  assert.deepEqual([n.date, n.setsubi, n.naiyo, n.work, n.weather, n.prog], ['2026-12-26', '2号機', '', '', '', {}]);
  assert.deepEqual(n.workers.map(w => [w.company, w.name, w.overtime, w.fare, w.route]), [['A', '甲', 0, 500, 'a〜b']]);
  n.workers[0].name = '乙'; assert.equal(from.workers[0].name, '甲');
  assert.notEqual(n.id, from.id);
});

test('日報：終了が開始より前の行は、日をまたぐ勤務（翌日まで）として分かる', () => {
  assert.equal(isOvernight({ from: '22:00', to: '05:00' }), true);
  assert.equal(isOvernight({ from: '09:00', to: '18:00' }), false);
  assert.equal(isOvernight({ from: '09:00', to: '' }), false);
  assert.equal(isOvernight({ from: '09:00', to: '09:00' }), false);
});

test('現場情報：設備概要の表も、Excel と JSON から取り込める', async () => {
  const s = sampleSite();
  s.info.equip.push({ name: 'コンベヤ', qty: '12', goki: '', memo: '' });
  const rows = (await X.readWorkbook(await X.toBuffer(X.infoWorkbook(s))))[0].rows;
  assert.deepEqual(equipFromRows(rows), s.info.equip);
  assert.deepEqual(equipFromRows([['客先名称', 'A社'], ['備考', 'x']]), []);                 // 設備の表が無い
  assert.deepEqual(equipFromRows([['名称', '数量'], ['棚', 3], [], ['別の表', 1]]), [{ name: '棚', qty: '3', goki: '', memo: '' }]); // 空の行で終わり
  assert.deepEqual(equipFromJson([{ name: 'A', qty: 2 }, { name: '', qty: '' }, null, 'x']), [{ name: 'A', qty: '2', goki: '', memo: '' }]);
  assert.deepEqual(equipFromJson(undefined), []);
});

test('施工資料：工程表が2つ以上あるとき、施工フローは工程表ごとに見出しを分ける。選んだ工程表だけにもできる', () => {
  const site = sampleSite();
  assert.ok(site.schedules.length >= 2);
  // 1日刻みと時間刻みに同じ作業が入っているだけなら、2度書かない
  assert.equal((newBody('youryou', site).flow.match(/^1日目　2026年12月26日（土）　レール搬入、/gm) || []).length, 1); assert.ok(!newBody('youryou', site).flow.includes('【'));
  site.schedules[1].tasks[0].name = 'レール搬入（2台）';
  const all = newBody('youryou', site).flow;
  for (const s of site.schedules) assert.ok(all.includes(`【${s.name}】`), s.name);
  const one = newBody('youryou', site, { schedId: site.schedules[1].id }).flow;
  assert.ok(!one.includes('【')); assert.equal((one.match(/^1日目/gm) || []).length, 1);
  assert.equal((newBody('keikaku', site, { schedId: site.schedules[1].id }).kotei.match(/^1日目/gm) || []).length, 1);
  site.schedules.length = 1;
  assert.ok(!newBody('youryou', site).flow.includes('【'));               // 1つだけなら見出しなし
});

test('取り込み：進捗率の「1」は、ほかの行が 30・50 のような数なら 1%（割合の列なら 100%）。% の書式のセルは、表示どおりに読む', async () => {
  const imp = pcts => {
    const r = [['作業内容', '開始日', '終了日', '進捗率'], ...pcts.map((p, n) => [`作業${n}`, '2027-01-05', '2027-01-06', p])];
    const s = newSchedule('x', 'day'); importTasks(s, mapRows(r, 0, guessMapping(r[0], TASK_TARGETS)), 'replace');
    return s.tasks.map(t => t.prog);
  };
  assert.deepEqual(imp([1, 30, 50]), [1, 30, 50]);
  assert.deepEqual(imp([1, 0.3, 0.5]), [100, 30, 50]);
  assert.deepEqual(imp(['1', '30', '50%']), [1, 30, 50]);
  assert.deepEqual(imp(['1', '0.3']), [100, 30]);
  assert.deepEqual(imp([1, 0]), [100, 0]);                                 // 0 と 1 だけの数は、割合として読む（これまでどおり）
  assert.deepEqual(imp(['1%', '100%', 0.5]), [1, 100, 50]);
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('a');
  ws.addRow(['作業内容', '進捗率']); ws.addRow(['a', 0.01]); ws.addRow(['b', 1]); ws.addRow(['c', 1]); ws.addRow(['d', 0.615]);
  for (const a of ['B2', 'B3', 'B5']) ws.getCell(a).numFmt = '0%';
  const r = (await X.readWorkbook(await X.toBuffer(wb)))[0].rows;
  assert.deepEqual(r.slice(1).map(x => x[1]), ['1%', '100%', 1, '61.5%']);
});

test('ガント（Excel）：予定人員の行は、休日で 0 人の日を灰色にする（色の濃淡より先）。日付の列が工期の開始日から始まらないときは、C4 の注記を変える', () => {
  const { site, s } = ganttSite();
  const ws = X.scheduleWorkbook(site, s).worksheets[0];
  const rules = ws.conditionalFormattings.flatMap(c => c.rules.map(r => ({ ref: c.ref, ...r })));
  const scale = rules.find(r => r.type === 'colorScale');
  const off = rules.find(r => r.type === 'expression' && r.ref === scale.ref);
  assert.ok(off, '予定人員の行だけに掛かる式の規則がある');
  assert.ok(off.priority < scale.priority);
  assert.match(off.formulae[0], /^AND\(.*WEEKDAY.*,O42=0\)$/);
  assert.match(ws.getCell('C4').note, /この日から並びます/);
  s.crew.push({ date: '2026-11-20', people: 2, cars: '', memo: '', weather: '' }); // 工期より前に出面がある
  const ws2 = X.scheduleWorkbook(site, s).worksheets[0];
  assert.ok(!(ws2.getCell('O10').value && ws2.getCell('O10').value.formula));
  assert.match(ws2.getCell('C4').note, /O10/); assert.ok(!/この日から並びます/.test(ws2.getCell('C4').note));
});

test('現場情報：施工者（自社名）を変えると、工程表・施工資料の社名が変わる（空なら 株式会社APT）', () => {
  const { site, s } = ganttSite();
  assert.equal(sekoshaOf(site.info), '株式会社APT');
  assert.equal(X.scheduleWorkbook(site, s).worksheets[0].getCell('H3').value, '株式会社APT');
  site.info.sekosha = '株式会社テスト施工';
  assert.equal(X.scheduleWorkbook(site, s).worksheets[0].getCell('H3').value, '株式会社テスト施工');
  const html = R.scheduleHtml(site, s);
  assert.match(html, /株式会社テスト施工/); assert.ok(!/株式会社APT/.test(html));
  assert.equal(newBody('youryou', site).taisei[0].company, '株式会社テスト施工');
  assert.ok(INFO_FIELDS.some(f => f.k === 'sekosha'));
  assert.equal(normalizeSite({ info: {} }).info.sekosha, '');
});

test('現場ファイル：全部の現場を1つのファイルにまとめて、元に戻せる（1現場のファイルも同じ入口で読める）', async () => {
  const a = sampleSite(), b = newSite(); b.info.koji = '別の現場';
  const buf = await packAll([{ site: a, files: [{ id: 'f1', name: 'a.pdf', data: new TextEncoder().encode('x') }] }, { site: b, files: [] }]);
  const r = await unpackAny(buf);
  assert.equal(r.kind, 'all');
  assert.deepEqual(r.items.map(x => x.site.id), [a.id, b.id]);
  assert.deepEqual(r.items[0].files.map(f => [f.id, f.name, new TextDecoder().decode(f.data)]), [['f1', 'a.pdf', 'x']]);
  assert.equal(r.items[1].site.info.koji, '別の現場');
  const one = await unpackAny(await packSite(a, []));
  assert.equal(one.kind, 'site'); assert.equal(one.items[0].site.id, a.id);
  await assert.rejects(unpackAny(new Uint8Array([1, 2, 3])), /読めません/);
});

test('全部の現場のファイル：資料（Excel・PDF）は、現場ごとのフォルダに入り、設定も入る。開くときは、資料を読まない', async () => {
  const JSZip = (await import('jszip')).default, u8 = t => new TextEncoder().encode(t);
  const a = newSite(), b = newSite(); a.info.genba = b.info.genba = '第一物流センター';
  const buf = await packAll([{ site: a, files: [], label: '第一物流センター/A', docs: [{ path: '日報/日報.pdf', data: u8('A') }] }, { site: b, files: [], label: '第一物流センター/A', docs: [{ path: '日報/日報.pdf', data: u8('B') }] }], { sender: '施工 花子', zacUrl: 'https://zac.example.com/' });
  const names = Object.keys((await JSZip.loadAsync(buf)).files).filter(n => /\.pdf$/.test(n));
  assert.deepEqual(names, ['資料/001_第一物流センター_A/日報/日報.pdf', '資料/002_第一物流センター_A/日報/日報.pdf'], '同じ名前の現場でも、混ざらない');
  const r = await unpackAny(buf);
  assert.equal(r.items.length, 2); assert.deepEqual(r.failed, []); assert.deepEqual(r.app, { sender: '施工 花子', zacUrl: 'https://zac.example.com/' });
  const long = Object.keys((await JSZip.loadAsync(await packAll([{ site: a, label: 'あ'.repeat(39) + '. い'.repeat(20), docs: [{ path: 'a.pdf', data: u8('A') }] }]))).files).find(n => n.endsWith('a.pdf'));
  assert.equal(long, `資料/001_${'あ'.repeat(39)}/a.pdf`, '長い名前は切る。終わりの点・空きは、Windows で開けないので取る');
  assert.deepEqual((await unpackAny(await packAll([{ site: a }]))).app, {}, '前の版のファイルには、設定が無い');
});

test('設定の読み込み：いま空の所だけに入れる。形の合わないものは入れない', () => {
  const st = { sender: '現場 太郎' };
  assert.equal(fillApp(st, { sender: '施工 花子', mailLong: 'paste', zacUrl: 'https://zac.example.com/', cur: 'x' }), 2);
  assert.deepEqual(st, { sender: '現場 太郎', mailLong: 'paste', zacUrl: 'https://zac.example.com/' });
  const s2 = {}; assert.equal(fillApp(s2, { sender: { a: 1 }, mailLong: 'zzz', zacUrl: 'javascript:alert(1)' }), 0); assert.deepEqual(s2, {});
  assert.equal(fillApp(s2, null), 0);
});

test('保存：保存が重なっても1つずつ順に行い、自分の保存を「ほかのタブの変更」と取り違えない。ほかのタブが先に保存していたら上書きしない', async () => {
  // 書き込みはすぐ入るが、終わりの知らせが遅い保存場所（重なると、次の保存が自分の書いた版を読む）
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let disk = null;
  const db = { persistent: true, loadStore: async () => (disk ? JSON.parse(disk) : null), saveStore: async st => { disk = JSON.stringify(st); await wait(15); } };
  const store = { sites: [], memo: 'a' }, log = [];
  const sv = createSaver({ db, getStore: () => store, onStatus: t => log.push(t), onConflict: () => log.push('CONFLICT') });
  const p1 = sv.flush(); store.memo = 'b'; const p2 = sv.flush(); store.memo = 'c'; const p3 = sv.flush();
  assert.equal(sv.busy, true);
  await Promise.all([p1, p2, p3]);
  assert.equal(sv.busy, false); assert.equal(sv.conflict, false); assert.ok(!log.includes('CONFLICT'));
  assert.equal(JSON.parse(disk).memo, 'c');                                // 重なった分は、最後の内容でもう一度保存する
  assert.equal(JSON.parse(disk).rev, 2);                                   // 3回頼んでも、保存は2回
  disk = JSON.stringify({ ...JSON.parse(disk), rev: 9, memo: 'other' });   // ほかのタブが保存した
  store.memo = 'd'; await sv.flush();
  assert.equal(sv.conflict, true); assert.ok(log.includes('CONFLICT')); assert.equal(JSON.parse(disk).memo, 'other');
  await sv.flush(); assert.equal(JSON.parse(disk).memo, 'other');          // そのあとも上書きしない
  // 保存に失敗したら、1回だけ知らせて、次の保存はまた行える
  let fail = true, disk2 = null; const errs = [];
  const db2 = { persistent: true, loadStore: async () => (disk2 ? JSON.parse(disk2) : null), saveStore: async st => { if (fail) throw new Error('いっぱい'); disk2 = JSON.stringify(st); } };
  const sv2 = createSaver({ db: db2, getStore: () => store, onError: e => errs.push(e.message) });
  await Promise.all([sv2.flush(), sv2.flush()]);
  assert.deepEqual(errs, ['いっぱい']); assert.equal(sv2.busy, false);
  fail = false; await sv2.flush();
  assert.equal(JSON.parse(disk2).memo, 'd'); assert.deepEqual(errs, ['いっぱい']);
});

test('ガント（帳票）：1〜2日しか無い月も月の数字を出す。「協力会社・担当」の見出しは決めた位置で折り返す', () => {
  const site = newSite(), s = newSchedule('x', 'day');
  Object.assign(site.info, { from: '2026-12-30', to: '2027-01-10' });
  s.tasks.push(newTask({ name: 'a', sd: '2026-12-30', ed: '2027-01-10' }));
  site.schedules.push(s);
  const html = R.ganttTable(s, { site });
  assert.match(html, /<th class="mon" colspan="2"><span class="mshort">12<\/span><\/th><th class="mon m1" colspan="\d+">1月<\/th>/);
  assert.match(html, /協力会社<br>・担当/);
});

// ── Ver1.9：差分のレビューで見つかった点 ──
test('自動保存：保存できたかを返す。失敗したあとは「保存していない内容がある」になり、次に保存できたら消える', async () => {
  let fail = true; const kv = {};
  const db = { persistent: true, loadStore: async () => kv.store, saveStore: async s => { if (fail) throw new Error('容量'); kv.store = JSON.parse(JSON.stringify(s)); } };
  const store = { sites: [] }; const errs = [];
  const sv = createSaver({ db, getStore: () => store, onError: e => errs.push(e.message) });
  assert.equal(sv.dirty, false);
  assert.equal(await sv.flush(), false); assert.deepEqual(errs, ['容量']); assert.equal(sv.dirty, true);
  fail = false;
  assert.equal(await sv.flush(), true); assert.equal(sv.dirty, false);
  kv.store.rev = 99; // ほかのタブが保存した
  assert.equal(await sv.flush(), false); assert.equal(sv.conflict, true);
});

test('日報の進捗率の掃除：作業の id が数のデータ（手で作った JSON など）でも、残っている作業の進捗率を消さない', () => {
  const site = { schedules: [{ tasks: [{ id: 7, name: 'n' }] }], daily: [{ date: '2026-12-01', prog: { 7: 40, 8: 10 } }] };
  assert.equal(L.pruneDailyProgress(site), 1);
  assert.deepEqual(site.daily[0].prog, { 7: 40 });
});

test('全部の現場のファイル：中の1つが壊れていても、読める現場は読む（読めなかった数を返す）', async () => {
  const JSZip = (await import('jszip')).default;
  const good = await packSite(Object.assign(newSite(), { id: 'G1' }), []);
  const z = new JSZip(); z.file('zenbu.json', '{}'); z.file('genba/001_G1.zip', good); z.file('genba/002_X.zip', 'こわれている');
  const r = await unpackAny(await z.generateAsync({ type: 'uint8array' }));
  assert.equal(r.kind, 'all'); assert.deepEqual(r.items.map(x => x.site.id), ['G1']); assert.deepEqual(r.failed, ['002_X.zip']);
  const ok2 = await unpackAny(await packAll([{ site: Object.assign(newSite(), { id: 'G2' }), files: [] }]));
  assert.deepEqual(ok2.failed, []);
  const bad = new JSZip(); bad.file('zenbu.json', '{}'); bad.file('genba/001.zip', 'x');
  await assert.rejects(unpackAny(await bad.generateAsync({ type: 'uint8array' })), /読める現場がありません/);
});

// ── Ver1.10：報告メール ──
import { mailtoUrl, mailEml, reportMail, reportDates } from '../src/core/mail.js';

test('報告メール（社内向け）：件名と本文に、その日の日報・工程の進捗・次回の作業・課題・TODO が入る', () => {
  const s = fixtureSite();
  Object.assign(s.info, { koji: '2号機 昇降ワイヤ交換工事', kyaku: 'サンプル物流株式会社', tanto: '施工 花子', sekosha: '' });
  const d = s.daily[0];
  Object.assign(d, { date: '2026-12-23', weather: '晴', work: '資材の搬入\n養生', next: 'ワイヤの交換', issues: 'フォークリフトの手配が必要' });
  const sc = s.schedules.find(x => x.unit === 'day'); S.setBase(sc, '');
  const t = sc.tasks.find(x => x.name.includes('資材'));
  L.setDailyProgress(s, d, t.id, 50);
  s.todos.push({ no: 99, content: '手すりの発注', tanto: '山田', due: '2026-12-01', status: '対応中' });
  const m = reportMail(s, { date: '2026-12-23', todayIso: '2026-12-23' });
  assert.equal(m.subject, '【作業報告】サンプル物流株式会社 第一物流センター　2号機 昇降ワイヤ交換工事　12/23（水）');
  const b = m.body;
  assert.match(b, /^関係者各位\n\nお疲れ様です。株式会社APT 施工 花子です。\n/);
  assert.match(b, /2026年12月23日（水）の作業について、下記のとおり報告します。/);
  assert.match(b, /■ 作業内容\n天候：晴　作業者：\d+名（[^\n]*株式会社APT \d+名[^\n]*）[^\n]*\n資材の搬入\n養生\n/);
  assert.match(b, /■ 工程の進捗（12\/23 時点）\n[^\n]*実績 \d+%（予定 \d+%、差 [+-−]?\d+ ポイント）/);
  assert.match(b, /・資材[^\n]*：50%/);
  assert.match(b, /■ 次回の作業\nワイヤの交換\n/);
  assert.match(b, /■ 課題・連絡事項\nフォークリフトの手配が必要\n/);
  assert.match(b, /未完了の TODO：\d+ 件（うち期限切れ \d+ 件）\n[\s\S]*・手すりの発注（対応者：山田、期限：12\/1 期限切れ）/);
  assert.match(b, /以上、よろしくお願いします。\n\n-- \n株式会社APT\n施工 花子$/);
  assert.ok(!/undefined|null|NaN/.test(m.subject + b));
});

test('報告メール（客先向け）：あいさつと宛先が変わり、社内の TODO・会社別の人数は入らない。宛先を入れれば、その名前になる', () => {
  const s = sampleSite();
  Object.assign(s.info, { koji: 'K工事', kyaku: 'サンプル物流株式会社', kyakuTanto: '設備課 佐藤', tanto: '施工 花子', sekosha: '株式会社テスト施工' });
  s.daily[0].date = '2026-12-23'; s.daily[0].issues = '';
  s.todos.push({ no: 99, content: '社内の宿題', tanto: '山田', due: '2026-12-01', status: '対応中' });
  const b = reportMail(s, { date: '2026-12-23', kind: 'kyaku', todayIso: '2026-12-23' }).body;
  assert.match(b, /^サンプル物流株式会社\n設備課 佐藤 様\n\nいつもお世話になっております。株式会社テスト施工の施工 花子です。\n/);
  assert.match(b, /下記のとおりご報告いたします。/);
  assert.match(b, /作業者：\d+名\n/);
  assert.ok(!b.includes('社内の宿題') && !b.includes('TODO'));
  assert.match(b, /以上、よろしくお願いいたします。/);
  assert.match(reportMail(s, { date: '2026-12-23', kind: 'kyaku', to: '設備課 部長' }).body, /^サンプル物流株式会社\n設備課 部長 様\n/);
  assert.match(reportMail(s, { date: '2026-12-23', to: '山田課長 殿' }).body, /^山田課長 殿\n/);
});

test('報告メール：日報のない日・工程表のない現場でも作れる。対象日の候補は、日報のある日（新しい順）', () => {
  const s = sampleSite(); s.daily[0].date = '2026-12-23';
  const b = reportMail(s, { date: '2026-12-24', todayIso: '2026-12-24' }).body;
  assert.match(b, /■ 作業内容\nこの日の日報は、まだありません。/);
  const e = newSite();
  const m = reportMail(e, { date: '2026-12-24', todayIso: '2026-12-24' });
  assert.equal(m.subject, '【作業報告】（工事名称なし）　12/24（木）');
  assert.ok(!m.body.includes('■ 工程の進捗') && !/undefined|null|NaN/.test(m.body));
  s.daily.push({ ...s.daily[0], id: 'x', date: '2026-12-25' }, { ...s.daily[0], id: 'y', date: '' });
  assert.deepEqual(reportDates(s), ['2026-12-25', '2026-12-23']);
});

test('報告メール：送信者を入れると、あいさつと署名がその名前になる（空なら、現場情報の当社担当）', () => {
  const s = sampleSite(); Object.assign(s.info, { tanto: '施工 花子', sekosha: '' });
  const d = s.daily[0].date;
  const a = reportMail(s, { date: d, from: '送信 太郎' }).body;
  assert.match(a, /お疲れ様です。株式会社APT 送信 太郎です。/); assert.match(a, /-- \n株式会社APT\n送信 太郎$/); assert.ok(!a.includes('施工 花子です'));
  const k = reportMail(s, { date: d, from: ' 送信 太郎 ', kind: 'kyaku' }).body;
  assert.match(k, /いつもお世話になっております。株式会社APTの送信 太郎です。/);
  assert.match(reportMail(s, { date: d, from: '  ' }).body, /株式会社APT 施工 花子です。[\s\S]*\n施工 花子$/);
});

test('時間刻みの工程表：日数が多いときは、日付の見出しを2段にする（細い枠で、日付・曜日が切れないように）', () => {
  const mk = n => { const s = newSchedule('工程表', 'hour'); s.tasks.push(newTask({ name: 'a', sd: '2026-12-26', st: '09:00', ed: addDays('2026-12-26', n - 1), et: '12:00' })); return R.ganttTable(s); };
  assert.match(mk(3), /<th class="day" colspan="9">1日目　12\/26（土）<\/th>/); assert.ok(!mk(3).includes('hr tight'));
  assert.match(mk(10), /<th class="day" colspan="9">1日目<br>12\/26（土）<\/th>/); assert.match(mk(10), /<th class="day" colspan="9">10日目<br>1\/4（月）<\/th>/);
  assert.match(mk(10), /<th class="hr tight">9<\/th>/);
});

test('サンプル：最初の工程表は「施工管理工程表」の形（1日刻み・予定と実績）で、受け取った工程表の作業 11 件が入っている', () => {
  const s = sampleSite(), g = s.schedules[0], h = s.schedules[1];
  assert.deepEqual([g.unit, g.name, h.unit, h.name], ['day', '工程表', 'hour', '工程表（時間刻み）']);
  const names = ['レール搬入', 'レール交換・芯出し', '従動側組み換え・復旧', '駆動側組み換え・復旧', '既設レール搬出', '既設レール カット作業', '昇降装置工事', '従動側盤解線', '駆動側盤解線', '走行・昇降 位置学習', '本稼働立会'];
  assert.deepEqual(g.tasks.map(t => t.name), names); assert.deepEqual(h.tasks.map(t => t.name), names);
  assert.deepEqual(g.tasks.map(t => [t.sd, t.ed]), h.tasks.map(t => [t.sd, t.ed])); // 日付は、時間刻みの工程表と同じ
  assert.deepEqual([...new Set(g.tasks.map(t => t.kubun))], ['機械工事', '電気・制御', '本稼働立会']);
  // 予定人員（工程から自動集計）が、受け取った工程表の総人数と合う（最終日の立会は、人員に数えない）
  assert.deepEqual(['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(d => S.planPeople(g, d)), [9, 8, 8, 8, 8, 6, 6, 6, 6, 0]);
  assert.deepEqual(h.crew.map(c => c.people), [9, 8, 8, 8, 8, 6, 6, 6, 6, 3]);
  const k = S.scheduleKpi(s, g, '2026-12-26');
  assert.deepEqual([k.base, k.late, k.next.name, k.next.date], ['2026-12-26', 0, '本稼働立会', '2027-01-04']);
  assert.equal(g.notes.length, 9); assert.deepEqual(g.notes, h.notes);
  const html = R.scheduleHtml(s, g);
  assert.match(html, /施工管理工程表/); assert.match(html, /レール交換・芯出し[\s\S]*本稼働立会/);
});

test('報告メール：メールアプリで開く URL（mailto）。宛先はアドレスの形のものだけ、改行は CRLF、長すぎるときは本文を入れない', () => {
  const m = mailtoUrl({ to: 'a.b@example.co.jp, 佐藤様 ; c+d@example.com', subject: '【作業報告】A工事　12/26（土）', body: '1行め\n2行め & 3=4' });
  assert.equal(m.url, `mailto:a.b@example.co.jp,c+d@example.com?subject=${encodeURIComponent('【作業報告】A工事　12/26（土）')}&body=${encodeURIComponent('1行め\r\n2行め & 3=4')}`);
  assert.deepEqual([m.body, m.to], [true, ['a.b@example.co.jp', 'c+d@example.com']]);
  assert.ok(!/[\s&]3=4/.test(m.url) && !m.url.includes('佐藤'));                       // 記号・日本語は、そのままでは入らない
  // 宛先なし・本文なしでも開ける
  assert.equal(mailtoUrl({ subject: 'x' }).url, 'mailto:?subject=x&body=');
  assert.deepEqual(mailtoUrl({ to: 'x@y, <script>@a.b, a@b.c' }).to, ['a@b.c']);
  // 長い本文（日本語は1文字が9文字になる）：本文を入れず、宛先と件名だけ
  const long = mailtoUrl({ to: 'a@b.co.jp', subject: '件名', body: 'あ'.repeat(300) });
  assert.deepEqual([long.body, long.url], [false, `mailto:a@b.co.jp?subject=${encodeURIComponent('件名')}`]);
  assert.equal(mailtoUrl({ subject: '件名', body: 'あ'.repeat(300) }, 5000).body, true);
});

// ── Ver1.15：作業指示書・KYシート（社内の様式の並び）、日報の写真、資料の Excel・PDF ──
import * as F from '../src/core/forms.js';
import * as FX from '../src/core/forms_xlsx.js';
import { migrateBody, KY_GYOMU, SHIJI_CHUI } from '../src/core/templates.js';
import { imagesToPdf, pageSlices, traceRects, pageContent } from '../src/core/pdf.js';
import { bundleJobs } from '../src/core/bundle.js';
import { PHOTO_MAX } from '../src/core/daily.js';

const tplDoc = (site, tpl, opt) => { const d = newDoc({ group: 'shiryo', type: TEMPLATES[tpl].type, title: TEMPLATES[tpl].name, tpl, body: newBody(tpl, site, opt), date: '2026-12-25' }); d.no = autoDocNo(site.docs, d.type); site.docs.push(d); return d; };

test('作業指示書：様式の並び（題・現場名・作業名・作業日・作成日・押印欄・時間割の枠）で出る', () => {
  const s = sampleSite(), d = s.docs.find(x => x.tpl === 'shiji');
  const html = R.docHtml(s, d);
  assert.match(html, /【　作　業　指　示　書　】/);
  assert.match(html, /<th>現場名<\/th><td>サンプル物流株式会社　第一物流センター<\/td><th>作業名<\/th><td>走行レール交換（1日目）<\/td>/);
  assert.match(html, /<th>作業日<\/th><td>2026年12月26日（土）<\/td><th>作成日<\/th><td>2026年12月25日<\/td>/);
  assert.match(html, /<th>現場責任者<\/th><th>作 成 者<\/th>/);
  assert.match(html, /<th colspan="2">作　業　時　間<\/th><th rowspan="2">場所、作業内容 等<\/th><th rowspan="2">作　　業　　者<\/th><th rowspan="2">特記事項、安全対策<\/th>/);
  assert.match(html, /<th>作業責任者<\/th><th>人　員<\/th>/);
  // 1枠：上に時間、下に作業責任者と人員。右の3つの欄は2行ぶん
  assert.match(html, /<td class="time" colspan="2">9：00 ～ 10：00<\/td><td class="work" rowspan="2">【搬入口〜クレーン通路】<br>・レール搬入（フォークリフト）<\/td>/);
  assert.match(html, /<td class="leader">現場 太郎<\/td><td class="nin">5<span>名<\/span><\/td>/);
  assert.equal((html.match(/class="time"/g) || []).length, d.cur.body.rows.length); // 枠は、入れた行の数だけ（空の枠は出さない）
  assert.ok(html.includes(SHIJI_CHUI));
  assert.ok(!html.includes('undefined') && !html.includes('NaN'));
  assert.equal(F.shijiTime('9:00〜10:30'), '9：00 ～ 10：30');
  assert.equal(F.shijiTime('13:00-17:00'), '13：00 ～ 17：00');
  assert.equal(F.shijiTime(''), '：　　～　　：');
  // 複数日：日の見出しが、枠の上に通しで入る
  d.cur.body.rows[2].day = '2日目（2026年12月27日）';
  assert.match(R.docHtml(s, d), /<tr class="day"><td colspan="5">2日目（2026年12月27日）<\/td><\/tr><tr><td class="time" colspan="2">10：00 ～ 17：00/);
  // 何も入れていなければ、手書き用に4枠
  d.cur.body.rows = [];
  assert.equal((R.docHtml(s, d).match(/class="time"/g) || []).length, 4);
  // 利用者の文字は、そのまま HTML にしない
  d.cur.body.rows = [{ work: '<b>x</b>', leader: 'A&B' }];
  assert.ok(R.docHtml(s, d).includes('&lt;b&gt;x&lt;/b&gt;') && R.docHtml(s, d).includes('A&amp;B'));
});

test('作業指示書：下書きは、時間刻みの工程表のその日の作業（時刻つき）。前の版の「必要資格」は特記事項へ移る', () => {
  const s = sampleSite();
  const b = newBody('shiji', s, { date: '2026-12-26' });
  assert.equal(b.rows[0].work, '朝礼、KY活動');
  assert.ok(b.rows.some(r => r.work === 'レール搬入' && /9:00/.test(r.time) && /10:00/.test(r.time)), JSON.stringify(b.rows.map(r => [r.time, r.work])));
  assert.equal(b.chui, SHIJI_CHUI);
  for (const r of b.rows) assert.deepEqual(Object.keys(r).sort(), ['day', 'leader', 'nin', 'safety', 'time', 'work', 'workers']);
  const old = { date: '2026-12-26', sagyo: 'x', rows: [{ time: '9:00〜', leader: 'L', work: 'W', workers: '全員', shikaku: '玉掛け', safety: '足元注意' }, { time: '', leader: '', work: 'V', workers: '', shikaku: '', safety: '' }] };
  migrateBody('shiji', old);
  assert.equal(old.rows[0].safety, '必要資格：玉掛け\n足元注意');
  assert.ok(!('shikaku' in old.rows[0]) && !('shikaku' in old.rows[1]));
  assert.equal(old.chui, SHIJI_CHUI);
  const again = JSON.stringify(old); migrateBody('shiji', old);
  assert.equal(JSON.stringify(old), again);                                  // 何度呼んでも同じ
  old.chui = ''; migrateBody('shiji', old); assert.equal(old.chui, '');     // 消した注意書きは、戻さない
});

test('KYシート：様式の並びで出る。作業者名・体調状況は直筆の欄なので、いつも空欄', () => {
  const s = sampleSite(), d = s.docs.find(x => x.tpl === 'ky');
  const html = R.docHtml(s, d);
  for (const w of ['Ｋ Ｙ （危険予知）シート', '客先名', '工事名称', '作業場所', '作業年月日', '作業指揮者', '協力会社', '労災番号：', 'ヒヤリハット確認', '昼礼実施', '監督→協力会社(作業者)',
    '【どんな危険がひそんでいるか？】', '【危険に対してどうする】', '【これが危険のポイントだ】', '【私たちはこうする】', '危険・有害要因の特定', '危険・有害要因の防止策', 'ワンポイント', '指差唱和',
    '作業者名', '体調状況', '挨拶→体調確認→資格証確認→監督から一言→作業者から→各KY開始', ...KY_GYOMU]) assert.ok(html.includes(w), w);
  assert.match(html, /<th class="sh j">確認<\/th><th class="sh">現場責任者<\/th><th class="sh">作業責任者<\/th>/);
  assert.match(html, /<td class="c">2026年12月26日（土）<\/td>/);
  assert.match(html, /<td class="mk">◎<\/td><td>レールを運ぶとき、足元の段差に気づかず、つまずいて転ぶ<\/td><td class="mk">◎<\/td>/);
  assert.match(html, /ヒヤリハット確認<\/td><td class="yn"><span class="">有<\/span><\/td><td class="yn"><span class="on">無<\/span><\/td>/);   // 選んだほうに丸
  assert.match(html, /昼礼実施<\/td><td class="yn"><span class="on">有<\/span>/);
  assert.match(html, /『　足元ヨシ　』 ： 指差唱和/);
  assert.equal((html.match(/<td class="mk">/g) || []).length, 12);          // 1R・3R は、様式どおり6行（空の行も出す）
  // 作業者名・体調状況：7行、どの行も空欄で、丸も付かない（前の版で入れた名前があっても出さない）
  d.cur.body.sagyosha = [{ name: '現場 太郎', taicho: '良' }];
  const h2 = R.docHtml(s, d), tbl = h2.slice(h2.indexOf('class="ky-b"'), h2.indexOf('class="ky-flow"'));
  assert.equal((tbl.match(/<td class="w"><\/td><td class="t"><span>良<\/span><span>悪<\/span><\/td><td class="w"><\/td><td class="t"><span>良<\/span><span>悪<\/span><\/td><\/tr>/g) || []).length, 7);
  assert.ok(!tbl.includes('現場 太郎') && !tbl.includes('class="on"'));
  assert.ok(!TEMPLATES.ky.fields.some(f => f.k === 'sagyosha'));             // 画面でも入れない
  assert.ok(TEMPLATES.ky.landscape && TEMPLATES.ky.onePage && TEMPLATES.shiji.landscape);
  // 作業内容は、いつも5行（足りない行は空欄）。6つめからは5行めに続ける
  assert.equal((html.slice(html.indexOf('class="ky-t2"'), html.indexOf('class="ky-rr"')).match(/<tr>/g) || []).length, 5);
  d.cur.body.sagyo = 'a\nb\nc\nd\ne\nf';
  assert.match(R.docHtml(s, d), /<td class="c">e　f<\/td>/);
});

test('KYシート：下書き（作業場所・指揮者・協力会社・その日の作業・指名業務）。労災番号は前の KYシートから引き継ぐ', () => {
  const s = sampleSite();
  const b = newBody('ky', s, { date: '2026-12-27' });
  assert.equal(b.basho, s.info.genba); assert.equal(b.shiki, '現場 太郎'); assert.equal(b.kaisha, 'サンプル工業');
  assert.ok(b.sagyo.split('\n').includes('レール交換・芯出し') && b.sagyo.split('\n').length <= 5);
  assert.deepEqual(b.shikakusha.map(x => x.gyomu), KY_GYOMU);
  assert.equal(b.rousai, ''); assert.ok(!('sagyosha' in b));
  s.docs.find(x => x.tpl === 'ky').cur.body.rousai = '00-0-00-000000-000';
  assert.equal(newBody('ky', s, { date: '2026-12-27' }).rousai, '00-0-00-000000-000');
  // 前の版：ヒヤリハットに文が入っていたら、内容の欄へ移す
  const old = { hiyari: '搬入時に荷がずれた', rounds: [{ danger: 'x', level: 'A', mark: '◎', taisaku: 'y' }], sagyosha: '現場 太郎\n施工 花子' };
  migrateBody('ky', old);
  assert.equal(old.hiyari, ''); assert.equal(old.hiyariMemo, '搬入時に荷がずれた');
  assert.equal(old.rounds[0].level, 'A'); assert.equal(old.sagyosha, '現場 太郎\n施工 花子');   // 前の値は消さない
  assert.ok(!R.docHtml(s, { tpl: 'ky', no: 'KY-9', cur: { rev: 1, date: '2026-12-26', body: old } }).includes('施工 花子'));
});

test('施工資料（Excel）：作業指示書・KYシートは様式の並び。そのほかの型は、項目を上から順に', async () => {
  const s = sampleSite();
  const text = async d => { const sh = await X.readWorkbook(await X.toBuffer(FX.docWorkbook(s, d))); return [sh.map(x => x.name), sh[0].rows.map(r => r.join('|')).join('\n')]; };
  const [n1, a] = await text(s.docs.find(x => x.tpl === 'shiji'));
  assert.deepEqual(n1, ['作業指示書']);
  for (const w of ['【　作　業　指　示　書　】', '現場名', '作業名', '作業日', '作成日', '現場責任者', '作 成 者', '作　業　時　間', '作業責任者', '人　員', '場所、作業内容 等', '特記事項、安全対策', '9：00 ～ 10：00', '5　名', 'レール搬入（フォークリフト）', SHIJI_CHUI]) assert.ok(a.includes(w), w);
  const ky = s.docs.find(x => x.tpl === 'ky'); ky.cur.body.sagyosha = [{ name: '現場 太郎', taicho: '良' }];
  const [n2, b] = await text(ky);
  assert.deepEqual(n2, ['KYシート']);
  for (const w of ['Ｋ Ｙ （危険予知）シート', '客　先　名', '労災番号：', 'ヒヤリハット確認', '（無）', '（有）', '１Ｒ', '２Ｒ', '３Ｒ', '４Ｒ', 'チーム\n行動目標'.split('\n')[0], '『　足元ヨシ　』 ： 指差唱和', '本日の指名業務', '作業者名', '体調状況', ...KY_GYOMU]) assert.ok(b.includes(w), w);
  assert.equal((b.match(/良　　悪/g) || []).length, 14);                       // 体調状況：7行 × 2列、どれも丸なし
  assert.ok(!b.split('作業者名').pop().includes('現場 太郎'));                 // 作業者名は空欄（直筆）
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await X.toBuffer(FX.kyWorkbook(s, ky)));
  const ps = wb.worksheets[0].pageSetup;
  assert.equal(ps.orientation, 'landscape'); assert.equal(ps.fitToWidth, 1); assert.equal(ps.fitToHeight, 1);   // A4 横・1ページ
  const [n3, c] = await text(s.docs.find(x => x.tpl === 'youryou'));
  assert.deepEqual(n3, ['施工要領書']);
  for (const f of TEMPLATES.youryou.fields) assert.ok(c.includes(f.label), f.label);
  assert.ok(c.includes('改訂履歴') && c.includes('要-001'));
  for (const k of Object.keys(TEMPLATES)) assert.ok((await X.toBuffer(FX.docWorkbook(s, tplDoc(s, k, { date: '2026-12-27' })))).length > 1000, k);
  // 作業指示書：8 枠までは1ページ。それより多いときは、枠の境目（2行めの下）にだけ改ページを入れる
  const sj = s.docs.find(x => x.tpl === 'shiji'), base = sj.cur.body.rows;
  const load = async () => { const buf = await X.toBuffer(FX.shijiWorkbook(s, sj)), w = new ExcelJS.Workbook(); await w.xlsx.load(buf);
    const xml = await (await JSZip.loadAsync(buf)).file('xl/worksheets/sheet1.xml').async('string');
    return [w.worksheets[0], [...xml.matchAll(/<brk id="(\d+)"/g)].map(m => +m[1])]; };
  let [w1, brk] = await load();
  assert.equal(w1.pageSetup.fitToHeight, 1); assert.deepEqual(brk, []);
  sj.cur.body.rows = [...base, ...base, ...base].slice(0, 14);
  [w1, brk] = await load();
  assert.notEqual(w1.pageSetup.fitToHeight, 1);
  assert.ok(brk.length >= 1, JSON.stringify(brk));
  for (const id of brk) { assert.match(String(w1.getCell(id + 1, 1).value), /：.*～/); assert.ok(w1.getCell(id, 3).isMerged && w1.getCell(id, 3).master.row === id - 1); } // 改ページの次の行は、枠の1行め（時間）
  sj.cur.body.rows = base;
});

test('日報の写真：帳票の最後に2枚ずつ並ぶ。ファイルは現場ファイルに入る', async () => {
  const s = sampleSite(), d = s.daily[0];
  assert.deepEqual(newDaily('2026-12-27').photos, []);
  assert.equal(PHOTO_MAX, 4);
  assert.ok(!R.dailyHtml(s, d, 'houkoku').includes('class="ph"'));          // 写真がなければ、欄も出さない
  d.photos = [{ id: 'p1', name: 'a.jpg', cap: '搬入<状況>', w: 1600, h: 1200 }, { id: 'p2', name: 'b.jpg', cap: '', w: 900, h: 1600 }];
  const html = R.dailyHtml(s, d, 'houkoku', { photos: { p1: 'data:image/jpeg;base64,AAAA' } });
  assert.match(html, /<span>写真<\/span>[\s\S]*<div class="ph"><figure><img src="data:image\/jpeg;base64,AAAA" alt=""><figcaption>搬入&lt;状況&gt;<\/figcaption><\/figure><figure><div class="noimg">（写真のファイルが見つかりません）<\/div>/);
  assert.ok(html.indexOf('class="ph"') > html.indexOf('課題等'));
  assert.ok(!R.dailyHtml(s, d, 'al').includes('class="ph"'));
  assert.deepEqual(fileIdsOf(s).filter(x => x === 'p1' || x === 'p2'), ['p1', 'p2']);   // 現場を消す・保存するときに、写真も対象になる
  const n = normalizeSite(JSON.parse(JSON.stringify({ ...s, daily: [{ ...d, photos: [null, { name: 'x' }, { id: 'p1' }] }, { id: 'z', date: '2026-12-27' }] })));
  assert.deepEqual(n.daily[0].photos, [{ id: 'p1' }]); assert.deepEqual(n.daily[1].photos, []);
  // Excel：写真が入る（2枚）。説明が下に出る
  const jpg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));
  const buf = await X.toBuffer(X.dailyWorkbook(s, d, { photos: { p1: jpg, p2: jpg } }));
  const zip = await JSZip.loadAsync(buf);
  assert.equal(Object.keys(zip.files).filter(p => /^xl\/media\/image\d+\.jpeg$/.test(p)).length, 2);
  const rows = (await X.readWorkbook(buf))[0].rows.map(r => r.join('|')).join('\n');
  assert.ok(rows.includes('写真') && rows.includes('搬入<状況>') && rows.indexOf('写真') > rows.indexOf('課題等'));
  assert.equal(Object.keys((await JSZip.loadAsync(await X.toBuffer(X.dailyWorkbook(s, d)))).files).filter(p => /^xl\/media\//.test(p)).length, 0); // ファイルがなければ、絵は入れない
  // 写真が途中でページに切れないように：短い日報は1ページに収め、長い日報は「写真」のシートに分ける
  const one = new ExcelJS.Workbook(); await one.xlsx.load(buf);
  assert.deepEqual(one.worksheets.map(w => w.name), ['日報', '現場用日報']); assert.equal(one.worksheets[0].pageSetup.fitToHeight, 1);
  d.work = Array.from({ length: 40 }, (_, k) => `・作業${k + 1}`).join('\n');
  const two = new ExcelJS.Workbook(); await two.xlsx.load(await X.toBuffer(X.dailyWorkbook(s, d, { photos: { p1: jpg, p2: jpg } })));
  assert.deepEqual(two.worksheets.map(w => w.name), ['日報', '写真', '現場用日報']);
  assert.equal(two.worksheets[0].getImages().length, 0); assert.equal(two.worksheets[1].getImages().length, 2); assert.equal(two.worksheets[1].pageSetup.fitToHeight, 1);
});

test('PDF：画像を1ページに1枚ずつ置く。ページの切れ目は、行・欄の境目', () => {
  const jpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]);
  const pdf = imagesToPdf([{ w: 595.28, h: 841.89, x: 28.35, y: 28.35, iw: 538.58, ih: 400, jpeg: jpg, pw: 1436, ph: 1066 }, { w: 841.89, h: 595.28, x: 28.35, y: 28.35, iw: 785.2, ih: 100, jpeg: jpg, pw: 2094, ph: 267 }], { title: '日報' });
  const t = Buffer.from(pdf).toString('latin1');
  assert.ok(t.startsWith('%PDF-1.4\n') && t.trimEnd().endsWith('%%EOF'));
  assert.equal((t.match(/\/Type \/Page /g) || []).length, 2);
  assert.match(t, /\/Count 2 /); assert.match(t, /\/MediaBox \[0 0 595\.28 841\.89\]/); assert.match(t, /\/MediaBox \[0 0 841\.89 595\.28\]/);
  assert.match(t, /q 538\.58 0 0 400 28\.35 413\.54 cm \/Im0 Do Q/);            // 画像は、上の余白の下に置く（PDF は下が原点）
  assert.match(t, /\/Subtype \/Image \/Width 1436 \/Height 1066 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length 4 /);
  assert.match(t, /\/Title <FEFF65E55831>/);
  // 相互参照表：書いてある位置に、その番号のオブジェクトがある
  const at = +/startxref\n(\d+)\n/.exec(t)[1];
  assert.ok(t.slice(at).startsWith('xref\n0 10\n'));
  const offs = t.slice(at).split('\n').slice(2, 12).map(l => +l.slice(0, 10));
  for (let k = 1; k < 10; k++) assert.ok(t.slice(offs[k]).startsWith(`${k} 0 obj\n`), `obj ${k}`);
  assert.throws(() => imagesToPdf([]), /ページがありません/);
  // 切れ目
  assert.deepEqual(pageSlices(500, 1000), [[0, 500]]);
  assert.deepEqual(pageSlices(2500, 1000, [300, 950, 1400, 1900, 2400]), [[0, 950], [950, 1900], [1900, 2500]]);
  assert.deepEqual(pageSlices(2500, 1000, []), [[0, 1000], [1000, 2000], [2000, 2500]]);          // 境目がなければ、ページの高さで切る
  assert.deepEqual(pageSlices(2500, 1000, [100]), [[0, 1000], [1000, 2000], [2000, 2500]]);       // 上すぎる境目では切らない
  assert.deepEqual(pageSlices(1500, 1000, [900], [400]), [[0, 400], [400, 900], [900, 1500]]);
  assert.deepEqual(pageSlices(1500, 1000, [], [400])[0], [0, 400]);                              // 改ページの位置では、必ず切る
  // ひとまとまりの途中では切らない：まとまりの境目（cuts）を先に使い、中の行（fine）は、まとまりが1ページより長いときだけ
  assert.deepEqual(pageSlices(1500, 1000, [600], [], [700, 800, 900]), [[0, 600], [600, 1500]]);     // 600〜1500 のまとまりは、900 の行で切らず、まるごと次のページへ送る…
  assert.deepEqual(pageSlices(1800, 1000, [200], [], [700, 800, 900])[0], [0, 900]);                // …送っても1ページに入らない長さ（200〜1800）なら、行の境目で切る
  assert.deepEqual(pageSlices(1700, 1000, [200, 1100], [], [900]), [[0, 200], [200, 1100], [1100, 1700]]); // 上のほうでも、次のまとまりが1ページに入るなら、境目で切る
  // 作業指示書：1枠が1つのまとまり（tbody）。印刷で、枠の途中・表の行の途中でページを分けない
  const sj = sampleSite(), sd = sj.docs.find(x => x.tpl === 'shiji');
  assert.equal((R.docHtml(sj, sd).match(/<tbody class="blk">/g) || []).length, sd.cur.body.rows.length);
  assert.match(R.PRINT_CSS, /\.rp tr \{ break-inside: avoid; \}/); assert.match(R.PRINT_CSS, /\.rp \.fs-main tbody\.blk \{ break-inside: avoid; \}/);
  assert.match(R.PRINT_CSS, /\.rp \.sec \{ break-inside: avoid; \}/); assert.ok(!/break-inside: auto/.test(R.PRINT_CSS));
});

test('保存：これまでに作った資料の一覧（Excel・PDF）。現場ファイルの「資料」フォルダに入り、開くときは読まない', async () => {
  const s = sampleSite();
  const jobs = bundleJobs(s);
  const names = jobs.map(j => `${j.folder}/${j.name}`);
  assert.deepEqual(names, ['01_現場情報/現場情報', '02_工程表/工程表', '02_工程表/工程表（時間刻み）', '03_日報/日報_2026-12-26', '04_月報/工事月報_2026年12月', '05_TODO/課題管理表（TODO）', '06_台帳/施工資料台帳',
    '07_施工資料/要-001_走行レール・車輪・昇降装置交換工事 施工要領書_第1版', '07_施工資料/指-001_作業指示書（1226 走行レール交換 1日目）_第1版', '07_施工資料/KY-001_KYシート（1226）_第1版']);
  const by = n => jobs.find(j => j.name.startsWith(n));
  assert.deepEqual([by('工程表').landscape, by('工程表').paper, by('工程表').fit], [true, 'A3', true]);       // 1日刻みの工程表は、印刷と同じ A3 横・1ページ
  assert.deepEqual([by('工程表（時間刻み）').paper, by('工程表（時間刻み）').fit], ['A4', false]);
  assert.deepEqual([by('KY-001').landscape, by('KY-001').fit, by('指-001').landscape, by('指-001').fit], [true, true, true, false]);
  assert.equal(by('日報_').daily, s.daily[0]);
  for (const j of jobs) {
    const html = j.html(), wb = j.wb();
    assert.ok(html.startsWith('<div class="rp" lang="ja">') && !html.includes('undefined'), j.name);
    assert.ok((await X.toBuffer(wb)).length > 1000, j.name);
  }
  assert.match(by('日報_').html({ urls: {} }), /class="gf-title[^>]*>(<[^>]+>)*日報/);
  // 同じ名前は (2) を付ける。発行の記録があれば、通知書（PDF だけ）も出す。空の現場は、何も出さない
  s.daily.push({ ...newDaily('2026-12-26') });
  s.issues.push(newIssue(s, { docIds: [s.docs[0].id], to: 'サンプル物流株式会社' }));
  const j2 = bundleJobs(s);
  assert.ok(j2.some(j => j.name === '日報_2026-12-26(2)'));
  const iss = j2.find(j => j.folder === '08_発行');
  assert.ok(iss && iss.wb === null && iss.html().includes('図書発行通知書'));
  assert.deepEqual(bundleJobs(newSite()), []);
  // zip：資料フォルダに入る。開くときは、genba.json と files だけを読む
  const buf = await packSite(s, [{ id: 'p1', name: 'a.jpg', data: new Uint8Array([1, 2, 3]) }], [{ path: '03_日報/日報_2026-12-26.pdf', data: new Uint8Array([37, 80, 68, 70]) }, { path: '07_施工資料/a:b?.xlsx', data: new Uint8Array([1]) }]);
  const zip = await JSZip.loadAsync(buf);
  assert.deepEqual(Object.keys(zip.files).filter(p => !zip.files[p].dir).sort(), ['files/p1_a.jpg', 'genba.json', '資料/03_日報/日報_2026-12-26.pdf', '資料/07_施工資料/a_b_.xlsx'].sort());
  const back = await unpackSite(buf);
  assert.deepEqual(back.files.map(f => f.id), ['p1']);
  assert.equal(back.site.docs.length, s.docs.length);
});

// ── Ver1.16：日報の次回作業を、工程表から入れる ──
test('日報：次回作業は、その日より後で、工程表に作業が入っているいちばん近い日の作業（続きの印・重なりなし）', () => {
  const s = newSite();
  const day = newSchedule('工程表'); day.unit = 'day';
  const T = (name, sd, ed) => ({ ...newTask(), name, sd, ed: ed || sd });
  day.tasks = [T('搬入', '2026-12-25'), T('据付', '2026-12-25', '2026-12-28'), T('配線', '2026-12-28'), T('試運転', '2027-01-04'), T('', '2026-12-26'), { ...T('日付なし', ''), ed: '' }];
  const hour = newSchedule('時間刻み'); hour.unit = 'hour';
  hour.tasks = [{ ...T('据付', '2026-12-28'), st: '09:00', et: '12:00' }, { ...T('清掃', '2026-12-28'), st: '16:00', et: '17:00' }];
  s.schedules = [day, hour];
  // 12/25 の次は 12/26（据付が続く）
  assert.deepEqual(nextFromSchedule(s, '2026-12-25'), { date: '2026-12-26', names: ['据付（続き）'], text: '12/26（土）\n・据付（続き）' });
  // 12/27 の次は 12/28：据付は続き（2つの工程表にあっても1行）、配線・清掃はその日から
  assert.deepEqual(nextFromSchedule(s, '2026-12-27').names, ['据付（続き）', '配線', '清掃']);
  assert.equal(nextFromSchedule(s, '2026-12-27').text, '12/28（月）\n・据付（続き）\n・配線\n・清掃');
  // 作業のない日は飛ばす（年をまたいでも）
  assert.deepEqual(nextFromSchedule(s, '2026-12-28'), { date: '2027-01-04', names: ['試運転'], text: '1/4（月）\n・試運転' });
  // 工程より前の日からでも、最初の作業の日が出る。最後の日のあと・日付なし・工程表なしは null
  assert.equal(nextFromSchedule(s, '2026-12-01').date, '2026-12-25');
  assert.equal(nextFromSchedule(s, '2027-01-04'), null);
  assert.equal(nextFromSchedule(s, ''), null); assert.equal(nextFromSchedule(newSite(), '2026-12-25'), null);
  // 終了日が開始日より前（入れ間違い）は、開始日だけの作業として扱う
  day.tasks.push({ ...T('逆', '2026-12-30'), ed: '2026-12-20' });
  assert.deepEqual(nextFromSchedule(s, '2026-12-28').names, ['逆']);
  // サンプルの現場：12/26 の次は 12/27
  const sm = sampleSite(), nx = nextFromSchedule(sm, '2026-12-26');
  assert.equal(nx.date, '2026-12-27'); assert.ok(nx.names.includes('レール交換・芯出し（続き）') && nx.names.includes('駆動側盤解線'));
  assert.equal(new Set(nx.names.map(n => n.replace('（続き）', ''))).size, nx.names.length);   // 1日刻みと時間刻みで、同じ作業が重ならない
});

test('日報：工程表から入れる行は、まだ入っていない行だけ（2回押しても重ならない。書いた文は消さない）', () => {
  assert.deepEqual(addLines('', '・a\n・b'), ['・a\n・b', 2]);
  assert.deepEqual(addLines('・a\n自分で書いた文\n', '・a\n・b'), ['・a\n自分で書いた文\n・b', 1]);
  assert.deepEqual(addLines('・a\n・b', '・a\n・b'), ['・a\n・b', 0]);
  assert.deepEqual(addLines(' ・a ', '・a'), [' ・a ', 0]);
  assert.deepEqual(addLines('x', ''), ['x', 0]); assert.deepEqual(addLines(undefined, undefined), ['', 0]);
});

// ── Ver1.17：押印欄の「作成」に、作成者の印を自動で入れる ──
import { sealText, sealSvg, stampImage, stampCells } from '../src/core/seal.js';

test('印：名前から印の文字を決める（姓。空白がなければ4文字まで、長ければ先頭の2文字）', () => {
  assert.equal(sealText('施工 花子'), '施工'); assert.equal(sealText('施工　花子'), '施工'); assert.equal(sealText(' 佐々木 太郎 '), '佐々木');
  assert.equal(sealText('施工花子'), '施工花子'); assert.equal(sealText('長谷川太郎'), '長谷'); assert.equal(sealText('林'), '林');
  assert.equal(sealText('施工 花子（代理）'), '施工'); assert.equal(sealText('施工(代)'), '施工');
  assert.equal(sealText('Okada Taro'), 'Okada'); assert.equal(sealText('Yamamotoyama'), 'Yamamo');
  for (const v of ['', '   ', null, undefined, '（未定）']) assert.equal(sealText(v), '');
  assert.equal(sealSvg(''), ''); assert.equal(sealSvg(null), '');
  const svg = sealSvg('施工 花子');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="seal" viewBox="0 0 100 100" role="img" aria-label="印：施工"><circle [^>]*stroke="#d2302c"/);
  assert.deepEqual([...svg.matchAll(/<text [^>]*>([^<]+)<\/text>/g)].map(m => m[1]), ['施', '工']);
  assert.equal((sealSvg('林').match(/<text /g) || []).length, 1); assert.equal((sealSvg('佐々木 太郎').match(/<text /g) || []).length, 3);
  assert.equal((sealSvg('施工花子').match(/<text /g) || []).length, 4); assert.equal((sealSvg('Okada').match(/<text /g) || []).length, 1);
  assert.ok(sealSvg('<b> x').includes('&lt;b&gt;') && !sealSvg('<b> x').includes('<b>'));   // 名前の字は、そのまま絵の中に書かない
  assert.match(sealSvg('林', { px: 220 }), / width="220" height="220" /);
});

test('印：どの帳票も、押印欄の右端の欄にだけ入る（ほかの欄は空欄のまま）', () => {
  const s = sampleSite(), d = s.daily[0];
  const cells = html => { if (html.includes('<td class="st"')) return [[...html.matchAll(/<th class="sh[^>]*>([^<]*)<\/th>/g)].map(m => m[1]), [...html.matchAll(/<td class="st"[^>]*>([\s\S]*?)<\/td>/g)].map(m => (/aria-label="印：([^"]+)"/.exec(m[1]) || [, ''])[1])];   // KYシート：押印欄は、上の表の中
    const t = /<table class="(?:gf|fs)-stamp">([\s\S]*?)<\/table>/.exec(html)[1]; const [h, b] = t.split('</tr><tr>'); return [[...h.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m => m[1]), [...b.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(m => (/aria-label="印：([^"]+)"/.exec(m[1]) || [, ''])[1])]; };
  assert.deepEqual(cells(R.dailyHtml(s, d, 'houkoku')), [['ご確認', '作成'], ['', '施工']]);
  assert.deepEqual(cells(R.dailyHtml(s, d, 'al')), [['承認', '担当'], ['', '施工']]);
  assert.deepEqual(cells(R.monthlyHtml(s, '2026-12')), [['承認', '確認', '作成'], ['', '', '施工']]);
  assert.deepEqual(cells(R.scheduleHtml(s, s.schedules[0])), [['承認', '確認', '作成'], ['', '', '施工']]);
  assert.deepEqual(cells(R.scheduleHtml(s, s.schedules[1])), [['承認', '確認', '作成'], ['', '', '施工']]);
  assert.deepEqual(cells(R.docHtml(s, s.docs.find(x => x.tpl === 'youryou'))), [['承認', '確認', '作成'], ['', '', '施工']]);
  assert.deepEqual(cells(R.docHtml(s, s.docs.find(x => x.tpl === 'shiji'))), [['現場責任者', '作 成 者'], ['', '施工']]);
  assert.deepEqual(cells(R.docHtml(s, s.docs.find(x => x.tpl === 'ky'))), [['確認', '現場責任者', '作業責任者'], ['', '', '現場']]);   // KYシートも、右端の欄（サンプルの KYシートは、現場 太郎が作成）
  // 作業報告書は、統一フォーマットの「作成」欄に入る（1つだけ）
  assert.deepEqual([...R.docHtml(s, tplDoc(s, 'houkoku', { date: '2026-12-27' })).matchAll(/aria-label="印：([^"]+)"/g)].map(m => m[1]), ['施工']);
  for (const k of Object.keys(TEMPLATES).filter(x => x !== 'houkoku')) { const c = cells(R.docHtml(s, tplDoc(s, k, { date: '2026-12-27' })))[1]; assert.deepEqual([c.slice(0, -1).join(''), c.at(-1)], ['', '施工'], k); }
  for (const h of [R.infoHtml(s), R.todoHtml(s, s.todos), R.ledgerHtml(s, 'shiryo')]) assert.ok(!h.includes('class="seal"'));   // 押印欄のない帳票には出ない
  // 作成者：工程表は「作成者」の欄（空なら当社担当）、施工資料はその版の担当（空なら当社担当）
  s.schedules[0].author = '現場 太郎';
  assert.equal(cells(R.scheduleHtml(s, s.schedules[0]))[1][2], '現場');
  const y = s.docs.find(x => x.tpl === 'youryou'); y.cur.by = '協力 一郎';
  assert.equal(cells(R.docHtml(s, y))[1][2], '協力');
  // 当社担当が空なら、印も出ない（空欄のまま）
  s.info.tanto = ''; s.schedules[0].author = '';
  assert.deepEqual(cells(R.dailyHtml(s, d, 'houkoku'))[1], ['', '']); assert.deepEqual(cells(R.scheduleHtml(s, s.schedules[0]))[1], ['', '', '']);
  assert.equal(stampCells(['a', 'b', 'c'], '林').replace(/<svg[\s\S]*<\/svg>/, 'S'), '<td></td><td></td><td>S</td>');
  assert.equal(stampCells(['a'], ''), '<td></td>');
  assert.match(R.PRINT_CSS, /\.rp svg\.seal \{/);
});

test('印（Excel）：施工管理工程表・作業指示書・KYシートの、押印欄の右端に、印の絵が入る', async () => {
  const s = sampleSite();
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const media = async wb => Object.keys((await JSZip.loadAsync(await X.toBuffer(wb))).files).filter(p => /^xl\/media\/image\d+\.png$/.test(p)).length;
  const load = async wb => { const w = new ExcelJS.Workbook(); await w.xlsx.load(await X.toBuffer(wb)); return w.worksheets[0]; };
  // 工程表（1日刻み）：右上の押印欄の「作成」（右端の4列・2〜4行め）のまん中
  assert.equal(await media(X.scheduleWorkbook(s, s.schedules[0])), 0);                    // 印を渡さなければ、空欄のまま
  assert.equal(await media(X.scheduleWorkbook(s, s.schedules[0], { seal: null })), 0);
  const g = X.scheduleWorkbook(s, s.schedules[0], { seal: png });
  assert.equal(await media(g), 1);
  const gs = await load(g), gi = gs.getImages();
  assert.equal(gi.length, 1);
  const last = gs.columnCount, tl = gi[0].range.tl;
  assert.equal(gs.getCell(1, last - 3).value, '作成');
  assert.ok(tl.nativeCol >= last - 4 && tl.nativeCol <= last - 1, `列 ${tl.nativeCol}／${last}`);
  assert.ok(tl.nativeRow >= 1 && tl.nativeRow <= 3, `行 ${tl.nativeRow}`);
  assert.equal(gi[0].range.ext.width, gi[0].range.ext.height);
  assert.equal(await media(X.scheduleWorkbook(s, s.schedules[1], { seal: png })), 0);     // 時間刻みの Excel には、押印欄がない
  // 作業指示書：右上の「作 成 者」の欄（H 列）
  const sj = s.docs.find(x => x.tpl === 'shiji');
  assert.equal(await media(FX.docWorkbook(s, sj)), 0);
  const w = await load(FX.docWorkbook(s, sj, null, { seal: png })), wi = w.getImages();
  assert.equal(wi.length, 1); assert.equal(wi[0].range.tl.nativeCol, 7);
  assert.equal(w.getCell(wi[0].range.tl.nativeRow, 8).value, '作 成 者');                   // 印は、見出しのすぐ下の欄
  // KYシート：押印欄の右端（M 列・見出しのすぐ下）
  const kyd = s.docs.find(x => x.tpl === 'ky');
  assert.equal(await media(FX.docWorkbook(s, kyd)), 0);
  const kw = await load(FX.docWorkbook(s, kyd, null, { seal: png })), ki = kw.getImages();
  assert.equal(ki.length, 1); assert.equal(ki[0].range.tl.nativeCol, 12); assert.equal(ki[0].range.tl.nativeRow, 1);
  assert.equal(kw.getCell(1, 13).value, '作業責任者');
  // そのほかの型：Excel には押印欄がないので、渡しても入れない
  assert.equal(await media(FX.docWorkbook(s, s.docs.find(x => x.tpl === 'youryou'), null, { seal: png })), 0);
  // 保存の一覧：印を貼る資料には、作成者の名前が付く
  const jobs = bundleJobs(s);
  assert.deepEqual(jobs.filter(j => j.seal).map(j => [j.name.slice(0, 6), j.seal]), [['工程表', '施工 花子'], ['指-001_', '施工 花子'], ['KY-001', '現場 太郎']]);
  for (const j of jobs.filter(x => x.seal)) assert.equal(await media(j.wb({ seal: png })), 1, j.name);
  // まん中に置く計算：幅 4 列（各 20px）・高さ 2 行（各 32px）に 40px の絵 → 左から 20px、上から 12px
  const wb2 = X.book(), ws2 = X.addSheet(wb2, 't', false);
  for (let c = 1; c <= 4; c++) ws2.getColumn(c).width = 20 / 7;
  ws2.getRow(1).height = 24; ws2.getRow(2).height = 24;
  assert.equal(stampImage(wb2, ws2, png, 1, 1, 2, 4, 40), true);
  const t2 = ws2.getImages()[0].range;
  assert.deepEqual([t2.tl.nativeCol, t2.tl.nativeColOff, t2.tl.nativeRow, t2.tl.nativeRowOff, t2.ext.width], [1, 0, 0, 12 * 9525, 40]);
  assert.equal(stampImage(wb2, ws2, null, 1, 1, 2, 4), false); assert.equal(stampImage(wb2, ws2, new Uint8Array(0), 1, 1, 2, 4), false);
});

// ── Ver1.19：印刷物の折り返し。日付・時刻・数量などのひとまとまりを、行の途中で切らない ──
import { keepWhole } from '../src/core/nobreak.js';
import { gridSheet, gridLines } from '../src/core/grid_xlsx.js';

test('折り返し：日付・時刻・数量は、ひとまとまりで囲む（文字そのものは変えない）', () => {
  const nb = s => [...keepWhole(s).matchAll(/<nobr>([^<]*)<\/nobr>/g)].map(m => m[1]);
  // 日付（曜日つき・年つき）、時刻の範囲、短い日付の範囲
  assert.deepEqual(nb('搬入は12/21（月）までに実施'), ['12/21（月）']);
  assert.deepEqual(nb('2026年12月26日（土）晴'), ['2026年12月26日（土）']);
  assert.deepEqual(nb('12月26日に搬入、2026年12月の月報、2026年度'), ['12月26日', '2026年12月', '2026年度']);
  assert.deepEqual(nb('9:00〜17:30 作業'), ['9:00〜17:30']);
  assert.deepEqual(nb('工期 12/26〜12/28'), ['12/26〜12/28']);
  assert.deepEqual(nb('9:00 〜 10:00 朝礼'), ['9:00 〜 10:00']);                               // 「〜」の前後に空白があっても、短い範囲はひとまとまり
  assert.deepEqual(nb('12/26(土)〜12/28(月)'), ['12/26(土)〜', '12/28(月)']);               // 長い範囲は、「〜」のあとでだけ分かれる
  assert.deepEqual(nb('2026年12月26日 〜 2027年01月04日'), ['2026年12月26日 〜', '2027年01月04日']);
  assert.deepEqual(nb('9：00 ～ 10：00'), ['9：00 ～ 10：00']);                                   // 作業指示書の時間（全角の「：」）
  assert.deepEqual(nb('2026/12/26（土）'), ['2026/12/26（土）']);
  // 数と単位、「第」「約」など
  assert.deepEqual(nb('第2版　作業員5名　1日目　3台　約30分　2号機　10か所　No.3'), ['第2版', '5名', '1日目', '3台', '約30分', '2号機', '10か所']);
  assert.deepEqual(nb('1,500円　0.5倍　100％'), ['1,500円', '0.5倍', '100％']);
  // もともと途中で折り返さないもの（半角の英数字・記号だけ）は、囲まない
  // 前後の括弧・句読点は、いっしょに囲む（「（」が行の終わりに、「）」「、」が行の頭に来ない）
  assert.deepEqual(nb('搬入（12/26）、作業員5名（第2版）。「9:00〜10:30」に実施、予備は3台。'), ['（12/26）、', '5名', '（第2版）。', '「9:00〜10:30」', '3台。']);
  assert.equal(keepWhole('(12/26), 3,500mm.'), '(12/26), 3,500mm.');                         // 半角だけなら、そのまま
  // 番号：「-」のあとで切らない（長すぎるものは囲まない）
  assert.deepEqual(nb('E26-999 KY-001 要-001 指-012 A-12 ABC-1234 2026-12-26 3-5名'), ['E26-999', 'KY-001', '要-001', '指-012', 'A-12', 'ABC-1234', '2026-12-26', '3-5名']);
  assert.deepEqual(nb('ABCDEFGHIJ-0123456789-X'), []);
  for (const s of ['12/26', '9:00', '3,500mm', '100%', '26', 'M16', 'No.3']) assert.equal(keepWhole(s), s, s);
  // 文字は変えない（囲みを外すと、元のまま）
  const src = '搬入は12/21（月）9:00〜10:30、作業員5名（第2版）。<br>次回：12/27（日）';
  assert.equal(keepWhole(src).replace(/<\/?nobr>/g, ''), src);
  assert.equal(keepWhole(''), ''); assert.equal(keepWhole(null), ''); assert.equal(keepWhole('文字だけ'), '文字だけ');
});

test('折り返し：タグの中・文字参照・印の絵には手を入れない。長い英数字には、折り返せる所を入れる', () => {
  assert.equal(keepWhole('<td class="c12月" data-x="5名">A</td>'), '<td class="c12月" data-x="5名">A</td>');
  assert.equal(keepWhole('<td>A &amp; B &#39;5名&#39; &lt;1日目&gt;</td>'), '<td>A &amp; B &#39;<nobr>5名</nobr>&#39; &lt;<nobr>1日目</nobr>&gt;</td>');
  const svg = '<svg viewBox="0 0 9 9"><text x="1">第2版</text></svg>';
  assert.equal(keepWhole(`<td>${svg}第2版</td>`), `<td>${svg}<nobr>第2版</nobr></td>`);
  assert.equal(keepWhole('<style>.a::before{content:"5名"}</style><p>5名</p>'), '<style>.a::before{content:"5名"}</style><p><nobr>5名</nobr></p>');
  // 長い英数字（URL など）：16文字ごとに折り返せる（欄の幅をはみ出さない）。短いものは、そのまま
  const url = 'https://example.com/abcdefghij/klmnopqrst/uvwxyz0123456789';
  const out = keepWhole(`<td>${url}</td>`);
  assert.equal(out.replace(/<wbr>/g, ''), `<td>${url}</td>`);
  assert.ok(out.split('<wbr>').every(x => x.replace(/<[^>]+>/g, '').length <= 16) && out.includes('<wbr>'));
  assert.equal(keepWhole('<td>abcdefghijklmnopqrstuvwx</td>'), '<td>abcdefghijklmnopqrstuvwx</td>');   // 24 文字までは入れない
});

test('折り返し：帳票の全部に入っている。表の欄で、どこでも折り返す決まり（break-all）は使わない', () => {
  const s = sampleSite(), d = s.daily[0];
  assert.ok(!/break-all/.test(R.PRINT_CSS));
  assert.match(R.PRINT_CSS, /\.rp \{[^}]*line-break: strict;[^}]*overflow-wrap: break-word;/);
  assert.match(R.PRINT_CSS, /@supports \(word-break: auto-phrase\) \{ \.rp \{ word-break: auto-phrase; \} \}/);   // 日本語は文節で折り返す（Chrome・Edge）
  assert.match(R.PRINT_CSS, /\.rp nobr \{ display: inline-block; width: max-content; max-width: 100%; white-space: inherit; \}/);   // 欄より長いときだけ、中で折り返す
  const all = [R0.infoHtml(s), R0.scheduleHtml(s, s.schedules[0]), R0.scheduleHtml(s, s.schedules[1]), R0.dailyHtml(s, d, 'houkoku'), R0.dailyHtml(s, d, 'al'),
    R0.monthlyHtml(s, '2026-12'), R0.todoHtml(s, s.todos), R0.ledgerHtml(s, 'shiryo'), ...s.docs.map(x => R0.docHtml(s, x))];
  for (const h of all) {
    assert.match(h, /^<div class="rp" lang="ja">/);
    assert.ok(h.includes('<nobr>'), h.slice(0, 60));
    assert.ok(!/<nobr>[^<]*<nobr>/.test(h));                                       // 二重に囲まない
    assert.ok(!/<[^>]*<nobr>/.test(h.replace(/<svg[\s\S]*?<\/svg>/g, '')));        // タグの中に入り込まない
  }
  assert.ok(R0.dailyHtml(s, d, 'houkoku').includes('<nobr>2026年12月26日（土）</nobr>'));
  assert.ok(R0.dailyHtml(s, d, 'houkoku').includes('<nobr>（9:00〜10:00）</nobr>'));   // 作業内容の時刻（括弧ごと）
  assert.ok(R0.docHtml(s, s.docs.find(x => x.tpl === 'ky')).includes('aria-label="印：現場"'));   // 印の絵は、そのまま
});

// ── Ver1.19：報告メールの件名・本文に、工事名称（物件名）を入れる ──
test('報告メール：件名に会社名＋現場名と工事名称、本文の頭に「工事名称」「現場」の行が入る（社内向け・客先向け）', () => {
  const s = fixtureSite();
  Object.assign(s.info, { koji: '2号機 昇降ワイヤ交換工事', kyaku: 'サンプル物流株式会社', genba: '第一物流センター', tanto: '施工 花子', sekosha: '' });
  s.daily[0].date = '2026-12-23';
  const m = reportMail(s, { date: '2026-12-23', todayIso: '2026-12-23' });
  assert.equal(m.subject, '【作業報告】サンプル物流株式会社 第一物流センター　2号機 昇降ワイヤ交換工事　12/23（水）');
  assert.match(m.body, /下記のとおり報告します。\n\n工事名称：2号機 昇降ワイヤ交換工事\n現場：サンプル物流株式会社 第一物流センター\n\n■ 作業内容\n/);
  const k = reportMail(s, { date: '2026-12-23', kind: 'kyaku', todayIso: '2026-12-23' });
  assert.equal(k.subject, '【作業報告】サンプル物流株式会社 第一物流センター　2号機 昇降ワイヤ交換工事　12/23（水）');
  assert.match(k.body, /下記のとおりご報告いたします。\n\n工事名称：2号機 昇降ワイヤ交換工事\n現場：第一物流センター\n\n■ 作業内容\n/);   // 客先向けは、現場名だけ
  // 工事名称が空：件名は会社名＋現場名、本文は「現場」の行だけ。どれも空なら、行を出さない
  s.info.koji = '';
  const g = reportMail(s, { date: '2026-12-23', todayIso: '2026-12-23' });
  assert.equal(g.subject, '【作業報告】サンプル物流株式会社 第一物流センター　12/23（水）');
  assert.match(g.body, /報告します。\n\n現場：サンプル物流株式会社 第一物流センター\n\n■ 作業内容\n/);
  assert.ok(!g.body.includes('工事名称：'));
  // 現場名が空：件名は会社名と工事名称。工事名称に現場名が入っているときは、重ねない。会社名が空なら、現場名と工事名称
  Object.assign(s.info, { koji: '2号機 昇降ワイヤ交換工事', genba: '' });
  assert.equal(reportMail(s, { date: '2026-12-23' }).subject, '【作業報告】サンプル物流株式会社　2号機 昇降ワイヤ交換工事　12/23（水）');
  Object.assign(s.info, { koji: '第一物流センター 2号機 昇降ワイヤ交換工事', genba: '第一物流センター' });
  assert.equal(reportMail(s, { date: '2026-12-23' }).subject, '【作業報告】サンプル物流株式会社　第一物流センター 2号機 昇降ワイヤ交換工事　12/23（水）');
  Object.assign(s.info, { koji: '2号機 昇降ワイヤ交換工事', kyaku: '', genba: '第一物流センター' });
  assert.equal(reportMail(s, { date: '2026-12-23' }).subject, '【作業報告】第一物流センター　2号機 昇降ワイヤ交換工事　12/23（水）');
  Object.assign(s.info, { kyaku: '', genba: '' });
  assert.equal(reportMail(s, { date: '2026-12-23' }).subject, '【作業報告】2号機 昇降ワイヤ交換工事　12/23（水）');
  Object.assign(s.info, { koji: '', kyaku: '', genba: '' });
  const n = reportMail(s, { date: '2026-12-23', todayIso: '2026-12-23' });
  assert.equal(n.subject, '【作業報告】（工事名称なし）　12/23（水）');
  assert.match(n.body, /報告します。\n\n■ 作業内容\n/);
  assert.ok(!/undefined|null/.test(n.subject + n.body + g.body + k.body + m.body));
});

// ── Ver1.22：本文が長いときも、メールアプリに本文が入る（下書きファイル .eml） ──
test('下書きファイル（.eml）：宛先・件名・本文が入り、開くと「送る前のメール」として開く', () => {
  const dec = b64 => Buffer.from(b64, 'base64').toString('utf8');
  const subject = '【作業報告】サンプル物流株式会社 第一物流センター　走行レール・車輪・昇降装置交換工事　12/26（土）';
  const body = '関係者各位\n\nお疲れ様です。\n' + '■ 作業内容：レール交換（3,500mm）😀\n'.repeat(40) + '以上';
  const eml = mailEml({ to: 'a.b@example.co.jp, 佐藤様 ; c+d@example.com', subject, body });
  assert.ok(eml.startsWith('X-Unsent: 1\r\n'));                      // 送る前のメール（下書き）として開く目印
  assert.ok(!/[^\r]\n/.test(eml) && !/\r(?!\n)/.test(eml));           // 行の終わりは、全部 CRLF
  assert.ok(!/[^\x00-\x7f]/.test(eml));                              // 中身は半角だけ（日本語は、符号にして入れる）
  assert.ok(eml.split('\r\n').every(l => l.length <= 76));
  const [head, text] = eml.split('\r\n\r\n');
  assert.match(head, /^To: a\.b@example\.co\.jp, c\+d@example\.com$/m);   // アドレスの形でないものは入れない
  assert.match(head, /^MIME-Version: 1\.0$/m);
  assert.match(head, /^Content-Type: text\/plain; charset=UTF-8$/m);
  assert.match(head, /^Content-Transfer-Encoding: base64$/m);
  assert.ok(!/^(From|Date|Bcc|Cc):/m.test(head));                      // 送信者・日時は、メールアプリが入れる
  // 件名：長いので、いくつかに分けて入る。つなぐと、元の件名
  const words = [...head.match(/^Subject: [\s\S]*?(?=\r\n\S)/m)[0].matchAll(/=\?UTF-8\?B\?([A-Za-z0-9+\/=]+)\?=/g)].map(m => m[1]);
  assert.ok(words.length >= 2);
  assert.ok(words.every(w => !dec(w).includes('\ufffd')));             // 文字の途中では分けない
  assert.equal(words.map(dec).join(''), subject);
  assert.equal(dec(text.replace(/\r\n/g, '')), body.replace(/\n/g, '\r\n'));   // 本文：そのまま（絵文字も。改行は CRLF）
  // 宛先なし・件名なし・本文なしでも、形は崩れない
  const e0 = mailEml({});
  assert.ok(e0.startsWith('X-Unsent: 1\r\nSubject: \r\nMIME-Version: 1.0\r\n') && !/^To:/m.test(e0) && e0.endsWith('\r\n\r\n'));
  assert.ok(!/^To:/m.test(mailEml({ to: 'x@y, <script>@a.b' })));
  assert.match(mailEml({ subject: 'Report 12/26' }), /^Subject: Report 12\/26$/m);   // 半角だけの件名は、そのまま
  // 行を足す文字（改行）は、件名に入れない
  assert.ok(!/^Bcc:/m.test(mailEml({ subject: 'x\r\nBcc: evil@example.com' })));
});

// ── Ver1.22：保存の PDF の罫線は、絵ではなく「塗りの長方形」で描く（どの倍率でも同じ太さ） ──
test('PDF の罫線：罫線だけの絵から、色ごとの長方形を取り出す', () => {
  const W = 12, H = 9, d = new Uint8ClampedArray(W * H * 4);
  const px = (x, y, [r, g, b], a = 255) => { const k = (y * W + x) * 4; d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = a; };
  const G = [166, 166, 166], N = [31, 56, 100];
  for (let x = 0; x < W; x++) { px(x, 2, G); px(x, 3, G); }                    // 横線（太さ2）：端から端まで
  for (let y = 0; y < H; y++) { px(4, y, G); px(5, y, G); }                    // 縦線（太さ2）：横線と交わる
  for (let x = 8; x < 12; x++) px(x, 7, N);                                    // 色の違う横線
  px(0, 8, G, 100);                                                            // うすい点（にじみ）は捨てる
  px(1, 8, [165, 167, 166], 200);                                              // 少し濃いにじみは、近い色にまとめて拾う
  const r = traceRects(d, W, H);
  assert.deepEqual(r, [
    [4, 0, 2, 2, 0xa6a6a6],      // 縦線の上
    [0, 2, 12, 2, 0xa6a6a6],     // 横線（交わる所も、横線の側に入る）
    [4, 4, 2, 5, 0xa6a6a6],      // 縦線の下
    [8, 7, 4, 1, 0x1f3864],
    [1, 8, 1, 1, 0xa6a6a6],
  ]);
  // 多すぎるとき（文字まで拾ってしまった、など）は、あきらめる（呼ぶ側は、絵のままにする）
  const n = new Uint8ClampedArray(40 * 40 * 4); for (let y = 0; y < 40; y++) for (let x = y % 2; x < 40; x += 2) n[(y * 40 + x) * 4 + 3] = 255;   // 市松模様
  assert.equal(traceRects(n, 40, 40, { max: 100 }), null);
  assert.deepEqual(traceRects(new Uint8ClampedArray(16), 2, 2), []);
});

test('PDF の罫線：1本ずつ「塗りの長方形」で描く（まとめて塗らない）。細すぎる線は、見える太さにする', () => {
  const p = { w: 595.28, h: 841.89, x: 28.35, y: 28.35, iw: 538.58, ih: 400 };
  const c = pageContent(p, [[28.35, 100, 538.58, 0.75, 0xa4a4a4], [100, 28.35, 0.75, 400, 0xa4a4a4], [28.35, 200, 100, 0.2, 0x000000], [300, 300, 0.2, 0.2, 0x203864]]);
  assert.ok(c.startsWith('q 538.58 0 0 400 28.35 413.54 cm /Im0 Do Q\n'));
  assert.ok(c.includes('0.643 0.643 0.643 rg\n28.35 741.14 538.58 0.75 re f\n100 413.54 0.75 400 re f\n'));   // PDF は下が原点
  assert.ok(c.includes('0 0 0 rg\n28.35 641.59 100 0.4 re f\n'));                                             // 0.2pt の線 → 0.4pt（線の中心は同じ）
  assert.ok(c.includes('0.125 0.22 0.392 rg\n300 541.69 0.2 0.2 re f\n'));                                    // 点は、そのまま
  assert.equal((c.match(/ re f\n/g) || []).length, 4);
  assert.equal(pageContent(p, []), 'q 538.58 0 0 400 28.35 413.54 cm /Im0 Do Q');
  // 中身を渡したとき（圧縮してあるときは、その印を付ける）
  const jpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]), body = new Uint8Array([1, 2, 3, 4, 5]);
  const t = Buffer.from(imagesToPdf([{ ...p, jpeg: jpg, pw: 10, ph: 10, content: body, flate: true }])).toString('latin1');
  assert.match(t, /5 0 obj\n<< \/Filter \/FlateDecode \/Length 5 >>\nstream\n\x01\x02\x03\x04\x05\nendstream/);
  const u = Buffer.from(imagesToPdf([{ ...p, jpeg: jpg, pw: 10, ph: 10, content: new TextEncoder().encode(pageContent(p, [[0, 0, 10, 1, 0]])) }])).toString('latin1');
  assert.match(u, /5 0 obj\n<< \/Length \d+ >>\nstream\nq 538\.58 0 0 400 28\.35 413\.54 cm \/Im0 Do Q\n0 0 0 rg\n0 840\.89 10 1 re f\n\nendstream/);
});

test('印刷の罫線：4辺が同じ罫線の枠は、上の辺を別に描く（PDF で「線の長方形」にさせない）', () => {
  assert.match(R.PRINT_CSS, /\.rp \.kpi > div \{[^}]*border-top-width: 0;[^}]*\}\n\.rp \.kpi > div::before \{[^}]*border-top: 1px solid #000; \}/);
  // 4辺とも同じ罫線だと、ブラウザは PDF に「線」として描き、表の罫線（塗りの長方形）と太さ・濃さがそろわない
  const PRINT_CSS = R.PRINT_CSS;
  const rule = /\.rp \.sec, \.rp \.ph figure, \.rp \.box, \.rp \.legend i \{ border-top-width: 0; padding-top: 1px; position: relative; \}/;
  assert.match(PRINT_CSS, rule);
  assert.match(PRINT_CSS, /\.rp \.sec::before, \.rp \.ph figure::before, \.rp \.box::before, \.rp \.legend i::before \{ content: ''; position: absolute; left: -1px; right: -1px; top: 0; border-top: 1px solid #000; \}/);
  // この指定は、もとの罫線の指定より後ろにある（後ろが勝つ）
  const at = PRINT_CSS.search(rule);
  for (const sel of ['.rp .sec { display: grid;', '.rp .ph figure { margin: 0; border: 1px solid', '.rp .box { border: 1px solid', '.rp .legend i { display: inline-block;']) assert.ok(PRINT_CSS.indexOf(sel) >= 0 && PRINT_CSS.indexOf(sel) < at, sel);
  // ほかに、4辺が同じ罫線の箱を足したら、ここに足す（表のセル・丸い枠・印は除く）
  const boxes = [...PRINT_CSS.matchAll(/^([^{}\n]+)\{[^}]*[; ]border: \d[^;]*;[^}]*\}/gm)].map(m => m[1].trim()).filter(s => !/\b(th|td|table)\b/.test(s));
  for (const sel of boxes) assert.ok(/\.sec\b|figure|\.box\b|\.legend i|\.on\b|seal|stamp|\.hk\b|\.bar\b|\.g-|\.gf\b|\.pill|\.mk\b|\.kpi > div/.test(sel), `4辺の罫線の箱：${sel}`);
});

// ── 作業報告書（統一フォーマット：原紙の 1回ver／2回ver。社内の「作業報告書ルール v2」）──
import * as HK from '../src/core/houkoku.js';
import { houkokuWorkbook } from '../src/core/houkoku_xlsx.js';
import { DOC_TYPES } from '../src/core/model.js';

const hkBody = (over = {}) => ({
  hakko: '2026-12-26', kanriNo: 'E26-999', kokyaku: 'サンプル物流株式会社', tanto: '', setsubi: 'サンプル製　スタッカークレーン 1号機',
  naiyo: '地上盤タッチパネル　バックアップバッテリー交換', naiyo2: '', date1: '2026-12-22', start1: '12:00', end1: '12:40', date2: '', start2: '', end2: '',
  sagyosha: '現場 太郎', sagyo: '地上盤タッチパネルのバックアップバッテリーを交換しました。', kekka: '電源ON/OFFにて、バッテリーエラーが出ないことを確認しました。', shiunten: '',
  biko: '経過観察の程お願い致します。', buhin: [{ name: 'バッテリー', kata: 'AB-100', maker: 'サンプル電機', qty: '1' }], photos: [], ...over
});
const hkDoc = (over = {}, by = '施工 花子') => newDoc({ group: 'shiryo', type: '作業報告書', title: '作業報告書', tpl: 'houkoku', body: hkBody(over), by, date: '2026-12-26' });
const hkSite = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: 'バッテリー交換', tanto: '施工 花子' }); return s; };
const P = (id, w, h, cap) => ({ id, name: `${id}.jpg`, cap, w, h });
const P3 = [P('p1', 1600, 1200, '作業前'), P('p2', 1600, 1200, '新旧バッテリー'), P('p3', 1600, 1200, '作業後')];

test('作業報告書：1行は全角45文字まで。長い文は、句読点などの切れ目で次の行へ送る', () => {
  assert.equal(HK.zenWidth('あA1'), 2);
  assert.deepEqual(HK.wrapZen('あ'.repeat(45)), ['あ'.repeat(45)]);
  assert.deepEqual(HK.wrapZen('a'.repeat(90)), ['a'.repeat(90)]);                         // 半角は 0.5 文字
  assert.deepEqual(HK.wrapZen('あ'.repeat(46)), ['あ'.repeat(45), 'あ']);
  assert.deepEqual(HK.wrapZen('あ'.repeat(30) + '、' + 'い'.repeat(20)), ['あ'.repeat(30) + '、', 'い'.repeat(20)]);   // 切れ目（読点）のあとで送る
  assert.deepEqual(HK.wrapZen('あ'.repeat(43) + 'ABCDEF' + 'い'), ['あ'.repeat(43), 'ABCDEFい']);                   // 英数字のまとまりは切らない
  assert.deepEqual(HK.wrapZen('あ'.repeat(45) + '。'), ['あ'.repeat(44), 'あ。']);                                  // 行の頭に「。」を置かない
  const long = '走行レールの芯出しを実施し、左右の高さの差が基準の範囲に入っていることを、レベルとスケールで3回ずつ測って確認しました。そのあと、走行の試験を行いました。';
  const lines = HK.wrapZen(long);
  assert.ok(lines.length >= 2 && lines.every(l => HK.zenWidth(l) <= 45));
  assert.equal(lines.join(''), long);
  assert.deepEqual(HK.wrapZen(''), []);
});

test('作業報告書：作業時間は開始・終了から分で計算する。作業日が2日なら 2回ver', () => {
  assert.deepEqual(HK.hkDays(hkBody()), [{ date: '2026-12-22', start: '12:00', end: '12:40', min: 40 }]);
  assert.equal(HK.hkDays(hkBody({ start1: '23:30', end1: '00:10' }))[0].min, 40);            // 日をまたぐ
  assert.equal(HK.hkDays(hkBody({ end1: '' }))[0].min, null);                                // 開始・終了が無いときだけ空欄
  const two = HK.hkDays(hkBody({ date2: '2026-12-23', start2: '09:00', end2: '11:30' }));
  assert.equal(two.length, 2);
  assert.equal(two[1].min, 150);
  assert.equal(HK.hkTime('12:00'), '12時00分');
  assert.equal(HK.hkTime('09:05'), '9時05分');
  assert.equal(HK.hkTime(''), '');
});

test('作業報告書：作業者は 1回ver 6名・2回ver 8名まで。超えたら「他○名」', () => {
  const names = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  assert.deepEqual(HK.hkWorkers({ sagyosha: names.slice(0, 6).join('\n') }, 1), names.slice(0, 6));
  assert.deepEqual(HK.hkWorkers({ sagyosha: names.slice(0, 7).join('\n') }, 1), [...names.slice(0, 5), '他2名']);
  assert.deepEqual(HK.hkWorkers({ sagyosha: names.join('、') }, 2), [...names.slice(0, 7), '他2名']);
  assert.deepEqual(HK.hkWorkers({ sagyosha: '' }, 1), []);
});

test('作業報告書：詳細は「作業内容 → 作業結果 → 備考 → 使用部品」の順。記入が無い見出しは作らない', () => {
  const s = HK.hkSections(hkBody());
  assert.deepEqual(s.map(x => x.title), ['作業内容', '作業結果', '備考', '使用部品']);
  assert.deepEqual(s[3].items, [{ sub: false, lines: ['バッテリー　／　型式：AB-100　／　メーカー：サンプル電機　／　数量：1'] }]);
  assert.deepEqual(HK.hkSections(hkBody({ biko: ' \n', buhin: [{ name: '', kata: '', maker: '', qty: '' }] })).map(x => x.title), ['作業内容', '作業結果']);
  // 試運転をしたときだけ、決まった文で締める（もう書いてあれば足さない）
  const k = HK.hkSections(hkBody({ shiunten: 'した' }))[1].items;
  assert.equal(k.at(-1).lines[0], '試運転にて正常動作を確認した為、作業完了としております。');
  assert.equal(k.length, 2);
  assert.equal(HK.hkSections(hkBody({ shiunten: 'した', kekka: '試運転にて正常動作を確認した為、作業完了としております。' }))[1].items.length, 1);
  assert.deepEqual(HK.hkSections(hkBody({ shiunten: 'した', kekka: '' })).map(x => x.title), ['作業内容', '作業結果', '備考', '使用部品']);
  // 1行に1つ。頭の「・」は付け直す。字下げした行は、前の行の続き（「・」を付けない）。「◎ 2号機」は、号機の見出し
  const it = HK.hkSections(hkBody({ sagyo: '◎ 2号機\n・カムフォロア ・・・ 1式（計4ケ）\nセンサーを交換しました。\n　型式は同じです。\n\n◎ 3号機\nケーブルを交換しました。' }))[0].items;
  assert.deepEqual(it, [
    { sub: true, lines: ['◎ 2号機'] }, { sub: false, lines: ['カムフォロア ・・・ 1式（計4ケ）'] }, { sub: false, lines: ['センサーを交換しました。', '型式は同じです。'] },
    { sub: true, lines: ['◎ 3号機'] }, { sub: false, lines: ['ケーブルを交換しました。'] }
  ]);
  // 英数字は半角にそろえる
  assert.deepEqual(HK.hkSections(hkBody({ sagyo: '電源ＯＮ／ＯＦＦを１０回確認しました。' }))[0].items[0].lines, ['電源ON／OFFを10回確認しました。']);
});

test('作業報告書：割り付け（1回ver は 13〜58行、2回ver は 17〜59行。見出しの間は1行空ける）', () => {
  const L = HK.hkLayout(hkBody());
  assert.equal(L.ver, 1); assert.equal(L.bottom, 58); assert.equal(L.over, 0);
  assert.deepEqual(L.rows.map(x => [x.r, x.kind, x.text.slice(0, 6)]), [
    [13, 'head', '作業内容'], [14, 'item', '地上盤タッチ'], [16, 'head', '作業結果'], [17, 'item', '電源ON/O'], [19, 'head', '備考'], [20, 'item', '経過観察の程'], [22, 'head', '使用部品'], [23, 'item', 'バッテリー　']
  ]);
  assert.equal(L.photo, null);
  const L2 = HK.hkLayout(hkBody({ date2: '2026-12-23' }));
  assert.equal(L2.ver, 2); assert.equal(L2.bottom, 59); assert.equal(L2.rows[0].r, 17);
  assert.deepEqual(L.pages.map(x => [x.n, x.top, x.bottom, x.more]), [[1, 13, 58, false]]);
  assert.ok(L.rows.every(x => x.p === 0)); assert.deepEqual(L.notes, []);
});

test('作業報告書：1ページに入りきらないときは、縮めずに、項目（■見出しのまとまり）の区切りで2ページ目を作る', () => {
  const many = n => Array.from({ length: n }, (_, k) => `作業${k + 1}を実施しました。`).join('\n');
  // 作業内容が 50 件：1ページ目は 13〜57 行（58 行目は「次ページへ続く」）。続きは、2ページ目の 8 行目から、見出しは「作業内容（続き）」
  const a = HK.hkLayout(hkBody({ sagyo: many(50) }));
  assert.equal(a.over, 0); assert.equal(a.bottom, 58);                              // 1ページ目は、原紙の行数のまま（縮めない）
  assert.deepEqual(a.pages.map(x => [x.n, x.top, x.bottom, x.more]), [[1, 13, 58, true], [2, 8, 57, false]]);
  const p1 = a.rows.filter(x => x.p === 0), p2 = a.rows.filter(x => x.p === 1);
  assert.deepEqual([p1[0].r, p1[0].kind, p1[0].text], [13, 'head', '作業内容']);
  assert.deepEqual([p1.at(-2).r, p1.at(-2).text], [57, '作業44を実施しました。']);
  assert.deepEqual([p1.at(-1).r, p1.at(-1).kind, p1.at(-1).text], [58, 'note', '（次ページへ続く）']);
  assert.deepEqual(p2.slice(0, 2).map(x => [x.r, x.kind, x.text]), [[8, 'head', '作業内容（続き）'], [9, 'item', '作業45を実施しました。']]);
  assert.deepEqual(p2.filter(x => x.kind === 'head').map(x => [x.r, x.text]), [[8, '作業内容（続き）'], [16, '作業結果'], [19, '備考'], [22, '使用部品']]);
  assert.ok(p2.every(x => x.r >= 8 && x.r <= 57) && !p2.some(x => x.kind === 'note'));
  assert.equal(a.rows.filter(x => x.kind !== 'note' && x.kind !== 'head').length, 50 + 3);   // 文は、1行も落とさない
  assert.ok(a.notes.some(x => /2ページに分けて/.test(x))); assert.deepEqual(a.warns, []);
  // ページの6割より下で、次の見出しが入りきらないとき：見出しの手前で区切る（見出しと文を分けない）
  const b = HK.hkLayout(hkBody({ sagyo: many(34), kekka: many(12) }));
  assert.deepEqual(b.rows.filter(x => x.p === 0).slice(-2).map(x => [x.r, x.kind, x.text]), [[47, 'item', '作業34を実施しました。'], [58, 'note', '（次ページへ続く）']]);
  assert.deepEqual(b.rows.filter(x => x.p === 1).slice(0, 2).map(x => [x.r, x.kind, x.text]), [[8, 'head', '作業結果'], [9, 'item', '作業1を実施しました。']]);
  // ページの上の方でも同じ：次の項目が入りきらないときは、項目の手前で区切る（項目の途中では分けない。2026年12月26日の指示）
  const c = HK.hkLayout(hkBody({ sagyo: many(10), kekka: many(40) }));
  assert.deepEqual(c.rows.filter(x => x.p === 0).map(x => [x.r, x.kind]).filter(x => x[1] !== 'item'), [[13, 'head'], [58, 'note']]);
  assert.equal(c.rows.filter(x => x.p === 0 && x.kind === 'item').at(-1).r, 23);
  assert.deepEqual(c.rows.filter(x => x.p === 1).slice(0, 2).map(x => [x.r, x.kind, x.text]), [[8, 'head', '作業結果'], [9, 'item', '作業1を実施しました。']]);
  assert.ok(!c.rows.some(x => /（続き）/.test(x.text)));
  assert.equal(c.pages.length, 2);
  // 1つの項目が1ページより長いときだけ、項目の途中で分ける。「◎ 2号機」のような区分があれば、区分の手前で区切る（区分の見出しと文を分けない）
  const go = (name, n) => `◎ ${name}\n` + many(n);
  const g = HK.hkLayout(hkBody({ sagyo: [go('1号機', 20), go('2号機', 20), go('3号機', 20)].join('\n') }));
  const g1 = g.rows.filter(x => x.p === 0), g2 = g.rows.filter(x => x.p === 1);
  assert.deepEqual(g1.filter(x => x.kind === 'sub').map(x => [x.r, x.text]), [[14, '◎ 1号機'], [35, '◎ 2号機']]);
  assert.deepEqual(g1.slice(-2).map(x => [x.r, x.kind]), [[55, 'item'], [58, 'note']]);                    // 56・57 行目は空けて、3号機は次のページへ
  assert.deepEqual(g2.slice(0, 3).map(x => [x.r, x.kind, x.text]), [[8, 'head', '作業内容（続き）'], [9, 'sub', '◎ 3号機'], [10, 'item', '作業1を実施しました。']]);
  // 区分も1ページより長いときは、文と文の間で分ける。区分の見出しを、ページの最後の行に残さない
  const g3 = HK.hkLayout(hkBody({ sagyo: many(43) + '\n' + go('2号機', 60) }));                          // 「◎ 2号機」が 57 行目（最後の行）に来る
  assert.deepEqual(g3.rows.filter(x => x.p === 0).slice(-2).map(x => [x.r, x.kind]), [[56, 'item'], [58, 'note']]);
  assert.deepEqual(g3.rows.filter(x => x.p === 1).slice(0, 3).map(x => [x.r, x.kind, x.text]), [[8, 'head', '作業内容（続き）'], [9, 'sub', '◎ 2号機'], [10, 'item', '作業1を実施しました。']]);
  assert.equal(g3.rows.filter(x => x.kind === 'item').length, 43 + 60 + 3);
  assert.equal(g3.rows.filter(x => x.kind === 'sub').length, 1);
  // 2行以上の文は、途中で分けない（まとまりごと、次のページへ）
  const long = '走行レールを交換しました。'.repeat(8);                                   // 全角 104 字 → 3 行
  const d = HK.hkLayout(hkBody({ sagyo: many(43) + '\n' + long }));
  assert.deepEqual(d.rows.filter(x => x.p === 0).slice(-2).map(x => [x.r, x.kind]), [[56, 'item'], [58, 'note']]);
  assert.deepEqual(d.rows.filter(x => x.p === 1).slice(0, 4).map(x => [x.r, x.kind]), [[8, 'head'], [9, 'item'], [10, 'cont'], [11, 'cont']]);
  // 3ページになることもある
  const e = HK.hkLayout(hkBody({ sagyo: many(120) }));
  assert.deepEqual(e.pages.map(x => [x.n, x.more]), [[1, true], [2, true], [3, false]]);
  assert.equal(e.rows.filter(x => x.kind === 'note').length, 2);
  assert.equal(e.rows.filter(x => x.kind === 'item').length, 120 + 3);
  // 2回ver：1ページ目は 17〜59 行
  const f = HK.hkLayout(hkBody({ date2: '2026-12-23', sagyo: many(50) }));
  assert.deepEqual(f.pages.map(x => [x.top, x.bottom]), [[17, 59], [8, 57]]);
  assert.deepEqual([f.rows.filter(x => x.p === 0).at(-1).r, f.rows.filter(x => x.p === 0).at(-1).kind], [59, 'note']);
});

test('作業報告書：写真は2枚1組・同じ大きさ・できるだけ大きく。最後の写真の下に2行あける', () => {
  // 4:3 の写真 3枚：31行目から。1組は 13行（見出し1行＋写真）。写真は 352×264px（原紙のマス：27×24px）
  const a = HK.hkLayout(hkBody({ photos: P3 })).photo;
  assert.equal(a.start, 31); assert.equal(a.pitch, 13); assert.equal(a.same, true); assert.equal(a.cropped, false);
  assert.deepEqual(a.list.map(p => [p.row, p.col, p.w, p.h, p.x, p.cap]), [
    [31, 2, 352, 264, 26, '状況写真①　作業前'], [31, 19, 352, 264, 26, '状況写真②　新旧バッテリー'], [44, 2, 352, 264, 26, '状況写真③　作業後']
  ]);
  assert.ok(a.list.at(-1).row + a.pitch - 1 <= 58 - 2);
  // 16:9 の写真：幅いっぱい（15列＝405px）。1組は 12行
  const b = HK.hkLayout(hkBody({ photos: P3.map(p => ({ ...p, h: 900 })) })).photo;
  assert.equal(b.pitch, 12);
  assert.deepEqual(b.list.map(p => [p.row, p.w, p.h, p.x]), [[31, 405, 227, 0], [31, 405, 227, 0], [43, 405, 227, 0]]);
  // 2回ver は 33行目から
  assert.equal(HK.hkLayout(hkBody({ date2: '2026-12-23', photos: P3 })).photo.start, 33);
  // 文が長いときは、文の下から（1行空けて）
  const c = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 16 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P3.slice(0, 2) }));
  assert.equal(c.rows.at(-1).r, 38);
  assert.equal(c.photo.start, 40);
  assert.equal(c.over, 0);
  // 縦横比が少し違う：端を切って、同じ大きさにそろえる（引き伸ばさない）
  const d = HK.hkLayout(hkBody({ photos: [P('a', 1600, 1200), P('b', 1500, 1000)] })).photo;
  assert.equal(d.same, true); assert.equal(d.cropped, true);
  assert.deepEqual(d.list.map(p => [p.w, p.h]), [[405, 270], [405, 270]]);
  assert.equal(d.base, 1.5);
  // 縦横比が大きく違う（横と縦）：切らずに、高さだけそろえて、知らせる
  const e = HK.hkLayout(hkBody({ photos: [P('a', 1600, 1200), P('b', 1200, 1600)] }));
  assert.equal(e.photo.same, false);
  assert.deepEqual(e.photo.list.map(p => [p.w, p.h, p.x]), [[405, 303, 0], [227, 303, 89]]);
  assert.ok(e.warns.some(w => /縦横比が大きく違う/.test(w)));
  // 入りきらないとき（文が長い＋写真6枚）：写真を小さくせずに、2ページ目に並べる（8 行目から。大きさは、入るかぎり大きく）
  const f = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 30 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: [...P3, ...P3].map((p, n) => ({ ...p, id: 'q' + n })) }));
  assert.equal(f.over, 0);
  assert.deepEqual(f.pages.map(x => [x.n, x.more]), [[1, true], [2, false]]);
  assert.ok(f.rows.filter(x => x.kind !== 'note').every(x => x.p === 0));           // 文は1ページ目に入っている
  assert.equal(f.photo.pitch, 15);
  assert.deepEqual(f.photo.list.map(p => [p.p, p.row, p.col, p.w, p.h]), [[1, 8, 2, 405, 303], [1, 8, 19, 405, 303], [1, 23, 2, 405, 303], [1, 23, 19, 405, 303], [1, 38, 2, 405, 303], [1, 38, 19, 405, 303]]);
  assert.ok(f.photo.list.at(-1).row + f.photo.pitch - 1 <= 57 - 2);
  assert.ok(f.notes.some(w => /2ページ/.test(w)));
  assert.ok(HK.hkLayout(hkBody({ photos: P3 })).photo.list.every(p => p.p === 0));
  // 説明が無い写真は、番号だけ。8枚まで
  assert.equal(HK.hkLayout(hkBody({ photos: [P('a', 4, 3, '')] })).photo.list[0].cap, '状況写真①');
  assert.equal(HK.hkLayout(hkBody({ photos: Array.from({ length: 9 }, (_, n) => P('z' + n, 4, 3, '')) })).photo.list.length, 8);
});

test('作業報告書：ファイル名は【作業報告書】顧客名_K＋作業日＋管理No_内容_作業日', () => {
  assert.equal(HK.hkFileName(hkBody()), '【作業報告書】サンプル物流株式会社_K261222E26-999_地上盤タッチパネル　バックアップバッテリー交換_20261222');
  assert.equal(HK.hkFileName(hkBody({ kanriNo: '' })), '【作業報告書】サンプル物流株式会社_K261222_地上盤タッチパネル　バックアップバッテリー交換_20261222');
  assert.equal(HK.hkFileName(hkBody({ kanriNo: 'ｅ２６－００１', naiyo: 'A/B 盤:交換' })), '【作業報告書】サンプル物流株式会社_K261222E26-001_A・B 盤・交換_20261222'); // 管理No は半角。ファイル名に使えない文字は「・」
  assert.equal(HK.hkKanriNo('Ｅ２６ー９９９'), 'E26-999');
});

test('作業報告書：渡す前の確認（足りない項目・日付の前後・誤字など）を知らせる', () => {
  const texts = (b, by = '施工 花子') => HK.hkChecks(b, by).map(x => x.text).join('\n');
  assert.equal(HK.hkChecks(hkBody(), '施工 花子').filter(x => x.lv !== 'info').length, 0);
  assert.match(texts(hkBody({ kokyaku: '', setsubi: '', naiyo: '', date1: '', sagyo: '' })), /顧客.*設備名称.*内容.*作業日.*作業内容/s);
  assert.match(texts(hkBody({ hakko: '2026-12-21' })), /発行日が、作業日より前/);
  assert.match(texts(hkBody({ end1: '' })), /作業時間が空欄/);
  assert.match(texts(hkBody({ kanriNo: '' })), /管理No が空欄/);
  assert.match(texts(hkBody({ kanriNo: '26001' })), /「E26-001」の形/);
  assert.match(texts(hkBody({ sagyo: '基盤を交換しました。走行走行のケールを直しました。' })), /基盤.*基板/);
  assert.match(texts(hkBody({ sagyo: '基盤を交換しました。走行走行のケールを直しました。' })), /走行走行/);
  assert.match(texts(hkBody({ sagyo: '基盤を交換しました。走行走行のケールを直しました。' })), /ケール.*ケーブル/);
  assert.doesNotMatch(texts(hkBody({ sagyo: 'ケーブルと基板を交換しました。' })), /誤字/);
  assert.match(texts(hkBody({ biko: '様子見をお願いします。' })), /様子見.*経過観察/);
  assert.match(texts(hkBody({ kekka: '作業終了としております。' })), /作業終了.*作業完了/);
  assert.match(texts(hkBody({ sagyo: '事前情報\n現地確認状況' })), /トラブル報告書の見出し/);
  assert.match(texts(hkBody({ sagyosha: ['一', '二', '三', '四', '五', '六', '七'].join('\n') })), /「他2名」/);
  assert.match(texts(hkBody(), ''), /作成者/);
  assert.match(texts(hkBody({ kokyaku: 'サンプル物流株式会社 御中' })), /「御中」は、自動で付きます/);
});

// 帳票の表の形：どの行も、ちょうど 34 列ぶんある（結合のずれがない）
function hkGrid(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td([^>]*)>/g)].map(t => ({ rs: +(/rowspan="(\d+)"/.exec(t[1])?.[1] || 1), cs: +(/colspan="(\d+)"/.exec(t[1])?.[1] || 1), cls: /class="([^"]*)"/.exec(t[1])?.[1] || '' })));
  const fill = rows.map(() => 0), cells = [];
  rows.forEach((tds, r) => { let c = 0; const taken = new Set(cells.filter(x => x.r1 <= r && x.r2 >= r).flatMap(x => Array.from({ length: x.c2 - x.c1 + 1 }, (_, k) => x.c1 + k)));
    for (const t of tds) { while (taken.has(c)) c++; cells.push({ r1: r, r2: r + t.rs - 1, c1: c, c2: c + t.cs - 1, cls: t.cls }); for (let k = r; k < r + t.rs; k++) fill[k] += t.cs; c += t.cs; } });
  return { rows: rows.length, fill, cells };
}

test('作業報告書：帳票（印刷・PDF）は、原紙と同じ 34列・58行。外枠は太い実線', () => {
  const site = hkSite(), doc = hkDoc({ photos: P3 });
  const html = HK.houkokuHtml(site, doc, null, { photos: { p1: 'data:image/jpeg;base64,AAAA', p2: 'data:image/jpeg;base64,BBBB' } }).replace(/<\/?nobr>/g, '');
  assert.match(html, /<div class="rp" lang="ja"><div class="sheet"><div class="hk hk1">/);
  // 列：原紙の 34 列（27px ずつ）。写真があるときは、写真の左右の端にも境目を足す（写真の横まで、詳細の線を引くため）。幅の合計は変わらない
  const cols = [...html.matchAll(/<col(?: style="width:([\d.]+)mm")?>/g)].map(m => +(m[1] || 4.999));
  const N = cols.length;
  assert.equal(N, 36);
  assert.ok(Math.abs(cols.reduce((a, b) => a + b, 0) - 34 * 4.999) < 0.05);
  assert.equal((HK.houkokuHtml(site, hkDoc()).match(/<col>/g) || []).length, 34);      // 写真が無ければ、原紙と同じ 34 列
  const g = hkGrid(html);
  assert.equal(g.rows, 58);
  assert.deepEqual([...new Set(g.fill)], [N]);
  for (const t of ['作業報告書', '発行日', '2026年12月26日', '管理No', 'E26-999', '顧客/担当者', 'サンプル物流株式会社 御中', 'ご確認印', '作成', '設備名称', '作業者', '現場 太郎', '内容', '作業日', '2026年12月22日', '開始：', '12時00分', '終了：', '12時40分', '作業時間', '>40<', '>分<', '詳　　　細', '>■<', '>・<', '作業内容', '使用部品', '状況写真①　作業前', '状況写真③　作業後'])
    assert.ok(html.includes(t), t);
  // 外枠：3行目〜58行目の左・右、3行目の上（＝2行目の下）、58行目の下が、太い実線
  const cls = c => c.cls.split(' ');
  for (const c of g.cells) {
    if (c.r2 === 1) assert.ok(cls(c).includes('bb-M'), '上の辺');                       // 2行目（0 始まりで 1）
    if (c.r2 === 57) assert.ok(cls(c).includes('bb-M'), '下の辺');
    if (c.r1 >= 2 && c.c1 === 0) assert.ok(cls(c).includes('bl-M'), '左の辺');
    if (c.r1 >= 2 && c.c2 === N - 1) assert.ok(cls(c).includes('br-M'), '右の辺');
    if (c.r1 < 2) assert.ok(!cls(c).some(x => /^b[lr]-/.test(x)), '題の行に縦線は無い');
  }
  // 内側は原紙のまま：作業者欄の区切りは点線、「詳細」の下は二重線、詳細の行は細い線
  assert.ok(g.cells.some(c => cls(c).includes('bb-d')) && g.cells.some(c => cls(c).includes('br-d')));
  assert.equal(g.cells.filter(c => cls(c).includes('bb-W')).length, 1);
  assert.ok(g.cells.filter(c => cls(c).includes('bb-h')).length >= 40);
  // 写真の段（36行目）：写真の左・あいだ・右の3つの欄に、詳細の線が写真の端まで引かれる（写真の下には線を引かない）
  const band = g.cells.filter(c => c.r1 === 35);
  assert.deepEqual(band.map(c => [c.c1, c.c2, cls(c).includes('bb-h')]), [[0, 1, true], [16, 19, true], [34, 35, true]]);
  const pcs = g.cells.filter(c => cls(c).includes('pc'));
  assert.deepEqual(pcs.map(c => [c.r1, c.r2, c.c1, c.c2]), [[31, 42, 2, 15], [31, 42, 20, 33], [44, 55, 2, 15]]);
  // 横長の写真（16:9）：写真の下の空いた行には、線を引く（写真の欄は、写真がかかる行まで）
  const gw = hkGrid(HK.houkokuHtml(site, hkDoc({ photos: P3.map(p => ({ ...p, h: 900 })) })).replace(/<\/?nobr>/g, ''));
  assert.deepEqual(gw.cells.filter(c => c.cls.split(' ').includes('pc')).map(c => [c.r1, c.r2]), [[31, 40], [31, 40], [43, 52]]);
  assert.deepEqual([...new Set(gw.fill)], [34]);                                          // 枠いっぱいの写真は、列の境目が増えない
  // 作成者の印。写真：同じ大きさ（mm）。ファイルが無い写真は、その旨を出す
  assert.match(html, /<svg[^>]*class="seal"[^>]*aria-label="印：施工"/);
  assert.equal((html.match(/<img src="data:image\/jpeg;base64,[AB]{4}" alt="" style="width:65\.193mm;height:48\.895mm;margin-top:1\.111mm">/g) || []).length, 2);
  assert.match(html, /写真のファイルが見つかりません/);
  // 担当者があるとき。「御中」「様」を自分で入れても、二重にしない
  assert.ok(HK.houkokuHtml(site, hkDoc({ tanto: '設備課 ご担当者 様', kokyaku: 'サンプル物流株式会社　御中' })).replace(/<\/?nobr>/g, '').includes('サンプル物流株式会社　御中／設備課 ご担当者　様'));
  // 2回ver：59行。内容・作業日が2段
  const h2 = HK.houkokuHtml(site, hkDoc({ date2: '2026-12-23', start2: '09:00', end2: '11:30', naiyo2: '動作確認' })).replace(/<\/?nobr>/g, '');
  const g2 = hkGrid(h2);
  assert.equal(g2.rows, 59);
  assert.deepEqual([...new Set(g2.fill)], [34]);
  for (const t of ['hk hk2', '2026年12月23日', '9時00分', '11時30分', '>150<', '動作確認']) assert.ok(h2.includes(t), t);
  // 文字は、そのまま出さない（タグにならない）
  assert.ok(HK.houkokuHtml(site, hkDoc({ sagyo: '<b>x</b>' })).includes('&lt;b&gt;x&lt;/b&gt;'));
  // 帳票の罫線・文字の指定が、印刷用の CSS に入っている
  assert.ok(R.PRINT_CSS.includes('.rp .hk td.bb-M { border-bottom: 2px solid #000; }'));
  // 型から作った資料として出せる（写真つき）
  assert.ok(R0.docHtml(site, doc, null, { photos: { p1: 'data:image/jpeg;base64,AAAA' } }).includes('data:image/jpeg;base64,AAAA'));
});

test('作業報告書：Excel は原紙と同じ割り付け（A4 縦・70%・印刷範囲 A1:AH58・目盛線・改ページプレビュー）', () => {
  const site = hkSite(), doc = hkDoc({ photos: P3 });
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const wb = houkokuWorkbook(site, doc, null, { photos: { p1: jpg, p2: jpg, p3: jpg }, seal: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) });
  const ws = wb.worksheets[0];
  assert.equal(wb.worksheets.length, 1);
  assert.equal(ws.name, '1回ver');
  assert.equal(ws.pageSetup.scale, 70); assert.equal(ws.pageSetup.orientation, 'portrait'); assert.equal(ws.pageSetup.paperSize, 9);
  assert.equal(ws.pageSetup.fitToPage, false); assert.equal(ws.pageSetup.printArea, 'A$1:AH$58'); assert.equal(ws.pageSetup.horizontalCentered, true);
  assert.equal(ws.views[0].style, 'pageBreakPreview'); assert.equal(ws.views[0].showGridLines, true);
  assert.equal(ws.getColumn(1).width, 3.38); assert.equal(ws.getColumn(34).width, 3.38);
  assert.equal(ws.getRow(2).height, 18); assert.equal(ws.getRow(3).height, 20.1); assert.equal(ws.getRow(10).height, 20.1); assert.equal(ws.getRow(11).height, 18); assert.equal(ws.getRow(58).height, 18);
  const v = a => ws.getCell(a).value, f = a => ws.getCell(a).numFmt;
  assert.equal(v('A1'), '作業報告書'); assert.equal(ws.getCell('A1').font.size, 22); assert.equal(ws.getCell('A1').font.name, 'ＭＳ ゴシック');
  assert.equal(v('AA1'), '発行日'); assert.equal(v('AD1').toISOString(), '2026-12-26T00:00:00.000Z'); assert.equal(f('AD1'), 'yyyy"年"mm"月"dd"日"');
  assert.equal(v('AD2'), 'E26-999');
  assert.equal(v('E3'), 'サンプル物流株式会社'); assert.equal(f('E3'), '@\\ "御中"');                 // 「御中」は表示形式で付く（原紙と同じ）
  assert.equal(v('E5'), 'サンプル製　スタッカークレーン 1号機'); assert.equal(v('E7'), '地上盤タッチパネル　バックアップバッテリー交換');
  assert.equal(v('AA6'), '現場 太郎');
  assert.equal(v('E9').toISOString(), '2026-12-22T00:00:00.000Z'); assert.equal(f('E9'), 'yyyy"年"mm"月"dd"日"');
  assert.equal(v('L9'), 0.5); assert.equal(f('L9'), 'h"時"mm"分"'); assert.equal(v('S9'), 760 / 1440); assert.equal(v('AA9'), 40 / 1440); assert.equal(f('AA9'), '[mm]');
  assert.equal(v('J9'), '開始：'); assert.equal(v('AG9'), '分'); assert.equal(v('A11'), '詳　　　細');
  assert.deepEqual([v('B13'), v('C13'), v('C14'), v('D14')], ['■', '作業内容', '・', '地上盤タッチパネルのバックアップバッテリーを交換しました。']);
  assert.equal(ws.getCell('D14').alignment.horizontal, 'left'); assert.equal(ws.getCell('B13').alignment.horizontal, 'center');
  assert.equal(ws.getCell('D14').isMerged, false);                                                    // 詳細の文は結合しない（原紙と同じ）
  for (const m of ['A1:Z2', 'AD1:AH1', 'A3:D4', 'E3:U4', 'V4:Z8', 'AA3:AB4', 'AC3:AH4', 'AA5:AH5', 'AA6:AD6', 'AE8:AH8', 'E9:I10', 'AA9:AF10', 'A11:AH12', 'B31:P31', 'S31:AG31', 'B44:P44']) assert.ok(ws.model.merges.includes(m), m);
  assert.equal(v('B31'), '状況写真①　作業前'); assert.equal(v('S31'), '状況写真②　新旧バッテリー'); assert.equal(v('B44'), '状況写真③　作業後');
  // 外枠：上・左・右・下とも太い実線（点線・細線が残らない）
  for (let c = 1; c <= 34; c++) { assert.equal(ws.getCell(3, c).border.top.style, 'medium', `上 ${c}`); assert.equal(ws.getCell(2, c).border.bottom.style, 'medium'); assert.equal(ws.getCell(58, c).border.bottom.style, 'medium', `下 ${c}`); }
  for (let r = 3; r <= 58; r++) { assert.equal(ws.getCell(r, 1).border.left.style, 'medium', `左 ${r}`); assert.equal(ws.getCell(r, 34).border.right.style, 'medium', `右 ${r}`); }
  // 内側は原紙のまま
  assert.equal(ws.getCell('AA6').border.bottom.style, 'dotted'); assert.equal(ws.getCell('AD6').border.right.style, 'dotted'); assert.equal(ws.getCell('AE6').border.left.style, 'dotted');
  assert.equal(ws.getCell('A12').border.bottom.style, 'double'); assert.equal(ws.getCell('H20').border.bottom.style, 'hair'); assert.equal(ws.getCell('I9').border.right.style, 'dotted');
  assert.equal(ws.getCell('E4').border.bottom.style, 'thin'); assert.equal(ws.getCell('A3').border.bottom.style, 'thin');   // 結合の左上にも、枠の線を持たせる
  assert.equal(ws.getCell('AD1').border?.bottom, undefined);
  // 写真3枚＋印。写真は 352×264px、32行目・45行目から（6px 下げる）
  const im = ws.getImages();
  assert.equal(im.length, 4);
  const ph = im.filter(x => x.range.ext.width === 352 && x.range.ext.height === 264).map(x => [x.range.tl.nativeCol, x.range.tl.nativeColOff, x.range.tl.nativeRow, x.range.tl.nativeRowOff]);
  assert.deepEqual(ph, [[1, 26 * 9525, 31, 6 * 9525], [18, 26 * 9525, 31, 6 * 9525], [1, 26 * 9525, 44, 6 * 9525]]);
  const seal = im.find(x => x.range.ext.width === x.range.ext.height);
  assert.ok(seal.range.tl.nativeCol >= 28 && seal.range.tl.nativeCol <= 31 && seal.range.tl.nativeRow === 2);
  // 印の絵が無いときは、氏名を入れる。担当者があるときは、文字で入れる
  const w2 = houkokuWorkbook(site, hkDoc({ tanto: '設備課 ご担当者' }), null, {}).worksheets[0];
  assert.equal(w2.getCell('AC3').value, '施工 花子');
  assert.equal(w2.getCell('E3').value, 'サンプル物流株式会社　御中／設備課 ご担当者　様'); assert.equal(w2.getCell('E3').numFmt, '@');
  assert.equal(w2.getImages().length, 0);
  // 2回ver
  const w3 = houkokuWorkbook(site, hkDoc({ date2: '2026-12-23', start2: '09:00', end2: '11:30', naiyo2: '動作確認' }), null, {}).worksheets[0];
  assert.equal(w3.name, '2回ver'); assert.equal(w3.pageSetup.printArea, 'A$1:AH$59'); assert.equal(w3.getRow(3).height, 18);
  assert.equal(w3.getCell('E9').value, '動作確認'); assert.equal(w3.getCell('E13').value.toISOString(), '2026-12-23T00:00:00.000Z'); assert.equal(w3.getCell('AA13').value, 150 / 1440);
  assert.equal(w3.getCell('A15').value, '詳　　　細'); assert.equal(w3.getCell('B17').value, '■');
  for (const m of ['A7:D10', 'E9:U10', 'A11:D14', 'AA3:AB5', 'AC3:AH5', 'AA6:AH6', 'AE10:AH10', 'A15:AH16']) assert.ok(w3.model.merges.includes(m), m);
  for (let r = 3; r <= 59; r++) assert.equal(w3.getCell(r, 34).border.right.style, 'medium', `右 ${r}`);
  assert.equal(w3.getCell('E12').border.bottom.style, 'dotted'); assert.equal(w3.getCell('E8').border.bottom.style, 'dotted');
  // 入りきらないとき：1枚目は原紙のまま（70%・58 行）。続きは、2枚目のシート「2ページ目」
  const wb4 = houkokuWorkbook(site, hkDoc({ sagyo: Array.from({ length: 50 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: [...P3, P('p4', 1600, 1200, '完了')] }), null, { seal: new Uint8Array([137, 80, 78, 71]), photos: Object.fromEntries(['p1', 'p2', 'p3', 'p4'].map(k => [k, new Uint8Array([255, 216, 255])])) });
  assert.deepEqual(wb4.worksheets.map(w => w.name), ['1回ver', '2ページ目']);
  const [w4, w5] = wb4.worksheets;
  assert.deepEqual([w4.pageSetup.fitToPage, w4.pageSetup.scale, w4.pageSetup.printArea], [false, 70, 'A$1:AH$58']);
  assert.deepEqual([w5.pageSetup.fitToPage, w5.pageSetup.scale, w5.pageSetup.printArea, w5.pageSetup.orientation], [false, 70, 'A$1:AH$57', 'portrait']);
  assert.equal(w4.getCell('B58').value, '（次ページへ続く）'); assert.equal(w4.getCell('B58').alignment.horizontal, 'right'); assert.equal(w4.getCell('A58').border.bottom.style, 'medium');
  assert.equal(w4.getCell('D57').value, '作業44を実施しました。');
  assert.equal(w4.getImages().length, 1);                                               // 1枚目：印だけ（写真は、文の続きの下＝2枚目）
  // 2枚目：題・発行日・管理No・顧客・設備名称・内容・作業日、「詳細（続き）」、8 行目から続き
  assert.equal(w5.getCell('A1').value, '作業報告書（2／2）'); assert.equal(w5.getCell('A1').font.size, 22); assert.ok(w5.model.merges.includes('A1:Z2'));
  assert.equal(w5.getCell('AD1').value.toISOString(), '2026-12-26T00:00:00.000Z'); assert.equal(w5.getCell('AD2').value, 'E26-999');
  assert.equal(w5.getCell('A3').value, '顧客/担当者'); assert.equal(w5.getCell('E3').value, 'サンプル物流株式会社'); assert.equal(w5.getCell('E3').numFmt, '@\\ "御中"');
  assert.equal(w5.getCell('A4').value, '設備名称'); assert.equal(w5.getCell('E4').value, 'サンプル製　スタッカークレーン 1号機');
  assert.equal(w5.getCell('A5').value, '内容'); assert.equal(w5.getCell('V5').value, '作業日'); assert.equal(w5.getCell('Z5').value, '2026年12月22日');
  assert.equal(w5.getCell('A6').value, '詳　　　細（続き）'); assert.ok(w5.model.merges.includes('A6:AH7')); assert.equal(w5.getCell('A7').border.bottom.style, 'double');
  assert.equal(w5.getCell('B8').value, '■'); assert.equal(w5.getCell('C8').value, '作業内容（続き）'); assert.equal(w5.getCell('C9').value, '・'); assert.equal(w5.getCell('D9').value, '作業45を実施しました。');
  for (let r = 3; r <= 57; r++) { assert.equal(w5.getCell(r, 1).border.left.style, 'medium', `左 ${r}`); assert.equal(w5.getCell(r, 34).border.right.style, 'medium', `右 ${r}`); }
  for (let c = 1; c <= 34; c++) { assert.equal(w5.getCell(57, c).border.bottom.style, 'medium'); assert.equal(w5.getCell(3, c).border.top.style, 'medium'); }
  assert.equal(w5.getCell('A20').border.bottom.style, 'hair');
  assert.deepEqual([w5.getRow(1).height, w5.getRow(3).height, w5.getRow(8).height], [18, 27, 18]);
  assert.equal(w5.getImages().length, 4);                                               // 写真4枚（印は1枚目だけ）
  // 印刷：どのシートも、70% のまま、A4 縦の1ページに入る（行の高さの合計 × 70% が、上下の余白を引いた紙の高さより、1行ぶん以上小さい）。
  //   原紙の余白（上下 19mm）のままだと、計算上、最下行だけが次のページへ送られるため、上下の余白だけを 15mm にしている（倍率・行の高さ・列の幅・印刷範囲は原紙のまま）
  const w6 = houkokuWorkbook(site, hkDoc({ date2: '2026-12-23', start2: '09:00', end2: '11:30', naiyo2: '動作確認' }), null, {}).worksheets[0];
  for (const w of [w4, w5, w6]) {
    let hpt = 0; for (let r = 1; r <= +w.pageSetup.printArea.split('$').pop(); r++) hpt += w.getRow(r).height;
    const m = w.pageSetup.margins, room = 297 / 25.4 * 72 - (m.top + m.bottom) * 72 - hpt * 0.7;
    assert.ok(room >= 18 * 0.7, `${w.name}：紙の残り ${room.toFixed(1)}pt`);
    assert.deepEqual([m.top, m.bottom, m.left, m.right].map(v => Math.round(v * 25.4)), [15, 15, 18, 18]);
    assert.ok(m.header < m.top && m.footer < m.bottom);
  }
  const cap = []; w5.eachRow(row => row.eachCell(c => { if (c.master === c && /^状況写真/.test(String(c.value))) cap.push([c.address, c.value]); }));
  assert.deepEqual(cap, [['B25', '状況写真①　作業前'], ['S25', '状況写真②　新旧バッテリー'], ['B40', '状況写真③　作業後'], ['S40', '状況写真④　完了']]);
});

test('作業報告書：型から作る（現場情報と、その日の日報から下書き）。保存の資料にも入る', () => {
  assert.equal(TEMPLATES.houkoku.name, '作業報告書');
  assert.ok(DOC_TYPES.shiryo.includes('作業報告書'));
  const s = fixtureSite();
  const day = s.daily[0].date;
  const b = newBody('houkoku', s, { date: day, yoshiki: 'jikan' });
  assert.equal(b.kokyaku, [s.info.kyaku, s.info.genba].filter(Boolean).join('　'));
  assert.equal(b.tanto, s.info.kyakuTanto || '');
  assert.equal(b.date1, day);
  assert.match(b.hakko, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(b.photos, []);
  assert.equal(b.kanriNo, '');                                                    // 管理No は、分かるものだけを入れる（自動では入れない）
  assert.equal(b.sagyosha, s.daily[0].workers.map(w => w.name).filter(Boolean).join('\n'));
  assert.equal(b.sagyo, String(s.daily[0].work || '').split('\n').map(x => x.replace(/^[・･]\s*/, '').trim()).filter(Boolean).join('\n'));
  assert.equal(newBody('houkoku', s, { date: '2030-01-01' }).sagyo, '');           // 日報が無い日は、空のまま（書いていないことは足さない）
  // 保存：資料フォルダに、決まりの名前で、Excel と PDF（1ページ）
  const d = hkDoc({ photos: P3 });
  d.no = '作-001';
  s.docs.push(d);
  const j = bundleJobs(s).find(x => x.name.startsWith('【作業報告書】'));
  assert.equal(j.folder, '07_施工資料');
  assert.equal(j.name, '【作業報告書】サンプル物流株式会社_K261222E26-999_地上盤タッチパネル　バックアップバッテリー交換_20261222');
  assert.equal(j.fit, false); assert.equal(j.landscape, false); assert.equal(j.seal, '施工 花子');   // 行が多いときは、帳票そのものが縮む（houkoku.js）
  assert.deepEqual(j.photos.map(p => p.id), ['p1', 'p2', 'p3']);
  assert.ok(j.html({ urls: { p1: 'data:image/jpeg;base64,AAAA' } }).includes('data:image/jpeg;base64,AAAA'));
  assert.equal(j.wb({ bytes: {}, seal: null }).worksheets[0].name, '1回ver');
  // 写真のファイルは、いまの版・前の版のどちらも、現場のファイルとして数える（保存に入る・消さない）
  revUp(d, { note: '写真を差し替え' });
  d.cur.body.photos = [P('p9', 4, 3, '')];
  assert.deepEqual(fileIdsOf(s).filter(x => /^p\d$/.test(x)).sort(), ['p1', 'p2', 'p3', 'p9']);
});

// ── Ver1.24：作業報告書の写真は8枚まで／使用部品が5明細以上なら別紙「部品使用明細」／下書き（一括・1項目ずつ・メモから） ──
import * as HD from '../src/core/houkoku_draft.js';

const PARTS = n => Array.from({ length: n }, (_, k) => ({ name: `部品${k + 1}`, kata: `AB-${100 + k}`, maker: 'サンプル電機', qty: String(k + 1), biko: k ? '' : '予備' }));

test('作業報告書：写真は8枚まで。7・8枚のときは、文のすぐ下から並べて、できるだけ大きく', () => {
  assert.equal(HK.HK_PHOTO_MAX, 8);
  const P8 = Array.from({ length: 8 }, (_, n) => P('q' + n, 1600, 1200, `写真${n + 1}`));
  // 文が短い（24行目まで）：6枚までは、これまでどおり 31行目から
  assert.equal(HK.hkLayout(hkBody({ photos: P8.slice(0, 6) })).photo.start, 31);
  // 8枚：31行目からでは入らないので、文の下（1行空けて）から。原紙の行数に収まる
  const a = HK.hkLayout(hkBody({ photos: P8 }));
  assert.equal(a.over, 0);
  assert.equal(a.photo.start, 25);
  assert.equal(a.photo.pitch, 8);
  assert.equal(a.photo.list.length, 8);
  assert.deepEqual([...new Set(a.photo.list.map(p => `${p.w}x${p.h}`))], ['192x144']);
  assert.equal(a.photo.list[7].cap, '状況写真⑧　写真8');
  assert.deepEqual(a.photo.list.map(p => p.row), [25, 25, 33, 33, 41, 41, 49, 49]);
  assert.ok(a.photo.list.at(-1).row + a.photo.pitch - 1 <= a.bottom - 2);        // 最後の写真の下に2行
  assert.deepEqual(a.warns, []);
  // 7枚も4段
  assert.equal(HK.hkLayout(hkBody({ photos: P8.slice(0, 7) })).photo.start, 25);
  // 文の下に全部は入らないとき：写真は、ページをまたいで分けない。まとめて次のページへ送る（2026年12月26日の指示。大きさは全部同じ）
  const b = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 20 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8 }));
  assert.equal(b.over, 0); assert.equal(b.pages.length, 2);
  assert.equal(b.rows.filter(x => x.kind !== 'note').at(-1).r, 42);
  assert.equal(b.photo.pitch, 12);
  assert.deepEqual(b.photo.list.map(p => [p.p, p.row]), [[1, 8], [1, 8], [1, 20], [1, 20], [1, 32], [1, 32], [1, 44], [1, 44]]);
  assert.deepEqual([...new Set(b.photo.list.map(p => `${p.w}x${p.h}`))], ['320x240']);
  assert.ok(b.photo.list.every(p => p.row + b.photo.pitch - 1 <= 57 - 2));          // 最後の写真の下に2行
  assert.deepEqual([b.rows.at(-1).p, b.rows.at(-1).r, b.rows.at(-1).kind], [0, 58, 'note']);
  assert.ok(b.notes.some(w => /2ページ/.test(w)));
  // 文が中くらい（32 行目まで）で8枚：これも、8枚とも2ページ目
  const c = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 10 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8 }));
  assert.equal(c.rows.filter(x => x.kind !== 'note').at(-1).r, 32);
  assert.deepEqual(c.photo.list.map(p => [p.p, p.row]), [[1, 8], [1, 8], [1, 20], [1, 20], [1, 32], [1, 32], [1, 44], [1, 44]]);
  assert.equal(c.photo.pitch, 12);
  // 1組 7 行（写真の高さ 120px）にすれば1ページに入るときも、そこまでは小さくしない（写真をまとめて2ページ目へ）
  const d = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 5 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8 }));
  assert.equal(d.rows.filter(x => x.kind !== 'note').at(-1).r, 27);
  assert.equal(d.pages.length, 2); assert.equal(d.photo.pitch, 12); assert.ok(d.photo.list.every(p => p.p === 1));
  // 4枚で、文の下に1組しか入らないとき：2組とも次のページへ（幅いっぱいの大きさ）
  const e4 = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 22 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8.slice(0, 4) }));
  assert.deepEqual(e4.photo.list.map(p => [p.p, p.row]), [[1, 8], [1, 8], [1, 23], [1, 23]]);
  assert.deepEqual([...new Set(e4.photo.list.map(p => `${p.w}x${p.h}`))], ['405x303']);
  // 文が2ページ目まで続いたあとの写真：2ページ目の文の下に全部入れば、そこへ。入らなければ、まとめて3ページ目へ
  const h2 = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 50 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8.slice(0, 4) }));
  assert.equal(h2.pages.length, 2); assert.ok(h2.photo.list.every(p => p.p === 1));
  const h3 = HK.hkLayout(hkBody({ sagyo: Array.from({ length: 50 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), photos: P8 }));
  assert.equal(h3.pages.length, 3); assert.ok(h3.photo.list.every(p => p.p === 2)); assert.equal(h3.photo.pitch, 12);
  assert.deepEqual(h3.pages.map(x => x.more), [true, true, false]);
  // 9枚目からは出さない
  assert.equal(HK.hkLayout(hkBody({ photos: [...P8, P('q9', 4, 3, '')] })).photo.list.length, 8);
});

test('作業報告書：2ページに分けたときの帳票（1ページ目は原紙のまま。2ページ目は、題・顧客・設備・内容・作業日を上に置いて、詳細の続き）', () => {
  const site = hkSite();
  assert.deepEqual(HK.hkSheets(site, hkDoc()).map(x => x.name), ['1回ver']);
  const html1 = HK.houkokuHtml(site, hkDoc());
  assert.ok(!html1.includes('--hk:')); assert.equal((html1.match(/class="sheet"/g) || []).length, 1);
  const doc = hkDoc({ sagyo: Array.from({ length: 60 }, (_, n) => `作業${n + 1}を実施しました。`).join('\n'), buhin: PARTS(6), photos: P3 });
  const sheets = HK.hkSheets(site, doc);
  assert.deepEqual(sheets.map(x => [x.name, x.cls, x.bottom, x.scale]), [['1回ver', 'hk1', 58, 1], ['2ページ目', 'hkc', 57, 1], ['部品使用明細', 'hkp', 12, 1]]);
  assert.deepEqual(sheets.map(x => (x.photos || []).length), [0, 3, 0]);
  const html = HK.houkokuHtml(site, doc);
  assert.ok(!html.includes('--hk:'));                                                // 縮めない
  const parts = html.split('<div class="sheet">').slice(1).map(x => x.replace(/<\/?nobr>/g, ''));   // 字のまとまり（途中で折り返さない印）は外して見る
  assert.equal(parts.length, 3);
  // どのページも、原紙を 70% で刷った高さ（1ページに入る）
  const high = h => [...h.matchAll(/<tr style="height:([\d.]+)mm">/g)].reduce((a, m) => a + +m[1], 0);
  assert.ok(Math.abs(high(parts[0]) - 261.9) < 1, `1ページ目 ${high(parts[0])}mm`);
  assert.ok(high(parts[1]) > 255 && high(parts[1]) <= 266, `2ページ目 ${high(parts[1])}mm`);
  assert.match(parts[0], /class="r[^"]*"[^>]*>（次ページへ続く）</);
  assert.match(parts[1], /作業報告書（2／2）/); assert.match(parts[1], /詳　　　細（続き）/); assert.match(parts[1], /作業内容（続き）/);
  assert.match(parts[1], /顧客\/担当者[\s\S]*サンプル物流株式会社 御中[\s\S]*設備名称[\s\S]*内容[\s\S]*作業日[\s\S]*2026年12月22日/);
  assert.ok(!parts[1].includes('class="seal"') && parts[0].includes('class="seal"'));   // 印は1ページ目だけ
  assert.equal((parts[1].match(/状況写真/g) || []).length, 3);
  assert.match(parts[2], /部品使用明細/);
  // 渡す前の確認：何ページになるかを知らせる（別紙は、その次のページ）
  const ck = HK.hkChecks(doc.cur.body, '施工 花子');
  assert.ok(ck.some(x => x.lv === 'info' && /2ページに分けて/.test(x.text)));
  assert.ok(ck.some(x => x.lv === 'info' && /3ページ目に別紙「部品使用明細」/.test(x.text)));
  assert.ok(!ck.some(x => /縮めて/.test(x.text)));
  assert.ok(HK.hkChecks(hkDoc({ buhin: PARTS(6) }).cur.body, '施工 花子').some(x => /2ページ目に別紙「部品使用明細」/.test(x.text)));
});

test('作業報告書：使用部品が5明細以上なら、詳細は「別紙参照」にして、別紙「部品使用明細」を付ける', () => {
  assert.equal(HK.HK_BESSHI_MIN, 5);
  const site = hkSite();
  // 4明細まで：詳細に並べる（備考があれば、備考も）。別紙は付けない
  const d4 = hkDoc({ buhin: PARTS(4) });
  const s4 = HK.hkSections(d4.cur.body).find(s => s.title === '使用部品');
  assert.equal(s4.items.length, 4);
  assert.deepEqual(s4.items[0].lines, ['部品1　／　型式：AB-100　／　メーカー：サンプル電機　／　数量：1　／　備考：予備']);
  assert.deepEqual(s4.items[1].lines, ['部品2　／　型式：AB-101　／　メーカー：サンプル電機　／　数量：2']);
  assert.equal(HK.hkPartsSheet(site, d4), null);
  assert.equal((HK.houkokuHtml(site, d4).match(/<div class="sheet">/g) || []).length, 1);
  assert.equal(houkokuWorkbook(site, d4).worksheets.length, 1);
  // 5明細：詳細は1行だけ。別紙が付く
  const d5 = hkDoc({ buhin: [...PARTS(5), { name: '', kata: '', maker: '', qty: '', biko: '' }] });   // 空の行は数えない
  const s5 = HK.hkSections(d5.cur.body).find(s => s.title === '使用部品');
  assert.deepEqual(s5.items.map(i => i.lines), [['別紙「部品使用明細」をご参照ください。（計5明細）']]);
  assert.deepEqual(HK.hkParts(d5.cur.body).map(p => p.name), ['部品1', '部品2', '部品3', '部品4', '部品5']);
  const ps = HK.hkPartsSheet(site, d5);
  assert.equal(ps.bottom, 11);                                                    // 題・発行日（2行）＋顧客・設備・内容（3行）＋表の見出し（1行）＋5明細
  assert.equal(ps.scale, 1);
  for (const [r, c] of [[3, 1], [11, 1], [3, 34], [11, 34]]) assert.equal(ps.vline(c === 1 ? 0 : 34, r), 'M');   // 外枠は太い実線
  assert.equal(ps.hline(2, 10), 'M'); assert.equal(ps.hline(11, 10), 'M');
  const html = HK.houkokuHtml(site, d5).replace(/<\/?nobr>/g, '');
  const sheets = html.split('<div class="sheet">');
  assert.equal(sheets.length, 3);
  assert.ok(sheets[1].includes('別紙「部品使用明細」をご参照ください。（計5明細）'));
  assert.ok(!sheets[1].includes('AB-104'));
  for (const t of ['部品使用明細', '発行日', '2026年12月26日', '管理No', 'E26-999', '顧客/担当者', 'サンプル物流株式会社 御中', '設備名称', '内容', '作業日', '2026年12月22日', '№', '品名', '型式', 'メーカー', '数量', '備考', '部品1', 'AB-100', '予備', '部品5', 'AB-104'])
    assert.ok(sheets[2].includes(t), t);
  assert.ok(!sheets[2].includes('作業報告書'));
  // Excel：2枚目のシート「部品使用明細」。割り付けは1枚目と同じ（列の幅・A4 縦・70%・改ページプレビュー）
  const wb = houkokuWorkbook(site, d5);
  assert.deepEqual(wb.worksheets.map(w => w.name), ['1回ver', '部品使用明細']);
  const ws = wb.worksheets[1];
  assert.equal(ws.pageSetup.printArea, 'A$1:AH$11'); assert.equal(ws.pageSetup.scale, 70); assert.equal(ws.pageSetup.orientation, 'portrait');
  assert.equal(ws.views[0].style, 'pageBreakPreview');
  assert.equal(ws.getColumn(1).width, 3.38);
  assert.equal(ws.getCell('A1').value, '部品使用明細');
  assert.equal(ws.getCell('A6').value, '№'); assert.equal(ws.getCell('C6').value, '品名');
  assert.equal(ws.getCell('A7').value, '1'); assert.equal(ws.getCell('C7').value, '部品1'); assert.equal(ws.getCell('A11').value, '5');
  assert.equal(ws.getCell('C7').alignment.horizontal, 'left'); assert.equal(ws.getCell('C7').alignment.wrapText, true);
  assert.equal(ws.getCell('A3').border.left.style, 'medium'); assert.equal(ws.getCell('A3').border.top.style, 'medium');
  assert.equal(ws.getCell('AH11').border.right.style, 'medium'); assert.equal(ws.getCell('A11').border.bottom.style, 'medium');
  assert.equal(wb.worksheets[0].pageSetup.printArea, 'A$1:AH$58');
  // 渡す前の確認で知らせる
  assert.ok(HK.hkChecks(d5.cur.body, '施工 花子').some(x => x.lv === 'info' && /部品使用明細/.test(x.text) && /5 明細/.test(x.text)));
  assert.ok(!HK.hkChecks(d4.cur.body, '施工 花子').some(x => /部品使用明細/.test(x.text)));
  // 保存：1つのファイル（PDF は2ページ、Excel は2シート）。1ページに縮める指定は使わない（別紙まで1ページに入れてしまうため）
  site.docs.push(d5);
  const j = bundleJobs(site).find(x => x.name.startsWith('【作業報告書】'));
  assert.equal(j.fit, false);
  assert.equal((j.html({}).match(/<div class="sheet">/g) || []).length, 2);
  assert.equal(j.wb({}).worksheets.length, 2);
  // 型：使用部品に「備考」の列
  assert.deepEqual(TEMPLATES.houkoku.fields.find(f => f.k === 'buhin').cols.map(c => c.k), ['name', 'kata', 'maker', 'qty', 'biko']);
});

const draftSite = () => {
  const s = hkSite();
  Object.assign(s.info, { kyakuTanto: '設備 次郎', maker: 'サンプル工業', kata: 'スタッカークレーン', sekinin: '施工 花子' });
  s.daily.push({ ...newDaily('2026-12-22'), setsubi: 'サンプル製　スタッカークレーン 1号機', naiyo: 'バッテリー交換', work: '・バッテリーを交換しました。\n･ 動作を確認しました。\n', issues: '社内向けのメモ',
    workers: [{ name: '現場 太郎', from: '09:00', to: '17:00' }, { name: '協力 一郎', from: '08:30', to: '16:00' }, { name: '', from: '', to: '' }] });
  s.daily.push({ ...newDaily('2026-12-23'), naiyo: '動作確認', work: '試運転を実施しました。', workers: [{ name: '現場 太郎', from: '13:00', to: '15:30' }, { name: '検査 三郎', from: '', to: '' }] });
  return s;
};

test('作業報告書の下書き：現場情報と、作業日の日報に書いてあることだけを入れる', () => {
  const s = draftSite();
  const a = HD.hkDraft(s, { yoshiki: 'jikan', date1: '2026-12-22' }, '2026-12-26');
  assert.deepEqual(a, {
    hakko: '2026-12-26', kokyaku: 'サンプル物流株式会社　第一物流センター', tanto: '設備 次郎', setsubi: 'サンプル製　スタッカークレーン 1号機', naiyo: 'バッテリー交換',
    start1: '08:30', end1: '17:00', sagyosha: '現場 太郎\n協力 一郎', sagyo: 'バッテリーを交換しました。\n動作を確認しました。'
  });
  // 入れないもの：管理No・作業結果・備考・使用部品（日報に、もとになる欄が無い。社内向けの連絡事項は、お客様に出す備考には入れない）
  for (const k of ['kanriNo', 'kekka', 'biko', 'buhin', 'shiunten']) assert.ok(!(k in a), k);
  // 発行日は、今日。作業日のほうが後なら、作業日
  assert.equal(HD.hkDraft(s, { yoshiki: 'jikan', date1: '2026-12-22' }, '2026-12-20').hakko, '2026-12-22');
  // 日報が無い日：現場情報から分かることだけ（設備は現場情報のメーカー・機種、内容は工事名称、作業者は作業責任者）。時刻・作業内容は入れない
  const b = HD.hkDraft(s, { yoshiki: 'jikan', date1: '2030-01-01' }, '2026-12-26');
  assert.equal(b.setsubi, 'サンプル工業　スタッカークレーン'); assert.equal(b.naiyo, 'バッテリー交換'); assert.equal(b.sagyosha, '施工 花子');
  for (const k of ['start1', 'end1', 'sagyo']) assert.ok(!(k in b), k);
  // 2日：2日目の内容・時刻、作業者は2日分（同じ人は1回）、作業内容は2日分を続ける
  const c = HD.hkDraft(s, { yoshiki: 'jikan', date1: '2026-12-22', date2: '2026-12-23' }, '2026-12-26');
  assert.equal(c.naiyo2, '動作確認'); assert.equal(c.start2, '13:00'); assert.equal(c.end2, '15:30');
  assert.equal(c.sagyosha, '現場 太郎\n協力 一郎\n検査 三郎');
  assert.equal(c.sagyo, 'バッテリーを交換しました。\n動作を確認しました。\n試運転を実施しました。');
  // 作業日が無い：現場情報だけ
  const d = HD.hkDraft(s, { yoshiki: 'jikan' }, '2026-12-26');
  assert.equal(d.kokyaku, 'サンプル物流株式会社　第一物流センター'); assert.ok(!('sagyo' in d));
  // 型から作るときの下書きと同じもの
  const nb = newBody('houkoku', s, { date: '2026-12-22', yoshiki: 'jikan' });
  for (const k of ['kokyaku', 'tanto', 'setsubi', 'naiyo', 'start1', 'end1', 'sagyosha', 'sagyo']) assert.equal(nb[k], a[k], k);
  assert.equal(nb.kanriNo, ''); assert.equal(nb.kekka, '');
});

test('作業報告書の下書き：一覧（今の内容と下書きを並べる）。空の項目だけに、はじめからチェックが付く', () => {
  const s = draftSite(), F = TEMPLATES.houkoku.fields;
  const body = { ...hkBody(), date1: '2026-12-22', kokyaku: '', sagyo: '', setsubi: 'サンプル製　スタッカークレーン 1号機' };
  const rows = HD.hkDraftRows(F, body, HD.hkDraft(s, body, '2026-12-26'));
  const by = Object.fromEntries(rows.map(r => [r.k, r]));
  assert.ok(!('setsubi' in by));                                                  // 今の内容と同じものは出さない
  assert.ok(!('hakko' in by));
  assert.equal(by.kokyaku.label, '顧客'); assert.equal(by.kokyaku.on, true); assert.equal(by.kokyaku.cur, ''); assert.equal(by.kokyaku.next, 'サンプル物流株式会社　第一物流センター');
  assert.equal(by.sagyo.label, '作業内容'); assert.equal(by.sagyo.on, true);
  assert.equal(by.naiyo.on, false);                                               // 入っている項目は、チェックなし（上書きしない）
  assert.equal(by.naiyo.cur, '地上盤タッチパネル　バックアップバッテリー交換');
  assert.equal(by.start1.label, '開始'); assert.equal(by.start1.next, '08:30');
  assert.deepEqual(rows.map(r => r.k), F.map(f => f.k).filter(k => k in by));      // 並びは、画面の項目の順
  // チェックした項目だけ入れる
  const n = HD.hkApplyDraft(body, HD.hkDraft(s, body, '2026-12-26'), ['kokyaku', 'sagyo']);
  assert.equal(n, 2);
  assert.equal(body.kokyaku, 'サンプル物流株式会社　第一物流センター'); assert.equal(body.sagyo, 'バッテリーを交換しました。\n動作を確認しました。');
  assert.equal(body.naiyo, '地上盤タッチパネル　バックアップバッテリー交換');
  // 表（使用部品）：今の内容・下書きは、1行ずつの文にして見せる
  const r2 = HD.hkDraftRows(F, { buhin: [] }, { buhin: [{ name: 'バッテリー', kata: 'AB-100', maker: '', qty: '2', biko: '' }] });
  assert.equal(r2[0].label, '使用部品'); assert.equal(r2[0].next, 'バッテリー／AB-100／2'); assert.equal(r2[0].on, true);
});

test('作業報告書の下書き：メモ（入力フォーマット）を読み取る', () => {
  const memo = [
    '【トラブル・作業報告書 入力フォーマット】', '※わかる所だけでOK。', '',
    '■ 種別　　　　：作業（工事）', '■ 管理No　　　：ｅ２６－００１', '■ 顧客名・事業所：サンプル物流株式会社　第一物流センター', '■ 担当者名　　：（任意。書くと「御中／○○ 様」にします）',
    '■ 設備名称　　：サンプル製 スタッカークレーン 1号機', '■ 内容（1行）　：地上盤タッチパネル　バックアップバッテリー交換', '■ 作業日　　　：2026/12/22', '12/23',
    '■ 作業時間　　：9:00〜12:30', '13時00分～15時30分', '■ 作業者　　　：現場 太郎、協力 一郎・検査 三郎', '■ 発行日　　　：',
    '■ 経緯　　　　：', '■ 調査・作業内容：', '・地上盤タッチパネルのバックアップバッテリーを交換しました。', '・端子の締め付けを確認しました。', '■ 処置　　　　：電源を再投入しました。',
    '■ 結果・要因　：バッテリーエラーが出ないことを確認しました。', '■ 備考　　　　：経過観察の程お願い致します。', '',
    '■ 使用部品　　：品名／型式／メーカー／数量／備考', 'バッテリー／AB-100／サンプル電機／1／予備', '・端子台 / 型式：TB-2 / 数量：4', '■ 写真　　　　：作業前、作業後'
  ].join('\n');
  const { values: v, notes } = HD.hkMemo(memo, '2026-12-26');
  assert.equal(v.kanriNo, 'E26-001');
  assert.equal(v.kokyaku, 'サンプル物流株式会社　第一物流センター');
  assert.ok(!('tanto' in v));                                                     // 書き方の説明だけの欄は、空として扱う
  assert.equal(v.setsubi, 'サンプル製 スタッカークレーン 1号機');
  assert.equal(v.naiyo, '地上盤タッチパネル　バックアップバッテリー交換');
  assert.equal(v.date1, '2026-12-22'); assert.equal(v.date2, '2026-12-23');
  assert.equal(v.start1, '09:00'); assert.equal(v.end1, '12:30'); assert.equal(v.start2, '13:00'); assert.equal(v.end2, '15:30');
  assert.equal(v.sagyosha, '現場 太郎\n協力 一郎\n検査 三郎');
  assert.ok(!('hakko' in v));
  assert.equal(v.sagyo, '地上盤タッチパネルのバックアップバッテリーを交換しました。\n端子の締め付けを確認しました。\n電源を再投入しました。');
  assert.equal(v.kekka, 'バッテリーエラーが出ないことを確認しました。');
  assert.equal(v.biko, '経過観察の程お願い致します。');
  assert.deepEqual(v.buhin, [{ name: 'バッテリー', kata: 'AB-100', maker: 'サンプル電機', qty: '1', biko: '予備' }, { name: '端子台', kata: 'TB-2', maker: '', qty: '4', biko: '' }]);
  assert.deepEqual(notes, []);
  // 何も書いていないフォーマット：何も入れない
  const blank = HD.hkMemo(HD.HK_MEMO_FORMAT, '2026-12-26');
  assert.deepEqual(blank.values, {});
  for (const t of ['管理No', '顧客名・事業所', '設備名称', '作業日', '作業内容', '作業結果', '備考', '使用部品']) assert.ok(HD.HK_MEMO_FORMAT.includes(t), t);
  assert.ok(!/トラブル|経緯|要因/.test(HD.HK_MEMO_FORMAT));                        // このツールの入力フォーマットは、作業報告書の欄だけ
  // 作業報告書の見出しで書いたメモ・「■」なし・半角コロン・年月日の書き方
  const m2 = HD.hkMemo('顧客:サンプル物流株式会社\n作業日: 2026年1月5日\n作業時間：１３：００－１５：００\n作業内容：\nベルトを交換しました。\n作業結果：張りを確認しました。\n発行日：1/7', '2026-12-26');
  assert.deepEqual(m2.values, { kokyaku: 'サンプル物流株式会社', date1: '2026-01-05', start1: '13:00', end1: '15:00', sagyo: 'ベルトを交換しました。', kekka: '張りを確認しました。', hakko: '2026-01-07' });
  // トラブルのメモ：知らせる（経緯は読み取らない）
  const m3 = HD.hkMemo('■ 種別：トラブル\n■ 経緯：入庫中に停止したとの事。\n■ 処置：リレーを交換しました。', '2026-12-26');
  assert.equal(m3.values.sagyo, 'リレーを交換しました。');
  assert.ok(!Object.values(m3.values).some(x => String(x).includes('入庫中')));
  assert.equal(m3.notes.length, 2);
  assert.ok(m3.notes.some(n => /トラブル報告書/.test(n)) && m3.notes.some(n => /経緯/.test(n)));
  // 読み取れる欄が無い文
  assert.deepEqual(HD.hkMemo('よろしくお願いします。', '2026-12-26').values, {});
});

test('部品使用明細：2行に入りきらない欄は、確認で知らせる。数量も折り返す', () => {
  const part = (n, over = {}) => ({ name: '部品' + n, kata: 'AB-' + n, maker: 'サンプル電機', qty: '1', biko: '', ...over });
  const base = [1, 2, 3, 4].map(n => part(n));
  const ok5 = hkDoc({ buhin: [...base, part(5, { name: 'あ'.repeat(32), biko: 'い'.repeat(24) })] });
  assert.ok(!HK.hkChecks(ok5.cur.body, '施工 花子').some(x => /入りきりません/.test(x.text)));
  const ng = hkDoc({ buhin: [...base, part(5, { name: 'あ'.repeat(33), biko: 'い'.repeat(25) })] });
  const warns = HK.hkChecks(ng.cur.body, '施工 花子').filter(x => x.lv === 'warn' && /部品使用明細/.test(x.text)).map(x => x.text);
  assert.equal(warns.length, 2);
  assert.match(warns[0], /5 行目の「品名」.*入りきりません.*全角32文字まで/); assert.match(warns[1], /5 行目の「備考」.*全角24文字まで/);
  // 4明細まで（詳細に並べる）なら、この知らせは出さない
  assert.ok(!HK.hkChecks(hkDoc({ buhin: [part(1, { name: 'あ'.repeat(40) })] }).cur.body, '施工 花子').some(x => /部品使用明細/.test(x.text)));
  const sh = HK.hkPartsSheet(hkSite(), ok5);
  assert.equal(sh.cells.find(x => x.r1 === 7 && x.c1 === 25).cls, 'wrap');
  assert.equal(sh.cells.find(x => x.r1 === 7 && x.c1 === 3).cls, 'wrap l');
});

// ── Ver1.25：帳票と同じ見た目の Excel（方眼に置き直す）──
import { gridWorkbook, colWidth } from '../src/core/grid_xlsx.js';

test('方眼の Excel：箱の端が列・行の境目になり、文字・地の色・罫線・絵・改ページが、測った位置に入る', () => {
  const G = '#a6a6a6';
  const box = (x, y, w, h, style = 'thin') => [{ x1: x, y1: y, x2: x + w, y2: y, style, color: G }, { x1: x, y1: y + h, x2: x + w, y2: y + h, style, color: G }, { x1: x, y1: y, x2: x, y2: y + h, style, color: G }, { x1: x + w, y1: y, x2: x + w, y2: y + h, style, color: G }];
  const wb = gridWorkbook({
    name: '日報', width: 300, height: 140, landscape: false,
    fills: [{ x: 0, y: 0, w: 300, h: 20, color: '#1f3864' }, { x: 0, y: 30, w: 100, h: 50.8, color: '#e4e9f1' }],
    texts: [
      { x: 6, y: 2, w: 100, h: 16, text: '日報', size: 16, bold: true, color: '#ffffff', align: 'left', valign: 'middle', wrap: false },
      { x: 0, y: 30, w: 100, h: 25, text: '発行日', size: 10.7, bold: true, color: '#1f3864', align: 'justify', valign: 'middle', wrap: false },
      { x: 100, y: 30.6, w: 200, h: 25, text: '2026年12月26日', size: 12.7, bold: false, color: '#000000', align: 'left', valign: 'top', wrap: false, indent: 1 },
      { x: 0, y: 55, w: 100, h: 25, text: '内容※', size: 10.7, bold: true, color: '#1f3864', align: 'center', valign: 'middle', wrap: false, indent: 1, runs: [{ text: '内容', size: 10.7, bold: true, color: '#1f3864' }, { text: '※', size: 8, bold: false, color: '#595959' }] },
      { x: 100, y: 55, w: 200, h: 25, text: 'レール搬入\nレール交換', size: 12.7, color: '#000000', align: 'left', valign: 'top', wrap: true },
      { x: 0, y: 90, w: 300, h: 50, text: '   ', size: 12 }
    ],
    lines: [...box(0, 30, 100, 25), ...box(100, 30, 200, 25), ...box(0, 55, 100, 25), ...box(100, 55, 200, 25), { x1: 0, y1: 140, x2: 300, y2: 140, style: 'medium', color: '#000000' }],
    images: [{ x: 250, y: 92, w: 40, h: 40, bytes: new Uint8Array([137, 80, 78, 71]), ext: 'png' }],
    breaks: [90]
  });
  const ws = wb.worksheets[0];
  assert.equal(ws.name, '日報');
  // 列：0・100・300。題の字の左の 6px や、値の字下げの 6px のために、細い列を作らない
  assert.deepEqual([ws.columnCount, ws.getColumn(1).width, ws.getColumn(2).width], [2, colWidth(100), colWidth(200)]);
  assert.equal(colWidth(7), 1); assert.equal(colWidth(64), 9.14);                     // 書いた幅 × 7 が px（Excel の標準の幅 9.14 ＝ 64px）
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(r => ws.getRow(r).height), [15, 7.5, 18.75, 28.1, 7.5, 37.5]);   // 0・20・30・55・80・90・140。4行目は、2行の文が入る高さにする。表と表のあいだの空き（2・5行目）は残す
  // 題：帯の色の上に、白い太字
  assert.equal(ws.getCell('A1').value, '日報'); assert.equal(ws.getCell('A1').alignment.indent, 1);   // 左の 6px は、字下げで残す
  assert.equal(ws.getCell('A1').fill.fgColor.argb, 'FF1F3864'); assert.equal(ws.getCell('B1').fill.fgColor.argb, 'FF1F3864');
  assert.deepEqual([ws.getCell('A1').font.bold, ws.getCell('A1').font.size, ws.getCell('A1').font.color.argb, ws.getCell('A1').font.name], [true, 12, 'FFFFFFFF', 'Meiryo UI']);
  // 表：見出し（均等割り付け）と値。1つの欄＝1つのセル（結合なし）
  assert.deepEqual(ws.model.merges, []);
  assert.equal(ws.getCell('A3').value, '発行日'); assert.equal(ws.getCell('A3').alignment.horizontal, 'distributed'); assert.equal(ws.getCell('A3').alignment.shrinkToFit, true);
  assert.equal(ws.getCell('A3').fill.fgColor.argb, 'FFE4E9F1'); assert.equal(ws.getCell('B3').fill, undefined);
  assert.equal(ws.getCell('B3').value, '2026年12月26日'); assert.equal(ws.getCell('B3').alignment.vertical, 'top');
  assert.equal(ws.getCell('B3').alignment.indent, 1); assert.equal(ws.getCell('A3').alignment.indent, 1);   // 字下げ（左の余白。均等割り付けは、両端を空ける）
  // 1つの箱の中で字が変わるとき（注記だけ小さく、など）は、字ごとの書式で入れる。まん中にそろえる箱は、字下げしない
  assert.deepEqual(ws.getCell('A4').value.richText.map(u => [u.text, u.font.size, u.font.bold, u.font.color.argb]), [['内容', 8, true, 'FF1F3864'], ['※', 6, false, 'FF595959']]);
  assert.equal(ws.getCell('A4').alignment.indent, undefined);
  assert.equal(ws.getCell('B4').value, 'レール搬入\nレール交換'); assert.equal(ws.getCell('B4').alignment.wrapText, true); assert.equal(ws.getCell('B4').alignment.shrinkToFit, undefined);
  assert.equal(ws.getCell('A3').border.left.style, 'thin'); assert.equal(ws.getCell('A3').border.top.color.argb, 'FFA6A6A6'); assert.equal(ws.getCell('A3').border.right.style, 'thin');
  assert.equal(ws.getCell('B4').border.right.style, 'thin'); assert.equal(ws.getCell('B4').border.bottom.style, 'thin');
  assert.equal(ws.getCell('A6').border.bottom.style, 'medium'); assert.equal(ws.getCell('B6').border.bottom.color.argb, 'FF000000');
  assert.equal(ws.getCell('A6').value, null);                                         // 空白だけの文字は入れない
  // 絵
  const im = ws.getImages();
  assert.equal(im.length, 1);
  assert.deepEqual([im[0].range.tl.nativeCol, im[0].range.tl.nativeColOff, im[0].range.tl.nativeRow, im[0].range.tl.nativeRowOff, im[0].range.ext.width], [1, 149 * 9525, 5, 2 * 9525, 40]);
  // 印刷：A4 縦・97%（PDF とほぼ同じ大きさ）・まん中寄せ・目盛線なし。改ページは 90px の所（5行目の下）
  const ps = ws.pageSetup;
  assert.equal(ps.orientation, 'portrait'); assert.equal(ps.paperSize, 9); assert.equal(ps.scale, 97); assert.equal(ps.horizontalCentered, true); assert.equal(ps.fitToPage, false); assert.equal(ps.printArea, 'A$1:B$6');
  assert.deepEqual([ps.margins.left, ps.margins.right, ps.margins.top, ps.margins.bottom].map(v => Math.round(v * 25.4)), [5, 5, 10, 5]);
  assert.equal(ws.views[0].showGridLines, false);
  assert.deepEqual(ws.rowBreaks.map(b => b.id), [5]);
  assert.equal(gridWorkbook({ name: 'x', width: 10, height: 10, landscape: true }).worksheets[0].pageSetup.orientation, 'landscape');
});

test('方眼の Excel：あとから直しやすいように、列・行を刻みすぎない（近い境目はそろえる。時間の1枠・表と表の空きは残す。数は数で入れる。文は1つのセルで折り返す）', () => {
  const C = '#a6a6a6', cell = (x, y, w, h, text, o = {}) => ({ t: { x, y, w, h, text, size: 12, align: 'left', valign: 'middle', tw: 30, ...o }, l: [{ x1: x, y1: y, x2: x + w, y2: y }, { x1: x, y1: y + h, x2: x + w, y2: y + h }, { x1: x, y1: y, x2: x, y2: y + h }, { x1: x + w, y1: y, x2: x + w, y2: y + h }].map(l => ({ ...l, style: 'thin', color: C })) });
  const make = (cs, o = {}) => gridWorkbook({ name: 'x', width: 600, height: 200, texts: cs.map(c => c.t), lines: cs.flatMap(c => c.l), ...o }).worksheets[0];
  // 上の表と下の表で、縦の線が 10px ずれている → 1本にそろえて、細い列を作らない。間の空き 8px は残す
  const a = make([cell(0, 0, 200, 24, '上1'), cell(200, 0, 400, 24, '上2'), cell(0, 32, 210, 24, '下1'), cell(210, 32, 390, 24, '下2')]);
  assert.deepEqual([a.columnCount, a.model.merges.length, a.getCell('B1').value, a.getCell('B3').value], [2, 0, '上2', '下2']);
  assert.equal(a.getRow(2).height, 6);
  // 1つの表の中の細い枠（時間刻みの工程表の1枠 9px）は、つぶさない
  const slots = Array.from({ length: 10 }, (_, i) => ({ x: 300 + i * 9, y: 0, w: 9, h: 24, color: i % 2 ? '#5b9bd5' : '#ffffff' }));
  const b = make([cell(0, 0, 300, 24, '作業')], { fills: slots });
  assert.equal(b.columns.length, 12); assert.equal(b.getColumn(3).width, colWidth(9));
  // 数だけのマスは、数で入れる。番号（001・桁の多いもの）・日付・単位つきは、文字のまま
  const v = t => { const c = make([cell(0, 0, 200, 24, t)]).getCell('A1'); return [c.value, c.numFmt]; };
  assert.deepEqual([v('3'), v('50%'), v('1.5'), v('0')], [[3, '0'], [0.5, '0%'], [1.5, '0.0'], [0, '0']]);
  assert.deepEqual(['001', '12/26', '3人', '123456789', '+5'].map(t => v(t)[0]), ['001', '12/26', '3人', '123456789', '+5']);
  // 折り返す文：1つのセルに入れ、入りきらなければ行を高くする。1ページを超えるときは、縮尺を下げる
  const long = 'あ'.repeat(200), d = make([cell(0, 0, 600, 24, long, { wrap: true }), cell(0, 24, 600, 24, '次')]);
  assert.equal(d.getCell('A1').value, long); assert.ok(d.getRow(1).height >= 5 * 9 * 1.4, String(d.getRow(1).height)); assert.equal(d.getRow(2).height, 18);
  assert.equal(d.pageSetup.scale, 97);
  assert.ok(make([cell(0, 0, 600, 900, 'あ\n'.repeat(80), { wrap: true })], { height: 900 }).pageSetup.scale < 80);
});

test('方眼の Excel：改ページの所の線は、箱のある側のページだけに引く（前のページの下に、次のページの線が残らない）', () => {
  const C = '#a6a6a6', h = (y, x1 = 0, x2 = 300) => ({ x1, y1: y, x2, y2: y, style: 'thin', color: C }), v = (x, y1, y2) => ({ x1: x, y1, x2: x, y2, style: 'thin', color: C });
  const t = (y, text) => ({ x: 0, y, w: 300, h: 100, text, size: 12, align: 'left', valign: 'top' });
  // 前のページの箱が、改ページの所で閉じる → 下の線は前のページに
  const a = gridWorkbook({ name: 'x', width: 300, height: 220, texts: [t(0, '前'), t(110, '後')], lines: [h(0), h(100), v(0, 0, 100), v(300, 0, 100), h(110), h(210), v(0, 110, 210), v(300, 110, 210)], breaks: [100] }).worksheets[0];
  assert.equal(a.getCell('A1').border.bottom.style, 'thin'); assert.equal(a.getCell('A2').border?.top, undefined);
  // 次のページの箱が、改ページの所から始まる → 線は次のページだけに
  const b = gridWorkbook({ name: 'x', width: 300, height: 220, texts: [t(0, '前'), t(110, '後')], lines: [h(0), h(100), v(0, 0, 100), v(300, 0, 100), h(110), h(210), v(0, 110, 210), v(300, 110, 210)], breaks: [110] }).worksheets[0];
  assert.equal(b.getCell('A3').border.top.style, 'thin'); assert.equal(b.getCell('A2').border?.bottom, undefined);
});

test('方眼の Excel：高すぎる行（Excel の上限 409pt を超える）は、いくつかの行に分ける。文字の箱は、分けた行をまとめて結合する', () => {
  const ws = gridWorkbook({ name: '長い欄', width: 200, height: 1300, texts: [{ x: 0, y: 0, w: 200, h: 1200, text: 'あ', size: 12, align: 'left', valign: 'top' }], lines: [{ x1: 0, y1: 1200, x2: 200, y2: 1200, style: 'thin', color: '#000000' }] }).worksheets[0];
  assert.deepEqual([1, 2, 3, 4].map(r => ws.getRow(r).height), [300, 300, 300, 75]);     // 1200px → 400px ずつ、3行
  assert.ok(ws.model.merges.includes('A1:A3'));
  assert.equal(ws.getCell('A3').border.bottom.style, 'thin'); assert.equal(ws.getCell('A4').border.top.style, 'thin');
});

import { infoXl, scheduleXl, dailyXl, monthlyXl, todoXl, ledgerXl, docXl, IMPORT_SHEET } from '../src/core/report_xlsx.js';
const { infoHtml, scheduleHtml, dailyHtml, monthlyHtml, todoHtml, ledgerHtml, docHtml } = R0, { readWorkbook, toBuffer } = X;

test('帳票と同じ見た目の Excel：現場情報・日報・月報・TODO・台帳・型から作った文書は、印刷・PDF と同じ帳票をもとに作る（押印欄・印も入る）', async () => {
  const s = sampleSite(), d = s.daily[0];
  // 日報：2枚（日報・現場用日報）。帳票は、印刷・PDF と同じ HTML。押印欄と作成者の印が入っている
  const dx = dailyXl(s, d, { urls: {}, bytes: {} });
  assert.deepEqual(dx.sheets.map(x => [x.name, !!x.landscape]), [['日報', false], ['現場用日報', false]]);
  assert.equal(dx.sheets[0].html, dailyHtml(s, d, 'houkoku', { photos: {} }));
  assert.match(dx.sheets[0].html, /class="gf-stamp"[\s\S]*ご確認[\s\S]*作成[\s\S]*<svg[^>]*class="seal"/);
  assert.match(dx.sheets[1].html, /現場用日報[\s\S]*class="gf-stamp"/);
  assert.equal(dx.plain().worksheets.length, 2); assert.equal(dx.data, undefined);
  // 月報・台帳・文書
  const ym = d.date.slice(0, 7), mx = monthlyXl(s, ym);
  assert.deepEqual(mx.sheets.map(x => [x.name, !!x.landscape, x.html === monthlyHtml(s, ym)]), [['工事月報', false, true]]);
  assert.match(mx.sheets[0].html, /承認[\s\S]*確認[\s\S]*作成[\s\S]*<svg[^>]*class="seal"/);
  const lx = ledgerXl(s, 'shiryo');
  assert.deepEqual(lx.sheets.map(x => [x.name, x.landscape, x.html === ledgerHtml(s, 'shiryo')]), [['施工資料台帳', true, true]]);
  const yo = s.docs.find(x => x.tpl && !['shiji', 'ky', 'houkoku'].includes(x.tpl)), yx = docXl(s, yo);
  assert.deepEqual(yx.sheets.map(x => [x.name, x.html === docHtml(s, yo)]), [[TEMPLATES[yo.tpl].name, true]]);
  assert.match(yx.sheets[0].html, /<svg[^>]*class="seal"/);
  assert.equal(yx.plain().worksheets.length, 1);
  // 様式どおりの Excel が別にあるもの（作業指示書・KYシート・作業報告書）は、対象にしない
  for (const t of ['shiji', 'ky', 'houkoku']) assert.equal(docXl(s, { ...yo, tpl: t }), null);
  assert.equal(docXl(s, { ...yo, tpl: '' }), null);
  // 現場情報・TODO：2枚目に、取り込み用のシート（表だけ。出した Excel を読み戻すときに使う）
  assert.equal(IMPORT_SHEET, '取り込み用');
  const ix = infoXl(s), wb1 = new ExcelJS.Workbook();
  assert.deepEqual(ix.sheets.map(x => [x.name, x.html === infoHtml(s)]), [['現場情報', true]]);
  ix.data(wb1);
  assert.deepEqual(wb1.worksheets.map(w => w.name), ['取り込み用']);
  assert.equal(labelPairs((await readWorkbook(await toBuffer(wb1)))[0].rows, INFO_FIELDS).koji, s.info.koji);
  const tx = todoXl(s, s.todos.slice(0, 1)), wb2 = new ExcelJS.Workbook();
  assert.deepEqual(tx.sheets.map(x => [x.name, x.landscape, x.html === todoHtml(s, s.todos.slice(0, 1))]), [['課題管理表', true, true]]);
  tx.data(wb2);
  assert.deepEqual(wb2.worksheets.map(w => w.name), ['取り込み用']);
  assert.ok((await readWorkbook(await toBuffer(wb2)))[0].rows.some(r => r.includes(s.todos[0].content)));
  assert.deepEqual(infoXl(s).plain().worksheets.map(w => w.name), ['現場情報']); assert.deepEqual(tx.plain().worksheets.map(w => w.name), ['課題管理表']);
  // 工程表：時間刻みは、帳票と同じ見た目（A4 横。押印欄と作成者の印）＋取り込み用の表。1日刻み（施工管理工程表）は、様式どおりの Excel のまま
  const sd = s.schedules.find(x => x.unit === 'day'), sh = s.schedules.find(x => x.unit === 'hour');
  assert.equal(scheduleXl(s, sd), null);
  const hx = scheduleXl(s, sh), wb3 = new ExcelJS.Workbook();
  assert.deepEqual(hx.sheets.map(x => [x.name, x.landscape, x.html === scheduleHtml(s, sh)]), [['工程表', true, true]]);
  assert.match(hx.sheets[0].html, /class="gf-stamp"[\s\S]*<svg[^>]*class="seal"/);
  hx.data(wb3);
  assert.deepEqual(wb3.worksheets.map(w => w.name), ['取り込み用']);
  const back = (await readWorkbook(await toBuffer(wb3)))[0].rows;
  assert.ok(back.some(r => r.includes(sh.tasks[0].name)));
  assert.deepEqual(hx.plain().worksheets.map(w => w.name), ['工程表']);
  // 保存：これらの資料は、帳票から Excel を作る（xl）。施工管理工程表・作業指示書・KYシート・作業報告書は、様式の Excel（wb）のまま
  const jobs = bundleJobs(s), xl = j => !!j.xl;
  const by = f => jobs.filter(j => j.folder === f);
  for (const f of ['01_現場情報', '03_日報', '04_月報', '05_TODO', '06_台帳']) assert.ok(by(f).length && by(f).every(xl), f);
  assert.deepEqual(by('02_工程表').map(xl), s.schedules.filter(x => x.tasks.some(t => t.name)).map(x => x.unit !== 'day'));
  for (const j of by('07_施工資料')) assert.equal(xl(j), !/指-|KY-|作業報告書/.test(j.name), j.name);
  assert.ok(!by('08_発行').some(xl));
  const dj = by('03_日報')[0];
  assert.deepEqual(dj.xl({ urls: {}, bytes: {} }).sheets.map(x => x.name), ['日報', '現場用日報']);
  assert.ok(jobs.filter(xl).every(j => typeof j.wb === 'function'));                         // 絵にできないブラウザでは、表だけの Excel（これまでのもの）
});

test('方眼の Excel：1px ほどずつずれて並ぶ端（罫線のまん中・セルの端・中身の端）は、1つの境目にまとめる（細いすき間の列を作らない）', () => {
  // 欄の名前（塗り）の右の端 97.4、罫線 97.9、中身の左の端 98.4、上の表の罫線 96.5（いちばん多い）
  const ws = gridWorkbook({
    name: 'x', width: 300, height: 60,
    fills: [{ x: 0, y: 20, w: 97.4, h: 40, color: '#e4e9f1' }],
    texts: [{ x: 0, y: 0, w: 96.5, h: 20, text: '発行日', size: 11 }, { x: 96.5, y: 0, w: 203.5, h: 20, text: '2026年12月26日', size: 12 },
      { x: 0, y: 20, w: 97.4, h: 40, text: '次回作業', size: 11 }, { x: 98.4, y: 20, w: 201.6, h: 40, text: 'レール交換', size: 12 }],
    lines: [{ x1: 96.5, y1: 0, x2: 96.5, y2: 20, style: 'thin', color: '#a6a6a6' }, { x1: 97.9, y1: 20, x2: 97.9, y2: 60, style: 'thin', color: '#a6a6a6' }, { x1: 0, y1: 20, x2: 300, y2: 20, style: 'thin', color: '#a6a6a6' }]
  }).worksheets[0];
  assert.deepEqual([ws.columnCount, ws.getColumn(1).width, ws.getColumn(2).width], [2, colWidth(96.5), colWidth(203.5)]);
  assert.equal(ws.getCell('A2').value, '次回作業'); assert.equal(ws.getCell('A2').fill.fgColor.argb, 'FFE4E9F1');
  assert.equal(ws.getCell('B2').value, 'レール交換'); assert.equal(ws.getCell('B2').fill, undefined);
  assert.equal(ws.getCell('B2').border.left.style, 'thin'); assert.equal(ws.getCell('B1').border.left.style, 'thin');
});

// ── ホーム画面（Ver1.26）：開いた最初に見せる、現場の様子と「今日やること」 ──
import { homeSummary } from '../src/core/home.js';
import { newSite as newSiteH } from '../src/core/model.js';
import { sampleSite as sampleSiteH } from '../src/core/sample.js';

test('ホーム：工期（経過・残り・今日の位置）と、工程表の進捗（予定・実績・完了・遅れ）', () => {
  const s = sampleSiteH();                                                        // 工期 2026-12-26〜2027-01-04（10日）
  const h = homeSummary(s, '2026-12-28');
  assert.deepEqual(h.period, { from: '2026-12-26', to: '2027-01-04', total: 10, elapsed: 3, remain: 7, state: 'during', pos: 0.25, startsIn: 0, overBy: 0 });
  assert.deepEqual(h.progress, { name: '工程表', plan: 42, actual: 16, done: 2, count: 11, late: 4 });
  // 着工前・完工後
  assert.deepEqual(homeSummary(s, '2026-12-20').period, { from: '2026-12-26', to: '2027-01-04', total: 10, elapsed: 0, remain: 10, state: 'before', pos: 0, startsIn: 6, overBy: 0 });
  assert.deepEqual(homeSummary(s, '2027-01-10').period, { from: '2026-12-26', to: '2027-01-04', total: 10, elapsed: 10, remain: 0, state: 'after', pos: 1, startsIn: 0, overBy: 6 });
  assert.deepEqual(homeSummary(s, '2026-12-26').progress, { name: '工程表', plan: 16, actual: 16, done: 2, count: 11, late: 0 });
  // 現場情報に工期が無ければ、工程表の最初〜最後
  s.info.from = ''; s.info.to = '';
  assert.deepEqual([homeSummary(s, '2026-12-28').period.from, homeSummary(s, '2026-12-28').period.to], ['2026-12-26', '2027-01-04']);
  // 何も無い現場：工期なし・進捗なし
  const e = homeSummary(newSiteH(), '2026-12-28');
  assert.deepEqual(e.period, { from: '', to: '', total: 0, elapsed: 0, remain: 0, state: 'none', pos: 0, startsIn: 0, overBy: 0 });
  assert.equal(e.progress, null);
  // 進捗は、1日刻みの工程表から。無ければ、時間刻みの工程表から
  const s2 = sampleSiteH(); s2.schedules = s2.schedules.filter(x => x.unit === 'hour');
  assert.equal(homeSummary(s2, '2026-12-28').progress.name, '工程表（時間刻み）');
});

test('ホーム：今日の作業（工程表から。同じ作業は1行。時刻は時間刻みの工程表から）と、作業が無い日の「次の作業」', () => {
  const s = sampleSiteH();
  assert.deepEqual(homeSummary(s, '2026-12-26').today, [
    { name: 'レール搬入', kubun: '機械工事', time: '9:00〜10:00', cont: false },
    { name: 'レール交換・芯出し', kubun: '機械工事', time: '10:00〜', cont: false },
    { name: '従動側盤解線', kubun: '電気・制御', time: '13:00〜17:00', cont: false }
  ]);
  assert.deepEqual(homeSummary(s, '2026-12-28').today, [
    { name: '従動側組み換え・復旧', kubun: '機械工事', time: '', cont: true },
    { name: '駆動側組み換え・復旧', kubun: '機械工事', time: '9:00〜', cont: false }
  ]);
  assert.equal(homeSummary(s, '2026-12-28').next, null);
  const b = homeSummary(s, '2026-12-20');
  assert.deepEqual(b.today, []);
  assert.deepEqual([b.next.date, b.next.names], ['2026-12-26', ['レール搬入', 'レール交換・芯出し', '従動側盤解線']]);
  assert.equal(homeSummary(s, '2027-01-10').next, null);
});

test('ホーム：日報（今日の分があるか・日報の無い作業日）、TODO（期限切れ・今日・3日以内）、最近の資料', () => {
  const s = sampleSiteH();
  const a = homeSummary(s, '2026-12-26');
  assert.deepEqual([a.daily.has, a.daily.id, a.daily.count, a.daily.last, a.daily.missing], [true, s.daily[0].id, 1, '2026-12-26', []]);
  const h = homeSummary(s, '2026-12-28');
  assert.deepEqual([h.daily.has, h.daily.id, h.daily.count, h.daily.last, h.daily.missing], [false, '', 1, '2026-12-26', ['2026-12-27']]);
  assert.deepEqual(homeSummary(s, '2027-01-10').daily.missing, ['2027-01-03', '2027-01-04']);   // さかのぼるのは7日まで。作業のある日だけ
  // TODO：完了は数えない
  assert.deepEqual([h.todo.open, h.todo.overdue, h.todo.today, h.todo.soon], [1, 1, 0, 0]);
  assert.deepEqual(h.todo.list, [{ id: s.todos[1].id, no: 2, content: 'レールのカット場所・廃棄場所の指示をもらう', due: '2026-12-24', tanto: '現場 太郎', kind: 'overdue' }]);
  assert.deepEqual(['2026-12-24', '2026-12-21', '2026-12-20'].map(d => { const x = homeSummary(s, d).todo; return [x.overdue, x.today, x.soon, x.list[0]?.kind || '']; }),
    [[0, 1, 0, 'today'], [0, 0, 1, 'soon'], [0, 0, 0, '']]);
  s.todos.push({ id: 't3', no: 3, content: '期限なし', due: '', status: '未着手', tanto: '' });
  assert.deepEqual([homeSummary(s, '2026-12-28').todo.open, homeSummary(s, '2026-12-28').todo.list.length], [2, 1]);
  // 最近の資料：新しい順に5件まで
  assert.deepEqual(h.docs.map(d => [d.group, d.no, d.rev, d.date, d.status]), [['shiryo', 'KY-001', 1, '2026-12-26', '作成中'], ['shiryo', '指-001', 1, '2026-12-25', '作成中'], ['shiryo', '要-001', 1, '2026-12-22', '作成中']]);
  assert.equal(h.docs[0].title, 'KYシート（12/26）'); assert.equal(h.docs[0].id, s.docs[2].id);
  for (let n = 0; n < 6; n++) s.docs.push({ id: 'z' + n, group: 'zumen', type: '図面', no: 'D-' + n, title: '図' + n, status: '発行済', cur: { rev: 2, date: '2026-12-2' + n }, history: [] });
  assert.deepEqual(homeSummary(s, '2026-12-28').docs.map(d => d.no), ['KY-001', 'D-5', '指-001', 'D-4', 'D-3']);
});

test('ホーム：「今日やること」は、急ぐものから（現場情報・工程表・今日の日報・日報の無い日・TODO・遅れ・近い検査）', () => {
  const s = sampleSiteH();
  const list = d => homeSummary(s, d).tasks.map(x => [x.level, x.kind, x.text, x.tab]);
  assert.deepEqual(list('2026-12-28'), [
    ['do', 'daily', '今日 12/28（月）の日報を書く', 'daily'],
    ['warn', 'dailyMissing', '日報がまだ無い作業日：12/27（日）', 'daily'],
    ['warn', 'overdue', '期限を過ぎた TODO が 1 件あります（いちばん古い期限 12/24）', 'todo'],
    ['warn', 'late', '工程表で、遅れている作業が 4 件あります', 'sched'],
    ['info', 'next', '1/4（月）に「本稼働立会」があります', 'sched']
  ]);
  assert.deepEqual(list('2026-12-26'), [['warn', 'overdue', '期限を過ぎた TODO が 1 件あります（いちばん古い期限 12/24）', 'todo']]);   // 今日の日報はある
  assert.deepEqual(list('2026-12-24'), [['do', 'due', '今日が期限の TODO が 1 件あります', 'todo']]);
  assert.deepEqual(list('2026-12-21'), [['info', 'soon', '3日以内に期限の TODO が 1 件あります', 'todo']]);
  assert.deepEqual(list('2026-12-20'), []);
  assert.deepEqual(list('2027-01-04').filter(x => x[1] === 'next'), [['info', 'next', '今日は「本稼働立会」があります', 'sched']]);
  // 何も無い現場：まず現場情報と工程表
  assert.deepEqual(homeSummary(newSiteH(), '2026-12-28').tasks.map(x => [x.level, x.kind, x.tab]), [['do', 'info', 'info'], ['do', 'sched', 'sched']]);
  // 工程表が無くても、工期の中なら、今日の日報を促す
  const p = newSiteH('試験工事'); Object.assign(p.info, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(homeSummary(p, '2026-12-28').tasks.map(x => x.kind), ['sched', 'daily']);
  assert.deepEqual(homeSummary(p, '2027-01-05').tasks.map(x => x.kind), ['sched']);
});

// ── 画面のスタイルが、帳票に効かないこと（Ver1.27） ──
//   帳票（.rp の中）は、確認画面・保存の PDF・Excel を作るときに、画面の文書の中で組んで測る。
//   画面用のスタイル（src/ui/style.css）が、帳票のクラス名（.hk・.kv など）に当たると、帳票の割り付けがずれる（Ver1.26 で起きた）。
//   そこで、帳票で使うクラス名を、画面のスタイルでは「画面だけにある囲み」の中に限って使う
import { readFileSync as readFileSyncCss } from 'node:fs';
test('画面のスタイル：帳票で使うクラス名は、画面だけの囲みの中でしか指定しない（帳票の割り付けをずらさない）', () => {
  const read = f => readFileSyncCss(new URL(f, import.meta.url), 'utf8');
  const classesOf = text => new Set([...text.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m => m[1]));
  // 帳票のクラス名：帳票のスタイルに出てくる名前と、帳票を作るコードの class="…" に出てくる名前
  const report = classesOf(R0.PRINT_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^}]*\}/g, '{}'));
  const srcs = ['report.js', 'houkoku.js', 'forms.js', 'seal.js', 'templates.js'].map(f => read(`../src/core/${f}`)).join('\n');
  for (const m of srcs.matchAll(/class=\\?["'`]([^"'`]+)["'`]/g)) for (const c of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[A-Za-z_][\w-]*$/.test(c)) report.add(c);
  for (const c of ['hk', 'kv', 'tx', 'sheet', 'sec', 'rp', 'seal']) assert.ok(report.has(c), c);
  // 画面のスタイルの、セレクタを1つずつ見る
  const css = read('../src/ui/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const SCREEN = /^(#[\w-]+|button|table\.edit|\.dlg|\.home|\.photos|\.fld|\.hkcheck)(?![\w-])/;   // 画面だけにある囲み・部品（帳票の中には無い）：id の付いた場所、ボタン、編集用の表、ダイアログの枠、ホーム、写真の欄、入力欄、渡す前の確認
  const OWN = new Set(['paper', 'land']);                                          // 確認画面の紙そのもの（帳票の外側）
  const bad = [];
  for (const m of css.matchAll(/([^{}@]+)\{[^{}]*\}/g)) {
    for (const sel of m[1].split(',').map(x => x.trim()).filter(Boolean)) {
      const hit = [...classesOf(sel)].filter(c => report.has(c) && !OWN.has(c));
      if (hit.length && !SCREEN.test(sel)) bad.push(`${sel}（${hit.join('・')}）`);
    }
  }
  assert.deepEqual(bad, []);
});

// ── 左メニューの印（Ver1.29） ──
import { navMarks } from '../src/core/home.js';
test('左メニュー：まだの日報・遅れている作業・期限切れの TODO・資料の件数を、印で出す', () => {
  const s = sampleSiteH();
  const m = navMarks(s, '2026-12-28');
  assert.deepEqual(m.daily, { text: '今日 まだ', level: 'now', title: '今日の日報が、まだありません' });
  assert.deepEqual(m.sched, { text: '遅れ 4', level: 'bad', title: '遅れている作業が 4 件あります' });
  assert.deepEqual(m.todo, { text: '期限切れ 1', level: 'bad', title: '期限を過ぎた TODO が 1 件あります' });
  assert.equal(m.shiryo.text, String(s.docs.filter(d => d.group !== 'zumen').length)); assert.equal(m.shiryo.level, '');
  // 今日の日報があり、書いていない作業日が残っている日
  s.daily.push({ ...s.daily[0], id: 'd2', date: '2026-12-28' });
  assert.deepEqual(navMarks(s, '2026-12-28').daily, { text: '未作成 1日', level: 'bad', title: '日報がまだ無い作業日：12/27（日）' });
  // 期限が今日の TODO、期限切れのない TODO
  assert.equal(navMarks(s, '2026-12-24').todo.text, '今日まで 1'); assert.equal(navMarks(s, '2026-12-24').todo.level, 'now');
  assert.deepEqual([navMarks(s, '2026-12-20').todo.text, navMarks(s, '2026-12-20').todo.level], ['1', '']);
  // 何も無い現場・現場が無いときは、印を出さない
  assert.deepEqual(navMarks(newSiteH(), '2026-12-28'), {}); assert.deepEqual(navMarks(null, '2026-12-28'), {});
});

test('帳票の見た目：社内の様式（作業指示書）にそろえる。色の帯・画面向けの説明・「（記入なし）」を、紙に出さない', () => {
  const s = sampleSite(), y = s.docs.find(d => d.tpl === 'youryou');
  const kk = newDoc({ group: 'shiryo', type: '施工計画書', title: '施工計画書', tpl: 'keikaku', body: newBody('keikaku', s), by: '施工 花子', date: '2026-12-22' });
  const issue = { no: '発-001', date: '2026-12-26', to: 'サンプル物流株式会社', purpose: '確認用', memo: '', by: '施工 花子', items: [] };
  const all = { 日報: R.dailyHtml(s, s.daily[0], 'houkoku'), 月報: R.monthlyHtml(s, '2026-12'), TODO: R.todoHtml(s, s.todos), 台帳: R.ledgerHtml(s, 'shiryo'), 現場情報: R.infoHtml(s), 要領書: R.docHtml(s, y), 計画書: R.docHtml(s, kk), 通知書: R.issueHtml(s, issue) };
  for (const [k, html] of Object.entries(all)) {
    assert.ok(!/（記入なし）|このツールで作成|※ 完了した作業は|はありません/.test(html), k);
    assert.ok(html.includes('株式会社APT'), `${k}：会社名`);
  }
  // 項目名の（　）は、書く人への説明なので、紙には出さない（画面には出る）
  assert.match(all.要領書, /<span>8\. 品質管理<\/span>/); assert.match(all.計画書, /<span>6\. 要望事項<\/span>/);
  assert.match(TEMPLATES.youryou.fields.find(f => f.k === 'hinshitsu').label, /精度の基準/);
  // 行の無い表は、書き込める空の行を1つ
  assert.match(all.要領書, /<tr class="blank">(<td><\/td>){4}<\/tr>/);
  // 送付状：宛先、題、「記」、「以上」の順
  assert.ok(['サンプル物流株式会社　御中', '図書発行通知書', '下記のとおり', '>記<', '確認用', '>以上<'].map(x => all.通知書.indexOf(x)).every((v, n, a) => v > 0 && (!n || v > a[n - 1])));
  for (const [to, n] of [['サンプル物流株式会社　設備課　検査 三郎 様', 0], ['サンプル物流株式会社 御中', 1]]) assert.equal((R.issueHtml(s, { ...issue, to }).match(/御中/g) || []).length, n, to);   // 敬称を重ねない
  // 紺の帯は、工程表（1日刻み。もらった様式）だけ
  const css = R.PRINT_CSS.split('\n').filter(l => /#1f3864|#44546a|#e4e9f1/.test(l));
  assert.ok(css.every(l => /\.gf-title|\.gf-meta th\.lab|\.gantt\.gd|\.kpi/.test(l)), css.join('\n'));
  // 決まり文句を、事実のように入れない（試運転の日程は、工程表に書いてあるとは限らない）
  assert.ok(!/最終日の午後|翌日の午前|定めるものです/.test(JSON.stringify(newBody('youryou', s))));
  // 計画書の1章と2章で、同じことを2度書かない
  assert.ok(!newBody('keikaku', s).naiyo.includes('工期'));
});

test('ホームの「今日の流れ」：朝礼まで → 作業中 → 作業が終わったら → 帰る前に。できた物と、つぎにする物が分かる', () => {
  const s = sampleSite(), f = (iso = '2026-12-26') => homeSummary(s, iso).flow;
  const st = x => x.stages.map(g => [g.name, g.state, g.items.map(i => `${i.kind}:${i.state}`).join(' ')]);
  // サンプルの 12/26：指示書・KY・日報はできている。報告と、つぎの作業日の指示書がまだ
  assert.deepEqual(st(f()), [['朝礼まで', 'done', 'shiji:done ky:done'], ['作業中', 'done', 'photo:opt progress:done'], ['作業が終わったら', 'done', 'daily:done'], ['帰る前に', 'now', 'report:yet nextShiji:yet']]);
  assert.equal(f().stages[1].items[1].note, '3件'); assert.equal(f().stages[3].items[1].name, '12/27（日）の作業指示書'); assert.equal(f().stages[3].items[1].date, '2026-12-27');
  assert.equal(f().stages[0].items[0].id, s.docs.find(d => d.tpl === 'shiji').id);
  s.daily[0].mailed = '2026-12-26T17:32:00+09:00'; assert.equal(f().stages[3].items[0].state, 'done');
  // 何も作っていない作業日：朝礼から
  assert.deepEqual(st(f('2026-12-28')).map(x => x[1]), ['now', 'yet', 'yet', 'yet']);
  // 指示書や KYシートを使わない日でも、日報まで進んでいれば、つぎは「帰る前に」
  const d = newDaily('2026-12-28'); s.daily.push(d);
  assert.equal(f('2026-12-28').stages[2].items[0].state, 'doing');                 // 作っただけで、作業内容が空
  assert.deepEqual(st(f('2026-12-28')).map(x => x[1]), ['yet', 'yet', 'now', 'yet']);
  d.work = '・組み換え'; assert.deepEqual(st(f('2026-12-28')).map(x => x[1]), ['yet', 'yet', 'done', 'now']);
  assert.equal(f('2026-12-28').active, true);
  // 作業の無い日・廃止した資料・最後の日
  assert.equal(f('2026-12-20').active, false); assert.ok(f('2026-12-20').stages.every(g => g.state !== 'now'));
  s.docs.find(x => x.tpl === 'ky').status = '廃止'; assert.equal(f().stages[0].items[1].state, 'yet');
  assert.deepEqual(f('2027-01-04').stages[3].items.map(i => i.kind), ['report']);
  assert.equal(carryDaily(s.daily[0], '2026-12-29').mailed, undefined);
  // 1日刻みの工程表が無い現場：進捗は無くてよい（作業中の段で止まらない）
  const h = sampleSite(); h.schedules = h.schedules.filter(x => x.unit === 'hour'); h.daily = [];
  for (const [tpl, type] of [['shiji', '作業指示書'], ['ky', 'KYシート']]) h.docs.push(newDoc({ group: 'shiryo', type, title: type, tpl, body: newBody(tpl, h, { date: '2026-12-28' }), by: '', date: '2026-12-28' }));
  assert.deepEqual(st(homeSummary(h, '2026-12-28').flow).map(x => x[1]), ['done', 'yet', 'now', 'yet']);
});

test('工程表（1日刻み）の罫線は黒：外枠は太く、表の中は細く、日付のます目だけ薄い灰。印刷・PDF と Excel で同じ', async () => {
  const css = R.PRINT_CSS;
  assert.match(css, /\.rp \.gf \.gf-meta, \.rp \.gf \.gf-stamp, \.rp \.gantt\.gd \{ border: 2px solid #000; \}/);
  assert.match(css, /\.rp \.gantt\.gd th, \.rp \.gantt\.gd td \{ border-color: #000; \}/);
  assert.match(css, /\.gd th small \{[^}]*white-space: nowrap/); assert.ok(R.ganttTable(sampleSite().schedules[0]).includes('人員<br><small>(人/日)</small>')); // 見出しを「(人/」「日)」に割らない
  assert.ok(!/#a6a6a6/.test(css.split('\n').filter(l => /gf-|\.gd |\.kpi/.test(l)).join('\n')));
  const site = sampleSite(), wb = X.scheduleWorkbook(site, site.schedules[0]);
  const ws = (await (async () => { const w = new ExcelJS.Workbook(); await w.xlsx.load(await X.toBuffer(wb)); return w; })()).getWorksheet('施工工程表');
  const b = (a, s) => { const x = ws.getCell(a).border?.[s]; return x ? `${x.style} ${x.color?.argb}` : ''; };
  const T = 'thin FF000000', M = 'medium FF000000', H = 'thin FFBFBFBF', end = ws.columnCount;
  const L = colName(end), rW = 12 + 11 * 2 + 2;                                  // 作業 11 件、人員・天候の3行
  assert.deepEqual([b('A1', 'left'), b('A1', 'top'), b('A2', 'left'), b('A4', 'bottom'), b(`${colName(end - 13)}3`, 'right'), b(`${L}1`, 'right'), b(`${L}4`, 'bottom')], Array(7).fill(M));
  assert.deepEqual([b('A9', 'left'), b('A9', 'top'), b(`${L}20`, 'right'), b(`A${rW}`, 'bottom'), b(`${L}${rW}`, 'bottom'), b('O11', 'bottom'), b('A11', 'bottom'), b('K15', 'right'), b(`O${rW - 3}`, 'bottom')], Array(9).fill(M));
  assert.deepEqual([b('A6', 'left'), b('K7', 'right'), b('P6', 'top'), b(`${L}7`, 'right')], Array(4).fill(M)); assert.equal(b('P6', 'bottom'), T);
  assert.deepEqual([b('C2', 'top') === M, b('C3', 'top'), b('C15', 'left'), b('G14', 'top'), b('Q14', 'top'), b('Q15', 'bottom')], [true, T, T, T, T, T]);
  assert.deepEqual([b('Q14', 'left'), b('Q14', 'bottom')], [H, H]);              // 日付のます目
});

test('工程表の Excel：工期が長くなっても、工事の項目は題の帯と、数字の枠は表と、右端がそろう。枠のあいだは1列ずつあく', () => {
  for (const to of ['2027-01-04', '2027-04-30', '2027-10-15']) {
    const site = sampleSite(); site.info.to = to;
    const ws = X.scheduleWorkbook(site, site.schedules[0]).worksheets[0], end = ws.columnCount;
    const box = (r, from = 1) => { const o = []; for (let c = from; c <= end; c++) { const m = ws.getCell(r, c).master; if (m.row === r && m.col === c && (ws.getCell(r, c).value ?? '') !== '') { let e = c; while (e < end && ws.getCell(r, e + 1).master === m) e++; o.push([c, e]); c = e; } } return o; };
    for (const r of [2, 3, 4]) assert.equal(box(r).at(-1)[1], end - 13, `${to} ${r}行め`);
    const k = box(6); assert.equal(k.length, 8); assert.equal(k[0][1], 11); assert.equal(k[1][0], 16); assert.equal(k.at(-1)[1], end, to);
    for (let n = 2; n < 8; n++) assert.equal(k[n][0] - k[n - 1][1], 2);
    const w = k.slice(1).map(([a, b]) => b - a); assert.ok(Math.max(...w) - Math.min(...w) <= 1, String(w));
    assert.deepEqual(box(7).slice(-7), k.slice(1));
  }
});

test('工程表の右上に、改訂・会社名・発行日（出した日）が出る。印刷・PDF と Excel で同じ', () => {
  const d = fmtDate(today()), site = sampleSite(), s = site.schedules[0]; s.rev = '第3版';
  const line = `<div class="iss"><span>改訂　第3版</span>　　<span>株式会社APT</span>　　<span>発行日　${d}</span></div>`;
  assert.ok(R.scheduleHtml(site, s).includes(`r3">${line}<div class="gf-top">`));
  assert.ok(X.scheduleWorkbook(site, s).worksheets[0].headerFooter.oddHeader.endsWith(`改訂　第3版　　株式会社APT　　発行日　${d}`));
  s.rev = ''; site.info.sekosha = 'A&B工業'; assert.deepEqual(R.issueLine(site, s), ['A&B工業', `発行日　${d}`]);     // 改訂が空なら出さない
  assert.match(X.scheduleWorkbook(site, s).worksheets[0].headerFooter.oddHeader, /A&&B工業/);
  s.unit = 'hour'; const h = R.scheduleHtml(site, s); assert.ok(h.includes('class="iss"')); assert.equal(h.split('A&amp;B工業').length, 2); // 時間刻みも。会社名は2か所に出さない
});

test('工程表の印刷：日数が多いと、日付の字が重ならないように、小さくする・間引く', () => {
  const mk = n => R.ganttTable({ ...newSchedule('x', 'day'), tasks: [newTask({ name: '据付', sd: '2027-01-01', ed: addDays('2027-01-01', n - 1) })] });
  assert.ok(!/ d90| d110/.test(mk(80))); assert.match(mk(100), /dense d90"/); assert.match(mk(200), /dense d110 d180"/);
  const h = mk(125); assert.match(h, /dense d110"/);
  assert.deepEqual([...h.matchAll(/<i>(\d+)<\/i>/g)].slice(0, 7).map(m => +m[1]), [1, 5, 10, 15, 20, 25, 1]); assert.ok(!/<th class="hr[^>]*>[日月火水木金土]</.test(h));
});

test('帳票の上の部分：会社名・日付は紙の右上の1行。左の項目と右の押印欄は同じ段に並べ、上下をそろえる', () => {
  const site = sampleSite(), d = R.dailyHtml(site, site.daily[0], 'houkoku');
  assert.match(d, /<div class="doc"><div class="iss"><span>株式会社APT<\/span><\/div><div class="gf-title sp">日報<\/div><div class="gf-top"><div class="gf-left"><table class="gf-meta">/);
  assert.match(d, /<\/table><\/div><table class="gf-stamp">/);
  assert.match(R.monthlyHtml(site, '2026-12'), /<div class="iss"><span>2026年12月分<\/span>　　<span>株式会社APT<\/span><\/div>/);
  assert.ok(!/gf-top|gf-stamp/.test(R.infoHtml(site)));                 // 項目も押印欄もない帳票は、段を出さない
  assert.ok(!/align-items: flex-end; gap: 6mm|dc-r/.test(R.PRINT_CSS));
});

test('作業報告書：顧客/担当者が1行に入らないときは、「／」で行を分ける（「様」だけが次の行に落ちない）', () => {
  const site = hkSite(), at = (d, p) => HK.houkokuHtml(site, d).replace(/<\/?nobr>/g, '').includes(p);
  const long = hkDoc({ kokyaku: 'サンプル物流株式会社　第一物流センター', tanto: '設備課 ご担当者' });
  assert.ok(at(long, '<div>サンプル物流株式会社　第一物流センター　御中／\n設備課 ご担当者　様</div>'));
  assert.equal(houkokuWorkbook(site, long).worksheets[0].getCell('E3').value, 'サンプル物流株式会社　第一物流センター　御中／\n設備課 ご担当者　様');
  assert.ok(at(hkDoc({ kokyaku: 'サンプル物流株式会社', tanto: '現場 太郎' }), '<div>サンプル物流株式会社　御中／現場 太郎　様</div>'));   // 入るときは1行
  assert.equal(HK.hkKokyaku(long.cur.body).text, 'サンプル物流株式会社　第一物流センター　御中／設備課 ご担当者　様');
});

test('作業指示書の Excel：左の項目と押印欄の上下をそろえる。長い文は、折り返した行のぶんだけ枠を高くする', () => {
  const s = sampleSite(), d = s.docs.find(x => x.tpl === 'shiji');
  d.cur.body.rows = [{ time: '9:00 ～ 10:00', work: 'あ'.repeat(130), leader: '現場 太郎', nin: '2' }];
  const ws = FX.shijiWorkbook(s, d).worksheets[0];
  for (const m of ['A3:A4', 'B3:C4', 'D3:D4', 'E3:F4', 'A5:A6', 'G4:G6', 'H4:H6']) assert.ok(ws.model.merges.includes(m), m);
  assert.equal(ws.getCell('G3').value, '現場責任者'); assert.equal(ws.getCell('H3').value, '作 成 者');
  assert.ok(ws.getRow(10).height + ws.getRow(11).height >= 7 * 14, '7行ぶん');
});

test('型の文書：表の列の幅は画面の表の割合。短い列はまん中、氏名は折り返さない。工程は日付の頭をそろえる', () => {
  const s = sampleSite(), d = tplDoc(s, 'tejun', { date: '2026-12-27' });
  d.cur.body.steps = [{ kubun: '準備', tejun: '電源の遮断', kanou: '△', taisaku: '検電してから作業する', sekinin: '現場 太郎' }];
  const h = R0.docHtml(s, d);
  assert.match(h, /<th class="c" style="width:8\.1%">区分<\/th><th class="" style="width:17\.9%">作業手順<\/th>/);
  assert.match(h, /<td class="c"><nobr>△<\/nobr><\/td>/);
  assert.match(h, /<nobr>現場 太郎<\/nobr>/);
  const y = R.docHtml(s, s.docs.find(x => x.tpl === 'youryou')).replace(/<\/?nobr>/g, '');
  assert.match(y, /\u20071日目　/); assert.match(y, /<br>10日目　/);
  assert.match(y, /<div class="tx e">/);
});

test('Excel の升目：押印欄（strong）の境目は、近くにあるほかの表の境目より優先する', async () => {
  const fills = [[300, 60], [360, 60], [420, 60]].map(([x, w]) => ({ x, y: 0, w, h: 20, color: '#e7e6e6' }));
  const lower = [0, 1, 2, 3, 4].flatMap(n => [{ x: 0, y: 40 + n * 20, w: 345, h: 20, text: 'あ' }, { x: 345, y: 40 + n * 20, w: 135, h: 20, text: 'い' }]);
  const widths = strong => {
    const ws = gridSheet(new ExcelJS.Workbook(), { name: 'a', width: 480, height: 140, fills: fills.map(f => ({ ...f, strong })), texts: [...fills.map(f => ({ ...f, text: '印' })), ...lower], lines: [] });
    return ws.columns.map(c => Math.round(c.width * 7));
  };
  assert.deepEqual(widths(true), [300, 60, 60, 60]);
});

test('Excel の升目：近い列の幅が足りなくても、押印欄（strong）の境目は動かさない（3つの欄が同じ幅のまま）', async () => {
  // 押印欄の左端 300 の近くに、下の表の境目 311。左の列（265〜311）は、文字の幅があって 300 までは縮められない
  const fills = [[300, 60], [360, 60], [420, 60]].map(([x, w]) => ({ x, y: 0, w, h: 20, color: '#e7e6e6', strong: true }));
  const lower = [0, 1, 2, 3, 4].flatMap(n => [[0, 265, 20], [265, 46, 38], [311, 169, 20]].map(([x, w, tw]) => ({ x, y: 40 + n * 20, w, h: 20, text: 'あ', tw, align: 'center' })));
  const ws = gridSheet(new ExcelJS.Workbook(), { name: 'a', width: 480, height: 140, fills, texts: [...fills.map(f => ({ ...f, text: '印' })), ...lower], lines: [] });
  const w = ws.columns.map(c => Math.round(c.width * 7)), at = [0]; for (const x of w) at.push(at.at(-1) + x);
  for (const x of [300, 360, 420, 480]) assert.ok(at.some(a => Math.abs(a - x) <= 1), `境目 ${x} が無い：${at}`);
});

test('課題管理表：列の幅を決めて、番号・日付・状態などの短い列はまん中。氏名は途中で折り返さない。取り込み用のシートの日付・項目名も1行に入る', async () => {
  const s = { ...sampleSite(), todos: [{ id: 'a', no: 1, date: '2026-12-20', place: '屋外', bunrui: '客先依頼', kihyo: '現場 太郎', content: '長い内容。'.repeat(30), tanto: '施工 花子', due: '2026-12-24', joukyo: '', status: '対応中', done: '', memo: '長い備考。'.repeat(20) }] };
  const h = R0.todoHtml(s, s.todos), ths = [...h.matchAll(/<th class="([^"]*)" style="width:([\d.]+)%">([^<]+)<\/th>/g)];
  assert.deepEqual(ths.map(m => m[3]), ['No.', '起票日', '場所', '分類', '起票者', '内容', '対応者', '期限', '対応状況', '状態', '完了日', '備考']);
  assert.ok(Math.abs(ths.reduce((n, m) => n + +m[2], 0) - 100) < 0.5);
  assert.deepEqual(ths.filter(m => m[1] === 'c').map(m => m[3]), ['No.', '起票日', '分類', '起票者', '対応者', '期限', '状態', '完了日']);
  assert.match(h, /<nobr>現場 太郎<\/nobr>/);
  const ws = X.todoWorkbook(s, s.todos).worksheets[0];
  assert.ok(ws.getColumn(1).width >= 11 && [2, 8, 11].every(c => ws.getColumn(c).width >= 16));
});

test('台帳：列の幅を決めて、番号・版・日付・状態・発行日はまん中。種別は途中で折り返さない', () => {
  const s = sampleSite(), g = s.docs[0].group, h = R0.ledgerHtml(s, g), ths = [...h.matchAll(/<th class="([^"]*)" style="width:([\d.]+)%">([^<]+)<\/th>/g)];
  assert.deepEqual(ths.map(m => m[3]), ['番号', '種別', '名称', '版', '日付', '改訂の内容', '状態', '発行日', 'ファイル']);
  assert.equal(ths.reduce((n, m) => n + +m[2], 0), 100);
  assert.deepEqual(ths.filter(m => m[1] === 'c').map(m => m[3]), ['番号', '版', '日付', '状態', '発行日']);
  assert.match(h, /<nobr>施工要領書<\/nobr>/);
});

test('Excel の升目：英数字のつながった語（ファイル名など）は、語ごと次の行へ送られるぶんも見て、行を高くする', () => {
  assert.equal(gridLines('E-201_seigyoban_haisenzu_rev2.dwg', 12, 150), 3);   // 「E-」のあとで折れて、残り（223px）が2行
  assert.equal(gridLines('あいうえお', 12, 60), 1); assert.equal(gridLines('あいうえおか', 12, 60), 2); assert.equal(gridLines('ab cd', 12, 100), 1);
  assert.equal(gridLines('1行目\n2行目', 12, 100), 2);
});

test('現場情報：施工者が空なら 株式会社APT を出す。設備概要の数量・号機はまん中', () => {
  const s = sampleSite(); s.info.sekosha = '';
  const h = R0.infoHtml(s);
  assert.match(h, /<th>施工者（自社名）<\/th><td>株式会社APT<\/td>/);
  assert.match(R0.infoHtml({ ...s, info: { ...s.info, sekosha: 'サンプル工業' } }), /<th>施工者（自社名）<\/th><td>サンプル工業<\/td>/);
  assert.deepEqual([...h.matchAll(/<th class="([^"]*)"[^>]*>(設備の名称|数量|号機|備考)<\/th>/g)].map(m => [m[2], m[1]]), [['設備の名称', ''], ['数量', 'c'], ['号機', 'c'], ['備考', '']]);
});

import { PREFS, readPrefs } from '../src/core/prefs.js';
test('画面の設定：無い・壊れている・知らない値は、標準に戻す。知っている値は、そのまま使う', () => {
  const std = { theme: 'auto', tone: 'teal', bg: 'pic', size: 'm', motion: 'on', start: 'home', backup: '3', ask: 'on' };
  for (const t of [null, '', '{', '[]', '"x"', 'null', '{"theme":"pink","size":3}']) assert.deepEqual(readPrefs(t), std, String(t));
  assert.deepEqual(readPrefs('{"theme":"dark","tone":"green","x":1}'), { ...std, theme: 'dark', tone: 'green' });
  for (const d of PREFS) { assert.equal(new Set(d.opts.map(o => o[0])).size, d.opts.length); assert.ok(d.label && d.opts.every(o => o[1])); }
});

// ── Ver1.43：レビューの指摘 ──
import * as D43 from '../src/core/docs.js';
import { dayFlow as dayFlow43 } from '../src/core/home.js';
test('ファイルの参照：文書（過去の版も）・作業報告書の写真・日報の写真を、全部たどる', () => {
  const s = newSite(), d = newDoc({ group: 'zumen', type: '図面', title: 'a', file: { id: 'f1', name: 'a.pdf' } }); revUp(d, { file: { id: 'f2', name: 'b.pdf' } });
  const hk = newDoc({ group: 'shiryo', type: '作業報告書', title: 'h', tpl: 'houkoku', body: { photos: [{ id: 'p1', name: 'x.jpg' }] } }); revUp(hk, {});
  s.docs.push(d, hk); s.daily.push({ ...newDaily('2026-12-26'), photos: [{ id: 'q1', name: 'y.jpg' }, null] });
  assert.deepEqual(D43.fileRefs(s).map(r => r.id), ['f1', 'f2', 'p1', 'p1', 'q1']);
  for (const r of D43.fileRefs(s)) r.id = 'N' + r.id;                       // 参照そのものなので、書き換えると現場の中身が変わる
  assert.deepEqual(fileIdsOf(s), ['Nf1', 'Nf2', 'Np1', 'Nq1']);
});

test('台帳の Excel：発行の記録があれば、2枚目に「発行の記録」が付く', () => {
  const s = sampleSite(), g = 'shiryo', id = s.docs.find(d => d.group === g).id; s.issues = [];
  assert.equal(ledgerXl(s, g).sheets.length, 1);
  newIssue(s, { date: '2026-12-26', to: '<b>客先</b>', purpose: '承認用', docIds: [id], memo: '1行目\n2行目' });
  const x = ledgerXl(s, g).sheets;
  assert.deepEqual(x.map(y => [y.name, y.landscape]), [['施工資料台帳', true], ['発行の記録', true]]);
  for (const w of ['発-001', '2026年12月26日', '&lt;b&gt;客先&lt;/b&gt;', '承認用', '第1版', '2行目']) assert.ok(x[1].html.includes(w), w);
  assert.equal(ledgerXl(s, 'zumen').sheets.length, 1);                      // ほかの画面の記録は、入れない
});

test('同じ日の日報が2件（昼・夜）：作業報告書の下書きは、両方を合わせる。夜間の終了は、翌日の時刻で比べる', () => {
  const s = draftSite();
  s.daily.push({ ...newDaily('2026-12-22'), work: '夜間に清掃しました。', workers: [{ name: '夜勤 三郎', from: '22:00', to: '05:00' }, { name: '現場 太郎', from: '21:00', to: '23:30' }] });
  const a = HD.hkDraft(s, { yoshiki: 'jikan', date1: '2026-12-22' }, '2026-12-26');
  assert.deepEqual([a.start1, a.end1], ['08:30', '05:00']);
  assert.equal(a.sagyosha, '現場 太郎\n協力 一郎\n夜勤 三郎');
  assert.equal(a.sagyo, 'バッテリーを交換しました。\n動作を確認しました。\n夜間に清掃しました。');
  s.daily = s.daily.slice(-1);
  const b = HD.hkDraft(s, { yoshiki: 'jikan', date1: '2026-12-22' }, '2026-12-26');
  assert.deepEqual([b.start1, b.end1], ['21:00', '05:00']);
});

test('同じ日の日報が2件：ホームの「今日の流れ」は、写真・進捗・日報・報告メールを合わせて見る', () => {
  const s = sampleSite(), iso = '2026-12-28'; s.daily = [];
  s.daily.push({ ...newDaily(iso), work: '昼の作業', photos: [{ id: 'a' }], prog: { x: 10 } }, { ...newDaily(iso), work: '', photos: [{ id: 'b' }, { id: 'c' }], prog: { x: 20, y: 5 }, mailed: '2026-12-28T09:05:00' });
  const item = k => dayFlow43(s, iso).stages.flatMap(g => g.items).find(i => i.kind === k);
  assert.equal(item('photo').note, '3枚'); assert.equal(item('progress').note, '2件'); assert.equal(item('report').note, '9:05');
  assert.equal(item('daily').state, 'doing'); s.daily[1].work = '夜の作業'; assert.equal(item('daily').state, 'done');
});

test('日報に出す、時間刻みの予定：題に「（時間刻み）」を重ねない。数でない人数・車両に「人」「台」を付けない', () => {
  assert.equal(L.planTitle('工程表（時間刻み）'), '工程表（時間刻み）'); assert.equal(L.planTitle('夜間工程'), '夜間工程（時間刻み）');
  assert.equal(L.planCrew({ people: '要確認', cars: '要確認', memo: '' }), '人数 要確認　車両 要確認');
  assert.equal(L.planCrew({ people: 6, cars: '3', memo: '守衛所で受付' }), '6人　車両 3台　守衛所で受付'); assert.equal(L.planCrew({ people: '', cars: null }), '');
});

test('工程表の Excel の取り込み：施工者も読む（標準の 株式会社APT は、空のままにする）', () => {
  const rows = GANTT_ROWS.map(r => r.map(c => (c === '株式会社APT' ? 'サンプル工業株式会社' : c)));
  const x = S.readGanttExtras([{ name: 'a', rows }], 0, 5);
  assert.equal(x.info.sekosha, 'サンプル工業株式会社'); assert.equal(x.info.jusho, '○○県○○市○○町 1-2-3');
  const s = newSite(); S.applyGanttExtras(s, newSchedule('x', 'day'), x); assert.equal(s.info.sekosha, 'サンプル工業株式会社');
  assert.ok(!('sekosha' in S.readGanttExtras([{ name: 'a', rows: GANTT_ROWS }], 0, 5).info));
});

test('KYシート：字の誤りを直した（ヒヤリハット確認・資格証確認）', () => {
  const s = sampleSite(), d = newDoc({ group: 'shiryo', type: 'KYシート', title: 'KY', tpl: 'ky', body: newBody('ky', s, { date: '2026-12-28' }) });
  const html = R0.docHtml(s, d), xl = JSON.stringify(FX.docWorkbook(s, d).worksheets[0].getSheetValues());
  for (const t of [html, xl]) { assert.ok(t.includes('ヒヤリハット確認') && t.includes('資格証確認')); assert.ok(!/ヒアリハット|資格所/.test(t)); }
});

// Ver1.62：日報の日付を翌日に直してから、もう一度「工程表から下書き」を押したとき、「次回作業」の日付の行が前のまま残らない
import { freshNextHead } from '../src/core/daily.js';
test('次回作業の日付の行：日報の日付以前なら、次の作業日に直す。先の日付・日付の行がないときは、そのまま', () => {
  const nx = { date: '2026-12-30', names: ['据付'], text: '' };
  assert.equal(freshNextHead('12/29（火）\n・据付', '2026-12-29', nx), '12/30（水）\n・据付');
  assert.equal(freshNextHead('12/28（月）\n・据付\n・清掃', '2026-12-29', nx), '12/30（水）\n・据付\n・清掃');
  assert.equal(freshNextHead('12/31（木）\n・据付', '2026-12-29', nx), '12/31（木）\n・据付');
  assert.equal(freshNextHead('・12/29（火）の残り', '2026-12-29', nx), '・12/29（火）の残り');
  assert.equal(freshNextHead('12/29（火）\n・据付', '2026-12-29', null), '12/29（火）\n・据付');
  assert.equal(freshNextHead('1/5（火）\n・据付', '2026-12-29', { date: '2027-01-04', names: [] }), '1/5（火）\n・据付');
  assert.equal(freshNextHead('12/31（木）\n・据付', '2027-01-04', { date: '2027-01-05', names: [] }), '1/5（火）\n・据付');
});

// Ver1.63：作業報告書の写真の説明が長いとき、右が切れない（字を小さくして欄に収める。それでも入らない長さなら、確かめることに出す）
test('作業報告書：長い写真の説明・作業者名は、字を小さくして欄に収め、入らない長さは知らせる', () => {
  const long = '既設レールの切断と搬出を終え、取付穴の加工に入る前の床面の状態', over = long + long;
  const photo = cap => ({ id: 'a', cap, w: 4, h: 3 });
  const doc = cap => hkDoc({ photos: [photo(cap)], sagyosha: '現場 太郎、協力会社 見本次郎左衛門' });
  const cellOf = (html, t) => new RegExp(`<td([^>]*)>${t}`).exec(html)[1];
  const html = HK.houkokuHtml({ info: {}, docs: [] }, doc(long), null, {});
  const z = +/font-size:calc\(7\.7pt \* var\(--hk\) \* ([\d.]+)\)/.exec(cellOf(html, '状況写真①'))[1];
  assert.ok(z < 0.9 && z >= 0.55, `縮める割合 ${z}`);
  assert.match(cellOf(html, '協力会社 見本次郎左衛門'), /font-size/);
  assert.doesNotMatch(cellOf(html, '現場 太郎'), /font-size/);
  assert.doesNotMatch(cellOf(HK.houkokuHtml({ info: {}, docs: [] }, doc('作業前'), null, {}), '状況写真①'), /font-size/);
  const say = cap => HK.hkChecks(doc(cap).cur.body).filter(x => /写真.*説明が長/.test(x.text)).length;
  assert.deepEqual([say('作業前'), say(long), say(over)], [0, 0, 1]);
  const ws = houkokuWorkbook({ info: {} }, doc(long), null, {}).worksheets[0]; let fit = null;
  ws.eachRow(r => r.eachCell(c => { if (c.master === c && /^状況写真/.test(String(c.value))) fit = c.alignment.shrinkToFit; }));
  assert.equal(fit, true);
});

// Ver1.63：右上の「日付・会社名」の行。会社名が長くても、紙の右の外へ出ない（折り返す）
test('帳票：右上の日付・会社名の行は、長いとき折り返せる（日付の途中では折らない）', () => {
  const css = /\.rp \.iss \{([^}]*)\}/.exec(R0.PRINT_CSS)[1];
  assert.doesNotMatch(css, /nowrap/); assert.match(css, /overflow-wrap: anywhere/);
});

// Ver1.64：進捗率だけが入っていて、実績の日付が無い作業（緑の棒が出ない）を、予定の日付で埋める
test('工程表：実績の日付が無い作業を見つけ、予定の日付で入れる', () => {
  const T = (name, sd, ed, prog, more = {}) => newTask({ name, sd, ed, prog, ...more });
  const s = { unit: 'day', tasks: [
    T('済み', '2026-12-26', '2026-12-27', 100), T('今日より先の終わり', '2026-12-29', '2027-01-02', 100), T('途中', '2026-12-28', '2026-12-31', 40),
    T('日付あり', '2026-12-26', '2026-12-26', 100, { asd: '2026-12-27', aed: '2026-12-27' }), T('未着手', '2026-12-26', '2026-12-31', 0), T('これから', '2027-01-03', '2027-01-04', 100), T('予定なし', '', '', 50)] };
  const list = S.actualFromPlan(s, '2026-12-30');
  assert.deepEqual(list.map(x => [x.t.name, x.asd, x.aed]), [['済み', '2026-12-26', '2026-12-27'], ['今日より先の終わり', '2026-12-29', '2026-12-30'], ['途中', '2026-12-28', '']]);
  assert.equal(s.tasks[0].asd || '', '');   // 見るだけでは、書き換えない
  assert.equal(S.noActual(s.tasks[5]), true); assert.equal(S.noActual(s.tasks[3]), false); assert.equal(S.noActual(s.tasks[4]), false);
});

// Ver1.64：過去の日報を、日付から開く・足す
test('日報：工事の日ごとに、日報の有無を出す（休みの日は、日報があるときだけ）', () => {
  const site = { info: {}, daily: [], schedules: [{ unit: 'day', holidays: [], tasks: [newTask({ name: '据付', sd: '2026-12-24', ed: '2026-12-29' }), newTask({ name: '立会', kubun: '検査・立会', sd: '2027-01-04', ed: '2027-01-04' })] }] };
  site.daily = [{ id: 'a', date: '2026-12-25' }, { id: 'b', date: '2026-12-25' }, { id: 'c', date: '2026-12-20' }, { id: 'z', date: '' }];
  const v = dailyDaysOf(site, '2026-12-30');
  assert.deepEqual(v.map(x => [x.date, x.ids]).filter(x => x[1].length), [['2026-12-20', ['c']], ['2026-12-25', ['a', 'b']]]);
  assert.ok(v.some(x => x.date === '2026-12-24' && !x.ids.length) && v.some(x => x.date === '2026-12-28')); assert.ok(!v.some(x => x.date === '2026-12-21' || x.date > '2026-12-30'));
  assert.deepEqual(v.at(-1), { date: '2026-12-30', ids: [] });   // 今日は、いつも出す
  assert.deepEqual(dailyDaysOf({ daily: [], schedules: [] }, '2026-12-30'), [{ date: '2026-12-30', ids: [] }]);
});
test('日報：過去の日報を足すときは、その日より前の、いちばん近い日報から引き継ぐ', () => {
  const ds = [{ id: 'a', date: '2026-12-25' }, { id: 'b', date: '2026-12-28' }, { id: 'c', date: '2026-12-30' }, { id: 'z', date: '' }];
  assert.equal(nearestDaily(ds, '2026-12-29').id, 'b'); assert.equal(nearestDaily(ds, '2026-12-28').id, 'b'); assert.equal(nearestDaily(ds, '2026-12-01').id, 'a'); assert.equal(nearestDaily([], '2026-12-01'), null);
});
test('日報：予定の日付で埋めた実績は、あとから足した過去の日報の日付に直る', () => {
  const t = newTask({ id: 't', name: '据付', sd: '2026-12-26', ed: '2026-12-29', prog: 100 }), site = { daily: [{ id: 'a', date: '2026-12-27', prog: {} }, { id: 'b', date: '2026-12-28', prog: {} }], schedules: [{ unit: 'day', tasks: [t] }] };
  S.fillActual(S.actualFromPlan(site.schedules[0], '2026-12-30')); assert.deepEqual([t.asd, t.aed], ['2026-12-26', '2026-12-29']);
  L.setDailyProgress(site, site.daily[0], 't', 50); L.setDailyProgress(site, site.daily[1], 't', 100);
  assert.deepEqual([t.asd, t.aed, t.prog], ['2026-12-27', '2026-12-28', 100]);
  // じかに直した日付は、そのまま
  const u = newTask({ id: 'u', name: '配線', sd: '2026-12-26', ed: '2026-12-29', prog: 100 }); site.schedules[0].tasks.push(u); S.fillActual(S.actualFromPlan(site.schedules[0], '2026-12-30')); u.asd = '2026-12-25';
  L.setDailyProgress(site, site.daily[1], 'u', 100); assert.equal(u.asd, '2026-12-25');
});
