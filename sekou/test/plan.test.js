// Ver1.44〜：日程をずらす・ひな型・全現場・バックアップの知らせ・日報の候補
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSite } from '../src/core/model.js';
import { newSchedule, newTask, sortTasks, dragDates } from '../src/core/schedule.js';
import { newDaily, newWorker } from '../src/core/daily.js';
import { newDoc } from '../src/core/docs.js';
import { newBody } from '../src/core/templates.js';
import { sampleSite } from '../src/core/sample.js';
import { fixtureSite } from './fixture_site.mjs';

const { slidePlan, applySlide, slideSkipDefault } = await import('../src/core/slide.js').catch(() => ({}));
const { siteFromTemplate } = await import('../src/core/copy_site.js').catch(() => ({}));
const { boardRows } = await import('../src/core/home.js');
const { noteChange, noteSaved, backupState } = await import('../src/core/backup.js').catch(() => ({}));
const { workerLists, WEATHER, skyMark } = await import('../src/core/daily.js');

// 2026-12-25(金) 26(土) 27(日) 28(月) 29(火) … 2027-01-01(金・元日) 02(土) 03(日) 04(月)
const sched = (...ts) => { const s = newSchedule('工程', 'day'); s.tasks = ts.map(([name, sd, ed, x]) => newTask({ name, sd, ed, ...x })); return s; };
const got = p => p.map(x => [x.t.name, x.sd, x.ed]);

test('日程をずらす：指定日から後の、終わっていない作業だけが動く。始まっている作業は、終わりだけ動く', () => {
  const s = sched(['済', '2026-12-28', '2026-12-28', { prog: 100 }], ['途中', '2026-12-24', '2026-12-28', { prog: 50 }], ['実績あり', '2026-12-28', '2026-12-29', { asd: '2026-12-28' }], ['後', '2026-12-29', '2026-12-30'], ['前', '2026-12-24', '2026-12-25'], ['日付なし', '', ''], ['', '2026-12-29', '2026-12-29'], ['終了なし', '2026-12-29', '']);
  assert.deepEqual(got(slidePlan(s, { from: '2026-12-28', days: 2, skip: false, base: '2026-12-28' })), [['途中', '2026-12-24', '2026-12-30'], ['実績あり', '2026-12-28', '2026-12-31'], ['後', '2026-12-31', '2027-01-01'], ['終了なし', '2026-12-31', '']]);
  assert.deepEqual(slidePlan(s, { from: '2026-12-28', days: 0 }), []); assert.deepEqual(slidePlan(s, { from: '', days: 1 }), []);
  // 前倒し：始まっている作業の終わりは、始まりより前にしない
  assert.deepEqual(got(slidePlan(s, { from: '2026-12-28', days: -7, skip: false, base: '2026-12-28' }))[0], ['途中', '2026-12-24', '2026-12-24']);
});
test('日程をずらす：土日・祝日・休工日を飛ばす。作業日の数は変わらない', () => {
  const s = sched(['A', '2026-12-25', '2026-12-28'], ['B', '2026-12-31', '2026-12-31']); s.holidays = [{ date: '2026-12-29', name: '休工' }];
  // A：金・月の2日 → 1日あと＝月(28)・水(30)（29 は休工日）　B：木(31) → 元日・土・日を飛ばして月(1/4)
  assert.deepEqual(got(slidePlan(s, { from: '2026-12-25', days: 1, skip: true, base: '2026-12-20' })), [['A', '2026-12-28', '2026-12-30'], ['B', '2027-01-04', '2027-01-04']]);
  assert.deepEqual(got(slidePlan(s, { from: '2026-12-25', days: -1, skip: true, base: '2026-12-20' }))[0], ['A', '2026-12-24', '2026-12-25']);
  assert.equal(slideSkipDefault(s, '2026-12-25'), true); s.tasks[0].sd = '2026-12-26'; assert.equal(slideSkipDefault(s, '2026-12-25'), false);   // 休みの日に始まる作業がある現場は、はじめは飛ばさない
});
test('日程をずらす：選んだ作業だけに入れる。実績・進捗は変わらない', () => {
  const s = sched(['A', '2026-12-28', '2026-12-28'], ['B', '2026-12-29', '2026-12-29', { prog: 30, asd: '2026-12-29' }]);
  const p = slidePlan(s, { from: '2026-12-28', days: 1, skip: false, base: '2026-12-28' });
  assert.equal(applySlide(p, new Set([s.tasks[1].id])), 1);
  assert.deepEqual(s.tasks.map(t => [t.sd, t.ed, t.asd, t.prog]), [['2026-12-28', '2026-12-28', '', ''], ['2026-12-29', '2026-12-30', '2026-12-29', 30]]);
});

