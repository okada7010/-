// Ver1.67：取り込みのときの照合（いまあるものと見比べて、無いものだけを足す）
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitRows, taskSame, todoSame, mergePlan, applyMerge, pickSite } from '../src/core/merge.js';
import { newSite, normalizeSite } from '../src/core/model.js';
import { newSchedule, newTask, importTasks, compareTasks, applyGanttExtras } from '../src/core/schedule.js';
import { importTodos, compareTodos, newTodo } from '../src/core/todo.js';
import { newDaily, dailyBook } from '../src/core/daily.js';
import { newDoc, haveFile } from '../src/core/docs.js';

const T = (name, sd = '', ed = sd, o = {}) => newTask({ name, sd, ed, ...o });
const day = (...tasks) => ({ ...newSchedule('工程表', 'day'), tasks });
const D = (id, date, o = {}) => ({ ...newDaily(date), id, ...o });
const clone = x => JSON.parse(JSON.stringify(x));

test('照合：同じ名前の作業が何日もあるときは、数を合わせて、足りない分だけを「無い」とする。日付だけ違うものは「ある」', () => {
  const have = [T('清掃', '2026-12-01'), T('清掃', '2026-12-02'), T('据付', '2026-12-03', '2026-12-05')];
  const r = splitRows(have, [T('清掃', '2026-12-02'), T('清掃', '2026-12-01'), T('清掃', '2026-12-09'), T('据 付', '2026-12-04', '2026-12-06'), T('試運転', '2026-12-10')], taskSame);
  assert.deepEqual(r.fresh.map(t => [t.name, t.sd]), [['清掃', '2026-12-09'], ['試運転', '2026-12-10']]);
  assert.deepEqual(r.diff.map(x => [x.row.sd, x.cur.sd]), [['2026-12-04', '2026-12-03']]); assert.equal(r.same, 2);
});

test('照合：区分が違う同じ名前の作業は、別の作業。どちらかの区分が空なら、同じ作業', () => {
  const have = [T('試運転', '2026-12-01', '2026-12-01', { kubun: '機械' })];
  assert.equal(splitRows(have, [T('試運転', '2026-12-01', '2026-12-01', { kubun: '電気' })], taskSame).fresh.length, 1);
  assert.equal(splitRows(have, [T('試運転', '2026-12-01')], taskSame).fresh.length, 0);
});

test('工程表の取り込み：無いものだけを、表の並びの所に足す。いまの作業（進捗率・日付）は変わらない', () => {
  const s = day(T('搬入', '2026-12-01', '2026-12-01', { prog: 100 }), T('試運転', '2026-12-10', '2026-12-10', { prog: 20 })), ids = s.tasks.map(t => t.id);
  const recs = [{ name: '搬入', sd: '2026/12/1' }, { name: '据付', sd: '2026/12/3', ed: '2026/12/5' }, { name: '試運転', sd: '2026/12/12' }];
  const c = compareTasks(s, recs); assert.deepEqual([c.fresh.length, c.diff.length, c.same], [1, 1, 1]); assert.match(c.fresh[0], /据付/); assert.match(c.diff[0], /試運転.*12\/10.*12\/12/);
  assert.equal(importTasks(s, recs, 'new'), 1);
  assert.deepEqual(s.tasks.map(t => [t.name, t.sd, t.prog || '']), [['搬入', '2026-12-01', 100], ['据付', '2026-12-03', ''], ['試運転', '2026-12-10', 20]]);
  assert.deepEqual([s.tasks[0].id, s.tasks[2].id], ids);
  assert.equal(importTasks(s, recs, 'new'), 0, 'もう一度取り込んでも、増えない');
});

test('工程表の取り込み：実績人員・天候も、無い日・空の欄だけを足す', () => {
  const s = day(T('搬入', '2026-12-01')); s.crew = [{ date: '2026-12-01', people: 5, cars: '', memo: '', weather: '' }];
  applyGanttExtras(newSite(), s, { isGantt: true, crew: [{ date: '2026-12-01', people: 3, weather: '晴' }, { date: '2026-12-02', people: 4, weather: '曇' }], holidays: [], info: {}, sched: {} }, 'new');
  assert.deepEqual(s.crew.map(c => [c.date, c.people, c.weather]), [['2026-12-01', 5, '晴'], ['2026-12-02', 4, '曇']]);
});

