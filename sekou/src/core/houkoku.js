// 作業報告書（工事・部品交換）：社内の統一フォーマット（原紙の「1回ver」「2回ver」）と同じ割り付けで、A4 縦に出す。
// 1ページに入るときは1ページ。入りきらないときは、縮めずに、項目（■見出しのまとまり）の区切りで2ページ目を作る。写真が入らないときは、写真をまとめて次のページへ（2026年12月26日の指示）。
// 作り方は、社内の「作業報告書ルール（v2・2026年12月26日）」に合わせている。
//   ・題名は「作業報告書」。様式は2つ（2026年12月30日の指示で「工事」を足した。hkForm）
//       工事：作業日は期間（開始日～終了日）だけ。時刻・作業時間は出さない。左上に管理No の枠、作業者は6名まで（2026年12月30日の見本）
//       部品交換・調整：原紙のまま、時刻と作業時間を出す。作業日が1日なら 1回ver、2日なら 2回ver
//   ・詳細は「■ 作業内容 → ■ 作業結果 → ■ 備考 → ■ 使用部品」の順（記入が無い見出しは作らない）。
//     B列「■」＋C列 見出し／C列「・」＋D列 本文。見出しの間は1行空ける。続きの行に「・」は付けない
//   ・1行は全角45文字まで（長い文は、句読点などの切れ目で次の行へ送る）。英数字は半角
//   ・外枠（3行目〜最終行）は、上・左・右・下とも太い実線。内側の線（作業者欄の点線など）は原紙のまま
//   ・写真は、詳細の下に2枚1組（8枚まで）。見出しの下に細い線の枠を置き、その中に入れる（大きさは全部同じ）。枚数が奇数なら、空いた枠に斜線を引く。最後の枠の下に1行あける
//   ・使用部品は1つでも、最後のページの下に表「部品使用明細」（区分・名称・型式・メーカー・数量・備考）を付ける（2026年12月30日の見本。それまでは別紙）
//   ・2ページ目から：上に題・発行日・管理No、その下に「詳細」。写真・写真の下の文・部品使用明細が続く。押印欄・顧客などは1ページ目だけ（同上）
//   ・ページの下に、ページの番号と会社名
//   ・印刷は A4 縦・70%。原紙のマス（列 27px・行 24px）を、そのまま 0.7 倍して出す
// ここは画面を使わない（割り付け・帳票の HTML）。Excel は houkoku_xlsx.js
import { esc, fmtDate, toMin } from './util.js';
import { sealSvg } from './seal.js';
import { authorOf } from './stamps.js';
import { keepWhole, termSpans } from './nobreak.js';

export const HK_COLS = 34, COL_PX = 27, ROW_PX = 24;
export const HK_PHOTO_MAX = 8;
const PART_ROWS = 6, PART_ZOOM = 0.7;                                           // 部品使用明細：欄の字は 0.7 倍まで縮める。それでも入らなければ、折り返して行を増やす（6行まで）
export const HK_SHIME = '試運転にて正常動作を確認した為、作業完了としております。';
// 原紙の行：top〜bottom が詳細、photo が写真の始まり（文が短いとき）、workers が作業者の欄（行・列）
const LAY = {
  kouji: { top: 13, bottom: 58, photo: 31, workers: [6, 7, 8, 9, 10].flatMap(r => [[r, 27], [r, 31]]) },
  1: { top: 13, bottom: 58, photo: 31, workers: [[6, 27], [6, 31], [7, 27], [7, 31], [8, 27], [8, 31]] },
  2: { top: 17, bottom: 59, photo: 33, workers: [[7, 27], [7, 31], [8, 27], [8, 31], [9, 27], [9, 31], [10, 27], [10, 31]] }
};
const CONT = { top: 6, bottom: 58 };                                             // 2ページ目から：6〜58 行（1・2 行目は題、3・4 行目は「詳細」、5 行目は空ける）
const NOTE = '（次ページへ続く）';
// 写真の枠：左は C〜O 列、右は T〜AF 列（13 列ずつ）。高さは 15 行まで。8 行（写真の高さ 34mm）より小さくなるなら、次のページへ送る
const BOX = { cols: 13, at: [3, 20], max: 15, min: 8 }, BOX_W = BOX.cols * COL_PX - 6;
export const BOX_PX = BOX.cols * COL_PX;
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
// 折り返さない欄（作業者・写真の説明。cls: 'fit'）：長い文は、字を小さくして収める（Excel の「縮小して全体を表示」と同じ）。
//   fitZoom：字の大きさの割合。FIT_MIN より小さくはしない　fitMax：FIT_MIN まで縮めたときに入る、全角の文字数。cols：欄の列の数
const FIT_MIN = 0.55, ZEN_PX = 11 * 96 / 72;                                     // 原紙の字は 11pt
export const zenRoom = cols => (cols * COL_PX - 8) / ZEN_PX;
const fitMax = cols => Math.floor(zenRoom(cols) / FIT_MIN);
const fitZoom = (text, cols) => Math.max(FIT_MIN, Math.min(1, Math.floor(zenRoom(cols) / (zenWidth(text) || 1) * 100) / 100));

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
    // 日付・期間・時刻の途中では切らない（まとまりごと次の行へ）
    const day = termSpans(rest.join(''), t => zenWidth(t) <= max).find(([a, b]) => a < cut && cut < b);
    if (day?.[0] > 0) { cut = day[0]; while (cut > 1 && NO_TAIL.includes(rest[cut - 1])) cut--; }
    out.push(rest.slice(0, cut).join('').replace(/[ 　]+$/, ''));
    rest = [...rest.slice(cut).join('').replace(/^[ 　]+/, '')];
  }
  return out;
}

