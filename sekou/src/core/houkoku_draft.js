// 作業報告書の下書き。
//   hkDraft：現場情報と、作業日の日報に「書いてあること」だけから作る（型から作るとき・一括下書き・1項目ずつの下書き）。
//     管理No・作業結果・備考・使用部品は入れない（日報に、もとになる欄が無い。日報の「課題・連絡事項」は社内向けなので、お客様に出す備考には入れない）。
//     工程表（予定）からは入れない（予定を、行ったこととして書かないため）
//     工事の様式は、期間（開始日～終了日）の全部の日報から、書き方をそろえて作る（会社名だけ・姓だけ・「○○製　機種(型式)」・工事の名前だけ）。作業内容には、作業だけを書く（「（完了）」「（90%）」などの進み具合は、工程表・日報の進捗の欄にあるので、付けない）
//   hkMemo：メモ（入力フォーマット「■ 項目名：内容」）を読み取る
//   どちらも { 項目のキー: 値 } を返す。入れるかどうかは、画面で選ぶ（hkDraftRows → hkApplyDraft）
import { today, toMin } from './util.js';
import { toHan, hkKanriNo, hkForm } from './houkoku.js';

const S = v => String(v ?? '');
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
const bullets = v => S(v).split(/\r?\n/).map(x => x.replace(/^[\s　]*[・･]\s*/, '').trim()).filter(Boolean);
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// ── 工事の様式の書き方 ──
const PLACE = /(工場|センター|事業所|営業所|支店|倉庫|本社)$/, CORP = '株式会社|有限会社|合同会社|[（(]株[）)]|㈱';
const words = v => S(v).split(/[\s　]+/).filter(Boolean);
const han = v => S(v).replace(/（/g, '(').replace(/）/g, ')').trim();
// 会社名だけ（工場・センターの名前は外す）
export function kaisha(v) {
  const t = S(v).replace(/[\s　]*(御中|様)[\s　]*$/, '').trim();
  const m = new RegExp(`^(?:${CORP})[\\s　]*[^\\s　]+`).exec(t) || new RegExp(`^.+?(?:${CORP})`).exec(t);
  if (m) return m[0];
  const w = words(t);
  return w.length > 1 && PLACE.test(w.at(-1)) ? w[0] : t;
}
const bareName = v => kaisha(v).replace(new RegExp(CORP, 'g'), '').trim();   // 「株式会社」を取った名前
// 姓だけ。部署・役職は外す。姓と名の間が空いていなければ、分けられないので、そのまま
const YAKU = /^(取締役|社長|専務|常務|工場長|センター長|所長|支店長|部長|次長|課長|係長|主任|主査|班長|職長|担当|代理|課長代理|部長代理|リーダー|マネージャー)$/, BU_SEI = /^(長谷部|日下部|久下部)$/;
export function sei(v) {
  let w = words(S(v).replace(/[（(][^）)]*[）)]/g, ' ')).map(x => x.replace(/(様|殿|さん)$/, '')).filter(x => x && !YAKU.test(x));
  const busho = x => /(課|係|室|グループ|チーム|会社|本部|事業部|センター|工場)$/.test(x) || (/部$/.test(x) && x.length > 2 && !BU_SEI.test(x));
  while (w.length > 1 && (busho(w[0]) || (w.length > 2 && /部$/.test(w[0])))) w = w.slice(1);
  return w[0] || '';
}
// 作業者の一覧：同じ姓の人が2名以上いるときは、名まで書く
export function seiList(list) {
  const all = [...new Set(list.map(x => words(x).join(' ')).filter(Boolean))];
  return [...new Set(all.map(x => (all.filter(y => sei(y) === sei(x)).length > 1 ? x : sei(x))))];
}
// 設備名称の上の段：会社名＋工場名(建屋名)
export function bashoOf(i) {
  let g = han(i?.genba);
  if (!g) return '';
  const c = kaisha(i?.kyaku);
  for (const x of [c, bareName(i?.kyaku)]) if (x && g.startsWith(x)) { g = g.slice(x.length).trim(); break; }
  const w = words(g);
  return c + (w.length > 1 && !g.includes('(') ? `${w[0]}(${w.slice(1).join(' ')})` : g);
}
// 設備名称の下の段：○○製　機種(型式)。定格などは入れない
const MAKER = { ムラタ: '村田機械', 村田: '村田機械', オークラ: 'オークラ輸送機' };
const KISHU = ['スタッカークレーン', '自動倉庫', '垂直搬送機', '仕分機', 'ソーター', 'パレタイザ', '移動ラック', '電動台車', '無人搬送車', 'コンベヤ', 'コンベア', 'リフター', '天井クレーン', 'クレーン', 'ラック'];
export function setsubiOf(site, daily) {
  const i = site?.info || {}, d = han(daily);
  if (/製([\s　]|$)/.test(d)) return d;
  const mk = /^[（(].*[）)]$/.test(S(i.maker).trim()) ? '' : bareName(i.maker).replace(/製$/, ''), maker = mk ? `${MAKER[mk] || mk}製　` : '';
  const kw = words(han(i.kata)), model = kw.find(x => /^[A-Za-z0-9][\w\-/.+]*$/.test(x) && /[A-Za-z]/.test(x)) || '';
  const kind = [i.kata, i.koji, i.gaiyo, ...(i.equip || []).map(e => e?.name)].map(t => KISHU.find(k => S(t).includes(k))).find(Boolean) || '';
  const base = d || kind || (model ? '' : han(i.kata));
  if (!base) return model ? maker + model : maker.trim();
  const at = KISHU.find(k => base.includes(k)), put = model && !base.includes(model) && !base.includes('(');
  return maker + (!put ? base : at ? base.replace(at, `${at}(${model})`) : `${base}(${model})`);
}
// 内容：工事の名前だけ（会社名・現場名と、「＋…」は外す）
export function naiyoOf(i) {
  const koji = S(i?.koji).trim();
  let t = koji.split(/[＋+]/)[0];
  for (const x of [kaisha(i?.kyaku), bareName(i?.kyaku), S(i?.genba).trim(), ...words(i?.genba)]) if (x && x.length > 1) t = t.replace(x, ' ');
  t = t.replace(/^[\s　]*(御中|様|殿|向け)?[\s　・_：:]*/, '').replace(/[\s　]+/g, ' ').trim();
  return t || koji;
}
// 進み具合の印：「レール搬入（完了）」→ { key: 'レール搬入', p: 100 }。印が無ければ p は -1
export function progOf(line) {
  const m = /^(.*?)[\s　]*[（(][\s　]*(完了|\d{1,3}[\s　]*[%％])[\s　]*[）)]$/.exec(S(line).trim());
  return m && m[1] ? { key: m[1], p: m[2] === '完了' ? 100 : Math.min(100, parseInt(m[2], 10)) } : { key: S(line).trim(), p: -1 };
}
// 日報の作業を、日付の順に1つにまとめる。進み具合の印は外し、同じ作業は1行にする
export function mergeWork(lines) {
  return [...new Set(lines.map(x => progOf(x).key).filter(Boolean))];
}
// 作業日の期間 [開始, 終了]（工事は開始日～終了日、部品交換・調整は1日目～2日目）
export function hkRange(b) {
  const d = [b?.date1, hkForm(b) === 'kouji' ? b?.dateTo : b?.date2].filter(isYmd).sort();
  return [d[0] || '', d.at(-1) || ''];
}