test('TODO の取り込み：同じ内容（場所も同じ）は足さない', () => {
  const site = newSite(); site.todos = [newTodo([], { content: '安全カバーの手配', place: '1号機', status: '完了' })];
  const recs = [{ content: '安全カバーの 手配', place: '1号機' }, { content: '安全カバーの手配', place: '2号機' }, { content: '図面の改訂' }];
  assert.deepEqual([compareTodos(site, recs).fresh.length, compareTodos(site, recs).same + compareTodos(site, recs).diff.length], [2, 1]);
  assert.equal(importTodos(site, recs, 'new'), 2); assert.deepEqual(site.todos.map(t => [t.no, t.status]), [[1, '完了'], [2, '未着手'], [3, '未着手']]);
  assert.equal(importTodos(site, recs, 'new'), 0);
});

const base = () => {
  const s = normalizeSite({ id: 's1', info: { kyaku: 'サンプル物流株式会社', genba: '第一物流センター' } });
  s.schedules = [{ ...day({ ...T('据付', '2026-12-01', '2026-12-10'), id: 'ta' }), id: 'k1' }];
  s.daily = [D('d1', '2026-12-01', { work: '搬入', prog: { ta: 20 } }), D('d2', '2026-12-02', { work: '据付', prog: { ta: 50 }, photos: [{ id: 'p2', name: 'a.jpg' }] })];
  s.todos = [newTodo([], { content: '手配' })]; return s;
};

test('現場ファイルの照合：消えた日報だけを足す。進捗率・実績も、日報に合わせて戻る。いまの内容は変えない', () => {
  const old = base(), now = clone(old); now.daily = [D('d3', '2026-12-03', { work: '新しい日報' })]; now.info.jusho = ''; old.info.jusho = '住所A'; now.info.genba = '直した現場名';
  const plan = mergePlan(now, old), days = plan.rows.filter(r => r.kind === 'daily');
  assert.deepEqual(days.map(r => [r.item.id, r.on]), [['d2', true], ['d1', true]], '新しい日から並ぶ');
  assert.deepEqual(plan.rows.filter(r => r.kind === 'info').map(r => r.item.k), ['jusho'], '空の項目だけ');
  const ids = applyMerge(now, old, plan.rows.filter(r => r.on));
  assert.deepEqual(now.daily.map(d => d.date).sort(), ['2026-12-01', '2026-12-02', '2026-12-03']); assert.deepEqual(ids, ['p2']);
  assert.deepEqual([now.schedules[0].tasks[0].prog, now.schedules[0].tasks[0].asd], [50, '2026-12-01']);
  assert.deepEqual([now.info.genba, now.info.jusho, now.todos.length], ['直した現場名', '住所A', 1]);
  assert.equal(mergePlan(now, old).rows.length, 0, 'もう一度開いても、足すものは無い');
  now.daily.find(d => d.id === 'd1').work = 'x'; assert.equal(old.daily.find(d => d.id === 'd1').work, '搬入', '読んだ側と、中身を共有しない');
});

test('現場ファイルの照合：同じ日の日報があるとき（別の PC で作ったもの）は、はじめはチェックを付けない。手で直した進捗率は変えない', () => {
  const old = base(), now = clone(old); now.daily = [D('z1', '2026-12-01', { work: '別の PC で書いた' })]; now.schedules[0].tasks[0].prog = 80;
  const rows = mergePlan(now, old).rows; assert.deepEqual(rows.map(r => [r.item.id, r.on]), [['d2', true], ['d1', false]]); assert.match(rows[1].note, /この日の日報/);
  applyMerge(now, old, rows.filter(r => r.on)); assert.equal(now.schedules[0].tasks[0].prog, 80);
});

