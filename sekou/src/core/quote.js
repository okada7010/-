// 作業報告書への引用：ほかの資料（日報・月報・工程表・工事写真・図面・仕様書・施工資料）に書いてあることを、選んで入れる
//   どの項目にも、出どころ（from）を付ける。書いていないことは足さない。工程表の、まだ始まっていない予定は出さない（予定を、行ったこととして書かないため）
import { fmtDate } from './util.js';
import { toHan, HK_PHOTO_MAX } from './houkoku.js';
import { hkRange, mergeWork, partOf, progOf } from './houkoku_draft.js';
import { progressAsOf } from './link.js';
import { photoPool } from './album.js';
import { findHeaderRow, guessMapping, parseCSV } from './table.js';

const S = v => String(v ?? '').trim();
const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(S(v));
const schedName = s => (/工程表/.test(S(s.name)) ? S(s.name) : `工程表 ${S(s.name)}`.trim());
const lines = v => String(v ?? '').split(/\r?\n/).map(x => x.replace(/^[\s　]*[・･]\s*/, '').trim()).filter(Boolean);
const byDate = list => (list || []).filter(d => isYmd(d?.date)).sort((a, b) => a.date.localeCompare(b.date));
const months = site => [...new Set([...byDate(site.daily).map(d => d.date.slice(0, 7)), ...Object.keys(site.monthly || {})])].sort();
const ymText = ym => `${ym.slice(0, 4)}年${ym.slice(5, 7)}月`;
const docName = d => [d.type || '施工資料', d.no, d.title && d.title !== d.type ? d.title : ''].filter(Boolean).join(' ');

// ── 作業内容 ──
// { items: [{ id, group（日報・月報・工程表）, from（出どころ）, text, note（進み具合。選ぶときに見せるだけで、作業内容には入れない）, inside（作業日の期間に入っているか）}], skipped（まだ始まっていないので出さなかった作業の数）}
export function quoteTexts(site, b) {
  const [from, to] = hkRange(b), items = [];
  const pct = p => (p >= 100 ? '完了' : p > 0 ? `${p}%` : ''), add = (group, src, line, inside, note) => { const { key, p } = progOf(line); if (key) items.push({ id: `${group}${items.length}`, group, from: src, text: key, note: note ?? pct(p), inside }); };
  for (const d of byDate(site.daily)) for (const x of lines(d.work)) add('日報', `日報 ${fmtDate(d.date)}`, x, !!from && d.date >= from && d.date <= to);
  for (const ym of months(site)) {
    const inside = !!from && ym >= from.slice(0, 7) && ym <= to.slice(0, 7), src = `月報 ${ymText(ym)}`;
    for (const x of mergeWork(byDate(site.daily).filter(d => d.date.startsWith(ym)).flatMap(d => lines(d.work)))) add('月報', src, x, inside);
    for (const x of lines(site.monthly?.[ym]?.shoken)) add('月報', `${src}（所見）`, x, inside);
  }
  let skipped = 0;
  for (const s of site.schedules || []) for (const t of s.tasks || []) {
    const name = S(t.name); if (!name) continue;
    const p = progressAsOf(site, t, to), started = isYmd(t.asd) && (!to || t.asd <= to);
    if (p <= 0 && !started) { skipped++; continue; }
    const a = isYmd(t.asd) ? t.asd : S(t.sd), z = isYmd(t.aed) ? t.aed : to;
    add('工程表', schedName(s), name, !!from && (!a || a <= to) && (!z || z >= from), pct(p) || '着手');
  }
  return { items, skipped };
}
// 作業内容に足す。同じ作業がもう入っていれば、重ねない
export function applyTexts(b, texts) {
  const cur = String(b.sagyo ?? '').replace(/\s+$/, ''), have = new Set(lines(cur).map(x => progOf(x).key)), add = [];
  for (const t of texts) { const { key } = progOf(t); if (key && !have.has(key)) { have.add(key); add.push(key); } }
  if (add.length) b.sagyo = [cur, ...add].filter(Boolean).join('\n');
  return { added: add.length, same: texts.length - add.length };
}

