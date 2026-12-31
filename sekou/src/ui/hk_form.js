// 作業報告書の入力欄：印刷される紙と同じ並びの枠に、そのまま書き込む（上の表 → 詳細 → 作業内容・作業結果・備考 → 写真 → 部品使用明細）
import { h, clear, control, tableEdit } from './ui.js';
import { hkForm, hkNames, HK_FORMS, HK_PHOTO_MAX } from '../core/houkoku.js';
import { sealSvg } from '../core/seal.js';

const MARU = { kouji: '作業者（姓だけ。10名）', jikan: '作業者（6名。2日なら8名）' };

// fields：型の項目　b：本文　save：保存　act(k)：項目の「下書き」（無ければ null）　quote(どこ)：引用の画面を開く　by：作成者　photos：写真の部品　setForm(様式)：様式を切り替える
export function hkSheetForm({ fields, b, save, act, quote, by, photos, setForm }) {
  const F = Object.fromEntries(fields.map(f => [f.k, f])), form = hkForm(b), kouji = form === 'kouji';
  const put = k => v => { b[k] = v; save(); };
  const actBtn = (k, set) => {
    const a = act(k);
    return a && h('button', { type: 'button', class: 'hkf-dr', 'data-act': a.id, 'data-k': k, title: a.title, 'aria-label': `${a.label}（${F[k].label}）`, onclick: () => a.onClick(v => { set(v); b[k] = v; save(); }) }, a.label);
  };
  // 1つの欄：入力欄と、右端の「下書き」。after は欄の後ろに付く字（御中・様）
  const box = (k, { after, ph, cls, rows } = {}) => {
    const el = control({ ...F[k], ...(ph ? { ph } : {}), ...(rows ? { rows } : {}), aria: F[k].label }, b[k], put(k));
    return h('span', { class: 'hkf-in' + (cls ? ` ${cls}` : '') }, el, after ? h('i', {}, after) : null, actBtn(k, v => { el.value = v; }));
  };
  const lab = (t, area, sub) => h('div', { class: 'hkf-l', style: { gridArea: area } }, t, sub ? h('small', {}, sub) : null);
  const cel = (area, cls, ...kids) => h('div', { class: `hkf-c ${cls}`.trim(), style: { gridArea: area } }, kids);
  const mark = h('span', { html: by ? sealSvg(by) : '' });
  const time = n => [box(`start${n}`, { cls: 'tm' }), h('b', {}, '～'), box(`end${n}`, { cls: 'tm' })];
  const head = h('div', { class: `hkf-head ${form}` },
    h('div', { class: 'hkf-t', style: { gridArea: 't' } }, '作業報告書'),
    lab('発行日', 'l1'), cel('c1', '', box('hakko')), lab('管理No', 'l2'), cel('c2', '', box('kanriNo', { ph: '例：E26-001' })),
    lab('顧客／担当者', 'l3'), cel('c3', 'pair', box('kokyaku', { after: '御中', ph: kouji ? '会社名だけ' : '会社名　事業所名', cls: 'gr' }), box('tanto', { after: '様', ph: kouji ? '姓だけ' : '担当者' })),
    h('div', { class: 'hkf-c hkf-ok', style: { gridArea: 'ok' } }, h('span', {}, 'ご確認印'), h('small', {}, '（お客様が押す欄）')),
    lab('作成', 'l7'), cel('c7', 'hkf-seal', mark, h('small', {}, '上の「押印欄」の名前')),
    lab('設備名称', 'l4'), kouji ? cel('c4', 'hkf-two', box('basho', { ph: '上の段：会社名＋工場名(建屋)　例：○○株式会社△△工場(第一倉庫)' }), box('setsubi', { ph: '下の段：○○製　スタッカークレーン(AB12)' })) : cel('c4', '', box('setsubi', { ph: '例：○○製　スタッカークレーン 1号機' })),
    lab('内容', 'l5'), cel('c5', '', box('naiyo', { ph: kouji ? '工事の名前だけ　例：保全工事' : '例：地上盤タッチパネル　バックアップバッテリー交換' })),
    lab('作業日', 'l6', kouji ? '' : '1日目'),
    kouji ? cel('c6', 'dates', h('i', {}, '開始'), box('date1'), h('b', {}, '～'), h('i', {}, '終了'), box('dateTo')) : cel('c6', 'dates', box('date1'), ...time(1)),
    kouji ? null : [lab('作業日', 'l8', '2日目（あるとき）'), cel('c8', 'dates', box('date2'), ...time(2), box('naiyo2', { ph: '2日目の内容', cls: 'gr' }))],
    cel('w', 'hkf-w', h('div', { class: 'hkf-wh' }, h('span', {}, MARU[form]), actBtn('sagyosha', v => names.fill(v))), h('div', {})));
  const names = nameBoxes(b, kouji ? 10 : String(b.date2 || '').trim() ? 8 : 6, put('sagyosha'));
  head.querySelector('.hkf-w > div:last-child').replaceWith(names.el);

  const quoteBtn = (where, t) => h('button', { type: 'button', class: 'hkf-q', 'data-act': 'hkQuote', 'data-k': where, onclick: () => quote(where) }, t);
  const sec = (title, note, tools, ...kids) => h('section', { class: 'hkf-s' }, h('div', { class: 'hkf-sh' }, h('h4', {}, title), note ? h('small', {}, note) : null, h('span', { class: 'hkf-sp' }), tools), kids);
  // 書く量に合わせて、欄の高さを伸ばす
  const area = (k, min) => {
    const el = control({ ...F[k], rows: min, aria: F[k].label }, b[k], v => { grow(); put(k)(v); }), grow = () => { el.rows = Math.min(24, Math.max(min, el.value.split('\n').length + 1)); };
    grow(); el.fill = v => { el.value = v; grow(); };
    return el;
  };
  const sagyo = area('sagyo', 6); sagyo.placeholder = kouji ? '例：\nレール搬入\n駆動側盤解線' : F.sagyo.ph;
  b.buhin = Array.isArray(b.buhin) ? b.buhin : [];
  const root = h('div', { class: 'hkf', id: 'hkSheet' },
    h('div', { class: 'hkf-f', id: 'hkForm', role: 'group', 'aria-label': '様式' }, h('span', { class: 'cap' }, '様式'), HK_FORMS.map(([v, t]) => h('button', { type: 'button', 'data-k': v, 'aria-pressed': v === form ? 'true' : 'false', onclick: () => { if (v !== form) setForm(v); } }, t))),
    head,
    h('div', { class: 'hkf-d' }, '詳　細'),
    sec('■ 作業内容', kouji ? '1行に1つ。作業だけを書く（「（完了）」などの進み具合は付けない）' : '1行に1つ。号機が複数なら「◎ 2号機」の行で分ける', [quoteBtn('text', '日報・月報・工程表から引用'), actBtn('sagyo', v => sagyo.fill(v))], sagyo),
    sec('■ 作業結果', '確認した方法と結果', h('label', { class: 'hkf-try' }, h('span', { class: 'cap' }, '試運転'), control({ ...F.shiunten, aria: F.shiunten.label }, b.shiunten, put('shiunten'))), area('kekka', 3)),
    sec('■ 備考', '経過観察、撤去品の扱いなど。あるときだけ', null, area('biko', 2)),
    sec(`状況写真（${HK_PHOTO_MAX}枚まで）`, '', quoteBtn('photos', '写真を引用'), photos, h('label', { class: 'hkf-sita' }, h('span', { class: 'cap' }, '写真の下の文（「※」は自動で付く。あるときだけ）'), area('shita', 1))),
    sec('部品使用明細', '使っていなければ、空のまま。1つでも、最後のページの下の表になる。部品1つを1行に書く（型式・メーカーも、それぞれの欄に）。区分の空欄は、上の行と同じ', quoteBtn('parts', '部品を引用'), tableEdit({ cols: F.buhin.cols, rows: b.buhin, onChange: save, newRow: () => Object.fromEntries(F.buhin.cols.map(c => [c.k, ''])), addLabel: '行を追加' })));
  root.redrawSeal = who => { mark.innerHTML = who ? sealSvg(who) : ''; };
  return root;
}

