// Ver1.69：施工体制台帳・施工体系図・再下請負通知書・作業員名簿・チェックリスト・掲示文（国土交通省の作成例の項目）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as TS from '../src/core/taisei.js';
import { TAISEI_TPL } from '../src/core/taisei_fields.js';
import { lattice, fitText } from '../src/core/grid.js';
import { MAP_SHEET } from '../src/core/yoshiki_xlsx.js';
import { TEMPLATES, newBody } from '../src/core/templates.js';
import { DOC_TYPES, newSite } from '../src/core/model.js';
import { docHtml } from '../src/core/report.js';
import { docWorkbook } from '../src/core/forms_xlsx.js';
import { newDoc } from '../src/core/docs.js';

const KEYS = ['daicho', 'taikeizu', 'saishita', 'meibo', 'taiseichk', 'keiji'];
// どの項目にも、見分けのつく値を入れた本文
export function fullBody(key, n = 2) {
  let c = 0;
  const val = f => (f.type === 'date' ? `2026-${String(c % 12 + 1).padStart(2, '0')}-${String(c++ % 28 + 1).padStart(2, '0')}` : f.type === 'select' ? f.opts.filter(Boolean)[c++ % f.opts.filter(Boolean).length] : `値${c++}`);
  const b = {};
  for (const f of TAISEI_TPL[key].fields) b[f.k] = f.type === 'list' || f.type === 'table' ? Array.from({ length: n }, () => Object.fromEntries((f.fields || f.cols).map(x => [x.k, val(x)]))) : val(f);
  return b;
}
const site = () => { const s = newSite(); Object.assign(s.info, { kyaku: 'サンプル物流株式会社', genba: '第一物流センター', koji: '自動倉庫 保全工事', from: '2026-12-01', to: '2026-12-29', sekosha: '株式会社APT', kyoryoku: 'サンプル工業\nサンプル電機', sekinin: '現場 太郎' }); return s; };
const get = (b, k) => k.split('.').reduce((o, x) => o?.[x], b);
const bodies = key => [{}, fullBody(key, 1), fullBody(key, 9), ...(key === 'taikeizu' ? [{ ...fullBody(key, 9), keishiki: '表形式' }, { ...fullBody(key, 9), keishiki: '樹状図' }] : [])];

test('6つの型がある。種別は、施工資料の種別にある', () => {
  for (const k of KEYS) { assert.ok(TEMPLATES[k], k); assert.ok(DOC_TYPES.shiryo.includes(TEMPLATES[k].type), k); assert.ok(TEMPLATES[k].fields.every(f => f.label)); }
});

test('割り付け：欄は紙の中に収まり、重ならず、細かすぎる列を作らない', () => {
  for (const key of KEYS) for (const b of bodies(key)) for (const sh of TS.taiseiPages(key, b)) {
    for (const x of sh.boxes) assert.ok(x.x >= -.05 && x.y >= -.05 && x.x + x.w <= sh.W + .05 && x.y + x.h <= sh.H + .05, `${key} ${JSON.stringify([x.x, x.y, x.w, x.h, x.v])}`);
    sh.boxes.forEach((p, i) => sh.boxes.slice(i + 1).forEach(q => assert.ok(p.x + p.w <= q.x + .05 || q.x + q.w <= p.x + .05 || p.y + p.h <= q.y + .05 || q.y + q.h <= p.y + .05, `${key} 重なり：${p.v}／${q.v} ${[p.x, p.y, p.w, p.h]} ${[q.x, q.y, q.w, q.h]}`)));
    const { xs, ys } = lattice(sh); for (const a of [xs, ys]) a.slice(1).forEach((v, i) => assert.ok(v - a[i] > 1.1, `${key} 区切りが細かい ${a[i]}→${v}`));
    assert.ok(xs.length <= 60, `${key} 列 ${xs.length}`);
    const ks = sh.boxes.map(x => x.k).filter(Boolean); assert.equal(new Set(ks).size, ks.length, key);
  }
});

