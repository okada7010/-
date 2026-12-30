// 現場のデータの形と、項目の定義
import { uid, today } from './util.js';
import { norm, parseDateCell } from './table.js';
import { normalizeAlbum } from './album.js';
import { normalizeZac, normalizeMore } from './zac.js';

// 現場情報の項目。alias は、取り込みのときに同じ項目とみなす見出し
export const INFO_FIELDS = [
  { k: 'ankenNo', label: '案件No', group: '基本', alias: ['案件No.', '案件番号', 'プロジェクトNo', 'プロジェクトNo.', '管理No'] },
  { k: 'jobNo', label: 'JOBNo.（ZAC）', group: '基本', alias: ['JOBNo.', 'JOB番号'] },   // ZAC の案件との紐づけ（zac.js）
  { k: 'kyaku', label: '客先名称', group: '基本', alias: ['御客様名称', 'お客様名称', '顧客名', '顧客', '客先名', '客先'] },
  { k: 'genba', label: '現場名', group: '基本', alias: ['現場名称', '納入先', '事業所名'] },
  { k: 'jusho', label: '現場住所', group: '基本', alias: ['住所', '所在地', '工事場所', '客先住所'] },
  { k: 'koji', label: '工事名称', group: '基本', alias: ['工事名', '作業名', '件名', '工事名・作業名'] },
  { k: 'from', label: '工期（開始）', type: 'date', group: '基本', alias: ['着工日', '開始日', '工事開始'] },
  { k: 'to', label: '工期（終了）', type: 'date', group: '基本', alias: ['完工日', '終了日', '工事終了'] },
  { k: 'kyakuTanto', label: '客先担当', group: '担当', alias: ['現地担当', '現地担当者', '客先担当者', 'ご担当者'] },
  { k: 'kyakuTel', label: '客先連絡先', group: '担当', alias: ['連絡先', 'TEL', '電話', '電話番号'] },
  { k: 'sekinin', label: '現場責任者', group: '担当', alias: ['現場代理人', '作業責任者'] },
  { k: 'tanto', label: '当社担当（作成者）', group: '担当', alias: ['担当', '担当者', '作成者', '調査者', '作成'] },
  { k: 'sekosha', label: '施工者（自社名）', group: '担当', ph: '空なら 株式会社APT', alias: ['施工者', '施工会社', '施工業者'] },
  { k: 'kyoryoku', label: '協力会社', type: 'area', group: '担当', alias: ['協力業者'] },
  { k: 'maker', label: 'メーカー', group: '設備', alias: ['メーカー名'] },
  { k: 'kata', label: '型式', group: '設備', alias: ['形式', '型番'] },
  { k: 'nonyu', label: '納入年月', group: '設備', alias: ['納入年', '納入時期'] },
  { k: 'kado', label: '稼働日・稼働時間', group: '設備', alias: ['稼働日', '稼働時間', '稼働日/時間'] },
  { k: 'tenken', label: '点検契約', group: '設備', alias: ['保守契約'] },
  { k: 'gaiyo', label: '工事概要', type: 'area', group: '工事', alias: ['概要', '工事内容'] },
  { k: 'rule', label: '構内ルール', type: 'area', group: '現場の条件', alias: ['場内ルール'] },
  { k: 'hannyu', label: '搬入・搬出の条件', type: 'area', group: '現場の条件', alias: ['搬入条件', '搬入経路'] },
  { k: 'nyujo', label: '入場・駐車の条件', type: 'area', group: '現場の条件', alias: ['入場条件', '駐車場'] },
  { k: 'kinkyu', label: '緊急連絡先・最寄りの病院', type: 'area', group: '現場の条件', alias: ['緊急連絡先', '最寄り病院'] },
  { k: 'biko', label: '備考', type: 'area', group: '現場の条件', alias: ['特記事項'] }
];

export const EQUIP_COLS = [
  { k: 'name', label: '設備の名称', w: 220 },
  { k: 'qty', label: '数量', w: 70 },
  { k: 'goki', label: '号機', w: 110 },
  { k: 'memo', label: '備考', w: 260 }
];

// これまでの経過（引き合い・打合せ・決まったこと）
export const KEIKA_COLS = [
  { k: 'date', label: '日付', type: 'date', w: 132 },
  { k: 'text', label: '内容', type: 'area', w: 420 },
  { k: 'src', label: '出どころ', w: 240 }
];

