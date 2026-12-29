// Ver1.61：いろいろな入れ方で試して見つけた不具合（工程表・日報）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSite } from '../src/core/model.js';
import { newSchedule, newTask, importTasks, planPeople, scheduleSpan } from '../src/core/schedule.js';
import { slidePlan } from '../src/core/slide.js';
import { newDaily, draftFromSchedule, nextFromSchedule } from '../src/core/daily.js';
import { homeSummary } from '../src/core/home.js';
import { setDailyProgress, syncDaily } from '../src/core/link.js';
import { buildGanttSheets } from '../src/core/gantt_xlsx.js';
import ExcelJS from 'exceljs';

const dayPlan = (...tasks) => { const s = newSite(), g = newSchedule('工程表', 'day'); g.tasks = tasks.map(t => newTask(t)); s.schedules = [g]; return [s, g]; };

test('取り込み：開始日が未定でも、担当・人数などが入っている行は、作業にする（区分の見出しにしない）', () => {
  const g = newSchedule('x', 'day');
  importTasks(g, [{ name: '据付工', sd: '' }, { name: '搬入', sd: '2027/1/18', ed: '2027/1/18' }, { name: '試運転', sd: '未定', ed: '未定', tanto: '施工 花子', nin: 2 }, { name: '片付け', sd: '2027/1/20', ed: '' }], 'replace');
  assert.deepEqual(g.tasks.map(t => [t.kubun, t.name, t.sd, t.tanto]), [['据付工', '搬入', '2027-01-18', ''], ['据付工', '試運転', '', '施工 花子'], ['据付工', '片付け', '2027-01-20', '']]);
});

test('取り込み：年の無い終わりの日が、始まりより前になるときは、次の年にする（打ち間違いらしいものは、そのまま知らせる）', () => {
  const g = newSchedule('x', 'day'); g.tasks = [newTask({ name: 'a', sd: '2027-03-01', ed: '2027-03-01' })];
  importTasks(g, [{ name: '本体据付', sd: '4/1', ed: '12/20' }, { name: '打ち間違い', sd: '4/10', ed: '4/9' }], 'add');
  assert.deepEqual(g.tasks.slice(1).map(t => [t.sd, t.ed]), [['2027-04-01', '2027-12-20'], ['2027-04-10', '2027-04-09']]);
});

test('日程をまとめてずらす：2年を超える作業でも、長さ（作業日の数）は変わらない', () => {
  const [, g] = dayPlan({ name: '全体', sd: '2027-01-04', ed: '2029-12-28' });
  const [x] = slidePlan(g, { from: '2027-01-01', days: 1, skip: true, base: '2026-12-01' });
  assert.deepEqual([x.sd, x.ed], ['2027-01-05', '2029-12-31']);
  g.holidays = []; const far = slidePlan(g, { from: '2027-01-01', days: 900, skip: true, base: '2026-12-01' })[0]; assert.ok(far.sd > '2030-05-01', far.sd);
});

