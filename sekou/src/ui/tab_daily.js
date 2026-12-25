// 日報・月報：日報の入力と出力（作業報告書・現場用日報）、月報（工事月報・個人の月報）
import { h, formGrid, tableEdit, confirmDlg, toast, preview } from './ui.js';
import { WORKER_COLS, newDaily, newWorker, dailyTotals, draftFromSchedule, monthlyReport, alMonthly, personNames, carryDaily, workerHours, isOvernight } from '../core/daily.js';
import { dailyHtml, monthlyHtml, alMonthlyHtml } from '../core/report.js';
import { dailyWorkbook, monthlyWorkbook, alMonthlyWorkbook } from '../core/xlsx.js';
import { siteLabel } from '../core/model.js';
import { today, fmtDate, fmtMD, fmtYM, youbi, safeName } from '../core/util.js';
import { linkedTasks, setDailyProgress, syncDaily, plannedOnDate, adoptDailyMarks } from '../core/link.js';
import { taskStatus, baseDate, validDate } from '../core/schedule.js';

const DAILY_FIELDS = [
  { k: 'date', label: '作業日', type: 'date' },
  { k: 'weather', label: '天気', type: 'select', opts: ['', '晴', '曇', '雨', '雪'] },
  { k: 'setsubi', label: '設備名称', ph: '空なら、現場情報のメーカー・型式' },
  { k: 'naiyo', label: '内容', ph: '空なら、工事名称' },
  { k: 'work', label: '本日の作業内容', type: 'area', rows: 5 },
  { k: 'next', label: '次回作業', type: 'area', rows: 3 },
  { k: 'issues', label: '課題等', type: 'area', rows: 3 }
];

export function render(root, ctx) {
  const mode = ctx.ui.dailyMode || 'daily';
  root.append(h('div', { class: 'seg', role: 'tablist' },
    [['daily', '日報'], ['monthly', '月報（工事）'], ['al', '月報（個人）']].map(([k, label]) =>
      h('button', { class: k === mode ? 'on' : '', 'data-seg': k, onclick: () => { ctx.ui.dailyMode = k; ctx.render(); } }, label))));
  const body = h('div', {});
  root.append(body);
  if (mode === 'daily') daily(body, ctx);
  else if (mode === 'monthly') monthly(body, ctx);
  else al(body, ctx);
}

// 作業者の表：休憩の右に、その行の作業時間（終了 − 開始 − 休憩）を見せる。終了が開始より前の行は「翌日まで」（夜間工事。打ち間違いにも気づける）
const WORKER_VIEW_COLS = [
  ...WORKER_COLS.slice(0, 5),
  { label: '時間(h)', w: 96, calc: w => (isOvernight(w) ? { text: `${workerHours(w)}（翌日まで）`, warn: true } : workerHours(w)) },
  ...WORKER_COLS.slice(5)
];

const dayLabel = x => x.date ? `${fmtDate(x.date)}（${youbi(x.date)}）` : '（日付なし）';