// 施工者（自社名）。現場情報で空なら、株式会社APT
export const sekoshaOf = info => String(info?.sekosha || '').trim() || '株式会社APT';

// 設備概要の取り込み：見出し（設備の名称＋数量か号機）の行を探し、その下を、空の行まで読む。無ければ []
const EQUIP_TARGETS = [
  { k: 'name', label: '設備の名称', alias: ['設備名称', '設備名', '名称'] },
  { k: 'qty', label: '数量', alias: ['台数'] },
  { k: 'goki', label: '号機', alias: ['号機No', '号機番号'] },
  { k: 'memo', label: '備考', alias: ['摘要'] }
];
const cellText = v => (v == null ? '' : String(v).trim());
export function equipFromRows(rows) {
  for (let r = 0; r < (rows || []).length; r++) {
    // 見出しは、同じ言葉のセルだけを当てる（「工事名称｜2号機…」のような行を、見出しと取り違えないため）
    const hs = (rows[r] || []).map(norm), m = {};
    for (const t of EQUIP_TARGETS) m[t.k] = hs.findIndex(h => h && [t.label, ...t.alias].map(norm).includes(h));
    if (m.name < 0 || (m.qty < 0 && m.goki < 0)) continue;
    const out = [];
    for (let k = r + 1; k < rows.length; k++) {
      const row = rows[k] || [];
      if (row.every(v => cellText(v) === '')) break;
      const e = {};
      for (const c of EQUIP_COLS) e[c.k] = m[c.k] >= 0 ? cellText(row[m[c.k]]) : '';
      if (EQUIP_COLS.some(c => e[c.k] !== '')) out.push(e);
    }
    return out;
  }
  return [];
}
// このツールの JSON（info.equip）から読む。形の違うもの・空の行は捨てる
export function equipFromJson(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(e => e && typeof e === 'object')
    .map(e => Object.fromEntries(EQUIP_COLS.map(c => [c.k, cellText(e[c.k])])))
    .filter(e => EQUIP_COLS.some(c => e[c.k] !== ''));
}

export const TODO_STATUS = ['未着手', '対応中', '完了', '保留'];
export const TODO_BUNRUI = ['欠品', '追加作業', '改造', '設計ミス', '不良品', '懸念', '客先依頼', 'その他'];

export const DOC_GROUPS = { zumen: '図面・仕様書', shiryo: '施工資料' };
export const DOC_TYPES = {
  zumen: ['図面', '承認図', '仕様書', '取扱説明書', '完成図書', '客先資料', 'その他'],
  shiryo: ['施工計画書', '施工要領書', '作業手順書', '作業指示書', 'KYシート', '部品使用明細', '作業報告書', '作業完了報告書', '施工体制台帳', '施工体系図', '再下請負通知書', '作業員名簿', '工程表', '安全書類', '工事日報', '提出書類', '工事写真', 'その他']
};
export const DOC_PREFIX = {
  図面: '図', 承認図: '承', 仕様書: '仕', 取扱説明書: '取', 完成図書: '完', 客先資料: '客',
  施工計画書: '計', 施工要領書: '要', 作業手順書: '手', 作業指示書: '指', KYシート: 'KY', 作業報告書: '作', 作業完了報告書: '報', 部品使用明細: '部',
  施工体制台帳: '体', 施工体系図: '系', 再下請負通知書: '再', 作業員名簿: '名',
  工程表: '工', 安全書類: '安', 工事日報: '日', 提出書類: '提', 工事写真: '写'
};
export const DOC_STATUS = ['作成中', '発行済', '改訂中', '廃止'];
export const ISSUE_PURPOSE = ['承認用', '施工用', '参考', '完成図書', 'その他'];

export function newStore() { return { ver: 1, sites: [], cur: null }; }

export function newSite(name) {
  const s = normalizeSite({});
  if (name) s.info.koji = name;
  return s;
}

// 版は 1 以上の整数にそろえる（手で作ったファイルに文字が入っていても、帳票に生の文字を出さない）
function revInt(v) { const n = parseInt(v, 10); return n >= 1 ? n : 1; }