test('ひな型から新しい現場：工程と自社の担当は引き継ぎ、客先・実績・日報・TODO・ファイルは引き継がない', () => {
  const o = fixtureSite(); o.info.sekosha = 'サンプル電機'; const before = JSON.stringify(o);
  const n = siteFromTemplate(o, { kyaku: '新しい客先', koji: '新しい工事', from: '2027-02-01' });
  assert.equal(JSON.stringify(o), before, '元の現場は変わらない'); assert.notEqual(n.id, o.id);
  assert.deepEqual([n.info.kyaku, n.info.koji, n.info.from, n.info.to, n.info.sekosha, n.info.tanto, n.info.sekinin], ['新しい客先', '新しい工事', '2027-02-01', '2027-02-03', 'サンプル電機', o.info.tanto, o.info.sekinin]);
  for (const k of ['ankenNo', 'genba', 'jusho', 'kyakuTanto', 'kyakuTel', 'rule', 'hannyu', 'nyujo', 'kinkyu', 'biko']) assert.equal(n.info[k], '', k);
  assert.deepEqual([n.daily, n.todos, n.issues, n.monthly], [[], [], [], {}]);
  assert.equal(n.schedules.length, o.schedules.length);
  n.schedules.forEach((s, k) => { const p = o.schedules[k]; assert.notEqual(s.id, p.id); s.tasks.forEach((t, j) => { assert.notEqual(t.id, p.tasks[j].id); assert.deepEqual([t.name, t.asd, t.aed, t.prog, t.byDaily], [p.tasks[j].name, '', '', '', undefined]); }); assert.equal('base' in s, false); });
  assert.equal(n.schedules[0].tasks[0].sd, '2027-02-01');                       // 着工日に合わせて、同じ間隔でずれる
  assert.ok(!JSON.stringify(n).includes(o.info.kyaku) && !JSON.stringify(n).includes(o.info.genba), '元の客先名・現場名が残らない');
});
test('ひな型から新しい現場：着工日が無ければ日付は空。施工資料は、手で書いた手順を残し、現場情報の所は新しい現場のものにする', () => {
  const o = sampleSite(); o.docs = [];
  const add = (tpl, edit) => { const d = newDoc({ group: 'shiryo', type: tpl, title: `${o.info.koji} ${tpl}`, tpl, body: newBody(tpl, o) }); edit?.(d.cur.body); d.no = tpl; o.docs.push(d); return d; };
  add('tejun', b => { b.steps.push({ tejun: `${o.info.kyaku}の立会で、ワイヤを外す`, kyusho: '手順の急所' }); }); add('youryou', b => { b.anzen = '手で直した安全管理'; }); add('ky'); add('houkoku');
  o.docs.push(newDoc({ group: 'zumen', type: '図面', title: '図', file: { id: 'f1', name: 'a.pdf' } }));
  const n = siteFromTemplate(o, { kyaku: '新しい客先', koji: '新しい工事', from: '' });
  assert.deepEqual([n.info.from, n.info.to], ['', '']); assert.ok(n.schedules.every(s => s.tasks.every(t => t.sd === '' && t.ed === '')));
  assert.deepEqual(n.docs.map(d => [d.tpl, d.title, d.cur.rev, d.cur.file]), [['tejun', '新しい工事 tejun', 1, null], ['youryou', '新しい工事 youryou', 1, null]]);
  const [t, y] = n.docs.map(d => d.cur.body);
  assert.equal(t.steps[1].tejun, '新しい客先の立会で、ワイヤを外す'); assert.equal(t.steps[1].kyusho, '手順の急所'); assert.equal(t.sagyo, '新しい工事');
  assert.equal(y.anzen, '手で直した安全管理'); assert.match(y.gaiyo, /工事名称：新しい工事/); assert.ok(!JSON.stringify(n).includes(o.info.kyaku));
  assert.deepEqual(siteFromTemplate(o, { scheds: false, docs: false }).schedules, []); assert.deepEqual(siteFromTemplate(o, { scheds: false, docs: false }).docs, []);
});

test('全現場：工期中の現場から並び、遅れ・期限切れ・今日の日報・作りかけの資料の数が出る', () => {
  const a = sampleSite(), b = newSite('まだの工事'); b.info.from = '2027-03-01'; b.info.to = '2027-03-05';
  const iso = '2026-12-28', r = boardRows([b, a], iso);
  assert.deepEqual(r.map(x => x.id), [a.id, b.id]);
  assert.equal(r[0].daily, 'due'); assert.equal(r[0].draft, a.docs.filter(d => ['作成中', '改訂中'].includes(d.status)).length); assert.ok(r[0].late >= 1 && r[0].label.length);
  assert.deepEqual([r[1].daily, r[1].late, r[1].overdue, r[1].draft, r[1].period.state], ['', 0, 0, 0, 'before']);
  a.daily.push(newDaily(iso)); assert.equal(boardRows([a], iso)[0].daily, 'done');
});

