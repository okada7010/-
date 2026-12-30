// 押印欄：どの資料に、どの欄があるか。名前を入れた欄に、その人の印が入る（印の絵は seal.js）
//   入れた名前は、資料なら版ごと（doc.cur.stamps）、工程表・月報・日報は、それぞれの stamps に置く：{ 欄の名前: 氏名 }
const S = v => String(v ?? '').trim(), key = l => S(l).replace(/[\s　]/g, '');
const DOC = {
  shiji: ['現場責任者', '作成者'], ky: ['確認', '現場責任者', '作業責任者'], houkoku: ['作成'], meisai: ['作成'],
  meibo: ['元請確認欄'], daicho: [], taikeizu: [], saishita: [], taiseichk: [], keiji: []
};
export const STAMP_LABELS = { schedule: ['承認', '確認', '作成'], monthly: ['承認', '確認', '作成'], daily: ['承認', '担当'] };   // お客様の「ご確認」は、手で押す欄（入れない）
export const docStamps = tpl => DOC[tpl] || ['承認', '確認', '作成'];
// 作成者の印が、はじめから入る欄（右端）。元請の確認欄は、作った人の印ではないので入れない
export const authorLabel = tpl => (tpl === 'meibo' ? '' : docStamps(tpl).at(-1) || '');

// 欄ごとの氏名：入れてあればそれ。右端は、空なら作成者
export const stampNames = (labels, by, st) => labels.map((l, n) => S(st?.[key(l)]) || (n === labels.length - 1 ? S(by) : ''));
export const authorOf = (r, by) => S(r?.stamps?.作成) || S(by);

// Excel に貼る印の名前（空欄は除く）
export function docSeals(site, doc, rev) {
  const r = rev || doc.cur || {}, labels = docStamps(doc.tpl);
  return stampNames(labels, authorLabel(doc.tpl) ? r.by || site?.info?.tanto : '', r.stamps).filter(Boolean);
}
export const scheduleSeals = (site, s) => (s.unit === 'day' ? stampNames(STAMP_LABELS.schedule, S(s.author) || site?.info?.tanto, s.stamps).filter(Boolean) : []);
