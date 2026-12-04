// ページ → 描画リスト（Prim の配列）。画面（SVG）・印刷・DXF はこれを描くだけにする。
// Prim = { k:'line'|'poly'|'rect'|'circle'|'arc'|'text', ...座標, layer, color, dash?, fill?, itemId?, screenOnly? }
import { resolveSymbol, symbolWorld, labelPos } from './symbols.js';
import { frameShapes, LADDER, SHEET } from './frame.js';
import { junctions, buildNets } from './net.js';
import { buildXref, fmtRef } from './xref.js';
import { tocRows } from './toc.js';
import { rnd } from './geom.js';
import { cardShapes, tableShapes } from './iocard.js';
import { isApt, aptTocRows } from './pages.js';
import { specShapes } from './spec.js';
import { aptBomRows, BOM_PER_PAGE } from './bom.js';
import { fitH } from './aptframe.js';

const BOX_W = 6, BOX_H = 3.5;

export function renderSheet(project, sheet, ctx = {}) {
  const nets = ctx.nets || buildNets(project);
  const xref = ctx.xref || buildXref(project);
  const P = [...frameShapes(project, sheet, ctx.frame || {})];
  const push = (prim, it, layer, color) => P.push({ ...prim, layer: prim.layer || layer, color: prim.color || color || 'k', ...(it ? { itemId: it.id } : {}) });
  const text = (x, y, s, h, anchor, it, layer = 'text', color = 'k', extra = {}) => {
    if (s === '' || s == null) return;
    push({ k: 'text', x: rnd(x), y: rnd(y), s: String(s), h, rot: extra.rot || 0, anchor: anchor || 'middle', ...extra }, it, layer, color);
  };
  // 2段の枠（上段 ページ番号、下段 位置）を横に並べる
  const refBoxes = (x0, yTop, refs, it, color) => {
    refs.forEach((r, i) => {
      const x = x0 + i * BOX_W;
      push({ k: 'rect', x: rnd(x), y: rnd(yTop), w: BOX_W, h: BOX_H, xref: true }, it, 'text', color);
      push({ k: 'rect', x: rnd(x), y: rnd(yTop + BOX_H), w: BOX_W, h: BOX_H, xref: true }, it, 'text', color);
      text(x + BOX_W / 2, yTop + BOX_H / 2, r.page, 2, 'middle', it, 'text', color);
      text(x + BOX_W / 2, yTop + BOX_H * 1.5, r.pos, 2, 'middle', it, 'text', color);
    });
  };

  const apt = isApt(sheet);
  // 入出力回路のページ（I/O カードがある）は行の間隔が 10mm なので、型式を部品の横に出さない（部品表には出る）
  const showModel = !sheet.items.some(i => i.t === 'iocard');
  const nth = frame => project.sheets.filter(s => s.frame === frame).indexOf(sheet);
  if (sheet.frame === 'aptToc') drawAptToc(project, P, nth('aptToc'));
  else if (sheet.frame === 'aptSpec') P.push(...specShapes(project));
  else if (sheet.frame === 'aptBom') drawAptBom(project, P, nth('aptBom'));
  if (sheet.frame === 'cover') drawCover(project, text, P, project.sheets.filter(s => s.frame === 'cover').indexOf(sheet));

  const warnIds = new Set();
  for (const w of xref.warnings) for (const id of w.items) warnIds.add(id);
  const badNets = new Set();
  for (const w of nets.warnings) for (const id of (w.nets || [w.net])) badNets.add(id);

  for (const it of sheet.items) {
    const color = it.color || 'k';
    switch (it.t) {
      case 'sym': {
        const d = resolveSymbol(project, it.sym);
        if (!d) {
          push({ k: 'rect', x: it.x - 5, y: it.y - 5, w: 10, h: 10, dash: true }, it, 'symbol', 'r');
          text(it.x, it.y, `？${it.sym}`, 2, 'middle', it, 'text', 'r');
          warnIds.add(it.id);
          break;
        }
        const w = symbolWorld(d, it);
        for (const s of w.shapes) push({ ...s, layer: s.k === 'text' ? 'text' : 'symbol' }, it, 'symbol', color);
        // 図記号の中に {tag} があれば、上の記号の文字は出さない（二重にしない）
        const tagInside = d.shapes.some(s => s.k === 'text' && String(s.s).includes('{tag}'));
        if (it.tag && !tagInside) { const lp = labelPos(d, it, 'tag'); text(lp.x, lp.y, it.tag, 2.5, lp.anchor, it, 'text', color); }
        const xr = xref.byItem.get(it.id);
        if (d.role === 'body' && xr) {
          let x0, y0, modelPos;
          if (apt) {
            // APT様式：コイルの下に「接点の種類｜使っている場所」を縦に並べる
            const KW = 4, RW = 13, RH = 3.6, left = it.x - (KW + RW) / 2, top = it.y + 5;
            xr.refs.forEach((r, i) => {
              const y = top + RH * i;
              push({ k: 'rect', x: rnd(left), y: rnd(y), w: KW, h: RH, xref: true }, it, 'text', color);
              push({ k: 'rect', x: rnd(left + KW), y: rnd(y), w: RW, h: RH, xref: true }, it, 'text', color);
              text(left + KW / 2, y + RH / 2, r.kind || 'a', 2, 'middle', it, 'text', color);
              text(left + KW + RW / 2, y + RH / 2, fmtRef(r), 2, 'middle', it, 'text', color);
            });
            x0 = null;
            modelPos = [it.x, top + RH * xr.refs.length + 2.5, 'middle'];
          } else if (sheet.frame === 'ladder') {
            const busR = it.x < LADDER.split ? LADDER.busX[1] : LADDER.busX[3];
            x0 = Math.max(busR, it.x + 7) + 3; y0 = it.y - BOX_H;
            modelPos = [x0 + xr.refs.length * BOX_W + 1, it.y, 'start'];
          } else {
            x0 = it.x - (xr.refs.length * BOX_W) / 2; y0 = it.y + 4;
            modelPos = [it.x, y0 + BOX_H * 2 + 2.5, 'middle'];
          }
          if (x0 !== null) refBoxes(x0, y0, xr.refs, it, color);
          if (showModel && it.attrs && it.attrs['型式']) text(modelPos[0], modelPos[1], it.attrs['型式'], 2, modelPos[2], it, 'text', color);
        } else if (showModel && d.role === 'solo' && it.attrs && it.attrs['型式']) {
          // ブレーカの AF/AT など、単独の部品の型式は記号の上に
          const lp = labelPos(d, it, 'tag');
          text(lp.x, lp.y - 3, it.attrs['型式'], 2, lp.anchor, it, 'text', color);
        } else if (d.role === 'acc' && xr && xr.refs.length) {
          const lp = labelPos(d, it, 'ref');
          text(lp.x, lp.y, fmtRef(xr.refs[0]), 2, lp.anchor, it, 'text', color);
        }
        break;
      }
      case 'conn': {
        // 行き先：相手の位置を1段の枠（例 2-4A）で。5mm 間隔の線に並べても重ならない高さ
        const xr = xref.byItem.get(it.id);
        const ref = xr && xr.refs.length ? fmtRef(xr.refs[0]) + (xr.refs.length > 1 ? '…' : '') : '';
        const CW = 11, CH = 3.6;
        const dir = it.rot === 180 ? -1 : 1;
        const vertical = it.rot === 90 || it.rot === 270;
        const vdir = it.rot === 270 ? -1 : 1;
        if (apt) {
          // APT様式：矢印（信号の流れる向き＝右か下）と相手の位置。枠は出さない
          const refText = xr && xr.refs.length ? fmtRef(xr.refs[0]) : '?';
          const rc = xr && xr.refs.length ? color : 'r';
          const tri = pts => push({ k: 'poly', pts: pts.map(q => [rnd(q[0]), rnd(q[1])]), closed: true, fill: true }, it, 'wire', color);
          const { x, y } = it;
          if (it.rot === 0) {
            push({ k: 'line', x1: x, y1: y, x2: x + 3, y2: y }, it, 'wire', color);
            tri([[x + 3, y - 1.2], [x + 5.5, y], [x + 3, y + 1.2]]);
            text(x + 6.5, y, refText, 2, 'start', it, 'text', rc);
            text(x + 1.5, y - 2, it.signal, 1.8, 'middle', it, 'text', color);
          } else if (it.rot === 180) {
            text(x - 6.5, y, refText, 2, 'end', it, 'text', rc);
            tri([[x - 5.5, y - 1.2], [x - 3, y], [x - 5.5, y + 1.2]]);
            push({ k: 'line', x1: x - 3, y1: y, x2: x, y2: y }, it, 'wire', color);
            text(x - 1.5, y - 2, it.signal, 1.8, 'middle', it, 'text', color);
          } else if (it.rot === 90) {
            push({ k: 'line', x1: x, y1: y, x2: x, y2: y + 3 }, it, 'wire', color);
            tri([[x - 1.2, y + 3], [x, y + 5.5], [x + 1.2, y + 3]]);
            text(x, y + 8, refText, 2, 'middle', it, 'text', rc);
            text(x + 1.5, y + 1.5, it.signal, 1.8, 'start', it, 'text', color);
          } else {
            text(x, y - 8, refText, 2, 'middle', it, 'text', rc);
            tri([[x - 1.2, y - 5.5], [x, y - 3], [x + 1.2, y - 5.5]]);
            push({ k: 'line', x1: x, y1: y - 3, x2: x, y2: y }, it, 'wire', color);
            text(x + 1.5, y - 1.5, it.signal, 1.8, 'start', it, 'text', color);
          }
          break;
        }
        if (vertical) {
          push({ k: 'line', x1: it.x, y1: it.y, x2: it.x, y2: it.y + vdir * 2 }, it, 'wire', color);
          const yTop = vdir > 0 ? it.y + 2 : it.y - 2 - CH;
          push({ k: 'rect', x: rnd(it.x - CW / 2), y: rnd(yTop), w: CW, h: CH, xref: true }, it, 'text', color);
          text(it.x, yTop + CH / 2, ref, 2, 'middle', it, 'text', color);
          text(it.x + CW / 2 + 1, yTop + CH / 2, it.signal, 2.5, 'start', it, 'text', color);
        } else {
          push({ k: 'line', x1: it.x, y1: it.y, x2: it.x + dir * 2, y2: it.y }, it, 'wire', color);
          const x0 = dir > 0 ? it.x + 2 : it.x - 2 - CW;
          push({ k: 'rect', x: rnd(x0), y: rnd(it.y - CH / 2), w: CW, h: CH, xref: true }, it, 'text', color);
          text(x0 + CW / 2, it.y, ref, 2, 'middle', it, 'text', color);
          text(dir > 0 ? x0 + CW + 1 : x0 - 1, it.y, it.signal, 2.5, dir > 0 ? 'start' : 'end', it, 'text', color);
        }
        break;
      }
      case 'wire': {
        push({ k: 'poly', pts: it.pts.map(q => [q[0], q[1]]), closed: false, dash: it.style === 'dash' }, it, 'wire', color);
        const [a, b] = longestSeg(it.pts);
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const horiz = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]);
        if (it.style === 'shield') push({ k: 'poly', pts: ellipse(mx, my, horiz ? 2 : 3.2, horiz ? 3.2 : 2), closed: true, dash: true }, it, 'wire', color);
        if (it.style === 'twist') push({ k: 'poly', pts: twist(mx, my, horiz), closed: false }, it, 'wire', color);
        const [f0, f1] = [it.pts[0], it.pts[1]];
        const fh = Math.abs(f0[1] - f1[1]) < Math.abs(f0[0] - f1[0]);
        const fx = (f0[0] + f1[0]) / 2, fy = (f0[1] + f1[1]) / 2;
        if (it.showNo && it.no) {
          if (fh) text(fx, fy - 1.5, it.no, 2.5, 'middle', it, 'text', color);
          else text(fx + 1.5, fy, it.no, 2.5, 'start', it, 'text', color);
        }
        if (it.size) {
          if (horiz) text(mx + 4, my - 1.5, it.size, 2, 'start', it, 'text', color);
          else text(mx - 1.5, my + 4, it.size, 2, 'end', it, 'text', color);
        }
        if (badNets.has(nets.netOf.get(it.id))) warnIds.add(it.id);
        break;
      }
      case 'text': {
        // 改行ごとに1行の文字にする（DXF の値に改行を入れない）
        const lines = it.text.split(/\r?\n/);
        const a = ((it.rot || 0) * Math.PI) / 180, step = it.h * 1.4;
        lines.forEach((ln, i) => text(it.x - Math.sin(a) * step * i, it.y + Math.cos(a) * step * i, ln, it.h, 'start', it, 'text', color, { rot: it.rot || 0 }));
        if (it.box) {
          const w = Math.max(...lines.map(l => l.length)) * it.h * 0.95 + 2;
          push({ k: 'rect', x: rnd(it.x - 1), y: rnd(it.y - it.h * 0.75), w: rnd(w), h: rnd(it.h * 1.5 + step * (lines.length - 1)) }, it, 'text', color);
        }
        break;
      }
      case 'line': push({ k: 'line', x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2, dash: it.dash }, it, 'aux', color); break;
      case 'rect': push({ k: 'rect', x: it.x, y: it.y, w: it.w, h: it.h, dash: it.dash }, it, 'aux', color); break;
      case 'circle': push({ k: 'circle', cx: it.cx, cy: it.cy, r: it.r, dash: it.dash }, it, 'aux', color); break;
      case 'iocard':
        for (const s of cardShapes(it)) push({ ...s, ...(s.k === 'text' ? { rot: 0 } : {}) }, it, s.k === 'text' ? 'text' : 'symbol', color);
        break;
      case 'table':
        for (const s of tableShapes(it)) push({ ...s, ...(s.k === 'text' ? { rot: 0 } : {}) }, it, s.k === 'text' ? 'text' : 'aux', color);
        break;
      case 'draft':
        // 下絵（DXF から読み込んだ図形）：x,y だけずらして、そのまま描く
        for (const s of it.shapes) {
          const c = s.c || color, dx = it.x, dy = it.y;
          if (s.k === 'line') push({ k: 'line', x1: rnd(s.x1 + dx), y1: rnd(s.y1 + dy), x2: rnd(s.x2 + dx), y2: rnd(s.y2 + dy), dash: !!s.dash }, it, 'aux', c);
          else if (s.k === 'circle') push({ k: 'circle', cx: rnd(s.cx + dx), cy: rnd(s.cy + dy), r: s.r, dash: !!s.dash, ...(s.fill ? { fill: true } : {}) }, it, 'aux', c);
          else if (s.k === 'arc') push({ k: 'arc', cx: rnd(s.cx + dx), cy: rnd(s.cy + dy), r: s.r, a0: s.a0, a1: s.a1, dash: !!s.dash }, it, 'aux', c);
          else if (s.k === 'poly') push({ k: 'poly', pts: s.pts.map(q => [rnd(q[0] + dx), rnd(q[1] + dy)]), closed: !!s.closed, fill: !!s.fill, dash: !!s.dash }, it, 'aux', c);
          else if (s.k === 'text') push({ k: 'text', x: rnd(s.x + dx), y: rnd(s.y + dy), s: s.s, h: s.h, rot: s.rot || 0, anchor: s.anchor || 'start', ...(s.wf ? { wf: s.wf } : {}) }, it, 'text', c);
        }
        break;
      case 'rev': {
        const s = 5, h = s * Math.sqrt(3) / 2;
        push({ k: 'poly', pts: [[it.x, rnd(it.y - h * 2 / 3)], [rnd(it.x - s / 2), rnd(it.y + h / 3)], [rnd(it.x + s / 2), rnd(it.y + h / 3)]], closed: true }, it, 'rev', 'r');
        text(it.x, it.y + 0.3, it.no, 2.2, 'middle', it, 'rev', 'r');
        break;
      }
      default: break;
    }
  }

  for (const [x, y] of junctions(project, sheet)) P.push({ k: 'circle', cx: x, cy: y, r: 0.8, fill: true, layer: 'wire', color: 'k' });

  for (const it of sheet.items) {
    if (!warnIds.has(it.id)) continue;
    const c = it.t === 'wire' ? it.pts[0] : [it.x, it.y];
    P.push({ k: 'circle', cx: c[0], cy: c[1], r: 6, dash: true, layer: 'aux', color: 'r', screenOnly: true, itemId: it.id });
  }
  return P;
}

