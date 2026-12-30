// 作業報告書・部品使用明細・作業指示書・KYシート：様式の決まったならびを読む（docread.js が見出しで読んだものを、直す・足す）
import { S, canon, Grid, datesIn, textOf } from './docread_cells.js';
import { colName } from './mapsheet.js';

const nf = v => S(v).normalize('NFKC').replace(/1(?:899|900)-\d\d-\d\dT/g, '').replace(/[\s　]+/g, ' ').trim();
const TIME = /(\d{1,2})\s*[:：時]\s*(\d{2})?\s*分?\s*[~〜～\-－ー]\s*(\d{1,2})\s*[:：時]\s*(\d{2})?/;
const hm = (h, m) => `${h.padStart(2, '0')}:${m || '00'}`;

function report(tpl, sheets, o) {
  const cut = v => S(v).replace(/[\s　]*(御中|様|殿)$/, ''), who = S(o.kokyaku).split(/[／/\n]/).map(cut).filter(Boolean);
  if (who.length) { o.kokyaku = who[0]; if (who[1] && !S(o.tanto)) o.tanto = who[1]; }
  if (S(o.tanto)) o.tanto = cut(o.tanto);
  for (const s of sheets) { const G = new Grid(s), c = G.cells.find(x => typeof x.v === 'string' && /^設備名称?$/.test(x.t)), l = c ? G.right(c, { all: true }).filter(x => x.c === G.right(c)[0]?.c) : []; if (l[1] && l[1].r > l[0].r) { o.basho = textOf(l[0].v); o.setsubi = textOf(l[1].v); } }   // 2段：場所とメーカー・機種
  if (tpl !== 'houkoku') return;
  if (S(o.sagyosha)) o.sagyosha = S(o.sagyosha).split('\n').filter(x => S(x) && !/[\d０-９]|^分$/.test(x)).join('\n');
  // 作業日の段：日付と時刻（1日目・2日目）
  const days = [];
  for (const s of sheets) for (const row of s.rows) {
    const t = nf(row.map(v => S(v)).join(' ')), d = datesIn(t); if (!/作業日|日目|開始/.test(t.replace(/ /g, '')) || !d.length) continue;
    const cells = row.map(nf).filter(Boolean), hours = TIME.exec(t) || (() => { const l = cells.filter(x => /^\d{1,2}:\d{2}(:\d{2})?$/.test(x)); return l.length > 1 ? [0, ...l[0].split(':').slice(0, 2), ...l[1].split(':').slice(0, 2)] : null; })();
    days.push({ d, h: hours && [hm(hours[1], hours[2]), hm(hours[3], hours[4])] });
  }
  if (!days.some(x => x.h)) return;
  for (const s of sheets) { const G = new Grid(s), c = days[1] && G.cells.find(x => typeof x.v === 'string' && x.t === '内容'), l = c ? G.right(c, { all: true, stop: x => typeof x.v === 'string' && /^(作業者(名)?|備考|作業日)$/.test(x.t) }) : []; if (l[1] && l[1].r > l[0].r && l[1].c === l[0].c) { o.naiyo = textOf(l[0].v); o.naiyo2 = textOf(l[1].v); } }
  o.yoshiki = 'jikan'; delete o.dateTo; days.slice(0, 2).forEach((x, n) => { o[`date${n + 1}`] = x.d[0]; if (x.h) [o[`start${n + 1}`], o[`end${n + 1}`]] = x.h; });
}

