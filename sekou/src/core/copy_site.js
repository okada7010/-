// 現場をひな型にして、新しい現場を作る：工程の型・施工資料・自社の担当は引き継ぎ、客先・日付・実績・日報・TODO・ファイルは引き継がない
import { uid, clone, addDays, dayDiff, today } from './util.js';
import { newSite } from './model.js';
import { validDate, scheduleSpan } from './schedule.js';
import { newDoc, autoDocNo } from './docs.js';
import { TEMPLATES, newBody } from './templates.js';

const KEEP = ['sekinin', 'tanto', 'sekosha', 'kyoryoku', 'maker', 'kata', 'gaiyo'];   // 引き継ぐ現場情報（ほかは、客先・現場ごとに違う）
const NAMES = [['kyaku', '（客先名）'], ['genba', '（現場名）'], ['jusho', '（現場住所）'], ['koji', '（工事名称）'], ['kyakuTanto', '（客先担当）'], ['ankenNo', '（案件No）']];
export const COPY_TPL = ['keikaku', 'youryou', 'tejun'];                              // 引き継ぐ施工資料の型（作業指示書・KYシート・報告書は、日ごと・現場ごとに作るもの）
export const copyDocs = site => (site.docs || []).filter(d => COPY_TPL.includes(d.tpl) && d.status !== '廃止' && d.cur?.body);

// o：{ kyaku, koji, from（工期の開始）, scheds（工程表を引き継ぐ）, docs（施工資料を引き継ぐ）}
export function siteFromTemplate(site, { kyaku = '', koji = '', from = '', scheds = true, docs = true } = {}) {
  const n = newSite(), old = site.info;
  for (const k of KEEP) n.info[k] = old[k] || '';
  Object.assign(n.info, { kyaku: kyaku.trim(), koji: koji.trim() });
  // 文の中の、元の客先名・現場名などを、新しいものに替える（まだ決まっていないものは、「（現場名）」のような印にする）。長い名前から先に替える
  const swap = NAMES.map(([k, mark]) => [String(old[k] || '').trim(), n.info[k] || mark]).filter(([a]) => a.length > 1).sort((a, b) => b[0].length - a[0].length);
  const text = v => (typeof v === 'string' ? swap.reduce((t, [a, b]) => t.split(a).join(b), v) : Array.isArray(v) ? v.map(text) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, text(x)])) : v);
  n.info.gaiyo = text(n.info.gaiyo);

  // 日付：元の着工日から新しい着工日までの差だけ動かす。着工日が無ければ、空にする
  const first = validDate(old.from) ? old.from : (site.schedules || []).map(s => scheduleSpan(s)?.from).filter(Boolean).sort()[0] || '';
  const gap = validDate(from) && first ? dayDiff(first, from) : null;
  const day = d => (gap != null && validDate(d) ? addDays(d, gap) : '');
  n.info.from = validDate(from) ? from : ''; n.info.to = day(old.to);
  if (scheds) n.schedules = (site.schedules || []).map(s => ({
    ...clone(s), id: uid(), rev: '第1版', created: today(), updated: today(), notes: text(s.notes || []),
    tasks: s.tasks.map(t => { const x = { ...text(clone(t)), id: uid(), sd: day(t.sd), ed: day(t.ed), asd: '', aed: '', prog: '' }; delete x.byDaily; delete x.byPlan; return x; }),
    crew: s.unit === 'hour' && gap != null ? (s.crew || []).map(c => ({ ...text(clone(c)), date: day(c.date) })) : []   // 1日刻みの人員・天候は実績なので、引き継がない
  }));
  if (docs) for (const d of copyDocs(site)) {
    const was = newBody(d.tpl, site), now = newBody(d.tpl, n), body = {};
    // 現場情報・工程表から自動で入った欄（直していない欄、日付の入った文）は、新しい現場で作り直す。手で書いた欄は、残す
    for (const [k, v] of Object.entries(d.cur.body)) {
      const f = TEMPLATES[d.tpl].fields.find(x => x.k === k), auto = JSON.stringify(v) === JSON.stringify(was[k]) || f?.type === 'date' || (typeof v === 'string' && /\d{4}年\d{1,2}月\d{1,2}日/.test(v) && k in was && was[k] !== '');
      body[k] = auto ? now[k] ?? '' : text(clone(v));
    }
    if (!n.info.from) for (const f of TEMPLATES[d.tpl].fields) if (f.type === 'date') body[f.k] = '';
    const x = newDoc({ group: d.group, type: d.type, title: text(d.title || ''), tpl: d.tpl, body });
    x.no = autoDocNo(n.docs, d.type);
    n.docs.push(x);
  }
  return n;
}
