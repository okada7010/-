// 作業報告書（工事・部品交換）：社内の統一フォーマット（原紙の「1回ver」「2回ver」）と同じ割り付けで、A4 縦・1ページに出す。
// 作り方は、社内の「作業報告書ルール（v2・2026年12月26日）」に合わせている。
//   ・題名は「作業報告書」。作業日が1日なら 1回ver、2日なら 2回ver
//   ・詳細は「■ 作業内容 → ■ 作業結果 → ■ 備考 → ■ 使用部品」の順（記入が無い見出しは作らない）。
//     B列「■」＋C列 見出し／C列「・」＋D列 本文。見出しの間は1行空ける。続きの行に「・」は付けない
//   ・1行は全角45文字まで（長い文は、句読点などの切れ目で次の行へ送る）。英数字は半角
//   ・外枠（3行目〜最終行）は、上・左・右・下とも太い実線。内側の線（作業者欄の点線など）は原紙のまま
//   ・写真は、詳細の下に2枚1組（8枚まで）。上に「状況写真①　作業前」。大きさは全部同じ、最後の写真の下に2行あける
//   ・使用部品が5明細以上のときは、詳細には「別紙参照」とだけ書き、2ページ目に別紙「部品使用明細」を付ける（2026年12月26日の指示。1ページ目は、これまでどおり1ページ）
//   ・印刷は A4 縦・70%。原紙のマス（列 27px・行 24px）を、そのまま 0.7 倍して出す
// ここは画面を使わない（割り付け・帳票の HTML）。Excel は houkoku_xlsx.js
import { esc, fmtDate, toMin } from './util.js';
import { sealSvg } from './seal.js';
import { keepWhole } from './nobreak.js';

export const HK_COLS = 34, COL_PX = 27, ROW_PX = 24;
export const HK_PHOTO_MAX = 8;
export const HK_BESSHI_MIN = 5;                                                // 使用部品がこの数以上なら、別紙「部品使用明細」にする
export const HK_SHIME = '試運転にて正常動作を確認した為、作業完了としております。';
// 原紙の行：top〜bottom が詳細、photo が写真の始まり（文が短いとき）、workers が作業者の欄（行・列）
const LAY = {
  1: { top: 13, bottom: 58, photo: 31, workers: [[6, 27], [6, 31], [7, 27], [7, 31], [8, 27], [8, 31]] },
  2: { top: 17, bottom: 59, photo: 33, workers: [[7, 27], [7, 31], [8, 27], [8, 31], [9, 27], [9, 31], [10, 27], [10, 31]] }
};
const MARU = '①②③④⑤⑥⑦⑧⑨⑩';
const S = v => String(v ?? '');
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));

// 全角の英数字 → 半角
export const toHan = v => S(v).replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
// 管理No：「E26-001」の半角の形にそろえる
export const hkKanriNo = v => toHan(v).replace(/[－―‐−–—ｰー]/g, '-').replace(/\s+/g, '').toUpperCase();

// 文字の幅（全角＝1、半角＝0.5）
const cw = ch => (ch.codePointAt(0) > 255 ? 1 : 0.5);
export const zenWidth = s => [...S(s)].reduce((n, ch) => n + cw(ch), 0);
const NO_HEAD = '、。，．,.）)」』】］〕〉》・：；！？ー～〜っゃゅょぁぃぅぇぉッャュョァィゥェォ々';   // 行の頭に置かない字
const NO_TAIL = '（(「『【［〔〈《';                                                                // 行の終わりに置かない字
const BREAK = '、。，,　 ';                                                                        // 意味の切れ目（このあとで送る）
const isWord = ch => /[0-9A-Za-z.\-/%]/.test(ch || '');

// 1行を全角 max 文字までに分ける。切れ目（句読点・空白）が行の後ろ半分にあれば、そこで送る
export function wrapZen(text, max = 45) {
  const out = [];
  let rest = [...S(text).trim()];
  while (rest.length) {
    if (zenWidth(rest.join('')) <= max) { out.push(rest.join('')); break; }
    let w = 0, n = 0;
    while (n < rest.length && w + cw(rest[n]) <= max) w += cw(rest[n++]);      // n：この行に入る字の数
    let cut = 0;
    for (let k = 0, x = 0; k < n; k++) { x += cw(rest[k]); if (BREAK.includes(rest[k]) && x >= max / 2) cut = k + 1; }   // 行の後ろ半分にある、最後の切れ目
    if (!cut) {
      cut = n;
      if (isWord(rest[cut - 1]) && isWord(rest[cut])) {                        // 英数字のまとまりは切らない（まとまりごと次の行へ）
        let k = cut;
        while (k > 0 && isWord(rest[k - 1])) k--;
        if (zenWidth(rest.slice(0, k).join('')) >= max / 2) cut = k;
      }
      while (cut > 1 && NO_HEAD.includes(rest[cut])) cut--;                    // 次の行の頭が「、」「。」などにならないように、1字連れていく
      while (cut > 1 && NO_TAIL.includes(rest[cut - 1])) cut--;
    }
    out.push(rest.slice(0, cut).join('').replace(/[ 　]+$/, ''));
    rest = [...rest.slice(cut).join('').replace(/^[ 　]+/, '')];
  }
  return out;
}

