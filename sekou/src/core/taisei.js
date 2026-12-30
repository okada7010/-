// 施工体制台帳・施工体系図（樹状図・表形式）・再下請負通知書・作業員名簿・チェックリスト・掲示文の割り付け（国土交通省の作成例にならう）。
// 欄の位置は、作成例の図の座標（px）を写し、tf で mm にする。値の名前（k）は taisei_fields.js と同じ
import { page, snap, pagesHtml, gridOver, fitText } from './grid.js';
import { HOKEN, SEN, DAI, TOKU, UM, KIGO, TAISEI_TPL } from './taisei_fields.js';
import { TAISEI_CHECK } from './taisei_check.js';
import { sekoshaOf } from './model.js';
import { today } from './util.js';

const S = v => String(v ?? '').trim();
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
const FOOT = '国土交通省の作成例にならった様式';
// 座標の写し：図の (x0, y0) を原点に、kx・ky 倍
const tf = (sh, x0, y0, kx, ky) => {
  const X = x => (x - x0) * kx, Y = y => (y - y0) * ky;
  return {
    b: (x1, y1, x2, y2, v, o) => sh.box(X(x1), Y(y1), X(x2) - X(x1), Y(y2) - Y(y1), v, o),
    L: (x1, y1, x2, y2, v, o) => sh.box(X(x1), Y(y1), X(x2) - X(x1), Y(y2) - Y(y1), v, { lab: 1, pt: 6.2, ...o }),
    line: (x1, y1, x2, y2, s) => sh.line(X(x1), Y(y1), X(x2), Y(y2), s), frame: (x1, y1, x2, y2, s) => sh.frame(X(x1), Y(y1), X(x2) - X(x1), Y(y2) - Y(y1), s)
  };
};
// 値の欄（左寄せ）。p：値の名前の頭（subs.0. など）
const vals = (T, b, p = '') => ({
  v: (x1, y1, x2, y2, k, o) => T.b(x1, y1, x2, y2, b?.[k], { al: 'l', k: p + k, ...o }),
  d: (x1, y1, x2, y2, k, o) => T.b(x1, y1, x2, y2, b?.[k], { t: 'date', k: p + k, ...o }),
  p: (x1, y1, x2, y2, k, opts, o) => T.b(x1, y1, x2, y2, b?.[k], { t: 'pick', opts, k: p + k, pt: 5.6, ...o })
});

// 建設業の許可（2業種）。x：見出しの左・業種の左・番号の左・年月日の左・右端
function kyoka(T, V, [x0, x1, x2, x3, x4], y, h, gyo) {
  T.L(x0, y, x1, y + h * 3, '建設業の\n許可'); T.L(x1, y, x2, y + h, gyo); T.L(x2, y, x3, y + h, '許可番号'); T.L(x3, y, x4, y + h, '許可（更新）年月日', { al: 'c' });
  const w = x3 - x2;
  for (const n of [1, 2]) {
    const a = y + h * n, z = a + h;
    V.v(x1, a, x2, z, `k${n}gyo`); V.p(x2, a, x2 + w * .23, z, `k${n}dai`, DAI, { sep: '\n', b: 'TBL', pt: 5 }); V.p(x2 + w * .23, a, x2 + w * .46, z, `k${n}toku`, TOKU, { sep: '\n', b: 'TB', pt: 5 });
    T.b(x2 + w * .46, a, x2 + w * .54, z, '第', { b: 'TB' }); V.v(x2 + w * .54, a, x2 + w * .92, z, `k${n}no`, { b: 'TB', al: 'c' }); T.b(x2 + w * .92, a, x3, z, '号', { b: 'TBR' });
    V.d(x3, a, x4, z, `k${n}date`);
  }
}
// 健康保険等の加入状況。rows：[[区分の見出し, 値の名前の頭]]。区分が1つなら、区分の列は出さない
function hoken(T, V, [x0, x1, x2, x3], y, h, rows) {
  const n = rows.length > 1, w = x3 - x2, one = rows.length;
  T.L(x0, y, x1, y + h * (3 + one), '健康保険等の\n加入状況', { al: 'c' }); T.L(x1, y, x2, y + h * 2, '保険加入の\n有無', { al: 'c' }); T.L(x1, y + h * 2, x2, y + h * (3 + one), '事業所\n整理記号等', { al: 'c' });
  [['健康保険', 'kenko'], ['厚生年金保険', 'nenkin'], ['雇用保険', 'koyo']].forEach(([t, k], c) => { const a = x2 + w * c / 3, z = x2 + w * (c + 1) / 3; T.L(a, y, z, y + h, t, { al: 'c' }); V.p(a, y + h, z, y + h * 2, k, HOKEN, { sep: ' ', pt: 5 }); });
  const cx = n ? [0, .15, .38, .6, .8, 1] : [0, .31, .55, .78, 1], at = cx.map(c => x2 + w * c), heads = [...(n ? ['区分'] : []), '営業所の名称', '健康保険', '厚生年金保険', '雇用保険'];
  heads.forEach((t, c) => T.L(at[c], y + h * 2, at[c + 1], y + h * 3, t, { al: 'c' }));
  rows.forEach(([t, p], r) => {
    const a = y + h * (3 + r), z = a + h;
    if (n) T.L(at[0], a, at[1], z, t, { al: 'c', pt: 5.6 });
    ['Ei', 'Kenko', 'Nenkin', 'Koyo'].forEach((k, c) => V.v(at[c + (n ? 1 : 0)], a, at[c + (n ? 2 : 1)], z, p + k));
  });
}
const kikan = (T, V, x1, x2, y1, y2) => {                                          // 工期：自・至の2段
  const m = (y1 + y2) / 2, w = (x2 - x1) * .16;
  T.b(x1, y1, x1 + w, m, '自', { b: 'TL' }); V.d(x1 + w, y1, x2, m, 'from', { b: 'TR' }); T.b(x1, m, x1 + w, y2, '至', { b: 'BL' }); V.d(x1 + w, m, x2, y2, 'to', { b: 'BR' });
};
// 見出しが字下げになる欄（左に空きの列）
const sub = (T, x0, x1, x2, y1, y2, t) => { T.b(x0, y1, x1, y2, '', { b: 'L' }); T.L(x1, y1, x2, y2, t); };
const gaikoku = (T, V, x, y1, y2) => { T.L(x[0], y1, x[1], y2, '一号特定技能外国人の\n従事の状況（有無）', { al: 'c' }); V.p(x[1], y1, x[2], y2, 'tokutei', UM); T.L(x[2], y1, x[3], y2, '外国人技能実習生の\n従事の状況（有無）', { al: 'c' }); V.p(x[3], y1, x[4], y2, 'gino', UM); };