function kojiDraft(site, b, now) {
  const i = site?.info || {}, out = {}, [from, to] = hkRange(b);
  const put = (k, v) => { if (S(v).trim()) out[k] = S(v).trim(); };
  const ds = from ? (site?.daily || []).filter(d => isYmd(d.date) && d.date >= from && d.date <= to).sort((x, y) => x.date.localeCompare(y.date)) : [];
  const first = k => S(ds.map(d => d[k]).find(v => S(v).trim()));
  put('hakko', now < to ? to : now);
  put('kokyaku', kaisha(i.kyaku)); put('tanto', sei(i.kyakuTanto));
  put('basho', bashoOf(i)); put('setsubi', setsubiOf(site, first('setsubi')));
  put('naiyo', naiyoOf(i) || first('naiyo'));
  const ws = seiList(ds.flatMap(d => (d.workers || []).map(w => S(w?.name))));
  put('sagyosha', ws.length ? ws.join('\n') : ds.length ? '' : sei(i.sekinin));
  put('sagyo', mergeWork(ds.flatMap(d => bullets(d.work))).join('\n'));
  return out;
}

export function hkDraft(site, b, now = today()) {
  if (hkForm(b) === 'kouji') return kojiDraft(site, b, now);
  const i = site?.info || {}, out = {};
  const put = (k, v) => { if (S(v).trim()) out[k] = S(v).trim(); };
  // その日の日報。昼・夜で2件以上あるときは、作った順に合わせて1つにする（設備・内容は、はじめに書いてあるもの）
  const dayOf = d => {
    const all = isYmd(d) ? (site?.daily || []).filter(x => x.date === d) : [];
    const first = k => S(all.map(x => x[k]).find(v => S(v).trim()));
    return all.length ? { setsubi: first('setsubi'), naiyo: first('naiyo'), work: all.map(x => S(x.work)).join('\n'), workers: all.flatMap(x => x.workers || []) } : null;
  };
  const d1 = dayOf(b?.date1), d2 = dayOf(b?.date2), days = [d1, d2].filter(Boolean);
  const last = [b?.date1, b?.date2].filter(isYmd).sort().at(-1) || '';
  put('hakko', now < last ? last : now);                                         // 発行日は作成した日。作業日より前にしない
  put('kokyaku', [i.kyaku, i.genba].filter(Boolean).join('　'));
  put('tanto', i.kyakuTanto);
  put('setsubi', (d1 && d1.setsubi) || [i.maker, i.kata].filter(Boolean).join('　'));
  put('naiyo', (d1 && d1.naiyo) || i.koji);
  // 開始・終了：その日の作業者の、いちばん早い開始と、いちばん遅い終了（終了が開始より前なら、翌日の時刻として比べる）
  const span = (d, n) => {
    const t = d.workers.map(w => { const a = toMin(S(w?.from)), z = toMin(S(w?.to)); return [a, z < a ? z + 1440 : z]; });
    const from = t.map(x => x[0]).filter(x => !Number.isNaN(x)), to = t.map(x => x[1]).filter(x => !Number.isNaN(x));
    if (from.length) put(`start${n}`, hm(Math.min(...from)));
    if (to.length) put(`end${n}`, hm(Math.max(...to) % 1440));
  };
  if (d1) span(d1, 1);
  if (d2) { put('naiyo2', d2.naiyo); span(d2, 2); }
  const ws = [...new Set(days.flatMap(d => d.workers.map(w => S(w?.name).trim()).filter(Boolean)))];
  put('sagyosha', days.length ? ws.join('\n') : i.sekinin);
  put('sagyo', days.flatMap(d => bullets(d.work)).map(x => progOf(x).key).filter(Boolean).join('\n'));
  return out;
}