test('バックアップの知らせ：最後に保存したあとに変更があり、日数が過ぎたときだけ', () => {
  const st = { sites: [{ id: 'a' }, { id: 'b' }] }, at = d => new Date(`2026-12-${d}T10:00:00`);
  assert.deepEqual(backupState(st, 'a', at(20), 3), { at: '', since: '', days: 0, alert: false });
  noteChange(st, 'a', at(20)); noteChange(st, 'a', at(22));                    // 最初の変更の日を覚える
  assert.equal(backupState(st, 'a', at(22), 3).alert, false);
  assert.deepEqual([backupState(st, 'a', at(23), 3).alert, backupState(st, 'a', at(23), 3).days], [true, 3]);
  assert.equal(backupState(st, 'a', at(23), 0).alert, false);                   // 「知らせない」
  noteSaved(st, 'a', at(23)); const z = backupState(st, 'a', at(28), 3); assert.deepEqual([z.alert, z.since, z.at !== ''], [false, '', true]);
  noteChange(st, 'b', at(20)); st.sites.pop(); noteSaved(st, 'a', at(24)); assert.deepEqual(Object.keys(st.backup), ['a']);   // 無くなった現場の記録は消える
});

test('日報の候補：会社は、施工者・協力会社・これまでの日報・工程表の担当から。氏名は、これまでの日報と現場情報から。重なりは除く', () => {
  const s = newSite(); Object.assign(s.info, { tanto: '施工 花子', sekinin: '現場 太郎', kyoryoku: 'サンプル工業\nサンプル電機' });
  s.daily.push({ ...newDaily('2026-12-26'), workers: [newWorker({ company: 'サンプル塗装', name: '協力 一郎' }), newWorker({ company: ' サンプル工業 ', name: '現場 太郎' })] });
  s.schedules.push(sched(['A', '2026-12-26', '', { tanto: 'サンプル運輸' }]));
  assert.deepEqual(workerLists(s), { company: ['サンプル塗装', 'サンプル工業', '株式会社APT', 'サンプル電機', 'サンプル運輸'], name: ['協力 一郎', '現場 太郎', '施工 花子'] });
});
test('天気：1回で選べる候補がある。工程表のせまい欄には、重いほうの1字を出す', () => {
  for (const w of ['晴', '曇', '雨', '雪', '晴のち雨']) assert.ok(WEATHER.includes(w));
  assert.deepEqual(['晴', '晴のち雨', '雨のち晴', '曇のち晴', '雨天中止', '', undefined].map(skyMark), ['晴', '雨', '雨', '曇', '雨天中止', '', '']);
});

test('工程表：日付順の並べ替え。開始日・開始時刻・終了日の順。日付の無い作業は最後。同じなら、もとの順のまま', () => {
  const s = newSchedule('', 'hour'), mk = (name, sd, st = '', ed = '') => newTask({ name, sd, st, ed });
  s.tasks = [mk('未定'), mk('C', '2027-01-13'), mk('B', '2027-01-12', '13:00'), mk('打ちかけ', '0002-01-01'), mk('A', '2027-01-12', '09:00'), mk('長い', '2027-01-14', '', '2027-01-20'), mk('短い', '2027-01-14', '', '2027-01-14'), mk('C2', '2027-01-13')];
  const list = s.tasks; assert.equal(sortTasks(s), true);
  assert.deepEqual(s.tasks.map(t => t.name), ['A', 'B', 'C', 'C2', '短い', '長い', '未定', '打ちかけ']);
  assert.equal(s.tasks, list);                                                  // 画面の表が持っている並びを、そのまま直す
  assert.equal(sortTasks(s), false);
});

test('工程表：棒を動かしたときの日付。全体・始まり・終わり。始まりと終わりは逆にならない', () => {
  const t = newTask({ sd: '2026-12-30', ed: '2027-01-02' });
  assert.deepEqual(dragDates(t, 'move', 3), { sd: '2027-01-02', ed: '2027-01-05' });
  assert.deepEqual(dragDates(t, 'from', 2), { sd: '2027-01-01', ed: '2027-01-02' }); assert.deepEqual(dragDates(t, 'from', 9), { sd: '2027-01-02', ed: '2027-01-02' });
  assert.deepEqual(dragDates(t, 'to', -1), { sd: '2026-12-30', ed: '2027-01-01' }); assert.deepEqual(dragDates(t, 'to', -9), { sd: '2026-12-30', ed: '2026-12-30' });
  assert.deepEqual(dragDates(newTask({ sd: '2027-01-12' }), 'move', 1), { sd: '2027-01-13', ed: '' });   // 終了日が空（1日の作業）は、空のまま
  assert.deepEqual(dragDates(newTask({ sd: '2027-01-12' }), 'to', 2), { sd: '2027-01-12', ed: '2027-01-14' });
});
