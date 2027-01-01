// ホーム：開いた最初に見せる画面。現場のカード（工期・進捗）、今日の流れ（指示書・KY → 写真・進捗 → 日報 → 報告）、今日やること、今日の作業、期限の近い TODO、最近の資料、連絡先
//   何を出すかは core/home.js で決める。ここは並べるだけ
import { h, toast } from './ui.js';
import { icon } from './icons.js';
import { homeSummary, HOME_SOON_DAYS } from '../core/home.js';
import { newDaily, carryDaily } from '../core/daily.js';
import { today, fmtMD, fmtDate, youbi, addDays, parseYmd } from '../core/util.js';
import { revLabel } from '../core/docs.js';
import { TEMPLATES } from '../core/templates.js';
import { addFromTemplate, editBody } from './tab_docs.js';

const md = iso => (iso ? `${fmtMD(iso)}（${youbi(iso)}）` : '');

// 工期の目盛り（巻尺のように、1日ごと〔長い工期は1週間ごと〕に刻む）。今日の位置に印を立てる
function gauge(p) {
  if (p.state === 'none') return h('p', { class: 'gauge-none' }, '工期がまだ入っていません（現場情報の「工期」か、工程表を入れると、ここに出ます）。');
  const step = p.total <= 35 ? 1 : 7, n = Math.ceil(p.total / step);
  const done = p.state === 'after' ? n : p.state === 'before' ? 0 : Math.floor((p.elapsed - 1) / step);   // 今日のマス
  const gap = n > 24 ? 5 : n > 12 ? 3 : n > 7 ? 2 : 1;                                                    // 日付の字が重ならない間隔
  let last = -99;
  const cells = Array.from({ length: n }, (_, k) => {
    const d = addDays(p.from, k * step), now = p.state === 'during' && k === done;
    // 日付を書くマス：最初、月の初め、（1日刻みなら）月曜
    const mark = k === 0 || (step === 1 ? d.slice(8) === '01' || parseYmd(d).getDay() === 1 : d.slice(8) <= '07');
    const head = mark && k - last >= gap;
    if (head) last = k;
    return h('span', { class: `gc${k < done ? ' past' : ''}${now ? ' now' : ''}${head ? ' head' : ''}` }, head && n > 3 ? h('i', {}, fmtMD(d)) : null);
  });
  const pin = p.state === 'during' ? h('span', { class: 'gpin', style: { left: `${Math.min(100, Math.max(0, p.pos * 100)).toFixed(2)}%` } }, h('b', {}, '今日')) : null;
  return h('div', { class: 'gauge', role: 'img', 'aria-label': `工期 ${fmtDate(p.from)} から ${fmtDate(p.to)}。全 ${p.total} 日のうち ${p.elapsed} 日目、残り ${p.remain} 日` },
    h('div', { class: 'gtrack' }, cells, pin),
    h('div', { class: 'gends' }, h('span', {}, `着工 ${md(p.from)}`), h('span', {}, `完工 ${md(p.to)}`)));
}

const stateText = p => (p.state === 'during' ? `${p.elapsed}日目／全${p.total}日`
  : p.state === 'before' ? `着工まで ${p.startsIn}日` : p.state === 'after' ? `完工から ${p.overBy}日` : '');

