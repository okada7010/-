// Ver1.69：押印欄。名前を入れると、その欄に印が入る（PDF・Excel とも）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stampNames, docStamps, docSeals, STAMP_LABELS } from '../src/core/stamps.js';
import { docHtml, scheduleHtml, monthlyHtml, dailyHtml } from '../src/core/report.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { scheduleWorkbook } from '../src/core/xlsx.js';
import { bundleJobs } from '../src/core/bundle.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { newSite } from '../src/core/model.js';
import { newSchedule } from '../src/core/schedule.js';
import { newDoc, revUp } from '../src/core/docs.js';
import { sampleSite } from '../src/core/sample.js';

const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '保全工事', from: '2026-12-01', to: '2026-12-29', sekosha: '株式会社APT', tanto: '施工 花子' }); return s; };
const seals = html => [...html.matchAll(/aria-label="印：([^"]+)"/g)].map(m => m[1]);
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const pics = wb => wb.worksheets.flatMap(w => w.getImages()).length;

test('欄の名前：入れた名前を使う。空なら、右端だけ作成者', () => {
  assert.deepEqual(stampNames(['承認', '確認', '作成'], '施工 花子', { 承認: '検査 三郎' }), ['検査 三郎', '', '施工 花子']);
  assert.deepEqual(stampNames(['現場責任者', '作 成 者'], '施工 花子', { 現場責任者: '現場 太郎', 作成者: '設備 次郎' }), ['現場 太郎', '設備 次郎']);
  assert.deepEqual(stampNames(['承認', '作成'], '', undefined), ['', '']);
});

test('どの型も：押印欄のある資料は、名前を入れた欄に印が出る（ほかの欄は空欄のまま）', () => {
  for (const k of Object.keys(TEMPLATES)) {
    const s = site(), d = newDoc({ group: 'shiryo', type: TEMPLATES[k].type, title: TEMPLATES[k].name, tpl: k, by: '施工 花子', date: '2026-12-30', body: newBody(k, s, { date: '2026-12-10' }) }), labels = docStamps(k), before = seals(docHtml(s, d));
    if (!labels.length) { assert.deepEqual(before, [], k); continue; }
    assert.deepEqual(before, k === 'meibo' ? [] : ['施工'], k);
    d.cur.stamps = Object.fromEntries(labels.map((l, n) => [l, ['現場 太郎', '検査 三郎', '設備 次郎'][n]]));
    assert.deepEqual(seals(docHtml(s, d)), ['現場', '検査', '設備'].slice(0, labels.length), k);
    assert.deepEqual(docSeals(s, d), ['現場 太郎', '検査 三郎', '設備 次郎'].slice(0, labels.length), k);
  }
});

test('Excel：名前を入れた欄の数だけ、印の絵が入る', () => {
  for (const [k, n] of [['shiji', 2], ['ky', 3], ['meisai', 1], ['houkoku', 1], ['meibo', 1]]) {
    const s = site(), d = newDoc({ group: 'shiryo', type: TEMPLATES[k].type, title: k, tpl: k, by: '施工 花子', date: '2026-12-30', body: newBody(k, s, { date: '2026-12-10' }) }); d.cur.stamps = Object.fromEntries(docStamps(k).map((l, m) => [l, ['現場 太郎', '検査 三郎', '設備 次郎'][m]]));
    assert.equal(pics(docWorkbook(s, d, null, { seals: Object.fromEntries(docSeals(s, d).map(x => [x, PNG])) })), n, k);
  }
  const s = site(), g = { ...newSchedule('工程表', 'day'), stamps: { 承認: '検査 三郎' } }; s.schedules = [g];
  assert.equal(pics(scheduleWorkbook(s, g, { seals: { '検査 三郎': PNG, '施工 花子': PNG } })), 2); assert.deepEqual(seals(scheduleHtml(s, g)), ['検査', '施工']);
});

test('月報・現場用日報も、欄ごとに入る。お客様の「ご確認」には入れない', () => {
  const s = sampleSite(); s.info.tanto = '施工 花子'; const d = s.daily[0], ym = d.date.slice(0, 7);
  s.monthly[ym] = { shoken: '', yotei: '', stamps: { 確認: '現場 太郎' } }; assert.deepEqual(seals(monthlyHtml(s, ym)), ['現場', '施工']);
  d.stamps = { 承認: '検査 三郎', ご確認: '設備 次郎' }; assert.deepEqual(seals(dailyHtml(s, d, 'al')), ['検査', '施工']); assert.deepEqual(seals(dailyHtml(s, d)), ['施工']);
  assert.ok(!STAMP_LABELS.daily.includes('ご確認'));
});

test('改訂すると、作成者のほかの印は消える（新しい版は、あらためて確認する）。前の版には残る', () => {
  const s = site(), d = newDoc({ group: 'shiryo', type: '施工計画書', title: '計画', tpl: 'keikaku', by: '施工 花子', body: newBody('keikaku', s) }); d.cur.stamps = { 承認: '検査 三郎' };
  revUp(d, { by: '施工 花子', note: '直し' }); assert.deepEqual(seals(docHtml(s, d)), ['施工']); assert.deepEqual(seals(docHtml(s, d, d.history[0])), ['検査', '施工']);
});

test('まとめて保存：印に使う名前を、全部わたす', () => {
  const s = site(), d = newDoc({ group: 'shiryo', type: 'KYシート', title: 'KY', tpl: 'ky', by: '施工 花子', body: newBody('ky', s, { date: '2026-12-10' }) }); d.cur.stamps = { 確認: '検査 三郎' }; s.docs = [d];
  assert.deepEqual(bundleJobs(s).find(j => j.kind === 'ky').seals, ['検査 三郎', '施工 花子']);
});

test('時間の刻みの工程表にも、欄ごとに入る', () => {
  const s = site(), g = { ...newSchedule('工程表', 'hour'), stamps: { 確認: '検査 三郎' } }; s.schedules = [g];
  assert.deepEqual(seals(scheduleHtml(s, g)), ['検査', '施工']);
});
