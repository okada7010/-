// 表（Excel・CSV）の取り込み：ファイルを選ぶ → シートと見出しの行を確かめる → 列の対応を選ぶ → 照合して無いものだけ追加・全部追加・置き換え
import { h, clear, dialog, pickFiles, toast } from './ui.js';
import { parseCSV, findHeaderRow, guessMapping, mapRows } from '../core/table.js';
import { readWorkbook } from '../core/xlsx.js';
import { IMPORT_SHEET } from '../core/report_xlsx.js';

// ファイル → [{name, rows}]
export async function readTableFile(file) {
  const buf = await file.arrayBuffer();
  if (/\.csv$|\.txt$/i.test(file.name)) {
    let text; const [a, b] = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));   // 「Unicode テキスト」で保存したもの
    if ((a === 0xFF && b === 0xFE) || (a === 0xFE && b === 0xFF)) text = new TextDecoder(a === 0xFF ? 'utf-16le' : 'utf-16be').decode(buf);
    else try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch { text = new TextDecoder('shift_jis').decode(buf); }
    return [{ name: file.name, rows: parseCSV(text) }];
  }
  if (/\.xls$/i.test(file.name)) throw new Error('古い形式（.xls）は読めません。Excel で「.xlsx」に保存し直してから取り込んでください。');
  return readWorkbook(buf);
}

const colName = i => { let s = ''; for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + n % 26) + s; return s; };

// have：いまある件数　compare(recs)：いまの内容との照合 { fresh: [無いもの], diff: [あるが中身が違うもの], same: 同じものの数 }
// countOf(recs)：実際に取り込まれる件数（見出しの行などを除いた数）を返す。なければ行の数
export async function importTable({ title, targets, onDone, note, countOf, have = 0, compare }) {
  const [file] = await pickFiles('.xlsx,.csv');
  if (!file) return;
  let sheets;
  try { sheets = (await readTableFile(file)).filter(s => s.rows.length); }
  catch (e) { toast(e.message, 'err'); return; }
  if (!sheets.length) { toast('表が見つかりませんでした（空のファイルです）。', 'err'); return; }

  // 当たる項目がいちばん多いシートを最初に選ぶ
  const score = s => { const r = findHeaderRow(s.rows, targets); return Object.values(guessMapping(s.rows[r] || [], targets)).filter(i => i >= 0).length; };
  let si = sheets.reduce((b, s, i) => score(s) > score(sheets[b]) ? i : b, 0);
  const own = sheets.findIndex(s => s.name === IMPORT_SHEET);               // このツールで出した Excel は、取り込み用のシートを先に選ぶ（1枚目は、印刷と同じ見た目の帳票）
  if (own >= 0 && score(sheets[own]) > 0) si = own;
  let head = findHeaderRow(sheets[si].rows, targets);
  let map = guessMapping(sheets[si].rows[head] || [], targets);
  let mode = have && compare ? 'new' : 'add';   // もう入っているときは、照合して、無いものだけを足す
  const body = h('div', { class: 'imp' });
  const pick = (v, label) => h('label', {}, h('input', { type: 'radio', name: 'impMode', value: v, checked: mode === v, onchange: () => { mode = v; draw(); } }), ` ${label}`);
  const list = (cap, xs) => (xs.length ? h('div', {}, h('b', { class: 'cap' }, cap), h('ul', {}, xs.map(x => h('li', {}, x)))) : null);
  const diffBox = c => h('div', { id: 'impDiff', class: 'matchbox' },
    h('p', { class: 'msg' }, `照合の結果：追加する ${c.fresh.length} 件　／　もうある ${c.same + c.diff.length} 件（取り込みません。いまの内容のまま）`),
    list('追加するもの', c.fresh), list('もうあるが、日付が違うもの（いまの日付のまま）', c.diff));

  function draw() {
    clear(body);
    const rows = sheets[si].rows, hdr = rows[head] || [];
    const width = Math.max(...rows.slice(0, 200).map(r => r.length), 1);
    const recs = mapRows(rows, head, map);
    body.append(...[
      h('p', { class: 'msg' }, `「${file.name}」を読みました。列の対応を確かめてください。`, note ? h('br') : null, note || null),
      h('div', { class: 'radios' },
        have && compare ? pick('new', '照合して、無いものだけを追加する') : null,
        pick('add', have && compare ? '照合しないで、全部を追加する' : 'いまの内容に追加する'),
        pick('replace', 'いまの内容を消して、置き換える')),
      have && compare && mode === 'new' ? diffBox(compare(recs)) : null,
      h('div', { class: 'form' },
        h('label', { class: 'fld' }, h('span', { class: 'cap' }, 'シート'),
          h('select', { onchange: e => { si = +e.target.value; head = findHeaderRow(sheets[si].rows, targets); map = guessMapping(sheets[si].rows[head] || [], targets); draw(); } },
            sheets.map((s, i) => h('option', { value: i, selected: i === si }, s.name)))),
        h('label', { class: 'fld' }, h('span', { class: 'cap' }, '見出しの行（上から何行目）'),
          h('input', { type: 'number', min: 1, max: rows.length, value: head + 1, onchange: e => { head = Math.min(rows.length - 1, Math.max(0, (+e.target.value || 1) - 1)); map = guessMapping(rows[head] || [], targets); draw(); } }))),
      h('table', { class: 'edit map' },
        h('thead', {}, h('tr', {}, h('th', {}, 'このツールの項目'), h('th', {}, '取り込む列'))),
        h('tbody', {}, targets.map(t => h('tr', {}, h('td', {}, t.label),
          h('td', {}, h('select', { 'aria-label': `${t.label} の列`, onchange: e => { map[t.k] = +e.target.value; draw(); } },
            h('option', { value: -1, selected: map[t.k] < 0 }, '（取り込まない）'),
            Array.from({ length: width }, (_, i) => h('option', { value: i, selected: map[t.k] === i }, `${colName(i)}列：${String(hdr[i] ?? '').slice(0, 24)}`)))))))),
      h('p', { class: 'cap', id: 'impCount' }, `読み取った件数：${countOf ? countOf(recs) : recs.length} 件（表の ${recs.length} 行から。下は先頭の 5 行）`),
      h('div', { class: 'scroll' }, h('table', { class: 'edit' },
        h('thead', {}, h('tr', {}, targets.filter(t => map[t.k] >= 0).map(t => h('th', {}, t.label)))),
        h('tbody', {}, recs.slice(0, 5).map(r => h('tr', {}, targets.filter(t => map[t.k] >= 0).map(t => h('td', {}, String(r[t.k] ?? '').slice(0, 60))))))))].filter(Boolean));
  }
  draw();
  dialog({
    title, wide: true, body,
    buttons: [{ label: 'やめる' }, {
      label: '取り込む', primary: true, onClick: () => {
        const recs = mapRows(sheets[si].rows, head, map);
        if (!recs.length) { toast('取り込む行がありません。見出しの行と列の対応を確かめてください。', 'err'); return false; }
        return onDone(recs, mode, { sheets, si, head }); // false が返ったら、ダイアログを閉じない
      }
    }]
  });
}
