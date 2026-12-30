// 押印欄：名前を入れると、その欄に、その人の印が入る（資料・月報・現場用日報・工程表で同じ部品）
import { h, clear } from './ui.js';
import { stampDown } from './micro.js';
import { sealSvg } from '../core/seal.js';
import { workerLists } from '../core/daily.js';
import { stampNames } from '../core/stamps.js';

let seq = 0;
// labels：欄の並び　holder：stamps を置く先（doc.cur・工程表・月報・日報）　author：右端の、はじめから入る名前（無い資料は ''）
export function stampPart(ctx, { labels, holder, author = '', onChange, title = '押印欄', flat = false, lead = '名前を入れると、その欄に印が入ります（印刷・PDF・Excel とも）。承認・確認の欄は、その人が中身を確かめてから入れてください。' }) {
  if (!labels.length) return null;
  const id = `dl-stamp${++seq}`, names = [...new Set([author, ...workerLists(ctx.site).name].filter(Boolean))];
  return h('div', { class: `stampbar${flat ? ' flat' : ''}` }, h('datalist', { id }, names.map(x => h('option', { value: x }))), h('b', {}, title),
    labels.map((l, n) => {
      const key = l.replace(/[\s　]/g, ''), last = n === labels.length - 1 && !!author, mark = h('span', { class: 'seal30', 'aria-hidden': 'true' });
      const draw = () => { const who = stampNames(labels, author, holder.stamps)[n]; clear(mark); if (who) mark.innerHTML = sealSvg(who); };
      const put = v => { const st = { ...(holder.stamps || {}) }; if (v.trim()) st[key] = v.trim(); else delete st[key]; if (Object.keys(st).length) holder.stamps = st; else delete holder.stamps; draw(); onChange(); };
      draw();
      return h('label', {}, h('span', { class: 'cap' }, l), h('input', { type: 'text', list: id, 'data-stamp': key, 'aria-label': `押印欄：${l}`, value: holder.stamps?.[key] || '', placeholder: last ? author : '氏名', oninput: e => put(e.target.value), onchange: () => stampDown(mark) }), mark);
    }), h('span', { class: 'cap' }, lead));
}