// 右半分：下請負人（再下請負人）1社分。tel：再下請負通知書
function subHalf(T, s, p, tel, note) {
  const V = vals(T, s, p), x = [823, 923, 1140, 1236, 1439];
  T.b(823, 66, tel ? 1000 : 1140, 90, tel ? '《再下請負関係》' : '《下請負人に関する事項》', { al: 'l', b: '', pt: 7.5 });
  if (tel) T.b(1000, 72, 1439, 90, '再下請負業者及び再下請負契約関係について次のとおり報告いたします。', { al: 'r', b: '', pt: 5.4 });
  T.L(x[0], 93, x[1], 133, '会社名・\n事業者ID'); V.v(x[1], 93, x[2], 133, 'name'); T.L(x[2], 93, x[3], 133, '代表者名'); V.v(x[3], 93, x[4], 133, 'daihyo');
  T.L(x[0], 133, x[1], 174, tel ? '住所\n電話番号' : '住所'); V.v(x[1], 133, x[4], 174, 'addr');
  T.L(x[0], 174, x[1], 214, '工事名称\n及び\n工事内容'); V.v(x[1], 174, x[4], 214, 'koji');
  T.L(x[0], 214, x[1], 254, '工期'); kikan(T, V, x[1], x[2], 214, 254); T.L(x[2], 214, x[3], 254, '契約日'); V.d(x[3], 214, x[4], 254, 'keiyaku');
  kyoka(T, V, [823, 923, 1083, 1277, 1439], 268, 27, '施工に必要な許可業種');
  hoken(T, V, [823, 923, 1019, 1439], 362, 27, [['', 'ho']]);
  T.L(823, 484, 955, 511, '現場代理人名'); V.v(955, 484, 1131, 511, 'genba'); sub(T, 823, 851, 955, 511, 538, '権限及び\n意見申出方法'); V.v(955, 511, 1131, 538, 'genbaKen');
  T.L(823, 538, 955, 565, '主任技術者名'); V.p(955, 538, 1010, 565, 'shuninSen', SEN, { sep: '\n', pt: 5, b: 'TBL' }); V.v(1010, 538, 1131, 565, 'shunin', { b: 'TBR' }); sub(T, 823, 851, 955, 565, 592, '資格内容'); V.v(955, 565, 1131, 592, 'shuninShikaku');
  T.line(823, 592, 851, 592);
  [['安全衛生責任者名', 'anzen'], ['安全衛生推進者名', 'suishin'], ['雇用管理責任者名', 'koyoKanri'], ['専門技術者名', 'senmon']].forEach(([t, k], n) => { T.L(1140, 484 + n * 27, 1261, 511 + n * 27, t); V.v(1261, 484 + n * 27, 1439, 511 + n * 27, k); });
  sub(T, 1140, 1164, 1261, 592, 615, '資格内容'); V.v(1261, 592, 1439, 615, 'senmonShikaku'); sub(T, 1140, 1164, 1261, 615, 638, '担当工事内容'); V.v(1261, 615, 1439, 638, 'senmonKoji'); T.line(1140, 638, 1164, 638);
  gaikoku(T, V, [823, 1035, 1140, 1342, 1439], 652, 692);
  T.b(823, 706, 1439, 856, note, { al: 'l', va: 't', b: '', pt: 5.6 }); T.frame(823, 706, 1439, 856, 'D');
}
const NOTE_DAICHO = `※ 施工体制台帳の添付書類（建設業法施行規則第１４条の２第２項）
・発注者と作成建設業者の請負契約及び作成建設業者と下請負人の下請契約に係る当初契約及び変更契約の契約書面の写し（公共工事以外の建設工事について締結されるものに係るものは、請負代金の額に係る部分を除く）
・主任技術者又は監理技術者が主任技術者資格又は監理技術者資格を有する事を証する書面及び当該主任技術者又は監理技術者が作成建設業者に雇用期間を特に限定することなく雇用されている者であることを証する書面又はこれらの写し
・専門技術者をおく場合は、その者が主任技術者資格を有することを証する書面及びその者が作成建設業者に雇用期間を特に限定することなく雇用されている者であることを証する書面又はこれらの写し`;
const NOTE_SAI = `※ 再下請通知書の添付書類（建設業法施行規則第１４条の４第３項）
・再下請通知人が再下請人と締結した当初契約及び変更契約の契約書面の写し（公共工事以外の建設工事について締結されるものに係るものは、請負代金の額に係る部分を除く）`;
const listOf = (b, k = 'subs') => { const a = (Array.isArray(b?.[k]) ? b[k] : []).map((s, n) => ({ s: s || {}, n })); return a.length ? a : [{ s: {}, n: 0 }]; };   // 1社も無ければ、空の様式を1枚

function daicho(b) {
  const all = listOf(b);
  return all.map(({ s, n }, i) => {
    const sh = page(all.length > 1 ? `台帳${i + 1}` : '施工体制台帳', 'A3', { n: i + 1, foot: `${FOOT}　${i + 1}／${all.length}` }), T = tf(sh, 56, 34, .2003, .2235), V = vals(T, b);
    V.d(520, 34, 672, 52, 'sakusei', { b: '', al: 'r' }); T.b(230, 50, 498, 78, '施工体制台帳', { b: '', pt: 12, bold: 1 });
    T.b(56, 88, 190, 106, '［会社名・事業者ID］', { b: '', al: 'l' }); V.v(198, 84, 608, 106, 'kaisha', { b: 'B' }); T.b(56, 115, 190, 133, '［事業所名・現場ID］', { b: '', al: 'l' }); V.v(198, 111, 608, 133, 'jigyosho', { b: 'B' });
    kyoka(T, V, [56, 150, 311, 511, 672], 147, 26.7, '許可業種');
    T.L(56, 241, 150, 281, '工事名称\n及び\n工事内容'); V.v(150, 241, 672, 281, 'koji'); T.L(56, 281, 150, 322, '発注者名\n及び\n住所'); V.v(150, 281, 672, 322, 'hacchu');
    T.L(56, 322, 150, 362, '工期'); kikan(T, V, 150, 369, 322, 362); T.L(369, 322, 463, 362, '契約日'); V.d(463, 322, 672, 362, 'keiyaku');
    T.L(56, 376, 150, 457, '契約\n営業所'); ['区分', '名称', '住所'].forEach((t, c) => T.L([150, 247, 463][c], 376, [247, 463, 672][c], 403, t));
    T.L(150, 403, 247, 430, '元請契約'); V.v(247, 403, 463, 430, 'motoName'); V.v(463, 403, 672, 430, 'motoAddr'); T.L(150, 430, 247, 457, '下請契約'); V.v(247, 430, 463, 457, 'shitaName'); V.v(463, 430, 672, 457, 'shitaAddr');
    hoken(T, V, [56, 150, 247, 672], 470, 26, [['元請契約', 'mo'], ['下請契約', 'si']]);
    const two = (y1, y2, t, k, u, q) => { T.L(56, y1, 150, y2, t); V.v(150, y1, 369, y2, k); T.L(369, y1, 463, y2, u); V.v(463, y1, 672, y2, q); }, ken = '権限及び\n意見申出方法';
    two(611, 638, '発注者の\n監督員名', 'hKantoku', ken, 'hKantokuKen'); two(644, 671, '監督員名', 'kantoku', ken, 'kantokuKen'); two(671, 701, '現場\n代理人名', 'genba', ken, 'genbaKen');
    T.L(56, 701, 150, 728, '監理技術者名\n主任技術者名'); V.p(150, 701, 205, 728, 'kanriSen', SEN, { sep: '\n', pt: 5, b: 'TBL' }); V.v(205, 701, 369, 728, 'kanri', { b: 'TBR' }); T.L(369, 701, 463, 728, '資格内容'); V.v(463, 701, 672, 728, 'kanriShikaku');
    two(728, 755, '監理技術者\n補佐名', 'hosa', '資格内容', 'hosaShikaku');
    [[56, 79, 150, 369, 1], [369, 391, 463, 672, 2]].forEach(([a, c, d, e, m]) => {
      T.L(a, 755, d, 782, '専門\n技術者名'); V.v(d, 755, e, 782, `senmon${m}`); sub(T, a, c, d, 782, 809, '資格内容'); V.v(d, 782, e, 809, `senmon${m}Shikaku`); sub(T, a, c, d, 809, 834, '担当\n工事内容'); V.v(d, 809, e, 834, `senmon${m}Koji`); T.line(a, 834, c, 834);
    });
    gaikoku(T, V, [56, 247, 369, 560, 672], 840, 866);
    subHalf(T, s, `subs.${n}.`, false, NOTE_DAICHO);
    return sh;
  });
}

