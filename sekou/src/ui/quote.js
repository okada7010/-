// 作業報告書への引用：日報・月報・工程表・工事写真・図面・仕様書・ほかの施工資料から、選んで入れる（何を挙げるかは core/quote.js）
import { h, clear, once, dialog, toast } from './ui.js';
import { quoteTexts, quoteParts, quotePhotos, applyTexts, applyParts, applyPhotos, partFiles, partsFromRows, partsFromPaste } from '../core/quote.js';
import { progOf } from '../core/houkoku_draft.js';
import { HK_PHOTO_MAX } from '../core/houkoku.js';
import { readTableFile } from './importer.js';
import { addPhotos, thumb } from './photo.js';
import { fmtMD } from '../core/util.js';

const TABS = [['text', '作業内容'], ['parts', '使用部品'], ['photos', '写真']];
const lines = v => String(v ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);

// tab：はじめに開く所。3つとも選んでから、まとめて入れられる
// use：出す所（部品使用明細からは、使用部品だけ）
export function quoteDlg(ctx, d, b, tab, done, use = TABS.map(x => x[0])) {
  const site = ctx.site, on = { text: new Set(), parts: new Set(), photos: new Set() }, view = {};
  const tabs = h('div', { class: 'seg', id: 'hkQuoteTabs', role: 'tablist' }), pane = h('div', { id: 'hkQuote' });
  const count = () => { for (const t of tabs.children) { const n = on[t.dataset.k].size; t.textContent = TABS.find(x => x[0] === t.dataset.k)[1] + (n ? `（${n}）` : ''); } };
  const tick = (k, id) => e => { on[k][e.target.checked ? 'add' : 'delete'](id); count(); };
  const open = k => { for (const t of tabs.children) t.setAttribute('aria-selected', String(t.dataset.k === k)); view[k] = view[k] || make[k](); clear(pane).append(view[k]); };

  // ── 作業内容：出どころごとにまとめる。はじめは、作業日の期間のものだけを見せる ──
  const { items, skipped } = quoteTexts(site, b), have = new Set(lines(b.sagyo).map(x => progOf(x.replace(/^[・･]\s*/, '')).key));
  const parts = quoteParts(site, d), files = partFiles(site), pics = quotePhotos(site, d);
  const make = {
    text: () => {
      const hasIn = items.some(x => x.inside), list = h('div', { class: 'qlist' });
      let only = hasIn;
      const draw = () => {
        const show = items.filter(x => !only || x.inside), froms = [...new Set(show.map(x => x.from))];
        clear(list).append(...(froms.length ? froms.map(f => {
          const its = show.filter(x => x.from === f), old = x => have.has(x.text), free = its.filter(x => !old(x));
          const boxes = its.map(x => h('input', { type: 'checkbox', checked: old(x) || on.text.has(x.id), disabled: old(x), onchange: tick('text', x.id) }));
          return h('fieldset', { class: 'qgroup' },
            h('legend', {}, f, free.length > 1 ? h('button', { type: 'button', class: 'hkf-dr', onclick: () => { const all = free.every(x => on.text.has(x.id)); free.forEach(x => on.text[all ? 'delete' : 'add'](x.id)); its.forEach((x, n) => { if (!old(x)) boxes[n].checked = !all; }); count(); } }, '全部') : null),
            its.map((x, n) => h('label', { class: 'chk' }, boxes[n], h('span', {}, x.text, x.note ? h('small', {}, `　${x.note}`) : null, old(x) ? h('small', {}, '　もう入っています') : null))));
        }) : [h('p', { class: 'empty' }, '引用できる作業がありません（日報の「作業内容」か、工程表の実績・進捗を入れると、ここに出ます）。')]));
      };
      draw();
      return h('div', {}, h('p', { class: 'msg' }, '作業内容に足す行を選びます。右の「完了」「90%」は、選ぶときの目安です（作業内容には入りません）。同じ作業がもう入っているときは、重ねません。'),
        hasIn && items.some(x => !x.inside) ? h('label', { class: 'chk sw' }, h('input', { type: 'checkbox', checked: only, 'aria-label': '作業日の期間だけ', onchange: e => { only = e.target.checked; draw(); } }), h('span', {}, '作業日の期間のものだけを出す')) : null,
        list, skipped ? h('p', { class: 'cap' }, `工程表の、まだ始まっていない作業（実績・進捗が無いもの）${skipped} 件は、出していません（予定を、行ったこととして書かないため）。`) : null);
    },
    parts: () => {
      const tb = h('tbody', {}), table = h('table', { class: 'edit view hkd', id: 'hkQuoteParts' }, h('thead', {}, h('tr', {}, ['', '区分', '品名', '型式', 'メーカー', '数量', '備考', '出どころ'].map(t => h('th', {}, t)))), tb), none = h('p', { class: 'empty' }, '部品が書いてある資料は、まだありません。下のファイルか、貼り付けた表からも読めます。');
      // 出どころごとに見出しを出す（「全部」で、その資料の部品をまとめて選ぶ）
      let head = '';
      const group = x => { if (x.from === head) return; head = x.from; const its = () => parts.filter(p => p.from === x.from), boxes = () => tb.querySelectorAll(`input[data-from="${CSS.escape(x.from)}"]`);
        tb.append(h('tr', { class: 'qgrp' }, h('td', { colspan: 8 }, h('b', {}, x.from), '　', h('button', { type: 'button', class: 'hkf-dr', 'data-act': 'hkQuoteGroup', onclick: () => { const all = its().every(p => on.parts.has(p.id)); its().forEach(p => on.parts[all ? 'delete' : 'add'](p.id)); boxes().forEach(c => { c.checked = !all; }); count(); } }, '全部')))); };
      const row = x => { group(x); tb.append(h('tr', {}, h('td', { class: 'ck' }, h('input', { type: 'checkbox', 'aria-label': `${x.part.name} を引用`, 'data-from': x.from, checked: on.parts.has(x.id), onchange: tick('parts', x.id) })),
        h('td', {}, x.part.kubun || ''), h('td', { class: 'nm' }, x.part.name), ['kata', 'maker', 'qty', 'biko'].map(k => h('td', {}, x.part[k])), h('td', { class: 'now' }, x.from, x.src ? h('small', {}, `\n「${x.src}」`) : null))); };
      const add = (list, from) => { for (const part of list) { const x = { id: `f${parts.length}`, group: 'ファイル', from, src: '', part }; parts.push(x); on.parts.add(x.id); row(x); } sync(); count(); };
      const sync = () => { table.hidden = !parts.length; none.hidden = !!parts.length; };
      parts.forEach(row); sync();
      const ta = h('textarea', { class: 'hkmemo', id: 'hkQuotePaste', rows: 4, 'aria-label': '部品の表を貼り付ける', placeholder: 'Excel の部品表をコピーして貼り付けます。1行に「品名／型式／メーカー／数量／備考／区分」と書いても読めます。' });
      return h('div', {}, h('p', { class: 'msg' }, '使用部品に足すものを選びます。日報・工程表の文から読んだものは、元の文（「」の中）と見比べてください。実際に使ったものだけを選びます。'), none, table,
        h('h4', {}, '取り込んだファイル（図面・仕様書など）の部品表から読む'),
        files.read.length ? h('div', { class: 'bar' }, files.read.map(f => { const btn = h('button', { type: 'button', 'data-act': 'hkQuoteFile', onclick: once(async () => {
          const blob = await ctx.files.blob(f.file.id).catch(() => null); if (!blob) throw new Error(`「${f.file.name}」のファイルが見つかりません。`);
          const got = (await readTableFile(new File([blob], f.file.name))).flatMap(s => partsFromRows(s.rows));
          if (!got.length) { toast(`「${f.file.name}」に、部品の表が見つかりませんでした（見出しに「品名」と、型式・数量などがある表を読みます）。`, 'err'); return; }
          add(got, `${f.name}（${f.file.name}）`); btn.disabled = true; toast(`${got.length} 件を読み取り、チェックを付けました。使わないものは外してください。`);
        }) }, f.file.name); return btn; })) : h('p', { class: 'cap' }, '表として読めるファイル（.xlsx・.csv）は、まだ取り込まれていません。'),
        files.other.length ? h('p', { class: 'cap' }, `中の表を読めないファイル：${files.other.slice(0, 5).map(f => f.file.name).join('、')}${files.other.length > 5 ? ` ほか ${files.other.length - 5} 件` : ''}。PDF は、表を選んでコピーし、下に貼り付けてください。`) : null,
        h('h4', {}, '貼り付けた表から読む'), ta,
        h('div', { class: 'bar', style: { marginTop: '8px' } }, h('button', { type: 'button', 'data-act': 'hkQuotePasteRead', onclick: () => { const got = partsFromPaste(ta.value); if (!got.length) { toast('部品が読み取れませんでした。', 'err'); return; } add(got, '貼り付け'); ta.value = ''; toast(`${got.length} 件を読み取りました。`); } }, '読み取る')));
    },
    photos: () => {
      const room = HK_PHOTO_MAX - (b.photos || []).length, box = h('div', {});
      const groups = [...new Set(pics.map(p => p.group))];
      box.append(h('p', { class: 'msg' }, `日報・工事写真・ほかの施工資料・図面・仕様書（画像のファイル）から選びます。あと ${room} 枚入ります。写真の説明も、いっしょに入ります。`));
      if (!pics.length) box.append(h('p', { class: 'empty' }, '引用できる写真がありません（もう入っている写真は、出していません）。'));
      for (const g of groups) {
        const grid = h('div', { class: 'pickgrid' });
        box.append(h('h4', {}, g), grid);
        for (const p of pics.filter(x => x.group === g)) {
          const pic = h('div', { class: 'nofile' }, '読み込み中');
          const inp = h('input', { type: 'checkbox', 'aria-label': `${p.from} ${p.cap || p.name}`, onchange: e => { if (e.target.checked && on.photos.size >= room) { e.target.checked = false; toast(`写真は ${HK_PHOTO_MAX} 枚までです。`, 'err'); return; } tick('photos', p.id)(e); } });
          grid.append(h('label', { class: 'pickcell' }, inp, pic, h('span', { class: 'cap' }, [p.date ? fmtMD(p.date) : '', p.cap].filter(Boolean).join('　') || p.name, h('small', {}, `\n${p.from}`))));
          ctx.files.blob(p.id).catch(() => null).then(f => { if (f) pic.replaceWith(thumb(f, p.cap || p.name)); else { pic.textContent = 'ファイルなし'; inp.disabled = true; } });
        }
      }
      return box;
    }
  };
  tabs.hidden = use.length < 2;
  tabs.append(...TABS.filter(x => use.includes(x[0])).map(([k]) => h('button', { type: 'button', role: 'tab', 'data-k': k, onclick: () => open(k) })));
  open(tab || 'text'); count();
  const apply = async () => {
    const texts = items.filter(x => on.text.has(x.id)).map(x => x.text), ps = parts.filter(x => on.parts.has(x.id)).map(x => x.part), ph = pics.filter(x => on.photos.has(x.id));
    if (!texts.length && !ps.length && !ph.length) { toast('引用するものに、チェックを付けてください。', 'err'); return false; }
    ctx.step();
    const t = applyTexts(b, texts), p = applyParts(b, ps), bad = []; let n = applyPhotos(b, ph.filter(x => !x.file)).added;
    for (const x of ph.filter(y => y.file)) {                                        // 画像のファイルは、写真として小さくして入れる
      const f = await ctx.files.blob(x.id).catch(() => null), r = f ? await addPhotos(ctx, b, [new File([f], x.name, { type: f.type })], HK_PHOTO_MAX) : { added: 0 };
      if (r.added) { b.photos.at(-1).cap = x.cap; n += r.added; } else bad.push(x.name);
    }
    ctx.save();
    const did = [t.added && `作業内容に ${t.added} 行`, p.added && `部品を ${p.added} 件`, n && `写真を ${n} 枚`].filter(Boolean).join('、');
    toast((did ? `${did}　引用しました。` : '新しく入れたものはありません。') + (p.same ? `（もう入っていた部品 ${p.same} 件は、重ねていません）` : ''));
    if (bad.length) toast(`写真として読めませんでした：${bad.join('、')}`, 'err');
    done();
    return true;
  };
  dialog({ title: '引用（日報・月報・工程表・写真・図面・仕様書から）', wide: true, body: h('div', { class: 'qbody' }, tabs, pane), buttons: [{ label: 'やめる' }, { label: 'チェックしたものを入れる', primary: true, onClick: apply }] });
}