export function render(root, ctx) {
  const site = ctx.site, i = site.info, iso = today(), s = homeSummary(site, iso);
  const p = s.period, g = s.progress;

  // 今日の日報を開く（無ければ作る。前の日報があれば、設備名称と作業者を引き継ぐ）
  const openDaily = focus => {
    let id = s.daily.id;
    if (!id) {
      const last = [...site.daily].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
      const d = last ? carryDaily(last, iso) : newDaily(iso);
      site.daily.push(d); id = d.id; ctx.save();
      toast(last ? `今日の日報を作りました（${md(last.date)}の日報から、設備名称と作業者を引き継いでいます）。` : '今日の日報を作りました。');
    }
    ctx.go('daily', { dailyMode: 'daily', dailyId: id, dailyFocus: focus || '' });
  };
  const run = t => (t.kind === 'daily' ? openDaily() : ctx.go(t.tab, t.tab === 'daily' ? { dailyMode: 'daily' } : {}));

  // 現場のカード
  const kpi = (label, value, note, cls) => h('div', { class: `hstat${cls ? ' ' + cls : ''}` }, h('span', {}, label), h('b', {}, value), note ? h('small', {}, note) : null);
  const bar = g ? h('div', { class: 'pbar', role: 'img', 'aria-label': `進捗 実績 ${g.actual}%、予定 ${g.plan}%` },
    h('span', { class: 'pfill', style: { width: `${g.actual}%` } }), h('span', { class: 'pplan', style: { left: `${g.plan}%` }, title: `予定 ${g.plan}%` })) : null;
  const hero = h('section', { class: 'hero', id: 'homeSite' },
    h('div', { class: 'hero-top' },
      h('div', { class: 'hero-name' },
        i.kyaku ? h('p', { class: 'kyaku' }, `${i.kyaku} 様`) : null,
        h('h2', {}, i.koji || i.genba || '（名称未入力の現場）'),
        [i.genba, i.jusho].filter(Boolean).length ? h('p', { class: 'where' }, icon('info'), [i.koji ? i.genba : '', i.jusho].filter(Boolean).join('　')) : null),
      stateText(p) ? h('span', { class: `chip ${p.state}`, id: 'homeState' }, stateText(p)) : null),
    gauge(p),
    h('div', { class: 'hstats', id: 'homeKpi' },
      kpi('残り', p.state === 'none' ? '—' : `${p.remain}日`, p.state === 'during' && p.remain === 0 ? '今日が完工日' : ''),
      g ? h('div', { class: 'hstat wide' }, h('span', {}, '進捗'), h('b', {}, `${g.actual}%`), h('small', {}, `予定 ${g.plan}%`), bar) : kpi('進捗', '—', '工程表がありません'),
      kpi('完了した作業', g ? `${g.done}／${g.count}件` : '—'),
      kpi('遅れている作業', g ? `${g.late}件` : '—', '', g && g.late ? 'bad' : '')));

  // 今日の流れ：する順に4段。押すと、その資料・画面が開く（無ければ作る）
  const openDoc = it => {
    let d = site.docs.find(x => x.id === it.id);
    if (!d) {
      const tpl = it.kind === 'ky' ? 'ky' : 'shiji';
      d = addFromTemplate(ctx, { tpl, title: `${TEMPLATES[tpl].name}（${fmtMD(it.date)}）`, date: it.date });
      toast(`${md(it.date)}の${TEMPLATES[tpl].name}を、現場情報と工程表から作りました。`);
    }
    editBody(ctx, d);
  };
  const FLOW = {
    shiji: { icon: 'shiryo', act: openDoc }, ky: { icon: 'shiryo', act: openDoc }, nextShiji: { icon: 'shiryo', act: openDoc },
    photo: { icon: 'camera', act: () => openDaily('photos') }, progress: { icon: 'sched', act: () => openDaily('progress') },
    daily: { icon: 'pen', act: () => openDaily() }, report: { icon: 'mail', act: () => ctx.report() }
  };
  const MARK = { done: 'できた', doing: '書きかけ', yet: 'まだ', opt: '' };
  const markOf = it => (it.kind === 'report' && it.state === 'done' ? `作成 ${it.note}` : it.note || MARK[it.state]);
  const STAGE = { done: 'できた', now: 'つぎにすること', yet: 'まだ' };
  const flow = h('section', { class: 'card', id: 'homeFlow' },
    h('h3', {}, `今日の流れ　${md(iso)}`, s.flow.active ? null : h('small', {}, '工程表では、今日の作業はありません')),
    h('ol', { class: 'flow' }, s.flow.stages.map(g => {
      const next = g.state === 'now' ? g.items.find(i => i.state === 'yet' || i.state === 'doing') : null;
      return h('li', { class: `f-${g.state}`, 'data-state': g.state }, h('p', { class: 'fname' }, g.name, h('span', { class: 'sr' }, `（${STAGE[g.state]}）`)),
        g.items.map(it => h('button', { class: `fbtn${it === next ? ' next' : ''}`, 'data-flow': it.kind, 'data-state': it.state, onclick: () => FLOW[it.kind].act(it) },
          icon(FLOW[it.kind].icon), h('span', { class: 'fn' }, it.name), h('span', { class: `fm-${it.state}` }, markOf(it)))));
    })));

  // 今日やること
  const ICON = { warn: 'alert', do: 'pen', info: 'note' };
  const todoToday = h('section', { class: 'card', id: 'homeTasks' }, h('h3', {}, '今日やること'),
    s.tasks.length
      ? h('ul', { class: 'rows' }, s.tasks.map(t => h('li', {}, h('button', { class: `rowbtn ${t.level}`, 'data-kind': t.kind, onclick: () => run(t) }, icon(ICON[t.level]), h('span', { class: 'tx' }, t.text), icon('go', 'go')))))
      : h('p', { class: 'fine' }, icon('check'), '今日やることは、ありません。'));

  // 今日の作業（工程表から）
  const work = h('section', { class: 'card', id: 'homeWork' }, h('h3', {}, `今日の作業　${md(iso)}`),
    s.today.length
      ? h('ul', { class: 'rows plain' }, s.today.map(t => h('li', {}, h('span', { class: 'tm' }, t.time || (t.cont ? '続き' : '')), h('span', { class: 'tx' }, t.name), t.kubun ? h('span', { class: 'tag' }, t.kubun) : null)))
      : h('p', { class: 'msg' }, s.next ? `工程表では、今日の作業はありません。次の作業は ${md(s.next.date)}：${s.next.names.join('、')}` : '工程表では、今日の作業はありません。'),
    h('div', { class: 'bar' }, h('button', { 'data-act': 'homeToSched', onclick: () => ctx.go('sched') }, '工程表へ')));

  // 期限の近い TODO
  const KIND = { overdue: '期限切れ', today: '今日まで', soon: `${HOME_SOON_DAYS}日以内` };
  const todos = h('section', { class: 'card', id: 'homeTodo' }, h('h3', { 'data-num': 'TODO' }, `TODO　未完了 ${s.todo.open} 件`),
    s.todo.list.length
      ? h('ul', { class: 'rows plain' }, s.todo.list.map(t => h('li', {}, h('span', { class: `tag k-${t.kind}` }, KIND[t.kind]), h('span', { class: 'tx' }, t.content || '（内容なし）'), h('span', { class: 'cap' }, [fmtMD(t.due), t.tanto].filter(Boolean).join(' ')))))
      : h('p', { class: 'msg' }, s.todo.open ? `期限が近いもの（${HOME_SOON_DAYS}日以内）・期限を過ぎたものは、ありません。` : '未完了の TODO は、ありません。'),
    h('div', { class: 'bar' }, h('button', { 'data-act': 'homeToTodo', onclick: () => ctx.go('todo') }, 'TODO へ')));

  // 最近の資料
  const docs = h('section', { class: 'card', id: 'homeDocs' }, h('h3', {}, '最近の資料'),
    s.docs.length
      ? h('ul', { class: 'rows' }, s.docs.map(d => h('li', {}, h('button', { class: 'rowbtn', 'data-doc': d.id, onclick: () => ctx.go(d.group) },
        icon(d.group === 'zumen' ? 'zumen' : 'shiryo'), h('span', { class: 'tx' }, h('b', {}, d.no || d.type), ` ${d.title}`), h('span', { class: 'cap' }, [revLabel(d.rev), fmtMD(d.date), d.status].filter(Boolean).join(' ')), icon('go', 'go')))))
      : h('p', { class: 'msg' }, '図面・仕様書、施工資料は、まだありません。'),
    h('div', { class: 'bar' }, h('button', { 'data-act': 'homeOut', onclick: () => ctx.out() }, '資料をまとめて出す')));

  // 連絡先（現場情報から。電話番号は、押すと電話アプリが開く）
  const tel = v => { const n = String(v || '').replace(/[^\d+]/g, ''); return n.length >= 9 ? `tel:${n}` : ''; };
  const contactRows = [['客先担当', i.kyakuTanto], ['客先連絡先', i.kyakuTel, tel(i.kyakuTel)], ['現場責任者', i.sekinin], ['当社担当', i.tanto], ['緊急連絡先・最寄りの病院', i.kinkyu]].filter(r => String(r[1] || '').trim());
  const contact = contactRows.length ? h('section', { class: 'card', id: 'homeContact' }, h('h3', {}, '連絡先'),
    h('dl', { class: 'hkv' }, contactRows.map(([k, v, href]) => [h('dt', {}, k), h('dd', {}, href ? h('a', { href }, icon('phone'), v) : v)])),
    h('div', { class: 'bar' }, h('button', { 'data-act': 'homeToInfo', onclick: () => ctx.go('info') }, '現場情報へ'))) : null;

  root.append(h('div', { class: 'home' }, hero, flow,
    h('div', { class: 'home-grid' }, h('div', { class: 'col' }, todoToday, todos), h('div', { class: 'col' }, work, docs, contact))));
}
