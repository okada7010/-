// 日報・月報：日報の入力と出力（日報・現場用日報）、月報（工事月報）
import { h, clear, once, formGrid, tableEdit, confirmDlg, toast, preview, narrow, foldBar, cardsOn, cardSwitch } from './ui.js';
import { burst } from './micro.js';
import { addPhotos, photoNote, thumb, photoUrls, photoBytes } from './photo.js';
import { WORKER_COLS, PHOTO_MAX, WEATHER, workerLists, newDaily, newWorker, dailyTotals, draftFromSchedule, nextFromSchedule, freshNextHead, addLines, monthlyReport, carryDaily, dailyBook, oldFirst, nearestDaily, workerHours, isOvernight } from '../core/daily.js';
import { dailyHtml, monthlyHtml } from '../core/report.js';
import { STAMP_LABELS } from '../core/stamps.js';
import { stampPart } from './stamp_form.js';
import { dailyXl, monthlyXl } from '../core/report_xlsx.js';
import { reportWorkbook } from './html_xlsx.js';
import { siteLabel, sekoshaOf } from '../core/model.js';
import { today, fmtDate, fmtMD, fmtYM, youbi, safeName } from '../core/util.js';
import { linkedTasks, setDailyProgress, syncDaily, plannedOnDate, planTitle, planCrew, adoptDailyMarks } from '../core/link.js';
import { dailyPrompt, readDaily } from '../core/ask.js';
import { askDlg, draftDlg } from './ask.js';
import { setNum } from './num.js';
import { ST_TAG } from './tab_sched.js';
import { taskStatus, validDate } from '../core/schedule.js';

// cls：PC での並べ方（style.css の .dayform）
const DAILY_FIELDS = [
  { k: 'date', label: '作業日', cls: 'f-date', type: 'date' },
  { k: 'weather', label: '天気', cls: 'f-weather', type: 'chips', opts: WEATHER },
  { k: 'setsubi', label: '設備名称', cls: 'f-half', ph: '空なら、現場情報のメーカー・型式' },
  { k: 'naiyo', label: '内容', cls: 'f-half', ph: '空なら、工事名称' },
  { k: 'work', label: '本日の作業内容', cls: 'f-work', type: 'area', rows: 5 },
  { k: 'next', label: '次回作業', cls: 'f-next', type: 'area', rows: 3 },
  { k: 'issues', label: '課題等', cls: 'f-issues', type: 'area', rows: 3 }
];

export function render(root, ctx) {
  const mode = ctx.ui.dailyMode || 'daily';
  root.append(h('div', { class: 'seg', role: 'tablist' },
    [['daily', '日報'], ['monthly', '月報']].map(([k, label]) =>
      h('button', { role: 'tab', 'aria-selected': k === mode ? 'true' : 'false', class: k === mode ? 'on' : '', 'data-seg': k, onclick: () => { ctx.ui.dailyMode = k; ctx.render(); } }, label))));
  const body = h('div', {});
  root.append(body);
  if (mode === 'monthly') monthly(body, ctx);
  else daily(body, ctx);
}

// 作業者の表：休憩の右に、その行の作業時間（終了 − 開始 − 休憩）を見せる。終了が開始より前の行は「翌日まで」（夜間工事。打ち間違いにも気づける）
const WORKER_VIEW_COLS = [
  ...WORKER_COLS.slice(0, 5).map(c => (['company', 'name'].includes(c.k) ? { ...c, list: `dl-${c.k}` } : c)),   // 会社・氏名は、候補を出す
  { label: '時間(h)', w: 96, calc: w => (isOvernight(w) ? { text: `${workerHours(w)}（翌日まで）`, warn: true } : workerHours(w)) },
  ...WORKER_COLS.slice(5)
];

const dayLabel = x => (x.date ? `${narrow.matches && x.date.slice(0, 4) === today().slice(0, 4) ? fmtMD(x.date) : fmtDate(x.date)}（${youbi(x.date)}）` : '（日付なし）');
// スマホのカード：作業者1人分
const workerFace = w => [h('b', { class: 'nm' }, w.name || '（氏名なし）'), h('small', {}, [w.company, `${w.from || '—'}〜${w.to || '—'}${isOvernight(w) ? '（翌日まで）' : ''}`, `${workerHours(w)}h`, +w.overtime ? `時間外 ${w.overtime}h` : ''].filter(Boolean).join('　')),
  w.route || +w.fare || w.stay || +w.allowance ? h('small', {}, [w.route, +w.fare ? `交通費 ${w.fare}円` : '', w.stay ? `宿泊 ${w.stay}` : '', +w.allowance ? `出張手当 ${w.allowance}円` : ''].filter(Boolean).join('　')) : null];

