// 作業報告書の下書き。
//   hkDraft：現場情報と、作業日の日報に「書いてあること」だけから作る（型から作るとき・一括下書き・1項目ずつの下書き）。
//     管理No・作業結果・備考・使用部品は入れない（日報に、もとになる欄が無い。日報の「課題・連絡事項」は社内向けなので、お客様に出す備考には入れない）。
//     工程表（予定）からは入れない（予定を、行ったこととして書かないため）
//   hkMemo：メモ（入力フォーマット「■ 項目名：内容」）を読み取る
//   どちらも { 項目のキー: 値 } を返す。入れるかどうかは、画面で選ぶ（hkDraftRows → hkApplyDraft）
import { today, toMin } from './util.js';
import { toHan, hkKanriNo } from './houkoku.js';

const S = v => String(v ?? '');
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
const bullets = v => S(v).split(/\r?\n/).map(x => x.replace(/^[\s　]*[・･]\s*/, '').trim()).filter(Boolean);
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function hkDraft(site, b, now = today()) {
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
  put('sagyo', days.flatMap(d => bullets(d.work)).join('\n'));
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
■ 使用部品　　：（1行に1点。品名／型式／メーカー／数量／備考）
`;

// 項目名 → 読み取り先。社内の入力フォーマット（トラブル・作業報告書 共通）の項目名も読む
const KEYS = [
  [/^種別$/, 'kind'], [/^管理(no|番号)$/i, 'kanriNo'], [/^顧客(名|名称)?([・／/].*)?$/, 'kokyaku'], [/^担当者/, 'tanto'], [/^設備(名|名称)?([・／/].*)?$/, 'setsubi'], [/^内容$/, 'naiyo'],
  [/^作業日$/, 'date'], [/^作業時間$/, 'time'], [/^作業者$/, 'sagyosha'], [/^発行日$/, 'hakko'], [/^経緯$/, 'keii'],
  [/^(調査・)?作業内容$/, 'sagyo'], [/^処置$/, 'shochi'], [/^(作業)?結果(・要因)?$/, 'kekka'], [/^備考$/, 'biko'], [/^使用部品$/, 'buhin'], [/^写真$/, 'photo']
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
// 使用部品の1行：「品名／型式／メーカー／数量／備考」の順。「型式：○○」のように項目名を付けて書いてもよい
const PART = [['name', /^品名$/], ['kata', /^(型式|形式|型番)$/], ['maker', /^メーカー?$/], ['qty', /^(数量|個数)$/], ['biko', /^備考$/]];
function partOf(line) {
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
export function hkMemo(text, now = today()) {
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
  put('naiyo', L('naiyo')[0]); put('naiyo2', L('naiyo')[1]);
  const ds = datesIn(L('date').join('\n'), now), ts = timesIn(L('time').join('\n'));
  put('date1', ds[0]); put('date2', ds[1]);
  put('start1', ts[0]); put('end1', ts[1]); put('start2', ts[2]); put('end2', ts[3]);
  put('sagyosha', L('sagyosha').join('\n').split(/[\n、,，・／/]+/).map(x => x.trim()).filter(Boolean).join('\n'));
  put('hakko', datesIn(L('hakko').join('\n'), ds[0] || now)[0]);
  put('sagyo', [...bullets(L('sagyo').join('\n')), ...bullets(L('shochi').join('\n'))].join('\n'));   // 「処置」（交換・調整した内容）は、作業内容に入れる
  put('kekka', bullets(L('kekka').join('\n')).join('\n'));
  put('biko', bullets(L('biko').join('\n')).join('\n'));
  put('buhin', L('buhin').map(partOf).filter(Boolean));
  const kind = L('kind').join('');
  if (kind.includes('トラブル') && !kind.includes('作業')) notes.push('種別が「トラブル」のメモです。トラブル報告書は作り方が違うため、このツールでは作れません（読み取った内容は、作業報告書の欄に入ります）。');
  if (L('keii').length) notes.push('「経緯」は、トラブル報告書の欄のため、読み取っていません（作業報告書には、原因・経緯を書きません）。');
  return { values, notes };
}