// ── 使用部品 ──
const CODE = /(?<![A-Za-z0-9])(?=[A-Za-z0-9×\-/.]*\d)(?=[A-Za-z0-9×\-/.]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9×\-/.]*(?![A-Za-z0-9])/;
const QTY = /(\d+(?:\.\d+)?)[\s　]*(個|本|枚|台|式|セット|組|箱|袋|巻|缶|ヶ|ケ|kg|m)(?![A-Za-z0-9])/;
const WORK = /(運転|作業|確認|点検|打合せ|打ち合わせ|搬入|搬出|解体|撤去|清掃|養生|測定|調整)$/;
const blank = () => ({ name: '', kata: '', maker: '', qty: '', biko: '' });
// 日報・工程表の1行から、部品を読む。「品名／型式／メーカー／数量」か、「品名 型式 数量」の形だけ。読めなければ null（人数・回数・号機・日付は、部品にしない）
export function partFromText(line) {
  const t = toHan(progOf(String(line ?? '').replace(/^[\s　]*[・･]\s*/, '')).key).trim();
  if (!t || /^\d/.test(t)) return null;
  const cells = t.split(/[\s　]*／[\s　]*/);
  if (cells.length > 1) {
    const q = cells.findIndex((c, n) => n && (new RegExp(`^${QTY.source}$`).test(c) || (n > 1 && /^\d+$/.test(c)))), code = cells.slice(1).some(c => CODE.exec(c)?.[0] === c);
    if (q < 0 && !code) return null;
    const p = blank(), rest = cells.filter((_, n) => n !== q);
    if (q > 0) p.qty = cells[q];
    ['name', 'kata', 'maker', 'biko'].forEach((k, n) => { p[k] = rest[n] || ''; }); if (rest[4]) p.kubun = rest[4];
    return p.name ? p : null;
  }
  const code = CODE.exec(t), free = code && !QTY.exec(code[0]) ? t.replace(code[0], ' '.repeat(code[0].length)) : t, q = QTY.exec(free);
  if (!q) return null;
  const name = free.slice(0, q.index).replace(/[\s　×xX*を：:、の]+$/, '').replace(/[\s　]+/g, ' ').trim();
  if (!name || name.length > 24 || /[、。\d]/.test(name) || WORK.test(name)) return null;
  return { ...blank(), name, kata: code && free !== t ? code[0] : '', qty: q[1] + q[2] };
}