// 画面に出す項目名：「■」と、かっこの説明を取る
const shortLabel = f => S(f.label).replace(/^■\s*/, '').replace(/[（(].*$/, '').trim() + (/2$/.test(f.k) ? '（2日目）' : '');
const textOf = (f, v) => (f.type === 'table'
  ? (Array.isArray(v) ? v : []).map(r => f.cols.map(c => S(r?.[c.k]).trim()).filter(Boolean).join('／')).filter(Boolean).join('\n')
  : S(v).trim());

// 下書きの一覧：[{ k, label, type, cur（今の内容）, next（下書き）, on（はじめからチェックを付けるか：今が空の項目だけ）}]。今の内容と同じものは出さない
export function hkDraftRows(fields, b, values) {
  return fields.filter(f => f.k in (values || {})).map(f => {
    const cur = textOf(f, b?.[f.k]), next = textOf(f, values[f.k]);
    return { k: f.k, label: shortLabel(f), type: f.type || 'text', cur, next, on: !cur };
  }).filter(r => r.next && r.next !== r.cur);
}

// 選んだ項目に、下書きを入れる。入れた数を返す
export function hkApplyDraft(b, values, keys) {
  let n = 0;
  for (const k of keys || []) {
    if (!(k in (values || {}))) continue;
    b[k] = Array.isArray(values[k]) ? values[k].map(r => ({ ...r })) : values[k];
    n++;
  }
  return n;
}

// ── メモから ──
export const HK_MEMO_FORMAT = `【作業報告書 入力フォーマット】
※分かる所だけで大丈夫です。（　）の中は書き方の説明です。消して書いてください。

■ 管理No　　　：（例：E26-001。分からなければ空欄）
■ 顧客名・事業所：
■ 担当者名　　：（任意。書くと「御中／○○ 様」になります）
■ 設備名称　　：（メーカーと号機。例：○○製 スタッカークレーン 1号機）
■ 内容　　　　：（1行で。例：地上盤タッチパネル　バックアップバッテリー交換）
■ 作業日　　　：（例：2026/12/22。2日に分かれたら、2行で）
■ 作業時間　　：（例：9:00〜12:30。2日なら、2行で）
■ 作業者　　　：（「、」で区切る）
■ 発行日　　　：（空欄なら、今日）

■ 作業内容　　：（1行に1つ。交換・補修した対象と部品）
■ 作業結果　　：（確認した方法と結果）
■ 備考　　　　：（経過観察、撤去品の扱いなど。あるときだけ）
■ 使用部品　　：（1行に1点。品名／型式／メーカー／数量／備考／区分）
`;
// 工事の様式：作業日は期間、時刻の欄は無い
export const HK_MEMO_KOUJI = HK_MEMO_FORMAT
  .replace('■ 顧客名・事業所：', '■ 顧客名　　　：（会社名だけ）').replace('■ 担当者名　　：（任意。書くと「御中／○○ 様」になります）', '■ 担当者名　　：（任意。姓だけ）')
  .replace('■ 設備名称　　：（メーカーと号機。例：○○製 スタッカークレーン 1号機）', '■ 設置場所　　：（会社名＋工場名(建屋)）\n■ 設備名称　　：（例：○○製　スタッカークレーン(AB12)）')
  .replace('（1行で。例：地上盤タッチパネル　バックアップバッテリー交換）', '（工事の名前だけ。例：保全工事）').replace('（例：2026/12/22。2日に分かれたら、2行で）', '（例：2026/12/26〜12/29）')
  .replace(/■ 作業時間.*\n/, '').replace('（「、」で区切る）', '（姓だけ。「、」で区切る）').replace('（1行に1つ。交換・補修した対象と部品）', '（1行に1つ。例：レール搬入。進み具合は書かない）');
export const hkMemoFormat = form => (form === 'kouji' ? HK_MEMO_KOUJI : HK_MEMO_FORMAT);

// 項目名 → 読み取り先。社内の入力フォーマット（トラブル・作業報告書 共通）の項目名も読む
const KEYS = [
  [/^種別$/, 'kind'], [/^管理(no|番号)$/i, 'kanriNo'], [/^顧客(名|名称)?([・／/].*)?$/, 'kokyaku'], [/^担当者/, 'tanto'], [/^設備(名|名称)?([・／/].*)?$/, 'setsubi'], [/^(設置)?場所$/, 'basho'], [/^内容$/, 'naiyo'],
  [/^作業日$/, 'date'], [/^作業時間$/, 'time'], [/^作業者$/, 'sagyosha'], [/^(発行日|作成日)$/, 'hakko'], [/^経緯$/, 'keii'],
  [/^(調査・)?作業内容$/, 'sagyo'], [/^処置$/, 'shochi'], [/^(作業)?結果(・要因)?$/, 'kekka'], [/^備考$/, 'biko'], [/^(使用部品|部品使用明細)$/, 'buhin'], [/^写真$/, 'photo']
];
const keyOf = raw => {
  const k = toHan(raw).replace(/[\s　]/g, '').replace(/[（(][^）)]*[）)]/g, '');
  return (KEYS.find(([re]) => re.test(k)) || [])[1] || '';
};
const noHint = line => (/^[（(][^（()）]*[）)]$/.test(line.trim()) ? '' : line);   // 書き方の説明だけの行は、空として扱う

