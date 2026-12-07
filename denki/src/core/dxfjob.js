// DXF を読み込む手順（開く → 調べる → シートを選んで下絵にする）。
// 画面とは別の処理（Worker）からも、画面からも、同じものを使う（結果が食い違わないように）。
import { parseDxfBytes, placeShapes, flattenDxf, tooBig, UNIT_MM } from './dxfin.js';
import { indexEntities, detectSheets, flattenSheet } from './sheets.js';
import { DRAFT_MAX, CODE_RE } from './model.js';

// 1 回の読み込みで作るページの数・形の合計の上限（図面全体が重くなりすぎないように）
export const IMPORT_MAX_SHEETS = 100;
export const IMPORT_MAX_SHAPES = 200000;
// 形にするときに図形をたどる回数の上限（調べるときと同じ。選ばなかった画層の図形もたどるので、大きくしておく）
const BUILD_WORK = 60_000_000;
// 枠の外の図形を表すシートの番号
export const OUTSIDE = -1;
const OUTSIDE_LABEL = '枠の外';

// DWG の変換を待つ時間（ミリ秒）：大きさに合わせて延ばす（1MB あたり 8 秒。小さくても 90 秒、長くても 10 分）
export const convertTimeout = bytes => Math.min(600_000, Math.max(90_000, Math.round(bytes / 1048576 * 8) * 1000));

// DXF のバイト列を開いて調べる。返すのは { doc, ix, det, info }。info は画面へ送れる形（数・文字・配列だけ）
// opts.maxBytes：大きさの上限（省くと上限なし）、opts.note(段階)：進み具合（'parse'｜'index'｜'sheets'）
export function openDxf(bytes, opts = {}) {
  const maxBytes = opts.maxBytes === undefined ? Infinity : opts.maxBytes;
  if (bytes && bytes.length > maxBytes) throw new Error(tooBig(maxBytes));
  const note = typeof opts.note === 'function' ? opts.note : () => {};
  note('parse');
  const { doc, encoding } = parseDxfBytes(bytes);
  note('index');
  let ix;
  try { ix = indexEntities(doc, opts.index); } catch (err) {
    if (err && err.budget) throw Object.assign(new Error('図形が多すぎて、調べきれません。AutoCAD で要らない画層・ブロックを消すか、図面を分けてから保存してください'), { budget: true });
    throw err;
  }
  note('sheets');
  const det = detectSheets(doc, ix);
  const layers = [...ix.byLayer].map(([name, count]) => ({ name, count, off: !!(doc.layers.get(name) || {}).off }));
  const s = ix.seen;
  // 1 枚の下絵に入る形の数（これを超えるシートは、画層を減らさないと読めない）
  const perSheet = opts.perSheet > 0 ? opts.perSheet : DRAFT_MAX;
  const info = {
    version: doc.version, encoding, unitMm: UNIT_MM[doc.units] || 1, layers,
    counts: { line: s.line, poly: s.poly, circle: s.circle, arc: s.arc, text: s.text },
    total: ix.total, skipped: ix.skipped, truncated: doc.truncated,
    method: det.method,
    sheets: det.method === 'none' ? [] : det.sheets.map(q => ({ id: q.id, label: q.label, tagged: !!q.tagged, shapes: q.shapes, over: q.shapes > perSheet })),
    perSheet, sheetSize: det.size, outside: det.method === 'none' ? 0 : det.outside
  };
  return { doc, ix, det, info };
}