const TARGETS = [
  { k: 'name', label: '品名', alias: ['部品名', '部品名称', '名称', '品目', '商品名', '部材名', '機器名', '機器名称', '資材名'] },
  { k: 'kata', label: '型式', alias: ['形式', '型番', '品番', '仕様', '規格', '寸法'] },
  { k: 'maker', label: 'メーカー', alias: ['メーカ', 'メーカー名', '製造元', '製造者'] },
  { k: 'qty', label: '数量', alias: ['員数', '個数', '台数', '必要数', '数'] },
  { k: 'biko', label: '備考', alias: ['摘要', 'メモ'] },
  { k: 'kubun', label: '区分', alias: ['部位', '使用箇所', '設置箇所'] }
];
// このツール・社内の様式の「部品使用明細」（見出しが 種別・メーカー・数量・備考。種別の下に、区分・名称・型式の3つか、名称・型式の2つが並ぶ）
function partsFromMeisai(rows) {
  const key = v => S(v).replace(/[\s　]/g, ''), at = rows.findIndex(r => ['種別', 'メーカー', '数量'].every(t => (r || []).some(v => key(v) === t)));
  if (at < 0) return [];
  const col = t => rows[at].findIndex(v => key(v) === t), [a, m, q, b] = ['種別', 'メーカー', '数量', '備考'].map(col), body = [];
  let gap = 0;                                                                   // 長い欄を折り返した明細は、下に空の行が続く（6行まで）
  for (const r of rows.slice(at + 1)) { if (key(r?.[a]) === '備考') break; if ((r || []).some(v => S(v))) { body.push(r); gap = 0; } else if (++gap > 5) break; }
  const used = []; for (let c = a; c < m; c++) if (body.some(r => S(r[c]))) used.push(c);   // 結合したセルは、左端の列にだけ字がある
  const [k, n, t] = used.length > 2 ? used : [-1, ...used];
  let kubun = '';
  return body.map(r => { if (k >= 0) kubun = S(r[k]).replace(/\s+/g, '') || kubun; return { ...blank(), name: S(r[n]), kata: S(r[t]), maker: S(r[m]), qty: S(r[q]), biko: b < 0 ? '' : S(r[b]), ...(kubun ? { kubun } : {}) }; }).filter(p => p.name);
}
// 表（Excel のシート・CSV）から。見出しに「品名」と、型式・メーカー・数量のどれかがある表だけを読む（1つのシートに表がいくつあっても読む。区分は、見出しの上の「○○関係」「1号機」）
const HEADS = /^(品名|名称|部品名|部品名称|品目|機器名|機器名称)$/;
const above = (rows, at) => { const t = rows.slice(Math.max(0, at - 2), at).reverse().map(r => (r || []).map(S).filter(Boolean)).find(r => r.length); return (t?.length === 1 && /([^\s　【】■●・]{1,12}関係|[^\s　]{0,8}\d+号機)/.exec(t[0])?.[0]) || ''; };
export function partsFromRows(rows) {
  const own = partsFromMeisai(rows);
  if (own.length) return own;
  const map = row => { const m = guessMapping(row || [], TARGETS); return m.name >= 0 && Math.max(m.kata, m.maker, m.qty) >= 0 ? m : null; }, out = [];
  const at = findHeaderRow(rows, TARGETS);
  let m = map(rows[at]), gap = false, kubun = '';
  if (!m) return out;
  kubun = above(rows, at);
  for (let r = at + 1; r < rows.length; r++) {
    const row = rows[r] || [], isHead = row.some(v => HEADS.test(S(v).replace(/[\s　]/g, ''))) && map(row);   // 次の表の見出し
    if (isHead) { m = isHead; gap = false; kubun = above(rows, r); continue; }
    if (row.every(v => S(v) === '')) { gap = true; continue; }
    const p = blank(); for (const k of Object.keys(p)) p[k] = m[k] >= 0 ? S(row[m[k]]) : '';
    kubun = (m.kubun >= 0 && S(row[m.kubun])) || kubun; if (kubun) p.kubun = kubun;                       // 結合したセル・空欄は、上の行と同じ区分
    if (!p.name || /^(合計|小計|総計|計|品名|部品名)$/.test(p.name.replace(/[\s　]/g, '')) || (gap && !p.kata && !p.maker && !p.qty)) continue;   // 空の行の下は、品名だけの行を読まない（注記など）
    out.push(p);
  }
  return out;
}
// 貼り付けた文字から（Excel の表をコピーしたもの、または「品名／型式／メーカー／数量／備考／区分」）
export function partsFromPaste(text) {
  const src = String(text ?? '').split(/\r?\n/).filter(x => x.trim()), rows = parseCSV(src.filter(x => x.includes('\t')).join('\n').replace(/,/g, '，'));
  const head = src.some(x => x.includes('\t')) ? partsFromRows(rows) : [];
  if (head.length) return head;
  return src.map(x => {
    if (!x.includes('\t')) return partFromText(x) || partOf(x);
    const c = x.split('\t').map(S), p = blank(); Object.keys(p).forEach((k, n) => { p[k] = c[n] || ''; }); return p.name ? p : null;
  }).filter(Boolean);
}

