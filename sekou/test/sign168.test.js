// Ver1.68：報告メールの署名、日報の並び（左から古い順）
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMail, swapLines, swapSign, cleanSign } from '../src/core/mail.js';
import { appOf, fillApp } from '../src/core/appset.js';
import { oldFirst } from '../src/core/daily.js';
import { newSite } from '../src/core/model.js';

const SIGN = '――――――――――\n株式会社APT　施工管理部\n施工 花子\nTEL 00-0000-0000\n――――――――――';
const site = () => { const s = newSite(); s.info.genba = '第一物流センター'; s.info.tanto = '施工 花子'; return s; };

test('署名：登録すると、本文の終わりが、その署名になる（会社名と送信者の行は重ねない）。空白だけなら、これまでどおり', () => {
  const m = reportMail(site(), { date: '2026-12-30', sign: SIGN + '\n\n' });
  assert.ok(m.body.endsWith('以上、よろしくお願いします。\n\n' + SIGN)); assert.ok(!m.body.includes('\n-- \n')); assert.equal(m.sign, SIGN);
  const n = reportMail(site(), { date: '2026-12-30', sign: ' \n ' }); assert.ok(n.body.endsWith('\n\n-- \n株式会社APT\n施工 花子')); assert.equal(n.body, reportMail(site(), { date: '2026-12-30' }).body);
  assert.equal(cleanSign('  \r\n A社\r\n  課長  \r\n\r\n'), ' A社\n  課長');
});

test('署名：送信者を変えると、あいさつだけが替わる。直した本文の署名も、後から入れ替えられる', () => {
  const a = reportMail(site(), { date: '2026-12-30', sign: SIGN }), b = reportMail(site(), { date: '2026-12-30', sign: SIGN, from: '現場 太郎' });
  assert.match(b.body, /株式会社APT 現場 太郎です。/); assert.ok(b.body.endsWith(SIGN));
  const edited = a.body.replace('以上、', '追記です。\n以上、'); assert.match(swapLines(edited, a.body, b.body), /追記です。/);
  const c = reportMail(site(), { date: '2026-12-30' }), t = swapSign(edited, a.sign, c.sign);
  assert.ok(t.includes('追記です。') && t.endsWith('-- \n株式会社APT\n施工 花子') && !t.includes('TEL'));
  assert.equal(swapSign('署名を消した本文', a.sign, c.sign), null);
});

test('署名：「全現場を保存」の設定に入り、まだ登録していない PC にだけ入る', () => {
  assert.deepEqual(appOf({ sign: SIGN }, {}), { sign: SIGN, prefs: {} });
  const st = {}; assert.equal(fillApp(st, { sign: SIGN }), 1); assert.equal(st.sign, SIGN);
  const mine = { sign: 'わたしの署名' }; assert.equal(fillApp(mine, { sign: SIGN }), 0); assert.equal(mine.sign, 'わたしの署名');
  const bad = {}; assert.equal(fillApp(bad, { sign: { a: 1 } }), 0);
});

test('日報の並び：左から古い順。同じ日は作った順のまま、日付の無いものは最後', () => {
  const xs = [{ id: 'e', date: '2026-12-28' }, { id: 'b', date: '2026-12-26' }, { id: 'c', date: '2026-12-26' }, { id: 'a', date: '2026-10-05' }, { id: 'n', date: '' }];
  assert.deepEqual(oldFirst(xs, x => x.date).map(x => x.id), ['a', 'b', 'c', 'e', 'n']); assert.equal(xs[0].id, 'e');
});
