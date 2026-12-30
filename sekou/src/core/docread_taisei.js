// 施工体制台帳・再下請負通知書・施工体系図・作業員名簿を、見出しの文字と位置で読む（国の様式も、配置の違う会社の様式も）
import { guessMapping } from './table.js';
import { S, canon, Grid, datesIn, dateOf, blank, isChoice, pick, textOf } from './docread_cells.js';
import { UM, HOKEN, SEN, DAI, TOKU } from './taisei_fields.js';

// 見出し → 項目。人の名前の欄（PERSON）は、その右か下にある「資格内容」「権限…」「担当工事内容」の持ち主になる
const PERSON = [['hKantoku', /^発注者の?監督員名?$/], ['kantoku', /^監督員名?$/], ['genba', /^現場代理人名?$/], ['kanri', /^(監理技術者名?(主任技術者名?)?|主任技術者名?監理技術者名?)$/], ['hosa', /^監理技術者(補佐|を補佐する者)名?$/], ['shunin', /^主任技術者名?$/], ['senmon', /^専門技術者名?$/], ['anzen', /^安全衛生責任者名?$/], ['suishin', /^安全衛生推進者名?$/], ['koyoKanri', /^雇用管理責任者名?$/]];
const LABEL = [['name', /^(会社名|商号又?は?名称|企業名)$/], ['jigyosho', /^(事業所名|事業所の名称)$/], ['moto', /^元請(名称|名|会社名)$/], ['chumon', /^直近上位注文者名?$/], ['daihyo', /^代表者(氏)?名$/], ['addr', /^住所(電話番号|tel)?$/], ['koji', /^工事名称?(及び工事内容|工事内容)?$/], ['hacchu', /^発注者名(及び住所|住所)?$/], ['keiyaku', /^(注文者との)?契約(年月)?日$/], ['koki', /^工期$/],
  ['tokutei', /^(1号|一号)?特定技能外国人の?従事の?状況$/], ['gino', /^外国人技能実習生の?従事の?状況$/], ['x', /^外国人建設就労者の?従事の?状況$/], ['shikaku', /^資格内容$/], ['ken', /^権限及び意見(の)?申出方法$/], ['tan', /^担当工事内容$/],
  ['x', /^(建設業の許可|許可業種|施工に必要な許可業種|許可番号|許可更新年月日|許可年月日|健康保険等の加入状況|保険加入の?|健康保険|厚生年金保険|年金保険|雇用保険|事業所整理記号等|営業所の名称|区分|名称|元請契約|下請契約|契約営業所|自社に関する事項|作成年月日|会長|副会長|統括安全衛生責任者|元方安全衛生管理者|書記|工事|工事内容|一般特定の別|特定専門工事の該当|特定専門工事該当)$/]];
const find = (list, t) => list.find(([, re]) => re.test(t))?.[0] || '';
const isLabel = c => typeof c.v === 'string' && !!(find(PERSON, c.t) || find(LABEL, c.t) || /^(再)?下請負(人に関する事項|関係)$/.test(c.t));
const one = x => (x ? textOf(x.v) : '');