const partKey = p => [p.name, p.kata].map(x => S(x).normalize('NFKC').replace(/[\s　]/g, '').toLowerCase()).join('|');
// 同じ部品：品名と型式が同じで、区分も同じか、どちらかの区分が空欄（区分が違えば、別に使った部品）
const samePart = (a, b) => partKey(a) === partKey(b) && (!S(a.kubun) || !S(b.kubun) || S(a.kubun) === S(b.kubun));
const sameRow = (a, b) => ['kubun', 'name', 'kata', 'maker', 'qty', 'biko'].every(k => S(a[k]) === S(b[k]));
const partRow = r => ({ ...blank(), name: S(r?.name), kata: S(r?.kata), maker: S(r?.maker), qty: S(r?.qty), biko: S(r?.biko), ...(S(r?.kubun) ? { kubun: S(r.kubun) } : {}) });
// [{ id, group, from, src（文から読んだときの、元の文）, part }]。はじめは、施工資料の「部品使用明細」。同じ部品は、はじめのものだけ（1つの資料の中では、全部の欄が同じ行だけを重ねない）。表に書いてあるものを、文から読んだものより先にする
export function quoteParts(site, me) {
  const out = [];
  const add = (group, from, part, src = '', doc = '') => { if (!part?.name || out.some(x => (doc && x.doc === doc ? sameRow(x.part, part) : samePart(x.part, part)))) return; out.push({ id: `p${out.length}`, group, from, src, part, ...(doc ? { doc } : {}) }); };
  for (const d of [...(site.docs || [])].sort((x, y) => (y.tpl === 'meisai') - (x.tpl === 'meisai'))) {
    if (d.id === me?.id) continue;
    const b = d.cur?.body || {};
    let kubun = '';                                                              // 区分の空欄は、上の行と同じ
    for (const r of Array.isArray(b.buhin) ? b.buhin : []) { kubun = S(r?.kubun) || kubun; add(d.tpl === 'meisai' ? '部品使用明細' : '施工資料', docName(d), partRow({ ...r, kubun }), '', d.id); }
    for (const r of Array.isArray(b.kizai) ? b.kizai : []) add('施工資料', docName(d), { ...blank(), name: S(r?.name), kata: S(r?.spec), qty: S(r?.qty), biko: S(r?.memo) });
  }
  for (const e of site.info?.equip || []) add('現場情報', '現場情報（設備概要）', { ...blank(), name: S(e?.name), qty: S(e?.qty), biko: [e?.goki, e?.memo].map(S).filter(Boolean).join('　') });
  const text = (group, from, v) => { for (const x of lines(v)) add(group, from, partFromText(x), x); };
  for (const d of byDate(site.daily)) text('日報', `日報 ${fmtDate(d.date)}`, d.work);
  for (const ym of months(site)) text('月報', `月報 ${ymText(ym)}（所見）`, site.monthly?.[ym]?.shoken);
  for (const s of site.schedules || []) for (const t of s.tasks || []) text('工程表', schedName(s), [t.name, t.memo].filter(Boolean).join('\n'));
  return out;
}
export function applyParts(b, parts) {
  b.buhin = (Array.isArray(b.buhin) ? b.buhin : []).filter(r => Object.values(r || {}).some(v => S(v)));
  let last = '';
  const old = b.buhin.map(r => partRow({ ...r, kubun: last = S(r.kubun) || last })), now = [];
  let added = 0, same = 0;
  for (const p of parts) { if (old.some(x => samePart(x, p)) || now.some(x => sameRow(x, p))) { same++; continue; } now.push(p); b.buhin.push({ ...blank(), ...p }); added++; }
  return { added, same };
}
// 取り込んだファイル（図面・仕様書・施工資料）。read：表として読めるもの、other：このツールでは中の表を読めないもの（PDF など）
const isImage = f => /^image\//.test(f.mime || '') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name || '');
export function partFiles(site) {
  const all = (site.docs || []).filter(d => d.cur?.file?.id && !isImage(d.cur.file)).map(d => ({ doc: d, name: docName(d), file: d.cur.file }));
  const ok = x => /\.(xlsx|xlsm|csv)$/i.test(x.file.name || '');
  return { read: all.filter(ok), other: all.filter(x => !ok(x)) };
}

// ── 写真 ──
const root = x => x.src || x.id;
// [{ id, name, w, h, date, cap, group, from, file（取り込んだ画像ファイル。入れるときに、写真として読み直す）}]。もうこの資料に入っている写真は出さない
export function quotePhotos(site, me) {
  const seen = new Set((me?.cur?.body?.photos || []).map(root)), out = [];
  const add = (p, group, from, file = false) => { if (!p?.id || seen.has(root(p))) return; seen.add(root(p)); out.push({ id: p.id, ...(p.src ? { src: p.src } : {}), name: p.name || '写真.jpg', w: p.w || 0, h: p.h || 0, date: p.date || '', cap: S(p.cap), group, from, file }); };
  for (const p of photoPool(site)) add(p, p.from.startsWith('日報') ? '日報' : '施工資料', p.from);
  for (const p of site.album?.items || []) add(p, '工事写真', `工事写真 ${fmtDate(p.date)}`.trim());
  for (const d of site.docs || []) if (d.cur?.file?.id && isImage(d.cur.file)) add({ id: d.cur.file.id, name: d.cur.file.name, cap: d.title, date: d.cur.date }, d.group === 'zumen' ? '図面・仕様書' : '施工資料', docName(d), true);
  return out;
}
export function applyPhotos(b, picks, max = HK_PHOTO_MAX) {
  b.photos = Array.isArray(b.photos) ? b.photos : [];
  const room = Math.max(0, max - b.photos.length), take = picks.slice(0, room);
  for (const p of take) b.photos.push({ id: p.id, ...(p.src ? { src: p.src } : {}), name: p.name, cap: p.cap || '', w: p.w, h: p.h });
  return { added: take.length, over: picks.length - take.length };
}
