import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtDate, addDays, dayDiff, esc, toMin } from '../src/core/util.js';
import { normalizeSite, newSite, siteLabel, INFO_FIELDS } from '../src/core/model.js';
import { parseCSV, toCSV, guessMapping, findHeaderRow, mapRows, parseDateCell, parseTimeCell, labelPairs } from '../src/core/table.js';
import { newSchedule, newTask, scheduleDays, barRange, scheduleWarnings, tasksOnDate, scheduleFileName, importTasks, TASK_TARGETS, kubunList } from '../src/core/schedule.js';
import { newDaily, newWorker, workerHours, dailyTotals, monthlyReport, alMonthly, personNames, draftFromSchedule } from '../src/core/daily.js';
import { newTodo, isOverdue, filterTodos, importTodos, readStatus, todoStats, TODO_TARGETS } from '../src/core/todo.js';
import { newDoc, autoDocNo, revUp, allRevs, newIssue, fileIdsOf, exportName } from '../src/core/docs.js';
import { TEMPLATES, newBody, shijiRows } from '../src/core/templates.js';
import * as R from '../src/core/report.js';
import * as X from '../src/core/xlsx.js';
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
  const rows = [['現場カルテ', '', ''], ['案件No', 'E26-001', '', '調査者', '', '岡田'], ['客先名称', '', 'A社'], ['住所'], ['東京都○○']];
  const p = labelPairs(rows, INFO_FIELDS);
  assert.equal(p.ankenNo, 'E26-001'); assert.equal(p.kyaku, 'A社'); assert.equal(p.tanto, '岡田'); assert.equal(p.jusho, '東京都○○');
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

test('日報：時間と集計、月報、AL月報', () => {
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
  const b = sampleSite(); b.info.koji = '別の現場'; b.daily[0].date = '2026-12-10';
  const al = alMonthly([a, b], '現場 太郎', '2026-12');
  assert.deepEqual(al.rows.map(r => r.date), ['2026-12-10', '2026-12-26', '2026-12-27']);
  assert.equal(al.totals.days, 3); assert.equal(al.totals.hours, 24); assert.equal(al.totals.fare, 500);
  assert.ok(personNames([a, b]).includes('協力 一郎'));
  assert.ok(draftFromSchedule(a, '2026-12-28').includes('稼働立会'));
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
  revUp(y, { note: '手順を直した', by: '岡田', date: '2026-12-25' });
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
  assert.ok(y.gaiyo.includes('サンプル物流株式会社') && y.gaiyo.includes('2号機 昇降ワイヤ交換工事') && y.gaiyo.includes('2026年12月26日'));
  const rows = shijiRows(s, s.schedules[0], '2026-12-27');
  assert.deepEqual(rows.map(r => r.work), ['新しいワイヤの取付け・張り調整', '原点・位置の再学習', '試運転']);
  assert.equal(rows[1].time, '13:00〜15:00');
  assert.equal(newBody('shiji', s, { date: '2026-12-27' }).rows.length, 4);
  assert.throws(() => newBody('none', s));
});

test('帳票：空の現場でも出る・文字はエスケープされる', () => {
  const e = newSite(); e.info.kyaku = '<A&B>';
  const sc = newSchedule(); const d = newDaily('2026-12-26');
  const doc = newDoc({ group: 'shiryo', type: '施工要領書', tpl: 'youryou', body: newBody('youryou', e), title: 'T' });
  e.docs.push(doc);
  const iss = newIssue(e, { docIds: [doc.id], to: 'X<社>' });
  const all = [R.infoHtml(e), R.scheduleHtml(e, sc), R.dailyHtml(e, d, 'houkoku'), R.dailyHtml(e, d, 'al'), R.monthlyHtml(e, '2026-12'), R.alMonthlyHtml([e], '', '2026-12'),
    R.todoHtml(e, e.todos), R.ledgerHtml(e, 'zumen'), R.ledgerHtml(e, 'shiryo'), R.issueHtml(e, iss), R.docHtml(e, doc)];
  for (const h of all) { assert.equal(typeof h, 'string'); assert.ok(!h.includes('<A&B>')); assert.ok(!h.includes('undefined'), h.slice(0, 200)); assert.ok(!h.includes('NaN')); }
  assert.ok(R.infoHtml(e).includes('&lt;A&amp;B&gt;'));
  assert.ok(R.issueHtml(e, iss).includes('X&lt;社&gt;'));
  const s = sampleSite();
  const g = R.scheduleHtml(s, s.schedules[0]);
  assert.ok(g.includes('1日目') && g.includes('機械工事') && g.includes('class="slot gbar"'));
  revUp(s.docs[0], { note: '直した', by: 'x' });
  const dh = R.docHtml(s, s.docs[0]);
  assert.ok(dh.includes('第2版') && dh.includes('改訂履歴') && dh.includes('直した'));
  s.schedules[0].unit = 'day';
  assert.ok(R.scheduleHtml(s, s.schedules[0]).includes('2026年12月'));
});

test('Excel：工程表の往復、TODO の往復、空でも書ける', async () => {
  const s = sampleSite(), sc = s.schedules[0];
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
    X.dailyWorkbook(empty, newDaily('')), X.monthlyWorkbook(empty, '2026-12'), X.alMonthlyWorkbook([empty], '', '2026-12'), X.dailyWorkbook(s, s.daily[0]), X.monthlyWorkbook(s, '2026-12'), X.ledgerWorkbook(s, 'shiryo')])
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