// 作業者：紙と同じ2列の枠に、1名ずつ。枠が足りなければ増やす（紙では「他○名」になる）。まとめて貼り付けると、1名ずつに分ける
function nameBoxes(b, cap, onInput) {
  const el = h('div', { class: 'hkf-names' });
  let list = [];
  const out = () => onInput(list.map(x => x.trim()).filter(Boolean).join('\n'));
  const box = (v, n) => h('input', { type: 'text', value: v, class: n >= cap ? 'hkf-over' : '', 'aria-label': `作業者 ${n + 1}`,
    oninput: e => { list[n] = e.target.value; more(); out(); },
    onpaste: e => { const p = hkNames(e.clipboardData?.getData('text')).map(x => x.replace(/^[・･]\s*/, '')).filter(Boolean); if (p.length < 2) return; e.preventDefault(); list.splice(n, p.length, ...p); draw(Math.min(n + p.length, list.length - 1)); out(); } });
  // 足りない枠を、後ろに足す。いま打っている枠は作り直さない（作り直すと、日本語の変換が途中で切れる）
  const more = () => {
    while (list.length < cap || list.at(-1) || list.length % 2) list.push('');
    for (let n = el.children.length; n < list.length; n++) el.append(box(list[n], n));
  };
  const draw = focus => {
    clear(el); more();
    if (focus != null) { const i = el.children[focus]; i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }
  };
  const fill = v => { list = hkNames(v); draw(); };
  fill(b.sagyosha);
  return { el, fill };
}