function longestSeg(pts) {
  let best = [pts[0], pts[1]], L = -1;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (l > L) { L = l; best = [pts[i - 1], pts[i]]; }
  }
  return best;
}

function ellipse(cx, cy, rx, ry) {
  const out = [];
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; out.push([rnd(cx + rx * Math.cos(a)), rnd(cy + ry * Math.sin(a))]); }
  return out;
}

function twist(cx, cy, horiz) {
  const out = [];
  for (let i = 0; i <= 32; i++) {
    const t = (i / 32) * 8 - 4, s = 1.2 * Math.sin((i / 32) * Math.PI * 4);
    out.push(horiz ? [rnd(cx + t), rnd(cy + s)] : [rnd(cx + s), rnd(cy + t)]);
  }
  return out;
}

// 目次は表紙1枚に30行。31行目からは次の表紙に続ける
function drawCover(project, text, P, coverIndex = 0) {
  const info = project.info;
  const line = (x1, y1, x2, y2) => P.push({ k: 'line', x1, y1, x2, y2, lw: 0.25, layer: 'frame', color: 'k' });
  if (info.customer) text(SHEET.w / 2, 45, `${info.customer} 殿`, 6);
  text(SHEET.w / 2, 65, info.name, 7);
  line(110, 70, 310, 70);
  if (info.jobNo) text(SHEET.w / 2, 80, `工番 ${info.jobNo}`, 4);
  text(30, 98, '目次', 5, 'start');
  const rows = tocRows(project);
  const cols = [['項目', 12], ['題名', 80], ['図面番号', 45], ['番地', 18], ['△', 15]];
  const RH = 8, top = 104;
  [30, 220].forEach((x0, half) => {
    let x = x0;
    const xs = cols.map(([, w]) => { const r = x; x += w; return r; });
    xs.push(x);
    const y1 = top + RH * 16;
    for (let r = 0; r <= 16; r++) line(x0, top + r * RH, x, top + r * RH);
    for (const xx of xs) line(xx, top, xx, y1);
    cols.forEach(([h], j) => text((xs[j] + xs[j + 1]) / 2, top + RH / 2, h, 2.5));
    rows.slice(coverIndex * 30 + half * 15, coverIndex * 30 + half * 15 + 15).forEach((row, i) => {
      const y = top + RH * (i + 1) + RH / 2;
      text((xs[0] + xs[1]) / 2, y, row.item, 2.5);
      text(xs[1] + 1.5, y, row.title, 2.5, 'start');
      text((xs[2] + xs[3]) / 2, y, row.dwgNo, 2.5);
      text((xs[3] + xs[4]) / 2, y, row.page, 2.5);
      text((xs[4] + xs[5]) / 2, y, row.rev, 2.5);
    });
  });
}