// 選んだシートを、1 枚ずつ下絵の元（{x, y, shapes}）にする。
// opts.sheetIds：シートの番号（省くと全部。枠の外は OUTSIDE）、opts.layers：画層（配列か Set。省くと表示されている画層の全部）、
// opts.mode・opts.scale・opts.area：置き方（placeShapes と同じ）、opts.whole：シートに分けずに全体を 1 枚にする
// 返すのは { drafts: [{ id, label, item, scale, box }], empty: [図形が無かったシートの札], total: 形の合計 }
export function buildSheets(job, opts = {}) {
  const { doc, det, info } = job;
  const layers = opts.layers instanceof Set ? opts.layers : Array.isArray(opts.layers) ? new Set(opts.layers) : new Set(info.layers.filter(l => !l.off).map(l => l.name));
  const perSheet = opts.perSheet > 0 ? opts.perSheet : DRAFT_MAX;
  const maxSheets = opts.maxSheets > 0 ? opts.maxSheets : IMPORT_MAX_SHEETS;
  const maxShapes = opts.maxShapes > 0 ? opts.maxShapes : IMPORT_MAX_SHAPES;
  const whole = info.method === 'none' || opts.whole === true;
  const place = flat => placeShapes(flat.shapes, { mode: opts.mode || 'fit', scale: opts.scale || 1, unitMm: info.unitMm, area: opts.area });
  const NOTHING = '読み込める図形がありません（モデル空間に図形が無いか、画層を全部外しています）';
  if (whole) {
    // シートなし：全体で 1 枚（いままでの読み方と同じ）
    let flat;
    try { flat = flattenDxf(doc, { layers, maxShapes: perSheet, maxWork: BUILD_WORK }); } catch (err) {
      if (err && err.budget) throw Object.assign(new Error(`図形が多すぎます（${perSheet.toLocaleString()} 個まで）。読み込む画層を減らすか、AutoCAD で図面を分けてから保存してください`), { budget: true });
      throw err;
    }
    if (!flat.shapes.length) throw new Error(NOTHING);
    const p = place(flat);
    return { drafts: [{ id: 0, label: '', tagged: false, item: { x: p.x, y: p.y, shapes: p.shapes }, scale: p.scale, box: p.box }], empty: [], total: p.shapes.length };
  }
  const ids = Array.isArray(opts.sheetIds) ? opts.sheetIds : det.sheets.map(q => q.id);
  if (!ids.length) throw new Error('読み込むシートを選んでください');
  if (ids.length > maxSheets) throw new Error(`一度に読み込めるシートは ${maxSheets} 枚までです。選ぶシートを減らして、何回かに分けて読み込んでください`);
  const byId = new Map(det.sheets.map(q => [q.id, q]));
  const drafts = [], empty = [];
  let total = 0;
  for (const id of ids) {
    const sheet = id === OUTSIDE ? { id: OUTSIDE, label: OUTSIDE_LABEL } : byId.get(id);
    if (!sheet) continue;
    let flat;
    try { flat = flattenSheet(doc, det, sheet, { layers, maxShapes: perSheet, maxWork: BUILD_WORK }); } catch (err) {
      if (err && err.budget) throw Object.assign(new Error(`シート「${sheet.label}」は図形が多すぎます（1 枚 ${perSheet.toLocaleString()} 個まで）。読み込む画層を減らしてください`), { budget: true });
      throw err;
    }
    if (!flat.shapes.length) { empty.push(sheet.label); continue; }
    total += flat.shapes.length;
    if (total > maxShapes) throw Object.assign(new Error(`選んだシートの図形が多すぎます（合わせて ${maxShapes.toLocaleString()} 個まで）。選ぶシートか画層を減らして、何回かに分けて読み込んでください`), { budget: true });
    const p = place(flat);
    drafts.push({ id, label: sheet.label, tagged: !!sheet.tagged, item: { x: p.x, y: p.y, shapes: p.shapes }, scale: p.scale, box: p.box });
  }
  if (!drafts.length) throw new Error(NOTHING);
  return { drafts, empty, total };
}

// 読み込んだシートに付けるページコード。札がコードとして使え（英数字 8 文字まで）、空いていれば札。
// そうでなければ start からの空き番号（2 桁。使い切ったら 3 桁の 100〜999）。空きが無ければ空文字
export function pageCodes(usedCodes, labels, start = 5) {
  const used = new Set(usedCodes);
  // 札をそのまま使えるものを先に決める（空き番号が、あとの札とぶつからないように）
  const out = labels.map(label => {
    if (typeof label === 'string' && CODE_RE.test(label) && !used.has(label)) { used.add(label); return label; }
    return null;
  });
  return out.map(c => {
    if (c !== null) return c;
    for (let n = start; n < 1000; n++) { const v = String(n).padStart(2, '0'); if (!used.has(v)) { used.add(v); return v; } }
    return '';
  });
}