// 日付を拾う（2026/12/22・2026-12-22・2026年12月22日・12/23・12月23日）。年が無ければ、前に出た日付の年（無ければ今年）
function datesIn(text, now) {
  const out = [];
  let year = +S(now).slice(0, 4) || new Date().getFullYear();
  const ok = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && out.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  for (const m of toHan(text).matchAll(/(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})|(\d{1,2})\s*[/月]\s*(\d{1,2})/g)) {
    if (m[1]) { year = +m[1]; ok(year, +m[2], +m[3]); } else ok(year, +m[4], +m[5]);
  }
  return out;
}
// 時刻を拾う（9:00・13時00分・13時）。24:00 は、欄に入る形の 0:00 にする（作業時間は、日をまたいで数える）
function timesIn(text) {
  const out = [];
  for (const m of toHan(text).matchAll(/(\d{1,2})\s*[:：時]\s*(\d{2})?/g)) {
    const h = +m[1], mi = +(m[2] || 0);
    if (h <= 24 && mi < 60) out.push(hm((h * 60 + mi) % 1440));
  }
  return out;
}
// 使用部品の1行：「品名／型式／メーカー／数量／備考／区分」の順（後ろは省ける）。「型式：○○」のように項目名を付けて書いてもよい
const PART = [['name', /^品名$/], ['kata', /^(型式|形式|型番)$/], ['maker', /^メーカー?$/], ['qty', /^(数量|個数)$/], ['biko', /^備考$/], ['kubun', /^区分$/]];
export function partOf(line) {
  const cells = line.replace(/^[\s　]*[・･]\s*/, '').split(/[\s　]*／[\s　]*|[\s　]+\/[\s　]+/).map(x => toHan(x).trim());
  if (cells.every((c, n) => PART[n] && PART[n][1].test(c))) return null;        // 見出しの行
  const p = { name: '', kata: '', maker: '', qty: '', biko: '' };
  for (const c of cells) {
    const m = /^([^：:]{1,6})[：:]\s*(.*)$/.exec(c), named = m && PART.find(([, re]) => re.test(m[1].trim()));
    if (named) { p[named[0]] = m[2].trim(); continue; }
    const free = PART.map(([k]) => k).find(k => !p[k]);                          // 項目名が無ければ、空いている欄に順に入れる
    if (free && c) p[free] = c;
  }
  return Object.values(p).some(Boolean) ? p : null;
}