test('予定人員：小数の人員を足しても、半端な数（0.8999…）にならない。Excel も小数のまま出る', () => {
  const d = '2027-01-05', [s, g] = dayPlan({ name: 'a', sd: d, ed: d, nin: 0.3 }, { name: 'b', sd: d, ed: d, nin: 0.6 });
  assert.equal(planPeople(g, d), 0.9);
  const wb = new ExcelJS.Workbook(); buildGanttSheets(wb, s, g); let hit = 0; wb.worksheets[0].eachRow(r => r.eachCell(c => { if (c.formula && /SUMPRODUCT\(\(.*"◆"/.test(c.formula) && c.result === 0.9) { hit++; assert.match(c.numFmt, /General|#/); } })); assert.ok(hit);
});

test('日報の作業日を、いったん空にして入れ直しても、工程表でじかに直した進捗率は、そのまま', () => {
  const [s, g] = dayPlan({ name: 'a', sd: '2027-01-04', ed: '2027-01-08' }), t = g.tasks[0], d = newDaily('2027-01-05'); s.daily.push(d);
  setDailyProgress(s, d, t.id, 50); t.prog = 70;
  d.date = ''; syncDaily(s, d); d.date = '2027-01-05'; syncDaily(s, d); assert.equal(t.prog, 70);
  t.prog = 50; s.daily = []; syncDaily(s, d); assert.equal(t.prog, 0);   // 日報を消したときは、入れる前に戻る
});

test('工程表の日の並び：何も入っていない人員・天候の行の日付は、数えない', () => {
  const [, g] = dayPlan({ name: 'a', sd: '2027-04-02', ed: '2027-04-08' });
  g.crew = [{ date: '2027-01-04', people: '', cars: '', memo: '', weather: '' }, { date: '2027-04-10', people: 0, cars: '', memo: '', weather: '' }];
  assert.deepEqual(scheduleSpan(g), { from: '2027-04-02', to: '2027-04-10' });
});

test('日報の下書き：名前の無い作業は、入れない', () => {
  const [s] = dayPlan({ name: '搬入', sd: '2027-01-05', ed: '2027-01-05' }, { name: ' ', sd: '2027-01-05', ed: '2027-01-05' });
  assert.equal(draftFromSchedule(s, '2027-01-05'), '・搬入');
});

test('登録した休工日：前の日から続いているだけの作業は、次回作業・「まだ無い日報」に出さない。その日に始まる作業は出す', () => {
  const [s, g] = dayPlan({ name: '据付', sd: '2026-12-21', ed: '2027-01-08' });
  g.holidays = ['2026-12-29', '2026-12-30', '2026-12-31'].map(date => ({ date, name: '休工' }));
  assert.equal(nextFromSchedule(s, '2026-12-28').date, '2027-01-01');
  assert.deepEqual(homeSummary(s, '2027-01-01').daily.missing.filter(d => d >= '2026-12-28'), ['2026-12-28']);
  g.tasks.push(newTask({ name: '点検', sd: '2026-12-30', ed: '2026-12-30' }));
  assert.deepEqual([nextFromSchedule(s, '2026-12-28').date, nextFromSchedule(s, '2026-12-28').names], ['2026-12-30', ['点検']]);
  assert.ok(homeSummary(s, '2027-01-01').daily.missing.includes('2026-12-30'));
});

// ── 保存と復元・取り込み・メール ──
import JSZip from 'jszip';
import { normalizeSite } from '../src/core/model.js';
import { packSite, unpackAny, siteFromJson, zipNameOf } from '../src/core/archive.js';
import { readInbox } from '../src/core/inbox.js';
import { parseDateCell, parseDateNear } from '../src/core/table.js';
import { readStatus, importTodos } from '../src/core/todo.js';
import { mailtoUrl, mailEml, swapLines } from '../src/core/mail.js';
import { infoValue } from '../src/core/model.js';

test('現場ファイル：添付の1つが壊れていても、現場と、読める添付は開く。読めなかった名前を返す', async () => {
  const s = newSite('見本'), big = new Uint8Array(4000).map((_, i) => (i * i * 7919 + (i >> 3) * 131) % 253);
  const buf = Buffer.from(await packSite(s, [{ id: 'f1', name: 'A.pdf', data: big }, { id: 'f2', name: 'B.pdf', data: new Uint8Array([1, 2, 3]) }]));
  const at = buf.indexOf('files/f1_A.pdf') + 'files/f1_A.pdf'.length + 200; for (let k = 0; k < 400; k++) buf[at + k] = 0xff;   // f1 の中身だけを壊す
  const { items: [it] } = await unpackAny(buf);
  assert.equal(it.site.info.koji, '見本'); assert.deepEqual([it.files.map(f => f.id), it.lost], [['f2'], ['A.pdf']]);
});

test('JSON を開く：現場のデータでないもの・壊れたものは、わかる文で断る', () => {
  for (const t of ['{"name":"x"}', '5', '"abc"', '[{"a":1}]', 'null', '{"site":[1]}', '{"a":', '']) assert.throws(() => siteFromJson(t), /現場ファイルではありません|壊れて/, t);
  assert.equal(siteFromJson('\ufeff{"info":{"koji":"見本"}}').info.koji, '見本'); assert.equal(siteFromJson('{"site":{"info":{"koji":"見本"}}}').info.koji, '見本'); assert.equal(siteFromJson('{"schedules":[]}').schedules.length, 0);
});

test('保存のファイル名：同じ名前の現場がほかにあるときは、分かれる名前にする', () => {
  const a = newSite('点検'), b = newSite('点検'), c = newSite('別');
  assert.equal(zipNameOf([a, c], a, '2026-12-29'), `${zipNameOf([a], a, '2026-12-29')}`); assert.match(zipNameOf([a, c], a, '2026-12-29'), /点検_20261229\.zip$/);
  const x = zipNameOf([a, b], a, '2026-12-29'), y = zipNameOf([a, b], b, '2026-12-29'); assert.notEqual(x, y); assert.match(x, /_20261229\.zip$/);
});

test('メールの工期：令和・時刻つきも、始まりと終わりを正しく読む。読めない書き方は、知らせる', () => {
  const N = '2026-12-29', r = v => { const x = readInbox(`■ 工期：${v}`, N); return [x.found.from || '', x.found.to || '', x.notes.length]; };
  for (const [v, a, z] of [['令和8年1月12日～令和8年1月20日', '2026-01-12', '2026-01-20'], ['R8/1/12～R8/1/20', '2026-01-12', '2026-01-20'], ['令和9年1月12日(火)～20日', '2027-01-12', '2027-01-20'], ['2026/12/26 9:00～2026/12/28 17:00', '2026-12-26', '2026-12-28'],
    ['12月28日 8時～1月5日', '2026-12-28', '2027-01-05'], ['1/12（火）～15（金）', '2027-01-12', '2027-01-15'], ['2026/4/1～12/20', '2026-04-01', '2026-12-20'], ['1/12 9:00～17:00', '2027-01-12', '']]) assert.deepEqual(r(v), [a, z, 0], v);
  assert.deepEqual(r('平成30年4月1日～4月5日'), ['', '', 1]); assert.deepEqual(r('2026/12/26～年明け5日ごろ'), ['2026-12-26', '', 1]); assert.deepEqual(r('2026年1月～3月'), ['', '', 1]);
  assert.equal(parseDateCell('令和元年5月1日'), '2019-05-01'); assert.equal(parseDateNear('令和元年5月1日', N), '2019-05-01');
});

test('TODO の状態：文の途中に「完了」「済」があるだけでは、完了にしない。書いてあった文は、残す', () => {
  const m = { '発注済み（1/15 納入待ち）': '保留', '完了予定 1/10': '対応中', 未済: '未着手', 着手前: '未着手', 一部完了: '対応中', '完了していない': '未着手', '対応済': '完了', '完了(12/20)': '完了', 完: '完了', 完了: '完了', '○': '完了', Closed: '完了', 進行中: '対応中', 着手: '対応中' };
  for (const [k, v] of Object.entries(m)) assert.equal(readStatus(k), v, k);
  const s = newSite(); importTodos(s, [{ content: 'a', status: '発注済み（1/15 納入待ち）' }, { content: 'b', status: '完了予定 1/10', joukyo: '手配中', memo: 'x' }, { content: 'c', status: '対応済み' }], 'add', '2026-12-29');
  assert.deepEqual(s.todos.map(t => [t.joukyo, t.memo]), [['発注済み（1/15 納入待ち）', ''], ['手配中', 'x\n状態：完了予定 1/10'], ['', '']]);
});

test('報告メールの宛先：「名前 <アドレス>」・全角の＠も使う。使えなかったものは、返す', () => {
  const m = mailtoUrl({ to: 'a@example.co.jp; 施工 花子 <b@example.co.jp>, c＠example.co.jp' });
  assert.deepEqual([m.to, m.bad], [['a@example.co.jp', 'b@example.co.jp', 'c@example.co.jp'], []]);
  assert.deepEqual(mailtoUrl({ to: 'a@example.co.jp, 現場 太郎; b@example' }).bad, ['現場 太郎', 'b@example']); assert.deepEqual(mailtoUrl({ to: '' }).bad, []);
  assert.match(mailEml({ to: '施工 花子 <b@example.co.jp>', subject: 'x', body: 'y' }), /^To: b@example\.co\.jp\r?$/m);
});

test('報告メール：直した本文は残して、変わった行（あいさつ・署名）だけを入れ替える', () => {
  const a = '様\n\nAPT 花子です。\n内容\n\n-- \nAPT\n花子', b = a.replace('APT 花子です', 'APT 太郎です').replace(/花子$/, '太郎');
  assert.equal(swapLines(a.replace('内容', '直した内容\n花子'), a, b), b.replace('内容', '直した内容\n花子'));
  assert.equal(swapLines('x', a, `${a}\nふえた行`), null);
});

test('現場情報：日付の欄は、いろいろな書き方でもそろえる。文字の欄に来た日付・時刻のセルは、見えている形に近づける', () => {
  const s = normalizeSite({ info: { from: '2026/12/26', to: '令和9年1月5日', nonyu: '2010-04-01' } }); assert.deepEqual([s.info.from, s.info.to, s.info.nonyu], ['2026-12-26', '2027-01-05', '2010-04-01']);
  assert.equal(normalizeSite({ info: { from: '未定' } }).info.from, '未定');
  assert.deepEqual([infoValue('nonyu', '2010-04-01'), infoValue('kado', '1899-12-30T08:00'), infoValue('kado', '2026-12-26'), infoValue('from', '2026/12/26'), infoValue('koji', '見本'), infoValue('from', '未定')], ['2010年4月', '8:00', '2026年12月26日', '2026-12-26', '見本', '']);
});
