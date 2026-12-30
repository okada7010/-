// 作業報告書の Excel：社内の統一フォーマット（「工事」と、原紙の「1回ver」「2回ver」）と同じ割り付け。
//   A4 縦・70%、印刷範囲 A1:AH58（2回ver は 59 行目まで）、列の幅・行の高さは原紙のまま。目盛線を表示し、改ページプレビューで開く。
//   上下の余白だけは 15mm（原紙は 19mm。そのままだと、70% では最下行が次のページへ送られる）
//   1ページに入りきらないときは、縮めずに、続きを次のシート「2ページ目」に出す（上に題・顧客・設備名称・内容・作業日。A4 縦・70%・A1:AH57）
//   外枠は太い実線、内側の線は原紙のまま。セルの中身・線は houkoku.js の hkSheet（帳票の HTML と同じもの）から作る
//   使用部品が5明細以上のときは、最後にシート「部品使用明細」を付ける（割り付けの決まりは1枚目と同じ）
import { book } from './xlsx.js';
import { hkSheets, HK_COLS, COL_PX } from './houkoku.js';

const EMU = 9525;                                                              // 1px
const SIDE = { M: 'medium', t: 'thin', d: 'dotted', h: 'hair', W: 'double' };
const DATE = 'yyyy"年"mm"月"dd"日"', TIME = 'h"時"mm"分"', MINUTES = '[mm]', ONCHU = '@\\ "御中"';
// 余白：左右は原紙のまま（18mm）。上下は 15mm（原紙は 19mm）。
//   原紙の 19mm だと、58 行（1060.8pt）× 70% ＝ 742.6pt が、紙の高さから余白を引いた 734.2pt を超え、最下行だけが次のページへ送られるため
const MARGIN = { left: 0.7086614173228347, right: 0.7086614173228347, top: 15 / 25.4, bottom: 15 / 25.4, header: 0.31496062992125984, footer: 0.31496062992125984 };
const line = s => (s ? { style: SIDE[s], color: { argb: 'FF000000' } } : undefined);