function saishita(b) {
  const all = listOf(b);
  return all.map(({ s, n }, i) => {
    const sh = page(all.length > 1 ? `再下請負通知書${i + 1}` : '再下請負通知書', 'A3', { n: i + 1, foot: `${FOOT}　${i + 1}／${all.length}` }), T = tf(sh, 56, 34, .2003, .2235), V = vals(T, b);
    V.d(520, 34, 672, 52, 'sakusei', { b: '', al: 'r' }); T.b(230, 50, 498, 78, '再下請負通知書', { b: '', pt: 12, bold: 1 });
    T.L(56, 88, 143, 120, '直近上位\n注文者名', { b: '' }); V.v(143, 92, 369, 120, 'chumon', { b: 'B' });
    T.L(56, 176, 150, 240, '元請名称・\n事業者ID'); V.v(150, 176, 369, 240, 'moto');
    T.b(385, 120, 560, 140, '【報告下請負業者】', { b: '', al: 'l' });
    [['住所', 'addr', 140, 176], ['会社名・\n事業者ID', 'kaisha', 180, 210], ['代表者名', 'daihyo', 214, 240]].forEach(([t, k, a, z]) => { T.L(385, a, 463, z, t, { b: '' }); V.v(463, a, 672, z, k, { b: 'B' }); });
    T.b(56, 254, 300, 274, '《自社に関する事項》', { b: '', al: 'l', pt: 7.5 });
    T.L(56, 278, 150, 320, '工事名称\n及び\n工事内容'); V.v(150, 278, 672, 320, 'koji'); T.L(56, 320, 150, 360, '工期'); kikan(T, V, 150, 369, 320, 360); T.L(369, 320, 463, 360, '注文者との\n契約日'); V.d(463, 320, 672, 360, 'keiyaku');
    kyoka(T, V, [56, 150, 311, 511, 672], 374, 27, '施工に必要な許可業種');
    hoken(T, V, [56, 150, 247, 672], 468, 27, [['', 'ho']]);
    const y = n => 590 + n * 27, kt = '権限及び\n意見申出方法';
    T.L(56, y(0), 182, y(1), '監督員名'); V.v(182, y(0), 360, y(1), 'kantoku'); sub(T, 56, 79, 182, y(1), y(2), kt); V.v(182, y(1), 360, y(2), 'kantokuKen');
    T.L(56, y(2), 182, y(3), '現場代理人名'); V.v(182, y(2), 360, y(3), 'genba'); sub(T, 56, 79, 182, y(3), y(4), kt); V.v(182, y(3), 360, y(4), 'genbaKen');
    T.L(56, y(4), 182, y(5), '主任技術者名'); V.p(182, y(4), 237, y(5), 'shuninSen', SEN, { sep: '\n', pt: 5, b: 'TBL' }); V.v(237, y(4), 360, y(5), 'shunin', { b: 'TBR' }); sub(T, 56, 79, 182, y(5), y(6), '資格内容'); V.v(182, y(5), 360, y(6), 'shuninShikaku'); T.line(56, y(6), 79, y(6));
    [['安全衛生責任者名', 'anzen'], ['安全衛生推進者名', 'suishin'], ['雇用管理責任者名', 'koyoKanri'], ['専門技術者名', 'senmon']].forEach(([t, k], c) => { T.L(369, y(c), 494, y(c + 1), t); V.v(494, y(c), 672, y(c + 1), k); });
    sub(T, 369, 391, 494, y(4), y(5), '資格内容'); V.v(494, y(4), 672, y(5), 'senmonShikaku'); sub(T, 369, 391, 494, y(5), y(6), '担当工事内容'); V.v(494, y(5), 672, y(6), 'senmonKoji'); T.line(369, y(6), 391, y(6));
    gaikoku(T, V, [56, 262, 369, 575, 672], 766, 806);
    subHalf(T, s, `subs.${n}.`, true, NOTE_SAI);
    return sh;
  });
}