// 表（見出し＋行）を左右に2つ描く。cell(row, 列の番号) が文字を返す
function twoTables(P, { xs0, cols, heads, top, rowH, n, rows, cell, headH = 2.5 }) {
  const line = (x1, y1, x2, y2, lw = 0.25) => P.push({ k: 'line', x1, y1, x2, y2, lw, layer: 'aux', color: 'k' });
  const text = (x, y, s, h, anchor = 'middle') => { if (s !== '' && s != null) P.push({ k: 'text', x, y, s: String(s), h, rot: 0, anchor, layer: 'text', color: 'k' }); };
  xs0.forEach((x0, half) => {
    let x = x0;
    const xs = cols.map(w => { const r = x; x += w; return r; });
    xs.push(x);
    for (let r = 0; r <= n + 1; r++) line(x0, top + r * rowH, x, top + r * rowH, r === 0 || r === 1 || r === n + 1 ? 0.35 : 0.18);
    for (const xx of xs) line(xx, top, xx, top + rowH * (n + 1), 0.25);
    heads.forEach((hd, j) => text((xs[j] + xs[j + 1]) / 2, top + rowH / 2, hd, fitH(hd, cols[j] - 1, headH)));
    rows.slice(half * n, half * n + n).forEach((row, i) => {
      const y = top + rowH * (i + 1) + rowH / 2;
      cols.forEach((w, j) => {
        const c = cell(row, j);
        if (!c || c.s === '' || c.s == null) return;
        const h = fitH(c.s, w - 2, c.h || 2.5);
        if (c.anchor === 'start') text(xs[j] + 1.2, y, c.s, h, 'start'); else text((xs[j] + xs[j + 1]) / 2, y, c.s, h);
      });
    });
  });
}