test('現場ファイルの照合：別に作り直した工程表でも、作業を名前で合わせて、日報の進捗率をつなぐ', () => {
  const old = base(), now = newSite(); now.schedules = [day(T('据付', '2026-12-01', '2026-12-10'))];
  const plan = mergePlan(now, old, ['daily']); assert.ok(plan.rows.every(r => r.kind === 'daily'));
  applyMerge(now, old, plan.rows.filter(r => r.on)); const t = now.schedules[0].tasks[0];
  assert.deepEqual([Object.keys(now.daily.find(d => d.date === '2026-12-02').prog), t.prog], [[t.id], 50]);
  const no = newSite(); applyMerge(no, old, mergePlan(no, old, ['daily']).rows); assert.deepEqual(no.daily.map(d => d.prog), [{}, {}], '相手の作業が無ければ、進捗率は付けない');
});

test('現場ファイルの照合：工程表・TODO・図面も、無いものだけ。番号が重なるときは、新しい番号にする', () => {
  const now = base(), old = clone(now); old.schedules[0].tasks.push(T('撤去', '2026-12-11')); old.schedules.push(day(T('夜間', '2026-12-12'))); old.schedules[1].name = '別の工程表';
  const a = newDoc({ group: 'zumen', type: '図面', title: '配置図', no: 'Z-001' }), b = newDoc({ group: 'zumen', type: '図面', title: '断面図', no: 'Z-001' }); now.docs = [a]; old.docs = [clone(a), b]; old.todos.push(newTodo(old.todos, { content: '追加の手配' }));
  const plan = mergePlan(now, old); assert.deepEqual(plan.rows.map(r => r.kind), ['task', 'sched', 'todo', 'doc']);
  applyMerge(now, old, plan.rows); assert.deepEqual(now.schedules.map(s => s.tasks.map(t => t.name)), [['据付', '撤去'], ['夜間']]);
  assert.deepEqual(now.docs.map(d => d.title), ['配置図', '断面図']); assert.notEqual(now.docs[1].no, 'Z-001'); assert.equal(now.todos.length, 2);
});

test('ファイルの中から、いまの現場を選ぶ：同じ現場 → 同じ名前 → 1つだけならそれ', () => {
  const s = base(), x = { ...base(), id: 'o1' }, y = normalizeSite({ id: 'o2', info: { kyaku: '見本運輸' } });
  assert.equal(pickSite(s, [y, x, clone(s)]).id, 's1'); assert.equal(pickSite(s, [y, x]).id, 'o1'); assert.equal(pickSite(s, [y]).id, 'o2'); assert.equal(pickSite(s, [y, { ...y, id: 'o3' }]), null);
});

test('図面・資料の取り込み：同じ名前・同じ大きさのファイルは「もうある」。大きさが違えば、別のもの', () => {
  const site = newSite(), d = newDoc({ group: 'zumen', type: '図面', title: '配置図', no: 'Z-001', file: { id: 'f', name: '配置図.pdf', size: 100 } }); site.docs = [d];
  assert.equal(haveFile(site.docs, { name: '配置図 (1).pdf', size: 100 }).same, true); assert.equal(haveFile(site.docs, { name: '配置図.pdf', size: 200 }).same, false); assert.equal(haveFile(site.docs, { name: '断面図.pdf', size: 100 }), null);
});

test('日報の一覧：作った日報は1件も落とさない（日付なし・同じ日の2件目も）。まだ無い日は、別に並べる', () => {
  const site = newSite(); site.schedules = [day(T('据付', '2026-12-26', '2026-12-30'))];
  site.daily = [D('a', '2026-10-05'), D('b', '2026-12-26'), D('c', '2026-12-26'), D('n', ''), D('e', '2026-12-28')];
  const r = dailyBook(site, '2026-12-30'); assert.deepEqual(r.made.map(d => d.id), ['e', 'b', 'c', 'a', 'n']); assert.ok(r.yet.includes('2026-12-30') && r.yet.includes('2026-12-29') && !r.yet.includes('2026-12-28')); assert.equal(r.yet[0], '2026-12-30');
});