// ── 施工体系図 ──
// 請負次数から、親子を決める：n次は、その上にある、いちばん近い (n-1) 次の下
export function tree(subs) {
  const out = [], at = {};
  let row = -1, block = -1;
  subs.forEach((s, n) => {
    let lv = Math.min(4, Math.max(1, parseInt(s?.jisu, 10) || 1)); while (lv > 1 && !at[lv - 1]) lv--;   // 親が無い次数は、上の段に上げる
    const parent = at[lv - 1] || null, x = { n, s, lv, parent, kids: 0 };
    if (lv === 1) block++;
    if (!parent || parent.kids) row++; else row = Math.max(row, parent.row);        // はじめの子は、親と同じ段に並べる
    if (parent) parent.kids++;
    x.row = row; x.block = block; at[lv] = x; for (let k = lv + 1; k <= 4; k++) delete at[k];
    out.push(x);
  });
  return out;
}
const BH = 171.7;                                                                 // 枠の段の高さ（px）
function juso(b) {
  const all = tree(listOf(b).map(x => x.s)), rows = all.at(-1).row + 1, count = Math.max(1, Math.ceil(rows / 4)), bx = [[423, 586], [602, 776], [792, 963], [979, 1149]];
  return Array.from({ length: count }, (_, pi) => {
    const sh = page(count > 1 ? `体系図${pi + 1}` : '施工体系図', 'A3', { n: pi + 1, foot: `${FOOT}　${pi + 1}／${count}` }), T = tf(sh, 103, 84, .2648, .248), V = vals(T, b), p = 5.2, L = (...a) => T.L(...a.slice(0, 5), { pt: p, ...a[5] });
    T.b(450, 84, 740, 106, '施工体系図', { b: '', pt: 12, bold: 1 });
    L(103, 112, 187, 130, '発注者名'); V.v(187, 112, 407, 130, 'hacchu'); L(103, 130, 187, 147, '工事名称'); V.v(187, 130, 407, 147, 'koji');
    L(440, 112, 472, 147, '工期', { al: 'c' }); T.b(472, 112, 496, 129.5, '自', { b: 'T', pt: p }); V.d(496, 112, 620, 129.5, 'from', { b: 'TR', pt: 6 }); T.b(472, 129.5, 496, 147, '至', { b: 'B', pt: p }); V.d(496, 129.5, 620, 147, 'to', { b: 'BR', pt: 6 });
    [['元請名・事業者ID', 'moto'], ['監督員名', 'kantoku'], ['監理技術者名\n主任技術者名', 'kanri'], ['監理技術者補佐名', 'hosa'], ['専門技術者名', 'senmon1'], ['', 'senmon1Koji'], ['専門技術者名', 'senmon2'], ['', 'senmon2Koji']].forEach(([t, k], n) => {
      const a = 164 + n * 15.6, z = a + 15.6;
      if (t) L(103, a, 187, z, t); else { T.b(103, a, 115, z, '', { b: 'LB' }); L(115, a, 187, z, '担当工事内容'); }
      V.v(187, a, 285, z, k, { pt: 6 });
    });
    T.L(302, 257, 407, 273, '元方安全衛生管理者', { pt: p }); V.v(302, 273, 407, 289, 'motokata', { al: 'c' });
    L(103, 304, 187, 335, '会長'); L(187, 304, 285, 320, '統括安全衛生責任者'); V.v(187, 320, 285, 335, 'kaicho', { al: 'c' });
    L(103, 351, 187, 382, '副会長'); V.v(187, 351, 285, 366.5, 'fuku1', { al: 'c' }); V.v(187, 366.5, 285, 382, 'fuku2', { al: 'c' });
    // 元請・元方安全衛生管理者から、1次の幹へ
    T.line(247, 335, 247, 343); T.line(247, 343, 415, 343); T.line(294, 281, 294, 343); T.line(294, 281, 302, 281);
    const top = r => 164 + (r - pi * 4) * BH, mid = r => top(r) + 39, on = r => Math.floor(r / 4) === pi, firsts = all.filter(x => x.lv === 1), here = firsts.filter(x => on(x.row)).map(x => mid(x.row));
    if (here.length || firsts.some(x => x.row >= (pi + 1) * 4)) {
      const more = firsts.some(x => x.row >= (pi + 1) * 4);
      T.line(415, Math.min(343, ...here), 415, Math.max(343, ...here, ...(more ? [838] : [])));
      if (pi && firsts.some(x => x.row < pi * 4)) T.line(415, 156, 415, Math.min(343, ...here));
    }
    sh.meta = [['keishiki', '樹状図'], ...all.filter(x => on(x.row)).map(x => [`subs.${x.n}.jisu`, S(x.s?.jisu) || x.lv])];                          // Excel を読み戻すときの、次数
    for (const x of all) {
      if (on(x.row)) box4(T, x, bx[x.lv - 1], top(x.row), p);
      if (x.lv === 1) { if (on(x.row)) T.line(415, mid(x.row), 423, mid(x.row)); continue; }
      const g0 = bx[x.lv - 2][1], g1 = bx[x.lv - 1][0], g = (g0 + g1) / 2, a = x.parent.row;                                         // 親の右 → 縦 → 子の左（ページをまたぐときは、端まで引く）
      if (on(a)) T.line(g0, mid(a), g, mid(a)); if (on(x.row)) T.line(g, mid(x.row), g1, mid(x.row));
      if (a !== x.row && x.row >= pi * 4 && a < (pi + 1) * 4) T.line(g, on(a) ? mid(a) : 156, g, on(x.row) ? mid(x.row) : 838);
    }
    return sh;
  });
}
function box4(T, { s, n }, [x0, x1], y, p) {
  const V = vals(T, s, `subs.${n}.`), w = x1 - x0, a = x0 + w * .13, c = x0 + w * .22, d = x0 + w * .53, h = 15.6, Y = k => y + h * k, L = (x, r, x2, t, o) => T.L(x, Y(r), x2, Y(r + 1), t, { pt: 5, ...o });
  T.b(x0, y, a, Y(1), '工事', { b: 'TLR', pt: 4.2 }); V.v(x0, Y(1), a, Y(9), 'koji', { vert: 1, b: 'BLR', pt: 6, al: 'c' });
  [['会社名・事業者ID', 'name'], ['代表者名', 'daihyo'], ['許可番号', 'k1no']].forEach(([t, k], r) => { L(a, r, d, t); V.v(d, Y(r), x1, Y(r + 1), k, { pt: 6 }); });
  L(a, 3, d, '一般／特定の別'); V.p(d, Y(3), x1, Y(4), 'k1toku', ['一般', '特定'], { pt: 5.2 }); L(a, 4, d, '安全衛生責任者'); V.v(d, Y(4), x1, Y(5), 'anzen', { pt: 6 }); L(a, 5, d, '主任技術者'); V.v(d, Y(5), x1, Y(6), 'shunin', { pt: 6 });
  T.b(a, Y(6), c, Y(7), '', { b: 'L' }); L(c, 6, d, '特定専門工事\nの該当', { al: 'c' }); V.p(d, Y(6), x1, Y(7), 'tokuteiKoji', UM, { pt: 5.2 });
  L(a, 7, d, '専門技術者'); V.v(d, Y(7), x1, Y(8), 'senmon', { pt: 6 }); T.b(a, Y(8), c, Y(9), '', { b: 'LB' }); L(c, 8, d, '担当工事内容'); V.v(d, Y(8), x1, Y(9), 'senmonKoji', { pt: 6 });
  const e = x0 + w * .2, m = (e + x1) / 2;
  T.L(x0, Y(9), e, Y(10), '工期', { pt: 5, al: 'c' }); V.d(e, Y(9), m - 4, Y(10), 'from', { b: 'TB', pt: 4.6 }); T.b(m - 4, Y(9), m + 4, Y(10), '～', { b: 'TB', pt: 5 }); V.d(m + 4, Y(9), x1, Y(10), 'to', { b: 'TBR', pt: 4.6 });
}

