// 計算書（印刷・PDF 用の HTML）。利用者の文字は、すべて esc を通す
import { ST, fmt, isBlank, isProv } from './calc.js';
import { CHAIN_GROUPS } from './chain.js';
import { WHEEL_GROUPS } from './wheel.js';
import { fitChecks } from './fit.js';
import { TOOLS, fmtDate } from './model.js';
import { PART_TYPES, after, diffs, dimsOf, loadOf, partChecks, partName } from './parts.js';
import { tracedKeys } from './trace.js';
import { WHO, checksOf, measureList, summarize } from './summary.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = s => esc(s).replace(/\n/g, '<br>');
const v = (x, unit) => isBlank(x) ? '—' : typeof x === 'number' ? fmt(x, unit) : esc(x) + (unit ? ` ${unit}` : '');
const word = (st, fit) => fit && st === 'ng' ? '要改造' : ST[st];
export const limitText = r => r.limit == null ? '' : `${{ '>=': '≧', '>': '＞' }[r.op] || '≦'} ${fmt(r.limit, r.unit)}`;
export const whyText = r => r.st === 'err' ? r.err.join('／') : r.st === 'none' ? `足りない値：${r.need.map(n => n.label).join('、')}` : '';

export const PRINT_CSS = `
.rp { font: 9pt/1.45 "Meiryo UI", "Meiryo", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", sans-serif; color: #000; background: #fff; overflow-wrap: anywhere; padding: 0 .5mm; }
.rp, .rp * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rp h1 { font-size: 15pt; text-align: center; margin: 0 0 3mm; letter-spacing: .06em; }
.rp h2 { font-size: 11pt; margin: 6mm 0 1.5mm; break-after: avoid; } .rp h3 { font-size: 9.5pt; margin: 3mm 0 1mm; break-after: avoid; }
.rp table { border-collapse: collapse; width: 100%; } .rp thead { display: table-header-group; } .rp tr { break-inside: avoid; }
.rp th, .rp td { border: 1px solid #000; padding: .8mm 1.5mm; text-align: left; vertical-align: middle; }
.rp th { background: #e7e6e6; font-weight: 400; font-size: 8.5pt; text-align: center; } .rp .n { text-align: right; } .rp .c { text-align: center; white-space: nowrap; }
.rp small { display: block; font-size: 7.5pt; color: #333; line-height: 1.35; }
.rp .top { display: flex; gap: 6mm; align-items: stretch; } .rp .top .kv { flex: 1; } .rp .kv th { width: 24mm; } .rp .stamp { width: 54mm; } .rp .stamp td { height: 15mm; } .rp .stamp th { width: 18mm; height: 6mm; } .rp .stamp { align-self: flex-start; }
.rp .ng, .rp .err { font-weight: 700; color: #b00000; } .rp .warn { font-weight: 700; color: #7a4b00; } .rp .none { color: #444; }
.rp .lead { margin: 3mm 0 0; padding: 1.5mm 2.5mm; border: 1px solid #000; } .rp ul { margin: 1mm 0 0; padding-left: 5mm; } .rp .pv { font-size: 7.5pt; white-space: nowrap; } .rp td.ch { text-align: right; } .rp .ch { font-weight: 700; } .rp .fg { border: 1px solid #000; margin: 0 0 1.5mm; break-inside: avoid; } .rp .fg svg { display: block; width: 130mm; margin: 0 auto; }
.rp { --ink: #000; --sub: #333; --line: #888; --sheet: #fff; --part: #e8ecea; --drv: #b9c9c4; --new: #b84f00; --blut: #000; --blu: #888; color-scheme: light; }
`;

