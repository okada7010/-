// 画面を実際に操作して確かめる。実行： npm run build && NODE_PATH=$(npm root -g) node test/e2e.mjs [画像の出力先]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { inflateSync } from 'node:zlib';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readWorkbook } from '../src/core/xlsx.js';
import { unpackSite, unpackAny } from '../src/core/archive.js';
import { crewWithDaily } from '../src/core/link.js';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { fixtureSite } from './fixture_site.mjs';

// PDF の中の描画命令（圧縮を解いたもの）。絵（JPEG など）の中身は除く
const pdfOps = buf => {
  const t = buf.toString('latin1'), out = [];
  for (const m of t.matchAll(/<<([^>]*(?:>(?!>)[^>]*)*)>>\s*stream\r?\n/g)) {
    if (/\/Subtype\s*\/Image|\/FontFile|\/Type\s*\/XRef|\/Type\s*\/ObjStm/.test(m[1])) continue;
    const len = /\/Length (\d+)/.exec(m[1]); if (!len) continue;
    const raw = buf.subarray(m.index + m[0].length, m.index + m[0].length + +len[1]);
    try { out.push(/FlateDecode/.test(m[1]) ? inflateSync(raw).toString('latin1') : raw.toString('latin1')); } catch { /* 描画命令ではない */ }
  }
  return out.join('\n');
};
// アプリが作った PDF の、ページごとの描画命令（re を渡したときは、その数だけを数える）
const pdfPages = (buf, re) => { const t = buf.toString('latin1'); return re ? (t.match(re) || []).length : [...t.matchAll(/\d+ 0 obj\n<<([^\n]*)>>\nstream\n/g)].filter(m => !/\/Subtype \/Image/.test(m[1])).map(m => { const at = m.index + m[0].length, raw = buf.subarray(at, at + +/\/Length (\d+)/.exec(m[1])[1]); return (/Flate/.test(m[1]) ? inflateSync(raw) : raw).toString('latin1'); }); };
// 縦の罫線の端が、横の罫線にも、続きの罫線にもつながっていない所（＝枠が閉じていない所）
const openEnds = ops => {
  const r = [...ops.matchAll(/^([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re f$/gm)].map(m => m.slice(1, 5).map(Number)), e = 0.6, bad = [];
  const across = (q, v) => q !== v && q[0] <= v[0] + v[2] + e && q[0] + q[2] >= v[0] - e;
  for (const v of r) if (v[2] <= 2.6 && v[3] > 3) for (const y of [v[1], v[1] + v[3]]) if (!r.some(q => across(q, v) && (q[3] <= 2.6 && q[2] > 3 ? q[1] <= y + e && q[1] + q[3] >= y - e : Math.abs((y === v[1] ? q[1] + q[3] : q[1]) - y) < e))) bad.push([Math.round(v[0]), Math.round(y)]);
  return bad;
};
const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || null;
const url = 'file://' + join(here, '..', 'index.html');
// 条件が成り立つまで待つ（waitForFunction は、async の関数の答えを待たずに「成り立った」とみなすので、ブラウザの保存場所を調べるときは、こちらを使う）
const until = async (f, ms = 9000) => { for (const t = Date.now(); !await f();) { if (Date.now() - t > ms) throw new Error(`待っても成り立たない：${f}`); await new Promise(r => setTimeout(r, 100)); } };
// 要らなくなったファイルが、どの現場からも使われておらず、消えているか、消すのを待つ一覧に入っているか
const DROPPED = async ids => { const { ctx } = window.__sekou, all = JSON.stringify(ctx.store.sites, (k, v) => (k === 'src' ? undefined : v)); for (const id of ids) if (all.includes(id) || (await ctx.files.blob(id) && !ctx.store.wait?.[id])) return false; return true; };
const tmp = mkdtempSync(join(tmpdir(), 'sekou-e2e-'));

const browser = await chromium.launch();
// 画面の動きは、動きのテストでだけ見る（ほかのテストは「視覚効果を減らす」設定で流す）
const openCtx = browser.newContext.bind(browser); browser.newContext = o => openCtx({ reducedMotion: 'reduce', ...o });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: out ? 2 : 1, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
const page = await ctx.newPage();
page.setDefaultTimeout(6000);
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
let n = 0;
const shot = async name => { if (out) await page.screenshot({ path: join(out, `${String(++n).padStart(2, '0')}_${name}.png`) }); };
// 「…」「出力」の中のボタンを押す（閉じていれば、先に開く）
const tap = async (pg, q) => { const l = typeof q === 'string' ? pg.locator(q).first() : q, id = await l.evaluate(e => e.closest('.morepop:not(:popover-open)')?.id || ''); if (id) await l.page().locator(`[popovertarget="${id}"]`).click(); await l.click(); };
// 画面を切り替える：PC は左のメニュー、スマホは下のメニュー（無ければ「ほか」の中）
const tabTo = async (pg, k) => { const b = pg.locator(`#tabs [data-tab="${k}"]`); if (await b.isVisible()) return b.click(); const f = pg.locator(`#navFoot > [data-nav="${k}"]`); if (await f.count()) return f.click(); await pg.locator('#navFoot > [data-nav="more"]').click(); await pg.locator(`.navpop [data-nav="${k}"]`).click(); };
// いまの現場の削除（「設定」の中）
const delSite = async pg => { await pg.evaluate(() => window.__sekou.ctx.go('set')); await pg.click('#setSite [data-act="delSite"]'); };
const ok = msg => console.log('  ok  ' + msg);
// テスト用の決まった現場（test/fixture_site.mjs）を足して、開く。画面の「サンプル」の中身を変えても、下の数字が変わらないようにするため
const FIX = JSON.parse(JSON.stringify(fixtureSite()));
const addFixture = pg => pg.evaluate(s => window.__sekou.addSite(s), FIX);
const site = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site)));
const act = a => page.locator(`#view [data-act="${a}"], #top [data-act="${a}"], #side [data-act="${a}"]`).first();
const tab = async k => { await tabTo(page, k); };
const dlg = () => page.locator('.modal').last();
const dlgBtn = async label => { await dlg().locator('.foot button', { hasText: label }).first().click(); };
const closeDlg = async () => { await dlg().locator('.head .x').click(); };
const toastText = () => page.locator('#toasts .toast').last().innerText();
async function save(click, name) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const p = join(tmp, name || d.suggestedFilename());
  await d.saveAs(p);
  return { path: p, name: d.suggestedFilename() };
}
async function choose(click, files) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]);
  await fc.setFiles(files);
}
// 表の最後の行の、見出し label の欄に入れる
async function fillLast(scope, label, value) {
  const el = scope.locator(`tbody tr:last-child [aria-label="${label}"]`);
  const tag = await el.evaluate(e => e.tagName);
  if (tag === 'SELECT') await el.selectOption(value); else await el.fill(value);
}

// 部分だけ流す：E2E_PART=1〜4（つながりのない4つに分けてある。並べて流すと早い）。指定が無ければ、全部を順に流す
const part = k => !process.env.E2E_PART || process.env.E2E_PART.split(',').includes(String(k));

if (part(1)) {
await page.goto(url);
await page.waitForFunction(() => window.__sekou);
assert.ok(await page.locator('.welcome').isVisible());
ok('起動すると、はじめの案内が出る（現場なし）');
await shot('start');

// ── 現場を作る・現場情報 ──
await tap(page, act('newSite'));
await page.fill('[aria-label="客先名称"]', 'テスト物流株式会社');
await page.fill('[aria-label="工事名称"]', 'コンベヤ更新工事');
await page.fill('[aria-label="工期（開始）"]', '2026-12-26');
await page.fill('[aria-label="工期（終了）"]', '2026-12-27');
await page.fill('[aria-label="当社担当（作成者）"]', '試験 太郎');
assert.match(await page.locator('#siteSel option:checked').innerText(), /テスト物流株式会社.*コンベヤ更新工事/);
ok('新しい現場を作り、現場情報を入れると、現場の名前に出る');
await tap(page, act('infoPrint'));
assert.match(await dlg().locator('.paper').innerText(), /テスト物流株式会社[\s\S]*2026年12月26日/);
await closeDlg();
const infoX = await save(() => tap(page, act('infoXlsx')));
assert.match(infoX.name, /^現場情報_.*\.xlsx$/);
ok('現場情報：印刷の確認画面と Excel が出る');

// 現場情報の取り込み（CSV：見出し｜値）
const csv = join(tmp, 'karte.csv');
writeFileSync(csv, '\uFEFF現場カルテ,\r\n住所,東京都○○区1-2-3\r\n現地担当者,設備課 佐藤様\r\n稼働時間,8:00〜17:00\r\n');
await choose(() => tap(page, act('infoImport')), csv);
assert.match(await dlg().innerText(), /東京都○○区1-2-3/);
await dlgBtn('取り込む');
assert.equal((await site()).info.jusho, '東京都○○区1-2-3');
ok('現場情報：CSV（見出し｜値）から取り込める');

// ── 工程表 ──
await tab('sched');
await tap(page, act('schedNewHour'));
const tasks = page.locator('#view section.card').first();
for (const t of [['機械工事', '搬入・準備', '2026-12-26', '09:00', '2026-12-26', '12:00'], ['機械工事', 'コンベヤ据付', '2026-12-26', '13:00', '2026-12-27', '15:00'], ['電気・制御', '試運転', '2026-12-27', '15:00', '2026-12-27', '18:00']]) {
  await tasks.locator('.bar button', { hasText: '作業を追加' }).click();
  for (const [i, l] of ['区分', '作業内容', '開始日', '開始時刻', '終了日', '終了時刻'].entries()) await fillLast(tasks, l, t[i]);
}
await page.waitForTimeout(100);
assert.equal(await page.locator('#gantt .slot.gbar').count(), 3 + (5 + 6) + 3);
assert.equal(await page.locator('#gantt tr.kubun').count(), 2);
assert.match(await page.locator('#gantt').innerText(), /1日目[\s\S]*2日目/);
ok('工程表：作業を入れると、ガントに棒と区分の見出しが出る（3＋11＋3 コマ）');
await shot('schedule');
await tap(page, act('schedPrint'));
assert.match(await dlg().locator('.paper').innerText(), /工程表[\s\S]*テスト物流株式会社[\s\S]*備考/);
await shot('schedule_print');
// 印刷：帳票だけが、A4 横の1ページに出る
await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
await dlgBtn('印刷・PDF');
assert.equal(await page.evaluate(() => window.__printed), 1);
assert.match(await page.locator('#pageStyle').innerText(), /A4 landscape/);
const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
if (out) writeFileSync(join(out, 'schedule.pdf'), pdf);
assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 1);
ok('工程表：印刷すると、帳票だけが A4 横・1ページに出る');
await closeDlg();
const schX = await save(() => tap(page, act('schedXlsx')));
assert.equal(schX.name, '【工程表】テスト物流株式会社_コンベヤ更新工事_工程表_20261226～27.xlsx');
const sheets = await readWorkbook(readFileSync(schX.path));
// Ver1.25：1枚目は、印刷・PDF と同じ見た目の帳票（題の帯・押印欄・棒）。2枚目「取り込み用」が、これまでの表（読み戻しは、こちらを使う）
assert.deepEqual(sheets.map(x => x.name), ['工程表', '取り込み用']);
assert.ok(sheets[1].rows.some(r => r[0] === 'コンベヤ据付' && r[1] === '2026-12-26T13:00' && r[2] === '2026-12-27T15:00'));
assert.ok(sheets[0].rows.some(r => r.includes('コンベヤ据付')) && sheets[0].rows.some(r => r.some(c => /^工程表/.test(String(c)))) && sheets[0].rows.some(r => r.includes('作成')));
ok('工程表：Excel が決まりのファイル名で出て、中身に作業と日時が入っている');

// 取り込み（出した Excel を読み戻して追加）
await choose(() => tap(page, act('schedImport')), schX.path);
assert.match(await dlg().locator('#impCount').innerText(), /読み取った件数：3 件/);
// Ver1.67：はじめは「照合して、無いものだけを追加する」。同じ3件なので、何も足さない
assert.equal(await dlg().locator('input[name="impMode"]:checked').inputValue(), 'new');
assert.match(await dlg().locator('#impDiff').innerText(), /追加する 0 件[\s\S]*もうある 3 件/);
await shot('import_dialog');
await dlg().locator('input[name="impMode"][value="add"]').check();
await dlgBtn('取り込む');
let s = await site();
assert.equal(s.schedules[0].tasks.length, 6);
assert.deepEqual(s.schedules[0].tasks.slice(3).map(t => [t.kubun, t.name, t.sd, t.st, t.ed, t.et]), s.schedules[0].tasks.slice(0, 3).map(t => [t.kubun, t.name, t.sd, t.st, t.ed, t.et]));
ok('工程表：出した Excel を取り込むと、同じ作業が追加される（列の対応は自動）');
// 置き換えで元に戻す
await choose(() => tap(page, act('schedImport')), schX.path);
await dlg().locator('input[name="impMode"][value="replace"]').check();
await dlgBtn('取り込む');
assert.equal((await site()).schedules[0].tasks.length, 3);
ok('工程表：「置き換える」で取り込むと、元の3件になる');
// 終了が開始より前 → 注意が出る
await tasks.locator('tbody tr').first().locator('[aria-label="終了日"]').fill('2026-12-25');
await page.waitForTimeout(100);
assert.match(await page.locator('.warns').innerText(), /終了日が開始日より前/);
await tasks.locator('tbody tr').first().locator('[aria-label="終了日"]').fill('2026-12-26');
ok('工程表：終了日が開始日より前だと、注意が出る');
// 1日刻みに切り替え
await page.selectOption('#schedUnit', 'day');
assert.equal(await page.locator('#gantt .slot.gplan').count(), 1 + 2 + 1);
assert.equal(await page.locator('#gantt .gantt.gd').count(), 1);
assert.ok(await page.locator('#schedBase').isVisible());
await page.selectOption('#schedUnit', 'hour');
assert.equal(await page.locator('#schedBase').count(), 0);
ok('工程表：1日刻み（ガントチャート）に切り替えられ、時間刻みに戻せる');

// ── 日報・月報 ──
await tab('daily');
await tap(page, act('dailyNew'));
await page.fill('[aria-label="作業日"]', '2026-12-26');
await page.locator('[aria-label="作業日"]').dispatchEvent('change');
await tap(page, act('dailyDraft'));
assert.match(await page.inputValue('[aria-label="本日の作業内容"]'), /搬入・準備[\s\S]*コンベヤ据付/);
{
  // 次回作業にも、工程表の次の作業が入る（日付の行と、作業を1行ずつ）。もう一度押しても、同じ行は重ならない
  const nx = await page.evaluate(() => window.__sekou.ctx.site.daily.at(-1).next);
  assert.match(nx, /^\d+\/\d+（[日月火水木金土]）\n・/);
  const work = await page.inputValue('[aria-label="本日の作業内容"]');
  assert.equal(await page.inputValue('[aria-label="次回作業"]'), nx);
  await page.fill('[aria-label="次回作業"]', nx + '\n・自分で足した作業'); await page.locator('[aria-label="次回作業"]').dispatchEvent('change');
  await tap(page, act('dailyDraft'));
  await page.waitForFunction(() => /もう入っています/.test(document.querySelector('#toasts')?.textContent || ''));
  assert.equal(await page.inputValue('[aria-label="本日の作業内容"]'), work);
  assert.equal(await page.inputValue('[aria-label="次回作業"]'), nx + '\n・自分で足した作業');
  // 何か書いてあるときは、足りない作業の行だけを足す（日付の行は足さない）
  await page.fill('[aria-label="次回作業"]', '・自分で足した作業'); await page.locator('[aria-label="次回作業"]').dispatchEvent('change');
  await tap(page, act('dailyDraft'));
  await page.waitForFunction(() => /次回作業に \d+ 件/.test(document.querySelector('#toasts')?.textContent || ''));
  assert.equal(await page.inputValue('[aria-label="次回作業"]'), '・自分で足した作業\n' + nx.split('\n').slice(1).join('\n'));
  await page.fill('[aria-label="次回作業"]', nx); await page.locator('[aria-label="次回作業"]').dispatchEvent('change');
}
const workersCard = () => page.locator('#view section.card', { has: page.locator('h3', { hasText: /^作業者$/ }) });
const workers = workersCard();
for (const w of [['株式会社APT', '試験 太郎'], ['協力工業', '協力 次郎']]) {
  await workers.locator('.bar button', { hasText: '作業者を追加' }).click();
  await fillLast(workers, '会社', w[0]); await fillLast(workers, '氏名', w[1]);
}
await fillLast(workers, '時間外(h)', '2');
assert.match(await workers.locator('.cap').last().innerText(), /人員 2人.*作業時間 16h.*時間外 2h/);
ok('日報：工程表から下書き（本日の作業内容・次回作業）が入り、作業者の時間が集計される');
assert.match(await page.locator('#dailyPlan').innerText(), /（時間刻み）の、この日の予定[\s\S]*搬入・準備[\s\S]*コンベヤ据付/);
ok('日報：時間刻みの工程表の、この日の予定（時間・作業・入場人数）が出る');
await shot('daily');
await tap(page, act('dailyPrint'));
{ // 左の項目と押印欄は、上も下も同じ高さ
  await page.waitForSelector('.modal .paper .gf-stamp');
  const [a, b, a1, b1] = await page.evaluate(() => ['.gf-meta', '.gf-stamp', '.gf-meta tr', '.gf-stamp tr'].map(q => { const r = document.querySelector(`.modal .paper ${q}`).getBoundingClientRect(); return [r.top, r.bottom]; }));
  assert.ok(Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1, `項目 ${a} 押印欄 ${b}`);
  assert.ok(Math.abs(a1[1] - b1[1]) < 1.5, `1段め：項目 ${a1} 押印欄 ${b1}`);
}
assert.match(await dlg().locator('.paper').innerText(), /^\s*株式会社APT\s*日報[\s\S]*2026年12月26日[\s\S]*コンベヤ据付/);
assert.ok(!(await dlg().locator('.paper').innerText()).includes('作業報告書'));
await shot('daily_print');
{
  // 罫線：印刷の PDF では、全部「塗りの長方形」で出る（4辺が同じ枠を「線の長方形」で描かせない。PDF を見る倍率で、枠だけ太くぼやけるため）
  await page.evaluate(() => { window.print = () => {}; });
  await dlgBtn('印刷・PDF');
  const ops = pdfOps(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  assert.ok((ops.match(/ re\nf\n/g) || []).length > 80, '罫線がある');
  assert.equal((ops.match(/ re\nS\n/g) || []).length, 0, '線の長方形はない');
  // 枠の位置と大きさは、4辺の罫線のときと同じ（欄どうしは 1px 重なって並ぶ）
  const g = await page.evaluate(() => [...document.querySelectorAll('.paper .fm:not(.top) .sec')].filter(e => e.getBoundingClientRect().height > 0).slice(0, 3).map(e => { const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before'); return [r.top, r.bottom, b.borderTopWidth, b.borderTopStyle, getComputedStyle(e).borderTopWidth, getComputedStyle(e).borderLeftWidth]; }));
  assert.equal(g.length, 3);
  for (const [, , bw, bs, tw, lw] of g) assert.deepEqual([bw, bs, tw, lw], ['1px', 'solid', '0px', '1px']);
  assert.ok(Math.abs(g[0][1] - g[1][0] - 1) < 0.01 && Math.abs(g[1][1] - g[2][0] - 1) < 0.01, JSON.stringify(g));
  ok('印刷：罫線は全部「塗りの長方形」で出る（枠だけ太さが変わらない）');
}
await closeDlg();
await tap(page, act('dailyAl'));
assert.match(await dlg().locator('.paper').innerText(), /協力 次郎/);
await closeDlg();
const dX = await save(() => tap(page, act('dailyXlsx')));
assert.equal((await readWorkbook(readFileSync(dX.path))).length, 2);
assert.deepEqual((await readWorkbook(readFileSync(dX.path))).map(x => x.name), ['日報', '現場用日報']);
ok('日報：日報・現場用日報の確認画面と、Excel（2シート）が出る');

await page.click('[data-seg="monthly"]');
assert.match(await page.locator('.stats').innerText(), /稼働日数\s*1日[\s\S]*延べ人数\s*2人日[\s\S]*16h/);
await page.fill('[aria-label="所見・進み具合"]', '予定どおり進んでいる。');
await tap(page, act('monthlyPrint'));
assert.match(await dlg().locator('.paper').innerText(), /工事月報[\s\S]*2026年12月[\s\S]*予定どおり進んでいる/);
await shot('monthly_print');
await closeDlg();
await save(() => tap(page, act('monthlyXlsx')));
assert.deepEqual(await page.locator('#view [data-seg]').allInnerTexts(), ['日報', '月報']); // 月報（個人）は、やめた
ok('月報：工事の月報（集計と所見）が出る');

// ── TODO ──
await tab('todo');
const todo = page.locator('#view section.card').first();
await todo.locator('.bar button', { hasText: 'TODO を追加' }).click();
await fillLast(todo, '内容', '<b>アンカー位置</b>の確認');
await fillLast(todo, '期限', '2026-01-10');
await page.locator('#view tbody tr:last-child [aria-label="期限"]').dispatchEvent('change');
assert.match(await todo.locator('tbody tr').first().getAttribute('class'), /overdue/);
const tcsv = join(tmp, 'todo.csv');
writeFileSync(tcsv, '\uFEFF№,内容,対応者,期限,状態\r\n1,手すりの発注,山田,2027/1/20,対応中\r\n2,試運転の立会い依頼,佐藤,2027/1/25,完了\r\n');
await choose(() => tap(page, act('todoImport')), tcsv);
await dlgBtn('取り込む');
s = await site();
assert.equal(s.todos.length, 3);
assert.deepEqual(s.todos.map(t => t.no), [1, 2, 3]);
assert.equal(s.todos[2].status, '完了');
assert.match(await page.locator('#view .bar').first().innerText(), /全 3 件　未完了 2 件　期限切れ 1 件　完了 1 件/);
ok('TODO：追加・期限切れの色・CSV の取り込み（番号は重ならない）');
await page.selectOption('#todoStatus', 'open');
assert.equal(await todo.locator('tbody tr').count(), 2);
await shot('todo');
await tap(page, act('todoPrint'));
const tp = await dlg().locator('.paper').innerHTML();
assert.ok(tp.includes('&lt;b&gt;アンカー位置&lt;/b&gt;') && !tp.includes('試運転の立会い依頼'));
await closeDlg();
const tX = await save(() => tap(page, act('todoXlsx')));
assert.ok((await readWorkbook(readFileSync(tX.path)))[0].rows.some(r => r.includes('手すりの発注')));
const tC = await save(() => tap(page, act('todoCsv')));
assert.match(readFileSync(tC.path, 'utf8'), /手すりの発注/);
ok('TODO：絞り込んだ行だけが、印刷・Excel・CSV に出る（記号はそのまま文字で出る）');

// ── 図面・仕様書 ──
await tab('zumen');
const f1 = join(tmp, 'レイアウト図.pdf'), f2 = join(tmp, 'レイアウト図_修正.pdf'), f3 = join(tmp, '機器仕様書.xlsx');
writeFileSync(f1, '%PDF-1.4 first'); writeFileSync(f2, '%PDF-1.4 second!'); writeFileSync(f3, 'spec');
await choose(() => tap(page, act('docImport')), [f1, f3]);
assert.match(await dlg().innerText(), /2 件のファイル/);
await dlgBtn('取り込む');
await page.waitForFunction(() => window.__sekou.ctx.site.docs.length === 2);
s = await site();
assert.deepEqual(s.docs.map(d => [d.no, d.type, d.title, d.cur.rev]), [['図-001', '図面', 'レイアウト図', 1], ['仕-001', '仕様書', '機器仕様書', 1]]);
ok('図面・仕様書：ファイルを取り込むと、種別ごとの番号と第1版が付く');
// 改訂（ファイルを入れ替え）
await tap(null, page.locator('#view table.docs tbody tr').first().locator('[data-act="docRev"]'));
await dlgBtn('改訂する');
assert.match(await toastText(), /改訂の内容を入れてください/);
await dlg().locator('[aria-label="改訂の内容"]').fill('通路の幅を直した');
await choose(() => dlg().locator('[data-act="revFile"]').click(), f2);
await dlgBtn('改訂する');
await page.waitForFunction(() => window.__sekou.ctx.site.docs[0].cur.rev === 2);
s = await site();
assert.equal(s.docs[0].status, '改訂中'); assert.equal(s.docs[0].history[0].file.name, 'レイアウト図.pdf'); assert.equal(s.docs[0].cur.file.name, 'レイアウト図_修正.pdf');
await tap(null, page.locator('#view table.docs tbody tr').first().locator('[data-act="docHist"]'));
assert.match(await dlg().innerText(), /第2版[\s\S]*通路の幅を直した[\s\S]*第1版[\s\S]*新規作成/);
const old = await save(() => dlg().locator('tbody tr').nth(1).locator('button').click());
assert.equal(readFileSync(old.path, 'utf8'), '%PDF-1.4 first');
assert.equal(old.name, '図-001_レイアウト図_第1版.pdf');
await closeDlg();
ok('図面・仕様書：改訂で第2版になり、前の版のファイルも履歴から取り出せる');
// 発行
await tap(page, act('docIssue'));
assert.match(await toastText(), /チェックを付けてください/);
await page.locator('#view table.docs thead input[type=checkbox]').check();
await tap(page, act('docIssue'));
await dlgBtn('発行する');
assert.match(await dlg().locator('.paper').innerText(), /発-001[\s\S]*図書発行通知書[\s\S]*図-001[\s\S]*第2版[\s\S]*仕-001/);
await shot('issue_print');
await closeDlg();
s = await site();
assert.deepEqual(s.docs.map(d => d.status), ['発行済', '発行済']); assert.equal(s.issues[0].items.length, 2);
await shot('zumen');
await tap(page, act('docLedger'));
assert.match(await dlg().locator('.paper').innerText(), /台帳[\s\S]*図-001[\s\S]*発行済/);
await closeDlg();
await save(() => tap(page, act('docLedgerXlsx')));
const z = await save(() => tap(page, act('docZip')));
assert.match(z.name, /\.zip$/);
ok('図面・仕様書：発行すると通知書と記録ができ、台帳とファイルの取り出しが出る');

// ── 施工資料 ──
await tab('shiryo');
await tap(page, act('docTpl'));
assert.match(await dlg().locator('select').first().innerText(), /施工計画書[\s\S]*施工要領書[\s\S]*KYシート/);
await dlgBtn('作る');
await page.waitForSelector('.docedit');
assert.match(await dlg().locator('textarea').nth(1).inputValue(), /テスト物流株式会社|コンベヤ更新工事/);
await shot('youryou_edit');
await dlg().locator('textarea').first().fill('本書は試験用の総則です。');
await dlgBtn('印刷・PDF');
assert.match(await dlg().locator('.paper').innerText(), /施工要領書[\s\S]*本書は試験用の総則です。[\s\S]*改訂履歴/);
await shot('youryou_print');
await closeDlg(); await dlgBtn('閉じる');
s = await site();
assert.equal(s.docs[2].no, '要-001'); assert.equal(s.docs[2].cur.body.sousoku, '本書は試験用の総則です。');
// 作業指示書（工程表のその日の作業が入る）
await tap(page, act('docTpl'));
await dlg().locator('select').first().selectOption('shiji');
await dlg().locator('input[type=date]').fill('2026-12-27');
await dlgBtn('作る');
await page.waitForSelector('.docedit');
assert.equal(await dlg().locator('.docedit table.edit tbody tr').count(), 3);
await dlgBtn('閉じる');
// 改訂 → 本文は引き継ぎ、前の版も残る
await tap(null, page.locator('#view table.docs tbody tr').first().locator('[data-act="docRev"]'));
await dlg().locator('[aria-label="改訂の内容"]').fill('総則を直した');
await dlgBtn('改訂する');
await page.waitForSelector('.docedit');
await dlg().locator('textarea').first().fill('第2版の総則。');
await dlgBtn('閉じる');
s = await site();
assert.equal(s.docs[2].cur.rev, 2); assert.equal(s.docs[2].history[0].body.sousoku, '本書は試験用の総則です。'); assert.equal(s.docs[2].cur.body.sousoku, '第2版の総則。');
await shot('shiryo');
ok('施工資料：型から作って書ける。作業指示書に工程表の作業が入る。改訂しても前の版の本文が残る');

// ── 保存 → 削除 → 開く ──
await page.evaluate(() => window.__sekou.flush());
const before = await site();
const zip = await save(() => tap(page, act('save')));
await dlgBtn('閉じる'); // 保存のあとに出る「送信者」のダイアログ（メールを作らないときは、閉じる）
const un = await unpackSite(readFileSync(zip.path));
assert.equal(un.files.length, 3);
await delSite(page);
await dlgBtn('削除する');
await page.waitForSelector('.welcome');
await choose(() => page.locator('.welcome button', { hasText: '現場ファイルを開く' }).click(), zip.path);
await page.waitForFunction(() => window.__sekou.ctx.site);
const after = await site();
assert.deepEqual(after, before);
await tab('zumen');
const cur = await save(() => page.locator('#view table.docs tbody tr').first().locator('[data-act="docGet"]').click());
assert.equal(readFileSync(cur.path, 'utf8'), '%PDF-1.4 second!');
ok('現場ファイル：保存 → 現場を削除 → 開く で、内容と取り込んだファイルが元に戻る');
// 同じ現場をもう一度開く → 別の現場として追加
await choose(() => tap(page, act('open')), zip.path);
assert.match(await dlg().innerText(), /すでにこのブラウザにあります/);
await dlgBtn('別の現場として追加する');
await page.waitForFunction(() => window.__sekou.ctx.store.sites.length === 2);
const ids = await page.evaluate(() => window.__sekou.ctx.store.sites.map(s => [s.id, s.docs[0].cur.file.id]));
assert.notEqual(ids[0][0], ids[1][0]); assert.notEqual(ids[0][1], ids[1][1]);
ok('現場ファイル：同じ現場を開くと、置き換えるか・別の現場として追加するかを聞く');

// ── 再読み込みしても残る ──
await page.evaluate(() => window.__sekou.flush());
await page.reload();
await page.waitForFunction(() => window.__sekou);
assert.equal(await page.evaluate(() => window.__sekou.ctx.store.sites.length), 2);
ok('ページを開き直しても、内容が残っている');

// ── サンプル ──
await page.evaluate(() => window.__sekou.ctx.addSample());
assert.match(await page.locator('#siteSel option:checked').innerText(), /サンプル物流株式会社/);
await tab('sched');
// サンプルを開くと、まず「施工管理工程表」の形（1日刻み：予定・実績・進捗・人員）で出る
const smp = await site();
assert.equal(smp.info.koji, '走行レール・車輪・昇降装置交換工事');
assert.deepEqual(smp.schedules.map(x => [x.name, x.unit, x.tasks.length, x.notes.length]), [['工程表', 'day', 11, 9], ['工程表（時間刻み）', 'hour', 11, 9]]);
assert.equal(await page.inputValue('#schedUnit'), 'day');
assert.equal(await page.locator('#gantt .gantt.gd').count(), 1);
// 字と罫線のあいだ：項目の字は、マスの端から 3px 以上はなれている（予定・実績・日付・進捗率・状態）
const gap = await page.evaluate(() => Math.min(...[...document.querySelectorAll('#gantt .gd tbody td.yj, #gantt .gd tbody td.in, #gantt .gd tbody td.st')].filter(c => c.textContent.trim() && !c.closest('tr.sum')).flatMap(c => { const g = document.createRange(); g.selectNodeContents(c); const a = g.getBoundingClientRect(), b = c.getBoundingClientRect(); return [a.left - b.left, b.right - a.right, a.top - b.top, b.bottom - a.bottom]; })));
assert.ok(gap >= 3, `ガントの字と罫線のあいだ ${gap}px`);
assert.equal(await page.locator('#gantt .slot.gplan').count(), 18); // 予定の棒：10 作業の日数の合計（立会は ◆）
await page.fill('#schedBase', '2026-12-26'); await page.locator('#schedBase').dispatchEvent('change'); // 工事の初日の時点で見る
const smpKpi = (await page.locator('#schedKpi').innerText()).replace(/\s+/g, ' ');
assert.match(smpKpi, /次の検査・立会 1\/4（月） 本稼働立会/); assert.match(smpKpi, /工期 10日/); assert.match(smpKpi, /遅延工程 0件/);
assert.match(await page.locator('#gantt').innerText(), /レール搬入[\s\S]*レール交換・芯出し[\s\S]*昇降装置工事[\s\S]*走行・昇降 位置学習[\s\S]*本稼働立会[\s\S]*予定人員（人）/);
await shot('sample_schedule');
await tap(page, act('schedPrint'));
assert.match(await dlg().locator('.paper').innerText(), /施工管理工程表[\s\S]*工事件名[\s\S]*走行レール・車輪・昇降装置交換工事[\s\S]*レール交換・芯出し[\s\S]*本稼働立会[\s\S]*＜備考欄＞[\s\S]*フォークリフトの貸出をお願いします。/);
await shot('sample_schedule_print');
await closeDlg();
// 時間刻みの工程表（客先へ出す形）も入っている
await page.selectOption('#schedSel', { label: '工程表（時間刻み）' });
assert.equal(await page.locator('#gantt th', { hasText: '日目' }).count(), 10); // 12/26〜1/4 の 10 日
assert.ok(await page.locator('#gantt .slot.gbar').count() > 100);
await tap(page, act('schedPrint'));
assert.match(await dlg().locator('.paper').innerText(), /レール交換・芯出し[\s\S]*昇降装置工事[\s\S]*走行・昇降 位置学習[\s\S]*本稼働立会[\s\S]*フォークリフトの貸出をお願いします。[\s\S]*要確認/);
await closeDlg();
await shot('sample_hour');
await tab('help');
assert.match(await page.locator('#view').innerText(), /このツールでできること/);
ok('サンプルの現場（走行レール・車輪・昇降装置交換工事）が、施工管理工程表の形で開く。時間刻みの工程表と、使い方も開く');
// ここから下は、テスト用の決まった現場で確かめる（サンプルは消して、入れ替える）
await delSite(page);
await dlgBtn('削除する');
await addFixture(page);

// ── ガントチャート（1日刻み：予定・実績） ──
await tab('sched');
await page.selectOption('#schedSel', { label: '全体工程（ガントチャート）' });
const kpiText = async () => (await page.locator('#schedKpi').innerText()).replace(/\s+/g, ' ');
const count = sel => page.locator(`#gantt ${sel}`).count();
const isoToday = await page.evaluate(() => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); });
assert.equal(await page.inputValue('#schedBase'), isoToday, '基準日は、いつも今日');
await page.fill('#schedBase', '2026-12-24'); await page.locator('#schedBase').dispatchEvent('change');
assert.deepEqual([await count('.st-done'), await count('.st-late'), await count('.st-run'), await count('.st-yet')], [3, 1, 0, 3]);
assert.match(await kpiText(), /次の検査・立会 12\/28（月） 稼働立会/);
assert.match(await kpiText(), /遅延工程 1件/);
assert.equal((await page.locator('#gantt td.slot').allInnerTexts()).filter(t => t.trim() === '◆').length, 3); // 着工前打合せ（予定・実績）＋稼働立会（予定）
assert.equal(await count('td.slot.glate'), 2); // 遅延の作業の実績：12/23〜基準日 12/24
assert.equal(await count('td.slot.gact:not(.glate)'), 2 + 6); // 完了した2作業の実績：12/14〜15、12/16〜21
assert.match(await page.locator('#gantt').innerText(), /予定人員（人）[\s\S]*実績人員（人）[\s\S]*天候[\s\S]*凡例/);
await shot('gantt');
ok('ガント：予定・実績の2段、状態、◆、遅延の色、進み具合の数字、人員・天候の行が出る');
// 基準日を動かすと、状態と数字が変わる（実績の開始より前の基準日でも崩れない）
await page.fill('#schedBase', '2026-12-22');
await page.locator('#schedBase').dispatchEvent('change');
assert.deepEqual([await count('.st-late'), await count('.st-run')], [0, 1]);
assert.match(await kpiText(), /遅延工程 0件/);
assert.equal(await count('td.slot.glate'), 0);
await page.fill('#schedBase', '2026-12-24');
await page.locator('#schedBase').dispatchEvent('change');
assert.equal(await count('.st-late'), 1);
ok('ガント：基準日を変えると、状態・遅延の数・実績の棒が変わる');
// 進捗率を 100 にすると完了になる
const gt = page.locator('#view section.card').first();
await gt.locator('tbody tr').nth(3).locator('[aria-label="進捗率(%)"]').fill('100');
await page.waitForTimeout(100);
assert.deepEqual([await count('.st-done'), await count('.st-late')], [4, 0]);
await gt.locator('tbody tr').nth(3).locator('[aria-label="進捗率(%)"]').fill('50');
await page.waitForTimeout(100);
assert.equal(await count('.st-late'), 1);
ok('ガント：進捗率を入れると、状態がすぐ変わる');
// 休工日を足すと、その日が休みの色になる
const offBefore = await count('td.slot.goff');
const hol = page.locator('#view section.card', { hasText: '休工日（会社休日・現場の休工日）' });
await hol.locator('.bar button', { hasText: '休工日を追加' }).click();
await fillLast(hol, '日付', '2026-12-25');
await fillLast(hol, '名称', '現場休工');
await page.waitForTimeout(100);
assert.ok(await count('td.slot.goff') > offBefore);
ok('ガント：休工日を足すと、その日が休みの色になる');
// 印刷：施工管理工程表が、Excel の様式と同じ並びで、A3 横（様式と同じ）の1ページに出る。A4 横も選べる
await tap(page, act('schedPrint'));
assert.match(await dlg().locator('.paper').innerText(), /施工管理工程表[\s\S]*工事件名[\s\S]*発 注 者[\s\S]*施 工 者[\s\S]*基 準 日[\s\S]*承認[\s\S]*予定進捗[\s\S]*予定人員（人）※工程から自動集計[\s\S]*凡例[\s\S]*休工日：[\s\S]*現場休工[\s\S]*＜備考欄＞/);
await shot('gantt_print');
await page.evaluate(() => { window.print = () => {}; });
const pdfOf = async () => {
  await dlgBtn('印刷・PDF');
  const buf = await page.pdf({ preferCSSPageSize: true, printBackground: true }), t = buf.toString('latin1');
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(t);
  return { buf, pages: (t.match(/\/Type\s*\/Page[^s]/g) || []).length, w: Math.round(+box[1]), h: Math.round(+box[2]) };
};
assert.equal(await page.inputValue('#paperSel'), 'A3');
const g3 = await pdfOf();
if (out) writeFileSync(join(out, 'gantt.pdf'), g3.buf);
assert.deepEqual([g3.pages, g3.w, g3.h], [1, 1191, 842]);
// 作業の枠は作業の数だけ（下に空の枠を出さない）。作業が少ないので、行は高め
assert.equal(await page.locator('#printArea tr.pad').count(), 0);
assert.equal(await page.locator('#printArea .gantt.gd td.yp').count(), await page.evaluate(() => window.__sekou.ctx.site.schedules.find(x => x.name === '全体工程（ガントチャート）').tasks.length));
await page.selectOption('#paperSel', 'A4');
const g4 = await pdfOf();
if (out) writeFileSync(join(out, 'gantt_a4.pdf'), g4.buf);
assert.deepEqual([g4.pages, g4.w, g4.h], [1, 842, 595]);
await closeDlg();
await tap(page, act('schedPrint'));
assert.equal(await page.inputValue('#paperSel'), 'A4');           // 選んだ用紙は、次に開いたときも同じ
await page.selectOption('#paperSel', 'A3');
await closeDlg();
ok('ガント：印刷すると、施工管理工程表が Excel の様式と同じ並びで、A3 横・1ページに出る（A4 横も選べる）');
// 作業が多くても、1ページに収める（Excel の「1ページに印刷」と同じ）
const nBefore = await page.evaluate(() => {
  const sc = window.__sekou.ctx.site.schedules.find(x => x.name === '全体工程（ガントチャート）'), n = sc.tasks.length;
  for (let i = 0; i < 45; i++) sc.tasks.push({ id: `many${i}`, kubun: '機械工事', name: `長い名前の作業を足して、1ページに収まるかを確かめる ${i}`, sd: '2026-12-15', st: '', ed: '2026-12-18', et: '', tanto: 'サンプル工業', memo: '', nin: 2, asd: '', aed: '', prog: 0 });
  return n;
});
await tap(page, act('schedPrint'));
const gm = await pdfOf();
if (out) writeFileSync(join(out, 'gantt_many.pdf'), gm.buf);
assert.deepEqual([gm.pages, gm.w, gm.h], [1, 1191, 842]);
assert.equal(await page.locator('#printArea tr.pad').count(), 0);
const zoomMany = +(await page.evaluate(() => document.getElementById('printArea').style.zoom));
assert.ok(zoomMany > 0.4 && zoomMany < 1.414, `縮尺 ${zoomMany}`);
await closeDlg();
await page.evaluate(n => { window.__sekou.ctx.site.schedules.find(x => x.name === '全体工程（ガントチャート）').tasks.length = n; }, nBefore);
ok('ガント：作業が多くても、印刷は1ページに収まる');
// Excel に出して、新しい工程表に読み戻す
await page.fill('#schedRev', '第3版'); await page.fill('#schedAuthor', '施工管理部');
const gX = await save(() => tap(page, act('schedXlsx')));
const gSheets = await readWorkbook(readFileSync(gX.path));
assert.deepEqual(gSheets.map(x => x.name), ['施工工程表', '祝日・休日']);
assert.deepEqual([gSheets[0].rows[2][41], gSheets[0].rows[3][41]], ['第3版', '施工管理部']); // 改訂・作成者の欄
assert.equal(gSheets[0].rows[0][0], '施工管理工程表　全体工程（ガントチャート）');
const siteBefore = await site();
const gBefore = siteBefore.schedules.find(x => x.name === '全体工程（ガントチャート）');
// 実績人員・天候は、日報の人数・天気を足したものが Excel に出る（読み戻すと、工程表の値になる）
const crewBefore = crewWithDaily(siteBefore, gBefore).filter(c => String(c.people ?? '') !== '' || c.weather);
assert.ok(crewBefore.length > gBefore.crew.filter(c => String(c.people ?? '') !== '' || c.weather).length);
await tap(page, act('schedAdd'));
await choose(() => tap(page, act('schedImport')), gX.path);
assert.match(await dlg().locator('#impCount').innerText(), /読み取った件数：7 件/);
await dlgBtn('取り込む');
assert.match(await toastText(), new RegExp(`7 件の作業を取り込みました（実績人員・天候 ${crewBefore.length} 日、休工日 4 日）`));
const gAfter = (await site()).schedules.at(-1);
const pick = t => [t.kubun, t.name, t.tanto, String(t.nin), t.sd, t.ed, t.asd, t.aed, String(t.prog)];
assert.deepEqual(gAfter.tasks.map(pick), gBefore.tasks.map(pick));
assert.deepEqual(gAfter.crew.map(c => [c.date, String(c.people), c.weather]), crewBefore.map(c => [c.date, String(c.people), c.weather]));
assert.deepEqual(gAfter.holidays.map(h2 => [h2.date, h2.name]).sort(), gBefore.holidays.map(h2 => [h2.date, h2.name]).sort());
assert.equal(gAfter.unit, 'day');
await tap(page, act('schedDel'));
await dlgBtn('削除する');
await page.selectOption('#schedSel', { index: 0 });
ok('ガント：出した Excel を読み戻すと、作業・実績・進捗率・人員・天候・休工日が元に戻る');
// ── 工程表と日報のつながり ──
const gName = '全体工程（ガントチャート）';
const gTask = async name => (await site()).schedules.find(x => x.name === gName).tasks.find(t => t.name === name);
assert.deepEqual([(await gTask('資材の手配・搬入準備')).prog, (await gTask('資材の手配・搬入準備')).aed], [50, '']);
await tab('daily');
await tap(page, act('dailyNew'));
await page.fill('#view [aria-label="作業日"]', '2026-12-24');
await page.locator('#view [aria-label="作業日"]').dispatchEvent('change');
await page.click('#view [aria-label="天気"] button:text-is("雪")');
for (const w of ['一郎', '二郎', '三郎']) { await workersCard().locator('.bar button', { hasText: '作業者を追加' }).click(); await fillLast(workersCard(), '氏名', w); }
const linkRows = page.locator('#dailyLink tbody tr');
assert.deepEqual(await linkRows.evaluateAll(rs => rs.map(r => r.children[1].textContent)), ['資材の手配・搬入準備']); // 12/24 に予定がかかる作業だけ
const linkRow = linkRows.filter({ hasText: '資材の手配・搬入準備' });
assert.match(await linkRow.innerText(), /12\/21〜12\/24[\s\S]*12\/23〜[\s\S]*50%[\s\S]*遅延/);
await linkRow.locator('input[type=range]').evaluate(el => { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
assert.equal(await linkRow.locator('input[type=number]').inputValue(), '80');
assert.match(await linkRow.innerText(), /80%[\s\S]*進行中/);
assert.deepEqual([(await gTask('資材の手配・搬入準備')).prog, (await gTask('資材の手配・搬入準備')).asd, (await gTask('資材の手配・搬入準備')).aed], [80, '2026-12-23', '']);
await linkRow.locator('input[type=number]').fill('100'); await linkRow.locator('input[type=number]').dispatchEvent('change');
assert.equal(await linkRow.locator('input[type=range]').inputValue(), '100');
assert.match(await linkRow.innerText(), /12\/23〜12\/24[\s\S]*100%[\s\S]*完了/);
await shot('daily_link');
await tab('sched');
const schedBack = await page.inputValue('#schedSel');
await page.selectOption('#schedSel', { label: gName });
const sumCells = async label => page.locator('#gantt tr.sum', { hasText: label }).locator('td:not(.lab)').evaluateAll(tds => tds.map(td => td.textContent));
const dayIdx = 24 - 14;                                               // 日付の列は 12/14 から
assert.equal((await sumCells('実績人員'))[dayIdx], '3'); assert.equal((await sumCells('天候'))[dayIdx], '雪'); // 日報の人数・天気が、工程表に出る
assert.match(await page.locator('#gantt tbody tr', { hasText: '資材の手配・搬入準備' }).innerText(), /100%[\s\S]*完了/);
await shot('gantt_link');
await page.selectOption('#schedSel', schedBack);
await tab('daily');
ok('つながり：日報の人数・天気・進捗率が、工程表の実績人員・天候・進捗率・実績の終了に入る');
// 日報に、工程表の全部の作業の進捗が出る。完了は緑の字、それ以外は黒の字
await tap(page, act('dailyPrint'));
assert.match(await dlg().locator('.paper').innerText(), /工程の進捗[\s\S]*資材の手配・搬入準備[\s\S]*12\/21〜12\/24[\s\S]*100%[\s\S]*完了[\s\S]*次回作業/);
{
  const rows = dlg().locator('.paper table.prog tbody tr:not(.tot)');
  const all = (await site()).schedules.find(x => x.unit === 'day').tasks.filter(t => t.name.trim());
  assert.equal(await rows.count(), all.length);                                  // その日に進捗を入れていない作業も、全部出る
  const colors = await rows.evaluateAll(trs => trs.map(tr => [tr.lastElementChild.textContent, getComputedStyle(tr.children[2]).color]));
  assert.ok(colors.some(([st]) => st === '完了') && colors.some(([st]) => st !== '完了'));
  for (const [st, c] of colors) assert.equal(c, st === '完了' ? 'rgb(46, 125, 50)' : 'rgb(0, 0, 0)', st);
}
await shot('daily_print_link');
await closeDlg();
// 作業日を直すと、工程表の実績の終了も直る
const gNow = async () => { const t = await gTask('資材の手配・搬入準備'); return [t.prog, t.asd, t.aed]; };
await page.fill('#view [aria-label="作業日"]', '2026-12-25');
await page.locator('#view [aria-label="作業日"]').dispatchEvent('change');
assert.deepEqual(await gNow(), [100, '2026-12-23', '2026-12-25']);
assert.match(await linkRow.innerText(), /12\/23〜12\/25[\s\S]*100%[\s\S]*完了/);
// 日報を削除すると、日報で入れる前の値に戻る（工程表でじかに入れた実績の開始は、そのまま）
await tap(page, act('dailyDel'));
assert.match(await dlg().innerText(), /この日報で入れた進捗率は、工程表から取り消します/);
await dlgBtn('削除する');
assert.deepEqual(await gNow(), [50, '2026-12-23', '']);
await tab('sched');
await page.selectOption('#schedSel', { label: gName });
assert.equal((await sumCells('天候'))[dayIdx], ''); assert.equal((await sumCells('天候'))[dayIdx + 1], '');
await page.selectOption('#schedSel', schedBack);
ok('つながり：日報に全部の作業の進捗が出る（完了は緑の字）。作業日を直す・日報を削除すると、工程表も直る');

// ── レビューで見つかった点 ──
// 作業日・工程表の名前を直しても、入力欄が作り直されない（打っている途中で入力が途切れない）
await tab('daily');
await page.evaluate(() => { window.__keep = document.querySelector('#view [aria-label="作業日"]'); });
await page.fill('#view [aria-label="作業日"]', '2026-12-27');
assert.ok(await page.evaluate(() => window.__keep.isConnected && document.querySelector('#view [aria-label="作業日"]') === window.__keep));
assert.match(await page.locator('#dailySel option:checked').innerText(), /12月27日/);
await page.fill('#view [aria-label="作業日"]', '2026-12-26');
await tab('sched');
await page.evaluate(() => { window.__keep = document.querySelector('#view [aria-label="工程表の名前"]'); });
await page.locator('#view [aria-label="工程表の名前"]').pressSequentially('（改）');
await page.locator('#view [aria-label="工程表の名前"]').blur();
assert.ok(await page.evaluate(() => window.__keep.isConnected));
assert.match(await page.locator("#schedSel option:checked").innerText(), /（改）/);
ok('日報の作業日・工程表の名前：直しても入力欄が作り直されず、一覧の名前だけが変わる');
// 絞り込み中に足した行は隠れない（別の行に入力してしまわない）
await tab('todo');
await page.selectOption('[aria-label="対応者で絞り込む"]', '現場 太郎');
const todo2 = page.locator('#view section.card').first();
await todo2.locator('.bar button', { hasText: 'TODO を追加' }).click();
assert.equal(await todo2.locator('tbody tr').count(), 2);
assert.ok(await page.evaluate(() => document.querySelector('#view tbody tr:last-child').contains(document.activeElement)));
await page.keyboard.type('9');
s = await site();
assert.deepEqual(s.todos.map(t => t.no), [1, 2, 3]);
ok('TODO：絞り込み中に足した行が見えて、そこにフォーカスが入る（ほかの行は書き換わらない）');
// 状態を完了にすると、完了日が欄にも出る
await page.selectOption('[aria-label="対応者で絞り込む"]', '');
await page.selectOption('#todoStatus', '');
await todo2.locator('tbody tr').nth(1).locator('[aria-label="状態"]').selectOption('完了');
const doneShown = await todo2.locator('tbody tr').nth(1).locator('[aria-label="完了日"]').inputValue();
assert.match(doneShown, /^\d{4}-\d{2}-\d{2}$/);
assert.equal((await site()).todos[1].done, doneShown);
ok('TODO：状態を完了にすると、完了日が欄に出る');
// お知らせが出たあとでも、Esc でダイアログが閉じる
await tap(page, act('todoPrint'));
await page.keyboard.press('Escape');
assert.equal(await page.locator('.modal').count(), 0);
ok('ダイアログ：お知らせが出たあとでも、Esc で閉じる');
// 「取り込む」を続けて2回押しても、1件だけ入る
await tab('zumen');
await choose(() => tap(page, act('docImport')), f1);
await dlg().locator('.foot button', { hasText: '取り込む' }).dblclick();
await page.waitForFunction(() => document.querySelectorAll('.modal').length === 0);
await page.waitForTimeout(200);
assert.equal((await site()).docs.filter(d => d.group === 'zumen').length, 1);
ok('取り込み：ボタンを続けて2回押しても、二重に入らない');
// ファイルの入っていない JSON を開いて置き換えても、ブラウザにあるファイルは消えない
await page.evaluate(() => window.__sekou.flush());
const j = join(tmp, 'genba.json');
writeFileSync(j, JSON.stringify({ site: await site() }));
await choose(() => tap(page, act('open')), j);
await dlgBtn('置き換える');
await page.waitForFunction(() => document.querySelectorAll('.modal').length === 0);
await tab('zumen');
const kept = await save(() => page.locator('#view table.docs tbody tr').first().locator('[data-act="docGet"]').click());
assert.equal(readFileSync(kept.path, 'utf8'), '%PDF-1.4 first');
// 別の現場として追加 → その写しを削除しても、元の現場のファイルは残る
await choose(() => tap(page, act('open')), j);
await dlgBtn('別の現場として追加する');
await page.waitForFunction(() => window.__sekou.ctx.store.sites.length === 4);
await delSite(page);
await dlgBtn('削除する');
await page.waitForFunction(() => window.__sekou.ctx.store.sites.length === 3);
await page.selectOption('#siteSel', { label: 'サンプル物流株式会社 2号機 昇降ワイヤ交換工事' });
await tab('zumen');
const kept2 = await save(() => page.locator('#view table.docs tbody tr').first().locator('[data-act="docGet"]').click());
assert.equal(readFileSync(kept2.path, 'utf8'), '%PDF-1.4 first');
ok('現場ファイル：JSON を開いて置き換え・追加・削除しても、取り込んだファイルが消えない');
// 文書を削除しても、発行の記録は見える
await page.locator('#view table.docs thead input[type=checkbox]').check();
await tap(page, act('docIssue'));
await dlgBtn('発行する');
await closeDlg();
await tap(page, page.locator('#view table.docs tbody tr').first().locator('button.danger'));
await dlgBtn('削除する');
await page.waitForFunction(() => window.__sekou.ctx.site.docs.every(d => d.group !== 'zumen'));
assert.match(await page.locator('#view section.card').nth(1).innerText(), /発-001/);
ok('発行の記録：文書を削除しても、記録は残って見える');
// 別のタブが先に保存していたら、古いタブは上書きしない
await page.evaluate(() => window.__sekou.flush());
const page2 = await ctx.newPage();
await page2.goto(url);
await page2.waitForFunction(() => window.__sekou);
await page2.evaluate(async () => { window.__sekou.ctx.site.info.biko = 'タブ2で書いた'; window.__sekou.ctx.save(); await window.__sekou.flush(); });
await page.evaluate(async () => { window.__sekou.ctx.site.info.biko = 'タブ1の古い内容'; window.__sekou.ctx.save(); await window.__sekou.flush(); });
assert.match(await page.locator('#status').innerText(), /ほかのタブで変更されています/);
await page.reload();
await page.waitForFunction(() => window.__sekou);
assert.equal(await page.evaluate(() => window.__sekou.ctx.site.info.biko), 'タブ2で書いた');
await page2.close();
ok('2つのタブ：別のタブが先に保存していたら、古いタブは上書きせずに知らせる');
// ブラウザの保存場所が使えないときも、取り込んだファイルの取り出しと「保存」ができる
const ctx3 = await browser.newContext({ acceptDownloads: true });
const page3 = await ctx3.newPage();
await page3.addInitScript(() => { indexedDB.open = () => { const r = {}; setTimeout(() => r.onerror && r.onerror(), 0); return r; }; });
await page3.goto(url);
await page3.waitForFunction(() => window.__sekou);
await addFixture(page3);
await tabTo(page3, 'zumen');
{
  const [fc] = await Promise.all([page3.waitForEvent('filechooser'), page3.click('#view [data-act="docImport"]')]);
  await fc.setFiles(f1);
  await page3.locator('.modal .foot button', { hasText: '取り込む' }).click();
  await page3.waitForFunction(() => window.__sekou.ctx.site.docs.some(d => d.group === 'zumen'));
  const [d1] = await Promise.all([page3.waitForEvent('download'), page3.locator('#view table.docs tbody tr').first().locator('[data-act="docGet"]').click()]);
  const p1 = join(tmp, 'nodb.pdf'); await d1.saveAs(p1);
  assert.equal(readFileSync(p1, 'utf8'), '%PDF-1.4 first');
  const [d2] = await Promise.all([page3.waitForEvent('download'), page3.click('#top [data-act="save"]')]);
  const p2 = join(tmp, 'nodb.zip'); await d2.saveAs(p2);
  assert.equal((await unpackSite(readFileSync(p2))).files.length, 1);
}
await ctx3.close();
ok('保存場所が使えないブラウザでも、ファイルの取り出しと現場ファイルの保存ができる');
}

// ── Ver1.9（レビューの指摘） ──
if (part(2)) {
  const c9 = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const p = await c9.newPage();
  p.setDefaultTimeout(6000);
  p.on('console', m => { if (m.type() === 'error') errors.push('v19: ' + m.text()); });
  p.on('pageerror', e => errors.push('v19 pageerror: ' + e.message));
  await p.goto(url); await p.waitForFunction(() => window.__sekou);
  await addFixture(p);
  const st = () => p.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site)));
  const cur = () => p.evaluate(() => { const c = window.__sekou.ctx; return JSON.parse(JSON.stringify(c.site.daily.find(x => x.id === c.ui.dailyId))); });
  const pdlg = () => p.locator('.modal').last();
  const sample = await st();

  // どのタブにも、作り損ねの文字が出ない
  const stray = () => p.evaluate(() => { const bad = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (/^(null|undefined|false|NaN|\[object Object\])$/.test(n.textContent.trim())) bad.push(`${n.parentElement.tagName}:${n.textContent}`); return bad; });
  for (const k of ['info', 'sched', 'daily', 'todo', 'zumen', 'shiryo', 'help']) {
    await tabTo(p, k);
    if (k === 'sched') for (const i of [0, 1]) { await p.selectOption('#schedSel', { index: i }); assert.deepEqual(await stray(), [], `工程表 ${i}`); }
    if (k === 'daily') for (const m of ['monthly', 'daily']) { await p.click(`#view [data-seg="${m}"]`); assert.deepEqual(await stray(), [], m); }
    assert.deepEqual(await stray(), [], k);
  }
  assert.ok(await p.evaluate(() => /^data:image\/svg\+xml/.test(document.querySelector('link[rel="icon"]')?.getAttribute('href') || '')));
  ok('どのタブにも「null」などの作り損ねの文字が出ない（時間刻みの工程表の下も）。アイコンを中に持つ');

  // 狭い画面
  await tabTo(p, 'sched'); await p.selectOption('#schedSel', { index: 1 });
  assert.ok(await p.evaluate(() => { const a = document.querySelector('#schedAuthor'); return a.parentElement.classList.contains('grp') && /作成者/.test(a.parentElement.textContent); }));
  await p.setViewportSize({ width: 390, height: 844 });
  const kw = await p.evaluate(() => [...document.querySelectorAll('#schedKpi .kpi > div')].map(d => Math.round(d.getBoundingClientRect().width)).filter(Boolean));
  assert.ok(kw.length === 4 && kw.every(w => w >= 80), JSON.stringify(kw));   // Ver1.75 から、スマホは4つ（残り・予定・実績・遅延）
  await p.evaluate(() => window.__sekou.ctx.go('shiryo')); await p.click('[data-act="cardSw"]');   // Ver1.74 から、はじめはカード。表に戻したときの形を見る
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#view table.docs tbody tr:first-child td')].slice(1, 3).concat([...document.querySelectorAll('#view table.docs tbody tr:first-child td')].slice(4, 6)).map(td => getComputedStyle(td).whiteSpace)), ['nowrap', 'nowrap', 'nowrap', 'nowrap']);
  if (out) await p.screenshot({ path: join(out, 'v19_390_shiryo.png') });
  await tabTo(p, 'sched');
  if (out) await p.screenshot({ path: join(out, 'v19_390_sched.png'), fullPage: true });
  await p.setViewportSize({ width: 1280, height: 800 });
  ok('狭い画面（幅 390）でも、工程表の数字の枠が折り返して読める。施工資料の一覧の番号・種別・版・日付が縦に割れない');

  // 保存：閉じる前の確かめ、重なった保存
  await tabTo(p, 'info');
  await p.evaluate(() => window.__sekou.flush());
  const leave = () => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(await leave(), false);                         // 保存が済んでいれば、止めない
  await p.fill('[aria-label="工事概要"]', '閉じる直前に書いた');
  assert.equal(await leave(), true);                          // まだ保存していない変更があれば、閉じる前に確かめる（その間に保存する）
  await p.waitForFunction(() => /保存済み/.test(document.getElementById('status').textContent));
  assert.equal(await leave(), false);
  const sts = await p.evaluate(async () => { const { ctx, flush } = window.__sekou; const s = new Set(); for (let k = 0; k < 20; k++) { ctx.site.info.biko = 'x' + k; ctx.save(); await Promise.all([flush(), flush(), flush()]); s.add(document.getElementById('status').textContent.replace(/\d+:\d+/, '')); } return [...s]; });
  assert.deepEqual(sts, ['保存済み ']);
  await p.reload(); await p.waitForFunction(() => window.__sekou);
  assert.deepEqual([(await st()).info.biko, (await st()).info.gaiyo], ['x19', '閉じる直前に書いた']);
  ok('保存：保存していない変更があるうちは、閉じる前に確かめる。保存を続けて重ねても、ほかのタブの変更と取り違えない');

  // 日報：引き継ぎ・同じ日・行ごとの時間
  await tabTo(p, 'daily');
  const d0 = await cur();
  assert.match(d0.naiyo, /1日目/); assert.ok(d0.workers.some(w => w.overtime > 0));
  assert.equal(await p.locator('#view [aria-label="設備名称"]').getAttribute('placeholder'), '空なら、現場情報のメーカー・型式');
  assert.equal(await p.locator('#view [aria-label="内容"]').getAttribute('placeholder'), '空なら、工事名称');
  await p.click('#view [data-act="dailyCopy"]');
  const d1 = await cur();
  assert.notEqual(d1.id, d0.id);
  assert.deepEqual([d1.naiyo, d1.workers.map(w => w.name), d1.workers.map(w => w.overtime)], ['', d0.workers.map(w => w.name), d0.workers.map(() => 0)]);
  await p.fill('#view [aria-label="作業日"]', '2030-01-15'); await p.locator('#view [aria-label="作業日"]').dispatchEvent('change');
  assert.equal((await p.locator('#dailyDup').innerText()).trim(), '');
  await p.fill('#view [aria-label="作業日"]', d0.date); await p.locator('#view [aria-label="作業日"]').dispatchEvent('change');
  assert.match(await p.locator('#dailyDup').innerText(), /同じ作業日の日報が、ほかに 1 件あります/);
  await p.fill('#view [aria-label="作業日"]', '2026-12-30'); await p.locator('#view [aria-label="作業日"]').dispatchEvent('change');
  assert.equal((await p.locator('#dailyDup').innerText()).trim(), '');
  const wk = p.locator('#view section.card', { has: p.locator('h3', { hasText: /^作業者$/ }) });
  const r1 = wk.locator('tbody tr').first();
  assert.deepEqual(await wk.locator('thead th').allInnerTexts().then(a => a.slice(2, 6)), ['開始', '終了', '休憩(h)', '時間(h)']);
  assert.equal((await r1.locator('td.calc').innerText()).trim(), '8');
  await r1.locator('[aria-label="開始"]').fill('22:00'); await r1.locator('[aria-label="終了"]').fill('05:00');
  assert.equal((await r1.locator('td.calc').innerText()).trim(), '6（翌日まで）');
  assert.ok(await r1.locator('td.calc').evaluate(e => e.classList.contains('warn')));
  await r1.locator('[aria-label="開始"]').fill('09:00'); await r1.locator('[aria-label="終了"]').fill('08:00');
  assert.equal((await r1.locator('td.calc').innerText()).trim(), '22（翌日まで）');   // 打ち間違いにも、その場で気づける
  await r1.locator('[aria-label="終了"]').fill('18:00');
  assert.equal((await r1.locator('td.calc').innerText()).trim(), '8');
  if (out) await p.screenshot({ path: join(out, 'v19_daily.png'), fullPage: true });
  ok('日報：引き継ぎは時間外を 0 に戻して内容を空にする。同じ作業日の日報があれば知らせる。行ごとの時間と「翌日まで」が見える');

  // 工程表から消した作業の進捗率は、日報からも消える
  await p.evaluate(() => { const c = window.__sekou.ctx; c.site.daily[0].prog.zzz = 10; });
  await tabTo(p, 'sched'); await p.selectOption('#schedSel', { index: 1 });
  const tid = (await st()).schedules[1].tasks[0].id;
  await p.evaluate(id => { const c = window.__sekou.ctx; c.site.daily[0].prog[id] = 40; }, tid);
  await p.locator('#view section.card', { has: p.locator('h3', { hasText: /^作業$/ }) }).locator('tbody tr').first().locator('button[aria-label="この行を削除"]').click();
  assert.deepEqual(Object.keys((await st()).daily[0].prog).filter(k => k === 'zzz' || k === tid), []);
  ok('工程表から作業を消すと、その作業の進捗率が日報からも消える');

  // TODO：対応者の絞り込みの一覧が、その場で増える
  await tabTo(p, 'todo');
  await p.locator('#view .bar button', { hasText: 'TODO を追加' }).click();
  await p.locator('#view tbody tr:last-child [aria-label="対応者"]').fill('新人 花子');
  assert.ok((await p.locator('[aria-label="対応者で絞り込む"] option').allInnerTexts()).includes('新人 花子'));
  ok('TODO：表で入れた対応者が、タブを切り替えなくても絞り込みの一覧に出る');

  // 施工資料：引用する工程表を選ぶ
  await tabTo(p, 'shiryo');
  await p.click('#view [data-act="docTpl"]');
  assert.deepEqual(await pdlg().locator('[aria-label="引用する工程表"] option').allInnerTexts(), ['すべての工程表', ...(await st()).schedules.map(s => s.name)]);
  const sid = (await st()).schedules[1].id;
  await pdlg().locator('[aria-label="引用する工程表"]').selectOption(sid);
  await pdlg().locator('.foot button', { hasText: '作る' }).click();
  await p.waitForFunction(n => window.__sekou.ctx.site.docs.length > n, sample.docs.length);
  const flow = (await st()).docs.at(-1).cur.body.flow;
  const dayNos = flow.match(/^\d+日目/gm) || [];
  assert.ok(dayNos.length > 0 && !flow.includes('【')); assert.equal(new Set(dayNos).size, dayNos.length); // 同じ「n日目」が2回出ない（1つの工程表だけ）
  await pdlg().locator('.head .x').click();
  ok('施工資料：型から作るときに、引用する工程表を選べる（選ぶと、その工程表の流れだけが入る）');

  // 現場情報：設備概要と施工者の取り込み
  await tabTo(p, 'info');
  await p.fill('[aria-label="施工者（自社名）"]', '株式会社テスト施工');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#view [data-act="infoXlsx"]')]);
  const xp = join(tmp, 'info9.xlsx'); await dl.saveAs(xp);
  await p.click('#side [data-act="newSite"]');
  { const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#view [data-act="infoImport"]')]); await fc.setFiles(xp); }
  assert.match(await pdlg().innerText(), /設備概要[\s\S]*1 行/);
  await pdlg().locator('.foot button', { hasText: '取り込む' }).click();
  await p.waitForFunction(() => window.__sekou.ctx.site.info.equip.length > 0);
  assert.deepEqual([(await st()).info.equip, (await st()).info.sekosha, (await st()).info.koji], [sample.info.equip, '株式会社テスト施工', sample.info.koji]);
  ok('現場情報：出した Excel を取り込むと、設備概要の表と施工者も入る');

  // 全部の現場をまとめて保存・元に戻す
  const nSites = await p.evaluate(() => window.__sekou.ctx.store.sites.length);
  assert.equal(nSites, 2);
  await p.evaluate(() => { window.__sekou.ctx.store.sender = '施工 花子'; window.__sekou.setPrefs({ tone: 'green' }); });
  const [dz] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#side [data-act="saveAll"]')]);
  assert.match(dz.suggestedFilename(), /^施工管理資料_全現場_\d{8}\.zip$/);
  const zp = join(tmp, 'all9.zip'); await dz.saveAs(zp);
  const all = await unpackAny(readFileSync(zp));
  assert.deepEqual([all.kind, all.items.length], ['all', 2]);
  // Ver1.55：資料の Excel・PDF と設定も入る。開いていない現場の分も。まっさらな PC で開くと、設定も戻る
  const inZip = Object.values((await JSZip.loadAsync(readFileSync(zp))).files).filter(f => !f.dir), docIn = n => inZip.filter(f => f.name.startsWith(`資料/00${n}_`));
  for (const n of [1, 2]) for (const x of ['.pdf', '.xlsx']) assert.ok(docIn(n).some(f => f.name.endsWith(x)), `${n} 番目の現場の ${x} が無い：${inZip.map(f => f.name)}`);
  assert.equal(all.app.sender, '施工 花子'); assert.equal(all.app.prefs.tone, 'green');
  { const cN = await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), q = await cN.newPage(); await q.goto(url); await q.waitForFunction(() => window.__sekou);
    const [fc] = await Promise.all([q.waitForEvent('filechooser'), q.click('#side [data-act="open"]')]); await fc.setFiles(zp); await q.locator('.modal .foot button', { hasText: '読み込む' }).click();
    await q.waitForFunction(() => window.__sekou.ctx.store.sites.length === 2); assert.equal(await q.evaluate(() => window.__sekou.ctx.store.sender), '施工 花子'); assert.equal(await q.evaluate(() => document.documentElement.dataset.tone), 'green'); await cN.close(); }
  await delSite(p); await pdlg().locator('.foot button', { hasText: '削除する' }).click();
  await p.waitForFunction(() => window.__sekou.ctx.store.sites.length === 1);
  await p.evaluate(() => { window.__sekou.ctx.site.info.biko = '消える前の内容'; });
  { const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#side [data-act="open"]')]); await fc.setFiles(zp); }
  assert.match(await pdlg().innerText(), /2 現場[\s\S]*1 現場は、すでに/);
  await pdlg().locator('.foot button', { hasText: '読み込む' }).click();
  await p.waitForFunction(() => window.__sekou.ctx.store.sites.length === 2);
  assert.deepEqual(await p.evaluate(() => window.__sekou.ctx.store.sites.map(s => s.id).sort()), all.items.map(x => x.site.id).sort());
  assert.ok(!(await p.evaluate(() => window.__sekou.ctx.store.sites.map(s => s.info.biko))).includes('消える前の内容')); // 同じ現場は、ファイルの内容に置き換わる
  ok('現場ファイル：全部の現場を1つのファイルに保存して、「開く」で元に戻せる（同じ現場は置き換え、無い現場は足す）');
  await c9.close();
}

// ── Ver1.9：差分のレビューで見つかった点 ──
if (part(2)) {
  const cR = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const open = async () => { const q = await cR.newPage(); q.setDefaultTimeout(6000); q.on('pageerror', e => errors.push('v19r pageerror: ' + e.message)); await q.goto(url); await q.waitForFunction(() => window.__sekou); return q; };
  const flushed = q => q.evaluate(async () => { await window.__sekou.flush(); return document.getElementById('status').textContent; });
  const addDoc = (q, fname, text) => q.evaluate(async ([fname, text]) => {
    const { ctx } = window.__sekou;
    const f = await ctx.files.add(new File([text], fname, { type: 'text/plain' }));
    ctx.site.docs.push({ id: 'd' + Math.random().toString(36).slice(2), group: 'zumen', type: '図面', no: '図-' + (ctx.site.docs.length + 1), title: fname, status: '作成中', cur: { rev: 1, date: '2026-12-01', note: '', file: f }, history: [], issues: [] });
    ctx.save(); return f.id;
  }, [fname, text]);
  const hasBlob = (q, id) => q.evaluate(async id => !!(await window.__sekou.ctx.files.blob(id)), id);
  const toasts = q => q.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join('｜'));

  // ほかのタブで変更されたあとの古いタブで、全部の現場のファイルを開いても、ブラウザにあるファイルを消さない
  const A = await open();
  await A.click('#side [data-act="newSite"]');
  await addDoc(A, 'old.txt', 'OLD'); assert.match(await flushed(A), /保存済み/);
  const [dAll] = await Promise.all([A.waitForEvent('download', { timeout: 60000 }), A.click('#side [data-act="saveAll"]')]);
  const zOld = join(tmp, 'all9r.zip'); await dAll.saveAs(zOld);
  const fNew = await addDoc(A, 'new.txt', 'NEW'); assert.match(await flushed(A), /保存済み/);
  const B = await open();                                                                   // B は、new.txt まで知っている
  await A.evaluate(() => { window.__sekou.ctx.site.info.biko = 'A で直した'; window.__sekou.ctx.save(); }); assert.match(await flushed(A), /保存済み/); // B は古くなった
  { const [fc] = await Promise.all([B.waitForEvent('filechooser'), B.click('#side [data-act="open"]')]); await fc.setFiles(zOld); }
  await B.locator('.modal .foot button', { hasText: '読み込む' }).click();
  await B.waitForFunction(() => /ほかのタブで変更/.test(document.getElementById('status').textContent));
  await B.waitForTimeout(300);
  assert.ok(await hasBlob(A, fNew), '保存できなかったのに、ブラウザのファイルを消した');
  assert.ok(!/現場を読み込みました。/.test(await toasts(B)), '保存できていないのに「読み込みました」と出した');
  await B.close();
  ok('全部の現場を開く：ほかのタブで変更されていて保存できないときは、ブラウザのファイルを消さず、「読み込みました」と言わない');

  // 保存：同じ名前のファイルが2つあり、片方だけブラウザから無くなっていても、残っている方は現場ファイルに入る
  await A.reload(); await A.waitForFunction(() => window.__sekou);
  const s1 = await addDoc(A, 'same.txt', 'ONE'); const s2 = await addDoc(A, 'same.txt', 'TWO'); await flushed(A);
  await A.evaluate(id => new Promise((res, rej) => { const rq = indexedDB.open('sekou-shiryo'); rq.onsuccess = () => { const t = rq.result.transaction('files', 'readwrite'); t.objectStore('files').delete(id); t.oncomplete = () => { rq.result.close(); res(); }; t.onerror = rej; }; rq.onerror = rej; }), s1);
  const [dOne] = await Promise.all([A.waitForEvent('download'), A.click('#top [data-act="save"]')]);
  const zOne = join(tmp, 'one9r.zip'); await dOne.saveAs(zOne);
  await A.locator('.modal .foot button', { hasText: '閉じる' }).click(); // 保存のあとの「送信者」のダイアログ
  const one = await unpackAny(readFileSync(zOne));
  assert.ok(one.items[0].files.some(f => f.id === s2), '残っている方のファイルが、現場ファイルに入っていない');
  ok('保存：同じ名前のファイルの片方がブラウザに無くても、残っている方は現場ファイルに入る');

  // 工程表の取り込み：置き換えで作業が 0 件になる表は取り込まない（工程表も、日報の進捗率も、そのまま）
  await addFixture(A);
  await tabTo(A, 'sched'); await A.selectOption('#schedSel', { index: 1 });
  const snap = () => A.evaluate(() => { const c = window.__sekou.ctx; const s = c.site.schedules.find(x => x.id === c.ui.schedId) || c.site.schedules[1]; return JSON.stringify([s.tasks.map(t => t.id), c.site.daily.map(d => d.prog)]); });
  const before0 = await snap();
  const csv0 = join(tmp, 'zero9r.csv'); writeFileSync(csv0, '\ufeff作業内容,開始,終了,備考\n,,,メモだけの行\n,,,もう1行\n');
  { const [fc] = await Promise.all([A.waitForEvent('filechooser'), A.click('#view [data-act="schedImport"]')]); await fc.setFiles(csv0); }
  await A.waitForSelector('.modal');
  assert.match(await A.locator('#impCount').innerText(), /0 件/);
  await A.locator('.modal input[name="impMode"][value="replace"]').check();
  await A.locator('.modal .foot button', { hasText: '取り込む' }).click();
  await A.waitForTimeout(400);
  assert.equal(await snap(), before0);
  assert.match(await toasts(A), /0 件/);
  ok('工程表の取り込み：作業が 0 件になる表で置き換えない（工程表と日報の進捗率は、そのまま）');

  // 保存の表示：タブを切り替えても「保存済み」が消えない（保存されたのか分からなくならない）
  await A.locator('.modal .foot button', { hasText: 'やめる' }).click(); // 0 件の取り込みのダイアログは、開いたまま残っている
  await tabTo(A, 'info'); await A.fill('[aria-label="工事概要"]', '表示の確かめ');
  await A.waitForFunction(() => /保存済み/.test(document.getElementById('status').textContent));
  for (const t of ['sched', 'daily', 'info']) { await tabTo(A, t); assert.match(await A.locator('#status').textContent(), /保存済み/, `${t} タブで保存の表示が消えた`); }
  ok('保存の表示：タブを切り替えても「保存済み」が残る');
  await cR.close();
}

// ── Ver1.10：報告メール ──
if (part(2)) {
  const cM = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', permissions: ['clipboard-read', 'clipboard-write'] });
  const m = await cM.newPage(); m.setDefaultTimeout(6000);
  m.on('pageerror', e => errors.push('v110 pageerror: ' + e.message));
  await m.goto(url); await m.waitForFunction(() => window.__sekou);
  assert.ok(await m.locator('#top [data-act="report"]').isDisabled()); // 現場がないうちは押せない
  await m.evaluate(() => window.__sekou.ctx.addSample());
  const dDate = await m.evaluate(() => window.__sekou.ctx.site.daily[0].date);
  await m.click('#top [data-act="report"]');
  const dl = m.locator('.modal').last();
  assert.equal(await dl.locator('[aria-label="報告の対象日"]').inputValue(), dDate); // いちばん新しい日報の日
  const subj = () => dl.locator('[aria-label="報告の件名"]').inputValue(), body = () => dl.locator('[aria-label="報告の本文"]').inputValue();
  assert.match(await subj(), /^【作業報告】サンプル物流株式会社 第一物流センター　走行レール・車輪・昇降装置交換工事　\d+\/\d+（.）$/);   // 件名に、会社名＋現場名と、工事名称（物件名）
  assert.match(await body(), /\n\n工事名称：走行レール・車輪・昇降装置交換工事\n現場：サンプル物流株式会社 第一物流センター\n\n■ 作業内容\n/);   // 本文の頭に、工事名称（物件名）と現場
  assert.match(await body(), /^関係者各位\n\nお疲れ様です。[\s\S]*■ 作業内容\n[\s\S]*■ 工程の進捗[\s\S]*未完了の TODO[\s\S]*以上、よろしくお願いします。/);
  await dl.locator('[aria-label="報告の向き"]').selectOption('kyaku');
  assert.match(await body(), /^サンプル物流株式会社\n[^\n]* 様\n\nいつもお世話になっております。/);
  assert.ok(!(await body()).includes('TODO'));
  await dl.locator('[aria-label="報告の宛先"]').fill('設備課 佐藤');
  assert.match(await body(), /^サンプル物流株式会社\n設備課 佐藤 様\n/);
  await dl.locator('[aria-label="報告の対象日"]').fill('2030-01-15'); await dl.locator('[aria-label="報告の対象日"]').dispatchEvent('change');
  assert.match(await body(), /2030年01月15日（火）[\s\S]*この日の日報は、まだありません。/);
  // 本文が長い（サンプルの日報）：下書きファイル（.eml）を保存する。開くと、宛先・件名・本文の入ったメールになる
  {
    await dl.locator('[aria-label="報告の対象日"]').fill(dDate); await dl.locator('[aria-label="報告の対象日"]').dispatchEvent('change');
    await dl.locator('[aria-label="報告のメールアドレス"]').fill('sato@example.co.jp');
    const want = { subject: await subj(), body: await body() };
    assert.ok(want.body.length > 300);
    assert.equal(await dl.locator('[aria-label="本文が長いときの開き方"]').inputValue(), 'eml');   // 初めは、下書きファイル
    await m.evaluate(() => { window.__mailto = ''; document.addEventListener('click', e => { const a = e.target.closest?.('a[href^="mailto:"]'); if (a) { window.__mailto = a.getAttribute('href'); e.preventDefault(); } }, true); });
    const [d] = await Promise.all([m.waitForEvent('download'), dl.locator('.foot button', { hasText: 'メールアプリで開く' }).click()]);
    assert.equal(d.suggestedFilename(), `作業報告_${dDate}.eml`);
    const eml = readFileSync(await d.path(), 'utf8');
    const dec = b => Buffer.from(b, 'base64').toString('utf8');
    const [head, text] = eml.split('\r\n\r\n');
    assert.ok(head.startsWith('X-Unsent: 1\r\nTo: sato@example.co.jp\r\nSubject: '));
    assert.equal([...head.matchAll(/=\?UTF-8\?B\?([A-Za-z0-9+\/=]+)\?=/g)].map(x => dec(x[1])).join(''), want.subject);
    assert.equal(dec(text.replace(/\r\n/g, '')), want.body.replace(/\n/g, '\r\n'));
    await m.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some(t => /下書きファイル「作業報告_.*\.eml」を保存しました/.test(t.textContent)));
    assert.equal(await m.evaluate(() => window.__mailto), '');                                    // メールアプリは、二重に開かない
    assert.equal(await m.evaluate(() => navigator.clipboard.readText()), want.body);              // 本文は、コピーもしてある
    // 「宛先と件名だけ開く」に変えると、これまでどおり（本文は貼り付け）。選んだ方は、開き直しても残る
    await dl.locator('[aria-label="本文が長いときの開き方"]').selectOption('paste');
    await dl.locator('.foot button', { hasText: 'メールアプリで開く' }).click();
    await m.waitForFunction(() => window.__mailto);
    assert.equal(await m.evaluate(() => window.__mailto), `mailto:sato@example.co.jp?subject=${encodeURIComponent(want.subject)}`);
    await m.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some(t => /本文は長いので、コピーしてあります/.test(t.textContent)));
    await dl.locator('.foot button', { hasText: '閉じる' }).click();
    await m.click('#top [data-act="report"]');
    assert.equal(await dl.locator('[aria-label="本文が長いときの開き方"]').inputValue(), 'paste');
    await dl.locator('[aria-label="本文が長いときの開き方"]').selectOption('eml');
    await m.evaluate(() => { window.__mailto = ''; });
    ok('報告：本文が長いときは、下書きファイル（.eml）に宛先・件名・本文を入れて渡す（「宛先と件名だけ開く」にも変えられる）');
  }
  await dl.locator('[aria-label="報告の本文"]').fill('手で直した本文');
  // メールアプリで開く：宛先・件名・本文の入った mailto を開く（このテストでは、開く代わりに URL を受け取る）
  await m.evaluate(() => { document.addEventListener('click', e => { const a = e.target.closest?.('a[href^="mailto:"]'); if (a) { window.__mailto = a.getAttribute('href'); e.preventDefault(); } }, true); });
  await dl.locator('[aria-label="報告のメールアドレス"]').fill('sato@example.co.jp');
  await dl.locator('.foot button', { hasText: 'メールアプリで開く' }).click();
  await m.waitForFunction(() => window.__mailto);
  assert.equal(await m.evaluate(() => window.__mailto), `mailto:sato@example.co.jp?subject=${encodeURIComponent(await subj())}&body=${encodeURIComponent('手で直した本文')}`);
  await m.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some(t => /メールアプリを開きました。内容を確かめてから/.test(t.textContent)));
  assert.equal(await m.locator('.modal').count(), 1); // 画面は閉じない（続けてコピーもできる）
  await dl.locator('.foot button', { hasText: '本文をコピー' }).click();
  await m.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some(t => /本文をコピーしました/.test(t.textContent)));
  assert.equal(await m.evaluate(() => navigator.clipboard.readText()), '手で直した本文'); // 手で直した文が、そのままコピーされる
  await dl.locator('.foot button', { hasText: '件名をコピー' }).click();
  await m.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some(t => /件名をコピーしました/.test(t.textContent)));
  assert.match(await m.evaluate(() => navigator.clipboard.readText()), /^【作業報告】/);
  assert.equal(await m.locator('.modal').count(), 1); // コピーしても、閉じない
  if (out) await m.screenshot({ path: join(out, 'v110_report.png') });
  await dl.locator('.foot button', { hasText: '閉じる' }).click();
  assert.equal(await m.locator('.modal').count(), 0);
  ok('報告：上の「報告」で、その日の日報・工程の進捗から報告メールの件名と本文が出る（社内向け・客先向け、宛先、対象日、コピー）');
  await cM.close();
}

// ── Ver1.11：保存のあとに送信者を入れて、メール本文を作る ──
if (part(2)) {
  const cS = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const q = await cS.newPage(); q.setDefaultTimeout(6000);
  q.on('pageerror', e => errors.push('v111 pageerror: ' + e.message));
  await q.goto(url); await q.waitForFunction(() => window.__sekou);
  await q.evaluate(() => window.__sekou.ctx.addSample());
  const md = () => q.locator('.modal').last();
  const saveNow = async () => { const [d] = await Promise.all([q.waitForEvent('download'), q.click('#top [data-act="save"]')]); return d.suggestedFilename(); };
  // 保存 → 送信者（初めは、現場情報の当社担当）→ メール本文
  const zname = await saveNow();
  assert.match(zname, /\.zip$/);
  assert.equal(await md().locator('[role="dialog"]').getAttribute('aria-label'), '送信者');
  assert.equal(await md().locator('input[aria-label="送信者"]').inputValue(), '施工 花子');
  await md().locator('input[aria-label="送信者"]').fill('送信 太郎');
  await md().locator('.foot button', { hasText: 'メール本文を作る' }).click();
  await q.waitForSelector('[aria-label="報告の本文"]');
  assert.equal(await q.locator('.modal').count(), 1); // 送信者のダイアログは閉じて、報告メールだけが出ている
  const body = () => q.locator('[aria-label="報告の本文"]').inputValue();
  assert.match(await body(), /お疲れ様です。株式会社APT 送信 太郎です。[\s\S]*-- \n株式会社APT\n送信 太郎$/);
  assert.equal(await q.locator('[aria-label="報告の送信者"]').inputValue(), '送信 太郎');
  await q.locator('[aria-label="報告の送信者"]').fill('送信 次郎');
  assert.match(await body(), /株式会社APT 送信 次郎です。/); // 報告メールの画面でも直せる
  await md().locator('.foot button', { hasText: '閉じる' }).click();
  // 入れた送信者は覚えている（次の保存・「報告」・読み直したあと）。現場情報の当社担当は変えない
  await q.click('#top [data-act="report"]');
  assert.equal(await q.locator('[aria-label="報告の送信者"]').inputValue(), '送信 次郎');
  await md().locator('.foot button', { hasText: '閉じる' }).click();
  await q.evaluate(() => window.__sekou.flush());
  await q.reload(); await q.waitForFunction(() => window.__sekou);
  assert.equal(await q.evaluate(() => window.__sekou.ctx.site.info.tanto), '施工 花子');
  await saveNow();
  assert.equal(await md().locator('input[aria-label="送信者"]').inputValue(), '送信 次郎');
  if (out) await q.screenshot({ path: join(out, 'v111_sender.png') });
  // メールを作らないときは、閉じるだけ
  await md().locator('.foot button', { hasText: '閉じる' }).click();
  assert.equal(await q.locator('.modal').count(), 0);
  // 送信者を空にして作ると、現場情報の当社担当になる
  await saveNow();
  await md().locator('input[aria-label="送信者"]').fill('');
  await md().locator('.foot button', { hasText: 'メール本文を作る' }).click();
  await q.waitForSelector('[aria-label="報告の本文"]');
  assert.match(await body(), /株式会社APT 施工 花子です。/);
  ok('保存のあと：送信者を入れて、メール本文を作れる（送信者は覚えている。作らないときは閉じるだけ）');
  await cS.close();
}

// ── Ver1.15：日報の写真、作業指示書・KYシート（様式の並び）、「保存」で資料の Excel・PDF ──
if (part(3)) {
  const JSZip = createRequire(import.meta.url)('jszip'), ExcelJS = createRequire(import.meta.url)('exceljs');
  const cV = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: out ? 2 : 1, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const v = await cV.newPage();
  v.setDefaultTimeout(8000);
  v.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  v.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await v.goto(url); await v.waitForFunction(() => window.__sekou);
  await v.evaluate(() => window.__sekou.ctx.addSample());
  const vd = () => v.locator('.modal').last();
  const vs = () => v.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site)));
  const dl = async click => { const [d] = await Promise.all([v.waitForEvent('download', { timeout: 60000 }), click()]); const f = join(tmp, 'v115_' + d.suggestedFilename()); await d.saveAs(f); return f; };

  // 写真：絵を2枚作って入れる（大きい絵は、長い辺 1600px に小さくなる）
  await tabTo(v, 'daily');
  const png = async (color, w, h) => Buffer.from(await v.evaluate(async ([color, w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(w / 4, h / 4, w / 2, h / 2);
    const b = await new Promise(r => c.toBlob(r, 'image/png')); return [...new Uint8Array(await b.arrayBuffer())];
  }, [color, w, h]));
  const f1 = join(tmp, 'IMG_0001.png'), f2 = join(tmp, 'IMG_0002.png'), bad = join(tmp, 'memo.png');
  writeFileSync(f1, await png('#2f6f9f', 3200, 2400)); writeFileSync(f2, await png('#7a5a2a', 900, 1200)); writeFileSync(bad, 'これは画像ではありません');
  assert.match(await v.locator('#dailyPhotos').innerText(), /まだ写真はありません/);
  await v.locator('#dailyPhotos input[type=file]').setInputFiles([f1, f2]);
  await v.waitForSelector('#dailyPhotos figure:nth-child(2) img');
  let site5 = await vs();
  assert.deepEqual(site5.daily[0].photos.map(x => [x.name, x.w, x.h]), [['IMG_0001.jpg', 1600, 1200], ['IMG_0002.jpg', 900, 1200]]);
  await v.fill('[aria-label="写真1 の説明"]', 'レール搬入の状況');
  await v.fill('[aria-label="写真2 の説明"]', '従動側盤 解線後');
  assert.match(await v.locator('#dailyPhotos').innerText(), /2 ／ 4 枚/);
  // 画像でないファイルは、わかる文で断る（入らない）
  await v.locator('#dailyPhotos input[type=file]').setInputFiles([bad]);
  await v.waitForFunction(() => /画像として読めません/.test(document.querySelector('#toasts')?.textContent || ''));
  assert.equal((await vs()).daily[0].photos.length, 2);
  // 4枚まで。入りきらない分は入れずに知らせる
  await v.locator('#dailyPhotos input[type=file]').setInputFiles([f2, f2, f2]);
  await v.waitForFunction(() => /写真は 4 枚までです。1 枚は入れていません/.test(document.querySelector('#toasts')?.textContent || ''));
  assert.equal((await vs()).daily[0].photos.length, 4);
  assert.ok(await v.locator('#dailyPhotos [data-act="photoAdd"]').isDisabled());
  // 外す：一覧から消え、ブラウザの中のファイルも消える（「元に戻す」で使うものは、1日の待ちに入る）
  const gone = (await vs()).daily[0].photos[3].id;
  await v.locator('#dailyPhotos [data-act="photoDel"]').nth(3).click();
  await v.locator('#dailyPhotos [data-act="photoDel"]').nth(2).click();
  await v.waitForFunction(() => window.__sekou.ctx.site.daily[0].photos.length === 2);
  await until(() => v.evaluate(DROPPED, [gone]));
  if (out) await v.screenshot({ path: join(out, 'v115_photos.png'), fullPage: true });
  // 日報（印刷・PDF）：最後に2枚ならぶ。説明も出る
  await v.click('#view [data-act="dailyPrint"]');
  await v.waitForSelector('.modal .paper .ph img');
  assert.equal(await vd().locator('.paper .ph figure img').count(), 2);
  assert.deepEqual(await vd().locator('.paper .ph figcaption').allInnerTexts(), ['レール搬入の状況', '従動側盤 解線後']);
  assert.ok(await vd().locator('.paper .ph img').first().evaluate(i => i.complete && i.naturalWidth === 1600 && /^data:image\/jpeg/.test(i.src)));
  // 押印欄の「作成」に、作成者の印（当社担当の姓）。「ご確認」は空欄
  assert.deepEqual(await vd().locator('.paper .gf-stamp tr:nth-child(2) td').evaluateAll(tds => tds.map(td => td.querySelector('svg.seal')?.getAttribute('aria-label') || '')), ['', '印：施工']);
  assert.ok(await vd().locator('.paper .gf-stamp svg.seal').evaluate(e => { const r = e.getBoundingClientRect(), c = e.parentElement.getBoundingClientRect(); return r.width > 30 && Math.abs(r.width - r.height) < 1 && r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom && getComputedStyle(e.querySelector('circle')).stroke === 'rgb(210, 48, 44)'; }));
  assert.equal(await vd().locator('.paper table.prog tbody tr.done').count(), 2);        // サンプル：完了 2 件（緑の字）
  assert.equal(await vd().locator('.paper table.prog tbody tr:not(.tot)').count(), 11);  // 全部の作業
  if (out) await vd().locator('.paper').screenshot({ path: join(out, 'v115_daily_print.png') });
  await vd().locator('.head .x').click();
  // 日報（Excel）：写真が入る
  const dx = await dl(() => v.click('#view [data-act="dailyXlsx"]'));
  assert.equal(Object.keys((await JSZip.loadAsync(readFileSync(dx))).files).filter(f => /^xl\/media\/image\d+\.jpeg$/.test(f)).length, 2);
  ok('日報の写真：入れる（小さくする）・説明・4枚まで・外す。日報（印刷・PDF・Excel）の最後に2枚ならぶ');

  // 作業指示書・KYシート：様式の並びで、A4 横
  await tabTo(v, 'shiryo');
  const row = t => v.locator('#view table.docs tbody tr', { hasText: t }).first();
  await row('作業指示書').locator('[data-act="docPrint"]').click();
  assert.ok(await vd().locator('.paper').evaluate(e => e.classList.contains('land')));
  assert.match(await vd().locator('.paper').innerText(), /【\s*作\s*業\s*指\s*示\s*書\s*】[\s\S]*現場名[\s\S]*作業名[\s\S]*作業日[\s\S]*作成日[\s\S]*現場責任者[\s\S]*作 成 者[\s\S]*作\s*業\s*時\s*間[\s\S]*9：00 ～ 10：00[\s\S]*現場 太郎[\s\S]*5\s*名/);
  const [fm, fst] = await vd().locator('.paper .fs').evaluate(e => ['.fs-meta', '.fs-stamp'].map(q => { const r = e.querySelector(q).getBoundingClientRect(); return [r.top, r.bottom]; }));
  assert.ok(Math.abs(fm[0] - fst[0]) < 1 && Math.abs(fm[1] - fst[1]) < 1, `項目 ${fm} 押印欄 ${fst}`);     // 左の項目と押印欄は、上も下も同じ高さ
  assert.deepEqual(await vd().locator('.paper .fs-stamp tr:nth-child(2) td').evaluateAll(tds => tds.map(td => td.querySelector('svg.seal')?.getAttribute('aria-label') || '')), ['', '印：施工']);
  if (out) await vd().locator('.paper').screenshot({ path: join(out, 'v115_shiji.png') });
  await vd().locator('.head .x').click();
  await row('KYシート').locator('[data-act="docPrint"]').click();
  assert.ok(await vd().locator('.paper').evaluate(e => e.classList.contains('land')));
  const kyText = await vd().locator('.paper').innerText();
  assert.match(kyText, /Ｋ Ｙ （危険予知）シート[\s\S]*労災番号[\s\S]*ヒヤリハット確認[\s\S]*１Ｒ[\s\S]*３Ｒ[\s\S]*２Ｒ[\s\S]*４Ｒ[\s\S]*ワンポイント[\s\S]*足元ヨシ[\s\S]*作業者名[\s\S]*体調状況[\s\S]*各KY開始/);
  // 作業者名・体調状況：直筆の欄。名前も丸も出ない
  assert.deepEqual(await vd().locator('.paper .ky-b td.w').allInnerTexts().then(a => [...new Set(a.map(x => x.trim()))]), ['']);
  assert.equal(await vd().locator('.paper .ky-b .on').count(), 0);
  // 左右の段がそろう：左の行の下端と、右の行の下端が同じ。左右の境目は、どの表も同じ位置
  const kyRect = t => vd().locator('.paper .ky').evaluate((e, t) => { const c = [...e.querySelectorAll('th, td')].find(x => x.textContent.trim().startsWith(t)).getBoundingClientRect(); return [c.left, c.top, c.bottom].map(Math.round); }, t);
  const [k1, k2, k3, k4, k5, k6, k7] = [await kyRect('客先名'), await kyRect('確認'), await kyRect('レール搬入'), await kyRect('ヒヤリハット確認'), await kyRect('３Ｒ'), await kyRect('高 所 作 業 者'), await kyRect('作業者名')];
  assert.deepEqual(k1.slice(1), k2.slice(1)); assert.deepEqual(k3.slice(1), k4.slice(1)); assert.equal(k6[1], k7[1]);
  assert.ok(Math.abs(k4[0] - k5[0]) <= 1 && Math.abs(k4[0] - k7[0]) <= 1, `${k4} ${k5} ${k7}`);
  assert.deepEqual(await vd().locator('.paper .ky-t1 td.st').evaluateAll(tds => tds.map(td => td.querySelector('svg.seal')?.getAttribute('aria-label') || '')), ['', '', '印：現場']); // 押印欄の右端に、作成者の印（サンプルの KYシートは、現場 太郎が作成）
  // A4 横の1枚に収まる高さ（余白をのぞいて 190mm）
  assert.ok(await vd().locator('.paper .ky').evaluate(e => e.getBoundingClientRect().height * 25.4 / 96) <= 190);
  if (out) await vd().locator('.paper').screenshot({ path: join(out, 'v115_ky.png') });
  await vd().locator('.head .x').click();
  // 編集画面：作業者名の表は出ない。ヒヤリハットは選ぶ欄
  await row('KYシート').locator('[data-act="docEdit"]').click();
  await v.waitForSelector('.docedit');
  assert.ok(!(await vd().locator('.docedit').innerText()).includes('作業者名'));
  assert.equal(await vd().locator('.docedit [aria-label="ヒヤリハット確認"]').evaluate(e => e.tagName), 'SELECT');
  await vd().locator('.docedit [aria-label="労災番号"]').fill('00-0-00-000000-000');
  const kx = await dl(() => vd().locator('.foot button', { hasText: 'Excel' }).click());
  const kRows = (await readWorkbook(readFileSync(kx)))[0].rows.map(r => r.join('|')).join('\n');
  assert.ok(kRows.includes('労災番号：00-0-00-000000-000') && kRows.includes('Ｋ Ｙ （危険予知）シート'));
  await vd().locator('.foot button', { hasText: '閉じる' }).click();
  const sx = await dl(() => tap(null, row('作業指示書').locator('[data-act="docXlsx"]')));
  assert.ok((await readWorkbook(readFileSync(sx)))[0].rows.map(r => r.join('|')).join('\n').includes('【　作　業　指　示　書　】'));
  const pngs = async f => { const zz = await JSZip.loadAsync(readFileSync(f)); const ks = Object.keys(zz.files).filter(k => /^xl\/media\/image\d+\.png$/.test(k)); return Promise.all(ks.map(async k => (await zz.files[k].async('nodebuffer')).subarray(0, 8).toString('hex'))); };
  assert.deepEqual(await pngs(sx), ['89504e470d0a1a0a']);                                  // 作業指示書の Excel に、作成者の印（PNG）
  assert.equal((await pngs(kx)).length, 1);                                                // KYシートの Excel にも、押印欄の右端に
  await tabTo(v, 'sched');
  const gx = await dl(() => v.click('#view [data-act="schedXlsx"]'));
  assert.equal((await pngs(gx)).length, 1);                                                // 施工管理工程表の Excel の「作成」にも
  await tabTo(v, 'shiryo');
  ok('作業指示書・KYシート：様式の並びで A4 横。KYシートの作業者名・体調状況は空欄（直筆）。Excel も様式の並び。作成者の印が押印欄の右端に入る');

  // 保存：現場ファイル（zip）の「資料」フォルダに、作った資料の Excel と PDF が入る
  await v.evaluate(() => window.__sekou.flush());
  const zp = await dl(() => v.click('#top [data-act="save"]'));
  await v.waitForFunction(() => /資料の Excel・PDF 20 件/.test(document.querySelector('#toasts')?.textContent || ''));
  assert.equal(await vd().locator('[role="dialog"]').getAttribute('aria-label'), '送信者'); // 進み具合の画面は閉じて、送信者の画面が出ている
  await vd().locator('.foot button', { hasText: '閉じる' }).click();
  const z = await JSZip.loadAsync(readFileSync(zp));
  const names = Object.keys(z.files).filter(f => !z.files[f].dir);
  const docs = names.filter(f => f.startsWith('資料/')).sort();
  assert.equal(docs.length, 20);
  if (out) { const n = {}; for (const f of docs) { const base = f.replace(/\.(xlsx|pdf)$/, ''); n[base] ??= String(Object.keys(n).length + 1).padStart(2, '0'); writeFileSync(join(out, `zip${n[base]}.${f.split('.').pop()}`), await z.files[f].async('nodebuffer')); } }   // 見比べ用（Excel と PDF）
  for (const base of ['01_現場情報/現場情報', '02_工程表/工程表', '02_工程表/工程表（時間刻み）', '03_日報/日報_2026-12-26', '04_月報/工事月報_2026年12月', '05_TODO/課題管理表（TODO）', '06_台帳/施工資料台帳'])
    for (const ext of ['xlsx', 'pdf']) assert.ok(docs.includes(`資料/${base}.${ext}`), `${base}.${ext}`);
  assert.equal(docs.filter(f => f.startsWith('資料/07_施工資料/')).length, 6);
  const pages = {};
  for (const f of docs.filter(x => x.endsWith('.pdf'))) {
    const b = await z.files[f].async('nodebuffer'), t = b.toString('latin1');
    assert.ok(t.startsWith('%PDF-1.4') && t.trimEnd().endsWith('%%EOF'), f);
    assert.ok(b.length > 20000, `${f} ${b.length}`);                                       // 中身（絵）が入っている
    pages[f.split('/').pop()] = [(t.match(/\/Type \/Page /g) || []).length, /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(t).slice(1, 3).map(Number)];
  }
  // 罫線：絵の中ではなく、絵の上に「塗りの長方形」で描く（どの倍率で見ても、どの線も同じ太さ）
  const lineStats = {};
  for (const f of docs.filter(x => x.endsWith('.pdf'))) {
    const ops = pdfOps(await z.files[f].async('nodebuffer'));
    const rects = [...ops.matchAll(/^([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re f$/gm)].map(m => m.slice(1, 5).map(Number));
    const long = rects.filter(r => Math.max(r[2], r[3]) > 20), thick = [...new Set(long.map(r => Math.min(r[2], r[3])))].sort((a, b) => a - b);
    assert.ok(long.length >= 5, `${f} 罫線 ${long.length}`);
    assert.ok(thick.every(t => t >= 0.4 && t <= 3.2), `${f} ${thick}`);
    assert.equal((ops.match(/ cm \/Im0 Do Q/g) || []).length, pages[f.split('/').pop()][0], f);      // 絵は、ページごとに1枚
    lineStats[f.split('/').pop()] = { n: long.length, thick };
  }
  assert.deepEqual(lineStats['日報_2026-12-26.pdf'].thick, [0.75]);                            // 1px の罫線 = 0.75pt。全部同じ太さ
  assert.deepEqual(lineStats['課題管理表（TODO）.pdf'].thick, [0.75]);
  assert.deepEqual(lineStats[Object.keys(lineStats).find(k => k.startsWith('KY-001'))].thick, [0.75, 1.5]);   // KYシート：細い線と、行動目標の太い線
  assert.deepEqual(pages['日報_2026-12-26.pdf'], [1, [595.28, 841.89]]);                     // A4 縦・1ページ（写真つき）
  assert.deepEqual(pages['工程表.pdf'], [1, [1190.55, 841.89]]);                            // A3 横・1ページ（印刷と同じ）
  assert.deepEqual(pages['工程表（時間刻み）.pdf'][1], [841.89, 595.28]);
  assert.deepEqual(pages[Object.keys(pages).find(k => k.startsWith('KY-001'))], [1, [841.89, 595.28]]);   // A4 横・1ページ
  assert.equal(pages[Object.keys(pages).find(k => k.startsWith('要-001'))][0], 2);            // 長い資料は、続きのページへ
  for (const f of docs.filter(x => x.endsWith('.xlsx'))) assert.ok((await readWorkbook(await z.files[f].async('nodebuffer'))).length >= 1, f);
  // 印：保存の Excel でも、押印欄のある資料には、作成者の印が入る（工程表〔1日刻み・時間刻み〕・作業指示書・KYシート・日報〔日報と現場用日報の2枚〕・月報・型から作った文書）
  for (const f of docs.filter(x => x.endsWith('.xlsx'))) {
    const n = Object.keys((await JSZip.loadAsync(await z.files[f].async('nodebuffer'))).files).filter(k => /^xl\/media\/image\d+\.png$/.test(k)).length;
    assert.equal(n, /03_日報/.test(f) ? 2 : /02_工程表|04_月報|07_施工資料/.test(f) ? 1 : 0, f);
  }
  // Ver1.25：Excel は、印刷・PDF と同じ見た目（題の帯・項目・押印欄・欄の並び）。A4・97%・目盛線なし。改ページは PDF と同じ位置
  {
    const load = async f => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await z.files[docs.find(x => x.includes(f) && x.endsWith('.xlsx'))].async('nodebuffer')); return wb; };
    const cellsOf = ws => { const m = new Map(); ws.eachRow(row => row.eachCell(c => { const k = c.value == null ? null : typeof c.value === 'string' ? c.value : (c.value.richText || []).map(u => u.text).join(''); if (c.master === c && k != null && !m.has(k)) m.set(k, c); })); return m; }; // 同じ文字は、上にある方
    const colX2 = ws => { let x = 0; for (let c = 1; c <= ws.columnCount; c++) x += ws.getColumn(c).width * 7; return x; };
    const dw = await load('03_日報/');
    assert.deepEqual(dw.worksheets.map(w => w.name), ['日報', '現場用日報']);
    const d1 = dw.worksheets[0], dc = cellsOf(d1);
    assert.deepEqual([d1.pageSetup.orientation, d1.pageSetup.scale, d1.pageSetup.paperSize, d1.views[0].showGridLines], ['portrait', 97, 9, false]);
    for (const k of ['日報', '発行日', '天気', '顧客', '作成', 'ご確認', '本日の人員', '本日の作業内容', '工程の進捗', '次回作業', '課題等', '写真']) assert.ok(dc.has(k), `日報の Excel に「${k}」`);
    assert.ok(!['FF1F3864', 'FF44546A'].includes(dc.get('日報').fill?.fgColor?.argb)); assert.equal(dc.get('日報').font.bold, true); assert.equal(dc.get('日報').alignment.horizontal, 'center');   // 題は、帯なし・中央の太字（Ver1.30）
    assert.equal(dc.get('本日の人員').fill.fgColor.argb, 'FFE7E6E6'); assert.ok(!dc.get('本日の人員').font.bold); assert.equal(dc.get('本日の人員').alignment.horizontal, 'distributed');
    assert.equal(dc.get('発行日').border.top.style, 'thin');
    // 押印欄：「ご確認」「作成」の見出しの下が空欄。印は、「作成」の欄の下に置く
    let st = null; d1.eachRow(r => r.eachCell(c => { if (c.master === c && c.value === '作成' && (!st || c.col > st.col)) st = c; }));   // 左の項目「作成」（名前）ではなく、右の押印欄の「作成」
    const im = d1.getImages().map(i => i.range).filter(r => r.ext.width === r.ext.height);
    assert.equal(im.length, 1);
    const colX = n => { let x = 0; for (let c = 1; c <= n; c++) x += d1.getColumn(c).width * 7; return x; }, rowY = n => { let y = 0; for (let r = 1; r <= n; r++) y += d1.getRow(r).height / 0.75; return y; };
    const sx = colX(im[0].tl.nativeCol) + im[0].tl.nativeColOff / 9525, sy = rowY(im[0].tl.nativeRow) + im[0].tl.nativeRowOff / 9525;
    const stR = d1.model.merges.map(m => /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(m)).find(m => m && `${m[1]}${m[2]}` === st.address);
    const c1 = st.col, c2 = stR ? d1.getColumn(stR[3]).number : st.col, r2 = stR ? +stR[4] : st.row;
    assert.ok(sx >= colX(c1 - 1) - 1 && sx + im[0].ext.width <= colX(c2) + 1, `印の横の位置 ${sx} ${colX(c1 - 1)}〜${colX(c2)}`);
    assert.ok(sy >= rowY(r2) - 1 && sy < rowY(r2) + 40, `印の縦の位置 ${sy} ${rowY(r2)}`);
    assert.ok(im[0].ext.width > 40 && im[0].ext.width < 50);                                 // 12.5mm
    assert.equal(d1.getImages().length, 3);                                                  // 印 ＋ 写真2枚
    assert.equal(dc.get('レール搬入').font.color.argb, 'FF2E7D32');                             // 完了した作業は緑の字
    const mixed = [...dc.keys()].find(k => /^全体の進捗/.test(k));
    assert.match(mixed, /^全体の進捗　予定 \d+%　実績 \d+%　完了 \d+件／\d+件$/);               // 画面向けの注記（※ …緑の字）は、紙に出さない
    // 帳票の幅は 190mm（718px）、高さは PDF の1ページに入る
    assert.ok(Math.abs(colX(d1.columnCount) - 718) < 2, `幅 ${colX(d1.columnCount)}`);
    assert.ok(rowY(d1.rowCount) < 1047 && (d1.rowBreaks || []).length === 0);
    // Ver1.28：あとから直しやすい（細い列・行を作らない。文は1つのセル。数は数）
    const cut = ws => [ws.columns.length, ws.rowCount];
    assert.ok(cut(d1)[0] <= 13 && cut(d1)[1] <= 34, `日報の列・行 ${cut(d1)}`);
    assert.ok([...dc.values()].some(c => typeof c.value === 'string' && c.value.split('\n').length >= 3 && c.alignment.wrapText), '本日の作業内容が、1つのセル');
    let nums = 0; d1.eachRow(r => r.eachCell(c => { if (c.master === c && typeof c.value === 'number') nums++; })); assert.ok(nums >= 10, `数のセル ${nums}`);
    const d2c = cellsOf(dw.worksheets[1]);
    for (const k of ['現場用日報', '承認', '担当', '会社', '氏名']) assert.ok(d2c.has(k), `現場用日報の Excel に「${k}」`);
    const mw = await load('04_月報/'), mc = cellsOf(mw.worksheets[0]);
    for (const k of ['工事月報', '承認', '確認', '作成', '集計', '作業者別', '日ごとの作業']) assert.ok(mc.has(k), `月報の Excel に「${k}」`);
    assert.equal(mw.worksheets[0].pageSetup.orientation, 'portrait');
    const yw = await load('要-001'), ys = yw.worksheets[0];
    const yx = await (await JSZip.loadAsync(await z.files[docs.find(x => x.includes('要-001') && x.endsWith('.xlsx'))].async('nodebuffer'))).file('xl/worksheets/sheet1.xml').async('string');
    assert.match(yx, /<rowBreaks count="1" manualBreakCount="1">/);                           // PDF と同じ2ページ（同じ位置で改ページ）
    assert.match(yx, /<printOptions[^>]*horizontalCentered="1"/); assert.match(yx, /<pageSetup[^>]*scale="97"/);
    assert.ok(cellsOf(ys).has('承認') && [...cellsOf(ys).keys()].some(k => /^\u2007?1日目　2026年12月26日（土）/.test(k)));
    // 工程表（時間刻み）：題の帯・押印欄と印・棒（塗り）・入場人数の表。A4 横。2枚目に取り込み用の表
    const hw = await load('工程表（時間刻み）'), h1 = hw.worksheets[0], hc = cellsOf(h1);
    assert.deepEqual(hw.worksheets.map(w => w.name), ['工程表', '取り込み用']);
    assert.deepEqual([h1.pageSetup.orientation, h1.pageSetup.scale, h1.views[0].showGridLines], ['landscape', 97, false]);
    for (const k of ['御客様名称', '工事期間', '承認', '確認', '作成', '作業内容', '開始', '終了', '備考欄', '入場人数', '車両台数']) assert.ok(hc.has(k), `工程表（時間刻み）の Excel に「${k}」`);
    assert.ok([...hc.keys()].some(k => /^入場人数・/.test(k)));                               // 2行に折り返す項目名は、1行ごとのセル
    assert.ok([...hc.keys()].filter(k => /^工程表/.test(k)).every(k => hc.get(k).fill?.fgColor?.argb !== 'FF1F3864'));   // 時間刻みの題も、帯なし
    let bars = 0; h1.eachRow(row => row.eachCell({ includeEmpty: true }, c => { if (c.fill?.fgColor?.argb === 'FF5B9BD5') bars++; }));
    assert.ok(bars > 20, `棒のセル ${bars}`);
    assert.ok(Math.abs(colX2(h1) - 1047) < 3, `幅 ${colX2(h1)}`);                             // 277mm
    const iw = await load('01_現場情報/'), tw = await load('05_TODO/'), lw = await load('06_台帳/');
    assert.deepEqual(iw.worksheets.map(w => w.name), ['現場情報', '取り込み用']);              // 2枚目：出した Excel を読み戻すための表
    assert.deepEqual(tw.worksheets.map(w => w.name), ['課題管理表', '取り込み用']);
    assert.deepEqual([tw.worksheets[0].pageSetup.orientation, lw.worksheets[0].pageSetup.orientation, lw.worksheets.length], ['landscape', 'landscape', 1]);
    assert.equal(cellsOf(tw.worksheets[0]).get('No.').fill.fgColor.argb, 'FFE7E6E6');         // 一覧の見出しは、薄い灰
    ok('Excel：現場情報・日報・月報・TODO・台帳・型から作った文書は、印刷・PDF と同じ見た目（押印欄・作成者の印・写真・色・罫線・改ページ）');
  }
  // 写真は files に入り、開くと戻る。資料フォルダは読まない
  const un5 = await unpackSite(readFileSync(zp));
  assert.equal(un5.files.length, 2);
  assert.deepEqual(un5.files.map(f => f.id).sort(), (await vs()).daily[0].photos.map(x => x.id).sort());
  if (out) { for (const f of docs.filter(x => /日報_|KY-001|指-001/.test(x) && x.endsWith('.pdf'))) writeFileSync(join(out, 'v115_' + f.split('/').pop()), await z.files[f].async('nodebuffer')); }
  // 別のブラウザで開く：写真つきの日報がそのまま出る
  const cW = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const w = await cW.newPage(); w.setDefaultTimeout(8000);
  w.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await w.goto(url); await w.waitForFunction(() => window.__sekou);
  const [fc] = await Promise.all([w.waitForEvent('filechooser'), w.click('#side [data-act="open"]')]);
  await fc.setFiles(zp);
  await w.waitForFunction(() => window.__sekou.ctx.site?.daily?.[0]?.photos?.length === 2);
  await tabTo(w, 'daily');
  await w.waitForSelector('#dailyPhotos figure:nth-child(2) img');
  assert.ok(await w.locator('#dailyPhotos figure img').first().evaluate(async i => { await i.decode(); return i.naturalWidth === 1600; }));
  await cW.close();
  ok('保存：zip の「資料」フォルダに、作った資料の Excel と PDF（20 件）。写真は files に入り、開くと戻る');

  // ── 折り返し：欄が混み合っても、日付・時刻・数量・番号を、行の途中で切らない ──
  await v.evaluate(() => {
    const st = window.__sekou.ctx.site, long = '搬入ルートの養生と立入禁止の区画を先に済ませる。フォークリフトの貸出しは12/21（月）9:00〜10:30、作業員5名（第2版 E26-999）で対応する。';
    for (const t of st.todos) { t.content += long; t.joukyo = long; t.memo = '2026年12月26日（土）に再確認 ABC-1234'; }
    st.daily[0].work += '\n・' + long + long; st.daily[0].next = '12/27（日）\n・' + long; st.daily[0].issues = long;
  });
  // 語（日付・時刻・数＋単位・番号・英数字）が、2行にまたがっていないか。またがっている語を返す
  const broken = () => vd().locator('.paper').evaluate(root => {
    const TOK = /[0-9A-Za-z][0-9A-Za-z\/\-.:%,]*(?:[年月日時分名人台本回件版]|（[月火水木金土日]）)*|第[0-9]+版/g, bad = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (n.parentElement.closest('svg')) continue;
      for (const m of n.nodeValue.matchAll(TOK)) {
        if (m[0].length < 2) continue;
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        if (new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top))).size > 1) bad.push(m[0]);
      }
    }
    for (const e of root.querySelectorAll('nobr')) if (new Set([...e.getClientRects()].map(x => Math.round(x.top))).size > 1 || e.getBoundingClientRect().height > 22) bad.push('囲み:' + e.textContent);
    const pr = root.getBoundingClientRect();
    for (const t of root.querySelectorAll('table')) if (t.getBoundingClientRect().right > pr.right + 1) bad.push('表が紙の幅をはみ出す:' + t.className);
    return bad;
  });
  await tabTo(v, 'todo');
  await v.click('#view [data-act="todoPrint"]');
  await vd().locator('.paper nobr').first().waitFor();
  assert.deepEqual(await broken(), []);
  assert.notEqual(await vd().locator('.paper td').first().evaluate(e => getComputedStyle(e).wordBreak), 'break-all');   // どこでも折り返す決まりは使わない（文節で折り返す）
  assert.ok(await vd().locator('.paper nobr').evaluateAll(es => es.some(e => e.textContent === '12/21（月）') && es.some(e => e.textContent === '9:00〜10:30、') && es.some(e => e.textContent === '5名') && es.some(e => e.textContent === 'E26-999）')));   // 前後の括弧・句読点ごと
  assert.ok((await vd().locator('.paper').innerText()).includes('フォークリフトの貸出しは12/21（月）9:00〜10:30、作業員5名（第2版 E26-999）で対応する。'));   // 文字は変えない
  if (out) await vd().locator('.paper').screenshot({ path: join(out, 'v119_todo.png') });
  await vd().locator('button', { hasText: '閉じる' }).click();
  await tabTo(v, 'daily');
  await v.click('#view [data-act="dailyPrint"]');
  await vd().locator('.paper nobr').first().waitFor();
  assert.deepEqual(await broken(), []);
  if (out) await vd().locator('.paper').screenshot({ path: join(out, 'v119_daily.png') });
  await vd().locator('button', { hasText: '閉じる' }).click();
  ok('折り返し：欄が混み合っても、日付・時刻・数量・番号は行の途中で切れない（まとまりごと次の行へ）。表は紙の幅に収まる');
  await cV.close();
}

// ── Ver1.23：作業報告書（社内の統一フォーマット。型から作る → 書く → 写真 → 印刷・PDF／Excel／保存）──
if (part(4)) {
  const JSZip = createRequire(import.meta.url)('jszip');
  const cW = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: out ? 2 : 1, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const w = await cW.newPage();
  w.setDefaultTimeout(8000);
  w.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  w.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await w.goto(url); await w.waitForFunction(() => window.__sekou);
  await w.evaluate(() => window.__sekou.ctx.addSample());
  const wd = () => w.locator('.modal').last();
  const ws = () => w.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site)));
  const dlw = async click => { const [d] = await Promise.all([w.waitForEvent('download', { timeout: 90000 }), click()]); const f = join(tmp, 'v123_' + d.suggestedFilename()); await d.saveAs(f); return { path: f, name: d.suggestedFilename() }; };
  const fld = label => wd().locator(`.docedit [aria-label^="${label}"]`).first();

  // 型から作る：一覧に「作業報告書」がある。現場情報から、顧客・設備が下書きに入る
  await tabTo(w, 'shiryo');
  await w.click('#view [data-act="docTpl"]');
  assert.match(await wd().locator('select').first().innerText(), /KYシート[\s\S]*作業報告書[\s\S]*作業完了報告書/);
  await wd().locator('select').first().selectOption('houkoku');
  await wd().locator('[aria-label^="様式"]').selectOption('jikan');                       // 時刻・作業時間を出す様式（工事の様式は Ver1.65 の確認で見る）
  assert.match(await wd().locator('#hkKind').innerText(), /予定した工事・部品交換・調整[\s\S]*トラブル報告書[\s\S]*点検報告書/);   // 報告書の種類のちがい（最初に種類を決める）
  await wd().locator('input[type=date]').fill('2026-12-22');
  await wd().locator('.foot button', { hasText: '作る' }).click();
  await w.waitForSelector('.docedit');
  let doc = (await ws()).docs.at(-1);
  assert.equal(doc.tpl, 'houkoku'); assert.equal(doc.type, '作業報告書'); assert.equal(doc.no, '作-001');
  assert.equal(await fld('顧客').inputValue(), 'サンプル物流株式会社　第一物流センター');
  assert.equal(await fld('作業日').inputValue(), '2026-12-22');
  assert.equal(await fld('管理No').inputValue(), '');                                   // 管理No は、自動では入れない
  // 渡す前の確認：足りない項目を知らせる
  assert.match(await wd().locator('#hkCheck').innerText(), /1回ver[\s\S]*まだ入っていない項目：[^\n]*作業内容[\s\S]*作業時間が空欄[\s\S]*管理No が空欄/);
  // 書く
  await fld('管理No').fill('ｅ２６－９９９');
  await fld('顧客').fill('サンプル物流株式会社');
  assert.equal(await fld('担当者').inputValue(), (await ws()).info.kyakuTanto);            // 現場情報の「顧客担当者」が入る
  await fld('担当者').fill('');
  await fld('設備名称').fill('サンプル製　スタッカークレーン 1号機');
  await fld('内容（').fill('地上盤タッチパネル　バックアップバッテリー交換');
  await fld('開始').fill('12:00'); await fld('終了').fill('12:40');
  await fld('試運転').selectOption('した');
  await fld('作業者 1').fill('現場 太郎'); await fld('作業者 2').fill('協力 一郎');
  await fld('■ 作業内容').fill('地上盤タッチパネルの基盤とバックアップバッテリーを交換しました。');
  await fld('■ 作業結果').fill('電源ＯＮ／ＯＦＦにて、バッテリーエラーが出ないことを確認しました。');
  await fld('■ 備考').fill('経過観察の程お願い致します。');
  await wd().locator('.docedit button', { hasText: '行を追加' }).click();
  for (const [label, v] of [['品名', 'バッテリー'], ['型式', 'AB-100'], ['メーカー', 'サンプル電機'], ['数量', '1']]) await wd().locator(`.docedit table.edit tbody tr:last-child [aria-label="${label}"]`).fill(v);
  // 誤字（基盤 → 基板）を知らせる。直すと消える。ファイル名は決まりの形
  await w.waitForFunction(() => /誤字のおそれ：「基盤」→「基板」/.test(document.querySelector('#hkCheck')?.textContent || ''));
  await fld('■ 作業内容').fill('地上盤タッチパネルのバックアップバッテリーを交換しました。');
  await w.waitForFunction(() => !/誤字/.test(document.querySelector('#hkCheck')?.textContent || ''));
  const fname = '【作業報告書】サンプル物流株式会社_K261222E26-999_地上盤タッチパネル　バックアップバッテリー交換_20261222';
  assert.ok((await wd().locator('#hkCheck').innerText()).includes(fname));
  assert.doesNotMatch(await wd().locator('#hkCheck').innerText(), /まだ入っていない項目|作業時間が空欄|管理No が空欄/);
  // 写真：3枚（2枚目は横倒し → 回す）。説明を入れる。8枚まで
  const png = async (color, pw, ph) => Buffer.from(await w.evaluate(async ([color, pw, ph]) => {
    const c = document.createElement('canvas'); c.width = pw; c.height = ph; const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, pw, ph); g.fillStyle = '#fff'; g.fillRect(pw / 4, ph / 4, pw / 2, ph / 2); g.fillStyle = '#c00'; g.fillRect(0, 0, pw / 8, ph / 8);
    const b = await new Promise(r => c.toBlob(r, 'image/png')); return [...new Uint8Array(await b.arrayBuffer())];
  }, [color, pw, ph]));
  const g1 = join(tmp, 'K_0001.png'), g2 = join(tmp, 'K_0002.png'), g3 = join(tmp, 'K_0003.png');
  writeFileSync(g1, await png('#2f6f9f', 3200, 2400)); writeFileSync(g2, await png('#7a5a2a', 1200, 1600)); writeFileSync(g3, await png('#3f7f4f', 1600, 1200));
  assert.match(await wd().locator('#hkPhotos').innerText(), /まだ写真はありません/);
  await wd().locator('#hkPhotos input[type=file]').setInputFiles([g1, g2, g3]);
  await w.waitForSelector('#hkPhotos figure:nth-child(3) img');
  assert.deepEqual((await ws()).docs.at(-1).cur.body.photos.map(x => [x.name, x.w, x.h]), [['K_0001.jpg', 1600, 1200], ['K_0002.jpg', 1200, 1600], ['K_0003.jpg', 1600, 1200]]);
  await w.waitForFunction(() => /縦横比が大きく違う/.test(document.querySelector('#hkCheck')?.textContent || ''));   // 縦の写真が混ざっている
  const oldId = (await ws()).docs.at(-1).cur.body.photos[1].id;
  await wd().locator('#hkPhotos [data-act="hkRot"]').nth(1).click();
  await w.waitForFunction(() => { const p = window.__sekou.ctx.site.docs.at(-1).cur.body.photos[1]; return p.w === 1600 && p.h === 1200; });
  await until(() => w.evaluate(DROPPED, [oldId]));                           // 回す前の絵は消える
  await w.waitForFunction(() => !/縦横比/.test(document.querySelector('#hkCheck')?.textContent || ''));
  for (const [n, cap] of [[1, '作業前'], [2, '新旧バッテリー'], [3, '作業後']]) await wd().locator(`#hkPhotos [aria-label="写真${n} の説明"]`).fill(cap);
  assert.match(await wd().locator('#hkPhotos').innerText(), /3 ／ 8 枚/);
  if (out) await wd().screenshot({ path: join(out, 'v123_edit.png') });

  // 印刷・PDF：統一フォーマットの1ページ（A4 縦）。外枠は太い実線、作成欄に印、写真は同じ大きさで2枚1組
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  await w.waitForSelector('.modal .paper .hk img');
  const paper = wd().locator('.paper');
  const text = (await paper.innerText()).replace(/\s+/g, ' ');
  for (const t of ['作業報告書', '発行日', '管理No', 'E26-999', 'サンプル物流株式会社 御中', 'ご確認印', '作成', 'サンプル製 スタッカークレーン 1号機', '作業者', '現場 太郎', '協力 一郎', '地上盤タッチパネル バックアップバッテリー交換',
    '2026年12月22日', '開始：', '12時00分', '終了：', '12時40分', '作業時間', '40', '分', '詳 細', '■', '作業内容', '作業結果', '電源ON／OFFにて', '試運転にて正常動作を確認した為、作業完了としております。', '備考', '使用部品',
    '部品の種類・型式は、下部の「部品使用明細」をご確認ください。（計1明細）', '部品使用明細', 'AB-100', '状況写真① 作業前', '状況写真② 新旧バッテリー', '状況写真③ 作業後']) assert.ok(text.includes(t), t);
  assert.ok(text.indexOf('作業内容') < text.indexOf('作業結果') && text.indexOf('作業結果') < text.indexOf('備考') && text.indexOf('備考') < text.indexOf('使用部品') && text.indexOf('使用部品') < text.indexOf('状況写真①'));
  const geo = await paper.evaluate(e => {
    const mm = px => px * 25.4 / 96, t = e.querySelector('.hk table').getBoundingClientRect(), tds = [...e.querySelectorAll('.hk td')];
    const imgs = [...e.querySelectorAll('.hk td.pc img')].map(i => { const r = i.getBoundingClientRect(); return { w: Math.round(mm(r.width) * 10) / 10, h: Math.round(mm(r.height) * 10) / 10, left: mm(r.left - t.left), right: mm(r.right - t.left), bottom: mm(r.bottom - t.top), ok: i.complete && i.naturalWidth > 0 }; });
    const cut = tds.filter(td => td.scrollWidth > td.clientWidth + 1 && td.textContent.trim()).map(td => td.textContent.trim());
    const last = tds.at(-1), cs = getComputedStyle(last), first3 = e.querySelector('.hk tr:nth-child(3) td'), c3 = getComputedStyle(first3);
    // 写真の横の、詳細の線：1枚目の写真のまん中の高さにある欄が、写真の枠の左の端まで届いているか
    const i0 = e.querySelector('.hk td.pc img').closest('td').getBoundingClientRect(), midY = (i0.top + i0.bottom) / 2;
    const side = tds.filter(td => { const r = td.getBoundingClientRect(); return td.classList.contains('bb-h') && !td.classList.contains('pc') && r.top <= midY && r.bottom >= midY && r.right <= i0.left + 1; });
    const gap = side.length ? mm(i0.left - Math.max(...side.map(td => td.getBoundingClientRect().right))) : 99;
    return { gap, w: mm(t.width), h: mm(t.height), rows: e.querySelectorAll('.hk tr').length, imgs, cut, bottom: [cs.borderBottomStyle, cs.borderBottomWidth, cs.borderRightStyle, cs.borderRightWidth], left: [c3.borderLeftStyle, c3.borderLeftWidth],
      seal: e.querySelector('.hk svg.seal')?.getAttribute('aria-label'), font: getComputedStyle(e.querySelector('.hk td.l')).fontSize };
  });
  assert.equal(geo.rows, 58);
  assert.ok(Math.abs(geo.w - 170) < 1.5, `幅 ${geo.w}`); assert.ok(geo.h <= 277 && geo.h > 250, `高さ ${geo.h}`);   // 原紙（34列×58行）の 70%：A4 縦の内のり（190×277mm）に入る
  assert.deepEqual(geo.cut, []);                                                                                  // 文字が欠けている欄は無い
  assert.deepEqual(geo.bottom, ['solid', '2px', 'solid', '2px']); assert.deepEqual(geo.left, ['solid', '2px']);
  assert.equal(geo.seal, '印：施工');
  assert.equal(geo.imgs.length, 3); assert.ok(geo.imgs.every(i => i.ok && i.w === geo.imgs[0].w && i.h === geo.imgs[0].h), JSON.stringify(geo.imgs));
  assert.ok(geo.imgs[0].w > 60 && Math.abs(geo.imgs[0].w / geo.imgs[0].h - 4 / 3) < 0.02);                         // 引き伸ばさない（4:3 のまま）
  assert.ok(geo.imgs[0].left > 5 && geo.imgs[1].right < 165 && Math.abs(geo.imgs[0].left - (170 - geo.imgs[1].right)) < 1);   // 左右そろえて、外枠に重ならない
  assert.ok(geo.h - geo.imgs[2].bottom >= 5, `写真の下の余白 ${geo.h - geo.imgs[2].bottom}`);
  assert.ok(Math.abs(geo.gap) < 0.4, `写真と線のすき間 ${geo.gap}`);                                                 // 詳細の線は、写真の端まで（原紙の Excel と同じ見え方）                          // 最後の写真の下に2行ほどあける
  if (out) await paper.screenshot({ path: join(out, 'v123_houkoku.png') });
  await w.evaluate(() => { window.__title = ''; window.print = () => { window.__title = document.title; }; });
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  assert.equal(await w.evaluate(() => window.__title), fname);                                                    // ブラウザで PDF に保存するときの名前（Excel と同じ名前）
  await w.waitForFunction(n => document.title !== n, fname);                                                      // 印刷が済んだら、元の題に戻す
  assert.match(await w.locator('#pageStyle').innerText(), /A4 portrait/);
  const pdfW = await w.pdf({ preferCSSPageSize: true, printBackground: true });
  if (out) writeFileSync(join(out, 'v123_houkoku_print.pdf'), pdfW);
  assert.equal((pdfW.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 1);
  await wd().locator('.head .x').click();

  // Excel：決まりのファイル名。原紙と同じ割り付け（1回ver・70%・A1:AH58・改ページプレビュー）。写真3枚＋印
  const hx = await dlw(() => wd().locator('.foot button', { hasText: 'Excel' }).click());
  assert.equal(hx.name, fname + '.xlsx');
  const zx = await JSZip.loadAsync(readFileSync(hx.path));
  assert.equal(Object.keys(zx.files).filter(f => /^xl\/media\/image\d+\.jpeg$/.test(f)).length, 3);
  assert.equal(Object.keys(zx.files).filter(f => /^xl\/media\/image\d+\.png$/.test(f)).length, 1);
  const sheetXml = await zx.file('xl/worksheets/sheet1.xml').async('string'), wbXml = await zx.file('xl/workbook.xml').async('string');
  assert.match(wbXml, /<sheet [^>]*name="1回ver"/); assert.match(wbXml, /1回ver(?:'|&apos;)?!\$A\$1:\$AH\$58/);
  assert.match(sheetXml, /<pageSetup[^>]*scale="70"/); assert.match(sheetXml, /<sheetView[^>]*view="pageBreakPreview"/); assert.doesNotMatch(sheetXml, /fitToPage="1"/);
  const hwb = new (createRequire(import.meta.url)('exceljs').Workbook)();
  await hwb.xlsx.load(readFileSync(hx.path));
  const hws = hwb.worksheets[0];
  assert.equal(hws.getCell('AD2').value, 'E26-999'); assert.equal(hws.getCell('E3').value, 'サンプル物流株式会社'); assert.equal(hws.getCell('AA9').value, 40 / 1440);
  assert.ok(Array.from({ length: 12 }, (_, n) => hws.getCell(`C${22 + n}`).value).includes('状況写真①　作業前')); assert.deepEqual(['A56', 'A57', 'A58', 'K58'].map(x => hws.getCell(x).value), ['部品使用明細', '種別', 'バッテリー', 'AB-100']); assert.equal(hws.getCell('AH40').border.right.style, 'medium'); assert.equal(hws.getCell('A58').border.bottom.style, 'medium');
  if (out) writeFileSync(join(out, fname + '.xlsx'), readFileSync(hx.path));
  await wd().locator('.foot button', { hasText: '閉じる' }).click();

  // 一覧：種別「作業報告書」。「印刷」からも同じ帳票（写真つき）
  const rowW = w.locator('#view table.docs tbody tr', { hasText: '作-001' }).first();
  assert.match(await rowW.innerText(), /作業報告書/);
  await rowW.locator('[data-act="docPrint"]').click();
  await w.waitForSelector('.modal .paper .hk img');
  assert.equal(await wd().locator('.paper .hk td.pc img').count(), 3);
  await wd().locator('.head .x').click();
  const rx = await dlw(() => tap(null, rowW.locator('[data-act="docXlsx"]')));
  assert.equal(rx.name, fname + '.xlsx');

  // 2日目を入れると 2回ver（59行。作業者は8名まで）
  await rowW.locator('[data-act="docEdit"]').click();
  await w.waitForSelector('.docedit');
  await fld('作業日（2日目').fill('2026-12-23'); await fld('開始（2日目').fill('09:00'); await fld('終了（2日目').fill('11:30'); await fld('内容（2日目').fill('動作確認');
  await w.waitForFunction(() => /2回ver/.test(document.querySelector('#hkCheck')?.textContent || ''));
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  await w.waitForSelector('.modal .paper .hk2 img');
  const g2v = await wd().locator('.paper').evaluate(e => ({ rows: e.querySelectorAll('.hk tr').length, h: e.querySelector('.hk table').getBoundingClientRect().height * 25.4 / 96, text: e.innerText.replace(/\s+/g, ' ') }));
  assert.equal(g2v.rows, 59); assert.ok(g2v.h <= 277, `高さ ${g2v.h}`);
  for (const t of ['2026年12月23日', '9時00分', '11時30分', '150', '動作確認']) assert.ok(g2v.text.includes(t), t);
  if (out) await wd().locator('.paper').screenshot({ path: join(out, 'v123_houkoku_2kai.png') });
  await wd().locator('.head .x').click();
  await fld('作業日（2日目').fill(''); await fld('開始（2日目').fill(''); await fld('終了（2日目').fill(''); await fld('内容（2日目').fill('');
  await w.waitForFunction(() => /1回ver/.test(document.querySelector('#hkCheck')?.textContent || ''));
  await wd().locator('.foot button', { hasText: '閉じる' }).click();

  // 保存：現場ファイル（zip）の資料フォルダに、決まりの名前で Excel と PDF（1ページ）。写真のファイルも入る
  await w.evaluate(() => window.__sekou.flush());
  const zw = await dlw(() => w.click('#top [data-act="save"]'));
  const zz = await JSZip.loadAsync(readFileSync(zw.path)), zn = Object.keys(zz.files);
  for (const ext of ['xlsx', 'pdf']) assert.ok(zn.includes(`資料/07_施工資料/${fname}.${ext}`), `${fname}.${ext}`);
  const zpdf = Buffer.from(await zz.file(`資料/07_施工資料/${fname}.pdf`).async('uint8array'));
  assert.equal((zpdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 1);
  if (out) writeFileSync(join(out, 'v123_houkoku_saved.pdf'), zpdf);
  const zxl = await JSZip.loadAsync(await zz.file(`資料/07_施工資料/${fname}.xlsx`).async('uint8array'));
  assert.equal(Object.keys(zxl.files).filter(f => /^xl\/media\/image\d+\.jpeg$/.test(f)).length, 3);
  const unW = await unpackSite(readFileSync(zw.path));
  const pids = (await ws()).docs.at(-1).cur.body.photos.map(x => x.id);
  assert.ok(pids.every(id => unW.files.some(f => f.id === id)));
  await wd().locator('.foot button', { hasText: '閉じる' }).click();

  // 改訂しても、前の版の写真は残る。写真を外すと、どの版でも使っていない絵だけが消える
  await tap(null, rowW.locator('[data-act="docRev"]'));
  await wd().locator('[aria-label="改訂の内容"]').fill('写真を1枚外した');
  await wd().locator('.foot button', { hasText: '改訂する' }).click();
  await w.waitForSelector('.docedit');
  await wd().locator('#hkPhotos [data-act="hkDel"]').nth(2).click();
  await w.waitForFunction(() => window.__sekou.ctx.site.docs.at(-1).cur.body.photos.length === 2);
  await w.evaluate(() => window.__sekou.flush());
  assert.ok(await w.evaluate(async id => !!(await window.__sekou.ctx.files.blob(id)), pids[2]));                   // 前の版で使っているので、消さない
  await wd().locator('.foot button', { hasText: '閉じる' }).click();
  // 文書を削除すると、写真のファイルも消える
  await tap(null, rowW.locator('button[aria-label="削除"]'));
  await wd().locator('.foot button', { hasText: '削除する' }).click();
  await until(() => w.evaluate(DROPPED, pids));
  ok('作業報告書：型から作る → 書く（渡す前の確認・ファイル名）→ 写真（回す・説明）→ 統一フォーマットの1ページ（印刷・PDF・Excel・保存）。2日なら 2回ver');
  await cW.close();
}


// ── Ver1.65：作業報告書の「工事」の様式（期間だけ）、書式の形の入力画面、引用（作業内容・使用部品・写真）──
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage();
  g.setDefaultTimeout(8000); g.on('pageerror', e => errors.push('v165: ' + e.message)); g.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => window.__sekou.ctx.addSample());
  await g.evaluate(async () => {
    const { ctx } = window.__sekou, s = ctx.site, d0 = s.daily[0];
    Object.assign(s.info, { kyakuTanto: '設備課　設備 次郎', maker: 'サンプル工業株式会社', kata: 'スタッカークレーン AB12' });
    const D = (date, work, names) => ({ ...JSON.parse(JSON.stringify(d0)), id: 'd' + date, date, work, photos: [], prog: {}, workers: names.map(n => ({ ...d0.workers[0], id: n + date, name: n })) });
    s.daily = [D('2026-12-26', '・工具類の受け取り（現地直送）\n・レール搬入（完了）\n・走行レール SR-30 2本 交換', ['現場 太郎', '協力 一郎']), D('2026-12-29', '・駆動側盤解線（90%）', ['現場 太郎', '施工 花子'])];
    const v = document.createElement('canvas'); v.width = 400; v.height = 300; v.getContext('2d').fillRect(0, 0, 400, 300);
    const f = await ctx.files.add(new File([await new Promise(r => v.toBlob(r))], 'p.png', { type: 'image/png' })); s.daily[0].photos.push({ id: f.id, name: 'p.png', cap: '搬入', w: 400, h: 300 }); ctx.save();
  });
  const wd = () => g.locator('.modal').last(), body = () => g.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site.docs.at(-1).cur.body))), press = t => wd().locator('.foot button', { hasText: t }).click(), vis = k => g.locator(`#hkSheet [aria-label^="${k}"]`).first();
  await tabTo(g, 'shiryo'); await g.click('#view [data-act="docTpl"]'); await wd().locator('select').first().selectOption('houkoku');
  assert.equal(await wd().locator('[aria-label^="様式"]').inputValue(), 'kouji');                       // 新しく作るときは「工事」
  await wd().locator('input[type=date]').nth(0).fill('2026-12-26'); await wd().locator('input[type=date]').nth(1).fill('2026-12-29'); await press('作る'); await g.waitForSelector('#hkSheet');
  const b = await body();
  // 期間の全部の日報から。会社名だけ・姓だけ・作業だけ（進み具合は付けない）
  assert.deepEqual([b.date1, b.dateTo, b.kokyaku, b.tanto, b.setsubi, b.sagyosha, b.sagyo], ['2026-12-26', '2026-12-29', 'サンプル物流株式会社', '設備', 'サンプル工業製　スタッカークレーン(AB12)', '現場\n協力\n施工', '工具類の受け取り（現地直送）\nレール搬入\n走行レール SR-30 2本 交換\n駆動側盤解線']);
  // 入力画面は、紙と同じ並び（左：顧客→設備→内容→作業日、右：発行日→管理No→作成→作業者、下：詳細）。時刻の欄は無い
  const box = async k => vis(k).boundingBox(), [ko, se, na, da, ha, sg] = await Promise.all(['顧客', '設備名称（○○製', '内容（', '作業日', '発行日', '作業者 1'].map(box));
  assert.ok(ko.y < se.y && se.y < na.y && na.y < da.y && ha.y < ko.y && ha.x > ko.x + 300 && sg.x > ko.x + 300 && sg.y > ko.y, JSON.stringify([ko, se, na, da, ha, sg]));
  assert.equal(await g.locator('#hkSheet input[type=time]').count(), 0); assert.equal(await g.locator('#hkSheet [aria-label^="作業者 "]').count(), 10);
  assert.doesNotMatch(await g.locator('#hkCheck').innerText(), /作業時間/);

  // 引用：作業内容・使用部品・写真を選んで、まとめて入れる。始まっていない予定は出さない
  await g.click('[data-act="hkQuoteAll"]'); await g.waitForSelector('#hkQuote');
  const q = g.locator('#hkQuote'); assert.match(await q.innerText(), /日報 2026年12月26日[\s\S]*レール搬入[\s\S]*完了[\s\S]*もう入っています[\s\S]*月報 2026年12月[\s\S]*工程表[\s\S]*まだ始まっていない作業/);
  await q.locator('.chk', { hasText: '従動側盤解線' }).locator('input').check();
  await g.click('#hkQuoteTabs [data-k=parts]'); await g.locator('#hkQuoteParts tr', { hasText: 'SR-30' }).locator('input').check();
  await g.fill('#hkQuotePaste', '品名\t型式\tメーカー\t数量\t備考\n車輪\tWH-250\tサンプル電機\t4\t'); await g.click('[data-act="hkQuotePasteRead"]');
  await g.click('#hkQuoteTabs [data-k=photos]'); await g.locator('.pickcell img').first().waitFor(); await g.locator('.pickcell input').first().check();
  assert.deepEqual(await g.locator('#hkQuoteTabs button').allInnerTexts(), ['作業内容（1）', '使用部品（2）', '写真（1）']);
  await press('チェックしたものを入れる'); await g.waitForFunction(() => !document.querySelector('#hkQuote') && document.querySelector('#hkPhotos figure img'));
  const b2 = await body();
  assert.equal(b2.sagyo, b.sagyo + '\n従動側盤解線'); assert.deepEqual(b2.buhin.map(x => [x.name, x.kata, x.qty]), [['走行レール', 'SR-30', '2本'], ['車輪', 'WH-250', '4']]); assert.deepEqual(b2.photos.map(x => x.cap), ['搬入']);
  assert.match(await vis('■ 作業内容').inputValue(), /従動側盤解線$/);                                  // 画面も書き換わる

  // 印刷：期間だけ。時刻・作業時間・（完了）は出ない。Excel のシート名は「工事」
  await press('印刷・PDF'); await g.waitForSelector('.modal .paper .hk img');
  const t = (await wd().locator('.paper').innerText()).replace(/\s+/g, ' ');
  for (const x of ['サンプル物流株式会社 御中／設備 様', 'サンプル工業製 スタッカークレーン(AB12)', '開始： 2026年12月26日 ～ 終了： 2026年12月29日', '現場', '施工', '搬入', '株式会社 ＡＰＴ']) assert.ok(t.replace(/〜/g, '～').includes(x), `${x}：${t.slice(0, 400)}`);
  assert.doesNotMatch(t, /作業時間|\d+時\d+分|完了）|90%|状況写真①/);                              // 工事の写真の説明は、書いた文だけ
  assert.deepEqual(await wd().locator('.paper td').evaluateAll(els => els.filter(e => e.textContent.trim() && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)), []);
  await wd().locator('.head .x').click();
  const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 20000 }), press('Excel')]), xp = join(tmp, 'v165.xlsx'); await dl.saveAs(xp);
  const wb = new (createRequire(import.meta.url)('exceljs').Workbook)(); await wb.xlsx.load(readFileSync(xp)); assert.equal(wb.worksheets[0].name, '工事'); assert.equal(wb.worksheets[0].getCell('E6').value, 'サンプル工業製　スタッカークレーン(AB12)');

  // 様式の切り替え：時刻の欄が出る。戻しても、書いたものは残る
  await g.click('#hkForm [data-k=jikan]'); await g.waitForSelector('#hkSheet input[type=time]'); assert.match(await g.locator('#hkCheck').innerText(), /作業時間が空欄/);
  await g.click('#hkForm [data-k=kouji]'); await g.waitForFunction(() => !document.querySelector('#hkSheet input[type=time]')); assert.deepEqual(await body(), { ...b2, ...(await body()), sagyo: b2.sagyo, dateTo: '2026-12-29', basho: b2.basho });
  // スマホの幅：縦に1列。横にはみ出さない
  for (const width of [390, 360]) { await g.setViewportSize({ width, height: 800 }); const [sw, cw] = await wd().locator('.body').evaluate(e => [e.scrollWidth, e.clientWidth]); assert.ok(sw <= cw + 1, `${width}: ${sw}/${cw}`); }
  await g.setViewportSize({ width: 1440, height: 900 });
  // 前の版で作った作業報告書（様式の記録が無い・時刻がある）は、開いても様式を変えない
  await press('閉じる'); await g.evaluate(() => { const x = window.__sekou.ctx.site.docs.at(-1).cur.body; delete x.yoshiki; x.start1 = '09:00'; x.end1 = '17:00'; });
  await g.locator('#view table.docs tbody tr', { hasText: '作-001' }).first().locator('[data-act="docEdit"]').click(); await g.waitForSelector('#hkSheet input[type=time]'); assert.equal((await body()).yoshiki, 'jikan');
  ok('作業報告書：工事の様式（期間だけ）、紙と同じ並びの入力画面、引用（作業内容・部品・写真）、様式の切り替え、前の版の資料は様式を変えない');
  await c.close();
}

// ── Ver1.24：作業報告書の下書き（一括・1項目ずつ・メモから）、写真8枚、表「部品使用明細」──
if (part(4)) {
  const JSZip = createRequire(import.meta.url)('jszip');
  const cD = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: out ? 2 : 1, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const w = await cD.newPage();
  w.setDefaultTimeout(8000);
  w.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  w.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await w.goto(url); await w.waitForFunction(() => window.__sekou);
  await w.evaluate(() => window.__sekou.ctx.addSample());
  const wd = () => w.locator('.modal').last();
  const body = () => w.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site.docs.at(-1).cur.body)));
  const dlw = async click => { const [d] = await Promise.all([w.waitForEvent('download', { timeout: 90000 }), click()]); const f = join(tmp, 'v124_' + d.suggestedFilename()); await d.saveAs(f); return { path: f, name: d.suggestedFilename() }; };
  const fld = label => w.locator(`.modal .docedit [aria-label^="${label}"]`).first();
  const toastHas = re => w.waitForFunction(src => new RegExp(src).test(document.querySelector('#toasts')?.textContent || ''), re.source);
  const pages = buf => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

  // 型から作る：日報のある日（12/26）を選ぶと、日報に書いてあることが入る（一括下書きと同じ中身）
  await tabTo(w, 'shiryo');
  await w.click('#view [data-act="docTpl"]');
  await wd().locator('select').first().selectOption('houkoku');
  await wd().locator('[aria-label^="様式"]').selectOption('jikan');
  await wd().locator('input[type=date]').fill('2026-12-26');
  await wd().locator('.foot button', { hasText: '作る' }).click();
  await w.waitForSelector('.docedit');
  const WORK = 'レール搬入（9:00〜10:00）\nレール交換・芯出し（途中まで）\n従動側盤解線';
  let b = await body();
  assert.equal(b.naiyo, '走行レール交換（1日目）'); assert.equal(b.sagyo, WORK); assert.equal(b.sagyosha, '現場 太郎\n施工 花子\n協力 一郎');
  assert.equal(b.start1, '09:00'); assert.equal(b.end1, '19:00');                      // その日の作業者の、いちばん早い開始と遅い終了
  assert.equal(b.kanriNo, ''); assert.equal(b.kekka, ''); assert.equal(b.biko, ''); assert.deepEqual(b.buhin, []);   // 日報に無いことは入れない（日報の「課題・連絡事項」も入れない）
  // 下書きの道具：一括・メモから。項目名の横の「下書き」は、もとになる情報がある項目だけ
  assert.match(await wd().locator('#hkDraft').innerText(), /一括下書き[\s\S]*メモから下書き[\s\S]*1項目ずつ/);
  assert.deepEqual(await wd().locator('.docedit [data-act="hkDraftOne"]').evaluateAll(els => els.map(e => e.dataset.k)),
    ['hakko', 'kokyaku', 'tanto', 'setsubi', 'naiyo', 'start1', 'end1', 'start2', 'end2', 'naiyo2', 'sagyosha', 'sagyo']);

  // 1項目ずつ：空の欄は、そのまま入る。書いてある欄は、確かめてから置き換える。同じなら何もしない
  await fld('■ 作業内容').fill('');
  await wd().locator('[data-act="hkDraftOne"][data-k="sagyo"]').click();
  await w.waitForFunction(v => window.__sekou.ctx.site.docs.at(-1).cur.body.sagyo === v, WORK);
  assert.equal(await fld('■ 作業内容').inputValue(), WORK);
  await wd().locator('[data-act="hkDraftOne"][data-k="sagyo"]').click();
  await toastHas(/下書きと同じです/);
  await fld('内容（').fill('手で書いた内容');
  await w.locator('.modal .docedit [data-act="hkDraftOne"][data-k="naiyo"]').click();
  await w.waitForFunction(() => /置き換えますか/.test([...document.querySelectorAll('.modal')].at(-1).textContent));
  assert.match(await wd().innerText(), /今：手で書いた内容[\s\S]*下書き：走行レール交換（1日目）/);
  await wd().locator('.foot button', { hasText: 'やめる' }).click();
  await w.waitForFunction(() => document.querySelectorAll('.modal').length === 1);
  assert.equal((await body()).naiyo, '手で書いた内容');                                 // やめたら、そのまま
  await w.locator('.modal .docedit [data-act="hkDraftOne"][data-k="start2"]').click();   // 2日目は無い：入れられるものが無い
  await toastHas(/入れられる内容がありません/);

  // 一括下書き：今の内容とちがう項目だけを並べる。チェックは、空の項目だけ
  for (const n of [1, 2, 3]) await fld(`作業者 ${n}`).fill(''); await fld('担当者').fill('');
  await w.waitForFunction(() => { const x = window.__sekou.ctx.site.docs.at(-1).cur.body; return x.sagyosha === '' && x.tanto === ''; });
  await wd().locator('[data-act="hkDraftAll"]').click();
  await w.waitForSelector('#hkDraftList');
  const list = () => w.locator('#hkDraftList tbody tr').evaluateAll(trs => trs.map(tr => [tr.dataset.k, tr.querySelector('input').checked]));
  assert.deepEqual(await list(), [['tanto', true], ['naiyo', false], ['sagyosha', true]]);
  assert.match(await w.locator('#hkDraftList tr[data-k="naiyo"]').innerText(), /内容[\s\S]*手で書いた内容[\s\S]*走行レール交換（1日目）/);
  if (out) await wd().screenshot({ path: join(out, 'v124_draft_all.png') });
  await wd().locator('.foot button', { hasText: 'チェックした項目に入れる' }).click();
  await w.waitForFunction(() => document.querySelectorAll('.modal').length === 1 && !document.querySelector('#hkDraftList'));
  b = await body();
  assert.equal(b.sagyosha, '現場 太郎\n施工 花子\n協力 一郎'); assert.ok(b.tanto); assert.equal(b.naiyo, '手で書いた内容');
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(n => fld(`作業者 ${n}`).inputValue())), ['現場 太郎', '施工 花子', '協力 一郎', '']);     // 画面も書き換わっている
  await toastHas(/2 項目に、下書きを入れました/);
  // もう入れるものが無い（「内容」だけがちがう）：チェックを付けなければ、入らない
  await wd().locator('[data-act="hkDraftAll"]').click();
  await w.waitForSelector('#hkDraftList');
  assert.deepEqual(await list(), [['naiyo', false]]);
  await wd().locator('.foot button', { hasText: 'チェックした項目に入れる' }).click();
  await toastHas(/チェックを付けてください/);
  await wd().locator('.foot button', { hasText: 'やめる' }).click();

  // メモから下書き：入力フォーマットを出せる。読み取って、今の内容と並べる。使用部品は5明細
  await wd().locator('[data-act="hkDraftMemo"]').click();
  await w.waitForSelector('#hkMemo');
  await wd().locator('[data-act="hkMemoFmt"]').click();
  assert.match(await w.locator('#hkMemo').inputValue(), /【作業報告書 入力フォーマット】[\s\S]*■ 管理No[\s\S]*■ 使用部品/);
  await wd().locator('.foot button', { hasText: '読み取る' }).click();                   // 何も書いていないフォーマット
  await toastHas(/読み取れる項目がありません/);
  await w.locator('#hkMemo').fill([
    '■ 管理No：ｅ２６－９９９', '■ 顧客名・事業所：サンプル物流株式会社', '■ 内容：走行レール交換', '■ 作業時間：9:00〜19:00',
    '■ 作業結果：', '・試運転にて、異音・振動が無いことを確認しました。', '■ 備考：撤去したレールは、お客様の指示の場所に置いています。', '■ 経緯：（書かない）',
    '■ 使用部品：', '走行レール／SR-30／サンプル工業／2／12m', 'レール締結金具／RC-12／サンプル工業／48', 'アンカーボルト／M16×150／サンプル工業／96', '車輪／WH-250／サンプル電機／4／駆動側2・従動側2', 'ガイドローラー／GR-80／サンプル電機／8'
  ].join('\n'));
  await wd().locator('.foot button', { hasText: '読み取る' }).click();
  await w.waitForSelector('#hkDraftList');
  assert.deepEqual(await list(), [['kanriNo', true], ['kokyaku', false], ['naiyo', false], ['kekka', true], ['biko', true], ['buhin', true]]);   // 開始・終了は、今と同じなので出さない
  assert.match(await w.locator('#hkDraftList tr[data-k="buhin"]').innerText(), /走行レール／SR-30／サンプル工業／2／12m[\s\S]*ガイドローラー／GR-80／サンプル電機／8/);
  assert.match(await w.locator('#hkDraftList tr[data-k="kanriNo"]').innerText(), /E26-999/);
  if (out) await wd().screenshot({ path: join(out, 'v124_draft_memo.png') });
  await w.locator('#hkDraftList thead input').check();                                   // 全部に入れる
  assert.ok((await list()).every(([, on]) => on));
  await wd().locator('.foot button', { hasText: 'チェックした項目に入れる' }).click();
  await w.waitForFunction(() => document.querySelectorAll('.modal').length === 1 && !document.querySelector('#hkDraftList'));
  b = await body();
  assert.equal(b.kanriNo, 'E26-999'); assert.equal(b.kokyaku, 'サンプル物流株式会社'); assert.equal(b.naiyo, '走行レール交換');
  assert.equal(b.kekka, '試運転にて、異音・振動が無いことを確認しました。'); assert.equal(b.buhin.length, 5);
  assert.deepEqual(b.buhin[3], { name: '車輪', kata: 'WH-250', maker: 'サンプル電機', qty: '4', biko: '駆動側2・従動側2' });
  assert.equal(await wd().locator('.docedit table.edit tbody tr').count(), 5);
  assert.equal(await wd().locator('.docedit table.edit tbody tr:nth-child(4) [aria-label="備考"]').inputValue(), '駆動側2・従動側2');   // 使用部品に「備考」の列
  // 渡す前の確認：表「部品使用明細」が付くことと、付く場所を知らせる
  await fld('担当者').fill('');
  await fld('試運転').selectOption('した');
  await w.waitForFunction(() => /詳細には並べず、1ページ目の下に表「部品使用明細」を付けます/.test(document.querySelector('#hkCheck')?.textContent || ''));
  assert.match(await wd().locator('#hkCheck').innerText(), /使用部品が 5 明細あります。詳細には並べず/);

  // 写真：8枚まで
  const png = async (color, n) => Buffer.from(await w.evaluate(async ([color, n]) => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 800, 600); g.fillStyle = '#fff'; g.font = 'bold 300px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 400, 320);
    const bl = await new Promise(r => c.toBlob(r, 'image/png')); return [...new Uint8Array(await bl.arrayBuffer())];
  }, [color, n]));
  const files = [];
  for (let n = 1; n <= 9; n++) { const f = join(tmp, `P_${n}.png`); writeFileSync(f, await png(['#2f6f9f', '#7a5a2a', '#3f7f4f', '#6a4c93'][n % 4], n)); files.push(f); }
  assert.match(await wd().locator('.docedit').innerText(), /状況写真（8枚まで）/);
  await wd().locator('#hkPhotos input[type=file]').setInputFiles(files);                  // 9枚えらんでも、8枚まで
  await w.waitForSelector('#hkPhotos figure:nth-child(8) img');
  await w.waitForFunction(() => window.__sekou.ctx.site.docs.at(-1).cur.body.photos.length === 8);
  assert.match(await wd().locator('#hkPhotos').innerText(), /8 ／ 8 枚/);
  assert.equal(await wd().locator('#hkPhotos figure').count(), 8);
  if (out) await wd().screenshot({ path: join(out, 'v124_edit.png') });

  // 印刷・PDF：写真8枚は2枚1組で、1ページ目と2ページ目へ。最後のページの下に、表「部品使用明細」（Ver1.66）
  const fname = '【作業報告書】サンプル物流株式会社_K261226E26-999_走行レール交換_20261226';
  assert.ok((await wd().locator('#hkCheck').innerText()).includes(fname));
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  await w.waitForSelector('.modal .paper .hk img');
  const paper = wd().locator('.paper');
  const geo = await paper.evaluate(e => {
    const mm = px => px * 25.4 / 96;
    const sheets = [...e.querySelectorAll('.sheet')].map(sh => {
      const t = sh.querySelector('table').getBoundingClientRect(), tds = [...sh.querySelectorAll('td')];
      const cut = tds.filter(td => td.textContent.trim() && (td.scrollWidth > td.clientWidth + 1 || (td.firstElementChild?.tagName === 'DIV' && td.firstElementChild.scrollHeight > td.firstElementChild.clientHeight + 1))).map(td => td.textContent.trim());
      const imgs = [...sh.querySelectorAll('td.pc img')].map(i => { const r = i.getBoundingClientRect(); return { w: Math.round(mm(r.width) * 10) / 10, h: Math.round(mm(r.height) * 10) / 10, bottom: mm(r.bottom - t.top), ok: i.complete && i.naturalWidth > 0 }; });
      const last = tds.at(-1), cs = getComputedStyle(last);
      return { cls: sh.querySelector('.hk').className, w: mm(t.width), h: mm(t.height), rows: sh.querySelectorAll('tr').length, cut, imgs, text: sh.innerText.replace(/\s+/g, ' '), bottom: [cs.borderBottomStyle, cs.borderBottomWidth, cs.borderRightStyle, cs.borderRightWidth] };
    });
    return sheets;
  });
  assert.equal(geo.length, 2);
  const [g1, gc] = geo;
  assert.equal(g1.cls, 'hk hk1'); assert.equal(g1.rows, 58); assert.ok(Math.abs(g1.w - 170) < 1.5 && g1.h <= 277 && g1.h > 250, `1ページ目 ${g1.w}×${g1.h}`);
  assert.equal(gc.cls, 'hk hkc'); assert.equal(gc.rows, 58); assert.ok(Math.abs(gc.w - 170) < 1.5 && gc.h <= g1.h + 0.5 && gc.h > 250, `2ページ目 ${gc.w}×${gc.h}（1ページ目 ${g1.h}）`);
  assert.deepEqual(g1.cut, []); assert.deepEqual(gc.cut, []);
  assert.ok(g1.text.includes('部品の種類・型式は、2ページ目の「部品使用明細」をご確認ください。（計5明細）')); assert.ok(!g1.text.includes('SR-30'));
  assert.ok(!(g1.text + gc.text).includes('次ページへ続く'));                             // 続くのが写真のときは、書かない（文が途中で切れるときだけ）
  for (const t of ['作業報告書', '発行日', '管理No', 'E26-999', '詳 細']) assert.ok(gc.text.includes(t), t);
  assert.ok(!/ご確認印|作業者|顧客|設備名称|作業日/.test(gc.text));                 // 押印・顧客・作業者などの欄は、1ページ目だけ
  const im8 = [...g1.imgs, ...gc.imgs];
  assert.equal(im8.length, 8); assert.ok(im8.every(i => i.ok && i.w === im8[0].w && i.h === im8[0].h), JSON.stringify(im8));
  assert.ok(g1.imgs.length % 2 === 0 && gc.imgs.length >= 2);
  assert.ok(im8[0].w >= 44 && Math.abs(im8[0].w / im8[0].h - 4 / 3) < 0.02, JSON.stringify(im8[0]));   // 4:3 のまま、小さくなりすぎない（1組 8 行以上）
  for (const g of [g1, gc]) if (g.imgs.length) assert.ok(g.h - g.imgs.at(-1).bottom >= 3, `写真の下の余白 ${g.h - g.imgs.at(-1).bottom}`);
  assert.ok((g1.text + gc.text).includes('状況写真①')); assert.ok(gc.text.includes('状況写真⑧'));
  for (const t of ['部品使用明細', '種別', 'メーカー', '数量', '備考',
    '走行レール', 'SR-30', 'サンプル工業', '12m', 'アンカーボルト', 'M16×150', '96', '車輪', '駆動側2・従動側2', 'ガイドローラー', 'GR-80']) assert.ok(gc.text.includes(t), t);
  assert.ok(gc.text.indexOf('状況写真⑧') < gc.text.indexOf('種別'));                     // 表は、写真の下
  assert.deepEqual(gc.bottom, ['solid', '2px', 'solid', '2px']);                          // 2ページ目も、外枠は太い実線
  if (out) for (const [n, name] of ['p1', 'p2'].entries()) await paper.locator('.sheet').nth(n).screenshot({ path: join(out, `v125_houkoku_${name}.png`) });
  await w.evaluate(() => { window.print = () => {}; });
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  const pdfW = await w.pdf({ preferCSSPageSize: true, printBackground: true });
  if (out) writeFileSync(join(out, 'v125_houkoku_print.pdf'), pdfW);
  assert.equal(pages(pdfW), 2);
  await wd().locator('.head .x').click();

  // Excel：1枚目「1回ver」、2枚目「2ページ目」（下に部品使用明細）。写真8枚＋印
  const hx = await dlw(() => wd().locator('.foot button', { hasText: 'Excel' }).click());
  assert.equal(hx.name, fname + '.xlsx');
  const hwb = new (createRequire(import.meta.url)('exceljs').Workbook)();
  await hwb.xlsx.load(readFileSync(hx.path));
  assert.deepEqual(hwb.worksheets.filter(x => x.state !== 'hidden').map(x => x.name), ['1回ver', '2ページ目']);
  const sc = hwb.worksheets[1];
  assert.equal(sc.getCell('A1').value, '作業報告書'); assert.equal(sc.getCell('AD2').value, 'E26-999'); assert.equal(sc.getCell('A3').value, '詳　　　細');
  assert.equal(sc.pageSetup.scale, 70); assert.equal(sc.getCell('A58').border.bottom.style, 'medium'); assert.equal(sc.getCell('AH30').border.right.style, 'medium');
  assert.equal(hwb.worksheets[0].pageSetup.scale, 70); assert.equal(hwb.worksheets[0].pageSetup.fitToPage, false);   // 1枚目も、縮めない
  assert.equal(hwb.worksheets[0].getImages().length + sc.getImages().length, 9); assert.equal(sc.getImages().length, gc.imgs.length);
  assert.equal(sc.getCell('A52').value, '部品使用明細'); assert.equal(sc.getCell('A54').value, '走行レール'); assert.equal(sc.getCell('AB57').value, '駆動側2・従動側2'); assert.equal(sc.getCell('K56').value, 'M16×150'); assert.equal(sc.headerFooter.oddFooter, '&C2&R株式会社　ＡＰＴ');
  const zx = await JSZip.loadAsync(readFileSync(hx.path));
  assert.equal(Object.keys(zx.files).filter(f => /^xl\/media\/image\d+\.jpeg$/.test(f)).length, 8);
  assert.equal(Object.keys(zx.files).filter(f => /^xl\/media\/image\d+\.png$/.test(f)).length, 1);
  const wbXml = await zx.file('xl/workbook.xml').async('string');
  assert.match(wbXml, /1回ver(?:'|&apos;)?!\$A\$1:\$AH\$58/); assert.match(wbXml, /2ページ目(?:'|&apos;)?!\$A\$1:\$AH\$58/);
  if (out) writeFileSync(join(out, fname + '.xlsx'), readFileSync(hx.path));

  // 4明細に減らしても、表のまま（Ver1.67。1明細でも表にする）
  await wd().locator('.docedit table.edit tbody tr:last-child button[aria-label="削除"], .docedit table.edit tbody tr:last-child td.ops button').last().click();
  await w.waitForFunction(() => window.__sekou.ctx.site.docs.at(-1).cur.body.buhin.length === 4);
  await w.waitForFunction(() => /使用部品が 4 明細あります/.test(document.querySelector('#hkCheck')?.textContent || ''));
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  await w.waitForSelector('.modal .paper .hk img');
  const g4 = await wd().locator('.paper').evaluate(e => ({ n: e.querySelectorAll('.sheet').length, text: e.innerText.replace(/\s+/g, ' '), h: e.querySelector('table').getBoundingClientRect().height * 25.4 / 96 }));
  assert.equal(g4.n, 2); assert.ok(!g4.text.includes('／ 型式：')); assert.ok(g4.text.includes('（計4明細）') && g4.text.includes('走行レール') && g4.text.includes('SR-30'));
  await wd().locator('.head .x').click();
  // 5明細に戻す
  await wd().locator('.docedit button', { hasText: '行を追加' }).click();
  for (const [label, v] of [['品名', 'ガイドローラー'], ['型式', 'GR-80'], ['メーカー', 'サンプル電機'], ['数量', '8']]) await wd().locator(`.docedit table.edit tbody tr:last-child [aria-label="${label}"]`).fill(v);
  await w.waitForFunction(() => /使用部品が 5 明細あります/.test(document.querySelector('#hkCheck')?.textContent || ''));

  // 文が多いとき（Ver1.25）：縮めずに、項目の区切りで2ページ目に続ける（Ver1.27）（字は欠けない。部品使用明細は最後のページ）
  await fld('■ 作業内容').fill(Array.from({ length: 50 }, (_, n) => `${n + 1}番目の作業として、走行レールの締結金具を点検し、増し締めを行いました。`).join('\n'));
  await w.waitForFunction(() => window.__sekou.ctx.site.docs.at(-1).cur.body.sagyo.includes('50番目の作業'));
  await w.waitForFunction(() => /ページに分けて出します/.test(document.querySelector('#hkCheck')?.textContent || ''));
  const ckL = await wd().locator('#hkCheck').innerText();
  assert.doesNotMatch(ckL, /縮めて出します|1ページに収めるため/);
  const nL = +/(\d)ページに分けて出します/.exec(ckL)[1];
  assert.ok(nL >= 2 && ckL.includes(`${nL}ページ目の下に表「部品使用明細」を付けます`), ckL);
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  await w.waitForSelector('.modal .paper .hk img');
  const gL = await wd().locator('.paper').evaluate(e => [...e.querySelectorAll('.sheet')].map(sh => {
    const mm = px => px * 25.4 / 96, hk = sh.querySelector('.hk'), t = hk.querySelector('table').getBoundingClientRect();
    const cut = [...hk.querySelectorAll('td')].filter(td => td.textContent.trim() && td.scrollWidth > td.clientWidth + 1).map(td => td.textContent.trim());
    const imgs = [...sh.querySelectorAll('td.pc img')].map(i => Math.round(mm(i.getBoundingClientRect().width)));
    return { cls: hk.className, k: hk.style.getPropertyValue('--hk'), w: mm(t.width), h: mm(t.height), rows: hk.querySelectorAll('tr').length, cut, imgs, text: sh.innerText.replace(/\s+/g, ' ') };
  }));
  assert.equal(gL.length, nL);
  assert.deepEqual(gL.map(g => g.cls), ['hk hk1', ...Array(nL - 1).fill('hk hkc')]);
  assert.deepEqual(gL.map(g => g.rows), Array(nL).fill(58));
  for (const g of gL) { assert.equal(g.k, ''); assert.ok(Math.abs(g.w - 170) < 1.5 && g.h <= 277, `${g.cls} ${g.w}×${g.h}`); assert.deepEqual(g.cut, []); }   // どのページも縮めない・字は欠けない
  const tL = gL.map(g => g.text).join(' ');
  for (let n = 1; n <= 50; n++) assert.ok(tL.includes(`${n}番目の作業として、走行レールの締結金具を点検し、増し締めを行いました。`), `${n}番目`);   // 文は1行も落とさない
  assert.match(gL[0].text, /（次ページへ続く） 1 株式会社 ＡＰＴ\s*$/); assert.ok(gL.at(-1).text.includes('ガイドローラー'));
  const iL = gL.flatMap(g => g.imgs);
  assert.equal(iL.length, 8); assert.ok(iL.every(x => x === iL[0]) && iL[0] >= 44, JSON.stringify(iL));
  // 画面のスタイルが、帳票に当たっていない（Ver1.26 で、ホーム用の .hk が作業報告書の枠に当たり、保存の PDF のページがずれた）
  assert.deepEqual(await wd().locator('.paper .hk').evaluateAll(els => [...new Set(els.map(e => getComputedStyle(e).padding))]), ['0px']);
  const shH = await wd().locator('.paper .sheet').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
  assert.ok(shH.every(x => Math.abs(x - shH[0]) <= 26), JSON.stringify(shH));   // どのページも、ほぼ同じ高さ
  if (out) for (let n = 0; n < nL; n++) await wd().locator('.paper .sheet').nth(n).screenshot({ path: join(out, `v125_houkoku_long_p${n + 1}.png`) });
  await wd().locator('.foot button', { hasText: '印刷・PDF' }).click();
  const pdfL = await w.pdf({ preferCSSPageSize: true, printBackground: true });
  if (out) writeFileSync(join(out, 'v125_houkoku_long.pdf'), pdfL);
  assert.equal(pages(pdfL), nL);
  await wd().locator('.head .x').click();
  await wd().locator('.foot button', { hasText: '閉じる' }).click();

  // 保存：現場ファイル（zip）の PDF も同じページ数。Excel は、ページごとのシート
  await w.evaluate(() => window.__sekou.flush());
  const zw = await dlw(() => w.click('#top [data-act="save"]'));
  const zz = await JSZip.loadAsync(readFileSync(zw.path));
  const zpdf = Buffer.from(await zz.file(`資料/07_施工資料/${fname}.pdf`).async('uint8array'));
  assert.equal(pages(zpdf), nL);
  if (out) { writeFileSync(join(out, 'v125_houkoku_saved.pdf'), zpdf); writeFileSync(join(out, 'v125_houkoku_saved.xlsx'), Buffer.from(await zz.file(`資料/07_施工資料/${fname}.xlsx`).async('uint8array'))); }
  const zwb = new (createRequire(import.meta.url)('exceljs').Workbook)();
  await zwb.xlsx.load(Buffer.from(await zz.file(`資料/07_施工資料/${fname}.xlsx`).async('uint8array')));
  assert.deepEqual(zwb.worksheets.filter(x => x.state !== 'hidden').map(x => x.name), ['1回ver', ...Array.from({ length: nL - 1 }, (_, n) => `${n + 2}ページ目`)]);
  ok('作業報告書：下書き（一括・1項目ずつ・メモから）、写真8枚、使用部品は、ページの下の表「部品使用明細」（印刷・PDF・Excel・保存）。1ページに入りきらないときは、縮めずに2ページ目へ続ける');
  await cD.close();
}

// ── ホーム（Ver1.26）：開いた最初の画面。今日を 2026-12-28 に固定して確かめる ──
if (part(4)) {
  const cH = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const h = await cH.newPage();
  h.setDefaultTimeout(6000);
  h.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  h.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await h.clock.setFixedTime(new Date('2026-12-28T09:00:00+09:00'));
  await h.goto(url); await h.waitForFunction(() => window.__sekou);
  const hs = () => h.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site)));
  const onTab = () => h.locator('#tabs button.on').getAttribute('data-tab');
  const go = k => tabTo(h, k);
  assert.deepEqual(await h.locator('#tabs [data-tab]').evaluateAll(els => els.map(e => e.dataset.tab)), ['home', 'sched', 'daily', 'shiryo', 'album', 'zumen', 'todo', 'info', 'help', 'set']);
  assert.ok(await h.locator('.welcome').isVisible());                       // 現場が無いあいだは、はじめの案内
  await h.evaluate(() => window.__sekou.ctx.addSample());
  assert.equal(await onTab(), 'home');                                      // サンプルは、ホームで開く
  assert.equal(await h.locator('#homeSite h2').innerText(), '走行レール・車輪・昇降装置交換工事');
  assert.match(await h.locator('#homeSite').innerText(), /サンプル物流株式会社 様/);
  assert.equal(await h.locator('#homeState').innerText(), '3日目／全10日');
  assert.deepEqual([await h.locator('#homeSite .gc').count(), await h.locator('#homeSite .gc.past').count(), await h.locator('#homeSite .gc.now').count(), await h.locator('#homeSite .gpin').count()], [10, 2, 1, 1]);
  // 「今日」の印は、今日のマスの上
  const [pinX, nowBox] = [await h.locator('#homeSite .gpin').boundingBox(), await h.locator('#homeSite .gc.now').boundingBox()];
  assert.ok(Math.abs(pinX.x + pinX.width / 2 - (nowBox.x + nowBox.width / 2)) < 1.5, JSON.stringify([pinX, nowBox]));
  const kpi = (await h.locator('#homeKpi').innerText()).replace(/\s+/g, ' ');
  for (const t of [/残り 7日/, /進捗 16% ?予定 42%/, /完了した作業 2／11件/, /遅れている作業 4件/]) assert.match(kpi, t);
  assert.deepEqual(await h.locator('#homeTasks [data-kind]').evaluateAll(els => els.map(e => e.dataset.kind)), ['daily', 'dailyMissing', 'overdue', 'late', 'next']);
  assert.deepEqual(await h.locator('#homeWork .rows li .tx').allInnerTexts(), ['従動側組み換え・復旧', '駆動側組み換え・復旧']);
  assert.match(await h.locator('#homeTodo').innerText(), /未完了 1 件[\s\S]*期限切れ[\s\S]*レールのカット場所/);
  assert.equal(await h.locator('#homeDocs [data-doc]').count(), 3);
  assert.match(await h.locator('#homeContact').innerText(), /当社担当/);
  if (out) await h.screenshot({ path: join(out, 'v126_home_pc.png') });
  ok('ホーム：サンプルを足すとホームで開き、工期の目盛り（今日の印）・進捗・今日やること・今日の作業・TODO・最近の資料・連絡先が出る');

  // 今日の流れ：4段。何も作っていない日は、朝礼の段が「つぎにすること」
  const flow = () => h.locator('#homeFlow .flow > li').evaluateAll(els => els.map(e => [e.dataset.state, ...[...e.querySelectorAll('[data-flow]')].map(b => `${b.dataset.flow}:${b.dataset.state}`)].join(' ')));
  const fbtn = k => h.locator(`#homeFlow [data-flow="${k}"]`);
  assert.deepEqual(await flow(), ['now shiji:yet ky:yet', 'yet photo:opt progress:yet', 'yet daily:yet', 'yet report:yet nextShiji:yet']);
  assert.match(await h.locator('#homeFlow h3').innerText(), /^今日の流れ　12\/28（月）$/);
  assert.equal(await h.locator('#homeFlow .next').getAttribute('data-flow'), 'shiji');
  assert.match(await fbtn('nextShiji').innerText(), /12\/29（火）の作業指示書/);
  // 作業指示書・KYシート：無ければ、その日の分を作って開く。もう一度押すと、同じ物を開く（2つ作らない）
  const nDocs = (await hs()).docs.length;
  for (const [k, tpl, date] of [['shiji', 'shiji', '2026-12-28'], ['ky', 'ky', '2026-12-28'], ['nextShiji', 'shiji', '2026-12-29']]) {
    await fbtn(k).click();
    const made = (await hs()).docs.at(-1);
    assert.deepEqual([made.tpl, made.cur.body.date], [tpl, date]);
    assert.equal(await h.locator('.modal .head b').last().innerText(), made.title);
    await h.locator('.modal .head .x').last().click();
  }
  assert.equal((await hs()).docs.length, nDocs + 3);
  await fbtn('shiji').click(); assert.match(await h.locator('.modal .head b').last().innerText(), /作業指示書/); await h.locator('.modal .head .x').last().click();
  assert.equal((await hs()).docs.length, nDocs + 3);
  assert.deepEqual(await flow(), ['done shiji:done ky:done', 'yet photo:opt progress:yet', 'yet daily:yet', 'now report:yet nextShiji:done']);
  // 日報：無ければ作って開く（前の日報から引き継ぐ）。あれば、それを開く
  await fbtn('daily').click();
  assert.equal(await onTab(), 'daily');
  const sd = await hs();
  assert.deepEqual(sd.daily.map(d => d.date).sort(), ['2026-12-26', '2026-12-28']);
  const [dOld, dNew] = ['2026-12-26', '2026-12-28'].map(x => sd.daily.find(d => d.date === x));
  assert.equal(await h.inputValue('#dailySel'), dNew.id);
  assert.deepEqual(dNew.workers.map(w => w.name), dOld.workers.map(w => w.name)); assert.ok(dNew.workers.length > 0);
  assert.match(await h.locator('#toasts .toast').last().innerText(), /今日の日報を作りました（12\/26（土）の日報から、設備名称と作業者を引き継いでいます）/);
  await go('home');
  assert.equal(await fbtn('daily').getAttribute('data-state'), 'doing'); assert.match(await fbtn('daily').innerText(), /書きかけ/);
  assert.deepEqual(await h.locator('#homeTasks [data-kind]').evaluateAll(els => els.map(e => e.dataset.kind)), ['dailyMissing', 'overdue', 'late', 'next']);
  await fbtn('daily').click();
  assert.equal((await hs()).daily.length, 2);                               // 2つ目は作らない
  assert.equal(await h.inputValue('#dailySel'), dNew.id);
  // 写真を入れる：今日の日報の、写真の所へ
  await h.selectOption('#dailySel', dOld.id);
  await go('home'); await fbtn('photo').click();
  assert.equal(await onTab(), 'daily'); assert.equal(await h.inputValue('#dailySel'), dNew.id);
  await h.waitForFunction(() => document.activeElement?.dataset?.act === 'photoAdd');
  const vb = await h.locator('#dailyPhotos').boundingBox();
  assert.ok(vb.y >= 0 && vb.y < 860, JSON.stringify(vb));
  // 作業の進捗：今日の日報の、進捗の欄へ。入れると「できた」になる
  await go('home'); await fbtn('progress').click();
  assert.equal(await onTab(), 'daily'); await h.waitForFunction(() => document.activeElement?.closest('.card')?.querySelector('h3')?.textContent.startsWith('工程表の作業'));
  // 報告メール・工程表・行から各タブへ
  await go('home'); await fbtn('report').click();
  assert.equal(await h.locator('.modal .head b').last().innerText(), '報告メール');
  await h.locator('.modal').last().getByRole('button', { name: '本文をコピー' }).click();   // 文を作った時刻が、今日の日報に残る
  await h.locator('.modal .head .x').last().click();
  assert.equal(await fbtn('report').getAttribute('data-state'), 'done'); assert.match(await fbtn('report').innerText(), /作成 \d+:\d\d/);
  assert.ok((await hs()).daily.find(x => x.id === dNew.id).mailed && !(await hs()).daily.find(x => x.id === dOld.id).mailed);
  await h.click('[data-act="homeToSched"]'); assert.equal(await onTab(), 'sched');
  await go('home'); await h.click('#homeTasks [data-kind="overdue"]'); assert.equal(await onTab(), 'todo');
  await go('home'); await h.click('#homeTasks [data-kind="dailyMissing"]'); assert.equal(await onTab(), 'daily'); assert.equal((await hs()).daily.length, 2);
  await go('home'); await h.locator('#homeDocs [data-doc]').first().click(); assert.equal(await onTab(), 'shiryo');
  ok('ホーム：今日の流れ（作業指示書・KYシート・写真・進捗・日報・報告メール・つぎの作業指示書）から、作る・開く。行を押して各タブへ行ける');

  // 開き直すと、ホームで開く。新しい現場は、現場情報で開き、ホームには「まず入れるもの」が出る
  await h.evaluate(() => window.__sekou.flush());
  await h.reload(); await h.waitForFunction(() => window.__sekou);
  assert.equal(await onTab(), 'home'); assert.equal(await h.locator('#homeState').innerText(), '3日目／全10日');
  await h.click('#side [data-act="newSite"]');
  assert.equal(await onTab(), 'info');
  await go('home');
  assert.deepEqual(await h.locator('#homeTasks [data-kind]').evaluateAll(els => els.map(e => e.dataset.kind)), ['info', 'sched']);
  assert.equal(await h.locator('#homeSite .gauge-none').count(), 1); assert.equal(await h.locator('#homeContact').count(), 0);
  await h.click('#homeTasks [data-kind="info"]'); assert.equal(await onTab(), 'info');
  await h.selectOption('#siteSel', { index: 0 }); await go('info');
  await h.click('#view [data-act="infoPrint"]');
  assert.deepEqual(await h.locator('.modal .paper table.kv').evaluateAll(els => [...new Set(els.map(e => getComputedStyle(e).display))]), ['table']);   // 画面のスタイル（ホームの連絡先）が、帳票の表に当たっていない
  await h.locator('.modal .head .x').last().click();
  ok('ホーム：開き直すとホームで開く。新しい現場は現場情報で開き、ホームには、まず入れるもの（現場情報・工程表）が出る');

  // 左メニュー：項目の横の印、たたむ、現場の切り替え
  await h.selectOption('#siteSel', { index: 0 });
  await go('home');
  const box = sel => h.locator(sel).boundingBox();
  const [sb, tb, vw] = [await box('#side'), await box('#top'), await box('#view')];
  assert.ok(sb.x === 14 && sb.height === 832 && tb.x === sb.x + sb.width + 14 && vw.x === tb.x && vw.y >= tb.y + tb.height - 1, JSON.stringify([sb, tb, vw]));
  assert.equal(await h.locator('#pageName').innerText(), 'ホーム');
  assert.match(await h.locator('#siteName').innerText(), /サンプル物流株式会社/);
  const mark = async k => { const m = h.locator(`#tabs [data-tab="${k}"] .mark`); return (await m.isVisible()) ? [await m.innerText(), await m.getAttribute('class')] : null; };
  assert.deepEqual([await mark('sched'), await mark('daily'), await mark('todo'), await mark('shiryo'), await mark('zumen'), await mark('home')],
    [['遅れ 4', 'mark m-bad'], ['未作成 1日', 'mark m-bad'], ['期限切れ 1', 'mark m-bad'], ['6', 'mark'], null, null]);
  // 工程表：作業の表の右に、日付の位置に合った棒が出る。印は、直すとすぐ変わる
  await go('sched');
  const bars = () => h.evaluate(() => { const days = [...document.querySelectorAll('.gdays > span')].map(x => x.getBoundingClientRect()); return [...document.querySelectorAll('.gcard tbody tr')].map(tr => ['bp', 'ba'].map(c => { const b = tr.querySelector('.' + c)?.getBoundingClientRect(); if (!b) return ''; const a = days.findIndex(d => Math.abs(d.left - b.left) < 2), z = days.findIndex(d => Math.abs(d.right - b.right) < 2); return `${a}-${z}`; })); });
  const b0 = await bars();
  assert.deepEqual([b0[0], b0[1], b0[2], b0[10]], [['0-0', '0-0'], ['0-1', '0-2'], ['1-3', ''], ['9-9', '']]);   // 搬入 12/26、レール交換 12/26〜27、従動側 12/27〜29、立会 1/4
  assert.deepEqual(await h.evaluate(() => { const s = document.querySelector('.gcard .scroll'); return s.scrollWidth <= s.clientWidth; }), true, '10日の工程は、横に送らずに棒まで見える');
  const row = h.locator('.gcard tbody tr');
  await row.nth(2).locator('[aria-label="終了日"]').fill('2026-12-30');
  assert.deepEqual((await bars())[2], ['1-4', '']);
  await row.nth(2).locator('[aria-label="進捗率(%)"]').fill('100');
  assert.equal(await row.nth(2).locator('td.calc:not(.actd)').innerText(), '完了');
  await h.waitForFunction(() => document.querySelector('#tabs [data-tab="sched"] .mark').textContent === '遅れ 3');
  // 基準日は、いつも今日。別の日を選ぶと知らせて、押すと今日に戻る
  assert.equal(await h.inputValue('#schedBase'), '2026-12-28'); await h.fill('#schedBase', '2026-12-26');
  assert.match(await h.locator('#schedBaseHint').innerText(), /今日は 12\/28/);
  assert.equal(await row.nth(3).locator('td.calc:not(.actd)').innerText(), '未着手');
  await h.click('[data-act="schedBaseToday"]');
  assert.match(await h.locator('#schedBaseHint').innerText(), /^（今日）$/);
  assert.equal(await row.nth(3).locator('td.calc:not(.actd)').innerText(), '遅延');
  assert.match((await h.locator('#schedKpi').innerText()).replace(/\s+/g, ' '), /遅延工程 3件/);
  // ふだん隠している列
  assert.equal(await h.locator('.gcard [aria-label="実績の開始"]').count(), 0);
  await h.click('[data-act="schedMore"]');
  assert.equal(await h.locator('.gcard [aria-label="実績の開始"]').count(), 11); assert.equal(await h.locator('.gcard [aria-label="人員(人/日)"]').count(), 11);
  if (out) await h.screenshot({ path: join(out, 'v129_sched_more.png') });
  await h.click('[data-act="schedMore"]');
  assert.equal(await h.locator('.gcard [aria-label="実績の開始"]').count(), 0);
  if (out) await h.screenshot({ path: join(out, 'v129_sched.png') });
  // たたむ：絵だけの細い帯になり、開き直しても覚えている
  await h.click('#foldBtn');
  assert.equal((await box('#side')).width, 64); assert.equal((await box('#view')).x, 92);
  assert.equal(await h.locator('#tabs [data-tab="sched"]').getAttribute('title'), '工程表'); assert.equal(await h.locator('#foldBtn').getAttribute('aria-label'), 'メニューを広げる');
  await go('todo'); assert.equal(await onTab(), 'todo');
  if (out) await h.screenshot({ path: join(out, 'v129_fold.png') });
  await h.evaluate(() => window.__sekou.flush()); await h.reload(); await h.waitForFunction(() => window.__sekou);
  assert.equal((await box('#side')).width, 64);
  await h.click('#foldBtn'); assert.equal((await box('#side')).width, 228);
  // 低い画面でも、いちばん下のボタンまで届く
  await h.setViewportSize({ width: 1280, height: 560 });
  await h.locator('#side [data-act="saveAll"]').scrollIntoViewIfNeeded(); assert.ok((await box('#side [data-act="saveAll"]')).y < 560);
  await h.setViewportSize({ width: 1366, height: 860 });
  ok('左メニュー：いまの現場・画面の切り替え・印（遅れ・日報・期限切れ・件数）。工程表は、作業の表の右に棒が出て、直すとすぐ動く。メニューをたためる');

  // スマホの幅：メニューは上に移り、現場の作成・現場ファイルは「メニュー」にたたむ。保存・報告は、いつも出る。横にはみ出さない
  await h.selectOption('#siteSel', { index: 0 });
  await go('home');
  assert.equal(await h.locator('#menuBtn').isVisible(), false); assert.equal(await h.locator('#top [data-act="save"]').isVisible(), true);
  await h.setViewportSize({ width: 390, height: 800 });
  assert.equal(await h.locator('#menuBtn').isVisible(), true); assert.equal(await h.locator('#side [data-act="open"]').isVisible(), false);
  for (const a of ['save', 'report']) assert.equal(await h.locator(`#top [data-act="${a}"]`).isVisible(), true);
  assert.equal(await h.locator('#siteSel').isVisible(), true);
  const topH = (await h.locator('#view').boundingBox()).y;
  assert.ok(topH < 150, `中身の始まる高さ ${topH}`);
  for (const k of ['home', 'info', 'sched', 'daily', 'todo', 'zumen', 'shiryo', 'help']) {
    await go(k);
    const over = await h.evaluate(() => [document.documentElement.scrollWidth, document.getElementById('view').scrollWidth, document.getElementById('view').clientWidth]);
    assert.ok(over[0] <= 390 && over[1] <= over[2], `${k}：横にはみ出している ${JSON.stringify(over)}`);
  }
  await go('home');
  if (out) await h.screenshot({ path: join(out, 'v126_home_sp.png') });
  await h.click('#menuBtn');
  assert.equal(await h.locator('#menuBtn').getAttribute('aria-expanded'), 'true');
  for (const a of ['newSite', 'open', 'save', 'saveAll', 'report']) assert.equal(await h.locator(`#side [data-act="${a}"], #top [data-act="${a}"]`).isVisible(), true, a);
  await h.click('#menuBtn');
  assert.equal(await h.locator('#side [data-act="open"]').isVisible(), false);
  ok('ホーム：スマホの幅では、メニューが上に移り、現場ファイルのボタンを「メニュー」にたたみ、どのタブも横にはみ出さない');
  await cH.close();
}

// Ver1.37：すりガラスの画面。背景の絵のいちばん明るい所・暗い所のどちらに重なっても、文字が読める（コントラスト 4.5 以上）
if (part(3)) {
  const measure = () => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const memo = new Map();
    const rgba = c => { if (!memo.has(c)) memo.set(c, read(c)); return memo.get(c); };
    const read = c => { cv.canvas.width = cv.canvas.height = 1; cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3]));
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const base = window.__bg.map(c => over(rgba(getComputedStyle(document.documentElement).getPropertyValue('--veil').trim()), c));   // 背景の絵（明・暗）に、暗い画面のときの幕を重ねた色
    const bad = new Map(); let count = 0;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const el = n.parentElement;
      if (!n.data.trim() || el.closest('script, style, svg, option, select, .paper, .rp, #toasts, #printArea, .sr, :disabled')) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      const chain = []; for (let e = el; e && e !== document.body; e = e.parentElement) chain.push(e);
      if (chain.some(e => getComputedStyle(e).display === 'none')) continue;
      chain.reverse(); const cols = base.map(b => chain.reduce((a, e) => over(rgba(getComputedStyle(e, '::before').position === 'absolute' && e.matches('#tabs .on') ? getComputedStyle(e, '::before').backgroundColor : getComputedStyle(e).backgroundColor), a), b));
      const fg = rgba(getComputedStyle(el).color), min = Math.min(...cols.map(c => ratio(over(fg, c), c)));
      count++; if (min < 4.5) bad.set(`${el.tagName.toLowerCase()}.${el.className}「${n.data.trim().slice(0, 14)}」`, +min.toFixed(2));
    }
    return { bad: [...bad].slice(0, 25), count };
  };
  await Promise.all([['light', 1366], ['dark', 1366], ['light', 390], ['dark', 390]].map(async ([colorScheme, width]) => {
    const c = await browser.newContext({ viewport: { width, height: 860 }, colorScheme, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    const g = await c.newPage(); g.setDefaultTimeout(6000);
    g.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await g.clock.setFixedTime(new Date('2026-12-28T09:00:00+09:00'));
    await g.goto(url); await g.waitForFunction(() => window.__sekou);
    const range = await g.evaluate(async () => {                                   // 背景の絵の、いちばん暗い所と明るい所
      const src = /url\("(data:image\/webp[^"]+)"\)/.exec(getComputedStyle(document.body).backgroundImage)?.[1]; if (!src) return null;
      const im = new Image(); im.src = src; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, im.width, im.height).data; let lo = [255, 255, 255], hi = [0, 0, 0]; const l = c => c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07;
      for (let i = 0; i < d.length; i += 4) { const c = [d[i], d[i + 1], d[i + 2]]; if (l(c) < l(lo)) lo = c; if (l(c) > l(hi)) hi = c; }
      window.__bg = [lo, hi]; return window.__bg;
    });
    assert.ok(range, '背景に、絵が入っている');
    const first = await g.evaluate(measure); assert.deepEqual(first.bad, [], `はじめの画面 ${colorScheme} ${width}`);
    await g.evaluate(() => window.__sekou.ctx.addSample());
    for (const k of ['home', 'sched', 'daily', 'shiryo', 'album', 'zumen', 'todo', 'info', 'help', 'set']) {
      await tabTo(g, k);
      const r = await g.evaluate(measure);
      assert.ok(r.count > (width === 390 ? 15 : 20), `${k}：文字を ${r.count} か所しか調べていない`);
      assert.deepEqual(r.bad, [], `${k} ${colorScheme} ${width}：読みにくい文字`);
    }
    if (width > 1000) {
      await tabTo(g, 'home');
      const a = await g.evaluate(() => ['#side', '.home .hero', '.card'].map(q => +(/[\d.]+(?=\))/.exec(getComputedStyle(document.querySelector(q)).backgroundColor)?.[0])));
      assert.ok(a.every(v => v > 0.5 && v < 1), `枠は、背景が透ける ${a}`);
      await tabTo(g, 'sched');
      const td = await g.evaluate(() => getComputedStyle(document.querySelector('.gcard td.stick')).backgroundColor);
      assert.match(td, /^rgb\(/, '左に固定する列は、下の棒が透けない');
    }
    // 設定の「色合い」「背景」を、どれに替えても読める（色合いは、絵の明るさを変えずに、色だけを替える）
    for (const tone of ['blue', 'green', 'purple', 'brown', 'gray', 'teal']) for (const bg of ['pic', 'plain']) {
      await g.evaluate(([tone, bg, lohi]) => {
        window.__sekou.setPrefs({ tone, bg });
        const cs = getComputedStyle(document.documentElement), x = document.createElement('canvas').getContext('2d');
        const paint = c => { x.globalCompositeOperation = 'source-over'; x.fillStyle = Array.isArray(c) ? `rgb(${c})` : c; x.fillRect(0, 0, 1, 1); x.globalCompositeOperation = 'color'; x.fillStyle = cs.getPropertyValue('--tint'); x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        window.__bg = (bg === 'pic' ? lohi : [getComputedStyle(document.body).backgroundColor]).map(paint);
      }, [tone, bg, range]);
      for (const k of ['home', 'sched', 'daily', 'todo', 'set']) {
        await g.evaluate(k => document.querySelector(`#tabs [data-tab="${k}"]`).click(), k);
        assert.deepEqual((await g.evaluate(measure)).bad, [], `${k} ${colorScheme} ${width} ${tone} ${bg}：読みにくい文字`);
      }
    }
    await c.close();
  }));
  ok('画面（すりガラス）：明るい設定・暗い設定、パソコン・スマホの幅で、背景のどこに重なっても文字が読める');
}

// Ver1.37：動き。画面を切り替えたときだけ、枠が順に出て、数字が数え上がる。入力の途中の描き直しでは動かない
if (part(3)) {
  const open = async reducedMotion => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, reducedMotion, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    const g = await c.newPage(); g.setDefaultTimeout(6000); g.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await g.goto(url); await g.waitForFunction(() => window.__sekou);
    await g.evaluate(s => window.__sekou.addSite(s), FIX);
    return g;
  };
  // 切り替えたその瞬間の、動いている物。ios は、枠ごとの待ち時間
  const click = (g, k) => g.evaluate(t => {
    const kpi = () => [...document.querySelectorAll('#homeKpi b')].map(b => b.textContent);
    document.querySelector(`#tabs [data-tab="${t}"]`).click();
    const run = document.getAnimations().filter(a => a.effect.target?.closest?.('#view, #tabs'));
    return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => res({ n: run.length, cards: run.filter(a => a.effect.target.matches('.hero, .card')).map(a => a.effect.getTiming().delay), pill: run.some(a => a.effect.pseudoElement === '::before'), end: Math.max(0, ...run.map(a => a.effect.getComputedTiming().endTime)), kpi: kpi() }))));
  }, k);
  const g = await open('no-preference');
  await g.waitForTimeout(1800);
  await click(g, 'sched'); await g.waitForTimeout(1800);
  const a = await click(g, 'home');
  assert.ok(a.cards.length >= 3 && a.cards.every((d, i) => !i || d > a.cards[i - 1]), `枠は、順に出る ${a.cards}`);
  assert.equal(a.pill, true, 'メニューの白い札が動く'); assert.ok(a.end <= 1900, `動きは2秒以内に終わる ${a.end}`);
  await g.waitForTimeout(1900);
  const kpi = () => g.locator('#homeKpi b').allTextContents();
  const last = await kpi();
  assert.deepEqual(a.kpi, last, '数の字は、はじめから正しい（桁は、上に重ねて回す。Ver1.73 の確認を見る）');
  assert.equal(await g.evaluate(() => document.getAnimations().length), 0, '終わったら、何も動いていない');
  assert.equal(await g.evaluate(() => { window.__sekou.ctx.render(); return document.getAnimations().length; }), 0, '描き直しでは、動かない');
  assert.deepEqual(await kpi(), last, '数え終わりの数字は、もとの数字と同じ');
  // 印刷：画面の背景の絵と、まわりのあきは、紙に出さない
  await g.emulateMedia({ media: 'print' });
  assert.deepEqual(await g.evaluate(() => { const c = getComputedStyle(document.body); return [c.backgroundImage, c.backgroundColor, c.padding]; }), ['none', 'rgb(255, 255, 255)', '0px']);
  await g.emulateMedia({ media: 'screen' });
  // 動いている間も、押せる
  await click(g, 'todo'); await g.evaluate(() => document.querySelector('#view button').click()); 
  await g.context().close();
  const q = await open('reduce'); await click(q, 'sched');
  const b = await click(q, 'home');
  assert.equal(b.n, 0, '「視覚効果を減らす」設定では、動かない'); assert.deepEqual(b.kpi, last);
  await q.context().close();
  ok('画面の動き：切り替えたときだけ、枠・数字・棒が順に出て、2秒以内に終わる。入力の描き直しや「視覚効果を減らす」設定では動かない');
}

// Ver1.42：設定。明るさ・色合い・背景・文字の大きさ・動き・はじめの画面・報告メール
if (part(2)) {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, colorScheme: 'light', reducedMotion: 'no-preference', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(6000); g.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const root = () => g.evaluate(() => { const d = document.documentElement; return { ...d.dataset }; });
  const pick = async (k, v) => { await g.locator(`#view input[name="${k}"][value="${v}"]`).check({ force: true }); if (k === 'theme') { await g.waitForFunction(v => document.documentElement.dataset.theme === v, v); await g.waitForFunction(() => !document.documentElement.matches(':active-view-transition')); } };   // 明るさは、丸く広がって替わる（広がっている間は、ブラウザが押すのを受け取らない）
  const css = (q, p) => g.evaluate(([q, p]) => getComputedStyle(document.querySelector(q)).getPropertyValue(p), [q, p]);
  const goTab = k => tabTo(g, k);
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  assert.deepEqual(await g.locator('#tabs button').evaluateAll(bs => bs.slice(-2).map(b => b.dataset.tab)), ['help', 'set'], '「使い方」の下に「設定」');
  await goTab('set');                                                             // 現場が無くても開ける
  assert.equal(await g.locator('#pageName').textContent(), '設定');
  // 明るさ：自動は PC に合わせる（開いたままでも追いかける）。選んだら、そちらが優先
  assert.equal((await root()).theme, 'light');
  await g.emulateMedia({ colorScheme: 'dark' }); await g.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const darkInk = await css('body', 'color');
  await pick('theme', 'light'); assert.equal((await root()).theme, 'light'); assert.notEqual(await css('body', 'color'), darkInk);
  await g.emulateMedia({ colorScheme: 'light' });
  await pick('theme', 'dark'); assert.equal(await css('body', 'color'), darkInk);
  // 色合い・背景
  const acc = await css('html', '--accent'); await pick('tone', 'green'); assert.notEqual(await css('html', '--accent'), acc);
  assert.match(await css('body', 'background-image'), /image\/webp/); await pick('bg', 'plain'); assert.doesNotMatch(await css('body', 'background-image'), /image\/webp/);
  // 文字の大きさ
  const wide = () => g.evaluate(() => document.querySelector('#top h1').getBoundingClientRect().height);
  const h0 = await wide(); await pick('size', 'xl'); assert.ok(await wide() > h0 * 1.2, '文字が大きくなる');
  // 動き
  await g.waitForTimeout(700); await pick('motion', 'off');
  await goTab('help'); assert.equal(await g.evaluate(() => document.getAnimations().length), 0, '「なし」なら動かない'); await goTab('set');
  // はじめに開く画面、報告メール
  await pick('start', 'sched'); await pick('ask', 'off');
  await g.locator('#view [aria-label="送信者"]').fill('検査 三郎');
  await g.locator('#view [aria-label="本文が長いとき"]').selectOption('paste');
  await g.evaluate(s => window.__sekou.addSite(s), FIX);
  await g.waitForFunction(() => /保存済み/.test(document.getElementById('status').textContent));
  await g.reload(); await g.waitForFunction(() => window.__sekou);
  assert.deepEqual(await root(), { theme: 'dark', tone: 'green', bg: 'plain', motion: 'off' }, '次に開いても、同じ設定');
  assert.equal(await g.locator('#pageName').textContent(), '工程表');
  assert.deepEqual(await g.evaluate(() => [window.__sekou.ctx.store.sender, window.__sekou.ctx.store.mailLong]), ['検査 三郎', 'paste']);
  // いちばん大きい文字でも、画面が横にはみ出さない
  for (const width of [1366, 1100, 390, 360]) {
    await g.setViewportSize({ width, height: 860 });
    for (const k of ['home', 'sched', 'daily', 'shiryo', 'album', 'zumen', 'todo', 'info', 'help', 'set']) {
      await goTab(k);
      const o = await g.evaluate(() => [document.documentElement.scrollWidth - innerWidth, view.scrollWidth - view.clientWidth, document.getElementById('side').getBoundingClientRect().right - document.getElementById('view').getBoundingClientRect().left]);
      assert.ok(o[0] <= 1 && o[1] <= 1 && (width < 1001 || o[2] <= 0), `${k} ${width}：はみ出し ${o}`);
    }
  }
  await g.setViewportSize({ width: 1366, height: 860 });
  // 帳票には、画面の設定が及ばない（文字の色・大きさ・地の色）
  const paper = () => g.evaluate(() => { window.print = () => {}; document.querySelector('.foot button.primary').click(); const a = document.getElementById('printArea'); a.style.display = 'block'; const t = a.querySelector('table'), cs = getComputedStyle(t.querySelector('td')); const r = [t.getBoundingClientRect().width, t.getBoundingClientRect().height, cs.color, cs.backgroundColor, cs.fontSize]; a.style.display = ''; return r; });
  const openInfo = async () => { await goTab('info'); await g.locator('#view button', { hasText: '印刷・PDF' }).first().click(); await g.waitForSelector('.dlg .paper'); };
  await openInfo(); const p1 = await paper(); await g.keyboard.press('Escape');
  // 「保存」のあとに、送信者の画面を出さない
  const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 40000 }), g.click('[data-act="save"]')]); assert.match(dl.suggestedFilename(), /\.zip$/);
  await g.waitForSelector('.toast >> text=書き出しました'); assert.equal(await g.locator('.dlg').count(), 0);
  // 標準に戻す（送信者の名前は残す）
  await goTab('set'); await g.click('[data-act="prefsReset"]');
  assert.deepEqual(await root(), { theme: 'light', tone: 'teal', bg: 'pic', motion: 'on' }); assert.equal(await g.locator('input[name="size"][value="m"]').isChecked(), true);
  assert.equal(await g.locator('#view [aria-label="送信者"]').inputValue(), '検査 三郎');
  await openInfo(); assert.deepEqual(await paper(), p1, '帳票は、設定を替えても同じ');
  await c.close();
  ok('設定：明るさ・色合い・背景・文字の大きさ・動き・はじめの画面・報告メールを替えられ、次に開いても残る。帳票は変わらない');
}

// ── Ver1.43：レビューの指摘（写真つきの現場を別の現場として追加・二重押し・保存の途中・更新日・画面の切り替えでの保存） ──
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(6000); g.on('pageerror', e => errors.push('v143: ' + e.message));
  await g.addInitScript(() => { window.__url = { made: 0, freed: 0 }; const mk = URL.createObjectURL, fr = URL.revokeObjectURL; URL.createObjectURL = b => { window.__url.made++; return mk.call(URL, b); }; URL.revokeObjectURL = u => { window.__url.freed++; return fr.call(URL, u); }; });
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const st = f => g.evaluate(f), goTab = k => tabTo(g, k);
  await g.evaluate(s => window.__sekou.addSite(s), FIX);
  // 日報と作業報告書に、写真を入れる
  const png = join(tmp, 'v143.png');
  writeFileSync(png, Buffer.from(await st(async () => { const v = document.createElement('canvas'); v.width = 400; v.height = 300; const x = v.getContext('2d'); x.fillStyle = '#28a'; x.fillRect(0, 0, 400, 300); return [...new Uint8Array(await (await new Promise(r => v.toBlob(r))).arrayBuffer())]; })));
  await st(() => { const s = window.__sekou.ctx.site; s.info.sekosha = 'サンプル電機'; s.daily[0].workers = []; const h = s.schedules.find(x => x.unit === 'hour'); h.name = '工程表（時間刻み）'; for (const x of h.crew) x.cars = '要確認'; });
  await goTab('daily');
  assert.match(await g.locator('#dailyPlan h4').innerText(), /^工程表（時間刻み）の、この日の予定$/); assert.match(await g.locator('#dailyPlan').innerText(), /6人　車両 要確認(?!台)/);
  await g.locator('#view button', { hasText: '作業者を追加' }).click(); assert.equal(await g.locator('#view [aria-label="会社"]').last().inputValue(), 'サンプル電機', '作業者の会社は、現場情報の施工者');
  await g.locator('#dailyPhotos input[type=file]').setInputFiles([png]); await g.waitForSelector('#dailyPhotos figure img');
  await g.waitForFunction(() => window.__url.made > 0 && window.__url.made === window.__url.freed);
  for (let k = 0; k < 3; k++) { await goTab('info'); await goTab('daily'); await g.waitForFunction(() => { const i = document.querySelector('#dailyPhotos img'); return i && i.complete && i.naturalWidth === 400; }); }
  await g.waitForFunction(() => window.__url.made === window.__url.freed);
  await goTab('shiryo'); await g.click('[data-act="docTpl"]'); await g.locator('.modal select').first().selectOption('houkoku'); await g.locator('.modal .foot button', { hasText: '作る' }).click();
  await g.locator('#hkPhotos input[type=file]').setInputFiles([png]); await g.waitForSelector('#hkPhotos figure img');
  // 「Excel」の二重押し：ファイルは1つ。失敗したら、画面に知らせる
  let dls = 0; g.on('download', () => dls++);
  await g.evaluate(() => { const b = [...document.querySelectorAll('.modal .foot button')].find(x => x.textContent === 'Excel'); b.click(); b.click(); b.click(); });
  await g.waitForEvent('download', { timeout: 20000 }); await g.waitForTimeout(800); assert.equal(dls, 1, '1回だけ出る');
  await g.evaluate(() => { window.__x = window.__sekou.ctx.xlsx; window.__sekou.ctx.xlsx = async () => { throw new Error('わざと失敗'); }; });
  await g.locator('.modal .foot button', { hasText: 'Excel' }).click(); await g.waitForSelector('.toast.err >> text=わざと失敗'); await st(() => { window.__sekou.ctx.xlsx = window.__x; });
  await g.locator('.modal .foot button', { hasText: '閉じる' }).click();
  // 1280 の幅でも、施工資料の表のボタンが全部見える
  const cut = await st(() => { const b = document.querySelector('#view table.docs').closest('.scroll'); return b.scrollWidth - b.clientWidth; }); assert.ok(cut <= 1, `1280 の幅で、表が ${cut}px はみ出す`);
  // 保存の途中：×・Esc で閉じない。もう一度押しても、重ねて始めない
  const [zipDl] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), (async () => {
    await g.click('[data-act="save"]'); await g.waitForSelector('#saveProg'); assert.equal(await g.locator('.modal .head .x').count(), 0);
    await g.keyboard.press('Escape'); assert.equal(await g.locator('#saveProg').count(), 1);
    await g.evaluate(() => { document.querySelector('[data-act="save"]').click(); document.querySelector('[data-act="saveAll"]').click(); }); assert.equal(await g.locator('#saveProg').count(), 1);
  })()]);
  const zipPath = join(tmp, 'v143.zip'); await zipDl.saveAs(zipPath); await g.waitForSelector('.modal [aria-label="送信者"]'); await g.waitForTimeout(500); assert.equal(dls, 2);
  await g.locator('.modal .foot button', { hasText: '閉じる' }).click();
  // 別の現場として追加：写真の id を振り直し、写真も写す。元の現場を消しても、残る
  const ids = () => st(() => { const s = window.__sekou.ctx.site; return [s.daily[0].photos[0].id, s.docs.at(-1).cur.body.photos[0].id]; });
  const before = await ids();
  const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('[data-act="open"]')]); await fc.setFiles(zipPath);
  await g.locator('.modal .foot button', { hasText: '別の現場として追加する' }).click(); await g.waitForFunction(() => window.__sekou.ctx.store.sites.length === 2);
  const after = await ids(); assert.ok(after.every(x => !before.includes(x)), '写真の id が、元の現場と別になる');
  await g.waitForFunction(() => !document.querySelector('.modal')); await st(() => { const { store } = window.__sekou.ctx; store.cur = store.sites[0].id; }); await goTab('home');
  await delSite(g); await g.locator('.modal .foot button', { hasText: '削除する' }).click(); await g.waitForFunction(() => window.__sekou.ctx.store.sites.length === 1);
  await goTab('daily'); await g.waitForFunction(() => document.querySelector('#dailyPhotos img')?.naturalWidth === 400);
  // 報告メールの設定を変えても、現場の更新日は変わらない
  await st(() => { window.__sekou.ctx.site.updated = '2026-01-01'; }); await goTab('set'); await g.locator('#view [aria-label="送信者"]').fill('検査 三郎');
  await g.waitForFunction(() => /保存済み/.test(document.getElementById('status').textContent)); assert.deepEqual(await st(() => [window.__sekou.ctx.site.updated, window.__sekou.ctx.store.sender]), ['2026-01-01', '検査 三郎']);
  // 入力してすぐ画面を替えたら、待たずに保存する
  await goTab('info'); const rev = await st(() => window.__sekou.ctx.store.rev);
  const wait = await g.evaluate(async rev => { const i = document.querySelector('#view [aria-label="工事名称"]'); i.value = '替えた名前'; i.dispatchEvent(new Event('input')); const t = performance.now(); document.querySelector('#tabs [data-tab="todo"]').click(); while (window.__sekou.ctx.store.rev === rev) await new Promise(r => setTimeout(r, 5)); return performance.now() - t; }, rev);
  assert.ok(wait < 350, `すぐ保存する（${Math.round(wait)}ms）`);
  await c.close();
  ok('レビューの指摘：写真つきの現場を別の現場として追加できる。出力の二重押し・保存の途中の操作・更新日・画面を替えたときの保存');
}

// Ver1.44：日程をまとめてずらす・ひな型・全現場・日報の候補・バックアップの知らせ
if (part(3)) {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(8000); g.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await g.clock.setFixedTime(new Date('2026-12-26T09:00:00+09:00'));
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const st = f => g.evaluate(f), goTab = k => tabTo(g, k), foot = t => g.locator('.modal .foot button', { hasText: t }).click();
  await g.evaluate(s => window.__sekou.addSite(s, 'home'), FIX);
  assert.equal(await g.locator('#tabs [data-tab="all"]').count(), 0, '現場が1つなら「全現場」は出さない');
  // 日程をずらす：選んだ作業だけ。取りやめれば変わらない
  await goTab('sched'); const plan = () => st(() => { const { ctx } = window.__sekou, s = ctx.site.schedules.find(x => x.id === ctx.ui.sched) || ctx.site.schedules[0]; return s.tasks.map(t => [t.name, t.sd, t.ed]); });
  const p0 = await plan(); await g.click('[data-act="schedSlide"]');
  assert.ok(await g.locator('#slideList tbody tr').count() >= 2); await foot('やめる'); assert.deepEqual(await plan(), p0);
  await g.click('[data-act="schedSlide"]'); if (await g.locator('[aria-label="休みを飛ばす"]').isChecked()) await g.locator('[aria-label="休みを飛ばす"]').uncheck();
  await g.locator('[aria-label="ずらす日数"]').fill('3'); assert.match(await g.locator('#slideList .warnline').innerText(), /工期の終わり/);
  const last = g.locator('#slideList tbody tr').last(), nm = await last.locator('td').nth(1).innerText(); await last.locator('input').uncheck(); const n = await g.locator('#slideList tbody input:checked').count();
  await foot('ずらす'); await g.waitForSelector(`.toast >> text=${n} 件の作業`);
  const p1 = await plan(), moved = p1.filter((x, k) => x[2] !== p0[k][2] || x[1] !== p0[k][1]); assert.equal(moved.length, n); assert.ok(!moved.some(x => x[0] === nm));
  assert.equal(await g.locator('.gantt').first().isVisible().catch(() => true), true);
  // 日報：天気は1回で選べて、もう一度押すと空に戻る。会社・氏名は候補が出る
  await goTab('daily'); const w = () => st(() => { const { ctx } = window.__sekou; return (ctx.site.daily.find(d => d.id === ctx.ui.daily) || ctx.site.daily[0]).weather; });
  const chip = t => g.locator('#view [aria-label="天気"] button', { hasText: new RegExp(`^${t}$`) });
  await chip('晴のち雨').click(); assert.equal(await chip('晴のち雨').getAttribute('aria-pressed'), 'true'); assert.equal(await g.locator('#view [aria-label="天気"] [aria-pressed="true"]').count(), 1); assert.equal(await w(), '晴のち雨');
  await chip('晴のち雨').click(); assert.equal(await w(), ''); await chip('曇').click();
  assert.ok(await st(() => document.querySelectorAll('#dl-name option').length > 0 && document.querySelector('#view [aria-label="氏名"]').list?.id === 'dl-name'));
  // ひな型：新しい現場ができて、元は変わらない
  const o = await st(() => JSON.stringify(window.__sekou.ctx.site)); await goTab('info'); await g.click('[data-act="infoCopy"]');
  await g.locator('.modal [aria-label="客先名称"], .modal .fld:has-text("客先名称") input').first().fill('株式会社見本'); await g.locator('.modal .fld:has-text("工期（開始）") input').fill('2027-02-01'); await foot('新しい現場を作る');
  assert.deepEqual(await st(() => { const s = window.__sekou.ctx.site; return [window.__sekou.ctx.store.sites.length, s.info.kyaku, s.info.from, s.daily.length, s.todos.length]; }), [2, '株式会社見本', '2027-02-01', 0, 0]);
  assert.equal(await st(() => JSON.stringify(window.__sekou.ctx.store.sites[0])), o);
  // 全現場：2つ目から出る。押すと、その現場の画面が開く
  await goTab('all'); assert.equal(await g.locator('.board').count(), 2);
  await g.locator('.board').first().locator('[data-go="todo"]').click(); assert.equal(await g.locator('#pageName').textContent(), 'TODO'); assert.equal(await st(() => window.__sekou.ctx.site.info.koji), JSON.parse(o).info.koji);
  await goTab('all'); assert.ok(await st(() => { const m = document.querySelector('#view'); return m.scrollWidth <= m.clientWidth + 1; }));
  // バックアップの知らせ：変更から3日で出る。保存すると消える
  assert.equal(await g.locator('#bkBadge').isVisible(), false);
  await g.clock.setFixedTime(new Date('2026-12-29T09:00:00+09:00')); await goTab('home'); await g.waitForSelector('#bkBadge:visible'); assert.match(await g.locator('#bkBadge').innerText(), /3日/);
  await goTab('set'); await g.locator('#view input[name="backup"][value="0"]').check({ force: true }); await goTab('home'); assert.equal(await g.locator('#bkBadge').isVisible(), false);
  await goTab('set'); await g.waitForSelector('#storage .meter'); await g.locator('#view input[name="backup"][value="3"]').check({ force: true }); await goTab('home');
  await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.click('#bkBadge')]); await g.waitForFunction(() => document.getElementById('bkBadge').hidden);
  assert.ok(await st(() => { const s = window.__sekou.ctx.store; return s.sites.every(x => s.backup[x.id].at && !s.backup[x.id].since && !('backup' in x)); }));
  await c.close();
  ok('改善提案：日程をまとめてずらす・現場のひな型・全現場・日報の天気と候補・バックアップの知らせ');
}

// Ver1.45：工事写真台帳・まとめて出す
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const st = (f, a) => g.evaluate(f, a), goTab = k => tabTo(g, k), foot = t => g.locator('.modal .foot button', { hasText: t }).click();
  await g.evaluate(s => window.__sekou.addSite(s, 'home'), FIX);
  // 撮影日（Exif）の入った JPEG と、入っていない JPEG
  const [bare, dated] = await st(async () => {
    const v = document.createElement('canvas'); v.width = 800; v.height = 600; const x = v.getContext('2d'); x.fillStyle = '#89a'; x.fillRect(0, 0, 800, 600);
    const j = new Uint8Array(await (await new Promise(r => v.toBlob(r, 'image/jpeg'))).arrayBuffer());
    const t = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x69, 0x87, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0, 1, 0, 3, 0x90, 2, 0, 20, 0, 0, 0, 44, 0, 0, 0, 0, 0, 0, 0, ...[...'2026:12:27 10:15:00\0'].map(ch => ch.charCodeAt(0))];
    const b = [0x45, 0x78, 0x69, 0x66, 0, 0, ...t], n = b.length + 2;
    return [[...j], [...j.slice(0, 2), 0xff, 0xe1, n >> 8, n & 255, ...b, ...j.slice(2)]];
  });
  const file = (name, b) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(b) });
  await goTab('daily'); await g.locator('#dailyPhotos input[type=file]').setInputFiles([file('n1.jpg', bare)]); await g.waitForSelector('#dailyPhotos figure img');
  await goTab('album'); await g.click('[data-act="albumPick"]'); await g.waitForSelector('.pickcell img'); await foot('台帳に入れる'); await g.waitForSelector('#albumList figure img');
  await g.locator('input[aria-label="台帳に入れる写真を選ぶ"]').setInputFiles([file('d.jpg', dated), file('x.heic', [1, 2, 3])]); await g.waitForSelector('.toast.err >> text=1 枚は、画像として読めません');
  assert.deepEqual(await st(() => window.__sekou.ctx.site.album.items.map(x => [x.date, x.w])), [[FIX.daily[0].date, 800], ['2026-12-27', 800]].sort((a, b) => a[0].localeCompare(b[0])));
  await g.locator('[aria-label="写真1 の場所"]').fill('1番レーン'); await g.locator('[aria-label="写真1 の説明"]').fill('据付 完了');
  // 日報から外しても、台帳の写真は残る
  await goTab('daily'); await g.click('[data-act="photoDel"]'); await g.waitForTimeout(700); await goTab('album'); await g.waitForFunction(() => document.querySelectorAll('#albumList figure img').length === 2);
  // 黒板の欄：出す絵にだけ重なる
  const pix = () => st(async () => { const i = document.querySelector('.modal .paper td.pic img'); await i.decode(); const v = document.createElement('canvas'); v.width = i.naturalWidth; v.height = i.naturalHeight; const x = v.getContext('2d'); x.drawImage(i, 0, 0); return [...x.getImageData(16, v.height - 16, 1, 1).data].slice(0, 3); });
  await g.click('[data-act="albumPrint"]'); await g.waitForSelector('.modal .paper td.pic img'); const p0 = await pix(); assert.match(await g.locator('.modal .paper').innerText(), /1番レーン/); await foot('閉じる');
  await g.locator('[aria-label="黒板の欄を重ねる"]').check(); await g.click('[data-act="albumPrint"]'); await g.waitForSelector('.modal .paper td.pic img'); const p1 = await pix(); await foot('閉じる');
  assert.ok(Math.abs(p0[0] - 0x88) < 12 && p1[0] < 80 && p1[1] > p1[0], `${p0} → ${p1}`);
  // Excel：台帳の絵が入る
  const [xd] = await Promise.all([g.waitForEvent('download', { timeout: 30000 }), g.click('[data-act="albumXlsx"]')]); const xp = join(tmp, 'album.xlsx'); await xd.saveAs(xp);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(xp); assert.equal(wb.worksheets[0].getImages().length, 2); assert.equal(wb.worksheets[0].name, '工事写真台帳');
  // まとめて出す：1つの PDF（A4 縦と A3 横が混ざってもよい）と、zip
  await goTab('shiryo'); await tap(g, '[data-act="outSet"]'); await g.locator('[aria-label="資料の組"]').selectOption('after');
  assert.ok(await g.locator('#outList input:checked').count() >= 3); await st(() => { for (const b of document.querySelectorAll('#outList input:checked')) if (!/工事写真|月報/.test(b.value)) b.click(); });
  const [pd] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), foot('出す')]); assert.match(pd.suggestedFilename(), /^完了の提出_.*\.pdf$/); const pp = join(tmp, 'out.pdf'); await pd.saveAs(pp);
  const raw = readFileSync(pp).toString('latin1'); assert.ok(raw.startsWith('%PDF') && (raw.match(/\/Type \/Page /g) || []).length >= 2);
  await g.waitForFunction(() => !document.querySelector('.modal')); await tap(g, '[data-act="outSet"]'); await g.locator('[aria-label="資料の組"]').selectOption('after'); await g.locator('[aria-label="出し方"]').selectOption('zip');
  await st(() => { for (const b of document.querySelectorAll('#outList input:checked')) if (!/工事写真/.test(b.value)) b.click(); });
  const [zd] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), foot('出す')]); const zp = join(tmp, 'out.zip'); await zd.saveAs(zp);
  assert.deepEqual(Object.values((await JSZip.loadAsync(readFileSync(zp))).files).filter(f => !f.dir).map(f => f.name).sort(), ['09_工事写真/工事写真台帳.pdf', '09_工事写真/工事写真台帳.xlsx']);
  await c.close();
  ok('工事写真台帳：日報の写真と追加の写真・撮影日・黒板の欄・Excel。まとめて出す：1つの PDF・zip');
}

// Ver1.46：元に戻す・保存先のフォルダ・アプリとして使う（電波のない所）
if (part(3)) {
  const root = join(here, '..'), types = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
  const srv = createServer((q, r) => { const f = new URL(q.url, 'http://x').pathname.replace(/^\/$/, '/index.html').slice(1); if (!/^(index\.html|sw\.js|manifest\.webmanifest|icon-\d+\.png)$/.test(f)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[f.split('.').pop()] }).end(readFileSync(join(root, f))); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await g.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('保存先', { create: true }); });
  await g.goto(base); await g.waitForFunction(() => window.__sekou);
  const st = (f, a) => g.evaluate(f, a), goTab = k => tabTo(g, k), saved = () => st(() => window.__sekou.flush());
  await st(s => window.__sekou.addSite(s, 'daily'), FIX); await saved();
  // 日報を消しても、写真ごと元に戻せる。やり直しもできる
  const jpg = await st(async () => { const v = document.createElement('canvas'); v.width = v.height = 60; v.getContext('2d').fillRect(0, 0, 60, 60); return [...new Uint8Array(await (await new Promise(r => v.toBlob(r, 'image/jpeg'))).arrayBuffer())]; });
  await g.locator('#dailyPhotos input[type=file]').setInputFiles([{ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg) }]); await g.waitForSelector('#dailyPhotos figure img'); await saved();
  const nd = () => st(() => window.__sekou.ctx.site.daily.length), n0 = await nd(), pid = await st(() => window.__sekou.ctx.site.daily.flatMap(d => d.photos)[0].id), has = () => st(async id => !!await window.__sekou.ctx.files.blob(id), pid);
  await g.click('[data-act="dailyDel"]'); await g.locator('.modal .foot button', { hasText: '削除する' }).click(); await g.waitForFunction(n => window.__sekou.ctx.site.daily.length === n - 1, n0); await saved();
  assert.equal(await has(), true); await g.locator('#pageName').click(); await g.keyboard.press('Control+z'); await g.waitForSelector('.toast >> text=日報 の変更を、元に戻しました'); assert.equal(await nd(), n0); await g.waitForSelector('#dailyPhotos figure img');
  await g.locator('.toast button', { hasText: 'やり直す' }).last().click(); assert.equal(await nd(), n0 - 1); await g.click('#undoBtn'); assert.equal(await nd(), n0); assert.equal(await g.locator('#redoBtn').isEnabled(), true);
  // 入力欄の中では、ブラウザの「元に戻す」に任せる
  await goTab('info'); const f = g.locator('#view input[type=text]').first(); await f.fill('あいう'); await saved(); await f.press('Control+z'); assert.equal(await nd(), n0); assert.notEqual(await f.inputValue(), 'あいう');
  // 読み直しても残っている。待ちのファイルは、1日を過ぎると消える（使っているものは、消さない）
  await saved(); assert.equal(await has(), true);
  await st(async () => { const k = window.__sekou.ctx; const m = await k.files.add(new File(['x'], 'old.txt')); window.__old = m.id; k.store.wait = { [m.id]: Date.now() - 2 * 864e5, [k.site.daily.flatMap(d => d.photos)[0].id]: 1 }; await window.__sekou.flush(); localStorage.setItem('t', m.id); });
  await g.reload(); await g.waitForFunction(() => window.__sekou); await until(() => st(async () => !await window.__sekou.ctx.files.blob(localStorage.getItem('t')))); assert.equal(await has(), true); assert.equal(await g.locator('#undoBtn').isDisabled(), true);
  // 保存先のフォルダ：「保存」で、決めたフォルダに直接書く。やめると、ダウンロードに戻る
  await goTab('set'); await g.click('[data-act="dirPick"]'); await g.waitForSelector('#saveDir >> text=保存先'); await st(() => window.__sekou.setPrefs({ ask: 'off' }));
  const list = () => st(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('保存先'), o = []; for await (const [k, v] of d.entries()) o.push([k, (await v.getFile()).size]); return o; });
  await g.reload(); await g.waitForFunction(() => window.__sekou); await g.click('[data-act="save"]'); await g.waitForSelector('.toast >> text=「保存先」フォルダ', { timeout: 60000 }); await g.click('[data-act="saveAll"]'); await g.waitForSelector('.toast >> text=全部の現場', { timeout: 60000 });
  const fs = await list(); assert.equal(fs.length, 2); assert.ok(fs.every(x => /\.zip$/.test(x[0]) && x[1] > 1000), JSON.stringify(fs));
  await goTab('set'); await g.click('[data-act="dirClear"]'); await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.click('[data-act="saveAll"]')]);
  // アプリとして使う：電波のない所でも開ける
  assert.equal(await g.locator('link[rel=manifest]').count(), 1); await st(() => navigator.serviceWorker.ready); const man = await (await c.request.get(base + 'manifest.webmanifest')).json(); assert.equal(man.display, 'standalone'); assert.equal(man.icons.length, 2);
  await g.reload(); await c.setOffline(true); srv.closeAllConnections(); await new Promise(r => srv.close(r)); await g.goto(base + '?a=1'); await g.waitForFunction(() => window.__sekou); assert.equal(await nd(), n0);
  await c.close();
  ok('元に戻す・やり直す（写真も戻る）、保存先のフォルダへの保存、電波のない所で開く');
}

// Ver1.47：日報の進捗率のバー（スマホの指の操作・キーボード）
if (part(3)) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('v147: ' + e.message));
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(() => { window.__sekou.ctx.addSample(); document.querySelector('#tabs [data-tab="daily"]').click(); });
  const bar = g.locator('#dailyLink .prog-bar').first(), num = g.locator('#dailyLink .prog-num').first(); await bar.waitFor();
  const id = await bar.getAttribute('data-task-bar');
  const now = async () => [await bar.inputValue(), await num.inputValue(), ...await g.evaluate(id => { const t = window.__sekou.ctx.site.schedules.flatMap(s => s.tasks).find(t => t.id === id); return [t.prog, !!t.aed]; }, id)];
  const cdp = await c.newCDPSession(g);
  const swipe = async (dx, dy) => {
    await bar.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'center' })); await g.waitForTimeout(150);
    const r = await bar.boundingBox(), x = r.x + r.width * .3, y = r.y + r.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i, y: y + dy * i }] }); await g.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await g.waitForTimeout(150);
    return (await bar.boundingBox()).y - r.y;
  };
  assert.deepEqual(await now(), ['100', '100', 100, true]);
  // バーの上から画面を縦に送っても、進捗率・実績の終了は変わらない。そのあと、横に動かせば入る
  assert.ok(await swipe(0, -20) < -50, '画面が動いていない'); assert.deepEqual(await now(), ['100', '100', 100, true]);
  await swipe(5, 0); const [b, n, prog, end] = await now(); assert.ok(prog > 30 && prog < 100 && prog % 5 === 0, String(prog)); assert.deepEqual([b, n, end], [String(prog), String(prog), false]);
  // 5 の倍数でない値：Tab・Ctrl で通っても、バーはずれない。矢印では 5 刻みで動く
  await num.fill('73'); await num.dispatchEvent('change'); await bar.focus(); await g.keyboard.press('Control'); await g.keyboard.press('Tab'); assert.deepEqual(await now(), ['73', '73', 73, false]);
  await bar.focus(); await g.keyboard.press('ArrowRight'); assert.deepEqual(await now(), ['80', '80', 80, false]);
  // いまの進捗率と同じ所を押したとき（未入力の日・73% の日の 75% の所）も、その値が入る
  const tap = async v => { const r = await bar.boundingBox(); await g.touchscreen.tap(r.x + 11 + (r.width - 22) * v / 100, r.y + r.height / 2); await g.waitForTimeout(100); };
  await num.fill(''); await num.dispatchEvent('change'); const z = +await bar.inputValue(); assert.equal(await num.inputValue(), ''); await tap(z); assert.deepEqual((await now()).slice(0, 3), [String(z), String(z), z]);
  await num.fill('73'); await num.dispatchEvent('change'); await tap(75); assert.deepEqual(await now(), ['75', '75', 75, false]);
  await c.close();
  ok('進捗率のバー：スマホで画面を縦に送っても値が変わらない。横に動かすと入る。73% のような値でも、キーを押しただけではずれない');
}

// Ver1.48・1.49：メール・Teams・Box から、現場情報と工程を取り込む
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('v148: ' + e.message));
  const sent = []; g.on('request', r => { if (/^https?:/.test(r.url())) sent.push(r.url()); });
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(() => { window.__sekou.ctx.addSample(); document.querySelector('#tabs [data-tab="info"]').click(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip = t; } } }); });
  const site = () => g.evaluate(() => { const { store, site } = window.__sekou.ctx; return { n: store.sites.length, info: site.info, sch: site.schedules.map(s => [s.name, s.tasks.length]), todo: site.todos.length, keika: site.info.keika.map(x => x.text) }; });
  const press = name => g.locator('.modal').last().getByRole('button', { name, exact: true }).click();
  const before = await site();
  // 頼む文：いまの現場の名前が入り、コピーできる。外へは何も送らない
  await g.click('[data-act="infoInbox"]'); await g.click('[data-act="inboxCopy"]');
  const clip = await g.evaluate(() => window.__clip); assert.ok(clip.includes(before.info.kyaku) && clip.includes('Box') && clip.includes('■ 工程：'), clip);
  assert.equal(await g.locator('.inbox a.btn').getAttribute('href'), 'https://claude.ai/new');
  // 空・項目の無い文では、進まない
  await press('読み取る'); await g.fill('#inboxText', 'お疲れさまです。明日は 9:00 集合です。'); await press('読み取る'); assert.equal(await g.locator('.modal').count(), 1);
  const text = '■ 客先名称：株式会社見本\n■ 工事名称：<b>増設</b>工事\n■ 納入年月：2020年4月\n■ 工程：\n据付／2027/01/12／2027/01/13／サンプル電機\n試運転／2027/01/15\n■ 経過：\n2026/11/20／現地調査／メール　設備 次郎\n2026/11/05／見積依頼／Box　仕様書.pdf\n■ やること：\n搬入経路の確認／2027/01/08／施工 花子\n■ 確認すること：\n・搬入の時間\n■ 出どころ：\n・2026/12/24　設備 次郎';
  await g.fill('#inboxText', text); await press('読み取る');
  // いまの現場：入っている項目には、チェックを付けない
  const checks = () => g.$$eval('#inboxList tbody tr', a => Object.fromEntries(a.map(x => [x.dataset.k, x.querySelector('input').checked])));
  const cur = await checks(); assert.deepEqual([cur.kyaku, cur.koji, cur.tasks, cur.keika, cur.todos], [false, false, true, true, true]); assert.equal(cur.nonyu, !before.info.nonyu);
  assert.ok((await g.locator('.modal').last().innerText()).includes('搬入の時間'));
  await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox_pick.png` });
  await press('取り込む'); assert.equal(await g.locator('.modal').count(), 0);
  let a = await site(); assert.deepEqual([a.n, a.info.kyaku, a.info.koji], [before.n, before.info.kyaku, before.info.koji]); assert.equal(a.sch.length, before.sch.length); assert.equal(a.sch.reduce((n, x) => n + x[1], 0), before.sch.reduce((n, x) => n + x[1], 0) + 2);   // 工程は、いまの工程表に無い作業だけを足す（Ver1.67）
  assert.deepEqual([a.todo, a.keika], [before.todo + 1, ['見積依頼', '現地調査']]);
  assert.equal(await g.locator('#infoKeika tbody tr').count(), 2);
  // もう一度、同じ文を読む：足す作業が無いので、工程にはチェックが付かない（Ver1.67）
  await g.click('[data-act="infoInbox"]'); await g.fill('#inboxText', text); await press('読み取る'); assert.equal((await checks()).tasks, false); assert.match(await g.locator('#inboxList tr[data-k="tasks"]').innerText(), /無い作業はありません/); while (await g.locator('.modal').count()) await g.locator('.modal').last().locator('.head .x').click();
  // 1回の「元に戻す」で、取り込む前に戻る
  await g.click('#undoBtn'); assert.deepEqual((await site()).sch, before.sch);
  // 新しい現場：全部に付き、元の現場は変わらない。タグの形の文字も、文字のまま入る
  await g.click('[data-act="infoInbox"]'); await g.fill('#inboxText', text); await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox.png` }); await press('読み取る');
  await g.locator('input[name="inboxTo"]').nth(1).check(); assert.ok(Object.values(await checks()).every(Boolean)); await press('取り込む');
  a = await site(); assert.deepEqual([a.n, a.info.kyaku, a.info.koji, a.info.nonyu], [before.n + 1, '株式会社見本', '<b>増設</b>工事', '2020年4月']); assert.deepEqual(a.sch, [['工程表（取り込み）', 2]]);
  assert.deepEqual(await g.evaluate(k => window.__sekou.ctx.store.sites.find(s => s.info.kyaku === k).schedules.length, before.info.kyaku), before.sch.length);
  // 作ったばかりの現場：「集めて入れる」が出て、全部にチェックが付き、入れると消える
  await g.click('#side [data-act="newSite"]'); await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox_new.png` });
  await g.click('[data-act="infoStartInbox"]'); assert.equal(await g.locator('.inbox input').first().inputValue(), '');
  await g.fill('#inboxText', text); await press('読み取る'); assert.ok(Object.values(await checks()).every(Boolean)); await press('取り込む');
  a = await site(); assert.deepEqual([a.n, a.info.kyaku, a.todo, a.keika], [before.n + 2, '株式会社見本', 1, ['見積依頼', '現地調査']]); assert.equal(await g.locator('#infoStart').count(), 0);
  await g.locator('#infoKeika').scrollIntoViewIfNeeded(); await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox_keika.png` });
  // スマホの幅でも、横にはみ出さない
  await g.setViewportSize({ width: 390, height: 844 }); await g.click('[data-act="infoInbox"]'); await g.fill('#inboxText', text); await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox_sp.png` });
  const over = () => g.locator('.modal .dlg').last().evaluate(e => { const b = e.querySelector('.body'); return b.scrollWidth - b.clientWidth; });
  assert.ok(await over() <= 1); await press('読み取る'); assert.ok(await over() <= 1); await g.screenshot({ path: `${process.env.SHOT || '/tmp'}/inbox_pick_sp.png` });
  assert.deepEqual(sent, []); await c.close();
  ok('メール・Teams・Box などから集める：頼む文のコピー、読み取り（経過・やることも）、作ったばかりの現場・いまの現場・新しい現場への取り込み、元に戻す。外へは送らない');
}

// Ver1.50：図面・仕様書を探す、Claude に頼む、工程表の並べ替えとドラッグ
if (part(3)) {
  const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('v150: ' + e.message));
  const sent = []; g.on('request', r => { if (/^https?:/.test(r.url())) sent.push(r.url()); });
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(() => { window.__sekou.ctx.addSample(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip = t; } } }); });
  const tab = k => tabTo(g, k), clip = () => g.evaluate(() => window.__clip);
  const press = name => g.locator('.modal').last().getByRole('button', { name, exact: true }).last().click(), gone = () => g.waitForFunction(() => !document.querySelector('.modal'));
  const shot = n => g.screenshot({ path: `${process.env.SHOT || '/tmp'}/${n}.png` });

  // 図面・仕様書：一覧を台帳に「ファイル待ち」で入れ、同じ名前のファイルをまとめて取り込むと、その文書に入る
  await tab('zumen');
  const docs = () => g.evaluate(() => window.__sekou.ctx.site.docs.filter(d => d.group === 'zumen').map(d => [d.no, d.title, d.cur.rev, d.cur.file?.name || '']));
  const d0 = await docs();
  await g.click('[data-act="docInbox"]'); await g.click('[data-act="inboxCopy"]'); let p = await clip(); assert.ok(p.includes('■ 図面・仕様書：') && !p.includes('■ 工程：'), p);
  await shot('docs_ask');
  await g.fill('#inboxText', '```\n■ 図面・仕様書：\n図面／1号機 <b>全体</b>図／SM-901／第3版／2026/11/20／SM-901_全体図.pdf／https://example.com/f/1\n仕様書／増設工事 仕様書／／Rev.B／／仕様書B.xlsx／javascript:alert(1)\n■ 確認すること：\n古い版あり\n```');
  await press('読み取る'); assert.deepEqual(await g.$$eval('#inboxList tbody tr', a => a.map(x => [x.dataset.k, x.querySelector('input').checked])), [['docs', true]]); await shot('docs_pick');
  await press('取り込む'); await gone(); assert.equal((await docs()).length, d0.length + 2);
  assert.deepEqual((await docs()).find(x => x[0] === 'SM-901'), ['SM-901', '1号機 <b>全体</b>図', 3, '']);
  assert.deepEqual(await g.$$eval('table.docs td.src a', a => a.map(x => x.getAttribute('href'))), ['https://example.com/f/1']); await shot('docs_wait');
  const F = name => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('x' + name) });
  let ch = g.waitForEvent('filechooser'); await g.click('[data-act="docImport"]'); await (await ch).setFiles([F('SM-901_全体図 (1).pdf'), F('別の図.pdf')]);
  assert.match(await g.locator('.modal').innerText(), /うち 1 件は/); await shot('docs_match'); await press('取り込む'); await gone();
  const d1 = await docs(); assert.equal(d1.length, d0.length + 3); assert.equal(d1.find(x => x[0] === 'SM-901')[3], 'SM-901_全体図 (1).pdf');
  ch = g.waitForEvent('filechooser'); await g.click('[data-act="docPut"]'); await (await ch).setFiles([F('ちがう名前.pdf')]);
  await g.waitForFunction(() => !document.querySelector('[data-act="docPut"]')); assert.equal((await docs()).find(x => x[1] === '増設工事 仕様書')[3], 'ちがう名前.pdf');

  // 日報：頼む文にメモが入り、答えは選んだ欄にだけ入る
  await tab('daily'); await g.click('[data-act="dailyAsk"]'); await g.fill('#askMemo', '搬入が30分遅れた'); await g.click('[data-act="askCopy"]');
  p = await clip(); assert.ok(p.includes('搬入が30分遅れた') && p.includes('■ 本日の作業内容：'), p); await shot('daily_ask');
  const dly = () => g.evaluate(() => { const { site, ui } = window.__sekou.ctx, d = site.daily.find(x => x.id === ui.dailyId); return [d.work, d.next, d.issues]; }); const y0 = await dly();
  await press('読み取る'); await g.fill('#askText', 'わかりました'); await press('読み取る'); assert.equal(await g.locator('.modal').count(), 1);
  await g.fill('#askText', '```\n■ 本日の作業内容：\n・レールを据付\n■ 次回作業：\n・試運転\n■ 課題等：\n・搬入が30分遅れ\n```'); await press('読み取る');
  await g.locator('#hkDraftList tr[data-k="next"] input').uncheck(); await shot('daily_answer'); await press('チェックした項目に入れる'); await gone();
  assert.deepEqual(await dly(), ['・レールを据付', y0[1], '・搬入が30分遅れ']);

  // 報告メール：件名と本文が入れ替わり、「元に戻す」で戻る
  await g.click('#top [data-act="report"]'); const mail = () => g.evaluate(() => ['報告の件名', '報告の本文'].map(x => document.querySelector(`[aria-label="${x}"]`).value)); const m0 = await mail();
  await g.click('[data-act="mailAsk"]'); await g.click('[data-act="askCopy"]'); assert.ok((await clip()).includes(m0[0]));
  await g.fill('#askText', '■ 件名：【作業報告】見本\n■ 本文：\nお疲れ様です。\n\n■ 作業内容\n・交換'); await press('読み取る');
  assert.deepEqual(await mail(), ['【作業報告】見本', 'お疲れ様です。\n\n■ 作業内容\n・交換']); await shot('mail_answer');
  await g.locator('.toast button', { hasText: '元に戻す' }).click(); assert.deepEqual(await mail(), m0); await press('閉じる');

  // 作業報告書
  await tab('shiryo'); await g.click('[data-act="docTpl"]'); await g.locator('.modal select').first().selectOption('houkoku'); await press('作る');
  await g.click('[data-act="hkAsk"]'); await g.fill('#askMemo', '異音なしを確認'); await g.click('[data-act="askCopy"]'); assert.ok((await clip()).includes('異音なしを確認')); await shot('hk_ask');
  await g.fill('#askText', '```\n■ 内容　：ブレーキパッド交換\n■ 作業内容　：\nブレーキパッドを交換しました。\n■ 作業結果　：\n異音が無いことを確認しました。\n■ 使用部品　：\nブレーキパッド／BP-1／サンプル工業／2／\n```\n足りないこと：管理No'); await press('読み取る'); await shot('hk_answer');
  await press('チェックした項目に入れる'); await g.waitForFunction(() => document.querySelectorAll('.modal').length === 1);
  const hk = await g.evaluate(() => window.__sekou.ctx.site.docs.at(-1).cur.body); assert.deepEqual([hk.sagyo, hk.kekka, hk.buhin.length, hk.buhin[0].kata], ['ブレーキパッドを交換しました。', '異音が無いことを確認しました。', 1, 'BP-1']); await press('閉じる');

  // 工程表：日付順、行のドラッグ、棒のドラッグ
  await tab('sched');
  await g.evaluate(() => { const { ctx } = window.__sekou, s = ctx.site.schedules.find(x => x.unit === 'day') || ctx.site.schedules[0]; s.unit = 'day'; ctx.ui.schedId = s.id; ctx.render(); });
  const tasks = () => g.evaluate(() => { const { site, ui } = window.__sekou.ctx; return site.schedules.find(x => x.id === ui.schedId).tasks.map(t => ({ id: t.id, name: t.name, sd: t.sd, ed: t.ed })); });
  const names = async () => (await tasks()).map(t => t.name), t0 = await tasks(); assert.ok(t0.length >= 3);
  const drag = async (from, to, esc) => { await g.mouse.move(...from); await g.mouse.down(); await g.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await g.mouse.move(...to); if (esc) await g.keyboard.press('Escape'); else if (process.env.SHOT) await shot(`drag_${esc === null ? 'bar' : 'row'}`); await g.mouse.up(); };
  const mid = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2, b]; };
  const grip = n => g.locator('.gcard td.grip .grab').nth(n), row = n => g.locator('.gcard table.edit').first().locator('tbody tr').nth(n);
  await grip(0).scrollIntoViewIfNeeded();
  const low = async n => { const b = await row(n).boundingBox(); return b.y + b.height - 4; };
  let a = await mid(grip(0)); await drag([a[0], a[1]], [a[0], await low(2)], true); assert.deepEqual(await names(), t0.map(t => t.name));      // Esc で取り消し
  await drag([a[0], a[1]], [a[0], await low(2)]); assert.deepEqual(await names(), [t0[1], t0[2], t0[0], ...t0.slice(3)].map(t => t.name));
  a = await mid(grip(2)); await drag([a[0], a[1]], [a[0], (await row(0).boundingBox()).y + 3]); assert.deepEqual(await names(), t0.map(t => t.name));
  await g.evaluate(() => { const { ctx } = window.__sekou; ctx.site.schedules.find(x => x.id === ctx.ui.schedId).tasks.reverse(); ctx.save(); ctx.render(); });
  await g.click('[data-act="schedSort"]'); const so = await tasks(); assert.deepEqual(so.map(t => t.sd), so.map(t => t.sd).sort()); assert.deepEqual(await g.$$eval('.gcard td.stick input', e => e.map(x => x.value)), so.map(t => t.name));
  await g.click('#undoBtn'); assert.deepEqual(await names(), t0.map(t => t.name).reverse()); await g.click('[data-act="schedSort"]');
  // 棒：2日以上の作業を選び、まん中・右端・左端を動かす
  const list = await tasks(), n = list.findIndex(t => t.ed > t.sd), plus = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10); assert.ok(n >= 0);
  const bar = () => row(n).locator('.gbars .bp'), day = async () => (await row(n).locator('.gbars').boundingBox()).width / await g.locator('.gdays > span').count(), one = async () => (await tasks()).find(t => t.id === list[n].id);
  await bar().scrollIntoViewIfNeeded(); a = await mid(bar()); let w = await day();
  await drag([a[0], a[1]], [a[0] + w, a[1]], null); let t = await one(); assert.deepEqual([t.sd, t.ed], [plus(list[n].sd, 1), plus(list[n].ed, 1)]);
  await bar().scrollIntoViewIfNeeded(); a = await mid(bar()); w = await day(); await drag([a[2].x + a[2].width - 2, a[1]], [a[2].x + a[2].width - 2 + w, a[1]]); t = await one(); assert.deepEqual([t.sd, t.ed], [plus(list[n].sd, 1), plus(list[n].ed, 2)]);
  await bar().scrollIntoViewIfNeeded(); a = await mid(bar()); w = await day(); await drag([a[2].x + 2, a[1]], [a[2].x + 2 - w, a[1]]); t = await one(); assert.deepEqual([t.sd, t.ed], [list[n].sd, plus(list[n].ed, 2)]);
  assert.equal(await row(n).locator('input[type=date]').first().inputValue(), list[n].sd); assert.equal(await g.locator('.gbars .tip').count(), 0);
  await bar().scrollIntoViewIfNeeded(); a = await mid(bar()); await drag([a[0], a[1]], [a[0] + 2 * w, a[1]], true); assert.deepEqual(await one(), t); await shot('sched');
  // スマホの幅で、頼む画面がはみ出さない
  await g.setViewportSize({ width: 390, height: 844 }); await shot('sched_sp'); await tab('daily'); await g.click('[data-act="dailyAsk"]'); await shot('ask_sp');
  assert.ok(await g.locator('.modal .dlg .body').evaluate(e => e.scrollWidth - e.clientWidth) <= 1);
  assert.ok(await g.evaluate(() => document.querySelector('#askMemo').offsetWidth >= document.querySelector('#askText').offsetWidth - 1));
  assert.deepEqual(sent, []); await c.close();
  ok('図面・仕様書を探して台帳に入れる（ファイル待ち・同じ名前のファイル）、Claude に頼む（日報・報告メール・作業報告書）、工程表の日付順・行のドラッグ・棒のドラッグ');
}

// Ver1.51：ZAC の案件との紐づけ
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('v151: ' + e.message));
  const sent = []; g.on('request', r => { if (/^https?:/.test(r.url())) sent.push(r.url()); });
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(() => { window.__sekou.ctx.addSample(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip = t; } } }); });
  const press = name => g.locator('.modal').last().getByRole('button', { name, exact: true }).last().click(), gone = () => g.waitForFunction(() => !document.querySelector('.modal'));
  const shot = n => g.screenshot({ path: `${process.env.SHOT || '/tmp'}/${n}.png` }), clip = () => g.evaluate(() => window.__clip);
  const state = () => g.evaluate(() => { const { site, store } = window.__sekou.ctx; return { n: store.sites.length, no: site.info.jobNo, an: site.info.ankenNo, ky: site.info.kyaku, ge: site.info.genba, ko: site.info.koji, st: site.zac?.stage }; });
  const csv = (stage, more = '') => 'JOBNo.,案件名,営業担当者,契約先名,エンドユーザー名,進捗,受注予定日,受注日,売上予定日,完了予定日,売上計上(予定実績)額,案件内容\r\n'
    + `9000001,見本運輸_第二倉庫_コンベヤ_ﾛｰﾗｰ交換工事<b>,営業 四郎,サンプル商事,見本運輸,${stage},2026/12/1,2026/12/8,2027/1/29,2027/2/28,1234567,ローラー交換\r\n9000002,サンプル物流_第一物流センター_自動倉庫_点検,営業 五郎,ｻﾝﾌﾟﾙ物流,ｻﾝﾌﾟﾙ物流,引承,2027/1/15,,2027/3/31,2027/4/30,7654321,\r\n${more}`;
  const file = async (name, text) => { const ch = g.waitForEvent('filechooser'); await g.click('[data-act="zacFile"]'); await (await ch).setFiles([{ name, mimeType: 'text/csv', buffer: Buffer.from(text) }]); };

  // ファイルを読む → 客先名で、はじめからしぼられている → 選ぶ → いまの現場は、入っている項目を置き換えない
  await tabTo(g, 'info'); const s0 = await state(); await shot('zac_card0'); await g.click('[data-act="zacLink"]'); await shot('zac_dlg');
  await file('違う表.csv', '作業,開始\r\na,b\r\n'); await g.locator('.toast', { hasText: '見つかりませんでした' }).waitFor();
  await file('案件.csv', csv('引承', Array.from({ length: 60 }, (_, k) => `${9000100 + k},見本${k},営業 四郎,見本,見本,引未,,,,,1,\r\n`).join('')));
  await g.waitForSelector('#zacList'); const nos = () => g.$$eval('#zacList tbody tr', a => a.map(x => x.dataset.no)); assert.deepEqual(await nos(), ['9000002']);
  await g.fill('#zacQ', ''); assert.equal((await nos()).length, 50); await g.fill('#zacQ', '見本 ローラー'); assert.deepEqual(await nos(), ['9000001']); await shot('zac_list');
  await g.click('#zacList tbody button'); assert.match(await g.locator('#zacPicked').innerText(), /9000001　見本運輸_第二倉庫_コンベヤ_ローラー交換工事<b>/); await shot('zac_pick');
  assert.ok((await g.$$eval('#inboxList tbody tr', a => a.filter(x => x.querySelector('input').checked).map(x => x.dataset.k))).every(k => !s0[{ kyaku: 'ky', genba: 'ge', koji: 'ko' }[k]]));
  await press('紐づける'); await gone(); assert.deepEqual(await state(), { ...s0, no: '9000001', st: '引承' });
  assert.match(await g.locator('#infoZac').innerText(), /進捗\s*引合（承認済）/); assert.ok(!(await g.locator('#infoZac').innerText()).includes('1234567')); await shot('zac_card');
  await g.click('#undoBtn'); assert.deepEqual(await state(), s0); await g.click('#redoBtn'); assert.equal((await state()).no, '9000001');

  // 新しい現場を作って入れる（貼り付けから）。もう紐づいている現場は、内容が新しくなる
  await g.click('[data-act="zacLink"]'); await g.click('#zacAsk summary'); await g.fill('#zacWords', '見本運輸'); await g.click('[data-act="zacCopy"]'); assert.ok((await clip()).includes('探す言葉：見本運輸'));
  await g.fill('#zacText', '見つかりました。\n```csv\n' + csv('受承') + '```'); await g.click('[data-act="zacRead"]');
  assert.match(await g.locator('#zacMoved').innerText(), /進捗 引合（承認済） → 受注/); await shot('zac_moved'); await g.fill('#zacQ', '9000001'); await g.click('#zacList tbody button');
  await g.locator('.modal').last().getByText('新しい現場を作って入れる').click(); await press('紐づける'); await gone();
  assert.deepEqual(await state(), { n: s0.n + 1, no: '9000001', an: '', ky: '見本運輸', ge: '第二倉庫', ko: 'コンベヤ　ローラー交換工事<b>', st: '受承' });

  // ZAC の URL は設定に入れたときだけ、「ZAC を開く」が出る。https でないものは覚えない
  assert.equal(await g.locator('[data-act="zacOpen"]').count(), 0); await g.click('[data-act="zacNo"]'); assert.equal(await clip(), '9000001');
  const set = async u => { await tabTo(g, 'set'); await g.getByLabel('ZAC の URL').fill(u); await shot('zac_set'); await tabTo(g, 'info'); };
  await set('javascript:alert(1)'); assert.equal(await g.locator('[data-act="zacOpen"]').count(), 0);
  await set('https://zac.example.com/project'); assert.equal(await g.locator('[data-act="zacOpen"]').getAttribute('href'), 'https://zac.example.com/project');
  // 番号を書き換えると、古い内容は出ない。はずすと、客先名などは残る
  await g.getByLabel('JOBNo.（ZAC）').fill('9000009'); assert.match(await g.locator('#infoZac').innerText(), /9000009 の内容は、まだ読んでいません/);
  await g.getByLabel('JOBNo.（ZAC）').fill('9000001'); assert.match(await g.locator('#infoZac').innerText(), /受注日/);
  await g.setViewportSize({ width: 390, height: 844 }); await g.locator('#view .bar.short').first().waitFor(); await g.locator('#infoZac').scrollIntoViewIfNeeded(); await shot('zac_sp'); assert.ok(await g.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);
  await g.click('[data-act="zacUnlink"]'); assert.deepEqual(await state().then(x => [x.no, x.ky, x.st]), ['', '見本運輸', undefined]);
  assert.deepEqual(sent, []); await c.close();
  ok('ZAC の案件一覧を読み、JOBNo. で現場と紐づける（いまの現場・新しい現場・読み直し・はずす）。金額は読まない。外へは送らない');
}

// Ver1.52：ZAC の画面の貼り付け・Chrome のボタンからの受け取り・リンク・案件を足す
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const g = await c.newPage(); g.setDefaultTimeout(9000); g.on('pageerror', e => errors.push('v152: ' + e.message));
  const sent = []; g.on('request', r => { if (/^https?:/.test(r.url())) sent.push(r.url()); });
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const press = name => g.locator('.modal').last().getByRole('button', { name, exact: true }).last().click(), gone = () => g.waitForFunction(() => !document.querySelector('.modal'));
  const shot = n => g.screenshot({ path: `${process.env.SHOT || '/tmp'}/${n}.png` });
  const state = () => g.evaluate(() => { const { site, store } = window.__sekou.ctx; return { n: store.sites.length, no: site.info.jobNo, ky: site.info.kyaku, ge: site.info.genba, st: site.zac?.stage, url: site.zac?.url, more: (site.zacMore || []).map(z => z.no) }; });
  const paste = (html, text) => g.evaluate(([a, b]) => { const d = new DataTransfer(); if (a) d.setData('text/html', a); d.setData('text/plain', b); const t = document.getElementById('zacText'); t.focus(); if (t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))) { t.value = b; t.dispatchEvent(new Event('input')); } }, [html, text || '（文字）']);
  const send = list => g.evaluate(l => new Promise(ok => { addEventListener('message', function f(e) { if (e.data?.type === 'sekou-zac-ok') { removeEventListener('message', f); ok(e.data.id); } }); postMessage({ type: 'sekou-zac', id: '7', list: l }, '*'); }), list);

  // 現場が1つも無いときに届いたら、新しい現場を作る。決まった項目のほか（金額）と、使えない URL は受け取らない
  assert.equal(await send([{ no: '9000001', name: 'サンプル物流_第一物流センター_自動倉庫_点検', user: 'サンプル物流', stage: '受注承認済', url: 'https://zac.example.com/a?id=1', kin: '1234567' }]), '7');
  await g.locator('#zacPicked').waitFor(); assert.equal(await g.locator('[name="inboxTo"]').count(), 0); await press('紐づける'); await gone();
  assert.deepEqual(await state(), { n: 1, no: '9000001', ky: 'サンプル物流', ge: '第一物流センター', st: '受承', url: 'https://zac.example.com/a?id=1', more: [] });
  assert.equal(await g.locator('[data-act="zacCase"]').getAttribute('href'), 'https://zac.example.com/a?id=1'); assert.ok(!(await g.evaluate(() => JSON.stringify(window.__sekou.ctx.store))).includes('1234567'));

  // Ver1.54：読む画面から、ZAC へ飛べる。URL は、はじめの1回だけ貼り付ける
  await g.context().route('https://zac.example.com/**', r => r.fulfill({ contentType: 'text/html', body: 'zac' }));
  await g.click('[data-act="zacLink"]'); await g.locator('.modal [data-act="zacHome"]').click(); await g.getByLabel('ZAC の URL').fill('javascript:alert(1)'); await press('覚えて、ZAC を開く');
  await g.locator('.toast', { hasText: 'https:// で始まる URL' }).waitFor(); await g.getByLabel('ZAC の URL').fill('https://zac.example.com/top'); await shot('zac4_url');
  const [tab] = await Promise.all([g.context().waitForEvent('page'), press('覚えて、ZAC を開く')]); await tab.waitForURL('https://zac.example.com/top'); assert.equal(await tab.evaluate(() => window.opener), null); await tab.close();
  assert.equal(await g.locator('.modal [data-act="zacOpen"]').getAttribute('href'), 'https://zac.example.com/top', '2回目からは、すぐ飛べる'); assert.equal(await g.locator('.modal [data-act="zacHome"]').count(), 0); await shot('zac4_dlg');
  await press('やめる'); await gone(); assert.equal(await g.locator('#infoZac [data-act="zacOpen"]').getAttribute('href'), 'https://zac.example.com/top'); assert.equal(await g.evaluate(() => window.__sekou.ctx.store.zacUrl), 'https://zac.example.com/top');

  // 案件の画面の貼り付け：割り付けの表・見出しと値の組・dl。はじめは「案件を足す」。いまの内容は変わらない
  const page = `<div><h1>案件基本</h1><table><tr><td><table><tr><th>JOB No.</th><td><b>9000002</b></td><th>旧JOBNo.</th><td></td></tr><tr><th><span>案件名</span><span>必須</span></th><td colspan="3">見本運輸_第二倉庫_コンベヤ_ﾛｰﾗｰ交換</td></tr></table></td></tr></table>
    <div class="r"><div>クライアント（エンドユーザー）</div><div>見本運輸</div></div><div><label>営業担当者</label><span>営業 四郎</span></div><dl><dt>進捗</dt><dd>引合承認済</dd><dt>受注日</dt><dd></dd><dt>受注予定日</dt><dd>2027/1/15</dd></dl><p>受注金額</p><p>7,654,321</p><script>x</script></div>`;
  await g.click('[data-act="zacLink"]'); await shot('zac2_dlg'); await paste(page); await g.locator('#zacPicked').waitFor(); await shot('zac2_add'); assert.ok(!(await g.locator('.modal').last().innerText()).includes('null'));
  assert.equal(await g.locator('[name="inboxTo"]:checked').getAttribute('value'), 'add'); await press('紐づける'); await gone();
  assert.deepEqual(await state().then(s => [s.n, s.no, s.ky, s.more]), [1, '9000001', 'サンプル物流', ['9000002']]);
  assert.deepEqual(await g.evaluate(() => { const z = window.__sekou.ctx.site.zacMore[0]; return [z.name, z.user, z.tanto, z.stage, z.juchu, z.juchuY]; }), ['見本運輸_第二倉庫_コンベヤ_ローラー交換', '見本運輸', '営業 四郎', '引承', '', '2027-01-15']);

  // 一覧の貼り付け（role で組んだ表）。紐づいている案件は、足した案件も新しくなる
  const row = (r, a) => `<div role="row">${a.map(x => `<div role="${r}"><div>${x}</div></div>`).join('')}</div>`;
  await g.click('[data-act="zacLink"]'); await paste(`<div role="grid">${row('columnheader', ['', 'JOBNo.', '<button>案件名</button>', '進捗<button>並べ替え</button>'])}${row('gridcell', ['', '<a href="#">9000002</a>', '見本運輸_第二倉庫_コンベヤ_ローラー交換', '受注承認済'])}${row('gridcell', ['', '9000003', '見本の点検', '引合未承認'])}</div>`);
  assert.match(await g.locator('#zacMoved').innerText(), /9000002 の進捗 引合（承認済） → 受注/); await press('更新だけで終わる'); await gone();
  assert.match(await g.locator('#zacMore').innerText(), /9000002[\s\S]*受注/);

  // 本物の案件の画面の形：JOBNo. の見出しは無く、上に「進捗の印・番号 案件名・営業担当者…」がある
  await g.click('[data-act="zacLink"]'); await paste('<header><input placeholder="JOBNo. / 案件名 を入力"></header><nav><a>案件検索</a></nav><div class="h"><div><span>受承</span></div><div><h1>9000006 サンプル物流第一工場　保全工事＋更新</h1><ul><li><span>営業担当者</span> 1007 営業　四郎</li><li><span>売上予定日</span> 2027/01/31</li><li><span>売上金額</span> 12,345,678</li></ul></div></div><table><tr><th>売上項目</th><th>売上進捗</th><th>売上予定日</th></tr><tr><td>001 保全</td><td>未計上</td><td>2027/03/31</td></tr></table>');
  await g.locator('#zacPicked').waitFor(); await press('紐づける'); await gone();
  assert.deepEqual(await g.evaluate(() => { const z = window.__sekou.ctx.site.zacMore.find(x => x.no === '9000006'); return [z.name, z.tanto, z.stage, z.uriageY]; }), ['サンプル物流第一工場 保全工事＋更新', '営業 四郎', '受承', '2027-01-31']);
  await g.evaluate(() => { const s = window.__sekou.ctx.site; s.zacMore = s.zacMore.filter(z => z.no !== '9000006'); });

  // 読めない画面：見つかった見出しだけを知らせ、貼った文は残す。文字だけの貼り付けも読む
  await g.click('[data-act="zacLink"]'); await paste('<p>案件名</p><p>ひみつの工事</p>', '案件名\nひみつの工事'); await g.click('[data-act="zacRead"]');
  assert.match(await g.locator('.toast', { hasText: '読み取れませんでした' }).innerText(), /見つかった見出し：案件名/); assert.equal(await g.inputValue('#zacText'), '案件名\nひみつの工事');
  await g.fill('#zacText', 'JOBNo.\t9000004\n案件名\t見本の改造'); await g.click('[data-act="zacRead"]'); assert.match(await g.locator('#zacPicked').innerText(), /9000004/); await press('戻る'); await press('やめる'); await gone();

  // 手で足す → リンクを張る（https だけ）→ はずす
  await g.click('[data-act="zacHand"]'); await press('次へ'); await g.locator('.toast', { hasText: 'JOBNo. と案件名を入れて' }).waitFor(); const d = g.locator('.modal').last();
  await d.getByLabel('JOBNo.').fill('９０００００５'); await d.getByLabel('案件名').fill('追加工事'); await d.getByLabel('進捗').selectOption({ label: '受注' }); await shot('zac2_hand'); await press('次へ'); await press('紐づける'); await gone();
  assert.deepEqual((await state()).more, ['9000002', '9000005']);
  await g.click('[data-act="zacUrl"][data-no="9000005"]'); await g.getByLabel('案件の画面の URL').fill('javascript:alert(1)'); await press('リンクを張る'); await g.locator('.toast', { hasText: 'https:// で始まる URL' }).waitFor();
  await g.getByLabel('案件の画面の URL').fill('https://zac.example.com/a?id=5'); await press('リンクを張る'); await gone();
  assert.equal(await g.locator('#zacMore tr[data-no="9000005"] a').getAttribute('href'), 'https://zac.example.com/a?id=5'); await g.locator('#infoZac').scrollIntoViewIfNeeded(); await shot('zac2_card');
  await g.setViewportSize({ width: 390, height: 844 }); await g.locator('#view .bar.short').first().waitFor(); await g.locator('#zacMore').scrollIntoViewIfNeeded(); await shot('zac2_sp'); assert.ok(await g.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1); await g.setViewportSize({ width: 1360, height: 900 });
  await g.click('[data-act="zacUnlink"]'); assert.deepEqual(await state().then(s => [s.no, s.more]), ['9000002', ['9000005']]);
  await g.click('#undoBtn'); assert.deepEqual(await state().then(s => [s.no, s.more]), ['9000001', ['9000002', '9000005']]);
  await g.click('#zacMore tr[data-no="9000002"] [data-act="zacDrop"]'); assert.deepEqual((await state()).more, ['9000005']);
  // 入れ替え
  await send([{ no: '9000006', name: '別の工事' }]); await g.locator('.modal').last().getByText('入れ替える').click(); await press('紐づける'); await gone(); assert.deepEqual(await state().then(s => [s.no, s.more, s.url]), ['9000006', ['9000005'], '']);
  // 中身の無い知らせ・ほかの枠からの知らせは、何も変えない
  await send([{ kin: '1' }]); await g.locator('.toast', { hasText: '受け取れませんでした' }).waitFor();
  await g.evaluate(() => { const f = document.createElement('iframe'); f.srcdoc = '<script>parent.postMessage({type:"sekou-zac",list:[{no:"9000009",name:"x"}]},"*")<\/script>'; document.body.append(f); }); await g.waitForTimeout(400); assert.equal(await g.locator('.modal').count(), 0);
  assert.deepEqual(sent, []); await c.close();
  ok('ZAC の画面を貼り付けて読む・Chrome のボタンから受け取る・リンクを張る・案件を足す。外へは送らない');
}

// Ver1.58：レビューの指摘（リンク・元に戻す・写真・画面の位置・スマホの見た目）
if (part(3)) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage(); g.setDefaultTimeout(8000);
  g.on('pageerror', e => errors.push('v158 pageerror: ' + e.message));
  await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => window.__sekou.ctx.addSample());
  const tab = t => tabTo(g, t), top = () => g.evaluate(() => document.getElementById('view').scrollTop), shot = n => (process.env.SHOT ? g.screenshot({ path: `${process.env.SHOT}/${n}.png` }) : null);
  const koji = n => g.evaluate(n => window.__sekou.ctx.store.sites[n].info.koji, n), saved = () => g.waitForFunction(() => /^保存済み/.test(document.getElementById('status').textContent));
  // 1280×800 で、いちばん下の「現場ファイル」まで見える
  assert.deepEqual(await g.evaluate(() => { const s = document.getElementById('side'); return s.scrollHeight - s.clientHeight; }), 0);
  // 画面を替えたら、上から見える
  await tab('help'); await g.evaluate(() => { document.getElementById('view').scrollTop = 900; }); assert.ok(await top() > 500); await tab('info'); assert.equal(await top(), 0);
  // 全角の JOBNo. にも、リンクが張れる
  await g.locator('#view').getByLabel('JOBNo.（ZAC）').fill('９０００００１'); await g.click('#infoZac [data-act="zacUrl"]'); await g.getByLabel('案件の画面の URL').fill('https://zac.example.com/a?id=1'); await g.locator('.modal').last().getByRole('button', { name: 'リンクを張る', exact: true }).click();
  assert.equal(await g.locator('#infoZac [data-act="zacCase"]').getAttribute('href'), 'https://zac.example.com/a?id=1');
  // はじめて読んだ案件は、そう出る。読んだことも、元に戻せる
  await g.evaluate(() => postMessage({ type: 'sekou-zac', id: '1', list: [{ no: '9000001', name: '見本の工事', stage: '受承' }] }, '*'));
  assert.match(await g.locator('#zacMoved').innerText(), /JOBNo\. 9000001 の内容を、はじめて読みました/); await g.locator('.modal').last().getByRole('button', { name: '更新だけで終わる' }).click();
  await g.click('#undoBtn'); await g.locator('.toast', { hasText: 'ZAC の案件 の変更を、元に戻しました' }).waitFor();
  assert.deepEqual(await g.evaluate(() => { const z = window.__sekou.ctx.site.zac; return [z.name, z.url]; }), ['', 'https://zac.example.com/a?id=1']);
  // 日報の写真を外す：バックアップの知らせの対象になり、1枚ずつ戻せる
  const png = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
  await tab('daily'); await g.locator('#dailyPhotos input[type=file]').setInputFiles([png, png]); await g.waitForFunction(() => document.querySelectorAll('#dailyPhotos figure img').length === 2); await saved();
  await g.evaluate(() => { const s = window.__sekou.ctx.store; s.backup[s.cur] = { at: '2026-01-01T00:00:00Z', since: '' }; });
  await g.click('#dailyPhotos [data-act="photoDel"]'); await g.click('#dailyPhotos [data-act="photoDel"]'); assert.ok(await g.evaluate(() => { const s = window.__sekou.ctx.store; return s.backup[s.cur].since; }), '外したことを、未バックアップとして数える');
  await saved(); await g.click('#undoBtn'); await g.waitForFunction(() => document.querySelectorAll('#dailyPhotos figure img').length === 1);
  // 全現場のファイルで置き換える：元に戻すと、置き換える前の内容に戻る。別の現場の小さな変更を戻しても、置き換えまでは戻らない
  await g.evaluate(() => window.__sekou.ctx.addSample()); await tab('info');
  const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.click('#side [data-act="saveAll"]')]); const zip = await dl.path(); await g.waitForFunction(() => !document.getElementById('saveProg'));
  const name = async v => { await g.locator('#view').getByLabel('工事名称').first().fill(v); await saved(); }, sw = async n => { await g.selectOption('#siteSel', { index: n }); await tab('info'); };
  const was = await koji(0); await name('2つ目の変更'); await sw(0); await name('1つ目の変更'); await sw(1);
  { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('#side [data-act="open"]')]); await fc.setFiles({ name: 'all.zip', mimeType: 'application/zip', buffer: readFileSync(zip) }); }
  await g.locator('.modal .foot button', { hasText: '読み込む' }).click(); await g.locator('.toast', { hasText: '2 現場を読み込みました' }).waitFor(); assert.deepEqual([await koji(0), await koji(1)], [was, was]);
  await sw(0); await name('あとの変更'); await g.click('#undoBtn'); assert.equal(await koji(0), was, 'あとの変更だけが戻る'); await g.click('#undoBtn'); assert.equal(await koji(0), '1つ目の変更', 'もう1回で、置き換える前に戻る');
  // 基準日が今日と違うときは、枠の数がいつの時点かを出す
  await tab('sched'); await g.fill('#schedBase', '2026-01-05'); await g.locator('#schedBase').blur(); assert.match(await g.locator('#schedBaseHint').innerText(), /この日の時点.*今日は/); await g.click('[data-act="schedBaseToday"]'); assert.doesNotMatch(await g.locator('#schedBaseHint').innerText(), /この日の時点/);
  // 基準日は、いつも今日：選んだ日は、画面を開き直すと今日に戻る。変更としても数えない。開いたまま日が変わったら、次の日になる
  const day0 = await g.inputValue('#schedBase'), json = () => g.evaluate(() => JSON.stringify(window.__sekou.ctx.site)), j0 = await json();
  await g.fill('#schedBase', '2026-01-05'); assert.equal(await json(), j0); await tab('home'); await tab('sched'); assert.equal(await g.inputValue('#schedBase'), day0);
  await g.fill('#schedBase', ''); await g.locator('#schedBase').dispatchEvent('change'); assert.equal(await g.inputValue('#schedBase'), day0);
  await g.clock.setFixedTime(new Date(`${day0}T09:00:00+09:00`).getTime() + 864e5); await g.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await g.inputValue('#schedBase'), new Date(Date.parse(day0) + 864e5).toISOString().slice(0, 10)); assert.equal(await json(), j0);
  // スマホ：画面の名前が切れない。日報の作業の表は、作業内容が左に残る。月報の会社名・氏名が途中で折れない
  await g.setViewportSize({ width: 390, height: 844 });
  for (const t of ['daily', 'zumen', 'album', 'info']) { await tab(t); assert.ok(await g.evaluate(() => { const e = document.getElementById('pageName'); return e.scrollWidth <= e.clientWidth + 1; }), t); }
  await tab('daily'); await g.fill('#view input[type=date]', '2026-12-26').catch(() => {});
  await g.locator('#view [data-act="cardSw"]').first().click(); await g.locator('#dailyLink .scroll').waitFor();   // Ver1.75 から、はじめはカード。表に戻したときの形を見る
  const keep = await g.evaluate(() => { const b = document.querySelector('#dailyLink .scroll'), s = b?.querySelector('td.stick'); if (!s) return null; b.scrollLeft = 220; return [b.scrollLeft > 0, Math.abs(s.getBoundingClientRect().left - b.getBoundingClientRect().left) < 2]; });
  assert.deepEqual(keep, [true, true]); await shot('v158_sp_daily');
  await g.locator('#view button', { hasText: '月報' }).first().click(); assert.ok(await g.evaluate(() => [...document.querySelectorAll('#view td.co, #view td.nw')].every(e => e.getBoundingClientRect().height < 40)));
  assert.ok(await g.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1); await c.close();
  ok('全角の JOBNo.・はじめて読んだ案件・置き換えを元に戻す・写真を外す・画面の上から見せる・スマホの見出しと表');
}

// Ver1.60：日報の入力を、PC で見やすく
if (part(4)) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' }), g = await c.newPage();
  g.on('pageerror', e => errors.push(String(e))); await g.clock.setFixedTime(new Date('2026-12-31T12:00:00+09:00'));   // サンプルの工期の中の日に決める（日がたつと「まだ無い日」が2段になり、下の位置の確かめが、その日によって変わるため）
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(() => window.__sekou.ctx.addSample()); await tabTo(g, 'daily'); await g.waitForSelector('#dailyPhotos [data-act="photoAdd"]');
  const box = n => g.locator('#view .dayform').getByLabel(n, { exact: true }).boundingBox(), fits = () => g.evaluate(() => { const v = document.getElementById('view'), r = v.getBoundingClientRect(), t = document.querySelector('#dailyWorkers .scroll'); return { over: t.scrollWidth - t.clientWidth, page: v.scrollHeight / v.clientHeight, side: v.scrollWidth - v.clientWidth, right: r.right }; });
  // 1280：作業日と天気が1段、文の3つの欄が横に並び、はじめの画面に全部入る。作業者の表は、横に送らずに右端の「×」まで見える
  let [d, w, n, i] = [await box('作業日'), await box('本日の作業内容'), await box('次回作業'), await box('課題等')], we = await g.locator('.dayform .chips').boundingBox();
  assert.ok(Math.abs(d.y - we.y) < 6, '作業日と天気が1段'); assert.ok(w.y === n.y && n.y === i.y && w.x < n.x && n.x < i.x, '文の欄が横に並ぶ'); assert.ok(i.y + i.height < 720, 'はじめの画面に入る');
  let f = await fits(); assert.ok(f.over <= 0 && f.side <= 0, `作業者の表が横にはみ出す ${f.over}`); assert.ok(f.page < 2.65, `画面 ${f.page} 枚分`); /* Ver1.67：作った日報・まだ無い日・ほかの日を3段に分けたので、2.5 から1段分（34px）増やした */ assert.deepEqual(await g.evaluate(() => { document.activeElement?.blur(); return [...document.querySelectorAll('#dailyWorkers tbody td:nth-child(-n+2) input')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.value); }), [], '会社・氏名が切れない'); await shot2('v160_1280');
  // 長い文は、欄が伸びて全部見える
  const ta = g.locator('#view .dayform').getByLabel('課題等', { exact: true }), was = await ta.inputValue(); await ta.fill(Array.from({ length: 14 }, (_, k) => `・課題 ${k + 1}`).join('\n'));
  assert.ok(await ta.evaluate(e => e.scrollHeight <= e.clientHeight + 1), '長い文が隠れない'); await ta.fill(was);
  // 広い画面：作業日・天気・設備名称・内容が1段。時間刻みの予定は、進捗の表の右に並ぶ
  await g.setViewportSize({ width: 1920, height: 950 }); assert.ok(Math.abs((await box('作業日')).y - (await box('内容')).y) < 6);
  const [l, p] = [await g.locator('#dailyLink').boundingBox(), await g.locator('#dailyPlan').boundingBox()]; assert.ok(p.x > l.x + l.width - 1 && Math.abs(p.y - l.y) < 40); f = await fits(); assert.ok(f.page < 1.55, `画面 ${f.page} 枚分`); await shot2('v160_1920');
  for (const width of [1001, 1100, 1366, 1536]) { await g.setViewportSize({ width, height: 768 }); f = await fits(); assert.ok(f.side <= 0, `${width}: 画面が横にはみ出す`); assert.ok((await box('内容')).width >= 150, `${width}: 内容の欄が狭い`); }
  // スマホ：これまでどおり、縦に1つずつ
  await g.setViewportSize({ width: 390, height: 844 }); [w, n] = [await box('本日の作業内容'), await box('次回作業')]; assert.ok(n.y > w.y + w.height && w.width > 300); await shot2('v160_sp');
  async function shot2(name) { if (process.env.SHOT) await g.screenshot({ path: `${process.env.SHOT}/${name}.png` }); }
  await c.close(); ok('日報の入力（PC）：1画面に入る並び・作業者の表の右端・伸びる欄・スマホは今までどおり');
}

// Ver1.61：ZAC の取り込みとリンクで、エラーになっていたところ
if (part(2)) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' }), g = await c.newPage(); g.setDefaultTimeout(8000);
  g.on('pageerror', e => errors.push('v161 zac: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => window.__sekou.ctx.addSample()); await tabTo(g, 'info');
  const U = 'https://zac.example.com/sample/b/project/profit-plan/', one = (i, x) => ({ no: `900000${i}`, name: `サンプル物流_第一物流センター_自動倉庫_点検${i}`, stage: '受承', url: U + i, ...x });
  const send = l => g.evaluate(l => postMessage({ type: 'sekou-zac', id: String(Math.random()), list: l }, '*'), l), press = n => g.locator('.modal').last().getByRole('button', { name: n, exact: true }).click();
  const heads = () => g.$$eval('.modal .head b', a => a.map(x => x.textContent)), zac = () => g.evaluate(() => { const s = window.__sekou.ctx.site; return [s.zac?.no, s.zac?.url, (s.zacMore || []).map(z => z.no)]; });
  // 欄に貼り付ける（前の内容が入ったまま、欄の途中に）
  const paste = (text, html = '') => g.locator('.modal input[placeholder="https://"], #view input[placeholder="https://"]').last().evaluate((el, [t, h]) => { el.focus(); el.setSelectionRange(3, 3); const d = new DataTransfer(); d.setData('text/plain', t); if (h) d.setData('text/html', h); if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, t); return el.value; }, [text, html]);
  // 「案件を読む・足す」を開いたまま、Chrome のボタンで届く：前の画面は閉じ、紐づけたら何も残らない
  await g.click('[data-act="zacLink"]'); await send([one(1)]); await g.locator('#zacPicked').waitFor(); assert.deepEqual(await heads(), ['ZAC の案件と紐づける']);
  // 確かめる前に、もう1つ届く：あとのものだけになる（前のものを押して、あとの案件が消えることがない）
  await send([one(2)]); await g.locator('#zacPicked', { hasText: '9000002' }).waitFor(); assert.equal((await heads()).length, 1); await press('紐づける'); assert.deepEqual([await heads(), await zac()], [[], ['9000002', U + 2, []]]);
  // 同じ案件が、案件検索の画面（番号の無い URL）から届いても、前のリンクは残る
  await send([one(2, { url: 'https://zac.example.com/sample/b/project/project-search' })]); await g.locator('#zacMoved').waitFor(); await press('更新だけで終わる'); assert.equal((await zac())[1], U + 2);
  // リンクを直す：前の URL に続けて貼っても、入れ替わる。Teams の文・題だけのリンク・https:// の無いものも使える
  for (const [t, h, want] of [[U + 77, '', U + 77], [`9000002 サンプル物流_点検\n${U}78`, '', U + 78], ['利益計画 | sample', `<a href="${U}79">利益計画 | sample</a>`, U + 79], [U.slice(8) + 80, '', U + 80]]) {
    await g.click('#infoZac [data-act="zacUrl"]'); assert.equal(await paste(t, h), want); await press('リンクを張る'); assert.equal((await zac())[1], want);
  }
  await g.click('#infoZac [data-act="zacUrl"]'); await g.getByLabel('案件の画面の URL').fill(`${U}1 ${U}2`); await press('リンクを張る'); await g.locator('.toast', { hasText: '2つ以上' }).waitFor();
  await g.getByLabel('案件の画面の URL').fill('https://zac.example.com/sample/b/project/project-search'); await press('リンクを張る'); await g.locator('.toast', { hasText: '番号が無い URL' }).waitFor();
  // 読む欄：URL だけなら、どうすればよいかを出す。「番号 案件名」と URL なら、案件として読む
  await g.click('[data-act="zacLink"]'); await g.fill('#zacText', U + 1); await g.click('[data-act="zacRead"]'); await g.locator('.toast', { hasText: 'URL だけでは' }).waitFor();
  await g.fill('#zacText', `9000003 サンプル物流_第二倉庫_改造\n${U}3`); await g.click('[data-act="zacRead"]'); await g.locator('#zacPicked', { hasText: '9000003' }).waitFor(); await press('紐づける'); assert.deepEqual((await zac())[2], ['9000003']);
  // ファイル：「Unicode テキスト」・タブ区切り・="番号" の CSV
  for (const [i, buf] of [[4, Buffer.from('\ufeffJOBNo.\t案件名\r\n9000004\t見本\r\n', 'utf16le')], [5, Buffer.from('JOBNo.\t案件名\r\n9000005\t見本\r\n')], [6, Buffer.from('JOBNo.,案件名\r\n="9000006",見本\r\n')]]) {
    await g.click('[data-act="zacLink"]'); const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('[data-act="zacFile"]')]); await fc.setFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: buf });
    await g.locator('#zacPicked', { hasText: `900000${i}　見本` }).waitFor(); await press('戻る'); await press('やめる');
  }
  // 設定の「ZAC の URL」も同じ
  await tabTo(g, 'set'); await paste('利益計画 | sample ' + U + 1); assert.equal(await g.evaluate(() => window.__sekou.ctx.store.zacUrl), U + 1);
  await c.close(); ok('ZAC：続けて届いた案件・前の URL に続けた貼り付け・Teams の文・検索の画面の URL・いろいろな CSV');
}

// Ver1.61：長い語・長い説明・見えない制御文字が入っていても、資料が切れない
if (part(3)) {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage(); g.setDefaultTimeout(9000);
  g.on('pageerror', e => errors.push('v161 out: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => { window.print = () => {}; });
  const LONG = '自動倉庫スタッカークレーン昇降ワイヤ交換', s = JSON.parse(JSON.stringify(FIX)), foot = t => g.locator('.modal').last().locator('.foot button', { hasText: t }).first().click();
  s.todos = [{ id: 't1', content: LONG, place: 'スタッカークレーン2号機', kihyo: 'サンプルエンジニアリング', tanto: 'サンプルエンジニアリング', joukyo: LONG, memo: `${LONG}末尾の備考`, status: '未着手', due: '2026-12-29' }];
  s.daily[0].work = '搬入\u000b養生';
  s.docs.push({ id: 'dt', group: 'shiryo', type: '作業手順書', no: '施-091', title: '作業手順書', tpl: 'tejun', status: '作成中', history: [], cur: { rev: 1, date: '2026-12-29', note: '', by: '', issued: '', body: { steps: [1, 2, 3, 4].map(k => ({ kubun: '準備', tejun: '朝礼・KY、作業範囲の区画、スタッカークレーンの電源遮断', kyusho: '合図を確かめる', danger: '墜落・転落、挟まれ', taisaku: '墜落制止用器具を使用し、キャリッジストッパーを掛ける', sekinin: `責任者その${k}` })) } } });
  await g.evaluate(x => window.__sekou.addSite(x, 'todo'), s);
  const over = sel => g.evaluate(q => [...document.querySelectorAll(`${q} .rp table`)].map(t => Math.round(t.getBoundingClientRect().right - t.closest('.rp').getBoundingClientRect().right)).filter(x => x > 1), sel);
  await g.click('#view [data-act="todoPrint"]'); await g.waitForSelector('.modal .paper .rp'); assert.deepEqual(await over('.modal .paper'), []);
  await foot('印刷・PDF'); assert.deepEqual(await g.evaluate(() => { const a = document.getElementById('printArea'); a.style.cssText = 'display:block;position:absolute;left:0;top:0;width:277mm'; const w = a.querySelector('.rp').getBoundingClientRect().right, o = [...a.querySelectorAll('table')].filter(t => t.getBoundingClientRect().right > w + 1).length; a.style.cssText = ''; return o; }), 0);
  await g.locator('.modal .head .x').last().click();
  // まとめて出す（zip）：右の列（責任者・備考）が Excel に残る。制御文字が入っていても、PDF ができる
  await tabTo(g, 'shiryo'); await tap(g, '[data-act="outSet"]'); await g.locator('[aria-label="出し方"]').selectOption('zip');
  await g.evaluate(() => { for (const b of document.querySelectorAll('#outList input')) { const t = b.closest('label')?.textContent || b.value; if (/施-091|TODO|^\s*日報/.test(t) !== b.checked) b.click(); } });
  const [zd] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), foot('出す')]); const zp = join(tmp, 'v161.zip'); await zd.saveAs(zp); const z = await JSZip.loadAsync(readFileSync(zp)), names = Object.keys(z.files);
  const read = async re => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await z.file(names.find(x => re.test(x) && x.endsWith('.xlsx'))).async('nodebuffer')); let t = ''; wb.worksheets[0].eachRow(r => r.eachCell(x => { t += x.isMerged && x.master !== x ? '' : (x.value?.richText ? x.value.richText.map(y => y.text).join('') : x.value) ?? ''; })); return t.replace(/\s/g, ''); };
  const tj = await read(/施-091/); for (const k of [1, 2, 3, 4]) assert.ok(tj.includes(`責任者その${k}`), `責任者その${k} が Excel に無い`);
  assert.ok((await read(/TODO|課題/)).includes('末尾の備考')); for (const re of [/施-091.*\.pdf$/, /日報.*\.pdf$/]) assert.ok(names.some(x => re.test(x)), `${re} が無い：${names}`);
  // 工程表：作業が 50 件あっても、印刷は 1 ページ
  await g.evaluate(() => { const sc = window.__sekou.ctx.site.schedules[0]; sc.unit = 'day'; sc.tasks = Array.from({ length: 50 }, (_, k) => ({ ...sc.tasks[0], id: `k${k}`, kubun: '据付', name: `作業 ${k + 1}`, sd: '2027-01-12', ed: '2027-01-14', asd: '', aed: '', prog: '', memo: '' })); document.querySelector('#tabs [data-tab="sched"]').click(); });
  await g.locator('#view [data-act="schedPrint"]').first().click(); await g.waitForSelector('.modal .paper .gf'); await foot('印刷・PDF');
  assert.equal(((await g.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1').match(/\/Type \/Page\b(?!s)/g) || []).length, 1); await g.locator('.modal .head .x').last().click();
  // 写真台帳：説明が長くても、1枚の紙に決まった数だけ並ぶ
  for (const per of [2, 3]) {
    const h = await g.evaluate(async per => { const st = window.__sekou.ctx, cap = '既設の昇降ワイヤを取り外したところ、端末金具の近くで素線切れを12本確認した。規定の本数を超えているため、左右とも新品に交換した。'.repeat(5); st.site.album = { per, board: false, items: Array.from({ length: per * 2 }, (_, k) => ({ id: `x${k}`, name: 'a.jpg', w: 4, h: 3, date: '2026-12-26', koshu: '交換', basho: '2号機', cap })) }; document.querySelector('#tabs [data-tab="album"]').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('[data-act="albumPrint"]').click(); await new Promise(r => setTimeout(r, 500)); const p = [...document.querySelectorAll('.modal .paper .sheet')].map(e => Math.round(e.getBoundingClientRect().height * 25.4 / 96)); return p; }, per);
    assert.equal(h.length, 2); assert.ok(Math.max(...h) <= 277, `${per}枚：${h}mm`); if (process.env.SHOT) await g.screenshot({ path: `${process.env.SHOT}/v161_al${per}.png` }); await g.locator('.modal .head .x').last().click();
  }
  await c.close(); ok('資料：長い語が並ぶ表・制御文字・長い写真の説明でも、切れずに出る');
}

// Ver1.64：工程表の画面で、予定と実績が見分けられる（見出しの組・予／実の段・実績の日付が無い作業の知らせ）
if (part(4)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1680, height: 900 } }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v164: ' + e.message)); await g.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const s = JSON.parse(JSON.stringify(FIX)), day = s.schedules.find(x => x.unit === 'day'), base = day.tasks[0]; s.schedules = [day]; s.daily = [];
  day.tasks = [['A', '2026-12-26', '2026-12-27', 100, '2026-12-26', '2026-12-28'], ['B', '2026-12-26', '2026-12-29', 100, '', ''], ['C', '2026-12-29', '2027-01-01', 50, '', ''], ['D', '2027-01-02', '2027-01-03', 0, '', '']].map(([name, sd, ed, prog, asd, aed], n) => ({ ...base, id: 't' + n, kubun: '据付工', name, sd, ed, prog, asd, aed, byDaily: undefined }));
  await g.evaluate(x => window.__sekou.addSite(x, 'sched'), s); await tabTo(g, 'sched'); await g.waitForSelector('.gbars .bp');
  const look = () => g.evaluate(() => ({ grp: [...document.querySelectorAll('.gcard thead th.gh')].map(x => x.textContent), rows: [...document.querySelectorAll('.gcard tbody tr')].map(tr => ({ yj: [...tr.querySelectorAll('.lane i')].map(x => x.textContent).join(''), act: tr.querySelector('td.actd').textContent.replace('\n', ''), bp: tr.querySelectorAll('.bp').length, ba: tr.querySelectorAll('.ba').length, ghost: tr.querySelectorAll('.bn').length })), note: document.querySelector('#noActual')?.textContent || '' }));
  let v = await look();
  assert.deepEqual(v.grp, ['予定（この表で入れる）', '実績（日報から入る）']);
  assert.deepEqual(v.rows, [{ yj: '予実', act: '12/26〜12/28', bp: 1, ba: 1, ghost: 0 }, { yj: '予実', act: '日付なし', bp: 1, ba: 0, ghost: 1 }, { yj: '予実', act: '日付なし', bp: 1, ba: 0, ghost: 1 }, { yj: '予実', act: '', bp: 1, ba: 0, ghost: 0 }]);
  assert.match(v.note, /実績の日付が無い作業が 2 件/);
  // 日付の見出しと棒の位置がそろっている。指していない行の棒も薄くしない
  const at = await g.evaluate(() => { const d = [...document.querySelectorAll('.gdays > span')].find(x => x.title.startsWith('12/26')).getBoundingClientRect(), b = document.querySelector('.gbars .bp').getBoundingClientRect(), a = document.querySelector('.gbars .ba').getBoundingClientRect(); return [Math.abs(d.left - b.left) < 1.5, a.top >= b.bottom, b.height >= 11]; });
  assert.deepEqual(at, [true, true, true]);
  await g.hover('.gcard tbody tr:nth-child(1) td.actd'); assert.equal(await g.evaluate(() => getComputedStyle(document.querySelector('.gcard tbody tr:nth-child(2) .bp')).opacity), '1');
  // 予定の日付で入れる → 緑の棒が出る。「元に戻す」で戻る
  await g.click('[data-act="actFill"]'); await g.locator('.modal').last().locator('.foot button', { hasText: '入れる' }).click(); await g.waitForFunction(() => !document.querySelector('#noActual'));
  v = await look(); assert.deepEqual(v.rows.map(r => [r.act, r.ba, r.ghost]), [['12/26〜12/28', 1, 0], ['12/26〜12/29', 1, 0], ['12/29〜', 1, 0], ['', 0, 0]]);
  await g.click('#undoBtn'); await g.waitForSelector('#noActual'); assert.equal((await look()).rows[1].ba, 0);
  // 実績の列も出したとき：見出しの組は、そのまま
  await g.click('[data-act="schedMore"]'); assert.equal(await g.locator('.gcard thead th.gh').count(), 2); assert.equal(await g.locator('td.actd').count(), 0); await g.click('[data-act="schedMore"]');
  await c.close(); ok('工程表の画面：予定と実績を見出しと段で分け、実績の日付が無い作業を知らせて、予定の日付で入れられる');
}

// ── Ver1.76：日付・期間・時刻は、どの帳票でも1行に収める（字の幅が広い端末でも） ──
if (part(2)) {
  const C = '../src/core/', [R, HK, T, D, SA] = await Promise.all(['report', 'houkoku', 'templates', 'docs', 'sample'].map(f => import(`${C}${f}.js`)));
  const c = await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1300, height: 900 } }), g = await c.newPage(); g.setDefaultTimeout(20000);
  await g.goto(url); await g.waitForFunction(() => window.__sekou);
  // 帳票の字を、数字の幅が広い字に替える（iPhone は、Windows より数字の幅が広い）
  await g.addStyleTag({ content: ['Meiryo UI', 'ＭＳ ゴシック'].map(f => `@font-face{font-family:"${f}";src:local("IPAGothic"),local("Noto Sans CJK JP")}@font-face{font-family:"${f}";src:local("${f === 'Meiryo UI' ? 'DejaVu Sans' : 'DejaVu Sans Mono'}");unicode-range:U+20-7E}`).join('') });
  const make = long => {
    const s = SA.sampleSite(), L = '搬入は2026年12月26日（土） 〜 2026年12月28日（月）の予定。時間は9:00〜17:30、工期は2026年12月26日〜2027年10月28日。', out = [], add = (n, html, land) => out.push({ n, html, land: !!land });
    Object.assign(s.info, { from: '2026-12-26', to: '2027-10-28', genba: '第一物流センター 東棟 1階 自動倉庫エリア', koji: '第一物流センター 保全工事＋ハードウエア更新工事' });
    if (long) { s.info.biko = L; for (const t of s.todos) t.content = L; for (const d of s.daily) { d.work = L; d.issues = L; } s.info.keika = [{ date: '2026-12-26', text: L, src: '' }]; }
    s.issues.push(D.newIssue(s, { date: '2026-12-26', to: 'サンプル物流株式会社', purpose: '承認用', docIds: s.docs.map(d => d.id), memo: long ? L : '', by: '施工 花子', group: 'shiryo' }));
    add('現場情報', R.infoHtml(s)); s.schedules.forEach((x, k) => add(`工程表${k}`, R.scheduleHtml(s, x), true)); for (const k of ['houkoku', 'al']) add(`日報 ${k}`, R.dailyHtml(s, s.daily[0], k));
    add('月報', R.monthlyHtml(s, '2026-12')); add('TODO', R.todoHtml(s, s.todos), true); add('台帳', R.ledgerHtml(s, 'shiryo'), true); add('発行の記録', R.issuesHtml(s, 'shiryo'), true); add('発行通知', R.issueHtml(s, s.issues[0]));
    for (const [k, t] of Object.entries(T.TEMPLATES)) {
      const b = T.newBody(k, s, {}); if (long) for (const f of t.fields) if (f.type === 'area' && f.k !== 'sagyosha') b[f.k] = L;   // 作業者は姓だけの欄
      const d = D.newDoc({ group: 'shiryo', type: t.type, title: t.title || k, no: 'A-001', body: b, tpl: k, by: '施工 花子', date: '2026-12-26' });
      add(`型 ${k}`, k === 'houkoku' ? HK.houkokuHtml(s, d) : R.docHtml(s, d), ['ky', 'shiji'].includes(k));
    }
    return out;
  };
  const look = list => g.evaluate(async list => {
    const res = [], Y = '(?:[（(][月火水木金土日祝][）)])?', DT = `(?:(?:\\d{4}年)?\\d{1,2}月\\d{1,2}日|(?:\\d{4}/)?\\d{1,2}/\\d{1,2})${Y}|\\d{1,2}[:：]\\d{2}`, RE = new RegExp(`(?:${DT})(?:[ 　]*[〜～][ 　]*(?:${DT}))?`, 'g');
    let seen = 0;
    for (const o of list) {
      const h = document.createElement('div'); h.style.cssText = `position:absolute;left:0;top:0;width:${o.land ? 277 : 190}mm`; h.innerHTML = o.html; document.body.append(h); await document.fonts.ready; window.__sekou.fitTables(h);
      const inl = e => e.tagName === 'NOBR' || e.closest('nobr') || getComputedStyle(e).display === 'inline';
      for (const e of h.querySelectorAll('.rp *')) {
        if (e.closest('svg') || inl(e)) continue;
        const w = document.createTreeWalker(e, 5), ns = []; let t = '', n;
        while ((n = w.nextNode())) { if (n.nodeType === 1) { if (n.tagName === 'BR') t += '\n'; continue; } let q = n.parentElement; while (q !== e && inl(q)) q = q.parentElement; if (q !== e) { t += '\n'; continue; } ns.push([t.length, n]); t += n.data; }
        for (const m of t.matchAll(RE)) {
          const at = i => { const [k, x] = ns.filter(v => v[0] <= i).at(-1); return [x, i - k]; }, [a, x] = at(m.index), [b, y] = at(m.index + m[0].length - 1), r = document.createRange(); r.setStart(a, x); r.setEnd(b, y + 1); seen++;
          const rs = [...r.getClientRects()].filter(v => v.width > 0.5), mid = v => (v.top + v.bottom) / 2, two = rs.some(v => Math.abs(mid(v) - mid(rs[0])) > v.height * 0.5), box = e.getBoundingClientRect();
          if (two || Math.max(...rs.map(v => v.right)) > box.right + 1) res.push(`${o.n}：「${m[0]}」${two ? 'が2行' : 'が欄の外'}（欄 ${Math.round(box.width / 96 * 25.4)}mm）`);
        }
      }
      h.remove();
    }
    return { seen, res: [...new Set(res)] };
  }, list);
  const a = await look(make(false)); assert.ok(a.seen > 150, `日付を ${a.seen} か所しか見ていない`); assert.deepEqual(a.res, []);
  // 文の中に期間があっても、日付の途中・「〜」のあとで分けない（幅 50mm より狭い欄だけは、「〜」のあとで分けてよい）
  const b = await look(make(true)); assert.deepEqual(b.res.filter(x => !(/〜.*が2行/.test(x) && +x.match(/欄 (\d+)mm/)[1] < 56)), []);
  // KYシートの作業年月日：画面で確かめる紙でも、印刷と同じく1行
  ok('日付・期間・時刻は、全部の帳票で、行の途中で分かれない（数字の幅が広い字でも）');
  await c.close();
}

// ── Ver1.75：スマホの操作欄を短く・下のメニュー・日報のカード。PC の施工資料のボタンを整理 ──
if (part(2)) {
  const boot = async (viewport, clock) => {
    const c = await browser.newContext({ viewport, reducedMotion: 'reduce', colorScheme: 'light', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', ...(viewport.width < 800 ? { hasTouch: true, isMobile: true } : {}) }), g = await c.newPage();
    if (clock) await g.clock.setFixedTime(new Date(clock));
    g.on('pageerror', e => errors.push('v175: ' + e.message)); g.setDefaultTimeout(6000); await g.goto(url); await g.waitForFunction(() => window.__sekou);
    await g.evaluate(() => window.__sekou.ctx.addSample()); await g.waitForFunction(() => window.__sekou.ctx.site?.schedules?.length); return [c, g];
  };
  const go = (g, t) => g.evaluate(t => window.__sekou.ctx.go(t), t), shot = async (g, n) => { if (process.env.SHOT) await g.screenshot({ path: join(process.env.SHOT, `v175_${n}.png`) }); };
  const flat = async g => assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.getElementById('view').scrollWidth <= document.getElementById('view').clientWidth + 1), '横にはみ出す');
  const top = (g, q) => g.locator(q).first().boundingBox().then(b => b.y), open = (g, q = '#view .bar .morebtn') => g.locator(q).last().click(), close = g => g.keyboard.press('Escape');
  const [c, g] = await boot({ width: 390, height: 844 }, '2026-12-28T10:00:00+09:00');

  // 下のメニュー：5つ。いつも見えて、本文に重ならない。印は数だけ
  const nav = g.locator('#navFoot'), names = () => nav.locator('> button').evaluateAll(bs => bs.map(b => b.querySelector('.tl').textContent));
  assert.deepEqual(await names(), ['ホーム', '工程表', '日報', 'TODO', 'ほか']); assert.equal(await g.locator('#tabs').isVisible(), false);
  const nb = await nav.boundingBox(), vb = await g.locator('#view').boundingBox(); assert.ok(Math.abs(nb.y + nb.height - 844) < 1 && vb.y + vb.height <= nb.y + 1, `${JSON.stringify(nb)} ${JSON.stringify(vb)}`);
  for (const b of await nav.locator('> button').all()) { const r = await b.boundingBox(); assert.ok(r.height >= 44 && r.width >= 44); }
  assert.equal(await nav.locator('[data-nav="sched"] .mark').textContent(), '4'); assert.match(await nav.locator('[data-nav="sched"]').getAttribute('aria-label'), /工程表.*遅れ/);
  await nav.locator('[data-nav="sched"]').click(); assert.equal(await nav.locator('> [aria-current="page"]').getAttribute('data-nav'), 'sched'); assert.equal(await g.locator('#pageName').textContent(), '工程表');

  // 工程表：操作は1行。作業の一覧が、はじめの画面に出る。数の枠は4つ
  const bar = g.locator('#view .bar').first(); assert.ok((await bar.boundingBox()).height <= 72, String((await bar.boundingBox()).height));
  assert.ok(await top(g, '.gcard .rowcard') < 480, String(await top(g, '.gcard .rowcard'))); await flat(g); await shot(g, 'sp_sched');
  assert.equal(await g.locator('#schedKpi .kpi > div:visible').count(), 4); assert.equal(await g.locator('.stampbar').isVisible(), false);
  await open(g); const pop = g.locator('.morepop:popover-open'); await pop.waitFor(); await shot(g, 'sp_sched_more');
  for (const q of ['[data-act="schedAdd"]', '[data-act="schedDel"]', '#schedUnit', '#schedBase', '#schedRev', '#schedAuthor', '[data-act="schedImport"]', '[data-act="schedXlsx"]', '.stampbar']) assert.equal(await pop.locator(q).count(), 1, q);
  const pb = await pop.boundingBox(); assert.ok(pb.x >= 0 && pb.x + pb.width <= 390 && Math.abs(pb.y + pb.height - 844) < 2, JSON.stringify(pb)); assert.equal(await pop.evaluate(e => e.scrollWidth <= e.clientWidth + 1), true);
  for (const b of await pop.locator('button:visible').all()) assert.ok((await b.boundingBox()).height >= 43.5);
  await pop.locator('#schedRev').fill('第2版'); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.schedules.find(s => s.unit === 'day').rev), '第2版');
  // 基準日を今日以外にしたら、メニューを閉じても分かる
  await pop.locator('#schedBase').fill('2026-12-26'); await close(g); assert.equal(await g.locator('.morepop:popover-open').count(), 0); assert.ok(await g.locator('#view .bar .morebtn').first().evaluate(b => b === document.activeElement));
  assert.equal(await g.locator('[data-act="schedBaseToday"]').isVisible(), true); await g.click('[data-act="schedBaseToday"]'); assert.equal(await g.locator('[data-act="schedBaseToday"]').count(), 0);
  // 中のボタンを押すと、メニューは閉じて、その操作が動く
  await open(g); await pop.locator('[data-act="schedDel"]').click(); assert.equal(await g.locator('.morepop:popover-open').count(), 0); await g.locator('.dlg').waitFor(); await close(g);
  // 進捗 0% の帯の溝が見える（地の色と違う）
  const gap = await g.evaluate(() => { const m = document.querySelector('.facepg .meter'), c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = '#fff'; c.fillRect(0, 0, 1, 1); c.fillStyle = getComputedStyle(m).backgroundColor; c.fillRect(0, 0, 1, 1); return 255 - c.getImageData(0, 0, 1, 1).data[0]; }); assert.ok(gap >= 40, String(gap));

  // 日報：日の送り・今日の分。書く欄が、はじめの画面に出る
  await nav.locator('[data-nav="daily"]').click(); assert.ok(await top(g, '.dayform') < 560, String(await top(g, '.dayform'))); await flat(g); await shot(g, 'sp_daily');
  assert.match(await g.locator('#dailyOther summary').textContent(), /まだ無い日.*2 日/); assert.equal(await g.locator('#dailyDays').isVisible(), false); await g.click('#dailyOther summary'); assert.equal(await g.locator('#dailyNone button').count(), 2); await flat(g); await g.click('#dailyOther summary');
  const day = () => g.locator('#dailySel option:checked').textContent(); assert.match(await day(), /12\/26/); assert.equal(await g.locator('[data-act="dayPrev"]').isDisabled(), true); assert.equal(await g.locator('[data-act="dayNext"]').isDisabled(), true);
  await g.locator('#view [data-act="dailyToday"]').click(); assert.match(await day(), /12\/28/); assert.equal(await g.locator('#view [data-act="dailyToday"]').count(), 0); await g.click('[data-act="dayPrev"]'); assert.match(await day(), /12\/26/); await g.click('[data-act="dayNext"]'); assert.match(await day(), /12\/28/);
  // 工程表の作業・作業者：カード
  assert.equal(await g.locator('#dailyLink table').count(), 0); const job = g.locator('#dailyLink .rowcard').first(); await job.scrollIntoViewIfNeeded(); await shot(g, 'sp_daily_link');
  const num = job.locator('.prog-num'); await num.fill('35'); await num.blur(); const id = await num.getAttribute('data-task'); assert.equal(await g.evaluate(id => window.__sekou.ctx.site.schedules.flatMap(s => s.tasks).find(t => t.id === id).prog, id), 35); assert.match(await job.textContent(), /35%/);
  const ppl = g.locator('#dailyWorkers .rowcard'), n0 = await ppl.count(); assert.ok(n0); assert.equal(await g.locator('#dailyWorkers table').count(), 0); await ppl.first().scrollIntoViewIfNeeded(); await shot(g, 'sp_daily_ppl'); await flat(g);
  await ppl.first().locator('.rowface').click(); const dlg = g.locator('.dlg'); assert.equal(await dlg.locator('.fld').count(), 10); await dlg.getByLabel('氏名', { exact: true }).fill('見本 一郎'); await dlg.getByLabel('終了', { exact: true }).fill('19:00'); await close(g); assert.match(await ppl.first().textContent(), /見本 一郎.*19:00/);
  await g.locator('#dailyWorkers .rowadd button').click(); await dlg.waitFor(); await close(g); assert.equal(await ppl.count(), n0 + 1);
  await open(g, '#view .bar .morebtn >> nth=0'); for (const q of ['dailyCopy', 'dailyDel', 'dailyXlsx', 'dailyAl']) assert.equal(await pop.locator(`[data-act="${q}"]`).count(), 1, q); await close(g);
  await g.click('[data-seg="monthly"]'); assert.ok((await bar.boundingBox()).height <= 72); await flat(g);

  // ほか：残りの画面へ
  await nav.locator('[data-nav="more"]').click(); await pop.waitFor(); await shot(g, 'sp_more'); assert.deepEqual(await pop.locator('[data-nav]').evaluateAll(bs => bs.map(b => b.dataset.nav)), ['shiryo', 'album', 'zumen', 'info', 'help', 'set']);
  await pop.locator('[data-nav="shiryo"]').click(); assert.equal(await g.locator('#pageName').textContent(), '施工資料'); assert.equal(await nav.locator('> [aria-current="page"]').getAttribute('data-nav'), 'more');
  for (const t of ['shiryo', 'zumen', 'todo', 'info', 'album']) { await go(g, t); const h = (await bar.boundingBox()).height; assert.ok(h <= (t === 'todo' ? 122 : 72), `${t} ${h}`); await flat(g); await shot(g, `sp_${t}`); await open(g); await pop.waitFor(); await shot(g, `sp_${t}_more`); await close(g); }
  // 知らせは、下のメニューに重ならない
  await go(g, 'todo'); await open(g, '#view .bar .morebtn'); await Promise.all([g.waitForEvent('download'), pop.locator('[data-act="todoCsv"]').click()]); await g.locator('.rowcard input[type=checkbox]').first().click(); const tb = await g.locator('.toast').last().boundingBox(); assert.ok(tb.y + tb.height <= nb.y, `${tb.y + tb.height} ${nb.y}`);
  // 幅を広げると、いつもの並び（左のメニュー・全部のボタン）
  await g.setViewportSize({ width: 1366, height: 768 }); await go(g, 'sched'); assert.equal(await nav.isVisible(), false); assert.equal(await g.locator('#tabs').isVisible(), true); assert.equal(await g.locator('#view [data-act="schedImport"]').isVisible(), true); assert.equal(await g.locator('#schedKpi .kpi > div:visible').count(), 8); await c.close();

  // PC：施工資料。上は1行、行のボタンは1段。ほかは「…」の中
  const [c2, p] = await boot({ width: 1280, height: 800 }); await go(p, 'shiryo'); const b2 = p.locator('#view .bar').first(); assert.ok((await b2.boundingBox()).height <= 62, String((await b2.boundingBox()).height)); await shot(p, 'pc_doc');
  assert.deepEqual(await b2.locator('button:visible').allTextContents(), ['＋ 型から作る', 'ファイルを取り込む', '発行', '出力 ▾', '…']);
  const row = p.locator('table.docs tbody tr').first(); assert.deepEqual(await row.locator('td.ops button:visible').allTextContents(), ['書く・直す', '印刷', '…']); assert.ok((await row.locator('td.ops').boundingBox()).height < 52);
  const pp = p.locator('.morepop:popover-open'), inside = async () => { const r = await pp.boundingBox(); assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 1280 && r.y + r.height <= 800, JSON.stringify(r)); };
  await row.locator('.morebtn').click(); await inside(); await shot(p, 'pc_doc_row'); assert.deepEqual(await pp.locator('button').allTextContents(), ['Excel', '項目', '改訂', '履歴', '削除']);
  // キーでも動く：矢印で送る・Esc で閉じて、ボタンに戻る。外を押しても閉じる
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Excel'); await p.keyboard.press('ArrowDown'); assert.equal(await p.evaluate(() => document.activeElement.textContent), '項目'); await p.keyboard.press('Escape'); assert.equal(await pp.count(), 0); assert.ok(await row.locator('.morebtn').evaluate(b => b === document.activeElement));
  await row.locator('.morebtn').click(); await p.mouse.click(700, 780); assert.equal(await pp.count(), 0); await row.locator('.morebtn').click(); await row.locator('.morebtn').click(); assert.equal(await pp.count(), 0);
  await row.locator('.morebtn').click(); await pp.locator('[data-act="docHist"]').click(); await p.locator('.dlg').waitFor(); await p.keyboard.press('Escape');
  await b2.getByRole('button', { name: '出力' }).click(); await inside(); await shot(p, 'pc_doc_out'); assert.deepEqual(await pp.locator('button').evaluateAll(bs => bs.map(b => b.dataset.act)), ['outSet', 'docZip', 'docLedger', 'docLedgerXlsx']); await p.keyboard.press('Escape');
  await b2.locator('.morebtn').last().click(); await inside(); assert.match(await pp.textContent(), /様式を読み込む.*「改訂」で版を上げます/); await p.keyboard.press('Escape');
  await go(p, 'zumen'); assert.ok((await b2.boundingBox()).height <= 62); await shot(p, 'pc_zumen');
  // 文字の大きさ「特大」でも、メニューはボタンのそばに出る
  await p.evaluate(() => document.documentElement.style.setProperty('--z', '1.25')); await go(p, 'shiryo'); await row.locator('.morebtn').click(); await inside(); const [mb, pr] = [await row.locator('.morebtn').boundingBox(), await pp.boundingBox()]; assert.ok(Math.abs(pr.x + pr.width - mb.x - mb.width) < 3 && Math.abs(pr.y - mb.y - mb.height) < 12, JSON.stringify([mb, pr])); await p.keyboard.press('Escape'); await p.evaluate(() => document.documentElement.style.removeProperty('--z'));
  // 現場を削除・サンプル：保存の隣から「設定」へ
  assert.deepEqual(await p.locator('#sideFoot button').allTextContents(), ['開く', '全現場を保存']); await go(p, 'set'); await p.locator('#setSite').scrollIntoViewIfNeeded(); await shot(p, 'pc_set'); await p.click('#setSite [data-act="delSite"]'); await p.locator('.dlg').getByRole('button', { name: '削除する' }).click(); await p.waitForFunction(() => !window.__sekou.ctx.store.sites.length); await p.locator('.welcome').waitFor(); await go(p, 'set');
  assert.equal(await p.locator('#setSite [data-act="delSite"]').isDisabled(), true); await p.click('#setSite [data-act="sample"]'); await p.waitForFunction(() => window.__sekou.ctx.store.sites.length === 1); await c2.close();
  ok('スマホは、操作が1行・下のメニュー・日報もカードで、書く所がすぐ出る。PC の施工資料は、行のボタンが1段で、ほかは「…」の中。現場の削除は「設定」');
}

// ── Ver1.74：スマホはカードで見る・TODO の表を PC の幅に収める ──
if (part(2)) {
  const boot = async viewport => {
    const c = await browser.newContext({ viewport, reducedMotion: 'reduce', colorScheme: 'light', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage();
    g.on('pageerror', e => errors.push('v174: ' + e.message)); g.setDefaultTimeout(8000); await g.goto(url); await g.waitForFunction(() => window.__sekou);
    await g.evaluate(() => window.__sekou.ctx.addSample()); await g.waitForFunction(() => window.__sekou.ctx.site?.schedules?.length); return [c, g];
  };
  const go = (g, t) => g.evaluate(t => window.__sekou.ctx.go(t), t), shot = async (g, n) => { if (process.env.SHOT) await g.screenshot({ path: join(process.env.SHOT, `v174_${n}.png`) }); };
  const todo = g => g.evaluate(() => window.__sekou.ctx.site.todos.find(t => t.content.startsWith('レールのカット'))), flat = g => g.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.rowcards')].every(e => e.scrollWidth <= e.clientWidth + 1)]);
  const [c, g] = await boot({ width: 390, height: 844 });
  // TODO：内容がはじめから見える。押すと、全部の項目を書ける
  await go(g, 'todo'); const card = g.locator('.rowcard').first(); await card.waitFor(); assert.equal(await g.locator('#view table.edit').count(), 0); assert.match(await card.textContent(), /レールのカット場所.*期限 12\/24.*期限切れ/); await shot(g, 'sp_todo'); assert.deepEqual(await flat(g), [true, true]);
  await card.locator('.rowface').click(); const dlg = g.locator('.dlg'); assert.equal(await dlg.locator('.fld').count(), 12); await shot(g, 'sp_todo_dlg'); await dlg.getByLabel('対応状況', { exact: true }).fill('客先に確認中'); await dlg.getByLabel('状態', { exact: true }).selectOption('完了');
  assert.match(await dlg.getByLabel('完了日', { exact: true }).inputValue(), /^\d{4}-/); await dlg.getByLabel('状態', { exact: true }).selectOption('対応中'); assert.equal(await dlg.getByLabel('完了日', { exact: true }).inputValue(), ''); await dlg.getByRole('button', { name: '閉じる' }).last().click();
  assert.match(await card.textContent(), /客先に確認中/); assert.equal((await todo(g)).status, '対応中'); assert.ok(await g.evaluate(() => document.activeElement.classList.contains('rowface')));
  // 左の丸を押すと完了。知らせの「元に戻す」で、前の状態に戻る
  await card.locator('input[type=checkbox]').click(); assert.equal((await todo(g)).status, '完了'); assert.ok((await todo(g)).done); assert.equal(await g.locator('.rowcard', { hasText: 'レールのカット' }).count(), 0);
  await g.locator('.toast button', { hasText: '元に戻す' }).click(); assert.deepEqual([(await todo(g)).status, (await todo(g)).done], ['対応中', '']); assert.equal(await g.locator('.rowcard', { hasText: 'レールのカット' }).count(), 1);
  // 追加：すぐに書く欄が開く。削除もできる
  await g.click('.rowadd button'); await dlg.getByLabel('内容', { exact: true }).fill('見本の追加'); await g.keyboard.press('Escape'); assert.equal(await g.locator('.rowcard', { hasText: '見本の追加' }).count(), 1);
  await g.locator('.rowcard', { hasText: '見本の追加' }).locator('.rowface').click(); await dlg.getByRole('button', { name: '削除' }).click(); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.todos.some(t => t.content === '見本の追加')), false); assert.equal(await dlg.count(), 0);
  // 工程表：予定・状態・進捗が1枚に出る。直すと、カードも数の枠も変わる。順番も変えられる
  await go(g, 'sched'); const row = g.locator('.gcard .rowcard'), first = row.first(); await first.waitFor(); assert.equal(await g.locator('.gcard table.edit').count(), 0); assert.match(await first.textContent(), /レール搬入.*12\/26.*完了.*100%/); await first.scrollIntoViewIfNeeded(); await shot(g, 'sp_sched'); assert.deepEqual(await flat(g), [true, true]);
  // 時間刻みの工程表も、カード。ボタンが、見出しに重ならない
  await g.evaluate(() => { const c = window.__sekou.ctx; c.ui.sidWas = c.ui.schedId; c.ui.schedId = c.site.schedules.find(s => s.unit === 'hour').id; c.render(); }); await g.locator('.hcard .rowcard').first().waitFor();
  const hd = await g.locator('.hcard > h3').boundingBox(), sb = await g.locator('.hcard .h3sub').boundingBox(); assert.ok(sb.y >= hd.y + hd.height, `見出し ${hd.y + hd.height} / ボタン ${sb.y}`); assert.deepEqual(await flat(g), [true, true]);
  await g.evaluate(() => { const c = window.__sekou.ctx; c.ui.schedId = c.ui.sidWas; delete c.ui.sidWas; c.render(); }); await first.waitFor();
  const names = () => row.locator('b.nm').allTextContents(), n0 = await names(), k0 = await g.locator('#schedKpi').textContent(); await row.nth(2).locator('.rowface').click(); await dlg.getByLabel('進捗率(%)', { exact: true }).fill('40'); await dlg.getByRole('button', { name: '上へ' }).click(); await shot(g, 'sp_sched_dlg'); await dlg.getByRole('button', { name: '閉じる' }).last().click();
  assert.deepEqual(await names(), [n0[0], n0[2], n0[1], ...n0.slice(3)]); assert.match(await row.nth(1).textContent(), /40%/); assert.notEqual(await g.locator('#schedKpi').textContent(), k0);
  // 施工資料：よく使うボタンは出したまま、ほかは「ほかの操作」の中
  await go(g, 'shiryo'); const doc = g.locator('.rowcard').first(); await doc.waitFor(); assert.equal(await doc.locator('[data-act="docEdit"]').isVisible(), true); assert.equal(await doc.locator('[data-act="docHist"]').isVisible(), false); await shot(g, 'sp_doc'); await doc.locator('summary').click(); assert.equal(await doc.locator('[data-act="docHist"]').isVisible(), true); assert.deepEqual(await flat(g), [true, true]); await shot(g, 'sp_doc2');
  await doc.locator('input[type=checkbox]').check(); await tap(g, '[data-act="docIssue"]'); await dlg.waitFor(); assert.match(await dlg.textContent(), /要-001/); await g.keyboard.press('Escape');
  // 表に戻せて、覚えている。広い画面では、いつも表
  await g.click('[data-act="cardSw"]'); assert.equal(await g.locator('#view table.docs').count(), 1); await go(g, 'todo'); assert.equal(await g.locator('#view table.edit').count(), 1); await g.click('[data-act="cardSw"]'); assert.ok(await g.locator('.rowcard').count());
  await g.setViewportSize({ width: 1366, height: 768 }); await g.locator('#view table.edit').waitFor(); assert.equal(await g.locator('[data-act="cardSw"]').count(), 0); await c.close();
  // PC：TODO の表が、横に動かさずに見える。起票・完了日・備考は、ボタンで出す（幅の広い画面では、はじめから全部出る）
  const [c2, p] = await boot({ width: 1366, height: 768 }); await go(p, 'todo'); const head = () => p.locator('#view table.edit th:visible').allTextContents(), over = () => p.evaluate(() => { const b = document.querySelector('#view .tedit .scroll'); return b.scrollWidth - b.clientWidth; });
  assert.deepEqual((await head()).filter(Boolean), ['No.', '場所', '分類', '内容', '対応者', '期限', '対応状況', '状態']); assert.ok(await over() <= 1, String(await over())); await shot(p, 'pc_todo');
  await p.click('[data-act="todoMore"]'); assert.equal((await head()).filter(Boolean).length, 12); await p.click('[data-act="todoMore"]');
  for (const w of [1280, 1920]) { await p.setViewportSize({ width: w, height: 900 }); assert.ok(await over() <= 1, `${w}: ${await over()}`); } assert.equal((await head()).filter(Boolean).length, 12); assert.equal(await p.locator('[data-act="todoMore"]').isVisible(), false); await shot(p, 'pc_todo_wide');
  // 表の中のチェック欄の枠が見える（行の入力欄の「枠なし」が効いて、消えていた）
  await p.setViewportSize({ width: 1366, height: 768 }); await go(p, 'shiryo'); const edge = s => p.locator(s).first().evaluate(e => getComputedStyle(e).borderTopColor); assert.equal(await edge('#view table.docs td input'), await edge('#view table.docs th input')); await shot(p, 'pc_doc'); await c2.close();
  ok('スマホは、TODO・工程表・施工資料をカードで見て、押して直せる（表にも戻せる）。PC の TODO は横に動かさずに見える。表のチェック欄の枠が見える');
}

// ── Ver1.73：数の動き ──
if (part(4)) {
  const boot = async (reducedMotion, viewport = { width: 1366, height: 900 }) => {
    const c = await browser.newContext({ reducedMotion, viewport, colorScheme: 'light', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage();
    g.on('pageerror', e => errors.push(`v173 ${reducedMotion}: ` + e.message)); g.setDefaultTimeout(8000); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(s => { window.__sekou.addSite(s, 'todo'); }, FIX); await g.waitForTimeout(300);
    return [c, g];
  };
  const shot = async (g, name) => { if (process.env.SHOT) await g.screenshot({ path: join(process.env.SHOT, `${name}.png`) }); };
  const cols = g => g.evaluate(() => [...document.querySelectorAll('.numcol')].map(x => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const calm = g => g.waitForFunction(() => !document.querySelector('.numcol, .numdelta') && !(CSS.highlights?.get('numroll')?.size));
  const [c, g] = await boot('no-preference');
  // ホーム：開いたときに、数の桁が回る。字は、はじめから正しい。桁は、字のある所に重なる
  await tabTo(g, 'home'); await g.waitForSelector('.numcol'); const kpi = await g.locator('#homeKpi b').allTextContents(); await shot(g, 'home_roll');
  const at = await cols(g), k0 = await g.locator('#homeKpi').boundingBox(); assert.ok(at.length >= 3 && at.every(r => r.w > 5 && r.h > 15 && r.x > k0.x && r.x + r.w < k0.x + k0.width && r.y > k0.y && r.y + r.h < k0.y + k0.height), JSON.stringify([at, k0]));
  // 回り終わった所は、下の字と、同じ絵になる（ずれていると、終わりに字が動いて見える）
  const clip = await g.locator('#homeKpi b').nth(1).boundingBox(), ink = async () => { const b = (await g.screenshot({ clip })).toString('base64'); return g.evaluate(async b => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return [...x.getImageData(0, 0, c.width, c.height).data].filter((_, n) => n % 4 === 0); }, b); };
  await g.evaluate(() => document.querySelectorAll('.numcol i').forEach(i => { const a = i.getAnimations()[0]; a.pause(); a.currentTime = a.effect.getComputedTiming().endTime; })); const over = await ink(); await g.evaluate(() => document.querySelectorAll('.numcol i').forEach(i => i.getAnimations()[0].finish()));
  await calm(g); assert.deepEqual(await g.locator('#homeKpi b').allTextContents(), kpi);
  const real = await ink(), far = real.filter((v, n) => Math.abs(v - over[n]) > 60).length; assert.ok(over.length === real.length && far < real.length * .01, `${far} / ${real.length}`); await g.waitForFunction(() => !document.querySelector('body > span'));   // 押したときの波も含めて、あとに残らない（消えるまで待つ）
  await shot(g, 'home');
  // 同じ画面を描き直しても、数が同じなら回らない
  await g.evaluate(() => window.__sekou.ctx.render()); await g.waitForTimeout(450); assert.equal((await cols(g)).length, 0);
  // 進捗を変えて戻ると、前に見た数から回って、増えた分の札が出る
  const done = await g.evaluate(() => { const ctx = window.__sekou.ctx, s = ctx.site.schedules.filter(s => s.unit === 'day').sort((a, b) => b.tasks.length - a.tasks.length)[0], t = s.tasks.find(t => t.sd && !(+t.prog > 0)); ctx.go('sched', { schedId: s.id }); return t.id; });
  await g.waitForSelector('.grab'); await calm(g);
  const cell = g.locator('#schedKpi b').nth(5), p0 = await cell.textContent(); await g.evaluate(id => { const ctx = window.__sekou.ctx; ctx.site.schedules.flatMap(s => s.tasks).find(t => t.id === id).prog = 100; ctx.save(); ctx.render(); }, done);
  await g.waitForSelector('.numdelta'); const p1 = await cell.textContent(); assert.notEqual(p1, p0); assert.ok((await g.locator('.numdelta').allTextContents()).includes(`▲${parseInt(p1) - parseInt(p0)}`)); await g.waitForTimeout(250); await shot(g, 'sched_delta'); await calm(g);
  await tabTo(g, 'home'); await g.waitForSelector('.numdelta.num-good'); await g.waitForTimeout(200); await shot(g, 'home_delta'); await calm(g);
  // TODO：完了にすると、上の件数と、メニューの数が変わる
  await tabTo(g, 'todo'); await calm(g); const cap = g.locator('#todoStats'), t0 = await cap.textContent(); assert.match(t0, /未完了 \d+ 件/);
  await g.locator('#view table.edit tbody tr select[aria-label="状態"]').first().selectOption('完了'); await g.waitForSelector('.numcol'); assert.notEqual(await cap.textContent(), t0);
  // 送ると、重ねた桁は、すぐ消える（字から離れて残らない）
  await g.evaluate(() => dispatchEvent(new Event('scroll'))); assert.equal((await cols(g)).length, 0); await calm(g);
  // 「元に戻す」の付いた知らせ：残りの秒が、輪で減る
  await g.evaluate(() => document.getElementById('undoBtn').click()); const left = g.locator('.toast .left'); assert.equal(await left.getAttribute('data-n'), '8'); assert.doesNotMatch(await g.locator('.toast').last().textContent(), /8/); await g.waitForFunction(() => +document.querySelector('.toast .left')?.dataset.n <= 6); await shot(g, 'toast');
  // 月報：月を替えると、見出しがめくれる
  await g.evaluate(() => window.__sekou.ctx.go('daily', { dailyMode: 'monthly' })); await g.waitForSelector('[data-flip]'); await g.waitForTimeout(900);
  const turned = await g.evaluate(() => { const i = document.getElementById('ymSel'); i.value = i.value === '2026-03' ? '2026-04' : '2026-03'; i.dispatchEvent(new Event('change', { bubbles: true })); return document.querySelector('[data-flip]').getAnimations().length; }); assert.equal(turned, 1); await g.waitForFunction(() => !document.querySelector('.numflip'));
  // まとめて作る：帯の先に、% が付いていく
  await tabTo(g, 'home'); await calm(g);
  const ride = await g.evaluate(async () => { const { el, set } = window.__sekou.progBar(); document.querySelector('#view').prepend(el); const at = () => { const b = el.querySelector('b').getBoundingClientRect(), m = el.querySelector('.meter').getBoundingClientRect(); return [(b.x + b.width / 2 - m.x) / m.width, b.x - m.x, m.right - b.right]; }; const o = []; for (const k of [0, .5, 1]) { set(k); await new Promise(r => setTimeout(r, 450)); o.push([el.querySelector('b').textContent, ...at()]); } const v = el.querySelector('[role=progressbar]').getAttribute('aria-valuenow'); el.remove(); return [o, v]; });
  assert.deepEqual(ride[0].map(r => r[0]), ['0%', '50%', '100%']); assert.ok(Math.abs(ride[0][1][1] - .5) < .02 && ride[0].every(r => r[2] >= -1 && r[3] >= -1), JSON.stringify(ride)); assert.equal(ride[1], '100');
  // 「画面の動き：なし」：回らない・めくれない。数はそのまま出る
  await tabTo(g, 'set'); await g.locator('input[name="motion"][value="off"]').check({ force: true }); await tabTo(g, 'home'); await g.waitForTimeout(450); assert.equal(await g.locator('.numcol, .numdelta').count(), 0); assert.match(await g.locator('#homeKpi b').nth(1).textContent(), /^\d+%$/);
  await c.close();
  // OS の「視覚効果を減らす」でも、同じ
  const [c2, g2] = await boot('reduce'); await tabTo(g2, 'home'); await g2.waitForTimeout(450); assert.equal(await g2.locator('.numcol, .numdelta').count(), 0); await c2.close();
  // スマホの幅・文字を大きくした設定でも、桁が字に重なる
  const [c3, g3] = await boot('no-preference', { width: 390, height: 1200 }); await g3.evaluate(() => { document.documentElement.style.setProperty('--z', '1.25'); window.__sekou.ctx.go('home'); }); await g3.waitForSelector('.numcol'); await g3.waitForTimeout(120); await shot(g3, 'phone');
  const fit = await g3.evaluate(() => { const r = document.createRange(), out = []; for (const b of document.querySelectorAll('#homeKpi b')) for (let i = 0; i < b.firstChild.length; i++) { r.setStart(b.firstChild, i); r.setEnd(b.firstChild, i + 1); out.push(r.getBoundingClientRect()); } return [...document.querySelectorAll('.numcol')].every(x => { const q = x.getBoundingClientRect(); return out.some(o => Math.abs(o.x - q.x) < 1.5 && Math.abs(o.y - q.y) < 1.5 && Math.abs(o.height - q.height) < 1.5); }); }); assert.ok(fit);
  assert.ok(await g3.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1); await c3.close();
  ok('数の動き：桁が回る・増減の札・件数・残り秒の輪・月のめくり・帯に付く％。字は変えない。動かさない設定では、動かない');
}

// ── Ver1.72：印の色と字 ──
if (part(2)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1500, height: 950 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: 2 }), g = await c.newPage(); g.setDefaultTimeout(8000);
  g.on('pageerror', e => errors.push('v172: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => window.__sekou.ctx.addSample()); await g.waitForFunction(() => window.__sekou.ctx.site?.schedules?.length);
  await tabTo(g, 'shiryo'); const dlg = () => g.locator('.modal .dlg').last(), seen = {};
  // 押印欄のある資料は、どれも、印の字が輪と同じ朱色・明朝で、輪の中に収まる（帳票の「文字は黒」「ゴシック」が、印の字にかからない）
  await g.click('[data-act="docTpl"]'); const tpls = await dlg().locator('select').first().locator('option').evaluateAll(o => o.map(x => x.value).filter(Boolean)); await dlg().locator('.x').click();
  for (const t of tpls) {
    await g.click('#view [data-act="docTpl"]'); await dlg().locator('select').first().selectOption(t); await dlg().locator('.foot button.primary').click(); await g.waitForFunction(t => window.__sekou.ctx.site.docs.at(-1).tpl === t && document.querySelector('.docedit, #hkSheet'), t);
    for (const i of await g.locator('.modal [data-stamp]').all()) await i.fill('検査 三郎');
    await dlg().locator('.foot').getByRole('button', { name: '印刷・PDF' }).click(); await g.waitForSelector('.paper .rp');
    seen[t] = await g.locator('.paper').last().evaluate(p => [...p.querySelectorAll('svg.seal')].map(v => { const o = v.querySelector('circle').getBoundingClientRect(); return [...v.querySelectorAll('text')].every(x => { const s = getComputedStyle(x), r = x.getBoundingClientRect(); return s.fill === 'rgb(210, 48, 44)' && /Mincho/.test(s.fontFamily) && s.fontWeight === '700' && r.left >= o.left && r.right <= o.right; }); }));
    if (t === 'meibo' && process.env.SHOT) await g.locator('.paper').last().screenshot({ path: join(process.env.SHOT, 'meibo.png') });
    while (await g.locator('.modal').count()) await dlg().locator('.x').click();
  }
  assert.equal(seen.meibo.length, 1); assert.ok(Object.values(seen).flat().length >= 12, JSON.stringify(seen)); assert.deepEqual(Object.entries(seen).filter(([, v]) => v.includes(false)).map(([k]) => k), []);
  await c.close(); ok('印の色と字：どの資料でも、輪と同じ朱色・明朝');
}

// ── Ver1.71：第三者の確認で挙がった所 ──
if (part(2)) {
  const boot = async o => {
    const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1366, height: 900 }, colorScheme: 'light', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', permissions: ['clipboard-read', 'clipboard-write'], ...o }), g = await c.newPage(); g.setDefaultTimeout(8000);
    g.on('pageerror', e => errors.push('v171: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(() => window.__sekou.ctx.addSample()); await g.waitForFunction(() => window.__sekou.ctx.site?.schedules?.length); await g.evaluate(() => document.querySelector('#tabs [data-tab="sched"]').click()); await g.waitForTimeout(500);
    return [c, g];
  };
  const shot = async (g, name) => { if (process.env.SHOT) await g.screenshot({ path: join(process.env.SHOT, `${name}.png`) }); };
  const [c, g] = await boot({});
  // 会社・担当：6文字の会社名が、切れずに見える
  await g.waitForSelector('.gcard .grab'); await shot(g, 'sched');
  const cut = await g.evaluate(() => { const i = [...document.querySelectorAll('.gcard tbody input[type=text]')].find(x => /会社・担当|協力会社/.test(x.getAttribute('aria-label') || '')); i.value = 'サンプル工業'; return [i.scrollWidth, i.clientWidth]; }); assert.ok(cut[0] <= cut[1], String(cut));
  // 済んだ印：書き出しの途中で、別のボタンを押しても、書き出したボタンに付く。途中で押したコピーは、コピーのボタンに付く
  const marks = await g.evaluate(async () => {
    const { ctx } = window.__sekou, a = document.querySelector('[data-act="schedXlsx"]'), b = document.querySelector('[data-act="schedMore"]'), out = [];
    const ob = new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(x => { if (x.className === 'okmark') out.push(m.target.dataset.act || m.target.textContent); }))); ob.observe(document.body, { childList: true, subtree: true });
    const other = document.createElement('button'); other.dataset.act = 'other'; other.textContent = '別'; document.querySelector('#view').append(other);
    const cp = document.createElement('button'); cp.dataset.act = 'cp'; cp.onclick = () => ctx.copy('見本'); document.querySelector('#view').append(cp);
    a.click(); await new Promise(r => setTimeout(r)); other.click(); cp.click(); for (let k = 0; k < 80 && out.length < 2; k++) await new Promise(r => setTimeout(r, 100));
    ob.disconnect(); other.remove(); cp.remove(); return out.sort();
  });
  assert.deepEqual(marks, ['cp', 'schedXlsx']);
  // 作業者：最後の枠で日本語を変換している途中でも、枠を作り直さない（変換が切れない）。打つと、後ろに枠が増える
  const wd = () => g.locator('.modal').last(), body = () => g.evaluate(() => window.__sekou.ctx.site.docs.at(-1).cur.body.sagyosha), sg = '#hkSheet [aria-label^="作業者 "]';
  await tabTo(g, 'shiryo'); await g.click('#view [data-act="docTpl"]'); await wd().locator('select').first().selectOption('houkoku'); await wd().locator('.foot button', { hasText: '作る' }).click(); await g.waitForSelector('#hkSheet');
  const n = await g.locator(sg).count(), last = g.locator(sg).nth(n - 1), ime = await c.newCDPSession(g); await last.focus(); await last.evaluate(x => { x.dataset.same = '1'; });
  for (const t of ['み', 'みほ', '見本']) await ime.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  assert.deepEqual(await g.evaluate(() => [document.activeElement.dataset.same, document.activeElement.value]), ['1', '見本']); await ime.send('Input.insertText', { text: '見本・太郎' });
  assert.equal(await last.inputValue(), '見本・太郎'); assert.equal(await g.locator(sg).count(), n + 2); assert.equal((await body()).split('\n').at(-1), '見本・太郎');   // 「・」で2名に分かれない
  await c.close();
  // スマホ：日報の表を横に送っても、作業内容の左に前の列がのぞかない。進捗を 100% にしても、吹き出しが画面の中にある
  const [m, p] = await boot({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' });
  await p.evaluate(() => document.querySelector('#tabs [data-tab="daily"]').click()); await p.locator('#view [data-act="cardSw"]').first().click(); await p.waitForSelector('#dailyLink .scroll .prog-bar'); await p.locator('#dailyLink .prog-bar').first().scrollIntoViewIfNeeded();
  const seen = await p.evaluate(async () => {
    const bar = document.querySelector('#dailyLink .prog-bar'), sc = bar.closest('.scroll'); sc.scrollLeft = 1e5; await new Promise(r => setTimeout(r, 100));
    const out = []; for (const v of [0, 100]) { bar.value = v; bar.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 260)); const b = document.querySelector('.bub').getBoundingClientRect(); out.push(b.left >= 0 && b.right <= innerWidth); }
    const st = bar.closest('tr').querySelector('.stick').getBoundingClientRect(), box = sc.getBoundingClientRect(), u = bar.closest('td').querySelector('.prog-unit').getBoundingClientRect(); return { out, gap: st.left - box.left - sc.clientLeft, right: box.right - u.right };
  });
  await shot(p, 'phone_daily'); assert.deepEqual(seen.out, [true, true]); assert.ok(seen.gap <= -1 && seen.right >= 8, JSON.stringify(seen));
  await m.close();
  ok('第三者の確認で挙がった所：済んだ印の付く先・作業者の枠の日本語入力・会社名の幅・スマホの日報の表');
}

// ── Ver1.70：小さな動き ──
if (part(3)) {
  const boot = async (reducedMotion, viewport = { width: 1366, height: 900 }) => {
    const c = await browser.newContext({ reducedMotion, viewport, colorScheme: 'light', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', permissions: ['clipboard-read', 'clipboard-write'] }), g = await c.newPage(); g.setDefaultTimeout(8000);
    g.on('pageerror', e => errors.push(`v170 ${reducedMotion}: ` + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(s => window.__sekou.addSite(s, 'todo'), FIX); await g.waitForTimeout(900);
    return [c, g];
  };
  const n = (g, q) => g.locator(q).count(), shot = async (g, name) => { if (process.env.SHOT) await g.screenshot({ path: join(process.env.SHOT, `${name}.png`) }); };
  const down = async (g, q) => { const b = await g.locator(q).first().boundingBox(); await g.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await g.mouse.down(); return b; };
  const [c, g] = await boot('no-preference');
  // 波紋：ボタンの形の中で広がって、消える。ボタンの中身・大きさは変わらない
  const size = q => g.locator(q).evaluate(b => { const r = b.getBoundingClientRect(); return [r.width, r.height, b.childNodes.length]; }), was = await size('[data-act="todoCsv"]');
  const box = await down(g, '[data-act="todoCsv"]'); await g.waitForSelector('.rip', { state: 'attached' });
  const rip = await g.locator('.rip').boundingBox(); assert.ok(Math.abs(rip.x - box.x) < 1.5 && Math.abs(rip.width - box.width) < 3, JSON.stringify([rip, box]));
  // 済んだ印：書き出したボタンに出て、消える
  const [dl] = await Promise.all([g.waitForEvent('download'), g.mouse.up()]); assert.match(dl.suggestedFilename(), /\.csv$/);
  await g.waitForSelector('[data-act="todoCsv"] > .okmark'); assert.equal((await g.locator('[data-act="todoCsv"]').textContent()).trim(), 'CSV'); await shot(g, 'ok');
  await g.waitForSelector('.okmark', { state: 'detached' }); assert.equal(await n(g, '.rip'), 0); assert.deepEqual(await size('[data-act="todoCsv"]'), was);
  // 行の入れ替え：前の場所から滑る。終わると、正しい場所にある
  await g.locator('#todoStatus').selectOption(''); const rows = '#view table.edit tbody tr', ids = () => g.evaluate(() => window.__sekou.ctx.site.todos.map(t => t.id)), o1 = await ids(); assert.ok(o1.length >= 2);
  const moving = await g.evaluate(q => { document.querySelector(`${q} button[aria-label="下へ"]`).click(); return [...document.querySelectorAll(q)].slice(0, 2).map(tr => tr.getAnimations().length); }, rows); assert.deepEqual(moving, [1, 1]);
  assert.deepEqual((await ids()).slice(0, 2), [o1[1], o1[0]]); await g.waitForFunction(q => ![...document.querySelectorAll(q)].some(tr => tr.getAnimations().length), rows);
  // つかんでいる間は、行の名前が付いてくる。Esc で消える
  await tabTo(g, 'sched'); await g.waitForSelector('.grab'); await g.waitForTimeout(700); const gb = await down(g, '.grab'), names = () => g.evaluate(() => window.__sekou.ctx.site.schedules.map(s => s.tasks.map(t => t.name))), nm = await names();
  await g.mouse.move(gb.x + 40, gb.y + 60, { steps: 3 }); const held = await g.locator('.held').textContent(); assert.ok(nm.flat().includes(held), held); await shot(g, 'held'); await g.keyboard.press('Escape'); assert.equal(await n(g, '.held'), 0); await g.mouse.up(); assert.deepEqual(await names(), nm);
  await down(g, '.grab'); await g.mouse.move(gb.x + 8, gb.y + 60, { steps: 3 }); await g.mouse.up(); assert.equal(await n(g, '.held'), 0); assert.notDeepEqual(await names(), nm);
  await tabTo(g, 'todo'); await g.waitForTimeout(700);
  // 削除：ごみ箱の絵。名前は、読み上げ用に残っている
  assert.equal(await g.locator(`${rows} button[aria-label="この行を削除"] .lid`).count(), await n(g, rows));
  // 完了にすると、そこから線が散って、すぐ消える。もう一度、完了のまま直しても、散らない
  const st = g.locator(`${rows} select[aria-label="状態"]`).first(); if (await st.inputValue() === '完了') await st.selectOption('未着手'); await st.focus(); await st.selectOption('完了');
  assert.equal(await n(g, '.burst'), 1); await g.waitForFunction(() => !document.querySelector('.burst, body > span'));
  // 探す欄：入れるときに広がる
  const w0 = (await g.locator('input[type=search]').boundingBox()).width; await g.locator('input[type=search]').focus(); await g.waitForFunction(w => document.querySelector('input[type=search]').getBoundingClientRect().width > w + 50, w0);
  // 知らせ：済んだことは、チェック。できなかったことには付けない
  await g.evaluate(() => { window.__sekou.ctx.go('daily', { dailyMode: 'daily' }); }); await g.waitForTimeout(500);
  // 進捗の帯：動かしている間、つまみの上に値。100% にすると、線が散る
  const bar = g.locator('input.prog-bar').first();
  if (await bar.count()) {
    await bar.scrollIntoViewIfNeeded(); const r = await bar.boundingBox(); await g.mouse.move(r.x + 12, r.y + r.height / 2); await g.mouse.down(); await g.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 });
    const bub = await g.locator('.bub').boundingBox(), v = await bar.inputValue(); assert.equal(await g.locator('.bub').textContent(), `${v}%`); assert.ok(Math.abs(bub.x + bub.width / 2 - (r.x + 9 + v / 100 * (r.width - 18))) < 3 && bub.y + bub.height < r.y + 2, JSON.stringify([bub, r, v])); await shot(g, 'bubble');
    await g.mouse.move(r.x + r.width + 4, r.y + r.height / 2, { steps: 4 }); await g.mouse.up(); await g.waitForSelector('.burst', { state: 'attached' }); await shot(g, 'burst');
    await g.waitForFunction(() => !document.querySelector('.bub, .burst'));
  } else assert.fail('進捗の帯が無い');
  // 印：名前を入れて欄を離れると、降りてきて押される
  const seal = g.locator('[data-stamp]').first(); await seal.scrollIntoViewIfNeeded(); await seal.fill('検査 三郎');
  assert.equal(await seal.evaluate(i => { i.dispatchEvent(new Event('change', { bubbles: true })); const m = i.closest('label').querySelector('.seal30'); return m.getAnimations().length + (m.querySelector('svg') ? 10 : 0); }), 11);
  // 明るさ：選んだ所から広がって替わる。終わると、ふつうに押せる
  await tabTo(g, 'set'); assert.equal(await n(g, 'input[name="theme"] + span .ic'), 2); await g.locator('input[name="theme"][value="dark"]').check({ force: true });
  await g.waitForFunction(() => document.documentElement.dataset.theme === 'dark'); await g.waitForTimeout(200); await shot(g, 'reveal'); await g.waitForTimeout(500); await shot(g, 'set_dark'); await tabTo(g, 'home'); assert.equal(await g.locator('#pageName').textContent(), 'ホーム');
  // 「画面の動き：なし」：動かない。済んだ印だけは出る
  await tabTo(g, 'set'); await g.locator('input[name="motion"][value="off"]').check({ force: true }); await tabTo(g, 'todo'); await g.waitForFunction(() => !document.querySelector('.rip')); await down(g, '[data-act="todoCsv"]'); assert.equal(await n(g, '.rip'), 0);
  await Promise.all([g.waitForEvent('download'), g.mouse.up()]); await g.waitForSelector('[data-act="todoCsv"] > .okmark'); assert.deepEqual(await g.evaluate(() => document.getAnimations().map(a => `${a.constructor.name} ${a.animationName || a.transitionProperty || ""} ${a.effect.target.className} ${a.effect.pseudoElement || ""}`)), []);
  await c.close();
  // OS の「視覚効果を減らす」でも、同じ
  const [c2, g2] = await boot('reduce'); await down(g2, '[data-act="todoCsv"]'); assert.equal(await n(g2, '.rip'), 0); await Promise.all([g2.waitForEvent('download'), g2.mouse.up()]); await g2.waitForSelector('.okmark'); assert.deepEqual(await g2.evaluate(() => document.getAnimations().map(a => `${a.constructor.name} ${a.animationName || a.transitionProperty || ""} ${a.effect.target.className} ${a.effect.pseudoElement || ""}`)), []); await c2.close();
  // スマホの幅：「メニュー」が × になって、押すと戻る
  const [c3, g3] = await boot('no-preference', { width: 390, height: 844 }), mid = () => g3.locator('#menuBtn path').nth(1).evaluate(p => +getComputedStyle(p).opacity);
  assert.equal(await mid(), 1); await g3.click('#menuBtn'); await g3.waitForTimeout(350); assert.equal(await mid(), 0); await shot(g3, 'menu'); await g3.click('#menuBtn'); await g3.waitForTimeout(350); assert.equal(await mid(), 1);
  assert.ok(await g3.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1); await c3.close();
  ok('小さな動き：波紋・済んだ印・行の滑り・完了の線・値の吹き出し・印を押す・明るさ・メニューの×。動かさない設定では、済んだ印だけ');
}

// ── Ver1.69：部品使用明細・国の様式・押印欄・様式の読み込み ──
if (part(3)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1500, height: 950 } }), g = await c.newPage();
  g.on('pageerror', e => errors.push('v169: ' + e.message)); g.setDefaultTimeout(10000); await g.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const shot = n => (process.env.SHOT ? g.screenshot({ path: `${process.env.SHOT}/${n}.png` }) : null), dir = mkdtempSync(join(tmpdir(), 'v169-'));
  const s = JSON.parse(JSON.stringify(FIX)); Object.assign(s.info, { tanto: '施工 花子', sekinin: '現場 太郎', kyoryoku: '' }); s.docs = [];
  await g.evaluate(x => window.__sekou.addSite(x, 'shiryo'), s); await tabTo(g, 'shiryo'); await g.waitForSelector('[data-act="docRead"]', { state: 'attached' });
  const docs = () => g.evaluate(() => window.__sekou.ctx.site.docs.map(d => ({ no: d.no, tpl: d.tpl, title: d.title, cur: d.cur })));
  const dlg = () => g.locator('.modal .dlg').last(), make = async tpl => { await g.click('[data-act="docTpl"]'); await dlg().locator('select').first().selectOption(tpl); await dlg().getByRole('button', { name: '作る', exact: true }).click(); await g.waitForSelector('.docedit'); };
  const save = async () => { const [dl] = await Promise.all([g.waitForEvent('download'), dlg().locator('.foot').getByRole('button', { name: 'Excel' }).click()]); const f = join(dir, dl.suggestedFilename()); await dl.saveAs(f); return f; };
  const choose = async (act, f) => { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.locator(`[data-act="${act}"]`).last().click()]); await fc.setFiles(f); };
  const shut = async () => { await dlg().locator('.foot').getByRole('button', { name: '閉じる' }).click(); };

  // 1) 部品使用明細を単独で作る → 印刷 → 作業報告書を新しく作って引用 → もう一度引用しても重ねない
  await make('meisai');
  const cell = (r, c) => g.locator('.docedit table').last().locator('tbody tr').nth(r).locator('td input, td textarea').nth(c);
  await g.locator('.docedit').getByRole('button', { name: '行を追加' }).click(); for (const [n, v] of ['駆動側盤', 'リレー', 'AB-100', 'サンプル電機', '2', ''].entries()) await cell(0, n).fill(v);
  await shot('v169_meisai');
  await dlg().locator('.foot').getByRole('button', { name: '印刷・PDF' }).click(); assert.match(await g.locator('.paper').last().innerText(), /部品使用明細[\s\S]*AB-100/); await dlg().locator('.x').click();
  await g.click('[data-act="meisaiToHk"]'); await dlg().getByRole('button', { name: '引用する' }).click(); await g.waitForSelector('#hkSheet');
  let D = await docs(); assert.deepEqual(D.map(x => x.tpl), ['meisai', 'houkoku']); assert.equal(D[1].cur.body.buhin.find(p => p.kata === 'AB-100').kubun, '駆動側盤');
  // 作業報告書の側の「引用」：資料ごとの「全部」
  await g.evaluate(() => { const k = window.__sekou.ctx; k.site.docs[1].cur.body.buhin = []; }); await g.click('[data-act="hkQuoteAll"]'); await g.click('#hkQuoteTabs [data-k=parts]');
  await g.locator('#hkQuoteParts tr.qgrp', { hasText: '部品使用明細' }).locator('button').click(); assert.equal(await g.locator('#hkQuoteParts tr', { hasText: 'AB-100' }).locator('input').isChecked(), true); await shot('v169_quote');
  await dlg().getByRole('button', { name: 'チェックしたものを入れる' }).click(); D = await docs(); assert.equal(D[1].cur.body.buhin.filter(p => p.kata === 'AB-100').length, 1);

  // 2) 押印欄：はじめは作成者。名前を入れると、その人の印に変わる
  assert.match(await g.locator('.hkf-seal svg').innerHTML(), /施/); await g.fill('[data-stamp="作成"]', '検査 三郎'); assert.match(await g.locator('.hkf-seal svg').innerHTML(), /検/); assert.deepEqual((await docs())[1].cur.stamps, { 作成: '検査 三郎' }); await shot('v169_stamp'); await shut();
  await make('youryou'); await g.fill('[data-stamp="承認"]', '営業 四郎'); await dlg().locator('.foot').getByRole('button', { name: '印刷・PDF' }).click(); assert.equal(await g.locator('.paper').last().locator('.gf-stamp svg').count(), 2); await dlg().locator('.x').click(); await shut();
  await tabTo(g, 'sched'); await g.fill('[data-stamp="確認"]', '現場 太郎'); assert.deepEqual(await g.evaluate(() => window.__sekou.ctx.site.schedules[0].stamps), { 確認: '現場 太郎' }); await shot('v169_sched');
  await g.click('[data-act="schedDup"]'); assert.deepEqual(await g.evaluate(() => window.__sekou.ctx.site.schedules.at(-1).stamps), {}); await g.evaluate(() => window.__sekou.ctx.site.schedules.pop());
  // 改訂を変えると、前の版の承認・確認の印は外れる（作成は残る）
  await g.evaluate(() => { window.__sekou.ctx.site.schedules[0].unit = 'day'; }); await tabTo(g, 'shiryo'); await tabTo(g, 'sched'); await g.fill('[data-stamp="確認"]', '現場 太郎'); await g.fill('[data-stamp="作成"]', '施工 花子'); await g.fill('#schedRev', '第2版'); await g.press('#schedRev', 'Tab'); await g.locator('.toast', { hasText: '印を外しました' }).waitFor();
  assert.deepEqual(await g.evaluate(() => window.__sekou.ctx.site.schedules[0].stamps), { 作成: '施工 花子' });

  // 3) 国の様式：下請負人を足して、体系図を出す。Excel を読み戻して、新しい資料にする
  await tabTo(g, 'shiryo'); await make('taikeizu');
  for (const [n, name] of ['サンプル工業', '見本搬送'].entries()) { if (n) await g.click('[data-act="cardAdd"]'); const card = g.locator('.cards details').nth(n); await card.getByLabel('会社名・事業者ID').fill(name); if (n) await card.getByLabel('請負次数').selectOption('2'); }
  assert.match(await g.locator('.cards summary').nth(1).innerText(), /2次　見本搬送/); await shot('v169_taikeizu'); const f1 = await save();
  await dlg().locator('.foot').getByRole('button', { name: '印刷・PDF' }).click(); assert.equal(await g.inputValue('#paperSel'), 'A3'); assert.match(await g.locator('.paper').last().innerText(), /見本搬送/); await shot('v169_taikeizu_pv'); await dlg().locator('.x').click(); await shut();
  await tap(g, '[data-act="docRead"]'); await shot('v169_read'); await choose('docReadExcel', f1); await g.waitForSelector('#docReadList'); await shot('v169_read_list'); await dlg().getByRole('button', { name: 'この内容で作る' }).click(); await g.waitForSelector('.cards');
  D = await docs(); assert.equal(D.at(-1).tpl, 'taikeizu'); assert.deepEqual(D.at(-1).cur.body.subs.map(x => [x.jisu, x.name]), [['1', 'サンプル工業'], ['2', '見本搬送']]); assert.equal(await g.locator('.modal').count(), 1);
  // このツールの Excel を、今の資料に読み戻す：様式に無い欄（許可番号2・住所など）は残る。同じ内容なら、変わるものは出ない
  await g.evaluate(() => { const b = window.__sekou.ctx.site.docs.at(-1).cur.body; b.subs[1].k2no = '333'; b.subs[0].daihyo = '協力 一郎'; b.koji = '前の工事'; });
  await choose('docReadHere', f1); await g.waitForSelector('#docReadList'); assert.equal(await g.locator('#docReadList tr[data-k="subs"]').count(), 1); assert.match(await g.locator('#docReadList tr[data-k="subs"] .nx').innerText(), /変わる：サンプル工業（代表者/); await shot('v169_read_own');
  await dlg().getByRole('button', { name: 'チェックした項目に入れる' }).click(); D = await docs(); assert.deepEqual(D.at(-1).cur.body.subs.map(x => [x.name, x.daihyo || '', x.k2no || '']), [['サンプル工業', '', ''], ['見本搬送', '', '333']]); await shut();

  // 4) 並びの違う会社の様式：編集の画面から読み込む。書いてある項目は、はじめはチェックが付かない。元に戻せる
  await make('daicho'); await g.getByLabel('会社名・事業者ID').first().fill('株式会社見本');
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('台帳'); for (const [r, c, r2, c2, v] of [[1, 1, 1, 12, '施　工　体　制　台　帳'], [3, 1, 3, 3, '［会社名］'], [3, 4, 3, 12, '株式会社ＡＰＴ'], [5, 1, 5, 3, '工事名称\n及び\n工事内容'], [5, 4, 5, 12, '自動倉庫　更新工事'], [7, 1, 7, 3, '監督員名'], [7, 4, 7, 12, '検査　三郎']]) { ws.mergeCells(r, c, r2, c2); ws.getCell(r, c).value = v; }
  const f2 = join(dir, '会社の様式.xlsx'); await wb.xlsx.writeFile(f2); await choose('docReadHere', f2); await g.waitForSelector('#docReadList'); await shot('v169_read_here');
  assert.equal(await g.locator('#docReadList tr[data-k="kaisha"] input').isChecked(), false); await g.locator('#docReadList tr[data-k="koji"] input').check(); await dlg().getByRole('button', { name: 'チェックした項目に入れる' }).click();
  D = await docs(); assert.equal(D.at(-1).cur.body.kaisha, '株式会社見本'); assert.equal(D.at(-1).cur.body.koji, '自動倉庫　更新工事');
  // 別の資料の Excel は、断る
  await choose('docReadHere', f1); await g.waitForFunction(() => /「施工体系図」の様式です/.test(document.body.innerText)); await shut();

  // 5) Claude に頼む：答えを貼って、新しい資料にする。形の違う答えは、入れない
  await tap(g, '[data-act="docRead"]'); await dlg().locator('select').selectOption('meibo'); await g.click('[data-act="docReadAsk"]'); assert.match(await dlg().innerText(), /個人情報/);
  await g.fill('#askText', '読めませんでした'); await dlg().getByRole('button', { name: '読み取る' }).click(); assert.equal(await g.locator('#docReadList').count(), 0);
  await g.fill('#askText', '```json\n{"型":"meibo","jigyosho":"第一物流センター","people":[{"name":"協力 一郎","birth":"1980-04-01","shoku":"据付工"}]}\n```'); await dlg().getByRole('button', { name: '読み取る' }).click(); await g.waitForSelector('#docReadList');
  await dlg().getByRole('button', { name: 'この内容で作る' }).click(); await g.waitForSelector('.cards'); D = await docs(); assert.equal(D.at(-1).cur.body.people[0].name, '協力 一郎'); assert.equal(D.at(-1).cur.body.shocho, ''); assert.equal(await g.locator('.modal').count(), 1); await shot('v169_meibo'); await shut();
  assert.equal((await g.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, true);
  ok('施工資料：部品使用明細を単独で作り、作業報告書に引用。押印欄は名前で印が入る。国の様式を作り、Excel・会社の様式・Claude の答えから読み込める'); await c.close();
}

// ── Ver1.68：日報は左から古い順。報告メールの署名を登録する ──
if (part(3)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1680, height: 950 } }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v168: ' + e.message)); await g.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const shot = n => (process.env.SHOT ? g.screenshot({ path: `${process.env.SHOT}/${n}.png` }) : null);
  const s = JSON.parse(JSON.stringify(FIX)), d0 = s.daily[0]; s.info.tanto = '施工 花子';
  const D = n => ({ ...d0, id: 'x' + n, date: `2026-12-${String(n).padStart(2, '0')}`, work: `作業${n}`, prog: {}, photos: [] });
  s.daily = Array.from({ length: 5 }, (_, n) => D(26 + n));
  await g.evaluate(x => window.__sekou.addSite(x, 'daily'), s); await tabTo(g, 'daily'); await g.waitForSelector('#dailyMade');
  const days = () => g.locator('#dailyMade button[data-id]').evaluateAll(a => a.map(x => x.dataset.id));
  assert.deepEqual(await days(), ['x26', 'x27', 'x28', 'x29', 'x30']); assert.equal(await g.locator('#dailyMade [aria-pressed="true"]').getAttribute('data-id'), 'x30'); await shot('v168_daily'); if (process.env.SHOT) { for (const [w, n] of [[1280, 'pc'], [390, 'sp']]) { await g.setViewportSize({ width: w, height: 850 }); await g.evaluate(() => window.__sekou.ctx.render()); await shot('v168_' + n); } await g.setViewportSize({ width: 1680, height: 950 }); await g.evaluate(() => window.__sekou.ctx.render()); }
  await g.selectOption('[aria-label="日報の並び"]', 'new'); assert.deepEqual(await days(), ['x30', 'x29', 'x28', 'x27', 'x26']);
  await g.evaluate(() => window.__sekou.flush()); await g.reload(); await g.waitForFunction(() => window.__sekou); await tabTo(g, 'daily'); await g.waitForSelector('#dailyMade'); assert.equal((await days())[0], 'x30');   // 選んだ並びは覚えている
  await g.selectOption('[aria-label="日報の並び"]', 'old');
  // 多いとき：新しい14件を古い順に出し、たたんだ古い日は、左の「ほか n 件」から
  await g.evaluate(ds => { const k = window.__sekou.ctx; k.site.daily.push(...ds); k.save(); k.render(); }, Array.from({ length: 15 }, (_, n) => D(1 + n)));
  const fr = await days(); assert.equal(fr.length, 14); assert.equal(fr[13], 'x30'); assert.equal(fr[0], 'x7');
  assert.equal(await g.locator('#dailyMade .daystrip > button').first().getAttribute('data-act'), 'dailyAll'); await g.click('[data-act="dailyAll"]'); assert.equal((await days()).length, 20); assert.equal((await days())[0], 'x1');
  // 署名：報告メールの画面で登録 → 本文の終わりに入る。覚えていて、設定にも出る
  const body = () => g.inputValue('[aria-label="報告の本文"]'), SIGN = '----------\n株式会社APT　施工管理部\n施工 花子\nTEL 00-0000-0000\n----------';
  await g.click('#top [data-act="report"]'); await g.waitForSelector('[aria-label="報告の本文"]'); assert.match(await body(), /-- \n株式会社APT\n施工 花子$/);
  await g.click('#mailSign summary'); await g.fill('[aria-label="報告の署名"]', SIGN); assert.ok((await body()).endsWith('\n\n' + SIGN)); assert.ok(!(await body()).includes('-- \n')); assert.match(await g.locator('#mailSign summary').innerText(), /登録済み/); await shot('v168_mail');
  // 本文を直したあとに署名を直しても、直した所は残る
  await g.fill('[aria-label="報告の本文"]', (await body()).replace('以上、', '追記です。\n以上、')); await g.fill('[aria-label="報告の署名"]', SIGN + '\nFAX 00-0000-0001');
  assert.match(await body(), /追記です。[\s\S]*FAX 00-0000-0001$/); assert.equal((await body()).split('TEL').length, 2);
  // 署名を消した本文には、勝手に足さずに知らせる
  await g.fill('[aria-label="報告の本文"]', '署名なし'); await g.fill('[aria-label="報告の署名"]', SIGN); assert.equal(await body(), '署名なし'); assert.match(await g.locator('#mailSign').innerText(), /入れ替えられませんでした/);
  await g.locator('.modal').last().locator('.foot button', { hasText: '閉じる' }).click(); await g.evaluate(() => window.__sekou.flush()); await g.reload(); await g.waitForFunction(() => window.__sekou);
  await tabTo(g, 'set'); assert.equal(await g.inputValue('[aria-label="署名"]'), SIGN); await g.locator('[aria-label="署名"]').scrollIntoViewIfNeeded(); await shot('v168_set');
  await g.fill('[aria-label="署名"]', ''); await g.click('#top [data-act="report"]'); await g.waitForSelector('[aria-label="報告の本文"]'); assert.match(await body(), /-- \n株式会社APT\n施工 花子$/);
  ok('日報は左から古い順（切り替えられる）。報告メールの署名を登録すると、本文の終わりに入る');
  await c.close();
}

// Ver1.67：作った日報が全部見える。保存したファイルと照合して、無いものだけを足せる
if (part(3)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1280, height: 900 } }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v167: ' + e.message)); await g.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const shot = n => (process.env.SHOT ? g.screenshot({ path: `${process.env.SHOT}/${n}.png` }) : null);
  const st = () => g.evaluate(() => JSON.parse(JSON.stringify(window.__sekou.ctx.site))), box = () => g.locator('.modal').last(), foot = async t => box().locator('.foot button', { hasText: t }).first().click();
  const pick = async (sel, files) => { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click(sel)]); await fc.setFiles(files); await g.waitForSelector('.modal'); };
  const s = JSON.parse(JSON.stringify(FIX)), d0 = s.daily[0], day = s.schedules.find(x => x.unit === 'day'); s.schedules = [day];
  const D = (id, date, work) => ({ ...d0, id, date, work, prog: {}, photos: [] });
  s.daily = [...Array.from({ length: 9 }, (_, n) => D('x' + n, `2026-11-${10 + n}`, `作業${n}`)), D('p', '2026-12-26', '午前'), D('q', '2026-12-26', '午後'), D('u', '', '日付なし')];
  await g.evaluate(x => window.__sekou.addSite(x, 'daily'), s); await tabTo(g, 'daily'); await g.waitForSelector('#dailyMade');
  // 一覧：同じ日の2件も、日付の無いものも、1つずつ。横に隠れない
  assert.match(await g.locator('#dailyMade').innerText(), /12 件/); assert.equal(await g.locator('#dailyMade button[data-id]').count(), 12);
  assert.ok(await g.evaluate(() => { const b = document.querySelector('#dailyDays').getBoundingClientRect(); return [...document.querySelectorAll('#dailyDays button')].every(x => { const r = x.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; }); }));
  await g.click('#dailyMade [data-id="x0"]'); assert.equal(await g.inputValue('[aria-label="本日の作業内容"]'), '作業0');
  // 作業日を書き換える（その日の日報が無くなる）と知らせ、戻せる
  await g.fill('[aria-label="作業日"]', '2026-12-29'); await g.waitForSelector('#dailyMoved'); await g.click('[data-act="dailyUnmove"]'); assert.equal(await g.inputValue('[aria-label="作業日"]'), '2026-11-10');
  // 写真を付けて保存 → 日報を2つ失くす → 保存した zip から、無い2件だけを写真ごと足す
  const jpg = Buffer.from(await g.evaluate(async () => { const k = document.createElement('canvas'); k.width = 80; k.height = 60; k.getContext('2d').fillRect(0, 0, 80, 60); return [...new Uint8Array(await (await new Promise(r => k.toBlob(r, 'image/jpeg'))).arrayBuffer())]; }));
  { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('#view [data-act="photoAdd"]')]); await fc.setFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: jpg }); }
  await g.waitForFunction(() => window.__sekou.ctx.site.daily.find(d => d.id === 'x0').photos.length === 1);
  const zp = join(tmp, 'v167.zip'); { const [d] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.click('#top [data-act="save"]')]); await d.saveAs(zp); }
  await g.waitForTimeout(300); while (await g.locator('.modal').count()) await box().locator('.head .x').click();
  await g.evaluate(() => { const k = window.__sekou.ctx; k.site.daily = k.site.daily.filter(d => !['x0', 'q'].includes(d.id)); k.site.daily.find(d => d.id === 'p').work = '午前（直した）'; k.save(); }); await tabTo(g, 'info'); await tabTo(g, 'daily');
  await pick('[data-act="dailyBack"]', zp); await g.waitForSelector('#mergeBox');
  await shot('merge_daily');
  // 同じ日の日報がもうあるもの（12/26 の午後）は、はじめはチェックなし。選べば足せる
  assert.deepEqual(await box().locator('#mergeBox input').evaluateAll(a => a.map(x => x.checked)), [false, true]); assert.match(await box().innerText(), /もうあります[\s\S]*午後/); await box().locator('#mergeBox input').first().check(); assert.match(await g.locator('#mergeCount').innerText(), /2 件/);
  await foot('足す'); await g.waitForFunction(() => !document.querySelector('.modal'));
  let v = await st(); assert.equal(v.daily.find(d => d.work === '午前（直した）') != null, true); assert.ok(v.daily.some(d => d.work === '作業0' && d.photos.length === 1) && v.daily.some(d => d.work === '午後')); assert.equal(v.daily.filter(d => d.date).length >= 11, true);
  await g.click('#dailyMade [data-day="2026-11-10"]'); await g.waitForFunction(() => [...document.querySelectorAll('#view img')].some(i => i.naturalWidth === 80));
  // もう一度：足すものは無い
  const n1 = v.daily.length; { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('[data-act="dailyBack"]')]); await fc.setFiles(zp); }
  await g.waitForFunction(() => /ファイルにありませんでした/.test(document.querySelector('#toasts')?.textContent || '')); assert.equal(await g.locator('.modal').count(), 0); assert.equal((await st()).daily.length, n1);
  // 「開く」：同じ現場 → 無いものだけを足す。元に戻せる
  await g.evaluate(() => { const k = window.__sekou.ctx; k.site.todos = k.site.todos.slice(1); k.site.schedules[0].tasks = k.site.schedules[0].tasks.slice(1); k.step?.(); k.save(); });
  const b4 = await st(); await pick('#side [data-act="open"]', zp); await foot('無いものだけを足す'); await g.waitForSelector('#mergeBox'); await shot('merge_open'); await foot('足す'); await g.waitForFunction(() => !document.querySelector('.modal'));
  v = await st(); assert.equal(v.todos.length, b4.todos.length + 1); assert.equal(v.schedules[0].tasks.length, b4.schedules[0].tasks.length + 1); assert.equal(v.daily.length, b4.daily.length);
  await g.click('#undoBtn'); await g.waitForFunction(n => window.__sekou.ctx.site.todos.length === n, b4.todos.length);
  // 工程表の表：1件だけ新しい・1件は日付が違う
  const t = (await st()).schedules[0].tasks, row = x => [x.kubun, x.name, x.sd, x.ed].join(',');
  const csv = join(tmp, 'v167.csv'); writeFileSync(csv, '\ufeff区分,作業内容,開始,終了\n' + [row(t[0]), row({ ...t[1], ed: '2027-01-15' }), '追加工事,新しい作業,2026-12-28,2026-12-29'].join('\n') + '\n');
  await tabTo(g, 'sched'); await pick('#view [data-act="schedImport"]', csv); await shot('import_diff'); assert.match(await g.locator('#impDiff').innerText(), /新しい作業/);
  await foot('取り込む'); await g.waitForFunction(() => !document.querySelector('.modal')); v = (await st()).schedules[0].tasks; assert.equal(v.length, t.length + 1); assert.equal(v[2].name, '新しい作業'); assert.equal(v[1].ed, t[1].ed);
  // ファイル：同じ名前・同じ大きさは、はじめからチェックが付かない
  await tabTo(g, 'zumen'); const f = n => ({ name: n, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sample') });
  await pick('#view [data-act="docImport"]', [f('A.pdf')]); await foot('取り込む'); await g.waitForFunction(() => !document.querySelector('.modal')); const n2 = (await st()).docs.length;
  await pick('#view [data-act="docImport"]', [f('A.pdf'), f('B.pdf')]); assert.deepEqual(await box().locator('tbody input[type=checkbox]').evaluateAll(a => a.map(x => x.checked)), [false, true]); await shot('import_files');
  await foot('取り込む'); await g.waitForFunction(() => !document.querySelector('.modal')); assert.equal((await st()).docs.length, n2 + 1);
  await c.close(); ok('照合：日報は全部見える・保存したファイルから無い日報だけを足す・開く／工程表／ファイルの取り込みも、無いものだけ');
}

// Ver1.64：過去の日報を、日付のボタンから開いて直す・足す
if (part(4)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1280, height: 900 } }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v164d: ' + e.message)); await g.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  const s = JSON.parse(JSON.stringify(FIX)), day = s.schedules.find(x => x.unit === 'day'), d0 = s.daily[0]; s.schedules = [day];
  day.tasks = [{ ...day.tasks[0], id: 'ta', name: '据付', sd: '2026-12-26', ed: '2026-12-30', prog: 0, asd: '', aed: '', byDaily: undefined }];
  s.daily = [{ ...d0, id: 'd26', date: '2026-12-26', prog: { ta: 20 } }, { ...d0, id: 'd30', date: '2026-12-30', prog: {}, workers: d0.workers.slice(0, 1) }];
  await g.evaluate(x => window.__sekou.addSite(x, 'daily'), s); await tabTo(g, 'daily'); await g.waitForSelector('#dailyDays');
  const days = () => g.evaluate(() => [...document.querySelectorAll('#dailyDays button[data-day]')].map(b => `${b.dataset.day.slice(5)}${b.classList.contains('has') ? '済' : ''}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)), cur = () => g.inputValue('[aria-label="作業日"]');
  const v = await days(); assert.ok(v.includes('12-26済') && v.includes('12-30済*') && v.includes('12-28'), v.join());
  // ある日：開いて直せる
  await g.click('#dailyDays [data-day="2026-12-26"]'); assert.equal(await cur(), '2026-12-26'); assert.ok((await days()).includes('12-26済*'));
  await g.fill('[aria-label="本日の作業内容"]', '直した内容'); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.daily.find(d => d.id === 'd26').work), '直した内容');
  // 無い日：その日の日報ができ、直前の日報（12/26）の作業者を引き継ぐ。進捗率は、その日の実績として工程表に入る
  await g.click('#dailyDays [data-day="2026-12-28"]'); assert.equal(await cur(), '2026-12-28');
  assert.equal(await g.evaluate(() => window.__sekou.ctx.site.daily.find(d => d.date === '2026-12-28').workers.length), d0.workers.length);
  await g.fill('#dailyLink .prog-num', '100'); await g.locator('#dailyLink .prog-num').dispatchEvent('change');
  assert.deepEqual(await g.evaluate(() => { const t = window.__sekou.ctx.site.schedules[0].tasks[0]; return [t.prog, t.asd, t.aed]; }), [100, '2026-12-26', '2026-12-28']);
  // 休みの日など、ボタンに無い日も、日付を選んで足せる。もうある日を選ぶと、2つ目は作らずに開く
  const n0 = await g.evaluate(() => window.__sekou.ctx.site.daily.length), pick = async x => { await g.fill('#dailyPick', x); await g.click('[data-act="dailyAt"]'); };
  await pick('2026-12-20'); assert.equal(await cur(), '2026-12-20'); assert.ok((await days()).includes('12-20済*')); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.daily.length), n0 + 1);
  await pick('2026-12-26'); assert.equal(await cur(), '2026-12-26'); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.daily.length), n0 + 1);
  await c.close(); ok('日報：過去の日を日付のボタンで開いて直せる・無い日は作れる・進捗率はその日の実績になる');
}

// Ver1.64：ファイル待ちの文書から、元のメールへ行ける
if (part(4)) {
  const c = await browser.newContext({ reducedMotion: 'reduce', locale: 'ja-JP', viewport: { width: 1500, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v164m: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await c.route('https://**', r => r.fulfill({ body: 'ok' }));
  const s = JSON.parse(JSON.stringify(FIX)), mk = (id, title, src) => ({ id, group: 'zumen', type: 'その他', no: id, title, status: '作成中', tpl: null, cur: { rev: 1, date: '2026-12-29', note: '', by: '', file: null, body: null, issued: '', want: `${title}.pdf`, src }, history: [] });
  s.docs = [mk('M1', '全体工程', 'メール 2026/12/29 現場 太郎'), mk('M2', '配置図', 'https://outlook.office365.com/owa/?ItemID=AA%3D'), mk('M3', '仕様書', 'https://example.com/f/1')];
  await g.evaluate(x => window.__sekou.addSite(x, 'zumen'), s); await tabTo(g, 'zumen');
  const row = t => g.locator('table.docs tbody tr', { hasText: t });
  assert.equal(await row('配置図').locator('a').innerText(), 'メールを開く'); assert.equal(await row('仕様書').locator('a').innerText(), '置いてある所を開く');
  const [pop] = await Promise.all([g.waitForEvent('popup'), row('全体工程').locator('[data-act="mailFind"]').click()]); assert.match(pop.url(), /^https:\/\/outlook\.office\.com\/mail\//); await pop.close();
  await g.bringToFront(); assert.equal(await g.evaluate(() => navigator.clipboard.readText()), '全体工程');
  await row('全体工程').locator('[data-act="srcLink"]').click(); await g.fill('[aria-label^="置いてある所"]', 'https://outlook.office.com/mail/id/AA'); await g.locator('.modal .foot button', { hasText: '決定' }).click();
  assert.equal(await row('全体工程').locator('a').innerText(), 'メールを開く'); assert.equal(await row('全体工程').locator('a').getAttribute('href'), 'https://outlook.office.com/mail/id/AA');
  await c.close(); ok('図面・仕様書：ファイル待ちの文書から、元のメールを開ける・探せる・リンクを張れる');
}

// Ver1.63：1日分の文が1ページより長い月報でも、文の行の途中でページが分かれない（ページの下の端・次のページの上の端に、字の切れはしが無い）
if (part(4)) {
  const s = JSON.parse(JSON.stringify(FIX)); s.daily[0].work = Array.from({ length: 170 }, (_, j) => `・作業その${j + 1}を行い、国の字を並べて確かめる`).join('\n');
  const c = await browser.newContext({ acceptDownloads: true, reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage(); g.setDefaultTimeout(20000);
  g.on('pageerror', e => errors.push('v163: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(x => window.__sekou.addSite(x, 'shiryo'), s);
  await tabTo(g, 'shiryo'); await tap(g, '[data-act="outSet"]'); await g.evaluate(() => { for (const x of document.querySelectorAll('#outList input')) if (x.checked !== /月報/.test(x.closest('label')?.textContent || '')) x.click(); });
  const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.locator('.modal').last().locator('.foot button', { hasText: '出す' }).first().click()]); const f = join(tmp, 'v163.pdf'); await dl.saveAs(f);
  const buf = readFileSync(f), t = buf.toString('latin1'), pics = [...t.matchAll(/\/Subtype \/Image[^\n]*\/Length (\d+) >>\nstream\n/g)].map(m => buf.subarray(m.index + m[0].length, m.index + m[0].length + +m[1]).toString('base64'));
  assert.ok(pics.length >= 3, `月報のページが少ない：${pics.length}`);
  const ink = await g.evaluate(async list => { const out = []; for (const b of list) { const im = new Image(); im.src = 'data:image/jpeg;base64,' + b; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d'); x.drawImage(im, 0, 0); const row = y => { const d = x.getImageData(0, y, im.width, 1).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 120) n++; return n; }; out.push([row(0) + row(1), row(im.height - 1) + row(im.height - 2)]); } return out; }, pics);
  assert.deepEqual(ink.flatMap(([a, b], k) => [k ? a : 0, k < ink.length - 1 ? b : 0]), ink.flatMap(() => [0, 0]), `文の行の途中でページが分かれている：${JSON.stringify(ink)}`);
  await c.close(); ok('月報：1日分の文が1ページより長くても、行の途中でページが分かれない');
}

// Ver1.62：パソコンの表示倍率（Windows の 125%・150% など）が違っても、PDF の罫線が閉じている・印刷が1ページに収まる
//   倍率は、ブラウザの起動の指定で本当に変える（newContext の deviceScaleFactor では、罫線の太さの丸めが変わらず、ずれが出ない）
if (part(4)) {
  const s = JSON.parse(JSON.stringify(FIX)), d0 = s.daily[0]; s.daily = [];
  for (let k = 0; k < 4; k++) s.daily.push({ ...JSON.parse(JSON.stringify(d0)), id: `z${k}`, date: `2026-12-2${3 + k}`, work: Array.from({ length: 6 + k * 13 }, (_, j) => `・作業その${j + 1}`).join('\n') });
  for (let k = 0; k < 40; k++) s.todos.push({ ...s.todos[0], id: `y${k}`, no: k + 3, content: `確認すること その${k + 1}` });
  const g0 = s.schedules[1].tasks[0]; s.schedules[1].tasks = Array.from({ length: 50 }, (_, k) => ({ ...g0, id: `k${k}`, name: `作業 ${k + 1}` }));
  s.schedules.reverse(); const seen = [];
  await Promise.all([1, 1.25, 1.5, 2].map(async z => {
    const b = await chromium.launch({ args: [`--force-device-scale-factor=${z}`] });
    try {
      const c = await b.newContext({ viewport: null, acceptDownloads: true, reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage(); g.setDefaultTimeout(20000);
      g.on('pageerror', e => errors.push(`v162 ${z}: ` + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou); await g.evaluate(x => { window.print = () => {}; window.__sekou.addSite(x, 'shiryo'); }, s);
      assert.equal(await g.evaluate(() => devicePixelRatio), z);
      await tabTo(g, 'shiryo'); await tap(g, '[data-act="outSet"]'); await g.evaluate(() => { for (const x of document.querySelectorAll('#outList input')) if (!x.checked) x.click(); });
      const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.locator('.modal').last().locator('.foot button', { hasText: '出す' }).first().click()]); const f = join(tmp, `v162_${z}.pdf`); await dl.saveAs(f);
      const pages = pdfPages(readFileSync(f)), open = pages.map((ops, k) => [k + 1, openEnds(ops)]).filter(x => x[1].length);
      assert.ok(pages.length > 8, `ページが少ない：${pages.length}`); assert.deepEqual(open, [], `倍率 ${z}：罫線が閉じていないページ`);
      seen.push([z, pages.length]);
      await tabTo(g, 'sched'); await g.locator('#view [data-act="schedPrint"]').first().click(); await g.waitForSelector('.modal .paper .gf'); await g.locator('.modal').last().locator('.foot button', { hasText: '印刷・PDF' }).first().click();
      assert.equal(pdfPages(await g.pdf({ preferCSSPageSize: true, printBackground: true }), /\/Type \/Page\b(?!s)/g), 1, `倍率 ${z}：工程表の印刷が1ページに収まらない`);
    } finally { await b.close(); }
  }));
  assert.equal(new Set(seen.map(x => x[1])).size, 1, `倍率でページ数が違う：${JSON.stringify(seen)}`);
  ok('PDF・印刷：表示倍率 100%・125%・150%・200% のどれでも、罫線が閉じていて、ページの分かれ方も同じ');
}

// Ver1.61：保存・元に戻す・メール・ダイアログ
if (part(1)) {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }), g = await c.newPage(); g.setDefaultTimeout(9000);
  g.on('pageerror', e => errors.push('v161 save: ' + e.message)); await g.goto(url); await g.waitForFunction(() => window.__sekou);
  await g.evaluate(s => window.__sekou.addSite(s, 'daily'), FIX); const site1 = f => g.evaluate(f), foot = t => g.locator('.modal').last().locator('.foot button', { hasText: t }).first().click();
  // 元に戻す：日報で、続けて何回も戻せる。やり直すも同じ
  const ins = ['本日の作業内容', '次回作業', '課題等'], val = () => Promise.all(ins.map(n => g.locator('#view .dayform').getByLabel(n, { exact: true }).inputValue())), was = await val();
  for (const n of ins) { const t = g.locator('#view .dayform').getByLabel(n, { exact: true }); await t.fill('直し'); await t.blur(); await g.waitForTimeout(700); }
  const back = g.locator('#undoBtn'), redo = g.locator('#redoBtn'), E = '直し';
  await back.click(); assert.deepEqual(await val(), [E, E, was[2]]); await back.click(); assert.deepEqual(await val(), [E, was[1], was[2]]); await back.click(); assert.deepEqual(await val(), was); await redo.click(); await redo.click(); assert.deepEqual(await val(), [E, E, was[2]]);
  // 読めない写真が途中に混ざっていても、読める写真は全部入って、保存もされる
  const jpg = Buffer.from(await g.evaluate(async () => { const v = document.createElement('canvas'); v.width = 80; v.height = 60; v.getContext('2d').fillRect(0, 0, 80, 60); return [...new Uint8Array(await (await new Promise(r => v.toBlob(r, 'image/jpeg'))).arrayBuffer())]; }));
  await g.locator('#dailyPhotos input[type=file]').setInputFiles([['a.jpg', jpg], ['b.jpg', Buffer.from('x')], ['c.jpg', jpg]].map(([name, buffer]) => ({ name, mimeType: 'image/jpeg', buffer })));
  await g.waitForFunction(() => document.querySelectorAll('#dailyPhotos figure img').length === 2); await g.waitForTimeout(900); await g.reload(); await g.waitForFunction(() => window.__sekou?.ctx.site); assert.equal(await g.evaluate(() => window.__sekou.ctx.site.daily.flatMap(d => d.photos).length), 2);
  // 現場のデータでない JSON は、断る（空の現場を作らない）
  const n0 = await site1(() => window.__sekou.ctx.store.sites.length), open = async (name, mimeType, text) => { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.locator('#side [data-act="open"], #top [data-act="open"]').first().click()]); await fc.setFiles({ name, mimeType, buffer: Buffer.from(text) }); };
  await open('x.json', 'application/json', '{"name":"別のツール","version":1}'); await g.locator('.toast.err').waitFor(); assert.equal(await site1(() => window.__sekou.ctx.store.sites.length), n0);
  // 置き換えて開いたあとも、「元に戻す」で、前の内容に戻る
  const json = await site1(() => { const s = JSON.parse(JSON.stringify(window.__sekou.ctx.site)); s.info.genba = '置き換えた現場'; return JSON.stringify(s); }), g0 = await site1(() => window.__sekou.ctx.site.info.genba);
  await open('y.json', 'application/json', json); await foot('置き換える'); await g.waitForFunction(() => window.__sekou.ctx.site.info.genba === '置き換えた現場'); await back.click(); assert.equal(await site1(() => window.__sekou.ctx.site.info.genba), g0);
  // ダイアログを開いている間は、Tab キーで後ろの画面に移らない。閉じると、もとどおり
  await g.click('#top [data-act="report"]'); await g.waitForSelector('.modal'); const inside = [];
  for (let k = 0; k < 40; k++) { await g.keyboard.press('Tab'); inside.push(await g.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('.modal, #toasts'))); } assert.ok(inside.every(Boolean));
  // 報告メール：直した本文は、送信者・宛先を打っても残る。使えない宛先は知らせる
  const body = g.locator('.modal textarea').last(); await body.fill((await body.inputValue()) + '\n追伸：明日は8時に集合です。');
  const from = g.locator('.modal').getByLabel(/送信者/).first(); await from.fill('施工 花子'); assert.match(await body.inputValue(), /追伸：明日は8時に集合です。/); assert.match(await body.inputValue(), /施工 花子/);
  await g.locator('.modal .head .x').last().click(); assert.equal(await g.evaluate(() => [...document.body.children].some(e => e.inert)), false);
  await c.close(); ok('元に戻す（何回も）・無関係の JSON・置き換えを戻す・ダイアログの Tab・報告メールの直した本文');
}

assert.deepEqual(errors, []);
ok('ブラウザのエラーなし');
await browser.close();
console.log('全部 OK');