function daily(root, ctx) {
  const site = ctx.site;
  site.daily.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const d = site.daily.find(x => x.id === ctx.ui.dailyId) || site.daily[0];
  const add = from => {
    const n = from ? carryDaily(from, today()) : newDaily(today()); // 引き継ぐのは設備名称と作業者（時間外は 0 に戻す。内容は引き継がない）
    site.daily.push(n); ctx.ui.dailyId = n.id; ctx.save(); ctx.render();
  };
  if (!d) {
    root.append(h('div', { class: 'welcome' }, h('h2', {}, '日報'),
      h('p', {}, '1日分を入れると、「作業報告書（客先・社内向け）」と「現場用日報（作業者の時間・交通費）」の2つを出せます。月報は、日報から自動で集計します。'),
      h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'dailyNew', onclick: () => add() }, '日報を作る'))));
    return;
  }
  ctx.ui.dailyId = d.id;
  const sum = h('div', { class: 'cap' });
  const drawSum = () => {
    const t = dailyTotals(d);
    sum.textContent = `人員 ${t.people}人（${Object.entries(t.byCompany).map(([c, n]) => `${c} ${n}`).join('、') || '—'}）　作業時間 ${t.hours}h　時間外 ${t.overtime}h　交通費 ${t.fare}円`;
  };
  const name = kind => `${kind}_${safeName(siteLabel(site))}_${(d.date || '').replace(/-/g, '')}`;
  // 工程表の作業（この日）：ここで入れた進捗率が、工程表の進捗率・実績の開始と終了に入る
  adoptDailyMarks(site); // 前の版で入れた進捗率にも、日報から入れた印を付ける
  const link = h('div', { id: 'dailyLink' });
  // 時間刻みの工程表の、この日の予定（見るだけ）
  const plan = h('div', { id: 'dailyPlan' });
  // 同じ作業日の日報がほかにあるとき（人数は日ごとに合計するので、間違って2つ作ると倍になる）
  const dup = h('div', { id: 'dailyDup', class: 'warnline' });
  const drawDup = () => {
    const n = validDate(d.date) ? site.daily.filter(x => x !== d && x.date === d.date).length : 0;
    dup.textContent = n ? `⚠ 同じ作業日の日報が、ほかに ${n} 件あります。人数は合計して工程表の「実績人員」に出ます（昼・夜で分けたときは、そのままで構いません）。間違って2つ作ったときは、片方を削除してください。` : '';
  };
  const drawPlan = () => {
    plan.replaceChildren(...plannedOnDate(site, d).flatMap(({ s, rows, crew }) => [
      h('h4', {}, `${s.name}（時間刻み）の、この日の予定`),
      crew ? h('p', { class: 'msg' }, `入場の予定：${[crew.people !== '' && crew.people != null ? `${crew.people}人` : '', crew.cars !== '' && crew.cars != null ? `車両 ${crew.cars}台` : '', crew.memo || ''].filter(Boolean).join('　')}`) : null,
      rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['時間', '区分', '作業内容', '担当'].map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(({ t, time }) => h('tr', {}, h('td', {}, time), h('td', {}, t.kubun || ''), h('td', {}, t.name), h('td', {}, t.tanto || '')))))) : null,
    ]).filter(Boolean));
  };
  const drawLink = () => {
    const many = site.schedules.filter(x => x.unit === 'day').length > 1;
    const rows = linkedTasks(site, d);
    const range = (a, b) => (validDate(a) ? `${fmtMD(a)}${validDate(b) && b !== a ? `〜${fmtMD(b)}` : ''}` : '');
    link.replaceChildren(
      h('p', { class: 'msg' }, 'この日の工程表の作業です（予定がこの日にかかる作業と、遅れている作業）。進捗率を入れると、工程表の「進捗率」「実績の開始・終了」に入り、作業報告書にも出ます。作業日を直す・日報を削除すると、工程表も直ります。作業者の人数と天気は、工程表の「実績人員・天候」に出ます。'),
      !site.schedules.some(x => x.unit === 'day') ? h('div', { class: 'empty' }, '1日刻みの工程表（ガントチャート）を作ると、ここにその日の作業が出ます。')
        : !validDate(d.date) ? h('div', { class: 'empty' }, '作業日を入れると、その日の作業が出ます。')
        : !rows.length ? h('div', { class: 'empty' }, '工程表に、この日の作業はありません。')
        : h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
          h('thead', {}, h('tr', {}, [...(many ? ['工程表'] : []), '区分', '作業内容', '予定', '実績', '工程表の進捗率', '状態', 'この日の進捗率(%)'].map(x => h('th', {}, x)))),
          h('tbody', {}, rows.map(({ s, t }) => {
            const act = h('td', {}), now = h('td', {}), st = h('td', {});
            const show = () => { act.textContent = range(t.asd, t.aed) + (validDate(t.asd) && !validDate(t.aed) ? '〜' : ''); now.textContent = `${Math.round(+t.prog) || 0}%`; st.textContent = taskStatus(t, baseDate(s)); };
            show();
            const inp = h('input', { type: 'number', min: 0, max: 100, step: 5, 'data-task': t.id, 'aria-label': `${t.name} の、この日の進捗率`, value: d.prog?.[t.id] ?? '', style: { width: '90px' },
              onchange: e => { setDailyProgress(site, d, t.id, e.target.value); e.target.value = d.prog[t.id] ?? ''; s.updated = today(); ctx.save(); show(); } });
            return h('tr', {}, ...(many ? [h('td', {}, s.name)] : []), h('td', {}, t.kubun || ''), h('td', {}, t.name), h('td', {}, range(t.sd, t.ed || t.sd)), act, now, st, h('td', {}, inp));
          })))));
  };
  root.append(
    h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '日報'),
      h('select', { id: 'dailySel', 'aria-label': '日報を選ぶ', onchange: e => { ctx.ui.dailyId = e.target.value; ctx.render(); } },
        site.daily.map(x => h('option', { value: x.id, selected: x.id === d.id }, dayLabel(x)))),
      h('button', { 'data-act': 'dailyNew', onclick: () => add() }, '追加'),
      h('button', { 'data-act': 'dailyCopy', title: '設備名称と作業者を引き継いで、今日の日報を作る（時間外は 0 に戻します。内容・作業の文は引き継ぎません）', onclick: () => add(d) }, '作業者を引き継いで追加'),
      h('button', { class: 'danger', 'data-act': 'dailyDel', onclick: async () => { if (await confirmDlg(`${fmtDate(d.date) || '日付なし'} の日報を削除します。${Object.keys(d.prog || {}).length ? '\nこの日報で入れた進捗率は、工程表から取り消します（残りの日報の値に戻ります）。' : ''}`, '削除する', true)) { site.daily = site.daily.filter(x => x.id !== d.id); syncDaily(site, d); ctx.ui.dailyId = null; ctx.save(); ctx.render(); } } }, '削除'),
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'dailyXlsx', onclick: () => ctx.xlsx(`${name('日報')}.xlsx`, dailyWorkbook(site, d)) }, 'Excel'),
      h('button', { 'data-act': 'dailyAl', onclick: () => preview('現場用日報', dailyHtml(site, d, 'al')) }, '現場用日報'),
      h('button', { class: 'primary', 'data-act': 'dailyPrint', onclick: () => preview('作業報告書', dailyHtml(site, d, 'houkoku')) }, '作業報告書')),
    h('section', { class: 'card' }, h('h3', {}, '作業の内容'),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'dailyDraft', title: '工程表の、この日の作業を「本日の作業内容」に入れる', onclick: () => {
        const t = draftFromSchedule(site, d.date);
        if (!t) { toast('工程表に、この日の作業がありません。', 'err'); return; }
        d.work = d.work ? `${d.work}\n${t}` : t; ctx.save(); ctx.render();
      } }, '工程表から下書き')),
      // 作業日を直しても画面は作り直さず、上の一覧の文字だけを直す（日付をキーで打つ途中で、入力が途切れないように）
      formGrid(DAILY_FIELDS, d, k => { if (k === 'date') syncDaily(site, d); ctx.save(); if (k === 'date') { const o = document.querySelector('#dailySel option:checked'); if (o) o.textContent = dayLabel(d); drawLink(); drawPlan(); drawDup(); } }), dup),
    h('section', { class: 'card' }, h('h3', {}, '工程表の作業（この日）'), link, plan),
    h('section', { class: 'card' }, h('h3', {}, '作業者'),
      tableEdit({ cols: WORKER_VIEW_COLS, rows: d.workers, onChange: () => { ctx.save(); drawSum(); }, newRow: () => { const last = d.workers[d.workers.length - 1]; return newWorker(last ? { company: last.company, from: last.from, to: last.to, rest: last.rest } : { company: '株式会社APT' }); }, addLabel: '作業者を追加', empty: '作業者はまだいません。' }),
      sum));
  drawSum(); drawLink(); drawPlan(); drawDup();
}