const shown = (g, o) => (!g.show || g.show(o)) ? g.fields.filter(f => !f.show || f.show(o)) : [];
function inputTable(groups, o) {
  const cells = groups.flatMap(g => shown(g, o).map(f => {
    const raw = f.auto && isBlank(o[f.k]) ? f.auto(o) : o[f.k], opt = f.type === 'select' ? f.opts.find(x => Array.isArray(x) && x[0] === raw) : null;
    return `<th>${esc(f.name ? `${f.name}：${f.label}` : f.label)}</th><td>${opt ? (raw === '' ? '—' : esc(opt[1])) : v(raw, f.unit || '')}${isProv(f, o) ? ' <span class="pv">（仮値）</span>' : ''}</td>`;
  }));
  return pairTable(cells);
}
function pairTable(cells) {
  let html = '';
  for (let i = 0; i < cells.length; i += 2) html += `<tr>${cells[i]}${cells[i + 1] || '<th></th><td></td>'}</tr>`;
  return `<table>${html}</table>`;
}
const checkTable = rows => `<table><thead><tr><th style="width:36mm">項目</th><th style="width:24mm">計算の値</th><th style="width:26mm">許容</th><th style="width:17mm">判定</th><th>式・根拠</th></tr></thead><tbody>${rows.map(r =>
  `<tr><td>${esc(r.name)}</td><td class="n">${fmt(r.value, r.unit)}</td><td class="n">${esc(limitText(r))}</td><td class="c ${r.st}">${ST[r.st]}</td><td>${esc(r.formula)}${[r.sub, whyText(r), r.note].filter(Boolean).map(t => `<small>${esc(t)}</small>`).join('')}</td></tr>`).join('')}</tbody></table>`;

const opt = (f, x) => f.type === 'select' ? (() => { const o = f.opts.find(y => (Array.isArray(y) ? y[0] : y) === x); return x === '' || o == null ? '—' : esc(Array.isArray(o) ? o[1] : o); })() : v(x, f.unit || '');
// 部品1つ分。draw：図を描く関数（画面の側から渡す）
function partHtml(x, no, draw) {
  const n = after(x), ch = new Set(diffs(x).map(d => d.f.k)), tr = tracedKeys(x), rows = partChecks(x), auto = (f, o) => f.auto && isBlank(o[f.k]) ? f.auto(o, x.load) ?? '' : o[f.k];
  const load = loadOf(x).filter(f => !(f.opt && isBlank(x.load[f.k])));
  return `<h3>${no}　${esc(partName(x))}（${PART_TYPES[x.type].label}）</h3>${draw ? `<div class="fg">${draw(x)}</div>` : ''}
<table><thead><tr><th>寸法・材料</th><th style="width:36mm">既設</th><th style="width:36mm">変更後</th><th style="width:26mm">差</th></tr></thead><tbody>${dimsOf(x).map(f => { const a = auto(f, x.old), b = auto(f, n), c = ch.has(f.k); return `<tr><td>${esc(f.label)}</td><td class="n">${opt(f, a)}${tr.has(f.k) ? ' <span class="pv">（なぞり）</span>' : ''}</td><td class="n${c ? ' ch' : ''}">${c || a !== b ? opt(f, b) : '同じ'}</td><td class="n">${typeof a === 'number' && typeof b === 'number' && a !== b ? `${b > a ? '＋' : '−'}${fmt(Math.abs(b - a))}` : ''}</td></tr>`; }).join('')}</tbody></table>
<h3>条件</h3>${pairTable(load.map(f => `<th>${esc(f.label)}</th><td>${opt(f, x.load[f.k])}${isProv(f, x.load) ? ' <span class="pv">（仮値）</span>' : ''}</td>`))}
<h3>計算と判定</h3><table><thead><tr><th style="width:36mm">項目</th><th style="width:20mm">既設</th><th style="width:22mm">変更後</th><th style="width:24mm">許容</th><th style="width:16mm">判定</th><th>式・根拠</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.old === undefined ? '' : fmt(r.old, r.unit)}</td><td class="n">${fmt(r.value, r.unit)}</td><td class="n">${esc(limitText(r))}</td><td class="c ${r.st}">${ST[r.st]}</td><td>${esc(r.formula)}${[r.sub, whyText(r), r.note].filter(Boolean).map(t => `<small>${esc(t)}</small>`).join('')}</td></tr>`).join('')}</tbody></table>`;
}

export function reportHtml(p, draw) {
  const { tools, total } = summarize(p), i = p.info, need = measureList(p), used = tools.filter(t => t.on);
  const kv = [['案件名', i.name], ['客先名', i.customer], ['設備・号機', i.machine], ['部位', i.part], ['作成日', fmtDate(i.date)], ['作成者', i.author]];
  let no = 1;
  const verdict = total.err ? '入力の誤りがあります。直してから使ってください。' : total.ng ? `NG・要改造が ${total.ng} 件あります。` : total.none ? '計算できた範囲では、NG はありません。未確認の項目が残っています。' : !total.all ? '判定した項目がありません。' : total.warn ? `NG はありません。注意が ${total.warn} 件あります。` : '判定した項目は、すべて許容の中です。';
  let html = `<div class="rp"><h1>駆動部 検討計算書</h1><div class="top"><table class="kv">${kv.map(([a, b]) => `<tr><th>${a}</th><td>${esc(b) || '　'}</td></tr>`).join('')}</table>