// シートを1枚作る。sh：hkSheets の返す値の1つ
function addSheet(wb, sh, opt) {
  const ws = wb.addWorksheet(sh.name, {
    pageSetup: {
      paperSize: 9, orientation: 'portrait', horizontalCentered: true, margins: MARGIN, printArea: `A$1:AH$${sh.bottom}`,     // ブックには $A$1:$AH$58 の形で入る（原紙と同じ）
      // 70%（原紙のまま）。別紙の明細が1ページより多いときだけ、1ページに縮める
      ...(sh.over ? { fitToPage: true, fitToWidth: 1, fitToHeight: 1 } : { fitToPage: false, scale: 70 })
    },
    views: [{ style: 'pageBreakPreview', showGridLines: true, zoomScale: 100, zoomScaleNormal: 100 }]
  });
  for (let c = 1; c <= HK_COLS; c++) ws.getColumn(c).width = 3.38;             // 原紙の列の幅（27px）
  for (let r = 1; r <= sh.bottom; r++) ws.getRow(r).height = +(sh.rowPx(r) * 0.75).toFixed(2);

  const master = new Map();                                                    // 結合の左上 → その範囲
  for (const x of sh.cells) {
    if (x.photo) continue;                                                     // 写真は、絵として上に置く
    const has = c => (x.cls || '').split(' ').includes(c);
    const text = x.cls === 'l';                                                // 詳細の文：結合しない（原紙と同じ。文字は右の空きセルへ続けて見える）
    if (!text && (x.r2 > x.r1 || x.c2 > x.c1)) { ws.mergeCells(x.r1, x.c1, x.r2, x.c2); master.set(`${x.r1},${x.c1}`, x); }
    const cell = ws.getCell(x.r1, x.c1), t = x.x;
    if (t?.t === 'date') { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.iso || ''); if (m) cell.value = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); }
    else if (t?.t === 'time') { if (Number.isFinite(t.min)) cell.value = t.min / 1440; }
    else if (t?.t === 'dur') { if (t.min != null) cell.value = t.min / 1440; }
    else if (t?.t === 'onchu') cell.value = t.name;                             // 「御中」は表示形式で付く（原紙と同じ）
    else if (x.seal != null) { if (!opt.seal && x.seal) cell.value = x.seal; }  // 印の絵が無ければ、氏名
    else if (x.v !== '') cell.value = x.v;
    cell.style = {
      font: { name: x.ui ? 'MS UI Gothic' : 'ＭＳ ゴシック', size: has('ttl') ? 22 : 11 },
      alignment: { horizontal: has('l') ? 'left' : has('r') ? 'right' : 'center', vertical: 'middle', ...(has('wrap') ? { wrapText: true } : {}), ...(has('fit') ? { shrinkToFit: true } : {}) },
      numFmt: t?.t === 'date' ? DATE : t?.t === 'time' ? TIME : t?.t === 'dur' ? MINUTES : t?.t === 'onchu' ? ONCHU : x.r1 === 3 && x.c1 === 5 ? '@' : 'General'   // 顧客/担当者の欄は、文字列（原紙と同じ）
    };
  }
  // 罫線：セルごとに、まわりの線を入れる（線の両側のセルに同じ線）。結合の左上のセルには、範囲のまわりの線を持たせる（原紙と同じ。開き直しても線が変わらない）
  for (let r = 1; r <= sh.bottom; r++) for (let c = 1; c <= HK_COLS; c++) {
    const m = master.get(`${r},${c}`), r2 = m ? m.r2 : r, c2 = m ? m.c2 : c;
    const border = {};
    for (const [k, s] of [['top', sh.hline(r - 1, c)], ['bottom', sh.hline(r2, c)], ['left', sh.vline(c - 1, r)], ['right', sh.vline(c2, r)]]) if (s) border[k] = line(s);
    const cell = ws.getCell(r, c);
    cell.style = { ...cell.style, border };                                    // 結合したセルは見た目を共有しているので、セルごとに作り直す
  }

  // 絵を、シートの (x, y) px に置く（列は 27px、行は原紙の高さ）
  const put = (bytes, extension, x, y, w, h) => {
    let row = 1, top = 0;
    while (row < sh.bottom && top + sh.rowPx(row) <= y) top += sh.rowPx(row++);
    ws.addImage(wb.addImage({ buffer: bytes, extension }), {
      tl: { nativeCol: Math.floor(x / COL_PX), nativeColOff: Math.round(x % COL_PX) * EMU, nativeRow: row - 1, nativeRowOff: Math.round(y - top) * EMU },
      ext: { width: w, height: h }, editAs: 'oneCell'
    });
  };
  const rowTop = r => { let y = 0; for (let k = 1; k < r; k++) y += sh.rowPx(k); return y; };
  const seal = sh.cells.find(x => x.seal != null);
  if (opt.seal && opt.seal.length && seal) {
    const W = (seal.c2 - seal.c1 + 1) * COL_PX, H = rowTop(seal.r2 + 1) - rowTop(seal.r1), size = Math.round(Math.min(50, H - 6));
    put(opt.seal, 'png', (seal.c1 - 1) * COL_PX + (W - size) / 2, rowTop(seal.r1) + (H - size) / 2, size, size);
  }
  for (const p of sh.photos || []) {
    const bytes = opt.photos?.[p.id];
    if (bytes && bytes.length) put(bytes, 'jpeg', (p.col - 1) * COL_PX + p.x, rowTop(p.row + 1) + 6, p.w, p.h);   // 見出しの次の行から。6px 下げる
  }
  return ws;
}

// opt.seal：作成者の印（PNG）。無ければ、作成欄に氏名を入れる　opt.photos：{ 写真の id: Uint8Array（JPEG。大きさをそろえるときは、端を切ったもの）}
export function houkokuWorkbook(site, doc, rev, opt = {}) {
  const wb = book();
  for (const sh of hkSheets(site, doc, rev)) addSheet(wb, sh, opt);
  return wb;
}