function daily(root, ctx) {
  const site = ctx.site;
  site.daily.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const d = site.daily.find(x => x.id === ctx.ui.dailyId) || site.daily[0];
  const add = from => {
    const n = from ? carryDaily(from, today()) : newDaily(today()); // 引き継ぐのは設備名称と作業者（時間外は 0 に戻す。内容は引き継がない）
    site.daily.push(n); ctx.ui.dailyId = n.id; ctx.save(); ctx.render();
  };
  // 日付から開く：その日の日報があれば開く。無ければ、直前の日報の設備名称と作業者を引き継いで作る
  const openDay = date => {
    let x = site.daily.find(y => y.date === date);
    if (!x) {
      ctx.step();
      const from = nearestDaily(site.daily, date);
      x = from ? carryDaily(from, date) : newDaily(date); site.daily.push(x); ctx.save();
      toast(`${fmtMD(date)}（${youbi(date)}）の日報を作りました${from ? `（${fmtMD(from.date)}の日報から、設備名称と作業者を引き継いでいます）` : ''}。`);
    }
    ctx.ui.dailyId = x.id; ctx.render();
  };
  // 作った日報は、1件ずつ全部を並べる（横に送らないと見えない、ということが無いように、折り返す）。まだ無い日は、別の段に分ける
  const days = h('div', { id: 'dailyDays' }), other = h('summary', {});
  const chip = (o, date, small) => h('button', { 'data-day': date, ...o }, h('b', {}, date ? fmtMD(date) : '日付なし'), date ? h('i', {}, `（${youbi(date)}）`) : null, h('small', {}, small));
  const fold = (xs, max, key, pick) => { const all = ctx.ui[key] || xs.length <= max, cut = all ? xs : xs.filter((x, n) => n < max || pick(x)); return [cut, xs.length - cut.length]; };
  // 並び：はじめは、左から古い順。選んだ並びは、このブラウザが覚える。多いときは、どちらの並びでも、古い方をたたむ
  const isOld = () => ctx.store.dayOrder !== 'new';
  const orderIn = h('select', { 'aria-label': '日報の並び', onchange: e => { ctx.store.dayOrder = e.target.value; ctx.saveApp(); drawDays(); orderIn.focus(); } }, h('option', { value: 'old' }, '左から古い順'), h('option', { value: 'new' }, '左から新しい順'));
  orderIn.value = isOld() ? 'old' : 'new';
  const drawDays = () => {
    const { made, yet } = dailyBook(site, today()), year = today().slice(0, 4);
    other.textContent = yet.length ? `まだ無い日が ${yet.length} 日・ほかの日` : 'ほかの日';
    const old = isOld(), ord = (xs, dateOf) => (old ? oldFirst(xs, dateOf) : xs), put = (btns, m) => (old ? [m, ...btns] : [...btns, m]);
    const [a, an] = fold(made, innerWidth < 900 ? 6 : 14, 'dailyAll', x => x === d), [b, bn] = fold(yet, 7, 'dailyYet', () => false);
    const more = (key, n, what) => (n ? h('button', { class: 'more', 'data-act': key, onclick: () => { ctx.ui[key] = true; drawDays(); } }, `ほか ${n} ${what}も見せる`) : null);
    const row = (id, cap, ...xs) => h('div', { class: 'dayrow', id, role: 'group', 'aria-label': cap }, h('b', { class: 'cap' }, cap), h('div', { class: 'daystrip' }, xs.filter(Boolean)));
    const withOrder = el => { if (made.length > 1) { el.classList.add('ord'); el.append(orderIn); } return el; };
    clear(days).append(...[
      made.length ? withOrder(row('dailyMade', `作った日報（${made.length} 件）`, ...put(ord(a, x => x.date).map(x => chip({ 'data-id': x.id, class: 'has', 'aria-pressed': x === d ? 'true' : 'false', title: '開いて直す', onclick: () => { ctx.ui.dailyId = x.id; ctx.render(); } }, validDate(x.date) ? x.date : '',
        x === d ? '表示中' : validDate(x.date) && x.date.slice(0, 4) !== year ? `${x.date.slice(0, 4)}年` : '直す')), more('dailyAll', an, '件')))) : null,
      yet.length ? row('dailyNone', 'まだ無い日', ...put(ord(b, x => x).map(x => chip({ class: 'yet', title: 'この日の日報を作る', onclick: () => openDay(x) }, x, '＋ 作る')), more('dailyYet', bn, '日'))) : null].filter(Boolean));
  };
  const pickDay = h('input', { type: 'date', id: 'dailyPick', 'aria-label': '日報を開く日', title: '一覧に無い日（休みの日など）も選べます' });
  const dayCard = h('div', { class: 'daycard' }, days,
    h('div', { class: 'dayany' }, h('span', { class: 'cap' }, 'ほかの日'), pickDay, h('button', { 'data-act': 'dailyAt', onclick: () => { if (validDate(pickDay.value)) openDay(pickDay.value); else toast('日付を選んでください。', 'err'); } }, '開く・作る'),
      h('button', { 'data-act': 'dailyBack', title: '「保存」「全現場を保存」で作ったファイルと照合して、いまの現場に無い日報だけを足す', onclick: () => ctx.pickMissing(['daily'], '日報') }, '保存したファイルから、無い日報を足す')));
  drawDays();
  if (!d) {
    root.append(h('div', { class: 'welcome' }, h('h2', {}, '日報'),
      h('p', {}, '1日分を入れると、「日報（客先・社内向け。全工程の進捗つき）」と「現場用日報（作業者の時間・交通費）」の2つを出せます。月報は、日報から自動で集計します。'),
      h('div', { class: 'bar' }, h('button', { class: 'primary', 'data-act': 'dailyNew', onclick: () => add() }, '今日の日報を作る'))), h('section', { class: 'card' }, dayCard));
    return;
  }
  ctx.ui.dailyId = d.id;
  const sum = h('div', { class: 'cap' });
  const drawSum = () => {
    const t = dailyTotals(d);
    setNum(sum, `人員 ${t.people}人（${Object.entries(t.byCompany).map(([c, n]) => `${c} ${n}`).join('、') || '—'}）　作業時間 ${t.hours}h　時間外 ${t.overtime}h　交通費 ${t.fare}円`);
  };
  const name = kind => `${kind}_${safeName(siteLabel(site))}_${(d.date || '').replace(/-/g, '')}`;
  // 工程表の作業（この日）：ここで入れた進捗率が、工程表の進捗率・実績の開始と終了に入る
  adoptDailyMarks(site); // 前の版で入れた進捗率にも、日報から入れた印を付ける
  const link = h('div', { id: 'dailyLink' });
  // 時間刻みの工程表の、この日の予定（見るだけ）
  const plan = h('div', { id: 'dailyPlan' });
  // 同じ作業日の日報がほかにあるとき（人数は日ごとに合計するので、間違って2つ作ると倍になる）
  const dup = h('div', { id: 'dailyDup', class: 'warnline' });
  const date0 = d.date;   // 開いたときの作業日：変えると、その日の日報は無くなる（別の日の分を作るつもりで、日付を書き換えたときに気づけるように）
  const moved = h('div', { id: 'dailyMoved', class: 'warnline' });
  const drawMoved = () => {
    const on = validDate(date0) && validDate(d.date) && d.date !== date0 && (String(d.work || '').trim() || Object.keys(d.prog || {}).length || d.photos?.length) && !site.daily.some(x => x.date === date0);
    clear(moved).append(...(on ? [`⚠ ${fmtMD(date0)}（${youbi(date0)}）の日報の日付を、${fmtMD(d.date)}（${youbi(d.date)}）に変えました。${fmtMD(date0)}の日報は無くなります。別の日の分を作るときは、日付を戻してから、上の「まだ無い日」か「ほかの日」で作ってください。 `,
      h('button', { 'data-act': 'dailyUnmove', onclick: () => { d.date = date0; syncDaily(site, d); ctx.save(); ctx.render(); } }, `${fmtMD(date0)} に戻す`)] : []));
  };
  const drawDup = () => {
    const n = validDate(d.date) ? site.daily.filter(x => x !== d && x.date === d.date).length : 0;
    dup.textContent = n ? `⚠ 同じ作業日の日報が、ほかに ${n} 件あります。人数は合計して工程表の「実績人員」に出ます（昼・夜で分けたときは、そのままで構いません）。間違って2つ作ったときは、片方を削除してください。` : '';
  };
  const drawPlan = () => {
    plan.replaceChildren(...plannedOnDate(site, d).flatMap(({ s, rows, crew }) => [
      h('h4', {}, `${planTitle(s.name)}の、この日の予定`),
      crew ? h('p', { class: 'msg' }, `入場の予定：${planCrew(crew)}`) : null,
      rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['時間', '区分', '作業内容', '担当'].map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(({ t, time }) => h('tr', {}, h('td', {}, time), h('td', { class: 'nw' }, t.kubun || ''), h('td', {}, t.name), h('td', {}, t.tanto || '')))))) : null,
    ]).filter(Boolean));
  };
  const drawLink = () => {
    const many = site.schedules.filter(x => x.unit === 'day').length > 1;
    const rows = linkedTasks(site, d);
    const range = (a, b) => (validDate(a) ? `${fmtMD(a)}${validDate(b) && b !== a ? `〜${fmtMD(b)}` : ''}` : '');
    const card = cardsOn();
    const row = ({ s, t }) => {
      const cell = card ? 'span' : 'td', act = h(cell, {}), now = h(cell, {}), st = h(cell, { class: 'nw' });
      let tr = null, bar = null, inp = null, off = false;   // off：指で画面を送ったとき（バーの操作の取り消し）。値は変えない
      const paintBar = (pct, has) => {
        bar.step = pct % 5 === 0 ? '5' : '1';
        bar.value = String(pct);
        bar.style.setProperty('--p', `${pct}%`);
        bar.classList.toggle('unset', !has);
        bar.classList.toggle('full', pct >= 100);
      };
      const show = () => {
        act.textContent = range(t.asd, t.aed) + (validDate(t.asd) && !validDate(t.aed) ? '〜' : '');
        now.textContent = `${Math.round(+t.prog) || 0}%`;
        st.textContent = taskStatus(t, d.date);   // 帳票と同じく、日報の日の時点
        if (card) { st.className = `tag ${ST_TAG[st.textContent] || ''}`; st.hidden = !st.textContent; act.textContent = act.textContent && `実績 ${act.textContent}`; now.textContent = `工程表 ${now.textContent}`; }
        tr?.classList.toggle('done', st.textContent === '完了');
        const has = d.prog?.[t.id] != null;
        paintBar(has ? d.prog[t.id] : (Math.round(+t.prog) || 0), has);
        inp.value = has ? String(d.prog[t.id]) : '';
      };
      const commit = val => {
        const was = +d.prog?.[t.id] || 0;
        setDailyProgress(site, d, t.id, val);
        s.updated = today();
        ctx.save();
        show();
        if (was < 100 && +d.prog?.[t.id] >= 100) burst(st);   // この作業が、完了になった
      };
      bar = h('input', {
        type: 'range', class: 'prog-bar', min: 0, max: 100, step: 5,
        'data-task-bar': t.id, 'aria-label': `${t.name} の、この日の進捗率（バー）`,
        onpointerdown: () => { off = false; bar.step = '5'; },
        onpointercancel: () => { off = true; show(); },
        onpointerup: e => { if (e.button === 0) setTimeout(() => { if (!off && bar.value !== String(d.prog?.[t.id] ?? '')) commit(bar.value); }); },   // いまの値と同じ所を押したとき（change が来ない）
        onkeydown: e => { off = false; if (/^(Arrow|Page|Home|End)/.test(e.key)) bar.step = '5'; },
        oninput: e => { inp.value = e.target.value; paintBar(+e.target.value, true); },
        onchange: e => { if (off) { off = false; show(); } else commit(e.target.value); }
      });
      inp = h('input', {
        type: 'number', class: 'prog-num', min: 0, max: 100, step: 5,
        'data-task': t.id, 'aria-label': `${t.name} の、この日の進捗率`,
        oninput: e => {
          const v = e.target.value;
          if (v === '') { paintBar(Math.round(+t.prog) || 0, false); return; }
          const n = Number(v);
          if (Number.isFinite(n)) paintBar(Math.min(100, Math.max(0, Math.round(n))), true);
        },
        onchange: e => commit(e.target.value)
      });
      const ctrl = h('div', { class: 'prog-ctrl' }, bar, inp, h('span', { class: 'prog-unit' }, '%'));
      tr = card ? h('div', { class: 'rowcard' }, h('div', { class: 'rowface' }, h('b', { class: 'nm' }, t.name), st, h('small', {}, [many ? s.name : '', t.kubun, `予定 ${range(t.sd, t.ed || t.sd)}`].filter(Boolean).join('　')), h('small', { class: 'facts' }, act, now), ctrl)) : h('tr', {}, ...(many ? [h('td', {}, s.name)] : []), h('td', { class: 'nw' }, t.kubun || ''), h('td', { class: 'stick' }, t.name), h('td', {}, range(t.sd, t.ed || t.sd)), act, now, st, h('td', { class: 'prog-cell' }, ctrl));
      show();
      return tr;
    };
    link.replaceChildren(
      h('p', { class: 'msg' }, '進捗率を入れると、工程表の「進捗率」「実績」に入ります。出ているのは、この日に予定がかかる作業と、遅れている作業です。'),
      !site.schedules.some(x => x.unit === 'day') ? h('div', { class: 'empty' }, '1日刻みの工程表（ガントチャート）を作ると、ここにその日の作業が出ます。')
        : !validDate(d.date) ? h('div', { class: 'empty' }, '作業日を入れると、その日の作業が出ます。')
        : !rows.length ? h('div', { class: 'empty' }, '工程表に、この日の作業はありません。')
        : card ? h('div', { class: 'rowcards' }, rows.map(row)) : h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
          h('thead', {}, h('tr', {}, [...(many ? ['工程表'] : []), '区分', '作業内容', '予定', '実績', '工程表の進捗率', '状態', 'この日の進捗率(%)'].map(x => h('th', { class: x === '作業内容' ? 'stick' : '' }, x)))),
          h('tbody', {}, rows.map(row)))));
  };
  // 写真：日報（印刷・PDF・Excel）の最後に、2枚ずつ横に並べて出す
  d.photos = Array.isArray(d.photos) ? d.photos : [];
  const photos = h('div', { id: 'dailyPhotos' });
  const blobs = new Map(); // 写真の中身（id → Blob。無ければ null）
  const drawPhotos = async () => {
    for (const p of d.photos) if (!blobs.has(p.id)) { blobs.set(p.id, await ctx.files.blob(p.id).catch(() => null)); }
    const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': '写真を選ぶ', style: { display: 'none' }, onchange: async e => {
      try {
        const n = { added: 0, over: 0, bad: [] }, before = d.photos.length;
        try { Object.assign(n, await addPhotos(ctx, d, e.target.files)); } finally { if (d.photos.length > before) ctx.save(); }   // 途中で止まっても、入った分は保存する
        const note = photoNote(n, PHOTO_MAX); if (note) toast(...note);
      } catch (err) { toast(err.message || '写真を取り込めませんでした。', 'err'); }
      drawPhotos();
    } });
    clear(photos).append(...[ // null を append すると「null」の字が出るので、除く
      d.photos.length ? h('div', { class: 'photos' }, d.photos.map((p, n) => h('figure', {},
        blobs.get(p.id) ? thumb(blobs.get(p.id), p.cap || p.name || `写真${n + 1}`) : h('div', { class: 'noimg' }, '写真のファイルが見つかりません'),
        h('figcaption', {},
          h('input', { type: 'text', value: p.cap || '', placeholder: '写真の説明（例：レール据付 完了）', 'aria-label': `写真${n + 1} の説明`, oninput: e => { p.cap = e.target.value; ctx.save(); } }),
          h('div', { class: 'bar' },
            h('button', { title: '前へ', 'aria-label': `写真${n + 1} を前へ`, disabled: n === 0, onclick: () => { [d.photos[n - 1], d.photos[n]] = [d.photos[n], d.photos[n - 1]]; ctx.save(); drawPhotos(); } }, '←'),
            h('button', { title: '後ろへ', 'aria-label': `写真${n + 1} を後ろへ`, disabled: n === d.photos.length - 1, onclick: () => { [d.photos[n + 1], d.photos[n]] = [d.photos[n], d.photos[n + 1]]; ctx.save(); drawPhotos(); } }, '→'),
            h('button', { class: 'danger', 'data-act': 'photoDel', onclick: async () => { ctx.step(); d.photos.splice(n, 1); ctx.save(); drawPhotos(); await ctx.files.drop([p.id]); } }, '外す')))))) : null,
      h('div', { class: 'bar' }, pick,
        h('button', { 'data-act': 'photoAdd', disabled: d.photos.length >= PHOTO_MAX, onclick: () => pick.click() }, '写真を入れる'),
        h('span', { class: 'cap' }, d.photos.length ? `${d.photos.length} ／ ${PHOTO_MAX} 枚` : 'まだ写真はありません。'),
        h('span', { class: 'cap' }, '日報（印刷・PDF・Excel）の最後に、2枚ずつ横に並べて出ます。'))].filter(Boolean));
  };
  // スマホ：前後の日へ送るボタンと、今日の分。日の一覧は、たたんでおく
  const at = site.daily.indexOf(d), turn = (act, label, sign, x) => h('button', { 'data-act': act, 'aria-label': label, title: label, disabled: !x, onclick: () => { ctx.ui.dailyId = x.id; ctx.render(); } }, sign);
  const short = narrow.matches ? [h('div', { class: 'dayline' },
    site.daily.some(x => x.date === today()) ? null : h('button', { 'data-act': 'dailyToday', onclick: () => openDay(today()) }, '今日の日報を作る'),
    h('details', { id: 'dailyOther', open: !!ctx.ui.dailyOther, ontoggle: e => { ctx.ui.dailyOther = e.target.open; } }, other, dayCard))] : [];
  const bar = foldBar(h('div', { class: 'bar' },
      h('span', { class: 'cap' }, '日報'),
      narrow.matches ? [turn('dayPrev', '前の日報', '‹', site.daily[at + 1]), turn('dayNext', '次の日報', '›', site.daily[at - 1])] : null,
      h('select', { id: 'dailySel', 'aria-label': '日報を選ぶ', onchange: e => { ctx.ui.dailyId = e.target.value; ctx.render(); } },
        site.daily.map(x => h('option', { value: x.id, selected: x.id === d.id }, dayLabel(x)))),
      h('button', { 'data-act': 'dailyNew', title: '今日の日報を、空の状態から作る', onclick: () => add() }, '今日の分を追加'),
      h('button', { 'data-act': 'dailyCopy', title: '設備名称と作業者を引き継いで、今日の日報を作る（時間外は 0 に戻します。内容・作業の文は引き継ぎません）', onclick: () => add(d) }, '作業者を引き継いで追加'),
      h('button', { class: 'danger', 'data-act': 'dailyDel', onclick: async () => { if (await confirmDlg(`${fmtDate(d.date) || '日付なし'} の日報を削除します。${Object.keys(d.prog || {}).length ? '\nこの日報で入れた進捗率は、工程表から取り消します（残りの日報の値に戻ります）。' : ''}`, '削除する', true)) { site.daily = site.daily.filter(x => x.id !== d.id); syncDaily(site, d); ctx.ui.dailyId = null; ctx.save(); ctx.render(); if ((d.photos || []).length) ctx.files.drop(d.photos.map(p => p.id)); } } }, '削除'),
      h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'dailyXlsx', onclick: once(async () => ctx.xlsx(`${name('日報')}.xlsx`, await reportWorkbook(dailyXl(site, d, { urls: await photoUrls(ctx, d), bytes: await photoBytes(ctx, d) })))) }, 'Excel'),
      h('button', { 'data-act': 'dailyAl', onclick: () => preview('現場用日報', dailyHtml(site, d, 'al')) }, '現場用日報'),
      h('button', { class: 'primary', 'data-act': 'dailyPrint', onclick: once(async () => { preview('日報', dailyHtml(site, d, 'houkoku', { photos: await photoUrls(ctx, d) })); }) }, '日報（印刷・PDF）'),
      narrow.matches ? null : dayCard), { '[data-act=dayPrev]': '', '#dailySel': '', '[data-act=dayNext]': '', '[data-act=dailyPrint]': '印刷' }, { name: '日報の操作', drop: ':scope > .cap' });
  bar.append(...short);
  root.append(bar,
    h('section', { class: 'card' }, h('h3', {}, '作業の内容'),
      h('div', { class: 'bar' }, h('button', { 'data-act': 'dailyDraft', title: '工程表の、この日の作業を「本日の作業内容」に、次に作業のある日の作業を「次回作業」に入れる（もう入っている行は足しません）', onclick: () => {
        if (!validDate(d.date)) { toast('先に、作業日を入れてください。', 'err'); return; }
        const t = draftFromSchedule(site, d.date), nx = nextFromSchedule(site, d.date);
        if (!t && !nx) { toast('工程表に、この日の作業も、次の作業もありません。', 'err'); return; }
        // 次回作業：空なら、日付の行と作業を入れる。もう何か書いてあれば、まだ入っていない作業の行だけを足す（日付の行は足さない。もう過ぎた日付の行だけは、次の作業日に直す）
        const blank = !String(d.next || '').trim();
        const [work, a] = addLines(d.work, t), old = String(d.next || ''), head = freshNextHead(old, d.date, nx), [more, b] = addLines(head, nx ? nx.names.map(n => `・${n}`).join('\n') : '');
        if (!a && !b && head === old) { toast('工程表の作業は、もう入っています。'); return; }
        d.work = work; d.next = b && blank ? nx.text : more; ctx.save(); ctx.render();
        toast([a ? `本日の作業内容に ${a} 行` : '', b ? `次回作業に ${b} 件（${fmtMD(nx.date)}（${youbi(nx.date)}）の作業）` : '', head !== old ? `次回作業の日付（${fmtMD(nx.date)}（${youbi(nx.date)}））` : ''].filter(Boolean).join('、') + 'を入れました。'
          + (!t ? '工程表に、この日の作業はありません。' : '') + (!nx ? '工程表に、この日より後の作業はありません。' : ''));
      } }, '工程表から下書き'),
        h('button', { 'data-act': 'dailyAsk', title: '頼む文を作って、Claude に日報の文を書いてもらう', onclick: () => askDlg(ctx, {
          title: 'Claude に日報を頼む', ph: '例：午前は搬入。午後から据付、7割まで。搬入口が狭くて30分遅れた。明日はクレーンが必要。',
          lead: 'いまの日報と、この日の進捗率・工程表の予定から、頼む文を作ります。メモには、したこと・困ったことを、話し言葉のまま書いて構いません。',
          prompt: memo => dailyPrompt(site, d, memo),
          read: (text, close) => draftDlg(ctx, { fields: DAILY_FIELDS, target: d, values: readDaily(text), title: 'Claude の答えを確かめる', rewrite: true, done: () => { close(); ctx.render(); },
            none: '読み取れる項目がありませんでした（「■ 本日の作業内容：」の形の答えを、全部貼り付けてください）。' })
        }) }, 'Claude に頼む'),
        h('span', { class: 'cap' }, '「本日の作業内容」と「次回作業」に、工程表の作業を入れます。')),
      // 作業日を直しても画面は作り直さず、上の一覧の文字だけを直す（日付をキーで打つ途中で、入力が途切れないように）
      h('div', { class: 'dayform' }, formGrid(DAILY_FIELDS, d, k => { if (k === 'date') syncDaily(site, d); ctx.save(); if (k === 'date') { const o = document.querySelector('#dailySel option:checked'); if (o) o.textContent = dayLabel(d); drawDays(); drawLink(); drawPlan(); drawDup(); drawMoved(); } })), dup, moved),
    h('section', { class: 'card' }, h('h3', {}, '工程表の作業（この日）'), narrow.matches && site.schedules.length ? h('div', { class: 'h3sub' }, cardSwitch(ctx.render)) : null, h('div', { class: 'daylink' }, link, plan)),
    h('section', { class: 'card' }, h('h3', {}, `写真（${PHOTO_MAX}枚まで）`), photos),
    h('section', { class: 'card', id: 'dailyWorkers' }, h('h3', {}, '作業者'), narrow.matches ? h('div', { class: 'h3sub' }, cardSwitch(ctx.render)) : null,
      Object.entries(workerLists(site)).map(([k, xs]) => h('datalist', { id: `dl-${k}` }, xs.map(x => h('option', { value: x })))),
      tableEdit({ cols: WORKER_VIEW_COLS, card: { face: workerFace, title: w => w.name, cols: WORKER_VIEW_COLS.filter(c => !c.calc) }, rows: d.workers, onChange: () => { ctx.save(); drawSum(); }, newRow: () => { const last = d.workers[d.workers.length - 1]; return newWorker(last ? { company: last.company, from: last.from, to: last.to, rest: last.rest } : { company: sekoshaOf(site.info) }); }, addLabel: '作業者を追加', empty: '作業者はまだいません。' }),
      h('div', { class: 'stamprow' }, stampPart(ctx, { labels: STAMP_LABELS.daily, holder: d, author: site.info.tanto || '', onChange: () => ctx.save(), title: '現場用日報の押印欄', flat: true, lead: '名前を入れると、印が入ります。' }), sum)));
  drawSum(); drawLink(); drawPlan(); drawDup(); drawPhotos();
  // ホームの「今日の流れ」から来たとき：写真・進捗の所まで送る
  const focus = ctx.ui.dailyFocus; ctx.ui.dailyFocus = '';
  if (focus === 'photos') requestAnimationFrame(() => { photos.closest('.card')?.scrollIntoView({ block: 'start' }); photos.querySelector('[data-act="photoAdd"]')?.focus({ preventScroll: true }); });
  if (focus === 'progress') requestAnimationFrame(() => { link.closest('.card')?.scrollIntoView({ block: 'start' }); link.querySelector('input[type="number"]')?.focus({ preventScroll: true }); });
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
  const stamps = stampPart(ctx, { labels: STAMP_LABELS.monthly, holder: m, author: site.info.tanto || '', onChange: () => ctx.save() });
  root.append(...[
    foldBar(h('div', { class: 'bar' }, pick, h('div', { class: 'spacer' }),
      h('button', { 'data-act': 'monthlyXlsx', onclick: once(async () => ctx.xlsx(`工事月報_${safeName(siteLabel(site))}_${ym.replace('-', '')}.xlsx`, await reportWorkbook(monthlyXl(site, ym)))) }, 'Excel'),
      h('button', { class: 'primary', 'data-act': 'monthlyPrint', onclick: () => preview('工事月報', monthlyHtml(site, ym)) }, '印刷・PDF')), { '.grp': '', '[data-act=monthlyPrint]': '印刷' }, { name: '月報の操作', extra: [stamps] }),
    h('section', { class: 'card' }, h('h3', { 'data-flip': 'ym' }, `${fmtYM(ym)} の集計（日報から自動）`),
      h('div', { class: 'stats', 'data-scope': ym },
        stat('稼働日数', `${r.workDays}日`), stat('延べ人数', `${r.manDays}人日`), stat('作業時間', `${r.hours}h`), stat('時間外', `${r.overtime}h`)),
      r.rows.length ? null : h('div', { class: 'empty' }, 'この月の日報はありません。「日報」で入れると、ここに集計されます。'),
      r.byPerson.length ? h('div', { class: 'scroll' }, h('table', { class: 'edit view' },
        h('thead', {}, h('tr', {}, ['会社', '氏名', '日数', '時間(h)', '時間外(h)', '交通費'].map(x => h('th', {}, x)))),
        h('tbody', {}, r.byPerson.map(p => h('tr', {}, [p.company, p.name, p.days, p.hours, p.overtime, p.fare].map((x, n) => h('td', { class: ['co', 'nw'][n] || '' }, x))))))) : null),
    narrow.matches ? null : stamps,
    h('section', { class: 'card' }, h('h3', {}, '所見・翌月の予定（月報に載せる文）'),
      formGrid([{ k: 'shoken', label: '所見・進み具合', type: 'area', rows: 4 }, { k: 'yotei', label: '翌月の予定', type: 'area', rows: 3 }], m, () => ctx.save()))].filter(Boolean));
}

const stat = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'cap' }, label), h('b', {}, value));

