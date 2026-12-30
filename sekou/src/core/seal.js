// 作成者の印（丸い認印の形）。名前から印の文字を決めて、SVG で描く。
//   帳票（印刷・PDF）には SVG をそのまま置く。Excel には、画面の側で PNG にしたものを貼る（ui/seal.js）
import { esc } from './util.js';
import { stampNames } from './stamps.js';

export const SEAL_COLOR = '#d2302c';

// 印の文字：姓と名のあいだに空白があれば姓。空白がなければ、4文字までは全部、それより長ければ先頭の2文字。
//   英数字だけの名前は、先頭の6文字まで（横書き）
export function sealText(name) {
  const s = String(name ?? '').replace(/[（(].*$/, '').trim();
  if (!s) return '';
  const parts = s.split(/[\s　]+/).filter(Boolean);
  const t = [...(parts.length > 1 ? parts[0] : s)];
  if (/^[\x21-\x7e]+$/.test(t.join(''))) return t.slice(0, 6).join('');
  return (t.length > 4 ? t.slice(0, 2) : t).join('');
}

// 印の絵（SVG）。文字がなければ ''
export function sealSvg(name, { px = 0 } = {}) {
  const t = sealText(name);
  if (!t) return '';
  const ch = [...t], n = ch.length;
  const font = `font-family="'Yu Mincho','YuMincho','Hiragino Mincho ProN','Noto Serif CJK JP','Noto Serif JP','MS PMincho',serif" font-weight="700" fill="${SEAL_COLOR}" text-anchor="middle"`;
  const at = (c, x, y, f) => `<text x="${x}" y="${(y + f * 0.36).toFixed(1)}" font-size="${f}" ${font}>${esc(c)}</text>`;
  let body;
  if (/^[\x21-\x7e]+$/.test(t)) {
    const f = Math.min(40, Math.floor(120 / n));
    body = `<text x="50" y="${(50 + f * 0.36).toFixed(1)}" font-size="${f}" ${font}>${esc(t)}</text>`;
  } else if (n <= 3) {
    const f = [0, 54, 38, 27][n], step = f * 1.04;                     // 縦に並べる
    body = ch.map((c, k) => at(c, 50, 50 + (k - (n - 1) / 2) * step, f)).join('');
  } else {
    body = ch.map((c, k) => at(c, k < 2 ? 66 : 34, k % 2 ? 66 : 34, 30)).join(''); // 4文字：2列（右の列から読む）
  }
  const size = px ? ` width="${px}" height="${px}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="seal" viewBox="0 0 100 100"${size} role="img" aria-label="印：${esc(t)}">`
    + `<circle cx="50" cy="50" r="45.5" fill="none" stroke="${SEAL_COLOR}" stroke-width="4.5"/>${body}</svg>`;
}

export const SEAL_CSS = `
.rp svg.seal { display: block; width: 12.5mm; height: 12.5mm; margin: 0 auto; }
.rp .gf-stamp td, .rp .fs-stamp td, .rp .ky-stamp td { text-align: center; vertical-align: middle; padding: 0; }
.rp .ky-stamp svg.seal { width: 9.6mm; height: 9.6mm; }
.rp .fs-stamp svg.seal { width: 11.5mm; height: 11.5mm; }
.rp .gf .gf-stamp svg.seal { width: 11mm; height: 11mm; }
`;

// 押印欄の1行：名前を入れた欄に、その人の印を置く。右端は、空なら作成者の印（st：{ 欄の名前: 氏名 }）
export const stampCells = (labels, by, st) => stampNames(labels, by, st).map(n => `<td>${sealSvg(n)}</td>`).join('');

// Excel の押印欄：欄ごとに、その人の印の絵を貼る。opt.seals：{ 氏名: PNG }（opt.seal だけのときは、右端に貼る）　cells：欄ごとの [行1, 列1, 行2, 列2]
export function stampAll(wb, ws, labels, by, st, opt, cells, size) {
  stampNames(labels, by, st).forEach((n, k) => { const png = (n && opt.seals?.[n]) || (k === labels.length - 1 ? opt.seal : null); if (png) stampImage(wb, ws, png, ...cells[k], size); });
}

// Excel：印の絵（PNG）を、セルの範囲のまん中に置く。
//   位置は EMU（1px = 9525）でじかに指定する（ExcelJS の小数の指定は、列の幅が正しく入らないため）
export function stampImage(wb, ws, png, r1, c1, r2, c2, size = 52) {
  if (!png || !png.length) return false;
  const cw = c => (ws.getColumn(c).width || 9.14) * 7, rh = r => (ws.getRow(r).height || 15) * 96 / 72;
  let W = 0, H = 0;
  for (let c = c1; c <= c2; c++) W += cw(c);
  for (let r = r1; r <= r2; r++) H += rh(r);
  const sz = Math.max(16, Math.round(Math.min(size, W - 6, H - 6)));
  const at = (off, a, b, f) => { for (let k = a; ; k++) { const w = f(k); if (off < w || k === b) return [k - 1, Math.max(0, Math.round(off * 9525))]; off -= w; } };
  const [nc, co] = at((W - sz) / 2, c1, c2, cw), [nr, ro] = at((H - sz) / 2, r1, r2, rh);
  ws.addImage(wb.addImage({ buffer: png, extension: 'png' }), { tl: { nativeCol: nc, nativeColOff: co, nativeRow: nr, nativeRowOff: ro }, ext: { width: sz, height: sz } });
  return true;
}