// 1社分（台帳の左半分・右半分・再下請の左右）を読む。x0〜x1 は列の範囲、y0 はその上の行
function company(G, x0, x1, y0 = 0) {
  const cells = G.cells.filter(c => c.c >= x0 && c.c < x1 && c.r >= y0), o = {}, put = (k, v) => { if (S(v) && !S(o[k])) o[k] = v; };
  const right = (c, opt) => G.right(c, { stop: isLabel, x1, ...opt }), text = c => one(right(c, { skip: x => isChoice(x.v) })[0]), on = re => cells.filter(c => typeof c.v === 'string' && re.test(c.t));
  const men = cells.filter(c => typeof c.v === 'string').map(c => ({ c, k: find(PERSON, c.t) })).filter(x => x.k), senmon = men.filter(x => x.k === 'senmon').sort((a, b) => a.c.r - b.c.r || a.c.c - b.c.c); senmon.forEach((x, n) => { x.k = `senmon${n + 1}`; });
  const owner = c => { const l = men.filter(m => m.c.r <= c.r2 && m.c.c <= c.c), x = Math.max(...l.map(m => m.c.c)); return l.filter(m => m.c.c === x).sort((a, b) => b.c.r - a.c.r)[0]?.k; };
  for (const { c, k } of men) { put(k, text(c)); const s = right(c, { all: true }).find(x => isChoice(x.v)); if (s) put(`${k}Sen`, pick(s.v, SEN)); }
  // 契約営業所（元請契約・下請契約の、名称と住所）と、保険の見出し
  const place = on(/^名称$/).find(n => on(/^住所$/).some(a => a.r === n.r)), addrHead = place && on(/^住所$/).find(a => a.r === place.r), hoken = on(/^健康保険$/).filter(h => on(/^雇用保険$/).some(k => k.r === h.r)).sort((a, b) => a.r - b.r);
  const under = (head, row) => cells.find(c => c.r <= row.r2 && c.r2 >= row.r && c.c <= head.c2 && c.c2 >= head.c && !isLabel(c) && !blank(c.v));
  if (place) for (const [re, p] of [[/^元請契約$/, 'moto'], [/^下請契約$/, 'shita']]) { const row = on(re).filter(c => c.r > place.r).sort((a, b) => a.r - b.r)[0]; if (row) { put(`${p}Name`, one(under(place, row))); put(`${p}Addr`, one(under(addrHead, row))); } }
  hoken.forEach(h => {
    const heads = [['kenko', h], ['nenkin', on(/^(厚生)?年金保険$/).find(c => c.r === h.r)], ['koyo', on(/^雇用保険$/).find(c => c.r === h.r)]], ei = on(/^営業所の名称$/).find(c => c.r === h.r);
    if (!ei) { for (const [k, c] of heads) if (c) { const v = G.below(c, { stop: isLabel, max: 3 }); if (v) put(k, pick(v.v, HOKEN)); } return; }
    const rows = [[/^元請契約$/, 'mo'], [/^下請契約$/, 'si']].map(([re, p]) => [on(re).filter(c => c.r > h.r).sort((a, b) => a.r - b.r)[0], p]).filter(x => x[0]);
    if (!rows.length) rows.push([{ r: h.r2 + 1, r2: h.r2 + 1 }, 'ho']);
    for (const [row, p] of rows) for (const [k, c] of [['Ei', ei], ...heads.map(([n, x]) => [n[0].toUpperCase() + n.slice(1), x])]) if (c) put(p + k, one(under(c, row)));
  });
  // 許可（2業種まで）：見出しの下を、番号の欄（大臣・知事・第○号）の段ごとに読む
  const gyo = on(/^(施工に必要な)?許可業種$/)[0], ban = gyo && on(/^許可番号$/).find(c => c.r === gyo.r), hi = gyo && on(/^許可(更新)?年月日$/).find(c => c.r === gyo.r);
  if (ban) {
    const low = Math.min(...cells.filter(c => isLabel(c) && c.r > gyo.r2 && c.c <= gyo.c2).map(c => c.r), 1e9), area = cells.filter(c => c.r > ban.r2 && c.r < low), inc = (c, h) => c.c <= h.c2 && c.c2 >= h.c, bands = [];
    for (const c of area.filter(x => inc(x, ban) || inc(x, gyo)).sort((a, b) => a.r - b.r)) { const b = bands.at(-1); if (b && c.r <= b.r2) b.r2 = Math.max(b.r2, c.r2); else bands.push({ r: c.r, r2: c.r2 }); }
    bands.slice(0, 2).forEach((b, n) => {
      const l = area.filter(c => c.r <= b.r2 && c.r2 >= b.r), k = `k${n + 1}`, num = l.filter(c => inc(c, ban)).sort((x, y) => x.c - y.c), g = l.find(c => inc(c, gyo)), all = num.map(c => S(c.v)).join(' ');
      if (g && !blank(g.v)) put(`${k}gyo`, one(g)); put(`${k}dai`, pickIn(all, DAI)); put(`${k}toku`, pickIn(all, TOKU) || (/[（(]\s*(特|般)/.exec(all) ? { 特: '特定', 般: '一般' }[/[（(]\s*(特|般)/.exec(all)[1]] : ''));
      const no = num.filter(c => !isChoice(c.v)).map(c => S(c.v)).join(' ').replace(/[（(]\s*(特|般)\s*(定|般)?\s*([-－ー―‐−])/g, ' $1$3').replace(/[■☑✓✔●◎○□☐]?\s*(国土交通)?(大\s*臣|知\s*事)(\s*許可)?|[■☑✓✔●◎○□☐]?\s*(特\s*定|一\s*般)/g, ' ').replace(/^[\s　]*第|号[\s　]*$/g, ' ').replace(/[）)]\s*第?/g, ' ').replace(/^[\s　・･/／|]+/, '').replace(/^[\s　]*第/, ''); if (/[0-9０-９A-Za-z一-龠]/.test(no.replace(/第|号/g, ''))) put(`${k}no`, S(no.replace(/[ 　]+/g, ' ')));
      const d = hi && l.filter(c => inc(c, hi)).map(c => dateOf(c.v)).find(Boolean); put(`${k}date`, d);
    });
  }
  for (const c of cells) {
    const k = typeof c.v === 'string' && find(LABEL, c.t); if (!k || k === 'x') continue;
    if (k === 'addr' && addrHead === c) continue;
    if (k === 'koki') { const l = G.rightAll(c, isLabel, x1, 1).sort((a, b) => a.r - b.r || a.c - b.c), t = l.map(x => S(x.v)).join('\n').normalize('NFKC'), d = datesIn(t), to = datesIn(t.split('至')[1] || '')[0]; put('from', /自/.test(t) ? datesIn(t.split('至')[0])[0] : d[0]); put('to', to || (/自|至/.test(t) ? '' : d[1])); continue; }
    if (k === 'keiyaku') { put(k, right(c, { all: true }).map(x => dateOf(x.v)).find(Boolean)); continue; }
    if (k === 'tokutei' || k === 'gino') { const v = right(c, { all: true }).find(x => isChoice(x.v)); if (v) put(k, pick(v.v, UM)); continue; }
    if (k === 'shikaku' || k === 'ken' || k === 'tan') { const w = owner(c); if (w) put(w + { shikaku: 'Shikaku', ken: 'Ken', tan: 'Koji' }[k], text(c)); continue; }
    put(k, text(c) || (['name', 'jigyosho', 'moto', 'chumon'].includes(k) ? one(right(c, { slack: 1 })[0]) : ''));
  }
  if (o.senmon1) for (const k of ['', 'Shikaku', 'Koji']) if (o[`senmon1${k}`]) o[`senmon${k}`] = o[`senmon1${k}`];
  return o;
}
const pickIn = (t, opts) => { const on = opts.filter(o => new RegExp(`[■☑✓✔●◉◎○〇レ]\\s*(国土交通)?${o.split('').join('\\s*')}`).test(t)); return on.length === 1 ? on[0] : opts.filter(o => t.replace(/[\s　]/g, '').includes(o)).length === 1 ? opts.find(o => t.replace(/[\s　]/g, '').includes(o)) : ''; };
const topDate = (G, x1 = 1e9) => { const l = G.cells.filter(c => c.r < 6 && c.c < x1 && !G.cells.some(q => q !== c && q.r === c.r && isLabel(q) && q.c < c.c)); return l.map(c => dateOf(c.v)).find(Boolean) || ''; };

// シートの一部（行 y0〜y1、列 x0〜x1）だけを残す
const part = (s, y0, y1, x0 = 0, x1 = 1e9) => new Grid({ rows: s.rows.map((r, n) => (n < y0 || n >= y1 ? [] : r.map((v, c) => (c >= x0 && c < x1 ? v : '')))), merges: s.merges });
const SUBHEAD = /^(再)?下請負(人に関する事項|関係)$/;
function daicho(tpl, sheets) {
  const out = {}, subs = [], main = m => { if (m.name) { m.kaisha = m.name; delete m.name; } for (const [k, v] of Object.entries(m)) if (S(v) && !S(out[k])) out[k] = v; }, sub = b => { if (b.name || b.daihyo || b.shunin) subs.push(b); };
  for (const s of sheets) {
    const G0 = new Grid(s), hs = G0.cells.filter(c => typeof c.v === 'string' && SUBHEAD.test(c.t)).sort((a, b) => a.r - b.r || a.c - b.c), under = hs[0] && !G0.cells.some(c => isLabel(c) && c.c2 < Math.min(...hs.map(h => h.c)) && c.r >= hs[0].r);
    // 下請負人の欄が2つ以上あるとき・元請の欄の下にあるとき：見出しごとに、範囲を分けて読む
    if (hs.length > 1 || (under && G0.cells.some(c => isLabel(c) && c.r < hs[0].r))) {
      const x0 = Math.min(...hs.map(h => h.c)), M = under ? part(s, 0, hs[0].r) : part(s, 0, 1e9, 0, x0), m = company(M, 0, 1e9); if (!m.sakusei) m.sakusei = topDate(M); main(m);
      for (const h of hs) { const y1 = Math.min(1e9, ...hs.filter(q => q.r > h.r + 1 && q.c <= h.c2 && q.c2 >= h.c).map(q => q.r)), x1 = Math.min(1e9, ...hs.filter(q => q.c > h.c2 && Math.abs(q.r - h.r) < 2).map(q => q.c)); sub(company(part(s, h.r, y1, h.c, x1), 0, 1e9)); }
      continue;
    }
    const G = G0, head = G.cells.find(c => typeof c.v === 'string' && /^(再)?下請負(人に関する事項|関係)$/.test(c.t)), left = head && G.cells.some(c => isLabel(c) && c.c2 < head.c && c.r >= head.r), x = head ? (left ? Math.max(...G.cells.filter(c => isLabel(c) && c.c2 < head.c).map(c => c.c2)) + 1 : 0) : 1e9;
    // 右半分の始まり：見出しより左にある、右半分の最初の見出しの列
    const cut = !left ? x : Math.min(head.c, ...G.cells.filter(c => isLabel(c) && c.r > head.r && c.c >= x).map(c => c.c));
    if (x !== 0) { const m = company(G, 0, cut); if (!m.sakusei) m.sakusei = topDate(G, cut); main(m); }
    if (head) { sub(company(G, left ? cut : 0, 1e9, left ? 0 : head.r)); }
  }
  if (subs.length) out.subs = subs;
  return out;
}

function taikeizu(sheets, notes) {
  const out = {}, subs = [];
  for (const s of sheets) {
    const G = new Grid(s), heads = G.cells.filter(c => typeof c.v === 'string' && /^(会社名|企業名|下請会社名)$/.test(c.t));
    // 表形式：1行に1社
    const COLS = [{ k: 'jisu', label: '請負次数', alias: ['次数'] }, { k: 'name', label: '企業名・事業者ID', alias: ['企業名', '会社名', '会社名・事業者ID'] }, { k: 'daihyo', label: '代表者氏名', alias: ['代表者名'] }, { k: 'koji', label: '工事内容' }, { k: 'k1no', label: '建設業許可番号1', alias: ['許可番号', '建設業許可番号'] }, { k: 'k2no', label: '建設業許可番号2' }, { k: 'anzen', label: '安全衛生責任者' }, { k: 'shunin', label: '主任技術者' }, { k: 'senmon', label: '専門技術者' }];
    const rowAt = s.rows.findIndex(r => { const m = guessMapping(r, COLS); return [m.name, m.daihyo, m.shunin].every(i => i >= 0); }), side = h => G.cells.find(c => c.c2 === h.c - 1 && c.r <= h.r2 && c.r2 >= h.r && typeof c.v === 'string' && /^工事(内容)?$/.test(c.t)), x0 = heads.length ? Math.min(...heads.map(c => side(c)?.c ?? c.c)) : 1e9;
    const m0 = company(G, 0, rowAt >= 0 ? 1e9 : Math.max(1, ...G.cells.filter(c => isLabel(c) && c.c2 < x0 && !/^工事$/.test(c.t)).map(c => c.c2 + 1), Math.min(x0, 1e9)), 0), top = company(G, 0, 1e9, 0);
    if (rowAt >= 0) { delete m0.anzen; delete m0.shunin; for (const k of ['daihyo']) delete m0[k]; }
    const main = { ...m0, from: top.from, to: top.to }; if (x0 < 1e9 && rowAt < 0) { const k = G.cells.filter(c => /^工期$/.test(c.t)).sort((a, b) => a.r - b.r)[0]; if (k && heads.some(h => h.r < k.r)) { main.from = ''; main.to = ''; } }
    for (const [k, re] of [['kaicho', /^(会長)?統括安全衛生責任者$/], ['motokata', /^元方安全衛生管理者$/], ['shoki', /^書記$/]]) { const c = G.cells.find(q => typeof q.v === 'string' && re.test(q.t)); if (c) main[k] = one(G.right(c, { stop: isLabel, x1: x0 })[0]) || one(G.below(c, { stop: isLabel, max: 2 })); }
    const fuku = G.cells.filter(q => typeof q.v === 'string' && /^副会長$/.test(q.t)).flatMap(c => G.right(c, { stop: isLabel, x1: Math.min(x0, 1e9), all: true })).map(one); [main.fuku1, main.fuku2] = fuku;
    for (const k of ['hacchu', 'koji', 'moto', 'kantoku', 'kanri', 'hosa', 'senmon1', 'senmon1Koji', 'senmon2', 'senmon2Koji', 'from', 'to', 'kaicho', 'motokata', 'fuku1', 'fuku2', 'shoki']) if (S(main[k]) && !S(out[k])) out[k] = main[k];
    if (rowAt >= 0) {
      out.keishiki = '表形式'; const m = guessMapping(s.rows[rowAt], COLS), ki = s.rows[rowAt].findIndex(v => canon(v) === '工期'), to = s.rows[rowAt].length;
      for (let r = rowAt + 1; r < s.rows.length; r++) {
        const row = s.rows[r], v = k => (m[k] >= 0 && !blank(row[m[k]]) ? textOf(row[m[k]]) : ''); if (!v('name')) continue;
        const end = ki < 0 ? to : Math.min(to, ...Object.values(m).filter(i => i > ki)), d = ki < 0 ? [] : datesIn([row, s.rows[r + 1] || []].flatMap(q => q.slice(ki, end)).map(S).join('\n'));
        subs.push({ jisu: S(v('jisu')).normalize('NFKC').replace(/\D/g, '') || '1', name: v('name'), daihyo: v('daihyo'), koji: v('koji'), k1no: v('k1no'), k2no: v('k2no'), anzen: v('anzen'), shunin: v('shunin'), senmon: v('senmon'), from: d[0] || '', to: d[1] || '' });
      }
      continue;
    }
    // 樹状図：「会社名」の枠ごと。次数は、枠の列（左から1次・2次…）
    const xs = [...new Set(heads.map(c => c.c))].sort((a, b) => a - b), start = xs.map(x => Math.min(...heads.filter(h => h.c === x).map(h => side(h)?.c ?? x)));
    const boxes = heads.map(h => {
      const lv = xs.indexOf(h.c), next = Math.min(...heads.filter(q => q.c === h.c && q.r > h.r).map(q => q.r), 1e9), a = start[lv], z = start[lv + 1] ?? 1e9, sub = new Grid({ rows: s.rows.map((r, n) => (n < h.r || n >= next ? [] : r.map((v, c) => (c >= a && c < z ? v : '')))), merges: s.merges }), o = company(sub, a, z, h.r);
      const k = sub.cells.find(c => typeof c.v === 'string' && /^工事(内容)?$/.test(c.t)); if (k && !o.koji) o.koji = one(sub.right(k, { stop: isLabel })[0] && k.c > h.c - 1 ? sub.right(k, { stop: isLabel })[0] : sub.below(k, { stop: isLabel, max: 2 }));
      const toku = sub.cells.find(c => /^一般特定の別$/.test(c.t)); if (toku) o.k1toku = sub.right(toku, { stop: isLabel }).map(x => pick(x.v, TOKU))[0] || '';
      const ban = sub.cells.find(c => /^(建設業)?許可番号$/.test(c.t)); if (ban && !o.k1no) o.k1no = one(sub.right(ban, { stop: isLabel, skip: x => isChoice(x.v) })[0]);
      const tk = sub.cells.find(c => /^特定専門工事の?該当$/.test(c.t)); if (tk) o.tokuteiKoji = sub.right(tk, { stop: isLabel }).map(x => pick(x.v, UM))[0] || '';
      return { r: h.r, end: next, lv, o: { ...o, jisu: String(Math.min(4, lv + 1)) } };
    }).filter(b => b.o.name);
    const walk = (lv, r0, r1) => { for (const b of boxes.filter(x => x.lv === lv && x.r >= r0 && x.r < r1 && !x.done).sort((p, q) => p.r - q.r)) { b.done = true; subs.push(b.o); const nx = Math.min(r1, ...boxes.filter(x => x.lv === lv && x.r > b.r).map(x => x.r)); walk(lv + 1, b.r, nx); } };
    walk(0, 0, 1e9); for (const b of boxes) if (!b.done) subs.push(b.o);
    if (boxes.length) { out.keishiki = '樹状図'; notes.push('下請負人の次数と上下の関係は、枠の位置（左の列から1次・2次…）で決めました。つながりの線は読めないため、確かめてください。'); }
  }
  if (subs.length) out.subs = [...new Map(subs.map(x => [JSON.stringify(x), x])).values()];
  return out;
}

// 作業員名簿：見出しの段の並びと、1人分の行の並びを合わせて読む
const MAN = [['kana', /^(ふりがな|フリガナ)$/], ['name', /^氏名$/], ['id', /^技能者id$/], ['shoku', /^職種$/], ['kigo', /^$/], ['birth', /^生年月日$/], ['age', /^(年齢|満年齢)$/], ['kenko', /^健康保険$/], ['nenkin', /^(厚生)?年金保険$/], ['koyo', /^雇用保険$/], ['kentai', /^建設業退職金共済制度?$/], ['chutai', /^中小企業退職金共済制度?$/], ['tokubetsu', /^(雇入職長)?特別教育$/], ['ginokoshu', /^技能講習$/], ['menkyo', /^免許$/], ['nyujo', /^(入場|雇入)?入場年月日$/], ['ukeire', /^受入教育実施年月日$/]];
function meibo(sheets) {
  const out = {}, people = [];
  for (const s of sheets) {
    const G = new Grid(s), kana = G.cells.find(c => typeof c.v === 'string' && /ふりがな|フリガナ/.test(S(c.v))), nm = kana && (/氏名/.test(canon(kana.v)) ? kana : G.cells.find(c => c.t === '氏名' && c.c <= kana.c2 && c.c2 >= kana.c)) || G.cells.find(c => c.t === '氏名'); if (!nm) continue;
    const top = Math.min(kana?.r ?? nm.r, nm.r), info = [['jigyosho', /^事業所の?(名称|名)$/], ['shocho', /^所長名$/], ['ichiji', /^一次会社名$/], ['kaisha', /^(次)?会社名$/]], lab = c => typeof c.v === 'string' && (info.some(([, re]) => re.test(c.t)) || /^(提出日|元請確認欄|作成)$/.test(c.t) || MAN.some(([k, re]) => k !== 'kigo' && re.test(c.t)));
    for (const [k, re] of info) { const c = G.cells.find(x => x.r < top && typeof x.v === 'string' && re.test(x.t)); if (!c || out[k]) continue; const stop = x => lab(x) || (typeof x.v === 'string' && x.v.length > 60); out[k] = one(G.right(c, { stop })[0] || G.right(c, { stop, slack: 1 })[0]); }
    const day = G.cells.find(x => x.r < top && x.t === '提出日'); if (day && !out.teishutsu) out.teishutsu = G.right(day, { all: true }).map(x => dateOf(x.v)).find(Boolean) || '';
    if (!out.sakusei) out.sakusei = G.cells.filter(x => x.r < top && !(day && x.r === day.r)).map(x => dateOf(x.v)).find(Boolean) || '';
    // 番号の列（1、2、3…）で、1人分の段を決める
    const nums = G.cells.filter(c => c.r > nm.r && c.c < nm.c && /^\d{1,3}$/.test(S(c.v).normalize('NFKC'))).sort((a, b) => a.r - b.r); if (!nums.length) continue;
    const first = nums[0].r, high = first - top, step = nums[1] ? nums[1].r - first : high, heads = G.cells.filter(c => c.r >= top && c.r < first && typeof c.v === 'string');
    for (const n of nums) {
      const p = {}, end = Math.min(n.r + step, nums.find(x => x.r > n.r)?.r ?? 1e9);
      for (const h of heads) {
        const ks = S(h.v).split('\n').map(x => MAN.find(([k, re]) => k !== 'kigo' && re.test(canon(x)))?.[0]), whole = MAN.find(([k, re]) => k !== 'kigo' && re.test(h.t))?.[0] || (/^[※＊*]$/.test(S(h.v)) ? 'kigo' : ''), keys = whole ? [whole] : ks.filter(Boolean); if (!keys.length) continue;
        const a = n.r + Math.round((h.r - top) * step / high), z = n.r + Math.round((h.r2 + 1 - top) * step / high) - 1, l = G.cells.filter(c => c.r >= n.r && c.r < end && c.r <= Math.max(a, z) && c.r2 >= a && c.c <= h.c2 && c.c2 >= h.c && !blank(c.v) && S(c.v) !== '歳').sort((x, y) => x.c - y.c);
        if (!l.length) continue;
        if (keys.length > 1) { S(l.map(c => S(c.v)).join('\n')).split('\n').forEach((v, i) => { if (keys[i]) p[keys[i]] = S(v); }); continue; }
        const k = keys[0], v = one(l.find(c => c.r >= a) || l[0]);
        if (['birth', 'nyujo', 'ukeire'].includes(k)) p[k] = l.map(c => dateOf(c.v)).find(Boolean) || ''; else if (k === 'kentai' || k === 'chutai') p[k] = pick(v, UM);
        else if (k === 'age') p[k] = v.replace(/\s*歳$/, ''); else if (k === 'koyo') { const t = l.map(c => S(c.v)), no = t.find(x => /^[\dＸX＊*－-]{4}$/.test(x.normalize('NFKC'))); p.koyoNo = no || ''; p.koyo = t.find(x => x !== no) || ''; } else p[k] = v;
      }
      if (p.birth) delete p.age;                                                       // 年齢は、作成日で計算し直す
      if (p.name || p.kana) people.push(p);
    }
  }
  if (people.length) out.people = people;
  return out;
}

export const readTaisei = (tpl, sheets, notes) => (tpl === 'meibo' ? meibo(sheets) : tpl === 'taikeizu' ? taikeizu(sheets, notes) : daicho(tpl, sheets));