function monthPick(ctx, extra) {
  const ym = ctx.ui.ym || (ctx.site.daily[0]?.date || today()).slice(0, 7);
  ctx.ui.ym = ym;
  return [ym, h('div', { class: 'grp' }, h('span', { class: 'cap' }, '対象月'),
    h('input', { type: 'month', id: 'ymSel', value: ym, 'aria-label': '対象月', onchange: e => { if (e.target.value) { ctx.ui.ym = e.target.value; ctx.render(); } } }), extra || null)];
}

function monthly(root, ctx) {
  const site = ctx.site;
  const [ym, pick] = monthPick(ctx);
  const r = monthlyReport(site, ym);
  site.monthly[ym] = site.monthly[ym] || { shoken: '', yotei: '' };
  const m = site.monthly[ym];
  root.append(
    h('div', { class: 'bar' }, pick, h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'monthlyXlsx', onclick: () => ctx.xlsx(`工事月報_${safeName(siteLabel(site))}_${ym.replace('-', '')}.xlsx`, monthlyWorkbook(site, ym)) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'monthlyPrint', onclick: () => preview('工事月報', monthlyHtml(site, ym)) }, '印刷・PDF')),
    h('section', { class: 'card' }, h('h3', {}, `${fmtYM(ym)} の集計（日報から自動）`),
      h('div', { class: 'stats' },
        stat('稼働日数', `${r.workDays}日`), stat('延べ人数', `${r.manDays}人日`), stat('作業時間', `${r.hours}h`), stat('時間外', `${r.overtime}h`)),
      r.rows.length ? null : h('div', { class: 'empty' }, 'この月の日報はありません。「日報」で入れると、ここに集計されます。'),
      r.byPerson.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['会社', '氏名', '日数', '時間(h)', '時間外(h)', '交通費'].map(x => h('th', {}, x)))),
        h('tbody', {}, r.byPerson.map(p => h('tr', {}, [p.company, p.name, p.days, p.hours, p.overtime, p.fare].map(x => h('td', {}, x))))))) : null),
    h('section', { class: 'card' }, h('h3', {}, '所見・翌月の予定（月報に載せる文）'),
      formGrid([{ k: 'shoken', label: '所見・進み具合', type: 'area', rows: 4 }, { k: 'yotei', label: '翌月の予定', type: 'area', rows: 3 }], m, () => ctx.save())));
}