// 作業日（1日か2日）。min：作業時間（分。開始・終了から計算。どちらかが無ければ null）
export function hkDays(b) {
  const day = (date, start, end) => {
    const a = toMin(S(start)), z = toMin(S(end));
    return { date: S(date), start: S(start), end: S(end), min: Number.isNaN(a) || Number.isNaN(z) ? null : ((z - a) % 1440 + 1440) % 1440 };
  };
  const out = [day(b?.date1, b?.start1, b?.end1)];
  if (isYmd(b?.date2)) out.push(day(b.date2, b.start2, b.end2));
  return out;
}
// 「12時00分」の形
export function hkTime(hm) {
  const t = toMin(S(hm));
  return Number.isNaN(t) ? '' : `${Math.floor(t / 60)}時${String(t % 60).padStart(2, '0')}分`;
}

const names = v => S(v).split(/[\r\n、,，]+/).map(x => x.trim()).filter(Boolean);
// 作業者：欄の数（1回ver 6・2回ver 8）を超えたら、最後を「他○名」にする
export function hkWorkers(b, ver = 1) {
  const cap = LAY[ver].workers.length, w = names(b?.sagyosha);
  return w.length > cap ? [...w.slice(0, cap - 1), `他${w.length - (cap - 1)}名`] : w;
}

// 顧客/担当者：「御中」「様」は自動で付ける（入力に付いていても二重にしない）
export function hkKokyaku(b) {
  const name = S(b?.kokyaku).trim().replace(/[\s　]*御中$/, ''), tanto = S(b?.tanto).trim().replace(/[\s　]*様$/, '');
  return { name, tanto, text: !name ? '' : tanto ? `${name}　御中／${tanto}　様` : `${name} 御中` };
}

