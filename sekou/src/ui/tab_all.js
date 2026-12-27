// 全現場：掛け持ちしている現場の様子を、1枚ずつ並べる。押すと、その現場の画面が開く
import { h } from './ui.js';
import { icon } from './icons.js';
import { boardRows } from '../core/home.js';
import { backupState } from '../core/backup.js';
import { today, fmtMD } from '../core/util.js';
import { prefs } from './theme.js';

const period = p => (p.state === 'none' ? '工期が入っていません' : `${fmtMD(p.from)}〜${fmtMD(p.to)}　${p.state === 'during' ? `残り ${p.remain}日` : p.state === 'before' ? `着工まで ${p.startsIn}日` : `完工から ${p.overBy}日`}`);

export function render(root, ctx) {
  const rows = boardRows(ctx.store.sites, today()), limit = +prefs().backup;
  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  const open = (id, tab, ui) => ctx.openSite(id, tab, ui);
  root.append(
    h('p', { class: 'boardsum', id: 'boardSum' }, `${rows.length} 現場　工期中 ${sum(r => (r.period.state === 'during' ? 1 : 0))}　`, h('b', {}, `今日の日報 まだ ${sum(r => (r.daily === 'due' ? 1 : 0))}　遅れている作業 ${sum(r => r.late)}　期限切れの TODO ${sum(r => r.overdue)}`)),
    h('div', { class: 'boards' }, rows.map(r => {
      const b = backupState(ctx.store, r.id, new Date(), limit);
      const line = (tab, ic, label, value, level, ui) => h('li', {}, h('button', { class: `rowbtn${level ? ` l-${level}` : ''}`, 'data-go': tab, onclick: () => open(r.id, tab, ui) }, icon(ic), h('span', { class: 'tx' }, label), h('b', {}, value)));
      return h('section', { class: `card board${r.id === ctx.store.cur ? ' cur' : ''}`, 'data-site': r.id },
        h('button', { class: 'bname', 'data-go': 'home', onclick: () => open(r.id, 'home') }, h('b', {}, r.label), r.genba ? h('span', { class: 'cap' }, r.genba) : null),
        h('p', { class: `bperiod p-${r.period.state}` }, period(r.period)),
        h('div', { class: 'home' }, h('ul', { class: 'rows' },
          line('sched', 'sched', r.progress ? `進捗 ${r.progress.actual}%（予定 ${r.progress.plan}%）` : '工程表がありません', r.late ? `遅れ ${r.late}` : '', r.late ? 'bad' : ''),
          line('daily', 'daily', '今日の日報', r.daily === 'done' ? 'ある' : r.daily === 'due' ? 'まだ' : r.missing ? `未作成 ${r.missing}日` : '作業なし', r.daily === 'due' ? 'now' : r.daily === '' && r.missing ? 'bad' : '', { dailyMode: 'daily' }),
          line('todo', 'todo', `TODO　未完了 ${r.open}`, r.overdue ? `期限切れ ${r.overdue}` : '', r.overdue ? 'bad' : ''),
          line('shiryo', 'shiryo', '作りかけの資料', r.draft ? `${r.draft} 件` : 'なし', ''))),
        b.alert ? h('p', { class: 'cap bk' }, `ファイルに保存していない変更があります（${b.days}日前から）`) : null);
    })));
}