<table class="stamp"><tr><th>承認</th><th>確認</th><th>作成</th></tr><tr><td></td><td></td><td></td></tr></table></div>
<p class="lead"><b>${verdict}</b>${total.none ? `<br>未確認 ${total.none} 件。値がそろうまで、判定は確定していません。` : ''}<br>社内検討用です。「仮値」は社内の基準で確かめる前の値です。強度・安全の最終判断は、メーカーの資料と、機械設計の担当者の確認によります。</p>
<h2>${no++}. 判定のまとめ</h2><table><tr><th>機能</th><th>OK</th><th>注意</th><th>NG・要改造</th><th>未確認</th><th>入力の誤り</th></tr>${used.map(t => `<tr><td>${t.label}</td>${['ok', 'warn', 'ng', 'none', 'err'].map(k => `<td class="c">${t.n[k]}</td>`).join('')}</tr>`).join('')}</table>`;
  if (i.note.trim()) html += `<h3>備考</h3><div>${nl(i.note)}</div>`;
  if (p.use.p && p.p.length) html += `<h2>${no++}. 部品の交換・トレース</h2>${p.p.map((x, i) => partHtml(x, `(${i + 1})`, draw)).join('')}`;
  if (p.use.c) html += `<h2>${no++}. 取り合い</h2>${fitChecks(p.c).map(x => `<h3>${esc(x.name)}（${x.mount}）</h3><table><thead><tr><th style="width:46mm">項目</th><th style="width:27mm">既設</th><th style="width:27mm">新しい品</th><th style="width:17mm">判定</th><th>直し方・確かめること</th></tr></thead><tbody>${x.rows.map(r =>
    `<tr><td>${esc(r.name)}</td><td class="n">${v(r.limit, r.unit)}</td><td class="n">${v(r.value, r.unit)}</td><td class="c ${r.st}">${word(r.st, true)}</td><td>${esc([r.note, whyText(r)].filter(Boolean).join('　'))}</td></tr>`).join('')}</tbody></table>`).join('')}`;
  for (const [k, groups] of [['b', CHAIN_GROUPS], ['a', WHEEL_GROUPS]]) if (p.use[k]) html += `<h2>${no++}. ${TOOLS.find(t => t[0] === k)[1]}</h2><h3>入力した値</h3>${inputTable(groups, p[k])}<h3>計算と判定</h3>${checkTable(checksOf(p, k))}`;
  if (Object.values(need).some(l => l.length)) html += `<h2>${no++}. 確かめる項目</h2><table><thead><tr><th style="width:42mm">確かめ方</th><th style="width:26mm">機能</th><th>項目</th><th style="width:40mm">値</th></tr></thead><tbody>${Object.entries(need).flatMap(([w, l]) => l.map(x => `<tr><td>${WHO[w]}</td><td>${x.tool}</td><td>${esc(x.label)}</td><td></td></tr>`)).join('')}</tbody></table>`;
  return html + `<h2>${no}. 数値の出どころ</h2><ul><li>チェーンのピッチ・引張強さ：JIS B 1801、キー：JIS B 1301、レールの頭部の幅：JIS E 1101・E 1103、軸の材料：JIS の代表値</li><li>軸の許容応力：ASME の軸の式の考え方（0.30σy と 0.18σB の小さいほう、キー溝 0.75 倍）</li><li>部品：段付き軸の応力集中は Peterson の線図の近似式、疲労限度は Shigley の教科書の式、座屈は鋼構造設計規準の式、ボルトは JIS B 1082・B 1051、材料は JIS の代表値</li><li>「なぞり」は、写真・図面・DXF の上から拾った寸法。写真からの値は、ノギスなどで測り直して確かめる</li><li>使用係数・必要安全率・必要寿命・許容面圧・粘着係数など：「仮値」と付いたものは、確かめる前のはじめの値</li></ul></div>`;
}
