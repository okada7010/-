// 様式の帳票の Excel（grid.js の欄から作る。印刷・PDF と同じ中身）
import { lattice, r1, PT, LINE } from './grid.js';
import { book } from './xlsx.js';
import { addMap, colName as col, MAP_SHEET, MAP_HEAD } from './mapsheet.js';
export { MAP_SHEET, MAP_HEAD };

const px = mm => mm * 96 / 25.4, chars = p => +(p < 12 ? Math.max(0.1, p / 12) : (p - 5) / 7).toFixed(2);
const XL = { t: 'thin', M: 'medium', D: 'dashed' };
const HA = { l: 'left', c: 'center', r: 'right', j: 'distributed' }, VA = { t: 'top', m: 'middle', b: 'bottom' };
// tpl：型の名前（読み戻すときに使う）　seals：{ 氏名: 印の絵（PNG）}
export function yoshikiWorkbook(pages, { tpl = '', seals = {} } = {}) {
  const wb = book(), map = [], used = new Set();
  for (const sh of pages) {
    const { xs, ys, X, Y, H, V } = lattice(sh), k = sh.scale;
    let name = sh.name.replace(/[\\/?*[\]:]/g, '').slice(0, 28) || `${sh.n}`; for (let n = 2; used.has(name); n++) name = `${name.replace(/ \(\d+\)$/, '').slice(0, 24)} (${n})`; used.add(name);
    const cols = xs.length - 1, rows = ys.length - 1;
    const ws = wb.addWorksheet(name, {
      pageSetup: { paperSize: sh.paper === 'A3' ? 8 : 9, orientation: sh.land ? 'landscape' : 'portrait', horizontalCentered: true, fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.45, header: 0.2, footer: 0.2 }, printArea: `A1:${col(cols - 1)}${rows}` },
      headerFooter: sh.foot ? { oddFooter: `&R&8${sh.foot.replace(/&/g, '&&')}` } : {}, views: [{ showGridLines: false, zoomScale: 70 }]
    });
    for (let c = 0; c < cols; c++) ws.getColumn(c + 1).width = chars(px((xs[c + 1] - xs[c]) * k));
    for (let r = 0; r < rows; r++) ws.getRow(r + 1).height = +((ys[r + 1] - ys[r]) * k / PT).toFixed(1);
    const diag = new Set();
    for (const b of sh.boxes) {
      const c1 = X.get(b.x), c2 = X.get(r1(b.x + b.w)) - 1, a = Y.get(b.y), z = Y.get(r1(b.y + b.h)) - 1;
      if (c2 > c1 || z > a) ws.mergeCells(a + 1, c1 + 1, z + 1, c2 + 1);
      if (b.diag) diag.add(`${a},${c1}`);
      const cell = ws.getCell(a + 1, c1 + 1), tall = b.h >= b.pt * PT * LINE * 2;
      if (b.t === 'seal') {
        const png = seals[b.v];
        if (png?.length) { const size = Math.min(px((b.w - 1) * k), px((b.h - 1) * k)); let x = px(b.w * k) - size, y = px(b.h * k) - size; x /= 2; y /= 2;
          let cc = c1, rr = a; while (cc < c2 && x > px((xs[cc + 1] - xs[cc]) * k)) x -= px((xs[cc + 1] - xs[cc]) * k), cc++; while (rr < z && y > px((ys[rr + 1] - ys[rr]) * k)) y -= px((ys[rr + 1] - ys[rr]) * k), rr++;
          ws.addImage(wb.addImage({ buffer: png, extension: 'png' }), { tl: { nativeCol: cc, nativeColOff: Math.round(x * 9525), nativeRow: rr, nativeRowOff: Math.round(y * 9525) }, ext: { width: Math.round(size), height: Math.round(size) }, editAs: 'oneCell' });
        } else if (b.v) cell.value = b.v;
      } else if (b.v !== '') cell.value = b.v;
      cell.style = { font: { name: 'ＭＳ ゴシック', size: Math.max(5, Math.round(b.pt * k * 2) / 2), bold: !!b.bold }, numFmt: '@', alignment: { horizontal: HA[b.al], vertical: VA[b.va], ...(b.vert ? { textRotation: 'vertical' } : tall || b.lines?.length > 1 ? { wrapText: true } : { shrinkToFit: b.al !== 'j' }) } };
      if (b.k) map.push([name, `${col(c1)}${a + 1}`, b.k, b.t, (b.opts || []).join('|')]); else if ((b.lab || b.bold) && b.v) map.push([name, `${col(c1)}${a + 1}`, '', 'label', b.v]);
    }
    for (const [k, v] of sh.meta || []) map.push([name, '', k, 'fixed', String(v)]);
    const st = s => (s ? { style: XL[s], color: { argb: 'FF000000' } } : undefined);
    const mas = new Map(sh.boxes.map(b => [`${Y.get(b.y)},${X.get(b.x)}`, b]));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const b = mas.get(`${r},${c}`), r2 = b ? Y.get(r1(b.y + b.h)) : r + 1, c2 = b ? X.get(r1(b.x + b.w)) : c + 1, bd = {};
      for (const [side, s] of [['top', H[`${r},${c}`]], ['bottom', H[`${r2},${c}`]], ['left', V[`${c},${r}`]], ['right', V[`${c2},${r}`]]]) if (s) bd[side] = st(s);
      if (diag.has(`${r},${c}`)) bd.diagonal = { down: true, ...st('t') };
      if (Object.keys(bd).length) { const cell = ws.getCell(r + 1, c + 1); cell.style = { ...cell.style, border: bd }; }
    }
  }
  addMap(wb, tpl, map);
  return wb;
}