test('入れた値は、どれも帳票に出る（出さない項目は無い）', () => {
  for (const key of KEYS) for (const f of key === 'taikeizu' ? ['樹状図', '表形式'] : ['']) {
    const b = { ...fullBody(key, 9), ...(f ? { keishiki: f } : {}) }, on = new Set(TS.taiseiPages(key, b).flatMap(sh => sh.boxes.map(x => x.k)).filter(Boolean));
    const want = TAISEI_TPL[key].fields.flatMap(x => (x.type === 'list' ? b[x.k].flatMap((_, n) => x.fields.map(y => `${x.k}.${n}.${y.k}`)) : x.type === 'table' ? b[x.k].flatMap((_, n) => x.cols.filter(y => y.k !== 'sec').map(y => `${x.k}.${n}.${y.k}`)) : [x.k]));
    const miss = want.filter(k => !on.has(k)).map(k => k.replace(/\.\d+\./, '.*.'));
    assert.deepEqual([...new Set(miss)], f === '樹状図' ? ['keishiki', 'shoki', 'yoshikiNo', 'subs.*.jisu', 'subs.*.k2no'] : f ? ['keishiki'] : [], key + f);
  }
});

test('台帳：下請負人1社ごとに1枚。左（元請）は同じ。選ぶ欄は■、日付の空欄は手書き用', () => {
  const b = { kaisha: '株式会社APT', kenko: '加入', kanriSen: '非専任', subs: [{ name: 'サンプル工業' }, { name: 'サンプル電機' }] }, ps = TS.taiseiPages('daicho', b), v = p => p.boxes.map(x => x.v);
  assert.equal(ps.length, 2); assert.ok(ps.every(p => v(p).includes('株式会社APT'))); assert.ok(v(ps[1]).includes('サンプル電機') && !v(ps[1]).includes('サンプル工業'));
  assert.ok(v(ps[0]).includes('■加入 □未加入 □適用除外')); assert.ok(v(ps[0]).includes('□専任\n■非専任')); assert.ok(v(ps[0]).includes('　　年　　月　　日')); assert.ok(!v(ps[0]).some(t => /作成例/.test(t)));
});

test('体系図：次数から親子を決める。はじめの子は同じ段、2社目からは下の段。4段を超えたら次のページ', () => {
  const T = l => TS.tree(l.map(x => ({ jisu: String(x) }))).map(x => [x.lv, x.row, x.parent ? x.parent.n : -1]);
  assert.deepEqual(T([1, 2, 2, 3, 1]), [[1, 0, -1], [2, 0, 0], [2, 1, 0], [3, 1, 2], [1, 2, -1]]);
  assert.deepEqual(T([2, 3]), [[1, 0, -1], [2, 0, 0]]);                           // 1次が無ければ、上げて置く
  const b = { subs: [1, 2, 3, 4, 2, 3, 1, 1, 2, 2].map((j, n) => ({ jisu: String(j), name: `会社${n}` })) }, ps = TS.taiseiPages('taikeizu', b);
  assert.equal(ps.length, 2); for (let n = 0; n < 10; n++) assert.equal(ps.flatMap(p => p.boxes).filter(x => x.v === `会社${n}`).length, 1);
  const spots = ps.flatMap(p => p.boxes.filter(x => /^会社\d/.test(x.v)).map(x => `${p.n},${x.x},${x.y}`)); assert.equal(new Set(spots).size, 10);
});

test('名簿：8名ごとに1枚。年齢は作成日で計算（誕生日の前は1つ少ない）', () => {
  const people = Array.from({ length: 9 }, (_, n) => ({ name: `作業員${n + 1}`, birth: '1990-12-31' }));
  const ps = TS.taiseiPages('meibo', { sakusei: '2026-12-30', people }); assert.equal(ps.length, 2); assert.ok(ps[1].boxes.some(x => x.v === '作業員9'));
  assert.equal(ps[0].boxes.find(x => x.k === 'people.0.age').v, '35'); assert.equal(TS.ageOf({ birth: '1990-12-30' }, '2026-12-30'), '36'); assert.equal(TS.ageOf({ age: '４０歳' }), '40'); assert.equal(TS.ageOf({}, '2026-12-30'), '');
});

test('下書き：現場情報と、ほかの施工体制の資料から入る。分からない所は空欄', () => {
  const s = site(), d = newBody('daicho', s);
  assert.equal(d.kaisha, '株式会社APT'); assert.equal(d.koji, '自動倉庫 保全工事'); assert.equal(d.hacchu, 'サンプル物流株式会社'); assert.deepEqual(d.subs.map(x => x.name), ['サンプル工業', 'サンプル電機']); assert.equal(d.kanri, ''); assert.equal(d.keiyaku, '');
  d.subs[0].daihyo = '協力 一郎'; d.subs[0].anzen = '検査 三郎'; d.kanri = '設備 次郎'; d.k1no = '12345';
  s.docs.push(newDoc({ group: 'shiryo', type: '施工体制台帳', title: '施工体制台帳', tpl: 'daicho', body: d }));
  const t = newBody('taikeizu', s); assert.equal(t.kanri, '設備 次郎'); assert.deepEqual([t.subs[0].name, t.subs[0].daihyo, t.subs[0].anzen, t.subs[0].jisu], ['サンプル工業', '協力 一郎', '検査 三郎', '1']);
  assert.equal(newBody('saishita', s).k1no, '12345');
  const c = newBody('taiseichk', s); assert.ok(c.rows.length > 90); assert.ok(c.rows.every(r => r.item && r.kekka === ''));
  assert.match(newBody('keiji', s).bun, /第１４条の４第１項/);
});