// 目次（APT様式）：1ページ 52 行。図番の列はどの行も盤の図番
function drawAptToc(project, P, index) {
  const N = 26;
  const rows = aptTocRows(project).slice(index * N * 2, index * N * 2 + N * 2);
  twoTables(P, {
    xs0: [33, 213], cols: [12, 75, 44, 44], heads: ['ページ', '名　　称', '図　　番', '備　　考'], top: 48, rowH: 7, n: N, rows,
    cell: (row, j) => (row === null ? null : [{ s: row.code }, { s: row.title, anchor: 'start' }, { s: project.info.dwgNo }, { s: row.rev }][j])
  });
}

// 部品表（APT様式）：1ページ 56 行。No. は空の行にも出す
function drawAptBom(project, P, index) {
  const N = 28;
  const all = aptBomRows(project);
  const rows = Array.from({ length: BOM_PER_PAGE }, (_, i) => all[index * BOM_PER_PAGE + i] || { no: index * BOM_PER_PAGE + i + 1, tag: '', name: '', model: '', maker: '', qty: '', rating: '' });
  twoTables(P, {
    xs0: [20, 215], cols: [9, 22, 40, 42, 22, 10, 40], heads: ['No.', '器具番号', '部品名', '型式', 'メーカー', '数量', '定格'], top: 18, rowH: 8, n: N, rows, headH: 3,
    cell: (row, j) => [{ s: row.no, h: 3 }, { s: row.tag, anchor: 'start' }, { s: row.name, anchor: 'start' }, { s: row.model, anchor: 'start' }, { s: row.maker, anchor: 'start' }, { s: row.qty }, { s: row.rating, anchor: 'start' }][j]
  });
}