function al(root, ctx) {
  const names = personNames(ctx.store.sites);
  const name = names.includes(ctx.ui.alName) ? ctx.ui.alName : names[0] || '';
  ctx.ui.alName = name;
  const [ym, pick] = monthPick(ctx, [h('span', { class: 'cap' }, '氏名'),
    h('select', { id: 'alName', 'aria-label': '氏名', onchange: e => { ctx.ui.alName = e.target.value; ctx.render(); } }, names.length ? names.map(n => h('option', { value: n, selected: n === name }, n)) : h('option', { value: '' }, '（日報に作業者がいません）'))]);
  const r = alMonthly(ctx.store.sites, name, ym);
  root.append(
    h('div', { class: 'bar' }, pick, h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'alXlsx', disabled: !name, onclick: () => ctx.xlsx(`月報_${safeName(name)}_${ym.replace('-', '')}.xlsx`, alMonthlyWorkbook(ctx.store.sites, name, ym)) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'alPrint', disabled: !name, onclick: () => preview('月報', alMonthlyHtml(ctx.store.sites, name, ym), { landscape: true }) }, '印刷・PDF')),
    h('p', { class: 'cap' }, 'このブラウザに入っている全部の現場の日報から、その人の行を集めます（現場をまたいで集計）。'),
    h('section', { class: 'card' }, h('h3', {}, `${name || '—'}　${fmtYM(ym)}`),
      h('div', { class: 'stats' }, stat('出勤', `${r.totals.days}日`), stat('時間', `${r.totals.hours}h`), stat('時間外', `${r.totals.overtime}h`), stat('交通費', `${r.totals.fare}円`), stat('宿泊', `${r.totals.stays}回`), stat('出張手当', `${r.totals.allowance}円`)),
      r.rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['日付', '現場・案件名', '案件No', '開始', '終了', '時間(h)', '時間外(h)', '通勤経路', '交通費', '宿泊', '出張手当'].map(x => h('th', {}, x)))),
        h('tbody', {}, r.rows.map(x => h('tr', {}, [`${fmtDate(x.date)}（${youbi(x.date)}）`, x.genba, x.ankenNo, x.from, x.to, x.hours, x.overtime, x.route, x.fare, x.stay, x.allowance].map(v => h('td', {}, v))))))) : h('div', { class: 'empty' }, 'この月の行はありません。')));
}

const stat = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'cap' }, label), h('b', {}, value));