// 様式：'kouji'（工事。期間だけ）／'jikan'（部品交換・調整。時刻と作業時間を出す）。印の無い前の資料は、時刻か2日目が入っていれば、前の形のまま出す
export const HK_FORMS = [['kouji', '工事（期間だけ。時刻は出さない）'], ['jikan', '部品交換・調整（開始・終了の時刻と、作業時間を出す）']];
export const hkForm = b => (['kouji', 'jikan'].includes(b?.yoshiki) ? b.yoshiki : ['start1', 'end1', 'date2', 'start2', 'end2'].some(k => S(b?.[k]).trim()) ? 'jikan' : 'kouji');
// 様式を切り替える。前に入れた時刻・2日目は消さない（戻せば、また出る）。工事にするとき、終了日が空なら、2日目か開始日を入れる
export function hkSetForm(b, form) {
  b.yoshiki = form;
  if (form === 'kouji' && !S(b.dateTo).trim()) b.dateTo = S(b.date2).trim() || S(b.date1).trim();
  return b;
}
const layKey = b => (hkForm(b) === 'kouji' ? 'kouji' : hkDays(b).length >= 2 ? 2 : 1);
// 作業日の文：工事は「開始日～終了日」（同じ日なら1つ）、部品交換・調整は「、」で並べる
export function hkSpan(b) {
  const d = hkDays(b);
  return hkForm(b) === 'kouji' ? [...new Set([d[0].date, d[0].end].map(x => fmtDate(x)).filter(Boolean))].join('～') : d.map(x => fmtDate(x.date)).filter(Boolean).join('、');
}
// 作業日（1日か2日。工事は、期間を1つ：date〜end）。min：作業時間（分。開始・終了から計算。どちらかが無ければ null）
export function hkDays(b) {
  if (hkForm(b) === 'kouji') return [{ date: S(b?.date1), end: S(b?.dateTo), min: null }];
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

export const hkNames = v => S(v).split(/[\r\n、,，]+/).map(x => x.trim()).filter(Boolean);
// 作業者：欄の数（工事 10・1回ver 6・2回ver 8）を超えたら、最後を「他○名」にする
export function hkWorkers(b, ver = 1) {
  const cap = LAY[ver].workers.length, w = hkNames(b?.sagyosha);
  return w.length > cap ? [...w.slice(0, cap - 1), `他${w.length - (cap - 1)}名`] : w;
}

// 顧客/担当者：「御中」「様」は自動で付ける（入力に付いていても二重にしない）
export function hkKokyaku(b) {
  const name = S(b?.kokyaku).trim().replace(/[\s　]*御中$/, ''), tanto = S(b?.tanto).trim().replace(/[\s　]*様$/, '');
  return { name, tanto, text: !name ? '' : tanto ? `${name}　御中／${tanto}　様` : `${name} 御中` };
}
// 帳票の欄の文字：1行に入らないときは、「／」で行を分ける（「様」だけが次の行に落ちないように）。max：欄の1行に入る全角の数
export function kokyakuCell(k, max) {
  const two = k.text.replace('　御中／', '　御中／\n');
  return zenWidth(k.text) > max && two.split('\n').every(t => zenWidth(t) <= max) ? two : k.text;
}

// 文の欄（1行に1つ）→ [{ sub, lines }]。頭の「・」は取る（帳票で付け直す）。字下げした行は、前の行の続き。「◎」「《」で始まる行は、号機などの見出し。「→」「※」で始まる行には「・」を付けない（plain）
function itemsOf(text) {
  const items = [];
  for (const raw of S(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const t = toHan(raw.trim().replace(/^[・･]\s*/, ''));
    if (!t) continue;
    if (/^[ 　\t]/.test(raw) && items.length && !items.at(-1).sub) { items.at(-1).lines.push(...wrapZen(t)); continue; }
    items.push({ sub: /^[◎《]/.test(t), ...(/^[→※]/.test(t) ? { plain: true } : {}), lines: wrapZen(t) });
  }
  return items;
}

// 使用部品（記入のある行だけ。英数字は半角）
const PART_KEYS = ['kubun', 'name', 'kata', 'maker', 'qty', 'biko'];
export function hkParts(b) {
  return (Array.isArray(b?.buhin) ? b.buhin : []).filter(p => p && PART_KEYS.some(k => k !== 'kubun' && S(p[k]).trim())).map(p => Object.fromEntries(PART_KEYS.map(k => [k, toHan(S(p[k]).trim())])));
}

const partsRef = (n, where = '下部') => `部品の種類・型式は、${where}の「部品使用明細」をご確認ください。（計${n}明細）`;
// 詳細の見出しと文。順番は決まり：作業内容 → 作業結果 → 備考 → 使用部品（記入が無い見出しは作らない）
export function hkSections(b) {
  const secs = [], add = (title, items) => { if (items.length) secs.push({ title, items }); };
  add('作業内容', itemsOf(b?.sagyo));
  const kekka = itemsOf(b?.kekka);
  if (b?.shiunten === 'した' && !S(b?.kekka).includes('試運転にて正常動作を確認')) kekka.push({ sub: false, lines: [HK_SHIME] }); // 試運転をしたときだけ、この文で締める
  add('作業結果', kekka);
  add('備考', itemsOf(b?.biko));
  const n = hkParts(b).length;                                                 // 使用部品は、1明細でも、ページの下の表「部品使用明細」にする（2026年12月30日の指示）
  add('使用部品', n ? [{ sub: false, lines: [partsRef(n)] }] : []);
  return secs;
}

const ratioOf = p => (+p.w > 0 && +p.h > 0 ? p.w / p.h : 4 / 3);

// 写真の下の文（撤去品の扱いなど）。1行に1つ。頭に「※」を付ける
const shitaLines = b => S(b?.shita).split(/\r?\n/).map(x => toHan(x.trim())).filter(Boolean).flatMap(x => wrapZen(/^[※→・（(■◎]/.test(x) ? x : `※ ${x}`));

// 割り付け：詳細の文を行に置き、その下に、写真 → 写真の下の文 → 部品使用明細 を置く。1ページに入りきらないときは、次のページへ続ける。
//   pages：[{ n（ページ）, top〜bottom（詳細の行）}]。1ページ目は 工事・1回ver 13〜58・2回ver 17〜59、2ページ目からは 6〜58
//   rows：[{ p（ページ。0 から）, r（行）, kind：head 見出し／sub 号機などの見出し／item 文の1行目／cont 続きの行／note「次ページへ続く」, text }]
//   photo：{ rows（枠の行数）, same（同じ縦横比にそろえたか）, base（そろえた縦横比）, cropped（端を切ったか）,
//            list：[{ id, cap, p（ページ）, row（見出しの行。枠はその下）, col（枠の左端の列）, w, h（px）}]。奇数枚のときは、最後に空の枠 { id: '' } }
//   parts：[{ p, row（題の行）, items（rows：その明細の行数）, more（2つに分けた続き）}]
//   warns：確かめること　notes：知らせ（ページを分けた、など）
// 文の区切り方（2026年12月26日の指示）：ページは、項目（■見出しのまとまり）の区切りで替える。
//   ・次の項目が、ページの残りに入りきらない → 項目の手前で区切る（項目の途中では分けない）
//   ・1つの項目が1ページより長いときだけ、項目の途中で分ける。「◎ 2号機」のような区分があれば区分の手前、無ければ文と文の間。次のページは「見出し（続き）」から
//   ・2行以上の文は、途中で分けない（1ページより長い文だけ、行で分ける）。区分の見出しを、ページの最後に残さない
// 写真（2026年12月30日の見本）：2枚1組のまま、入る所まで置いて、残りは次のページへ。大きさは全部同じで、ページの数が増えない範囲で、できるだけ大きく
export function hkLayout(b, photos = b?.photos) {
  const key = layKey(b), ver = key === 2 ? 2 : 1, lay = LAY[key], rows = [], warns = [], notes = [];
  const pages = [{ n: 1, top: lay.top, bottom: lay.bottom }];
  const secs = hkSections(b), size = sec => 1 + sec.items.reduce((n, it) => n + it.lines.length, 0);
  const ph = (Array.isArray(photos) ? photos : []).filter(p => p && p.id).slice(0, HK_PHOTO_MAX);
  let p = 0, r = lay.top;
  const one = lay.top + secs.reduce((n, sec) => n + size(sec) + 1, 0) - 2 <= lay.bottom;   // 文が、1ページ目に全部入るか
  const limit = () => pages[p].bottom - (one ? 0 : 1);                           // 分けるときは、ページの最後の行を「次ページへ続く」のために空けておく
  const next = () => {
    rows.push({ p, r: pages[p].bottom, kind: 'note', text: NOTE });
    pages.push({ n: pages.length + 1, ...CONT });
    p++; r = CONT.top;
  };
  const fresh = CONT.bottom - 1 - CONT.top;                                      // 新しいページに、見出しの下へ置ける行数
  const len = its => its.reduce((n, it) => n + it.lines.length, 0);
  for (const sec of secs) {
    // 区分：「◎」の見出しと、その下の文。「◎」より前の文・「◎」の無い項目では、文1つずつ
    const groups = [];
    for (const it of sec.items) { if (it.sub || !groups.length || !groups.at(-1)[0].sub) groups.push([it]); else groups.at(-1).push(it); }
    if (r + size(sec) - 1 > limit() && r > pages[p].top) {
      const g0 = len(groups[0]) <= fresh ? len(groups[0]) : groups[0][0].lines.length + (groups[0][0].sub && groups[0][1] ? groups[0][1].lines.length : 0);
      if (size(sec) - 1 <= fresh || r + g0 > limit()) next();                    // 項目の手前で区切る（1ページより長い項目は、見出しと最初の区分・文が入るなら、ここから始める）
    }
    const head = more => rows.push({ p, r: r++, kind: 'head', text: more ? `${sec.title}（続き）` : sec.title });
    const top = () => rows.at(-1).kind === 'head' && rows.at(-1).p === p;        // 見出しのすぐ下
    head(false);
    for (const g of groups) {
      if (r + len(g) - 1 > limit() && !top() && len(g) <= fresh) { next(); head(true); }   // 区分の手前で区切る
      g.forEach((it, k) => {
        const need = it.lines.length + (it.sub && g[k + 1] ? g[k + 1].lines.length : 0);   // 区分の見出しは、次の文と離さない
        if (r + need - 1 > limit() && !top() && need <= fresh) { next(); head(true); }
        it.lines.forEach((line, n) => {
          if (r > limit()) { next(); head(true); }                               // 1ページより長い文：行で分ける
          rows.push({ p, r: r++, kind: it.sub ? 'sub' : n || it.plain ? 'cont' : 'item', text: line });
        });
      });
    }
    r++;                                                                       // 見出しの間は1行空ける
  }
  // ここから下（写真・写真の下の文・部品使用明細）は、枠の行数と始まりの行を変えて試し、ページの数がいちばん少なく、写真がいちばん大きいものにする
  const table = partTable(b), under = shitaLines(b), pairs = Math.ceil(ph.length / 2), p0 = p, r0 = r;
  const rs = ph.map(ratioOf).sort((x, y) => x - y), base = rs[Math.floor(rs.length / 2)];
  const same = rs.every(x => Math.min(x, base) / Math.max(x, base) >= 0.88);     // 近い縦横比なら、端を少し切ってそろえる（引き伸ばさない）
  const full = Math.min(BOX.max * ROW_PX - 6, ...(same ? [base] : rs).filter(Boolean).map(x => BOX_W / x));   // 枠の幅いっぱいに置いたときの高さ
  const bottomOf = q => (pages[q] || CONT).bottom;
  const place = (box, from) => {
    let q = p0, y = from;
    const at = [], foot = [], tables = [];
    const turn = () => { q++; y = CONT.top; };
    for (let k = 0; k < pairs; k++) { if (y + box > bottomOf(q) - 1) turn(); at.push({ p: q, row: y }); y += box + 2; }   // 見出し1行＋枠。枠の下は1行あける
    for (const text of under) { if (y > bottomOf(q)) turn(); foot.push({ p: q, r: y++, kind: 'sub', text }); }
    if (under.length) y++;
    if (table.length) {
      const all = rowsOf(table), cap = CONT.bottom - CONT.top - 1;
      if (y + all + 1 <= bottomOf(q)) tables.push({ p: q, row: bottomOf(q) - all - 1, items: table });   // ページのいちばん下に付ける
      else for (let n = 0; n < table.length;) {
        let e = n + 1;
        while (e < table.length && rowsOf(table.slice(n, e + 1)) <= cap) e++;
        turn(); tables.push({ p: q, row: CONT.top, items: table.slice(n, e), more: n > 0 }); n = e;
      }
    }
    return { box, at, foot, tables, last: q };
  };
  const most = Math.ceil((full + 6) / ROW_PX);                                   // 枠の幅いっぱいに置いたときの行数（とても横長の写真では、最小の行数より少ない）
  let best = null;
  for (let box = most; box >= Math.min(most, BOX.min); box--) {
    for (const from of p0 ? [r0] : [Math.max(lay.photo, r0), r0]) { const t = place(box, from); if (!best || t.last < best.last) best = t; }
  }
  while (pages.length <= best.last) pages.push({ n: pages.length + 1, ...CONT });
  rows.push(...best.foot);
  if (table.length) { const ref = rows.find(x => x.text === partsRef(table.length)), t = best.tables[0]; if (ref && t.p !== ref.p) ref.text = partsRef(table.length, `${t.p + 1}ページ目`); }
  let photo = null;
  if (pairs) {
    const hRaw = Math.min(best.box * ROW_PX - 6, full);
    const list = ph.map((q, i) => {
      const x = same ? base : ratioOf(q), cap = toHan(S(q.cap).trim()), no = `状況写真${MARU[i]}`;
      return { id: q.id, cap: key === 'kouji' ? cap || no : no + (cap ? `　${cap}` : ''), ...best.at[Math.floor(i / 2)], col: BOX.at[i % 2], w: Math.min(BOX_W, Math.floor(hRaw * x + 1e-6)), h: Math.floor(hRaw) };
    });
    if (ph.length % 2) list.push({ id: '', cap: '', ...best.at.at(-1), col: BOX.at[1], w: 0, h: 0 });
    const cropped = same && rs[0] / rs.at(-1) < 0.99;
    if (cropped) warns.push('写真の縦横比が少し違うため、端を少し切って、同じ大きさにそろえました。大事な部分が切れていないか、帳票で確かめてください。');
    if (!same) warns.push('写真の縦横比が大きく違うため、同じ大きさにそろえていません（高さだけそろえています）。そろえるときは、向き・形の近い写真に替えてください。');
    photo = { rows: best.box, same, base, cropped, list };
  }
  if (pages.length > 1) notes.push(`1ページに入りきらないため、${pages.length}ページに分けて出します（文は、項目〔■の見出しのまとまり〕の区切りで、写真は2枚1組の区切りで替えます。2ページ目からは、上に題・発行日・管理Noだけが付きます。1ページにするときは、文を短くするか、写真を減らします）。`);
  return { ver, form: hkForm(b), top: lay.top, bottom: lay.bottom, rows, photo, parts: best.tables, warns, notes, pages };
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
  const days = hkDays(b), key = layKey(b), kouji = key === 'kouji', ver = key === 2 ? 2 : 1, k = hkKokyaku(b);
  const lack = [['顧客', k.name], ['設備名称', S(b?.setsubi).trim()], ['内容', S(b?.naiyo).trim()], ['作業日', isYmd(b?.date1) ? '1' : ''], ['作業内容', S(b?.sagyo).trim()]].filter(([, v]) => !v).map(([n]) => n);
  if (lack.length) add('err', `まだ入っていない項目：${lack.join('・')}`);
  if (/御中[\s　]*$/.test(S(b?.kokyaku)) || /様[\s　]*$/.test(S(b?.tanto))) add('info', '「御中」は、自動で付きます（「様」も同じ）。入力には付けなくてかまいません。');
  const last = days.flatMap(d => (kouji ? [d.date, d.end] : [d.date])).filter(isYmd).sort().at(-1);
  if (isYmd(b?.hakko) && last && b.hakko < last) add('warn', `発行日が、作業日より前になっています（発行日 ${fmtDate(b.hakko)}／作業日 ${fmtDate(last)}）。発行日は、作成した日にします。`);
  if (!isYmd(b?.hakko)) add('warn', `発行日が空欄です（作成した日を入れます）。`);
  if (kouji) {
    if (!isYmd(b?.dateTo)) add('warn', '終了日が空欄です（1日で終わった工事は、開始日と同じ日を入れます）。');
    else if (isYmd(b?.date1) && b.dateTo < b.date1) add('warn', `終了日が、開始日より前になっています（開始 ${fmtDate(b.date1)}／終了 ${fmtDate(b.dateTo)}）。`);
    if (['start1', 'end1', 'start2', 'end2'].some(x => S(b?.[x]).trim())) add('info', '前に入れた開始・終了の時刻は、この様式では出ません（値は残っています。出すときは、様式を「部品交換・調整」にします）。');
    if (S(b?.basho).trim() && /(工場|センター|事業所|営業所|支店|倉庫)$/.test(k.name)) add('warn', '顧客は会社名だけにします（工場・センターの名前は、設備名称の上の段に入れます）。');
    if (/[\s　（(]/.test(k.tanto)) add('info', '担当者は姓だけにします（部署・名は入れません）。');
    if (S(b?.sagyo).split('\n').some(x => /[（(]\s*(完了|\d{1,3}\s*[%％])\s*[）)]\s*$/.test(x))) add('info', '作業内容に「（完了）」「（90%）」などの進み具合が付いています。作業内容には、作業だけを書きます（進み具合は、工程表・日報の進捗の欄にあります）。');
    if (/[＋+]/.test(S(b?.naiyo))) add('info', '内容は、工事の名前だけにします（「＋…」の細かい作業は、作業内容に書きます）。');
  } else days.forEach((d, n) => { if (d.min == null) add('warn', `${days.length > 1 ? `${n + 1}日目の` : ''}作業時間が空欄です（開始・終了を入れると、分で計算します）。`); });
  const no = hkKanriNo(b?.kanriNo);
  if (!no) add('info', '管理No が空欄です（分からないときは、空欄のまま出します）。');
  else if (!/^[A-Z]\d{2}-\d+$/.test(no)) add('warn', `管理No「${no}」は、「E26-001」の形になっているか確かめてください。`);
  const w = hkNames(b?.sagyosha), cap = LAY[key].workers.length;
  if (w.length > cap) add('info', `作業者が ${w.length} 名です。欄は ${cap} 名までなので、${cap} つめを「他${w.length - (cap - 1)}名」にして出します。`);
  for (const n of hkWorkers(b, key)) if (zenWidth(n) > fitMax(4)) add('warn', `作業者「${n}」は、字を小さくしても欄からはみ出します（全角${fitMax(4)}文字まで）。`);
  for (const [label, v, max] of [['顧客/担当者', k.text, 60], ...(S(b?.basho).trim() ? [['設備名称（上の段）', b.basho, 30], ['設備名称（下の段）', b?.setsubi, 30]] : [['設備名称', b?.setsubi, 60]]), ['内容', b?.naiyo, 60], ...(ver === 2 ? [['内容（2日目）', b?.naiyo2, 60]] : [])]) if (zenWidth(S(v)) > max) add('warn', `${label}が長く、欄からはみ出すおそれがあります（全角${max}文字まで）。`);
  if (!S(by).trim()) add('warn', '作成者が入っていません（「項目」の「作成・改訂した人」か、現場情報の「当社担当（作成者）」に入れると、作成欄に印が入ります）。');
  const text = [b?.naiyo, b?.naiyo2, b?.sagyo, b?.kekka, b?.biko, ...(Array.isArray(b?.photos) ? b.photos.map(p => p?.cap) : [])].map(S).join('\n');
  const typo = TYPOS.filter(([x]) => text.includes(x));
  if (typo.length) add('warn', `誤字のおそれ：${typo.map(([x, y]) => `「${x}」→「${y}」`).join('、')}`);
  const word = WORDS.filter(([x]) => (x instanceof RegExp ? x.test(text) : text.includes(x)));
  if (word.length) add('warn', `言い回し・用語：${word.map(([x, y]) => `「${x instanceof RegExp ? x.source.replace(/\(.*$/, '') : x}」は ${y}`).join('、')} にそろえます。`);
  const tr = TROUBLE.filter(x => text.includes(x));
  if (tr.length) add('warn', `「${tr.join('」「')}」は、トラブル報告書の見出しです。作業報告書では使いません（何を交換・施工し、どうなったかを書きます）。`);
  const L = hkLayout(b);
  for (const x of L.warns) add('warn', x);
  for (const x of L.notes) add('info', x);
  if (L.parts.length) {
    add('info', `使用部品が ${hkParts(b).length} 明細あります。詳細には並べず、${L.parts[0].p + 1}ページ目${L.pages[L.parts[0].p].bottom === L.parts[0].row + rowsOf(L.parts[0].items) + 1 ? 'の下' : ''}に表「部品使用明細」を付けます。`);
    for (const x of partWarns(b)) add('warn', x);
  }
  const caps = (Array.isArray(b?.photos) ? b.photos : []).filter(p => p && p.id).slice(0, HK_PHOTO_MAX);
  if (caps.some(p => !S(p.cap).trim())) add('warn', '説明の入っていない写真があります（「作業前」「新旧部品」「作業後」のように入れます）。');
  caps.forEach((p, n) => { const max = fitMax(BOX.cols) - (kouji ? 0 : 6); if (zenWidth(toHan(S(p.cap).trim())) > max) add('warn', `写真${n + 1} の説明が長く、字を小さくしても欄に入りきりません（全角${max}文字まで）。`); });   // 6：「状況写真①　」
  return out;
}

// ── 帳票のもと（HTML と Excel で同じものを使う）──
// cells：[{ r1, c1, r2, c2, v（文字）, cls（ttl 題／l 左寄せの文／wrap 折り返す欄／fit 字を小さくして収める欄）, x（Excel に入れる値の種類）, seal（作成者）, photo（写真の枠。id が空なら、斜線）, ui（原紙で MS UI Gothic の欄）}]
// hline(r, c)：r 行目の下の線（M 太い実線／t 細い実線／d 点線／h ごく細い線／W 二重線。無ければ ''。r＝0 は上端）　vline(c, r)：c 列目の右の線（c＝0 は左端）
const RANK = 'hdtWM';
export const maker = () => {
  const cells = [], H = [], V = [];
  return { cells, H, V, cell: (r1, c1, r2, c2, v = '', o = {}) => cells.push({ r1, c1, r2, c2, v: S(v), ...o }), h: (r, c1, c2, s) => H.push({ r, c1, c2, s }), v: (c, r1, r2, s) => V.push({ c, r1, r2, s }) };
};
// 詳細の文・「次ページへ続く」・写真の枠・部品使用明細と、外枠・行の線を、欄にする（1ページ目も、2ページ目からも同じ）。from：詳細の最初の行
function detail(K, L, pi, from) {
  const { cell, h, v } = K, bottom = L.pages[pi].bottom, line = L.form === 'kouji' ? 't' : 'h', tables = L.parts.filter(x => x.p === pi);
  h(2, 1, 34, 'M'); h(bottom, 1, 34, 'M'); v(0, 3, bottom, 'M'); v(34, 3, bottom, 'M');   // 外枠：上・左・右・下とも太い実線
  for (let r = from; r < bottom; r++) if (!tables.some(t => r >= t.row && r <= t.row + rowsOf(t.items) + 1)) h(r, 1, 34, line);
  for (const row of L.rows.filter(x => x.p === pi)) {
    if (row.kind === 'head') { cell(row.r, 2, row.r, 2, '■'); cell(row.r, 3, row.r, 34, row.text, { cls: 'l' }); }
    else if (row.kind === 'sub') cell(row.r, 3, row.r, 34, row.text, { cls: 'l' });
    else if (row.kind === 'note') cell(row.r, 2, row.r, 33, row.text, { cls: 'r' });
    else { if (row.kind === 'item') cell(row.r, 3, row.r, 3, '・'); cell(row.r, 4, row.r, 34, row.text, { cls: 'l' }); }
  }
  const photos = (L.photo?.list || []).filter(x => x.p === pi).map(x => ({ ...x, rows: L.photo.rows }));
  for (const p of photos) {
    const c2 = p.col + BOX.cols - 1, r1 = p.row + 1, r2 = p.row + p.rows;
    cell(p.row, p.col, p.row, c2, p.cap, { cls: 'fit' });
    cell(r1, p.col, r2, c2, '', { cls: 'pc', photo: p });
    h(p.row, p.col, c2, 't'); h(r2, p.col, c2, 't'); v(p.col - 1, r1, r2, 't'); v(c2, r1, r2, 't');
  }
  for (const t of tables) partsTable(K, t);
  return photos.filter(p => p.id);
}

// 表「部品使用明細」：題 → 見出し（種別・メーカー・数量・備考）→ 明細。区分が同じ行は、左の欄を1つにまとめる（区分の空欄は、上の行と同じ）。区分を1つも書いていなければ、区分の欄を作らない
const partCols = kubun => [['名称', kubun ? 4 : 1, 10, 'name'], ['型式', 11, 20, 'kata'], ['メーカー', 21, 24, 'maker'], ['数量', 25, 27, 'qty'], ['備考', 28, 34, 'biko']];
const kubunOf = list => list.some(p => p.kubun);
// 欄の行数：0.7 倍までの字で1行に入れば 1。入らなければ、もとの大きさの字で折り返した行の数
const cellLines = (text, cols) => (zenWidth(text) * PART_ZOOM <= zenRoom(cols) ? 1 : wrapZen(text, Math.floor(zenRoom(cols))).length);
const partLines = (p, cols) => Math.max(...cols.map(([, c1, c2, k]) => cellLines(p[k], c2 - c1 + 1)));
// 表に並べる明細（区分の空欄は、上の行と同じ。rows：その明細の行数）と、欄に入りきらないものの知らせ
export function partTable(b) {
  let last = '';
  const parts = hkParts(b), cols = partCols(kubunOf(parts));
  return parts.map(x => ({ ...x, kubun: last = x.kubun || last, rows: Math.min(PART_ROWS, partLines(x, cols)) }));
}
export function partWarns(b) {
  const parts = hkParts(b), cols = partCols(kubunOf(parts));
  return parts.flatMap((part, n) => cols.filter(([, c1, c2, key]) => cellLines(part[key], c2 - c1 + 1) > PART_ROWS).map(([label, c1, c2]) => `部品使用明細の ${n + 1} 行目の「${label}」が長く、折り返しても欄に入りきりません（${PART_ROWS}行、全角${Math.floor(zenRoom(c2 - c1 + 1)) * PART_ROWS}文字くらいまで）。`));
}
export const rowsOf = items => items.reduce((n, p) => n + p.rows, 0);
export function partsTable({ cell, h, v }, { row, items, more, title = '部品使用明細' }) {
  const top = row + 2, last = row + 1 + rowsOf(items), kubun = kubunOf(items);
  cell(row, 1, row, 34, `${title}${more ? '（続き）' : ''}`);
  for (const [t, c1, c2] of [['種別', 1, 20], ['メーカー', 21, 24], ['数量', 25, 27], ['備考', 28, 34]]) cell(row + 1, c1, row + 1, c2, t);
  h(row - 1, 1, 34, 'M'); h(row, 1, 34, 't'); h(row + 1, 1, 34, 'W');
  const at = items.map((_, n) => top + rowsOf(items.slice(0, n)));               // 明細の始まりの行
  items.forEach((p, n) => { const e = at[n] + p.rows - 1; for (const [, c1, c2, k] of partCols(kubun)) cell(at[n], c1, e, c2, p[k], { cls: cellLines(p[k], c2 - c1 + 1) > 1 ? 'wrap' : 'fit' }); h(e, kubun ? 4 : 1, 34, 't'); });
  if (kubun) for (let n = 0; n < items.length;) {
    let e = n;
    while (e + 1 < items.length && items[e + 1].kubun === items[n].kubun) e++;
    const end = at[e] + items[e].rows - 1;
    cell(at[n], 1, end, 3, items[n].kubun, { cls: end > at[n] && zenWidth(items[n].kubun) > 5 ? 'wrap' : 'fit' }); h(end, 1, 34, 't');
    n = e + 1;
  }
  for (const c of [20, 24, 27]) v(c, row + 1, last, 't');
  v(10, top, last, 'd'); if (kubun) v(3, top, last, 't');
}

// 題の行（1・2 行目）：題、右に発行日と管理No。どのページも同じ
export function titleRows({ cell }, b, title = '作業報告書') {
  cell(1, 1, 2, 26, title, { cls: 'ttl' });
  cell(1, 27, 1, 29, '発行日'); cell(1, 30, 1, 34, fmtDate(b.hakko), { k: 'hakko', x: { t: 'date', iso: S(b.hakko) } });   // k：項目の名前（Excel の読み戻しで使う）
  cell(2, 27, 2, 29, '管理No'); cell(2, 30, 2, 34, hkKanriNo(b.kanriNo), { k: 'kanriNo' });
}
const sheetOf = (K, L, pi, o) => ({ n: pi + 1, bottom: L.pages[pi].bottom, cells: K.cells, ...linesOf(K), rowPx: () => ROW_PX, ...o });

// 1ページ目（部品交換・調整は、原紙の「1回ver」「2回ver」。工事は、作業日が期間だけ・設備名称が2段・作業者が10名）
function firstSheet(b, by, L) {
  const ver = L.ver, two = ver === 2, kouji = L.form === 'kouji', hd = two ? 14 : 10;
  const K = maker(), { cell, h, v } = K;
  const k = hkKokyaku(b), ws = hkWorkers(b, layKey(b)), days = hkDays(b);

  titleRows(K, b);
  cell(3, 1, 4, 4, '顧客/担当者'); cell(3, 5, 4, 21, kokyakuCell(k, 28), { k: 'kokyaku', cls: 'wrap', x: k.name && !k.tanto ? { t: 'onchu', name: k.name } : null });
  cell(3, 22, 3, 26, 'ご確認印'); cell(4, 22, two || kouji ? 10 : 8, 26, '');
  cell(3, 27, two ? 5 : 4, 28, '作成'); cell(3, 29, two ? 5 : 4, 34, '', { seal: by });
  cell(5, 1, 6, 4, '設備名称'); const basho = toHan(S(b.basho).trim());
  if (basho) { cell(5, 5, 5, 21, basho, { k: 'basho', cls: 'fit' }); cell(6, 5, 6, 21, toHan(S(b.setsubi).trim()), { k: 'setsubi', cls: 'fit' }); }   // 上の段：場所、下の段：メーカーと機種
  else cell(5, 5, 6, 21, toHan(S(b.setsubi).trim()), { k: 'setsubi', cls: 'wrap' });
  cell(two ? 6 : 5, 27, two ? 6 : 5, 34, '作業者');
  LAY[layKey(b)].workers.forEach(([r, c], n) => cell(r, c, r, c + 3, ws[n] || '', { k: 'sagyosha', cls: 'fit' }));
  cell(7, 1, two ? 10 : 8, 4, '内容'); cell(7, 5, 8, 21, toHan(S(b.naiyo).trim()), { k: 'naiyo', cls: 'wrap' });
  if (two) cell(9, 5, 10, 21, toHan(S(b.naiyo2).trim()), { k: 'naiyo2', cls: 'wrap' });
  cell(hd - (two ? 3 : 1), 1, hd, 4, '作業日');
  if (kouji) {
    const o = { ui: true }, date = (iso, k) => ({ ...o, k, x: { t: 'date', iso } });
    cell(9, 5, 10, 6, '開始：', o); cell(9, 7, 10, 11, fmtDate(b.date1), date(S(b.date1), 'date1')); cell(9, 12, 10, 14, '～', o); cell(9, 15, 10, 16, '終了：', o); cell(9, 17, 10, 21, fmtDate(b.dateTo), date(S(b.dateTo), 'dateTo'));
  } else days.forEach((d, n) => {
    const r = hd - (two ? 3 : 1) + n * 2, o = { ui: true };
    cell(r, 5, r + 1, 9, fmtDate(d.date), { ...o, k: `date${n + 1}`, x: { t: 'date', iso: d.date } });
    cell(r, 10, r + 1, 11, '開始：', o); cell(r, 12, r + 1, 14, hkTime(d.start), { ...o, k: `start${n + 1}`, x: { t: 'time', min: toMin(d.start) } });
    cell(r, 15, r + 1, 16, '～', o);
    cell(r, 17, r + 1, 18, '終了：', o); cell(r, 19, r + 1, 21, hkTime(d.end), { ...o, k: `end${n + 1}`, x: { t: 'time', min: toMin(d.end) } });
    cell(r, 22, r + 1, 26, '作業時間', o); cell(r, 27, r + 1, 32, d.min == null ? '' : String(d.min), { ...o, x: { t: 'dur', min: d.min } }); cell(r, 33, r + 1, 34, '分', o);
  });
  cell(hd + 1, 1, hd + 2, 34, '詳　　　細');
  // 内側の線は、原紙のまま
  h(4, 1, 21, 't'); h(3, 22, 26, 't'); h(6, 1, 21, 't'); if (basho) h(5, 5, 21, 't');
  if (two) { h(5, 27, 34, 't'); h(6, 27, 34, 't'); for (const r of [7, 8, 9]) h(r, 27, 34, 'd'); h(8, 5, 21, 'd'); h(10, 1, 34, 't'); h(12, 5, 34, 'd'); h(14, 1, 34, 't'); }
  else if (kouji) { h(4, 27, 34, 't'); h(5, 27, 34, 't'); for (const r of [6, 7, 8, 9]) h(r, 27, 34, 'd'); h(8, 1, 21, 't'); h(10, 1, 34, 't'); }
  else { h(4, 27, 34, 't'); h(5, 27, 34, 't'); h(6, 27, 34, 'd'); h(7, 27, 34, 'd'); h(8, 1, 34, 't'); h(10, 1, 34, 't'); }
  v(4, 3, hd, 't'); v(21, 3, hd, 't'); v(26, 3, two || kouji ? 10 : 8, 't'); v(28, 3, two ? 5 : 4, 't'); v(30, two ? 7 : 6, two || kouji ? 10 : 8, 'd'); if (!kouji) v(9, hd - (two ? 3 : 1), hd, 'd');
  h(hd + 2, 1, 34, 'W');
  const photos = detail(K, L, 0, hd + 3);
  const rowPx = r => (!two && r >= 3 && r <= 10 ? 26.8 : ROW_PX);               // 原紙の行の高さ：18pt（1回ver の 3〜10 行目は 20.1pt）
  const meta = [['yoshiki', kouji ? 'kouji' : 'jikan'], ['shiunten', S(b.shiunten)], ['_shime', b.shiunten === 'した' && !S(b.kekka).includes(HK_SHIME) ? '1' : ''], ['_more', hkNames(b.sagyosha).length > LAY[layKey(b)].workers.length ? '1' : '']];
  return sheetOf(K, L, 0, { name: kouji ? '工事' : `${ver}回ver`, cls: `hk${ver}`, photos, rowPx, meta });
}

// 2ページ目から：題の行（1ページ目と同じ）と「詳細」。その下に、文の続き・写真・写真の下の文・部品使用明細
function contSheet(b, L, pi) {
  const K = maker();
  titleRows(K, b);
  K.cell(3, 1, 4, 34, '詳　　　細'); K.h(4, 1, 34, 'W');
  const photos = detail(K, L, pi, 5);
  return sheetOf(K, L, pi, { name: `${pi + 1}ページ目`, cls: 'hkc', photos });
}

// 帳票の全部のページ
export function hkSheets(site, doc, rev) {
  const r0 = rev || doc.cur, b = r0?.body || {}, by = authorOf(r0, r0?.by || site?.info?.tanto), L = hkLayout(b);
  return [firstSheet(b, by, L), ...L.pages.slice(1).map((_, n) => contSheet(b, L, n + 1))];
}
export const HK_FOOT = '株式会社　ＡＰＴ';                                      // ページの下：中央にページの番号、右に会社名

// 写真の枠の中には、行の線を引かない
export const linesOf = ({ cells, H, V }) => {
  const best = list => list.reduce((a, x) => (!a || RANK.indexOf(x.s) > RANK.indexOf(a) ? x.s : a), ''), boxes = cells.filter(x => x.photo);
  return {
    hline: (r, c) => (boxes.some(x => x.r1 <= r && r < x.r2 && x.c1 <= c && c <= x.c2) ? '' : best(H.filter(x => x.r === r && x.c1 <= c && c <= x.c2))),
    vline: (c, r) => best(V.filter(x => x.c === c && x.r1 <= r && r <= x.r2))
  };
};

// 原紙の 1px を、70% で刷ったときの長さ（mm）
const mm = px => +(px * 0.7 * 25.4 / 96).toFixed(3);

export const HOUKOKU_CSS = `
/* 作業報告書（統一フォーマット：原紙の 34 列を、70% の大きさで） */
.rp .hk { font-family: "ＭＳ ゴシック", "MS Gothic", "IPAGothic", "Osaka-Mono", "Noto Sans Mono CJK JP", monospace; font-size: 7.7pt; line-height: 1.15; color: #000; }
.rp .hk table { width: ${mm(HK_COLS * COL_PX)}mm; margin: 0 auto; table-layout: fixed; border-collapse: collapse; }
.rp .hk col { width: ${mm(COL_PX)}mm; }
.rp .hk td { border: 0 solid #000; padding: 0 .4mm; font-size: 7.7pt; font-weight: 400; color: #000; background: none; text-align: center; vertical-align: middle; white-space: nowrap; overflow: hidden; }
.rp .hk td.l { text-align: left; }
.rp .hk td.r { text-align: right; }
.rp .hk td.ttl { font-size: 15.4pt; }
.rp .hk td.wrap { white-space: normal; }
.rp .hk td.wrap div { max-height: 2.3em; overflow: hidden; white-space: pre-line; }
.rp .hk td.bt-M { border-top: 2px solid #000; }
.rp .hk td.bt-t { border-top: 1px solid #000; }
.rp .hk td.bb-M { border-bottom: 2px solid #000; }
.rp .hk td.bb-t { border-bottom: 1px solid #000; }
.rp .hk td.bb-d { border-bottom: 1px dotted #000; }
.rp .hk td.bb-h { border-bottom: 1px solid #8c8c8c; }
.rp .hk td.bb-W { border-bottom: 3px double #000; }
.rp .hk td.br-M { border-right: 2px solid #000; }
.rp .hk td.br-t { border-right: 1px solid #000; }
.rp .hk td.br-d { border-right: 1px dotted #000; }
.rp .hk td.bl-M { border-left: 2px solid #000; }
.rp .hk td.pc { padding: 0; }
.rp .hk td.pc svg { display: block; margin: 0 auto; }
.rp .hk td.pc img, .rp .hk td.pc .noimg { display: block; margin-left: auto; margin-right: auto; object-fit: cover; }
.rp .hk td.pc .noimg { display: flex; align-items: center; justify-content: center; color: #595959; font-size: 7pt; white-space: normal; }
.rp .hk svg.seal { width: 9mm; height: 9mm; }
/* ページの下：番号（中央）と会社名（右） */
.rp .hk .ft { width: ${mm(HK_COLS * COL_PX)}mm; margin: 3mm auto 0; display: grid; grid-template-columns: 1fr auto 1fr; font-size: 7.7pt; }
.rp .hk .ft i { grid-column: 3; text-align: right; font-style: normal; }
.rp .hk .ft b { grid-column: 2; font-weight: 400; }
`;

// 帳票の1枚（表）。sh：hkSheets の返す値の1つ。列は、原紙の 34 列（27px ずつ）
export function gridHtml(sh, opt = {}) {
  const at = new Map(), used = new Set();
  for (const x of sh.cells) { at.set(`${x.r1},${x.c1}`, x); for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) used.add(`${r},${c}`); }
  const bc = (side, s) => (s ? `${side}-${s}` : '');
  const picture = p => {
    if (!p.id) return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:${mm(BOX.cols * COL_PX - 2)}mm;height:${mm(p.rows * ROW_PX - 2)}mm" aria-label="写真なし"><line x1="0" y1="0" x2="100" y2="100" stroke="#000" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`;
    const url = opt.photos?.[p.id], box = `width:${mm(p.w)}mm;height:${mm(p.h)}mm`;
    return url ? `<img src="${esc(url)}" alt="" style="${box}">` : `<div class="noimg" style="${box}">（写真のファイルが見つかりません）</div>`;
  };
  const td = x => {
    const cls = [x.cls, bc('bb', sh.hline(x.r2, x.c1)), bc('br', sh.vline(x.c2, x.r1)), x.c1 === 1 ? bc('bl', sh.vline(0, x.r1)) : '', x.r1 === 1 ? bc('bt', sh.hline(0, x.c1)) : ''].filter(Boolean).join(' ');
    const inner = x.seal != null ? sealSvg(x.seal) : x.photo ? picture(x.photo) : /\bwrap\b/.test(x.cls || '') ? `<div${x.r2 > x.r1 + 1 ? ` style="max-height:${+((x.r2 - x.r1 + 1) * 1.5).toFixed(1)}em"` : ''}>${esc(x.v)}</div>` : esc(x.v);
    const z = /\bfit\b/.test(x.cls || '') ? fitZoom(x.v, x.c2 - x.c1 + 1) : 1;
    return `<td${cls ? ` class="${cls}"` : ''}${z < 1 ? ` style="font-size:${+(7.7 * z).toFixed(3)}pt"` : ''}${x.r2 > x.r1 ? ` rowspan="${x.r2 - x.r1 + 1}"` : ''}${x.c2 > x.c1 ? ` colspan="${x.c2 - x.c1 + 1}"` : ''}>${inner}</td>`;
  };
  let rows = '';
  for (let r = 1; r <= sh.bottom; r++) {
    let tds = '';
    for (let c = 1; c <= HK_COLS;) {
      const x = at.get(`${r},${c}`);
      if (x) { tds += td(x); c = x.c2 + 1; continue; }
      if (used.has(`${r},${c}`)) { c++; continue; }                             // 上の行から続く欄
      let e = c;                                                                // 空きの欄：線の切れ目まで、まとめて1つにする
      while (e < HK_COLS && !used.has(`${r},${e + 1}`) && !sh.vline(e, r) && sh.hline(r, e + 1) === sh.hline(r, c) && (r > 1 || sh.hline(0, e + 1) === sh.hline(0, c))) e++;
      tds += td({ r1: r, r2: r, c1: c, c2: e, v: '' });
      c = e + 1;
    }
    rows += `<tr style="height:${mm(sh.rowPx(r))}mm">${tds}</tr>`;
  }
  return `<div class="hk ${sh.cls}"><table><colgroup>${'<col>'.repeat(HK_COLS)}</colgroup>${rows}</table><div class="ft"><b>${sh.n}</b><i>${HK_FOOT}</i></div></div>`;
}

// 印刷・PDF 用の帳票。opt.photos：{ 写真の id: 画像の URL（data URL）}。.sheet ごとにページが分かれる
export function houkokuHtml(site, doc, rev, opt = {}) {
  return keepWhole(`<div class="rp" lang="ja">${hkSheets(site, doc, rev).map(sh => `<div class="sheet">${gridHtml(sh, opt)}</div>`).join('')}</div>`);
}