function hyo(b) {
  const all = tree(listOf(b).map(x => x.s)), HEAD = 74, RH = 9.6, one = Math.floor((184 - HEAD - 11) / RH), next = Math.floor((184 - 14 - 11) / RH), pages = [];
  const cw = [9, 9, 42, 21, 31, 30, 25, 25, 20, 20, 13, 14, 18], cx = cw.reduce((a, w) => [...a, a.at(-1) + w], [0]);
  const heads = ['番号', '請負\n次数', '企業名・事業者ID', '代表者氏名', '工事内容', '工期', '建設業許可番号1', '建設業許可番号2', '安全衛生\n責任者', '主任技術者', '特定専門\n工事該当\nの有無', '専門\n技術者', '担当工事\n内容'];
  // 空の行も、1枚分は出す（手で足せるように）
  for (let k = 0; k < all.length || !pages.length;) { const cap = pages.length ? next : one; pages.push({ rows: all.slice(k, k + cap), cap }); k += cap; }
  return pages.map(({ rows, cap }, pi) => {
    const sh = page(pages.length > 1 ? `体系図${pi + 1}` : '施工体系図', 'A3', { n: pi + 1, foot: `${FOOT}　${pi + 1}／${pages.length}` });
    const L = (x, y, w, h, t, o) => sh.box(x, y, w, h, t, { lab: 1, pt: 6.2, ...o }), V = (x, y, w, h, k, o) => sh.box(x, y, w, h, b[k], { al: 'l', k, ...o });
    let y = 14;
    sh.meta = [['keishiki', '表形式']];
    sh.box(90, 2, 97, 8, '施工体系図', { b: '', pt: 12, bold: 1 });
    if (!pi) {
      if (S(b.yoshikiNo)) V(0, 2, 60, 6, 'yoshikiNo', { al: 'c' });
      L(0, 12, 60, 6, '発注者名'); V(60, 12, 117, 6, 'hacchu'); L(0, 18, 60, 6, '工事名称'); V(60, 18, 117, 6, 'koji');
      L(186, 12, 16, 12, '工期', { al: 'c' }); sh.box(202, 12, 9, 6, '自', { b: 'T' }); sh.box(211, 12, 40, 6, b.from, { t: 'date', k: 'from', b: 'TR' }); sh.box(202, 18, 9, 6, '至', { b: 'B' }); sh.box(211, 18, 40, 6, b.to, { t: 'date', k: 'to', b: 'BR' });
      [['元請名・事業者ID', 'moto'], ['監督員名', 'kantoku'], ['監理技術者名・主任技術者名', 'kanri'], ['監理技術者を補佐する者', 'hosa'], ['専門技術者名', 'senmon1'], ['', 'senmon1Koji'], ['専門技術者名', 'senmon2'], ['', 'senmon2Koji']].forEach(([t, k], n) => {
        const a = 28 + n * 5.4;
        if (t) L(0, a, 60, 5.4, t, { al: 'c' }); else { sh.box(0, a, 9, 5.4, '', { b: 'LB' }); L(9, a, 51, 5.4, '担当工事内容', { al: 'c' }); }
        V(60, a, 100, 5.4, k);
      });
      [['会長（統括安全衛生責任者）', 'kaicho'], ['元方安全衛生管理者', 'motokata'], ['副会長', 'fuku1'], ['副会長', 'fuku2'], ['書記', 'shoki']].forEach(([t, k], n) => { L(186, 28 + n * 5.4, 40, 5.4, t, { al: 'c' }); V(226, 28 + n * 5.4, 51, 5.4, k); });
      sh.box(186, 58, 91, 6, '※この書類は、下請負業者編成表に基づき、元請業者が作成する。', { b: '', al: 'l', pt: 5.6 });
      y = HEAD;
    }
    heads.forEach((t, c) => L(cx[c], y, cw[c], 11, t, { al: 'c', pt: 5.6 })); y += 11;
    const blanks = Math.max(0, (pi ? 0 : Math.min(cap, 8)) - rows.length), list = [...rows, ...Array.from({ length: blanks }, (_, k) => ({ s: {}, n: all.length + k, block: null }))];
    list.forEach((x, r) => {
      const a = y + r * RH, v = (c, k, o) => sh.box(cx[c], a, cw[c], RH, x.s[k], { al: 'l', pt: 6, k: `subs.${x.n}.${k}`, ...o });
      if (x.block == null) sh.box(cx[0], a, cw[0], RH, ''); else if (!r || list[r - 1].block !== x.block) { let e = r; while (list[e + 1]?.block === x.block) e++; sh.box(cx[0], a, cw[0], RH * (e - r + 1), String(x.block + 1), { va: e > r ? 't' : 'm' }); }   // 番号は、1次の会社ごとに1つ
      v(1, 'jisu', { al: 'c' }); v(2, 'name'); v(3, 'daihyo'); v(4, 'koji');
      sh.box(cx[5], a, cw[5], RH / 2, x.s.from, { t: 'date', k: `subs.${x.n}.from`, pt: 5.4, b: 'TLR' }); sh.box(cx[5], a + RH / 2, 6, RH / 2, '～', { pt: 5.4, b: 'BL' }); sh.box(cx[5] + 6, a + RH / 2, cw[5] - 6, RH / 2, x.s.to, { t: 'date', k: `subs.${x.n}.to`, pt: 5.4, b: 'BR' });
      sh.box(cx[6], a, cw[6], RH / 2, x.s.k1no, { k: `subs.${x.n}.k1no`, pt: 6, b: 'TLR', al: 'l' }); sh.box(cx[6], a + RH / 2, cw[6], RH / 2, x.s.k1toku, { t: 'pick', opts: ['一般', '特定'], k: `subs.${x.n}.k1toku`, pt: 5, b: 'BLR' });
      v(7, 'k2no'); v(8, 'anzen'); v(9, 'shunin'); sh.box(cx[10], a, cw[10], RH, x.s.tokuteiKoji, { t: 'pick', opts: UM, sep: '\n', pt: 5.4, k: `subs.${x.n}.tokuteiKoji` }); v(11, 'senmon'); v(12, 'senmonKoji');
    });
    return sh;
  });
}