// このツールの作業報告書の「詳細」：■見出し・「・」の付いた文・字下げした続きの行を、項目に戻す
export function readDetail(sheets, shime) {
  const KEY = { 作業内容: 'sagyo', 作業結果: 'kekka', 備考: 'biko' }, o = {}; let k = '', gap = false;
  const put = (key, t, join) => { const l = o[key] = o[key] || []; if (join && l.length) l[l.length - 1] += t; else l.push(t); };
  for (const s of sheets) {
    const from = s.rows.findIndex(r => canon(r[0]) === '詳細'); if (from < 0) continue; gap = true;
    for (const row of s.rows.slice(from + 1)) {
      const [a, b, c, d] = [0, 1, 2, 3].map(i => textOf(row[i]));
      if (/^(部品使用明細|種別)/.test(a)) break;
      if (b === '■') { const t = c.replace(/（続き）$/, ''); k = KEY[t] || ''; gap = false; continue; }
      if (![a, b, c, d].some(Boolean)) { gap = true; continue; }
      if (c === '・' || (!c && d)) { if (k) put(k, d, c !== '・' && !/^[→※]/.test(d) && o[k]); }
      else if (c && !gap && (k || o.shita)) { if (k) put(k, c); else put('shita', c.replace(/^※[\s　]*/, ''), !/^[※→・（(■◎]/.test(c)); }
      else if (c && /^[※→（(◎《]/.test(c)) { if (/^[◎《]/.test(c) && k) put(k, c); else { k = ''; put('shita', c.replace(/^※[\s　]*/, '')); } }
      gap = false;
    }
  }
  if (shime && o.kekka?.at(-1) === shime) o.kekka.pop();
  return Object.fromEntries(Object.entries(o).map(([key, l]) => [key, l.join('\n')]));
}

function shiji(sheets, o) {
  const rows = []; let chui = '';
  for (const s of sheets) {
    const G = new Grid(s), head = G.cells.find(c => c.t === '作業時間'); if (!head) continue;
    const at = re => G.cells.find(c => c.r >= head.r && c.r <= head.r2 + 1 && typeof c.v === 'string' && re.test(c.t)), H = { leader: at(/^作業責任者$/), nin: at(/^人(員|数)$/), work: at(/^(場所)?作業内容等?$/), workers: at(/^作業者(名)?$/), safety: at(/^(特記事項)?安全対策$|^特記事項$/) };
    const from = Math.max(head.r2, H.leader?.r2 ?? 0) + 1, slot = (s.merges || []).map(m => { const [a, z] = String(m).split(':').map(x => /^([A-Z]+)(\d+)$/.exec(x)); return a && z && H.work && a[1] === colName(H.work.c) && +a[2] > from && +z[2] > +a[2] ? { r: a[2] - 1, r2: z[2] - 1 } : null; }).filter(Boolean),
      clocks = G.cells.filter(c => c.r >= from && c.c <= head.c2 && TIME.test(nf(c.v))), alone = clocks.filter(c => !slot.some(q => c.r >= q.r && c.r <= q.r2));
    // 1枠：作業内容の欄が2行以上に結合してある所。結合していない様式は、時刻の行から
    const used = q => G.cells.some(c => c.r >= q.r && c.r <= q.r2 && /[^\s　:：~〜～名]/.test(S(c.v)));
    const times = [...alone, ...slot.filter(used).map(q => clocks.find(c => c.r >= q.r && c.r <= q.r2) || { r: q.r, r2: q.r, c: head.c, c2: head.c2, v: '', t: '' })].sort((a, b) => a.r - b.r); let day = '', last = from - 1;
    times.forEach((c, n) => {
      const end = Math.min(times[n + 1]?.r ?? 1e9, c.r + 4), over = (h, a) => (h ? G.cells.filter(x => x.r >= a && x.r < end && x.c <= h.c2 && x.c2 >= h.c && x !== c && x.c2 - x.c < 7 && /[^\s　:：~〜～]/.test(S(x.v))).map(x => textOf(x.v)).join('\n') : '');
      const d = G.cells.find(x => x.r === c.r - 1 && x.r > last - 1 && x.c === head.c && x.c2 - x.c >= 5); if (d && !/作業/.test(canon(d.v))) day = textOf(d.v); else day = '';
      const m = TIME.exec(nf(c.v)), two = H.leader && H.leader.r > head.r, low = c.r2 + 1;
      rows.push({ day, time: m ? `${+m[1]}:${m[2] || '00'}〜${+m[3]}:${m[4] || '00'}` : '', leader: over(H.leader, two ? low : c.r), nin: over(H.nin, two ? low : c.r).replace(/[\s　]*名$/, ''), work: over(H.work, c.r), workers: over(H.workers, c.r), safety: over(H.safety, c.r) });
      last = Math.max(c.r2 + 1, ...G.cells.filter(x => x.r >= c.r && x.r < end && x.c2 - x.c < 7).map(x => x.r2));
    });
    const tail = times.length && G.cells.filter(x => x.r > last && x.c === head.c && x.c2 - x.c >= 5 && !/^第\d+版/.test(S(x.v))).map(x => textOf(x.v)).join('\n'); if (tail) chui = tail;
  }
  if (rows.length) o.rows = rows;
  if (chui) o.chui = chui;
}

function ky(sheets, o) {
  if (S(o.onepoint)) o.onepoint = S(S(o.onepoint).replace(/[『』]/g, '').replace(/[\s　]*[:：]?[\s　]*指差唱和.*$/, ''));
  if (Array.isArray(o.rounds)) o.rounds = o.rounds.filter(r => S(r.danger) || S(r.taisaku)).map(r => ({ ...r, mark: (/[◎○]/.exec(S(r.mark)) || [''])[0], juten: /◎/.test(S(r.juten)) ? '◎' : '' }));
  if (Array.isArray(o.shikakusha)) { o.shikakusha = o.shikakusha.filter(r => S(r.name) && !/良|悪/.test(S(r.name))); if (!o.shikakusha.length) delete o.shikakusha; }
  for (const k of ['hiyari', 'chuurei']) delete o[k];
  for (const s of sheets) for (const row of s.rows) for (const [k, re] of [['hiyari', /^ヒヤリハット確認$/], ['chuurei', /^昼礼(実施)?$/]]) {
    const i = row.findIndex(v => typeof v === 'string' && re.test(canon(v))); if (i < 0) continue;
    const l = row.slice(i + 1).map(nf).filter(Boolean), on = l.find(x => /[■☑✓✔●◎○レ]\s*(有|無)|[(（]\s*(有|無)\s*[)）]/.test(x)); if (on) o[k] = /有/.test(on) ? '有' : '無';
    const memo = l.filter(x => !/^\W*(有|無)\W*$/.test(x))[0]; if (memo) o[`${k}Memo`] = memo;
  }
}

export function readForm(tpl, sheets, o) {
  if (tpl === 'houkoku' || tpl === 'meisai') report(tpl, sheets, o); else if (tpl === 'shiji') shiji(sheets, o); else if (tpl === 'ky') ky(sheets, o);
}