// 文の欄（1行に1つ）→ [{ sub, lines }]。頭の「・」は取る（帳票で付け直す）。字下げした行は、前の行の続き。「◎」で始まる行は、号機などの見出し
function itemsOf(text) {
  const items = [];
  for (const raw of S(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const t = toHan(raw.trim().replace(/^[・･]\s*/, ''));
    if (!t) continue;
    if (/^[ 　\t]/.test(raw) && items.length && !items.at(-1).sub) { items.at(-1).lines.push(...wrapZen(t)); continue; }
    items.push({ sub: t.startsWith('◎'), lines: wrapZen(t) });
  }
  return items;
}

// 使用部品（記入のある行だけ。英数字は半角）
const PART_KEYS = ['name', 'kata', 'maker', 'qty', 'biko'];
export function hkParts(b) {
  return (Array.isArray(b?.buhin) ? b.buhin : []).filter(p => p && PART_KEYS.some(k => S(p[k]).trim())).map(p => Object.fromEntries(PART_KEYS.map(k => [k, toHan(S(p[k]).trim())])));
}

// 詳細の見出しと文。順番は決まり：作業内容 → 作業結果 → 備考 → 使用部品（記入が無い見出しは作らない）
export function hkSections(b) {
  const secs = [], add = (title, items) => { if (items.length) secs.push({ title, items }); };
  add('作業内容', itemsOf(b?.sagyo));
  const kekka = itemsOf(b?.kekka);
  if (b?.shiunten === 'した' && !S(b?.kekka).includes('試運転にて正常動作を確認')) kekka.push({ sub: false, lines: [HK_SHIME] }); // 試運転をしたときだけ、この文で締める
  add('作業結果', kekka);
  add('備考', itemsOf(b?.biko));
  const parts = hkParts(b);
  add('使用部品', parts.length >= HK_BESSHI_MIN
    ? [{ sub: false, lines: [`別紙「部品使用明細」をご参照ください。（計${parts.length}明細）`] }]
    : parts.map(p => ({ sub: false, lines: wrapZen([p.name, ...[['型式', p.kata], ['メーカー', p.maker], ['数量', p.qty], ['備考', p.biko]].filter(([, v]) => v).map(([k, v]) => `${k}：${v}`)].filter(Boolean).join('　／　')) })));
  return secs;
}

const ratioOf = p => (+p.w > 0 && +p.h > 0 ? p.w / p.h : 4 / 3);

// 割り付け：詳細の文を行に置き、その下に写真を置く。
//   rows：[{ r（行）, kind：head 見出し／sub 号機などの見出し／item 文の1行目／cont 続きの行, text }]
//   photo：{ start, pitch（1組の行数：見出し1行＋写真）, same（同じ縦横比にそろえたか）, base（そろえた縦横比）, cropped（端を切ったか）,
//            list：[{ id, cap, row（見出しの行）, col（左端の列）, w, h（px）, x（枠の左からの位置 px）}] }
//   over：原紙の行数（1回ver 58・2回ver 59）で足りない行数。0 でなければ行を足し、印刷で1ページに縮める
export function hkLayout(b, photos = b?.photos) {
  const ver = hkDays(b).length >= 2 ? 2 : 1, lay = LAY[ver], rows = [], warns = [];
  let r = lay.top;
  for (const sec of hkSections(b)) {
    rows.push({ r: r++, kind: 'head', text: sec.title });
    for (const it of sec.items) it.lines.forEach((line, n) => rows.push({ r: r++, kind: it.sub ? 'sub' : n ? 'cont' : 'item', text: line }));
    r++;                                                                       // 見出しの間は1行空ける
  }
  let bottom = Math.max(lay.bottom, rows.length ? rows.at(-1).r : 0);
  const ph = (Array.isArray(photos) ? photos : []).filter(p => p && p.id).slice(0, HK_PHOTO_MAX);
  let photo = null;
  if (ph.length) {
    const boxW = 15 * COL_PX;                                                  // 左は B〜P 列、右は S〜AG 列（15 列ずつ）
    const pairs = Math.ceil(ph.length / 2);
    let start = Math.max(lay.photo, r);
    if (Math.floor((bottom - 2 - start + 1) / pairs) < 7) start = r;            // 7・8枚（4段）は、いつもの行からでは入らない：文のすぐ下（1行空けて）から並べる
    let pitch = Math.floor((bottom - 2 - start + 1) / pairs);
    if (pitch < 7) { pitch = 7; bottom = start + pairs * 7 + 1; }               // 入りきらない：行を足す
    const rs = ph.map(ratioOf).sort((x, y) => x - y), base = rs[Math.floor(rs.length / 2)];
    const same = rs.every(x => Math.min(x, base) / Math.max(x, base) >= 0.88); // 近い縦横比なら、端を少し切ってそろえる（引き伸ばさない）
    const maxH = (pitch - 2) * ROW_PX;
    const hRaw = Math.min(maxH, ...(same ? [boxW / base] : ph.map(p => boxW / ratioOf(p))));
    const size = q => (hRaw * q >= boxW - 0.5 ? { w: boxW, h: Math.floor(hRaw) } : { w: Math.floor(hRaw * q + 1e-6), h: Math.floor(hRaw) });
    pitch = Math.min(pitch, Math.ceil((hRaw + 6) / ROW_PX) + 2);
    const list = ph.map((p, i) => {
      const z = size(same ? base : ratioOf(p)), cap = S(p.cap).trim();
      return { id: p.id, cap: `状況写真${MARU[i]}${cap ? `　${toHan(cap)}` : ''}`, row: start + Math.floor(i / 2) * pitch, col: i % 2 ? 19 : 2, w: z.w, h: z.h, x: Math.floor((boxW - z.w) / 2) };
    });
    const cropped = same && rs[0] / rs.at(-1) < 0.99;
    if (cropped) warns.push('写真の縦横比が少し違うため、端を少し切って、同じ大きさにそろえました。大事な部分が切れていないか、帳票で確かめてください。');
    if (!same) warns.push('写真の縦横比が大きく違うため、同じ大きさにそろえていません（高さだけそろえています）。そろえるときは、向き・形の近い写真に替えてください。');
    photo = { start, pitch, same, base, cropped, list };
  }
  const over = bottom - lay.bottom;
  if (over > 0) warns.push(`詳細${ph.length ? 'と写真' : ''}が、原紙の行数より ${over} 行多くなっています。1ページに収めるため、全体を縮めて出します（文を短くするか、写真を減らすと、元の大きさで出ます）。`);
  return { ver, top: lay.top, bottom, over, rows, photo, warns };
}

// ファイル名：【作業報告書】顧客名_K＋作業日 yyMMdd＋管理No_内容_作業日 yyyyMMdd（使えない文字は「・」。Excel と PDF は同じ名前）
export function hkFileName(b) {
  const d0 = isYmd(b?.date1) ? b.date1.replace(/-/g, '') : '';
  return `【作業報告書】${hkKokyaku(b).name}_K${d0.slice(2)}${hkKanriNo(b?.kanriNo)}_${toHan(S(b?.naiyo).trim())}_${d0}`.replace(/[\\/:*?"<>|\r\n\t]/g, '・');
}

// 渡す前の確認。[{ lv：'err' 足りない／'warn' 確かめる／'info' 知らせ, text }]
const TYPOS = [['走行走行', '走行'], ['要員', '要因'], ['実施したしました', '実施しました'], ['試運転いて', '試運転にて'], ['ケール', 'ケーブル'], ['基盤', '基板']];
const WORDS = [['様子見', '「経過観察の程お願い致します。」'], ['作業終了', '「作業完了」（「作業終了」はトラブル報告書の言い方）'], [/センサ(?!ー)/, '「センサー」'], [/モータ(?!ー)/, '「モーター」']];
const TROUBLE = ['事前情報', '現地確認状況', '結果・要因'];
export function hkChecks(b, by = '') {
  const out = [], add = (lv, text) => out.push({ lv, text });
  const days = hkDays(b), ver = days.length >= 2 ? 2 : 1, k = hkKokyaku(b);
  const lack = [['顧客', k.name], ['設備名称', S(b?.setsubi).trim()], ['内容', S(b?.naiyo).trim()], ['作業日', isYmd(b?.date1) ? '1' : ''], ['作業内容', S(b?.sagyo).trim()]].filter(([, v]) => !v).map(([n]) => n);
  if (lack.length) add('err', `まだ入っていない項目：${lack.join('・')}`);
  if (/御中[\s　]*$/.test(S(b?.kokyaku)) || /様[\s　]*$/.test(S(b?.tanto))) add('info', '「御中」は、自動で付きます（「様」も同じ）。入力には付けなくてかまいません。');
  const last = days.map(d => d.date).filter(isYmd).sort().at(-1);
  if (isYmd(b?.hakko) && last && b.hakko < last) add('warn', `発行日が、作業日より前になっています（発行日 ${fmtDate(b.hakko)}／作業日 ${fmtDate(last)}）。発行日は、作成した日にします。`);
  if (!isYmd(b?.hakko)) add('warn', '発行日が空欄です（作成した日を入れます）。');
  days.forEach((d, n) => { if (d.min == null) add('warn', `${days.length > 1 ? `${n + 1}日目の` : ''}作業時間が空欄です（開始・終了を入れると、分で計算します）。`); });
  const no = hkKanriNo(b?.kanriNo);
  if (!no) add('info', '管理No が空欄です（分からないときは、空欄のまま出します）。');
  else if (!/^[A-Z]\d{2}-\d+$/.test(no)) add('warn', `管理No「${no}」は、「E26-001」の形になっているか確かめてください。`);
  const w = names(b?.sagyosha), cap = LAY[ver].workers.length;
  if (w.length > cap) add('info', `作業者が ${w.length} 名です。欄は ${cap} 名までなので、${cap} つめを「他${w.length - (cap - 1)}名」にして出します。`);
  for (const n of hkWorkers(b, ver)) if (zenWidth(n) > 7) add('warn', `作業者「${n}」は、欄からはみ出すおそれがあります（全角7文字まで）。`);
  for (const [label, v, max] of [['顧客/担当者', k.text, 60], ['設備名称', b?.setsubi, 60], ['内容', b?.naiyo, 60], ...(ver === 2 ? [['内容（2日目）', b?.naiyo2, 60]] : [])]) if (zenWidth(S(v)) > max) add('warn', `${label}が長く、欄からはみ出すおそれがあります（全角${max}文字まで）。`);
  if (!S(by).trim()) add('warn', '作成者が入っていません（「項目」の「作成・改訂した人」か、現場情報の「当社担当（作成者）」に入れると、作成欄に印が入ります）。');
  const text = [b?.naiyo, b?.naiyo2, b?.sagyo, b?.kekka, b?.biko, ...(Array.isArray(b?.photos) ? b.photos.map(p => p?.cap) : [])].map(S).join('\n');
  const typo = TYPOS.filter(([x]) => text.includes(x));
  if (typo.length) add('warn', `誤字のおそれ：${typo.map(([x, y]) => `「${x}」→「${y}」`).join('、')}`);
  const word = WORDS.filter(([x]) => (x instanceof RegExp ? x.test(text) : text.includes(x)));
  if (word.length) add('warn', `言い回し・用語：${word.map(([x, y]) => `「${x instanceof RegExp ? x.source.replace(/\(.*$/, '') : x}」は ${y}`).join('、')} にそろえます。`);
  const tr = TROUBLE.filter(x => text.includes(x));
  if (tr.length) add('warn', `「${tr.join('」「')}」は、トラブル報告書の見出しです。作業報告書では使いません（何を交換・施工し、どうなったかを書きます）。`);
  for (const x of hkLayout(b).warns) add('warn', x);
  const nParts = hkParts(b).length;
  if (nParts >= HK_BESSHI_MIN) {
    add('info', `使用部品が ${nParts} 明細あります。${HK_BESSHI_MIN} 明細以上のため、詳細には「別紙参照」と書き、2ページ目に別紙「部品使用明細」を付けます（Excel は2枚目のシート）。`);
    // 別紙の欄は2行まで。入りきらないものを知らせる
    hkParts(b).forEach((part, n) => { for (const [label, c1, c2, key] of PARTS_COLS) if (key && zenWidth(part[key]) > partCap(c1, c2)) add('warn', `部品使用明細の ${n + 1} 行目の「${label}」が長く、欄（2行）に入りきりません（全角${partCap(c1, c2)}文字まで）。`); });
  }
  const caps = (Array.isArray(b?.photos) ? b.photos : []).filter(p => p && p.id).slice(0, HK_PHOTO_MAX);
  if (caps.some(p => !S(p.cap).trim())) add('warn', '説明の入っていない写真があります（「作業前」「新旧部品」「作業後」のように入れます）。');
  return out;
}

// ── 帳票のもと（HTML と Excel で同じものを使う）──
// cells：[{ r1, c1, r2, c2, v（文字）, cls（ttl 題／l 左寄せの文／wrap 折り返す欄／fit 作業者の欄）, x（Excel に入れる値の種類）, seal（作成者）, photo, ui（原紙で MS UI Gothic の欄）}]
// hline(r, c)：r 行目の下の線（M 太い実線／t 細い実線／d 点線／h ごく細い線／W 二重線。無ければ ''）　vline(c, r)：c 列目の右の線（c＝0 は左端）
const RANK = 'hdtWM';
export function hkSheet(site, doc, rev) {
  const r0 = rev || doc.cur, b = r0?.body || {}, by = S(r0?.by || site?.info?.tanto).trim();
  const L = hkLayout(b), ver = L.ver, two = ver === 2, bottom = L.bottom, hd = two ? 14 : 10;
  const cells = [], H = [], V = [];
  const cell = (r1, c1, r2, c2, v = '', o = {}) => cells.push({ r1, c1, r2, c2, v: S(v), ...o });
  const h = (r, c1, c2, s) => H.push({ r, c1, c2, s }), v = (c, r1, r2, s) => V.push({ c, r1, r2, s });
  const k = hkKokyaku(b), ws = hkWorkers(b, ver), days = hkDays(b);

  cell(1, 1, 2, 26, '作業報告書', { cls: 'ttl' });
  cell(1, 27, 1, 29, '発行日'); cell(1, 30, 1, 34, fmtDate(b.hakko), { x: { t: 'date', iso: S(b.hakko) } });
  cell(2, 27, 2, 29, '管理No'); cell(2, 30, 2, 34, hkKanriNo(b.kanriNo));
  cell(3, 1, 4, 4, '顧客/担当者'); cell(3, 5, 4, 21, k.text, { cls: 'wrap', x: k.name && !k.tanto ? { t: 'onchu', name: k.name } : null });
  cell(3, 22, 3, 26, 'ご確認印'); cell(4, 22, two ? 10 : 8, 26, '');
  cell(3, 27, two ? 5 : 4, 28, '作成'); cell(3, 29, two ? 5 : 4, 34, '', { seal: by });
  cell(5, 1, 6, 4, '設備名称'); cell(5, 5, 6, 21, toHan(S(b.setsubi).trim()), { cls: 'wrap' });
  cell(two ? 6 : 5, 27, two ? 6 : 5, 34, '作業者');
  LAY[ver].workers.forEach(([r, c], n) => cell(r, c, r, c + 3, ws[n] || '', { cls: 'fit' }));
  cell(7, 1, two ? 10 : 8, 4, '内容'); cell(7, 5, 8, 21, toHan(S(b.naiyo).trim()), { cls: 'wrap' });
  if (two) cell(9, 5, 10, 21, toHan(S(b.naiyo2).trim()), { cls: 'wrap' });
  cell(hd - (two ? 3 : 1), 1, hd, 4, '作業日');
  days.forEach((d, n) => {
    const r = hd - (two ? 3 : 1) + n * 2, o = { ui: true };
    cell(r, 5, r + 1, 9, fmtDate(d.date), { ...o, x: { t: 'date', iso: d.date } });
    cell(r, 10, r + 1, 11, '開始：', o); cell(r, 12, r + 1, 14, hkTime(d.start), { ...o, x: { t: 'time', min: toMin(d.start) } });
    cell(r, 15, r + 1, 16, '～', o);
    cell(r, 17, r + 1, 18, '終了：', o); cell(r, 19, r + 1, 21, hkTime(d.end), { ...o, x: { t: 'time', min: toMin(d.end) } });
    cell(r, 22, r + 1, 26, '作業時間', o); cell(r, 27, r + 1, 32, d.min == null ? '' : String(d.min), { ...o, x: { t: 'dur', min: d.min } }); cell(r, 33, r + 1, 34, '分', o);
  });
  cell(hd + 1, 1, hd + 2, 34, '詳　　　細');
  for (const row of L.rows) {
    if (row.kind === 'head') { cell(row.r, 2, row.r, 2, '■'); cell(row.r, 3, row.r, 34, row.text, { cls: 'l' }); }
    else if (row.kind === 'sub') cell(row.r, 3, row.r, 34, row.text, { cls: 'l' });
    else { if (row.kind === 'item') cell(row.r, 3, row.r, 3, '・'); cell(row.r, 4, row.r, 34, row.text, { cls: 'l' }); }
  }
  for (const p of L.photo?.list || []) {
    cell(p.row, p.col, p.row, p.col + 14, p.cap);
    cell(p.row + 1, p.col, p.row + Math.ceil((p.h + 6) / ROW_PX), p.col + 14, '', { cls: 'pc', photo: p }); // 写真がかかる行まで（6px 下げて置く）
  }

  // 外枠：上・左・右・下とも太い実線（原紙は、作業者欄の右端が点線・上の表の外枠が細い線）
  h(2, 1, 34, 'M'); h(bottom, 1, 34, 'M'); v(0, 3, bottom, 'M'); v(34, 3, bottom, 'M');
  // 内側の線は、原紙のまま
  h(4, 1, 21, 't'); h(3, 22, 26, 't'); h(6, 1, 21, 't');
  if (two) { h(5, 27, 34, 't'); h(6, 27, 34, 't'); for (const r of [7, 8, 9]) h(r, 27, 34, 'd'); h(8, 5, 21, 'd'); h(10, 1, 34, 't'); h(12, 5, 34, 'd'); h(14, 1, 34, 't'); }
  else { h(4, 27, 34, 't'); h(5, 27, 34, 't'); h(6, 27, 34, 'd'); h(7, 27, 34, 'd'); h(8, 1, 34, 't'); h(10, 1, 34, 't'); }
  v(4, 3, hd, 't'); v(21, 3, hd, 't'); v(26, 3, two ? 10 : 8, 't'); v(28, 3, two ? 5 : 4, 't'); v(30, two ? 7 : 6, two ? 10 : 8, 'd'); v(9, hd - (two ? 3 : 1), hd, 'd');
  h(hd + 2, 1, 34, 'W');
  for (let r = hd + 3; r < bottom; r++) h(r, 1, 34, 'h');
  const rowPx = r => (!two && r >= 3 && r <= 10 ? 26.8 : ROW_PX);               // 原紙の行の高さ：18pt（1回ver の 3〜10 行目は 20.1pt）
  return { ver, name: `${ver}回ver`, cls: `hk${ver}`, bottom, over: L.over, scale: scaleOf(rowPx, LAY[ver].bottom, bottom), layout: L, by, cells, ...linesOf(H, V), rowPx };
}

const linesOf = (H, V) => {
  const best = list => list.reduce((a, x) => (!a || RANK.indexOf(x.s) > RANK.indexOf(a) ? x.s : a), '');
  return { hline: (r, c) => best(H.filter(x => x.r === r && x.c1 <= c && c <= x.c2)), vline: (c, r) => best(V.filter(x => x.c === c && x.r1 <= r && r <= x.r2)) };
};
// 行が原紙より多いとき、1ページの高さに収めるための縮尺（原紙の高さ ÷ いまの高さ。収まっていれば 1）
const sumPx = (rowPx, n) => { let y = 0; for (let r = 1; r <= n; r++) y += rowPx(r); return y; };
const scaleOf = (rowPx, base, bottom) => (bottom > base ? +(sumPx(rowPx, base) / sumPx(rowPx, bottom)).toFixed(4) : 1);

// 別紙「部品使用明細」（使用部品が5明細以上のとき。無ければ null）。割り付けは、1ページ目と同じマス（34列）・同じ字・同じ外枠
const PARTS_COLS = [['№', 1, 2, ''], ['品名', 3, 11, 'name'], ['型式', 12, 19, 'kata'], ['メーカー', 20, 24, 'maker'], ['数量', 25, 27, 'qty'], ['備考', 28, 34, 'biko']];
const partCap = (c1, c2) => Math.floor(((c2 - c1 + 1) * COL_PX - 5) / 14.667) * 2;   // 欄に入る文字数（全角。11pt の字で2行）
const PARTS_PAGE = 34;                                                          // 1ページに入る明細の数（これを超えたら、縮めて1ページに収める）
export function hkPartsSheet(site, doc, rev) {
  const r0 = rev || doc.cur, b = r0?.body || {}, parts = hkParts(b);
  if (parts.length < HK_BESSHI_MIN) return null;
  const cells = [], H = [], V = [];
  const cell = (r1, c1, r2, c2, v = '', o = {}) => cells.push({ r1, c1, r2, c2, v: S(v), ...o });
  const h = (r, c1, c2, s) => H.push({ r, c1, c2, s }), v = (c, r1, r2, s) => V.push({ c, r1, r2, s });
  const k = hkKokyaku(b), days = hkDays(b), top = 6, bottom = top + parts.length;
  cell(1, 1, 2, 26, '部品使用明細', { cls: 'ttl' });
  cell(1, 27, 1, 29, '発行日'); cell(1, 30, 1, 34, fmtDate(b.hakko), { x: { t: 'date', iso: S(b.hakko) } });
  cell(2, 27, 2, 29, '管理No'); cell(2, 30, 2, 34, hkKanriNo(b.kanriNo));
  cell(3, 1, 3, 4, '顧客/担当者'); cell(3, 5, 3, 34, k.text, { cls: 'wrap' });
  cell(4, 1, 4, 4, '設備名称'); cell(4, 5, 4, 34, toHan(S(b.setsubi).trim()), { cls: 'wrap' });
  cell(5, 1, 5, 4, '内容'); cell(5, 5, 5, 21, [b.naiyo, days.length > 1 ? b.naiyo2 : ''].map(x => toHan(S(x).trim())).filter(Boolean).join('　／　'), { cls: 'wrap' });
  cell(5, 22, 5, 25, '作業日'); cell(5, 26, 5, 34, days.map(d => fmtDate(d.date)).filter(Boolean).join('、'), { cls: 'wrap' });
  for (const [label, c1, c2] of PARTS_COLS) cell(top, c1, top, c2, label);
  parts.forEach((p, n) => { for (const [, c1, c2, key] of PARTS_COLS) cell(top + 1 + n, c1, top + 1 + n, c2, key ? p[key] : String(n + 1), key ? { cls: key === 'qty' ? 'wrap' : 'wrap l' } : {}); });
  h(2, 1, 34, 'M'); h(bottom, 1, 34, 'M'); v(0, 3, bottom, 'M'); v(34, 3, bottom, 'M');   // 外枠は太い実線
  h(3, 1, 34, 't'); h(4, 1, 34, 't'); h(5, 1, 34, 'W'); h(top, 1, 34, 't');
  for (let r = top + 1; r < bottom; r++) h(r, 1, 34, 't');
  v(4, 3, 5, 't'); v(21, 5, 5, 't'); v(25, 5, 5, 't');
  for (const [, , c2] of PARTS_COLS.slice(0, -1)) v(c2, top, bottom, 't');
  const rowPx = r => (r <= 2 ? ROW_PX : r === top ? 26 : 36);                 // 顧客〜内容と明細の行は、2行に折り返せる高さ
  return { name: '部品使用明細', cls: 'hkp', bottom, over: Math.max(0, parts.length - PARTS_PAGE), scale: scaleOf(rowPx, top + PARTS_PAGE, bottom), cells, ...linesOf(H, V), rowPx };
}

// 原紙の 1px を、70% で刷ったときの長さ（mm）。k：行が多いときの縮尺
const mm = (px, k = 1) => +(px * 0.7 * k * 25.4 / 96).toFixed(3);

export const HOUKOKU_CSS = `
/* 作業報告書（統一フォーマット：原紙の 34 列を、70% の大きさで）。--hk：行が原紙より多いときに、1ページに収めるための縮尺 */
.rp .hk { --hk: 1; font-family: "ＭＳ ゴシック", "MS Gothic", "IPAGothic", "Osaka-Mono", "Noto Sans Mono CJK JP", monospace; font-size: calc(7.7pt * var(--hk)); line-height: 1.15; color: #000; }
.rp .hk table { width: calc(${mm(HK_COLS * COL_PX)}mm * var(--hk)); margin: 0 auto; table-layout: fixed; border-collapse: collapse; }
.rp .hk col { width: calc(${mm(COL_PX)}mm * var(--hk)); }
.rp .hk td { border: 0 solid #000; padding: 0 calc(.4mm * var(--hk)); font-size: calc(7.7pt * var(--hk)); font-weight: 400; color: #000; background: none; text-align: center; vertical-align: middle; white-space: nowrap; overflow: hidden; }
.rp .hk td.l { text-align: left; }
.rp .hk td.ttl { font-size: calc(15.4pt * var(--hk)); }
.rp .hk td.wrap { white-space: normal; }
.rp .hk td.wrap div { max-height: 2.3em; overflow: hidden; }
.rp .hkp td.wrap { overflow-wrap: anywhere; }
.rp .hk td.bb-M { border-bottom: 2px solid #000; }
.rp .hk td.bb-t { border-bottom: 1px solid #000; }
.rp .hk td.bb-d { border-bottom: 1px dotted #000; }
.rp .hk td.bb-h { border-bottom: 1px solid #8c8c8c; }
.rp .hk td.bb-W { border-bottom: 3px double #000; }
.rp .hk td.br-M { border-right: 2px solid #000; }
.rp .hk td.br-t { border-right: 1px solid #000; }
.rp .hk td.br-d { border-right: 1px dotted #000; }
.rp .hk td.bl-M { border-left: 2px solid #000; }
.rp .hk td.pc { vertical-align: top; padding: 0; }
.rp .hk td.pc img, .rp .hk td.pc .noimg { display: block; margin-left: auto; margin-right: auto; object-fit: cover; }
.rp .hk td.pc .noimg { display: flex; align-items: center; justify-content: center; color: #595959; font-size: calc(7pt * var(--hk)); white-space: normal; }
.rp .hk svg.seal { width: calc(9mm * var(--hk)); height: calc(9mm * var(--hk)); }
`;

// 帳票の1枚（表）。sh：hkSheet / hkPartsSheet の返す値。
// 列は、原紙の 34 列（27px ずつ）。写真があるときは、写真の左右の端にも境目を足す（写真の横まで詳細の線を引き、写真の下には線を引かない）
function gridHtml(sh, opt = {}) {
  const k = sh.scale || 1;
  const px = x => (x.photo ? [(x.c1 - 1) * COL_PX + x.photo.x, (x.c1 - 1) * COL_PX + x.photo.x + x.photo.w] : [(x.c1 - 1) * COL_PX, x.c2 * COL_PX]); // 欄の左右の端（px）
  const xs = [...new Set([...Array.from({ length: HK_COLS + 1 }, (_, n) => n * COL_PX), ...sh.cells.flatMap(px)])].sort((a, b) => a - b);
  const N = xs.length - 1, at = new Map(), used = new Set();                    // N：列の数。j 番目の列は xs[j]〜xs[j+1]
  for (const x of sh.cells) {
    const [a, b] = px(x), j1 = xs.indexOf(a), j2 = xs.indexOf(b) - 1;
    at.set(`${x.r1},${j1}`, { x, j1, j2 });
    for (let r = x.r1; r <= x.r2; r++) for (let j = j1; j <= j2; j++) used.add(`${r},${j}`);
  }
  const colOf = j => Math.floor(xs[j] / COL_PX) + 1;                            // その列がある、原紙の列
  const right = (j, r) => (xs[j + 1] % COL_PX ? '' : sh.vline(xs[j + 1] / COL_PX, r)); // 列の右の線（原紙の列の境目にだけある）
  const bc = (side, s) => (s ? `${side}-${s}` : '');
  const td = (x, j1, j2) => {
    const cls = [x.cls, bc('bb', sh.hline(x.r2, colOf(j1))), bc('br', right(j2, x.r1)), j1 === 0 ? bc('bl', sh.vline(0, x.r1)) : ''].filter(Boolean).join(' ');
    let inner = /\bwrap\b/.test(x.cls || '') ? `<div>${esc(x.v)}</div>` : esc(x.v);
    if (x.seal != null) inner = sealSvg(x.seal);
    if (x.photo) {
      const p = x.photo, url = opt.photos?.[p.id], box = `width:${mm(p.w, k)}mm;height:${mm(p.h, k)}mm;margin-top:${mm(6, k)}mm`;
      inner = url ? `<img src="${esc(url)}" alt="" style="${box}">` : `<div class="noimg" style="${box}">（写真のファイルが見つかりません）</div>`;
    }
    return `<td${cls ? ` class="${cls}"` : ''}${x.r2 > x.r1 ? ` rowspan="${x.r2 - x.r1 + 1}"` : ''}${j2 > j1 ? ` colspan="${j2 - j1 + 1}"` : ''}>${inner}</td>`;
  };
  let rows = '';
  for (let r = 1; r <= sh.bottom; r++) {
    let tds = '';
    for (let j = 0; j < N;) {
      const c = at.get(`${r},${j}`);
      if (c) { tds += td(c.x, c.j1, c.j2); j = c.j2 + 1; continue; }
      if (used.has(`${r},${j}`)) { j++; continue; }                             // 上の行から続く欄
      let e = j;                                                                // 空きの欄：線の切れ目まで、まとめて1つにする
      while (e < N - 1 && !used.has(`${r},${e + 1}`) && !right(e, r) && sh.hline(r, colOf(e + 1)) === sh.hline(r, colOf(j))) e++;
      tds += td({ r1: r, r2: r, v: '' }, j, e);
      j = e + 1;
    }
    rows += `<tr style="height:${mm(sh.rowPx(r), k)}mm">${tds}</tr>`;
  }
  const cols = Array.from({ length: N }, (_, j) => (xs[j + 1] - xs[j] === COL_PX ? '<col>' : `<col style="width:${mm(xs[j + 1] - xs[j], k)}mm">`)).join('');
  return `<div class="hk ${sh.cls}"${k < 1 ? ` style="--hk:${k}"` : ''}><table><colgroup>${cols}</colgroup>${rows}</table></div>`;
}

// 印刷・PDF 用の帳票。opt.photos：{ 写真の id: 画像の URL（data URL）}
// 1ページ目が作業報告書。使用部品が5明細以上なら、2ページ目に別紙「部品使用明細」（.sheet ごとにページが分かれる）
export function houkokuHtml(site, doc, rev, opt = {}) {
  const sheets = [hkSheet(site, doc, rev), hkPartsSheet(site, doc, rev)].filter(Boolean);
  return keepWhole(`<div class="rp" lang="ja">${sheets.map(sh => `<div class="sheet">${gridHtml(sh, opt)}</div>`).join('')}</div>`);
}