// ── 作業員名簿 ──
const CONSENT = '本書面に記載した内容は、作業員名簿として安全衛生管理や労働災害発生時の緊急連絡・対応のために元請負業者に提示することについて、記載者本人は同意しています。';
const NOTE_L = '（注）１．※印欄には次の記号を入れる。', NOTE_L2 = '（注）２．作業主任者は作業を直接指揮する義務を負うので、同時に施工されている他の現場や、同一現場においても他の作業個所との作業主任者を兼務することは、法的に認められていないので、複数の選任としなければならない。';
const NOTE_R = `（注）３．各社別に作成するのが原則だが、リース機械等の運転者は一緒でもよい。
（注）４．資格・免許等の写しを添付することが望ましい。
（注）５．健康保険欄には、左欄に健康保険の名称（健康保険組合、協会けんぽ、建設国保、国民健康保険）を記載。上記の保険に加入しておらず、後期高齢者である等により、国民健康保険の適用除外である場合には、左欄に「適用除外」と記載。
（注）６．年金保険欄には、左欄に年金保険の名称（厚生年金、国民年金）を記載。各年金の受給者である場合は、左欄に「受給者」と記載。
（注）７．雇用保険欄には右欄に被保険者番号の下４けたを記載。（日雇労働被保険者の場合には左欄に「日雇保険」と記載）事業主である等により雇用保険の適用除外である場合には左欄に「適用除外」と記載。
（注）８．建設業退職金共済制度及び中小企業退職金共済制度への加入の有無については、それぞれの欄に「有」又は「無」と記載。
（注）９．安全衛生に関する教育の内容（例：雇入時教育、職長教育、建設用リフトの運転の業務に係る特別教育）については「雇入・職長特別教育」欄に記載。
（注）10．建設工事に係る知識及び技術又は技能に関する資格（例：登録○○基幹技能者、○級○○施工管理技士）を有する場合は、「免許」欄に記載。
（注）11．記載事項の一部について、別紙を用いて記載しても差し支えない。`;
// 年齢：入れてあればそれ、無ければ、作成日（無ければ今日）で計算
export function ageOf(p, on) {
  const a = S(p?.age).replace(/[\s　]*歳$/, '').normalize('NFKC'); if (a) return a;
  if (!isYmd(p?.birth)) return '';
  const d = isYmd(on) ? on : today(), n = +d.slice(0, 4) - +p.birth.slice(0, 4) - (d.slice(5) < p.birth.slice(5) ? 1 : 0);
  return n >= 0 && n < 130 ? String(n) : '';
}
export const PER = 8;
function meibo(b, st) {
  const all = Array.isArray(b?.people) ? b.people : [], count = Math.max(1, Math.ceil(all.length / PER));
  return Array.from({ length: count }, (_, pi) => {
    const sh = page(count > 1 ? `名簿${pi + 1}` : '作業員名簿', 'A3', { n: pi + 1, foot: `${FOOT}　${pi + 1}／${count}` }), T = tf(sh, 44, 40, .23695, .2255), V = vals(T, b);
    T.b(480, 40, 840, 64, '作　業　員　名　簿', { b: '', pt: 13, bold: 1 }); T.b(560, 64, 620, 78, '（', { b: '', al: 'r' }); V.d(620, 64, 720, 78, 'sakusei', { b: '' }); T.b(720, 64, 780, 78, '作成）', { b: '', al: 'l' });
    T.b(60, 78, 145, 107, '事業所の名称\n・現場ID', { b: '' }); V.v(149, 84, 305, 107, 'jigyosho', { b: 'B' }); T.b(60, 111, 145, 129, '所長名', { b: '' }); V.v(149, 111, 305, 129, 'shocho', { b: 'B' });
    T.b(345, 96, 545, 142, CONSENT, { b: '', al: 'l', pt: 5.8 });
    T.b(944, 64, 1060, 107, '元請\n確認欄'); T.b(1060, 64, 1213, 107, st?.元請確認欄, { t: 'seal' }); T.b(1040, 109, 1095, 125, '提出日', { b: '' }); V.d(1095, 109, 1213, 125, 'teishutsu', { b: '' });
    T.b(620, 134, 700, 161, '一次会社名\n・事業者ID', { b: '' }); V.v(706, 138, 879, 161, 'ichiji', { b: 'B' }); T.b(955, 134, 985, 147.5, '（', { b: '', al: 'r' }); V.v(985, 134, 1005, 147.5, 'jisu', { b: '', al: 'c' }); T.b(1005, 134, 1056, 147.5, '）次会社名', { b: '', al: 'l' }); T.b(955, 147.5, 1056, 161, '・事業者ID', { b: '' }); V.v(1060, 138, 1213, 161, 'kaisha', { b: 'B' });
    const x = [44, 75, 223, 275, 305, 436, 525, 615, 705, 821, 944, 1060, 1213], h = 186, L = (a, y1, z, y2, t, o) => T.L(x[a], y1, x[z], y2, t, { al: 'c', ...o });
    L(0, h, 1, 245, '番\n号'); L(1, h, 2, 205, 'ふりがな'); L(1, 205, 2, 221, '氏名'); L(1, 221, 2, 245, '技能者ID'); L(2, h, 3, 245, '職種'); L(3, h, 4, 245, '※'); L(4, h, 5, 213, '生年月日'); L(4, 213, 5, 245, '年齢');
    L(5, h, 7, 205, '健康保険'); L(5, 205, 7, 221, '年金保険'); L(5, 221, 7, 245, '雇用保険'); L(7, h, 8, 213, '建設業退職金\n共済制度', { pt: 5.6 }); L(7, 213, 8, 245, '中小企業退職金\n共済制度', { pt: 5.6 });
    L(8, h, 11, 213, '教育・資格・免許'); L(8, 213, 9, 245, '雇入・職長\n特別教育'); L(9, 213, 10, 245, '技能講習'); L(10, 213, 11, 245, '免許'); L(11, h, 12, 213, '入場年月日'); L(11, 213, 12, 245, '受入教育\n実施年月日');
    for (let r = 0; r < PER; r++) {
      const n = pi * PER + r, p = all[n] || {}, y = 245 + r * 54.1, W = vals(T, p, `people.${n}.`), t3 = k => y + 54.1 * k / 3, t2 = k => y + 54.1 * k / 2;
      T.b(x[0], y, x[1], t3(3), String(n + 1)); W.v(x[1], y, x[2], t3(1), 'kana', { pt: 5.6 }); W.v(x[1], t3(1), x[2], t3(2), 'name', { pt: 7 }); W.v(x[1], t3(2), x[2], t3(3), 'id', { pt: 5.6 });
      W.v(x[2], y, x[3], t3(3), 'shoku', { al: 'c' }); W.v(x[3], y, x[4], t3(3), 'kigo', { al: 'c' }); W.d(x[4], y, x[5], t2(1), 'birth');
      T.b(x[4], t2(1), x[5] - 40, t2(2), ageOf(p, b.sakusei), { al: 'r', b: 'TBL', k: `people.${n}.age` }); T.b(x[5] - 40, t2(1), x[5], t2(2), '歳', { al: 'l', b: 'TBR' });
      W.v(x[5], y, x[6], t3(1), 'kenko', { pt: 6 }); T.b(x[6], y, x[7], t3(1), '', { diag: 1 }); W.v(x[5], t3(1), x[6], t3(2), 'nenkin', { pt: 6 }); T.b(x[6], t3(1), x[7], t3(2), '', { diag: 1 }); W.v(x[5], t3(2), x[6], t3(3), 'koyo', { pt: 6 }); W.v(x[6], t3(2), x[7], t3(3), 'koyoNo', { pt: 6, al: 'c' });
      W.v(x[7], y, x[8], t2(1), 'kentai', { al: 'c' }); W.v(x[7], t2(1), x[8], t2(2), 'chutai', { al: 'c' }); W.v(x[8], y, x[9], t3(3), 'tokubetsu', { pt: 6 }); W.v(x[9], y, x[10], t3(3), 'ginokoshu', { pt: 6 }); W.v(x[10], y, x[11], t3(3), 'menkyo', { pt: 6 });
      W.d(x[11], y, x[12], t2(1), 'nyujo'); W.d(x[11], t2(1), x[12], t2(2), 'ukeire');
    }
    const o = { b: '', al: 'l', va: 't', pt: 5.2 };
    T.b(44, 680, 800, 694, NOTE_L, { ...o, va: 'm' }); T.b(44, 694, 800, 734, KIGO.map(([k, t]) => `${k}…${t}`).join('　　'), { ...o, pt: 5.6 }); T.b(44, 736, 800, 770, NOTE_L2, o); T.b(815, 680, 1213, 868, NOTE_R, { ...o, pt: 4.6 });
    return sh;
  });
}

