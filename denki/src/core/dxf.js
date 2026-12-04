// 描画リスト → DXF（R12）。単位 mm、用紙と同じ 1:1。y は上向きに直す（297 - y）。
// target 'autocad'：日本語を \U+XXXX にした ASCII／'jwcad'：Shift_JIS（$DWGCODEPAGE ANSI_932）
import { encodeSjis } from './sjis.js';
import { SHEET } from './frame.js';

const LAYERS = { frame: 'FRAME', symbol: 'SYMBOL', wire: 'WIRE', text: 'TEXT', aux: 'AUX', rev: 'REV' };
const COLORS = { k: 7, r: 1, b: 5 };
export const PAGE_GAP = 440;

const num = v => { const r = Math.round(v * 10000) / 10000; return String(r === 0 ? 0 : r); };
const norm = a => ((a % 360) + 360) % 360;

export function toDxf(pages, { target = 'autocad' } = {}) {
  const L = [];
  const g = (code, val) => { L.push(String(code).padStart(3, ' ')); L.push(String(val)); };

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$DWGCODEPAGE'); g(3, target === 'jwcad' ? 'ANSI_932' : 'ANSI_1252');
  g(9, '$INSUNITS'); g(70, 4);
  g(9, '$EXTMIN'); g(10, 0); g(20, 0); g(30, 0);
  g(9, '$EXTMAX'); g(10, num(PAGE_GAP * Math.max(0, pages.length - 1) + SHEET.w)); g(20, SHEET.h); g(30, 0);
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
  g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, '__ __ __'); g(72, 65); g(73, 2); g(40, 3); g(49, 2); g(49, -1);
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, Object.keys(LAYERS).length);
  for (const name of Object.values(LAYERS)) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, 7); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1);
  g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'msgothic.ttc'); g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  pages.forEach((page, idx) => {
    const ox = idx * PAGE_GAP;
    const X = x => num(x + ox);
    const Y = y => num(SHEET.h - y);
    for (const p of page.prims) {
      if (p.screenOnly) continue;
      const head = type => {
        g(0, type); g(8, LAYERS[p.layer] || 'AUX');
        if (p.dash) g(6, 'DASHED');
        g(62, COLORS[p.color] || 7);
      };
      switch (p.k) {
        case 'line':
          head('LINE'); g(10, X(p.x1)); g(20, Y(p.y1)); g(30, 0); g(11, X(p.x2)); g(21, Y(p.y2)); g(31, 0);
          break;
        case 'rect':
        case 'poly': {
          const pts = p.k === 'rect' ? [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]] : p.pts;
          head('POLYLINE'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, p.k === 'rect' || p.closed ? 1 : 0);
          for (const [x, y] of pts) { g(0, 'VERTEX'); g(8, LAYERS[p.layer] || 'AUX'); g(10, X(x)); g(20, Y(y)); g(30, 0); }
          g(0, 'SEQEND'); g(8, LAYERS[p.layer] || 'AUX');
          break;
        }
        case 'circle':
          if (p.fill) {
            // 塗った丸：幅つきの閉じた折れ線（ふくらみ 1 の2点）
            const w = p.r;
            head('POLYLINE'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 1); g(40, num(w)); g(41, num(w));
            for (const dx of [-p.r / 2, p.r / 2]) { g(0, 'VERTEX'); g(8, LAYERS[p.layer] || 'AUX'); g(10, X(p.cx + dx)); g(20, Y(p.cy)); g(30, 0); g(42, 1); }
            g(0, 'SEQEND'); g(8, LAYERS[p.layer] || 'AUX');
          } else {
            head('CIRCLE'); g(10, X(p.cx)); g(20, Y(p.cy)); g(30, 0); g(40, num(p.r));
          }
          break;
        case 'arc':
          // 画面（y 下向き・時計回り）の a0→a1 は、DXF（y 上向き・反時計回り）では -a1 → -a0
          head('ARC'); g(10, X(p.cx)); g(20, Y(p.cy)); g(30, 0); g(40, num(p.r)); g(50, num(norm(-p.a1))); g(51, num(norm(-p.a0)));
          break;
        case 'text': {
          const h = { start: 0, middle: 1, end: 2 }[p.anchor] ?? 0;
          head('TEXT'); g(10, X(p.x)); g(20, Y(p.y)); g(30, 0); g(40, num(p.h * 0.8)); g(1, String(p.s).replace(/[\r\n]+/g, ' '));
          if (p.wf) g(41, num(p.wf));
          if (p.rot) g(50, num(norm(-p.rot)));
          g(7, 'STANDARD'); g(72, h); g(11, X(p.x)); g(21, Y(p.y)); g(31, 0); g(73, 2);
          break;
        }
        default: break;
      }
    }
  });
  g(0, 'ENDSEC');
  g(0, 'EOF');
  const text = L.join('\r\n') + '\r\n';
  if (target === 'jwcad') return encodeSjis(text);
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    out += c < 0x80 ? ch : c <= 0xffff ? `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}` : '?';
  }
  return new TextEncoder().encode(out);
}