// メモを読み取る。{ values：{ 項目のキー: 値 }, notes：[知らせること] }
export function hkMemo(text, now = today(), form = 'jikan') {
  const blocks = {};
  let cur = null;
  for (const raw of S(text).split(/\r?\n/)) {
    const m = /^[\s　]*[■□◆●◇]?[\s　]*([^：:]{1,16}?)[\s　]*[：:](.*)$/.exec(raw), k = m ? keyOf(m[1]) : '';
    if (k) { cur = blocks[k] = blocks[k] || []; cur.push(noHint(m[2])); }
    else if (cur && raw.trim()) cur.push(noHint(raw));
  }
  const L = k => (blocks[k] || []).map(x => x.trim()).filter(Boolean);
  const values = {}, notes = [];
  const put = (k, v) => { if (Array.isArray(v) ? v.length : S(v).trim()) values[k] = Array.isArray(v) ? v : S(v).trim(); };
  const no = hkKanriNo(L('kanriNo')[0] || '');
  if (no && !/-$/.test(no)) put('kanriNo', no);
  put('kokyaku', L('kokyaku')[0]); put('tanto', L('tanto')[0]); put('setsubi', L('setsubi')[0]);
  put('naiyo', L('naiyo')[0]);
  const ds = datesIn(L('date').join('\n'), now), ts = timesIn(L('time').join('\n'));
  put('date1', ds[0]);
  if (form === 'kouji') {
    put('basho', L('basho')[0]); put('dateTo', ds.at(-1));
    if (ts.length) notes.push('作業時間（時刻）は、工事の様式では出ないため、読み取っていません。');
  } else {
    put('naiyo2', L('naiyo')[1]); put('date2', ds[1]);
    put('start1', ts[0]); put('end1', ts[1]); put('start2', ts[2]); put('end2', ts[3]);
  }
  put('sagyosha', L('sagyosha').join('\n').split(/[\n、,，・／/]+/).map(x => x.trim()).filter(Boolean).join('\n'));
  put('hakko', datesIn(L('hakko').join('\n'), ds[0] || now)[0]);
  put('sagyo', [...bullets(L('sagyo').join('\n')), ...bullets(L('shochi').join('\n'))].map(x => progOf(x).key).filter(Boolean).join('\n'));   // 「処置」（交換・調整した内容）は、作業内容に入れる
  put('kekka', bullets(L('kekka').join('\n')).join('\n'));
  put('biko', bullets(L('biko').join('\n')).join('\n'));
  put('buhin', L('buhin').map(partOf).filter(Boolean));
  const kind = L('kind').join('');
  if (kind.includes('トラブル') && !kind.includes('作業')) notes.push('種別が「トラブル」のメモです。トラブル報告書は作り方が違うため、このツールでは作れません（読み取った内容は、作業報告書の欄に入ります）。');
  if (L('keii').length) notes.push('「経緯」は、トラブル報告書の欄のため、読み取っていません（作業報告書には、原因・経緯を書きません）。');
  return { values, notes };
}