// 取り込んだ値を、現場情報の欄の形にする。日付の欄は yyyy-MM-dd。文字の欄に来た日付・時刻のセルは、見えている形に近づける（納入年月は年と月、時刻だけのセルは 8:00）
export function infoValue(k, v) {
  if (INFO_FIELDS.find(f => f.k === k)?.type === 'date') return parseDateCell(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(v ?? ''));
  if (!m) return String(v ?? '');
  const time = m[4] ? `${+m[4]}:${m[5]}` : '';
  return +m[1] < 1901 && time ? time : k === 'nonyu' ? `${m[1]}年${+m[2]}月` : [`${m[1]}年${m[2]}月${m[3]}日`, time].filter(Boolean).join(' ');
}

// 足りない項目を補う（古いファイル・手で作った JSON を読んでも落ちないように）
export function normalizeSite(o) {
  const s = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  s.id = s.id || uid();
  s.ver = 1;
  s.info = s.info && typeof s.info === 'object' ? s.info : {};
  for (const f of INFO_FIELDS) if (typeof s.info[f.k] !== 'string') s.info[f.k] = s.info[f.k] == null ? '' : String(s.info[f.k]);
  for (const f of INFO_FIELDS) if (f.type === 'date' && s.info[f.k] && !/^\d{4}-\d{2}-\d{2}$/.test(s.info[f.k])) s.info[f.k] = parseDateCell(s.info[f.k]) || s.info[f.k];   // 2026/12/26 など（欄に出るのは 2026-12-26 の形だけ）
  if (!Array.isArray(s.info.equip)) s.info.equip = [];
  s.info.keika = (Array.isArray(s.info.keika) ? s.info.keika : []).filter(x => x && typeof x === 'object');
  for (const x of s.info.keika) for (const c of KEIKA_COLS) if (typeof x[c.k] !== 'string') x[c.k] = x[c.k] == null ? '' : String(x[c.k]);
  for (const k of ['schedules', 'daily', 'todos', 'docs', 'issues']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.monthly || typeof s.monthly !== 'object') s.monthly = {};
  for (const sc of s.schedules) {
    sc.id = sc.id || uid();
    sc.unit = sc.unit === 'day' ? 'day' : 'hour';
    sc.hourFrom = Number.isFinite(+sc.hourFrom) ? +sc.hourFrom : 9;
    sc.hourTo = Number.isFinite(+sc.hourTo) ? +sc.hourTo : 18;
    for (const k of ['tasks', 'notes', 'crew', 'holidays']) if (!Array.isArray(sc[k])) sc[k] = [];
    delete sc.base;   // 前の版で入れた基準日（いまは、いつも今日）
    for (const k of ['rev', 'author']) if (typeof sc[k] !== 'string') sc[k] = '';
    for (const t of sc.tasks) for (const k of ['nin', 'asd', 'aed', 'prog']) if (t && t[k] == null) t[k] = '';
    for (const t of sc.tasks) if (t && t.byDaily != null && (typeof t.byDaily !== 'object' || Array.isArray(t.byDaily))) delete t.byDaily; // 日報から入れた値の印
  }
  for (const d of s.daily) { d.id = d.id || uid(); if (!Array.isArray(d.workers)) d.workers = []; if (!d.prog || typeof d.prog !== 'object' || Array.isArray(d.prog)) d.prog = {}; d.photos = (Array.isArray(d.photos) ? d.photos : []).filter(p => p && p.id); }
  for (const t of s.todos) t.id = t.id || uid();
  for (const d of s.docs) {
    d.id = d.id || uid();
    if (!Array.isArray(d.history)) d.history = [];
    if (!d.cur || typeof d.cur !== 'object') d.cur = { rev: 1, date: today(), note: '', by: '', file: null, body: null, issued: '' };
    d.cur.rev = revInt(d.cur.rev);
    d.history = d.history.filter(r => r && typeof r === 'object');
    for (const r of d.history) r.rev = revInt(r.rev);
  }
  s.issues = s.issues.filter(x => x && typeof x === 'object');
  for (const x of s.issues) {
    x.id = x.id || uid();
    if (!Array.isArray(x.items)) x.items = [];
    for (const it of x.items) it.rev = revInt(it.rev);
  }
  s.album = normalizeAlbum(s.album);
  s.zac = normalizeZac(s.zac); if (!s.zac) delete s.zac;
  s.zacMore = normalizeMore(s.zacMore); if (!s.zacMore) delete s.zacMore;
  s.created = s.created || today();
  return s;
}

// 現場の呼び名（一覧やファイル名に使う）
export function siteLabel(site) {
  const i = site.info || {};
  const a = [i.kyaku, i.koji].filter(Boolean).join(' ');
  return a || i.genba || '（名称未入力の現場）';
}