test('チェックリスト・掲示文：入れたとおりに全部出て、はみ出さない', () => {
  const s = site(); for (const k of ['taiseichk', 'keiji', 'daicho', 'meibo', 'saishita', 'taikeizu']) { const b = newBody(k, s); assert.deepEqual(TS.taiseiChecks(k, b), [], k); }
  const b = newBody('taiseichk', s), v = TS.taiseiPages('taiseichk', b).flatMap(p => p.boxes.map(x => x.v)); for (const r of b.rows) assert.ok(v.includes(r.item), r.item);
  assert.match(TS.taiseiChecks('daicho', { subs: [{ daihyo: 'あ'.repeat(300) }] })[0].text, /1件目の「代表者名」が長く/);
});

test('印刷と Excel：中身が同じ。A3 横1枚に収める。値は1つのセルに入る', async () => {
  for (const key of KEYS) {
    const s = site(), d = newDoc({ group: 'shiryo', type: TEMPLATES[key].type, title: TEMPLATES[key].name, tpl: key, body: fullBody(key, 2), date: '2026-12-30' }), html = docHtml(s, d), wb = docWorkbook(s, d, null, {}), ps = TS.taiseiPages(key, d.cur.body);
    assert.equal((html.match(/class="sheet"/g) || []).length, ps.length); assert.ok(!/NaN|undefined/.test(html), key);
    const vs = wb.worksheets.filter(w => w.name !== MAP_SHEET); assert.equal(vs.length, ps.length);
    const cells = new Set(vs.flatMap(w => { const o = []; w.eachRow(r => r.eachCell(c => o.push(String(c.value)))); return o; }));
    for (const p of ps) for (const x of p.boxes) if (x.v && x.t !== 'seal') assert.ok(cells.has(x.v), `${key} ${x.v}`);
    assert.equal(vs[0].pageSetup.fitToPage, true); assert.equal(vs[0].pageSetup.paperSize, TEMPLATES[key].papers ? 8 : 9);
    assert.equal(wb.getWorksheet(MAP_SHEET).state, 'hidden');
  }
});

test('字の大きさ：欄に入るまで小さくし、入らなければ over', () => {
  assert.equal(fitText('あいう', 20, 5, 6.6).pt, 6.6); assert.ok(fitText('あ'.repeat(20), 20, 5, 6.6).pt < 6.6); assert.equal(fitText('あ'.repeat(300), 20, 5, 6.6).over, true);
});

test('長い文は、行の端まで入れて折り返す。行の頭に「）」「。」を置かず、数字の途中で切らない', () => {
  const t = 'この建設工事の下請負人（貴社）は、その請け負った建設工事を他の建設業を営む者（建設業の許可を受けていない者を含みます。）に請け負わせたときは、2026年12月30日までに、管理番号12345678を付けて提出しなければなりません。', { lines } = fitText(t, 60, 60, 9);
  assert.equal(lines.join(''), t); assert.ok(lines.every(l => !/^[）」。、]/.test(l) && !/[（「]$/.test(l)), lines.join('/')); assert.ok(!lines.some((l, n) => /\d$/.test(l) && /^\d/.test(lines[n + 1] || '')), lines.join('/'));
  assert.ok(lines.slice(0, -1).every(l => l.length >= 14), lines.join('/'));
});

test('チェックリスト：字下げは、元の表と同じ', () => {
  const b = newBody('taiseichk', site()), ps = TS.taiseiPages('taiseichk', b), x = t => ps.flatMap(p => p.boxes).find(o => o.v.startsWith(t)).x;
  assert.equal(x('（２）施工体制台帳の添付書類'), 0); assert.equal(x('①工事内容、②請負代金'), x('⑥当事者の一方から')); assert.ok(x('①工事内容、②請負代金') > 0);
});