// ── チェックリスト（A4 横）──
const INDENT = new Map(TAISEI_CHECK.flatMap(([sec, rows]) => rows.map(([n, item]) => [`${sec}\n${S(item)}`, n])));
function taiseichk(b) {
  const rows = (Array.isArray(b?.rows) ? b.rows : []).filter(r => r && [r.sec, r.item, r.biko].some(v => S(v))), cw = [158, 17, 102], PTS = 7, W = 277, pages = [];
  let sh, y;
  const lines = (t, w) => fitText(t, w, 1e4, PTS).lines.length, LH = PTS * .35278 * 1.18, high = r => Math.max(6, Math.ceil((Math.max(lines(r.item, cw[0] - 8), lines(r.biko, cw[2])) * LH + 1.6) * 10) / 10);
  const open = first => { sh = page('', 'A4', { n: pages.length + 1 }); pages.push(sh); y = 0; if (first) { sh.box(60, 0, 157, 9, '施工体制台帳等のチェックリスト', { b: '', pt: 13, bold: 1 }); sh.box(0, 11, 22, 6.5, '工事名', { lab: 1, pt: 7 }); sh.box(22, 11, 120, 6.5, b.koji, { al: 'l', k: 'koji', pt: 7 }); sh.box(142, 11, 22, 6.5, '確認日', { lab: 1, pt: 7 }); sh.box(164, 11, 42, 6.5, b.sakusei, { t: 'date', k: 'sakusei', pt: 7 }); sh.box(206, 11, 22, 6.5, '確認した人', { lab: 1, pt: 7 }); sh.box(228, 11, 49, 6.5, b.kakunin, { al: 'l', k: 'kakunin', pt: 7 }); y = 20; } };
  const head = t => { sh.box(0, y, W, 6.5, t, { b: '', al: 'l', pt: 8, bold: 1 }); y += 6.5; ['チェックポイント', '結果', '備考'].forEach((v, c) => sh.box([0, cw[0], cw[0] + cw[1]][c], y, cw[c], 5.5, v, { pt: 7 })); y += 5.5; };
  open(true); let sec = null;
  const src = (Array.isArray(b?.rows) ? b.rows : []);
  for (const r of rows) {
    const n = src.indexOf(r), H = Math.min(high(r), 165), t = S(r.sec) || sec || '', turn = t !== sec;
    if (y + H + (turn ? 12 : 0) > 183) { open(); head(turn ? t : `${t}（続き）`); } else if (turn) { if (sec != null) y += 3; head(t); }
    sec = t;
    const sub = 4 * (INDENT.get(`${t}\n${S(r.item)}`) ?? (/^[・①-⑳]/.test(S(r.item)) ? 1 : 0));                  // 字下げは、元の表と同じ
    if (sub) sh.box(0, y, sub, H, '', { b: 'TLB' });
    (sh.meta = sh.meta || []).push([`rows.${n}.sec`, t]);
    sh.box(sub, y, cw[0] - sub, H, r.item, { al: 'l', pt: PTS, k: `rows.${n}.item`, b: sub ? 'TBR' : 'TRBL' }); sh.box(cw[0], y, cw[1], H, r.kekka, { pt: 9, k: `rows.${n}.kekka` }); sh.box(cw[0] + cw[1], y, cw[2], H, r.biko, { al: 'l', pt: PTS, k: `rows.${n}.biko` });
    y = Math.round((y + H) * 10) / 10;
  }
  pages.forEach((p, n) => { p.name = pages.length > 1 ? `チェックリスト${n + 1}` : 'チェックリスト'; p.foot = `出典：国土交通省「施工体制台帳等のチェックリスト」　${n + 1}／${pages.length}`; });
  return pages;
}

// ── 掲示文（A4 縦）──
export const KEIJI_BUN = `今回、下請負人として貴社に施工を分担していただく建設工事については、建設業法（昭和２４年法律第１００号）第２４条の８第１項の規定により、施工体制台帳を作成しなければならないこととされています。
この建設工事の下請負人（貴社）は、その請け負った建設工事を他の建設業を営む者（建設業の許可を受けていない者を含みます。）に請け負わせたときは、
①　建設業法第２４条の８第２項の規定により、遅滞なく、建設業法施行規則（昭和２４年建設省令第１４号）第１４条の４第１項に規定する再下請負通知書を当社あてに次の場所まで提出しなければなりません。また、一度通知いただいた事項や書類に変更が生じたときも、変更の年月日を付記して遅滞なく同様の通知書を提出しなければなりません。
②　貴社が他の者に工事を請け負わせた時は、その者に対してこの書面を複写し交付して、「さらに他の者に工事を請け負わせたときは、作成建設業者に対する①の通知書の提出と、その者に対するこの書面の写しの交付が必要である」旨を伝えなければなりません。`;
function keiji(b) {
  const sh = page('掲示', 'A4T');
  sh.box(15, 14, 160, 14, b.atena, { b: '', pt: 20, bold: 1, k: 'atena' });
  sh.box(12, 38, 166, 160, S(b.bun).split('\n').map(t => (/^[①-⑳　・]/.test(t) || !t ? t : `　${t}`)).join('\n'), { b: '', al: 'l', va: 't', pt: 13.5, k: 'bun' });
  sh.box(12, 206, 62, 12, '作成建設業者の商号', { b: '', al: 'l', pt: 13 }); sh.box(74, 206, 104, 12, b.shogo, { b: 'B', al: 'l', pt: 14, k: 'shogo' });
  sh.box(12, 222, 62, 24, '再下請負通知書の\n提出場所', { b: '', al: 'l', pt: 13 }); sh.box(74, 222, 104, 24, b.basho, { b: 'B', al: 'l', pt: 13, k: 'basho' });
  sh.frame(4, 4, 182, 254, 'M'); sh.foot = '出典：国土交通省「施工体制台帳等のチェックリスト」の文案';
  return [sh];
}

const PAGES = { daicho, saishita, taikeizu: b => (b?.keishiki === '表形式' ? hyo(b) : juso(b)), meibo, taiseichk, keiji };
export const isTaisei = key => !!TAISEI_TPL[key];
// st：押印欄に入れた名前（作業員名簿の、元請確認欄）
export const taiseiPages = (key, b, st) => PAGES[key](b || {}, st).map(sh => snap(sh));
export const taiseiHtml = (site, doc, rev) => pagesHtml(taiseiPages(doc.tpl, (rev || doc.cur)?.body, (rev || doc.cur)?.stamps));

// 渡す前の確認：欄に入りきらない所
export function taiseiChecks(key, b) {
  const names = {}, walk = (fs, p) => { for (const f of fs) { if (f.type === 'list') walk(f.fields, `${p}${f.k}.*.`); else if (f.type === 'table') walk(f.cols, `${p}${f.k}.*.`); else names[p + f.k] = f.label; } };
  walk(TAISEI_TPL[key].fields, '');
  return gridOver(taiseiPages(key, b)).map(x => { const n = /\.(\d+)\./.exec(x.k); return { lv: 'warn', text: `${n ? `${+n[1] + 1}件目の` : ''}「${names[x.k.replace(/\.\d+\./, '.*.')] || x.k}」が長く、字を小さくしても欄に入りきりません。` }; });
}

// ── 下書き ──
const lines = v => S(v).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
// この現場の、施工体制の資料に入れた下請負人（会社名ごとに1つ。空欄は、ほかの資料に入っている値で埋める）
export function subsOf(site) {
  const by = new Map(), put = s => { const n = S(s?.name); if (!n) return; const o = by.get(n) || {}; for (const [k, v] of Object.entries(s)) if (S(v) && !S(o[k])) o[k] = v; by.set(n, o); };
  for (const d of [...(site.docs || [])].reverse()) if (['daicho', 'taikeizu', 'saishita'].includes(d.tpl)) for (const s of Array.isArray(d.cur?.body?.subs) ? d.cur.body.subs : []) put(d.tpl === 'saishita' ? { jisu: '2', ...s } : d.tpl === 'daicho' ? { jisu: '1', ...s } : s);
  for (const n of lines(site.info?.kyoryoku)) put({ name: n, jisu: '1' });
  return [...by.values()];
}
const KEEP = { daicho: ['kaisha', 'k1gyo', 'k1dai', 'k1toku', 'k1no', 'k1date', 'k2gyo', 'k2dai', 'k2toku', 'k2no', 'k2date', 'motoName', 'motoAddr', 'shitaName', 'shitaAddr', 'kenko', 'nenkin', 'koyo', 'moEi', 'moKenko', 'moNenkin', 'moKoyo', 'siEi', 'siKenko', 'siNenkin', 'siKoyo'] };
export function taiseiBody(key, site, b) {
  const i = site.info || {}, own = sekoshaOf(i), subs = subsOf(site), first = k => (site.docs || []).filter(d => d.tpl === k).at(-1)?.cur?.body || {}, now = today();
  const pick = f => Object.fromEntries(f.fields.map(x => [x.k, '']));
  const copy = (k, l) => { const f = TAISEI_TPL[key].fields.find(x => x.k === k); return (l.length ? l : [{}]).map(s => { const o = pick(f); for (const n of Object.keys(o)) if (S(s[n])) o[n] = s[n]; return o; }); };
  if (key === 'daicho') {
    for (const k of KEEP.daicho) b[k] = first('daicho')[k] || '';
    Object.assign(b, { sakusei: now, kaisha: b.kaisha || own, jigyosho: S(i.genba), koji: S(i.koji), hacchu: S(i.kyaku), from: i.from || '', to: i.to || '' });
    const t = first('taikeizu'); b.kantoku = t.kantoku || ''; b.kanri = t.kanri || ''; b.hosa = t.hosa || '';
    b.subs = copy('subs', subs.filter(s => S(s.jisu || '1') === '1'));
  } else if (key === 'taikeizu') {
    const t = first('daicho');
    Object.assign(b, { keishiki: '樹状図', hacchu: S(i.kyaku), koji: S(i.koji), from: i.from || '', to: i.to || '', moto: t.kaisha || own });
    for (const k of ['kantoku', 'kanri', 'hosa', 'senmon1', 'senmon1Koji', 'senmon2', 'senmon2Koji']) b[k] = t[k] || '';
    b.subs = copy('subs', subs).map(s => ({ ...s, jisu: s.jisu || '1' }));
  } else if (key === 'saishita') {
    Object.assign(b, { sakusei: now, chumon: S(i.kyaku), kaisha: own, koji: S(i.koji), from: i.from || '', to: i.to || '' });
    const t = first('daicho'); for (const k of ['k1gyo', 'k1dai', 'k1toku', 'k1no', 'k1date', 'k2gyo', 'k2dai', 'k2toku', 'k2no', 'k2date', 'kenko', 'nenkin', 'koyo']) b[k] = t[k] || '';
    b.subs = copy('subs', subs);
  } else if (key === 'meibo') {
    Object.assign(b, { sakusei: now, jigyosho: S(i.genba), ichiji: own });
    b.people = copy('people', [...new Set((site.daily || []).flatMap(d => (d.workers || []).map(w => S(w?.name))).filter(Boolean))].map(name => ({ name })));
  } else if (key === 'taiseichk') {
    Object.assign(b, { sakusei: now, koji: S(i.koji) });
    b.rows = TAISEI_CHECK.flatMap(([sec, rows]) => rows.map(([, item, biko]) => ({ sec, item, kekka: '', biko })));
  } else if (key === 'keiji') Object.assign(b, { atena: '下請負人となった皆様へ', bun: KEIJI_BUN, shogo: own, basho: ['工事現場内', S(i.genba)].filter(Boolean).join('\n') });
  return b;
}
