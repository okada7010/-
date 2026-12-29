// 電気図面CAD 本体（画面の操作）
import { newProject, addSheet, addItem, newId, serializeProject, parseProject, History, cleanItem, sheetNo, CODE_RE } from '../core/model.js';
import { PAGE_KINDS, suggestCode, pageLabel, newAptProject, isApt, nextCodeAfter } from '../core/pages.js';
import { seqRows } from '../core/iocard.js';
import { runChecks, checkLabel } from '../core/check.js';
import { initDialogs } from './dialogs.js';
import { dwgToDxf } from './dwgload.js';
import { startImport } from './importer.js';
import { resolveSymbol, symbolWorld, BUILTIN, tagPrefix } from '../core/symbols.js';
import { buildNets, setWireNo, moveItems } from '../core/net.js';
import { buildXref } from '../core/xref.js';
import { renderSheet } from '../core/render.js';
import { locate } from '../core/frame.js';
import { newLibrary, parseLibrary, embedUsed, ensureSymbol, ensurePart, outdated, updateToLatest, mergeParsedLibrary } from '../core/library.js';
import { View } from './view.js';
import { hitTest, itemsInRect, snapPoint, orthoFrom, snapGrid, nextTag, nextRevNo } from './tools.js';
import { renderPages, renderPalette, renderProps, esc } from './panels.js';
import { initSymEditor } from './symedit.js';
import { initOutput } from './output.js';
import { buildSampleApt } from '../core/sample.js';
import { createBox } from './db.js';

const VERSION = '__VER__';
// 自動保存（図面一式）と、手元のライブラリの保存場所。右側は、Ver2.4 までの localStorage のキー（初回に写す）
const box = createBox('denki-cad', { autosave: 'denkicad.autosave.v1', library: 'denkicad.library.v1' });
const $ = s => document.querySelector(s);
const pad2 = n => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const stamp = () => todayIso().replaceAll('-', '');
const safeName = s => (s || '無題').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

const S = {
  project: null, sheetId: null, sel: new Set(), tool: 'select', placing: null, draft: null, grid: 2.5,
  lib: newLibrary(), clip: null, pasteN: 0, drag: null, mouse: null, ctx: null
};
const history = new History(200);
let view;

// 保存・出力の名前：日付_顧客_図面名称（顧客が空なら Ver1.0 と同じ）
const baseName = () => (S.project.info.customer ? `${stamp()}_${safeName(S.project.info.customer)}_${safeName(S.project.info.name)}` : `電気図面CAD_${safeName(S.project.info.name)}_${stamp()}`);

const app = {
  S, history, baseName,
  sheet: () => S.project.sheets.find(s => s.id === S.sheetId) || S.project.sheets[0],
  commit, refresh, toast, setTool, selectOnly, download, openDialog, saveLib, loadLibText, placeSymbol
};

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2800);
}

function commit(fn) {
  history.push(serializeProject(S.project));
  fn();
  refresh();
}

function computeCtx() {
  S.ctx = { nets: buildNets(S.project), xref: buildXref(S.project), frame: { company: S.lib.company, labels: S.lib.frameLabels, companyInfo: S.lib.companyInfo, logo: S.lib.logo } };
  return S.ctx;
}

function refresh(save = true) {
  if (!S.project.sheets.some(s => s.id === S.sheetId)) S.sheetId = S.project.sheets[0].id;
  const sheet = app.sheet();
  for (const id of [...S.sel]) if (!sheet.items.some(i => i.id === id)) S.sel.delete(id);
  const ctx = computeCtx();
  const prims = renderSheet(S.project, sheet, ctx);
  view.draw(prims);
  view.drawSel(prims.filter(p => p.itemId && S.sel.has(p.itemId) && !p.screenOnly));
  $('#projName').value = S.project.info.name;
  renderPages(app);
  renderProps(app);
  updateButtons();
  S.checks = runChecks(S.project, ctx);
  const nWarn = S.checks.length;
  const bw = $('#btnWarn');
  bw.hidden = !nWarn;
  bw.textContent = `出図前チェック ${nWarn}`;
  $('#stSel').textContent = S.sel.size ? `選択 ${S.sel.size}` : '';
  $('#stPage').textContent = `ページ ${pageLabel(S.project, sheet)}（${S.project.sheets.indexOf(sheet) + 1}/${S.project.sheets.length}）`;
  if (save) autosave();
}

function autosave() {
  clearTimeout(autosave.t);
  autosave.t = setTimeout(autosaveNow, 500);
}

async function autosaveNow() {
  clearTimeout(autosave.t);
  autosave.t = 0;
  try { embedUsed(S.project, S.lib); await box.save('autosave', serializeProject(S.project)); autosave.failed = false; } catch (e) {
    // 保存できない環境でも動かす。保存場所に入りきらないときなどは、1度だけ知らせる
    if (!autosave.failed) { autosave.failed = true; toast('ブラウザの自動保存ができませんでした（図面が大きく、入りきらない可能性があります）。「保存」でファイルに保存してください'); }
  }
}

function saveLib() {
  box.save('library', JSON.stringify(S.lib)).catch(() => toast('ライブラリをブラウザに保存できませんでした。「書き出す」でファイルに保存してください'));
}

// 消えない知らせ（自動保存が止まっているとき）
function saveWarn(msg) { const el = $('#saveWarn'); el.textContent = msg; el.hidden = false; }
const LOAD_NG = '前回の続きを読み込めませんでした。前のデータを消さないように、自動保存を止めています。ページを読み込み直してください。直らないときは、作ったものを「保存」でファイルにしてください';

function loadLibText(text) {
  const parsed = parseLibrary(text);
  const { lib, dropped } = parsed;
  // 手元のライブラリと合わせる（同じ ID は版の新しい方。手元だけのものは残す）
  S.lib = mergeParsedLibrary(S.lib, parsed);
  saveLib();
  renderPalette(app);
  refresh(false);
  toast(`ライブラリを読み込みました（読み込んだ図記号 ${Object.keys(lib.symbols).length}・共通部品 ${Object.keys(lib.parts).length}。手元のものと合わせました${dropped ? `。読めなかったもの ${dropped}` : ''}）`);
  checkOutdated();
}

function updateButtons() {
  document.querySelectorAll('[data-need=sel]').forEach(b => { b.disabled = !S.sel.size; });
  $('[data-act=undo]').disabled = !history.canUndo;
  $('[data-act=redo]').disabled = !history.canRedo;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool && !S.placing));
  $('#gridSel').value = String(S.grid);
}

const HINTS = {
  select: 'クリック＝選択（Shift で追加）／何もない所をドラッグ＝範囲選択／部品をドラッグ＝移動／右ドラッグ＝画面の移動／ホイール＝拡大縮小',
  place: 'クリックで置く（続けて置ける）／R＝回転、M＝反転／Esc＝やめる',
  wire: 'クリックで点を打つ（縦横にそろう）／端子・線・母線の上で終わる／Enter・ダブルクリック＝終わる／Esc＝やめる',
  text: 'クリックした所に文字を置き、右の欄で直す',
  line: '始点と終点をクリック', rect: '2つの角をクリック', circle: '中心と、円の上の1点をクリック',
  rev: 'クリックした所に改訂▲を置く（ページの改訂の行も足せる）',
  conn: 'クリックした所に行き先（ページ間接続）を置き、右の欄で信号名を入れる',
  iocard: 'クリックした所に I/O カード（1行目の端子の位置）を置く。右の欄の「I/O表を編集」で、アドレス・コメントを入れる',
  table: 'クリックした所に表（左上の位置）を置く。右の欄の「表を編集」で、列の幅と中身を入れる'
};

function renderCtx() {
  const key = S.placing ? 'place' : S.tool;
  const label = S.placing ? `置く：${S.placing.label}` : ({ select: '選択', wire: '配線', text: '文字', line: '線', rect: '四角', circle: '円', rev: '改訂▲', conn: '行き先', iocard: 'I/Oカード', table: '表' }[S.tool]);
  $('#ctx').innerHTML = `<b>${esc(label)}</b><span class="tip">${esc(HINTS[key])}</span>`;
}

function setTool(tool) {
  S.tool = tool;
  S.placing = null;
  S.draft = null;
  view.drawGhost(null);
  renderCtx();
  renderPalette(app);
  updateButtons();
}

function selectOnly(ids) { S.sel = new Set(ids); refresh(false); }

function placeSymbol(symId, partId = null) {
  if (partId) ensurePart(S.project, S.lib, partId);
  ensureSymbol(S.project, S.lib, symId);
  const d = resolveSymbol(S.project, symId);
  if (!d) { toast('図記号が見つかりません'); return; }
  const part = partId ? S.project.parts[partId] : null;
  setTool('select');
  S.placing = { sym: symId, part: partId, rot: 0, mir: false, label: part ? part.name : d.name, prefix: tagPrefix(d, S.project.info.tagStyle, part ? part.prefix : undefined), attrs: part ? { ...part.attrs } : {} };
  renderCtx(); renderPalette(app); updateButtons();
}

// ---------- マウス ----------
const tolMm = () => Math.max(1.2, view.mmPerPx * 6);
const snapped = (x, y) => [snapGrid(x, S.grid), snapGrid(y, S.grid)];

function ghost(x, y) {
  if (S.placing) {
    const d = resolveSymbol(S.project, S.placing.sym);
    const [gx, gy] = snapped(x, y);
    const w = symbolWorld(d, { x: gx, y: gy, rot: S.placing.rot, mir: S.placing.mir, tag: nextTag(S.project, S.placing.prefix) });
    view.drawGhost(w.shapes.map(s => ({ ...s, layer: 'symbol' })));
    return;
  }
  if (S.tool === 'wire' && S.draft && S.draft.length) {
    const sp = snapPoint(S.project, app.sheet(), x, y, S.grid, tolMm());
    const last = S.draft[S.draft.length - 1];
    const p = sp.on ? sp.pt : orthoFrom(last, sp.pt);
    const pts = [...S.draft];
    if (sp.on && p[0] !== last[0] && p[1] !== last[1]) pts.push([p[0], last[1]]);
    pts.push(p);
    view.drawGhost([{ k: 'poly', pts, closed: false, layer: 'wire' }]);
    return;
  }
  if (['line', 'rect', 'circle'].includes(S.tool) && S.draft) {
    const [ax, ay] = S.draft[0];
    const [bx, by] = snapped(x, y);
    const g = S.tool === 'line' ? { k: 'line', x1: ax, y1: ay, x2: bx, y2: by }
      : S.tool === 'rect' ? { k: 'rect', x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }
        : { k: 'circle', cx: ax, cy: ay, r: Math.max(0.5, Math.hypot(bx - ax, by - ay)) };
    view.drawGhost([{ ...g, layer: 'aux' }]);
    return;
  }
  view.drawGhost(null);
}

function finishWire() {
  const pts = [];
  for (const p of S.draft || []) if (!pts.length || pts[pts.length - 1][0] !== p[0] || pts[pts.length - 1][1] !== p[1]) pts.push(p);
  // 一直線上の途中の点を省く
  const clean = pts.filter((p, i) => i === 0 || i === pts.length - 1 || !((pts[i - 1][0] === p[0] && p[0] === pts[i + 1][0]) || (pts[i - 1][1] === p[1] && p[1] === pts[i + 1][1])));
  S.draft = null;
  view.drawGhost(null);
  if (clean.length >= 2) commit(() => { addItem(S.project, app.sheet(), { t: 'wire', pts: clean, no: '', size: '', style: 'solid', color: 'k', showNo: false }); });
}

function onDown(e) {
  if (e.button === 1 || e.button === 2) { S.drag = { pan: true, x: e.clientX, y: e.clientY }; return; }
  if (e.button !== 0) return;
  const [x, y] = view.clientToMm(e.clientX, e.clientY);
  const sheet = app.sheet();
  if (S.placing) {
    const [gx, gy] = snapped(x, y);
    const pl = S.placing;
    commit(() => {
      const it = addItem(S.project, sheet, { t: 'sym', sym: pl.sym, x: gx, y: gy, rot: pl.rot, mir: pl.mir, tag: nextTag(S.project, pl.prefix), part: pl.part, attrs: { ...pl.attrs }, color: 'k' });
      S.sel = new Set([it.id]);
    });
    return;
  }
  switch (S.tool) {
    case 'wire': {
      const sp = snapPoint(S.project, sheet, x, y, S.grid, tolMm());
      if (!S.draft || !S.draft.length) { S.draft = [sp.pt]; ghost(x, y); return; }
      const last = S.draft[S.draft.length - 1];
      let p = sp.on ? sp.pt : orthoFrom(last, sp.pt);
      if (sp.on && p[0] !== last[0] && p[1] !== last[1]) S.draft.push([p[0], last[1]]);
      S.draft.push(p);
      if (sp.on && S.draft.length >= 2) finishWire();
      return;
    }
    case 'text': {
      const [gx, gy] = snapped(x, y);
      commit(() => { const it = addItem(S.project, sheet, { t: 'text', x: gx, y: gy, text: '文字', h: 3.5, rot: 0, color: 'k', box: false }); S.sel = new Set([it.id]); });
      setTool('select');
      const ta = $('#props [data-f=text]');
      if (ta) { ta.focus(); ta.select(); }
      return;
    }
    case 'conn': {
      const sp = snapPoint(S.project, sheet, x, y, S.grid, tolMm());
      commit(() => { const it = addItem(S.project, sheet, { t: 'conn', x: sp.pt[0], y: sp.pt[1], rot: 0, signal: '', color: 'k' }); S.sel = new Set([it.id]); });
      setTool('select');
      const f = $('#props [data-f=signal]');
      if (f) f.focus();
      return;
    }
    case 'rev': {
      const [gx, gy] = snapped(x, y);
      const no = nextRevNo(sheet);
      const addRow = !sheet.revisions.some(r => r.no === no) && confirm(`ページの改訂の行「△${no}」も足しますか？`);
      commit(() => {
        const it = addItem(S.project, sheet, { t: 'rev', x: gx, y: gy, no });
        if (addRow) sheet.revisions.push({ no, text: '', date: todayIso(), drawn: S.project.info.author, checked: '', approved: '' });
        S.sel = new Set([it.id]);
      });
      setTool('select');
      return;
    }
    case 'iocard': {
      const [gx, gy] = snapped(x, y);
      commit(() => { const it = addItem(S.project, sheet, { t: 'iocard', x: gx, y: gy, dir: 'in', model: '', volt: 'DC24V', slot: '', rows: seqRows({ start: 'X00', count: 16, extra: ['COM'] }), color: 'k' }); S.sel = new Set([it.id]); });
      setTool('select');
      return;
    }
    case 'table': {
      const [gx, gy] = snapped(x, y);
      commit(() => { const it = addItem(S.project, sheet, { t: 'table', x: gx, y: gy, cols: [25, 25, 25], rowH: 6, h: 2.5, cells: [['', '', ''], ['', '', ''], ['', '', '']], color: 'k' }); S.sel = new Set([it.id]); });
      setTool('select');
      return;
    }
    case 'line': case 'rect': case 'circle': {
      const p = snapped(x, y);
      if (!S.draft) { S.draft = [p]; return; }
      const [a, b] = [S.draft[0], p];
      const t = S.tool;
      S.draft = null;
      view.drawGhost(null);
      commit(() => {
        let it;
        if (t === 'line') it = addItem(S.project, sheet, { t, x1: a[0], y1: a[1], x2: b[0], y2: b[1], dash: false, color: 'k' });
        else if (t === 'rect') it = addItem(S.project, sheet, { t, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]) || S.grid, h: Math.abs(b[1] - a[1]) || S.grid, dash: false, color: 'k' });
        else it = addItem(S.project, sheet, { t, cx: a[0], cy: a[1], r: Math.max(S.grid, Math.hypot(b[0] - a[0], b[1] - a[1])), dash: false, color: 'k' });
        S.sel = new Set([it.id]);
      });
      return;
    }
    default: {
      const hit = hitTest(S.project, sheet, x, y, tolMm());
      if (hit) {
        if (e.shiftKey) { if (S.sel.has(hit.id)) S.sel.delete(hit.id); else S.sel.add(hit.id); refresh(false); return; }
        if (!S.sel.has(hit.id)) selectOnly([hit.id]);
        S.drag = { move: true, start: [x, y], done: [0, 0], pushed: false };
      } else {
        if (!e.shiftKey && S.sel.size) selectOnly([]);
        S.drag = { band: { x0: x, y0: y, x1: x, y1: y } };
      }
    }
  }
}

function onMove(e) {
  if (e.target.closest && !e.target.closest('#paperHost') && !S.drag) return;
  const [x, y] = view.clientToMm(e.clientX, e.clientY);
  S.mouse = [x, y];
  const sheet = app.sheet();
  $('#stPos').textContent = `X ${x.toFixed(1)}  Y ${y.toFixed(1)}  位置 ${locate(sheet, x, y) || '―'}`;
  const d = S.drag;
  if (d && d.pan) { view.panBy(e.clientX - d.x, e.clientY - d.y); d.x = e.clientX; d.y = e.clientY; return; }
  if (d && d.band) { d.band.x1 = x; d.band.y1 = y; view.drawBand(d.band); return; }
  if (d && d.move) {
    const tx = snapGrid(x - d.start[0], S.grid), ty = snapGrid(y - d.start[1], S.grid);
    const dx = tx - d.done[0], dy = ty - d.done[1];
    if (!dx && !dy) return;
    if (!d.pushed) { history.push(serializeProject(S.project)); d.pushed = true; }
    moveItems(S.project, sheet, S.sel, dx, dy);
    d.done = [tx, ty];
    refresh(false);
    return;
  }
  ghost(x, y);
}

function onUp() {
  const d = S.drag;
  S.drag = null;
  if (!d) return;
  if (d.band) {
    view.drawBand(null);
    if (Math.hypot(d.band.x1 - d.band.x0, d.band.y1 - d.band.y0) > 1) selectOnly(itemsInRect(S.project, app.sheet(), d.band).map(i => i.id));
  }
  if (d.move && d.pushed) refresh();
}

// ---------- 編集 ----------
function selectedItems() { return app.sheet().items.filter(i => S.sel.has(i.id)); }

function cloneTo(sheet, items, off) {
  const ids = [];
  for (const it of items) {
    const c = JSON.parse(JSON.stringify(it));
    c.id = newId(S.project);
    if (c.t === 'wire') c.pts = c.pts.map(([px, py]) => [px + off, py + off]);
    else if (c.t === 'line') { c.x1 += off; c.y1 += off; c.x2 += off; c.y2 += off; }
    else if (c.t === 'circle') { c.cx += off; c.cy += off; }
    else { c.x += off; c.y += off; }
    const ok = cleanItem(c);
    if (ok) { sheet.items.push(ok); ids.push(ok.id); }
  }
  return ids;
}

function sheetClone(src) {
  const s = addSheet(S.project, { frame: src.frame, title: src.title + '（複製）', code: nextCodeAfter(S.project, src.code) }, S.project.sheets.indexOf(src) + 1);
  s.buses = [...src.buses];
  s.scale = src.scale;
  cloneTo(s, src.items, 0);
  return s;
}

const A = {
  new() {
    if (!confirm('いまの図面一式を閉じて、新しく始めます。よろしいですか？（「元に戻す」で戻せます）')) return;
    commit(() => { S.project = newAptProject(); S.sheetId = S.project.sheets[0].id; S.sel.clear(); });
    view.fit();
  },
  open() { $('#file').click(); },
  save() {
    embedUsed(S.project, S.lib);
    download(`${app.baseName()}.json`, serializeProject(S.project), 'application/json');
  },
  undo() { const prev = history.undo(serializeProject(S.project)); if (prev) { S.project = parseProject(prev).project; refresh(); } },
  redo() { const next = history.redo(serializeProject(S.project)); if (next) { S.project = parseProject(next).project; refresh(); } },
  rotate() {
    if (S.placing) { S.placing.rot = (S.placing.rot + 90) % 360; if (S.mouse) ghost(...S.mouse); return; }
    const its = selectedItems().filter(i => i.t === 'sym' || i.t === 'conn');
    if (its.length) commit(() => its.forEach(i => { i.rot = (i.rot + 90) % 360; }));
  },
  mirror() {
    if (S.placing) { S.placing.mir = !S.placing.mir; if (S.mouse) ghost(...S.mouse); return; }
    const its = selectedItems().filter(i => i.t === 'sym');
    if (its.length) commit(() => its.forEach(i => { i.mir = !i.mir; }));
  },
  dup() { const its = selectedItems(); if (its.length) commit(() => { S.sel = new Set(cloneTo(app.sheet(), its, 5)); }); },
  copy() { const its = selectedItems(); if (its.length) { S.clip = JSON.stringify(its); S.pasteN = 0; toast(`${its.length}個をコピーしました`); } },
  paste() {
    if (!S.clip) return;
    S.pasteN += 1;
    commit(() => { S.sel = new Set(cloneTo(app.sheet(), JSON.parse(S.clip), 5 * S.pasteN)); });
  },
  del() { if (S.sel.size) commit(() => { const sh = app.sheet(); sh.items = sh.items.filter(i => !S.sel.has(i.id)); S.sel.clear(); }); },
  selectAll() { selectOnly(app.sheet().items.map(i => i.id)); },
  fit() { view.fit(); },
  zoomIn() { const r = $('#paperHost').getBoundingClientRect(); view.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); },
  zoomOut() { const r = $('#paperHost').getBoundingClientRect(); view.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); },
  addSheet() {
    const kind = PAGE_KINDS.find(k => k.id === $('#newFrame').value) || PAGE_KINDS[0];
    const fixed = { cover: '表紙', toc: '目次', spec: '配線仕様書', bom: '部品表' }[kind.id] || '';
    commit(() => {
      const s = addSheet(S.project, { frame: kind.frame, title: fixed, code: suggestCode(S.project, kind.id) }, S.project.sheets.indexOf(app.sheet()) + 1);
      // 入力回路・出力回路は、I/O カード（16 点＋COM）を1つ置いて始める
      if (kind.io === 'in') addItem(S.project, s, { t: 'iocard', x: 150, y: 45, dir: 'in', model: '', volt: 'DC24V', slot: '', rows: seqRows({ start: 'X00', count: 16, extra: ['COM'] }), color: 'k' });
      if (kind.io === 'out') addItem(S.project, s, { t: 'iocard', x: 160, y: 45, dir: 'out', model: '', volt: 'DC24V', slot: '', rows: seqRows({ start: 'Y00', count: 16, extra: ['COM'] }), color: 'k' });
      S.sheetId = s.id; S.sel.clear();
    });
  },
  dupSheet() { commit(() => { S.sheetId = sheetClone(app.sheet()).id; S.sel.clear(); }); },
  upSheet() { moveSheet(-1); },
  downSheet() { moveSheet(1); },
  delSheet() {
    if (S.project.sheets.length <= 1) { toast('ページは1枚以上残します'); return; }
    const s = app.sheet();
    if (!confirm(`ページ ${pageLabel(S.project, s)}「${s.title || '題名なし'}」を削除します。よろしいですか？`)) return;
    commit(() => { const i = S.project.sheets.indexOf(s); S.project.sheets.splice(i, 1); S.sheetId = S.project.sheets[Math.max(0, i - 1)].id; });
  },
  warnings() { showWarnings(); },
  help() { showHelp(); },
  dxfIn() { $('#dxfFile').click(); },
  libLoad() { $('#libFile').click(); },
  libSave() {
    for (const d of Object.values(S.project.symbols)) if (!S.lib.symbols[d.id]) S.lib.symbols[d.id] = JSON.parse(JSON.stringify(d));
    for (const p of Object.values(S.project.parts)) if (!S.lib.parts[p.id]) S.lib.parts[p.id] = JSON.parse(JSON.stringify(p));
    saveLib();
    download(`電気図面CAD_共通ライブラリ_${stamp()}.json`, JSON.stringify(S.lib, null, 1), 'application/json');
  }
};
app.A = A;

function moveSheet(dir) {
  const arr = S.project.sheets, i = arr.indexOf(app.sheet()), j = i + dir;
  if (j < 0 || j >= arr.length) return;
  commit(() => { [arr[i], arr[j]] = [arr[j], arr[i]]; });
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function openDialog({ title, body, buttons, onOpen, wide }) {
  return new Promise(resolve => {
    const dlg = $('#dlg');
    $('#dlgTitle').textContent = title;
    // 前のダイアログで付けた操作（クリック・入力）を引き継がないよう、中身の入れ物を作り直す
    const oldBody = $('#dlgBody'), fresh = oldBody.cloneNode(false);
    oldBody.replaceWith(fresh);
    fresh.innerHTML = body;
    dlg.style.width = wide ? 'min(980px, 94vw)' : '';
    const foot = $('#dlgFoot');
    foot.innerHTML = '';
    let result = null;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button'; el.textContent = b.label;
      if (b.cls) el.className = b.cls;
      el.addEventListener('click', () => { const r = b.run ? b.run() : b.value; if (r === false) return; result = r ?? null; dlg.close(); });
      foot.appendChild(el);
    }
    dlg.addEventListener('close', () => resolve(result), { once: true });
    dlg.showModal();
    if (onOpen) onOpen($('#dlgBody'));
  });
}

function showWarnings() {
  const ctx = S.ctx || computeCtx();
  const rows = runChecks(S.project, ctx);
  openDialog({
    title: `出図前チェック ${rows.length}件`,
    body: `<p class="note">ツールが見つけた食い違いです。電気的な正しさの判断ではありません。クリックでその場所へ移ります。</p><ol class="warnlist">${rows.map((r, i) => `<li data-i="${i}">${esc(checkLabel(S.project, r))}</li>`).join('')}</ol>`,
    buttons: [{ label: '閉じる', cls: 'primary', value: null }],
    onOpen(body) {
      body.addEventListener('click', e => {
        const li = e.target.closest('li[data-i]');
        if (!li) return;
        const r = rows[Number(li.dataset.i)];
        // 場所のない項目（表題欄・図面番号など）は、図面の情報が右に出るページ（APT様式の回路）へ移る
        const target = r.sheetId || (S.project.sheets.find(s => s.frame === 'apt') || S.project.sheets.find(isApt) || {}).id;
        if (target) { S.sheetId = target; S.sel = new Set(r.itemId ? [r.itemId] : []); refresh(false); }
        $('#dlg').close();
      });
    }
  });
}

function showHelp() {
  openDialog({
    title: `電気図面CAD Ver${VERSION} の使い方`, wide: true,
    body: `<div class="help">
      <h5>図面一式の作り方（社内標準様式）</h5><ul>
      <li>1ファイル＝1つの盤。「新規」で、表紙（01）・目次（02）・配線仕様書（03）・電源系統図（10）・部品表（BOM001）の図面一式ができる</li>
      <li>何もない所をクリックすると、右に「図面の情報」（御納入先・図面名称・図面番号・製作台数・設計／検図／承認）が出る。<b>ここだけに入れれば、全ページの表題欄・表紙・目次に出る</b></li>
      <li>左の「ページ」で種類（回路・入力回路・出力回路 など）を選んで「＋ページ」。ページコード（10、21 …）の候補が入り、右の欄で直せる。目次は自動で並ぶ</li>
      <li>入力回路・出力回路のページには I/O カードが入る。カードを選んで「I/O表を編集」で、PIN・アドレス・コメントを Excel から貼り付ける。「連番を振る」でも作れる</li>
      <li>カードの端子（引き出し線の先）から線を引くと、アドレス（X40 など）がそのまま線番になる</li>
      <li>別の盤を作るときは「新しい盤」。顧客名・氏名・配線仕様を残して、図面番号・図面名称だけ入れ直す</li></ul>
      <h5>描く流れ</h5><ul>
      <li>左の「図記号」から選んで用紙をクリックで置く（R＝回転、M＝反転、Esc＝やめる）。記号（CR1 など）は自動で付き、右の欄で直せる</li>
      <li>図記号の形は JIS C 0617（電気用図記号）に合わせてある（Ver2.4。接点は斜めの線、コイルは四角）。Ver2.3 までの図面も、開くとこの形で出る（端子の位置は同じなので、配線はそのまま）</li>
      <li>機器の記号の頭は、右の「図面の情報」の「機器の記号」で選べる：CR・MC・NFB（今までの書き方）／K・Q・F（JIS C 0452-2）。変えたあとに置く部品から効く（置いてある部品は変えない）</li>
      <li>「配線」（W）で、クリックごとに点を打つ。縦横にそろい、端子・線・母線の上で終わる。Enter・ダブルクリックでも終わる</li>
      <li>同じ記号のコイル（本体）と接点（付属）には、相手の場所（例 22-B7＝22ページのB段7列）が自動で付く。コイルの下には、接点の種類（A＝主接点、a・b）と場所が並ぶ</li>
      <li>「行き先」は同じ信号名どうしをつなぎ、矢印と相手の場所を出す。母線（P24・N24）は、上端（向き＝上）に前のページ、下端（向き＝下）に次のページが出る</li>
      <li>線番は、配線を選んで右の欄に入れる。つながった線の全部に付く</li>
      <li>「出図前チェック」に件数が出たら、押して中身を確かめる（表題欄の空欄、ページコードの重なり、相手のいない行き先、X と Y の取り違え、頁名のアドレス範囲、部品表 など）</li></ul>
      <h5>編集</h5><ul>
      <li>クリック＝選択（Shift で追加）、何もない所をドラッグ＝範囲選択、ドラッグ＝移動（つながる線の端も付いてくる）、矢印キー＝刻みずつ移動</li>
      <li><kbd>Delete</kbd> 削除　<kbd>Ctrl</kbd>+<kbd>Z</kbd>／<kbd>Y</kbd> 元に戻す・やり直し　<kbd>Ctrl</kbd>+<kbd>C</kbd>／<kbd>V</kbd> コピー・貼り付け（ページをまたげる）　<kbd>Ctrl</kbd>+<kbd>D</kbd> 複製</li>
      <li>色（黒・赤・青）は選んでから上の「色」で。改造箇所は赤、注記は青、のように使う</li>
      <li>画面の移動は右ドラッグ、拡大・縮小はホイール、<kbd>F</kbd> で全体</li></ul>
      <h5>図記号・共通部品・ライブラリ</h5><ul>
      <li>「図記号を作る」で新しい図記号を描いて登録できる。「機器ボックスを作る」でインバータなどの端子の箱を作れる</li>
      <li>置いた部品は「共通部品として登録」で、型式・メーカーごと使い回せる</li>
      <li>「書き出す」でライブラリをファイルにし、Box に置いて部員で共有する。各自が「読み込む」で取り込む</li>
      <li>図面のファイルには、使った図記号・部品の定義が入るので、ライブラリがないPCでも同じ図が開ける</li></ul>
      <h5>出力</h5><ul>
      <li>「PDF・印刷」：ページを選んで A3 横か A4 横で印刷。プリンターで「PDFに保存」を選ぶと PDF になる（名前の初期値は「日付_顧客_図面名称」）</li>
      <li>「書き出し」：形式を JSON・DXF・DWG から選ぶ。DXF は AutoCAD 向け・Jw_cad 向け、1つのファイルかページごと（ページコード.dxf）の zip かを選べる。DWG は、DXF の zip と変換の手順が出るので、AutoCAD か ODA File Converter で DWG にする</li>
      <li>「配線仕様」：選択肢を押して選ぶと、配線仕様書のページに丸が付く</li>
      <li>「部品表」：回路の部品（自動）と手入力の行。部品表のページと同じ内容を CSV（Excel用）で保存</li>
      <li>「会社情報」：表紙の住所・TEL、表題欄のロゴ、盤種コードの候補。ライブラリに入るので「書き出す」で部内に配る</li></ul>
      <h5>DXF・DWG の読み込み（下絵）</h5><ul>
      <li>「DXF読込」で、AutoCAD などの DXF（ASCII）か DWG を選ぶ（用紙へのドラッグでもよい）。読み込む画層・大きさ（枠に合わせる／原寸／倍率）・置き先を選ぶと、図形が1つの「下絵」としてページに入る</li>
      <li>下絵は、選ぶ・動かす・消す ができる。右の欄の「ばらす」で、線・円・文字が1つずつ直せる物になる（円弧・塗りは下絵のまま）</li>
      <li>下絵は図記号・配線としては読み取らない（つながり・部品表に入らない）。上に図記号・配線を置いて描き直す</li>
      <li>DWG は、公開URLで開いているときは、そのまま選べる（組み込みの LibreDWG が DXF に変換する。初回だけ約 8MB の部品を読み込む）。index.html を手元に置いて開いたときは読めないので、AutoCAD で DXF に保存するか、ODA File Converter で DXF にしてから読み込む</li>
      <li>図面集（同じ大きさの図枠が並んだ図面）は、シートの一覧が出る。選んだシートを 1 枚ずつ新しいページにする（札がページコードになる）。一度に 100 枚・形 20 万個まで。分け方が合わないときは「全体を 1 枚として読み込む」</li>
      <li>大きな図面は、読むのに数十秒から数分かかる。進み具合が出ている間は「やめる」で止められる。1 枚の下絵は形 6 万個まで（超えるときは、読み込む画層を減らす）。ファイルは 600MB まで</li>
      <li>とても大きな図面では、記憶が足りずにブラウザのタブが止まることがある。大きな図面を読み込む前に、作業中の図面を「保存」しておく</li>
      <li>DWG の変換で文字や図形が抜けることがある。おかしいときは、AutoCAD で DXF に保存したものを読み込む。ハッチング・画像は読まない</li></ul>
      <h5>Ver1.0 の図面</h5><ul>
      <li>Ver1.0 で作ったファイルは、そのまま開けて、見た目も変わらない（旧様式のゾーン枠・ラダー枠・表紙のまま）。旧様式のページも「＋ページ」の種類から足せる</li></ul>
      <h5>ライセンス</h5><ul>
      <li>電気図面CAD は、DWG を読むために GNU LibreDWG（GPL-3.0）を組み込んでいるため、GPL-3.0 で配布しています。ソースコードは <a href="https://github.com/okada7010/-/tree/main/denki" target="_blank" rel="noopener">GitHub（okada7010/- の denki/）</a> に、ライセンスの全文は <a href="https://github.com/okada7010/-/blob/main/denki/LICENSE" target="_blank" rel="noopener">LICENSE</a> にあります。このソフトは無保証です</li></ul>
      <h5>注意</h5><ul>
      <li>このツールは電気的な正しさ（電線・ブレーカの選定、法令、防爆構造など）を判断しません。判断は設計者・有資格者が行ってください</li>
      <li>作業中の図面はブラウザに自動で保存されますが、大事な図面は「保存」でファイルにしてください</li></ul></div>`,
    buttons: [{ label: '閉じる', cls: 'primary', value: null }]
  });
}

function checkOutdated() {
  const od = outdated(S.project, S.lib);
  if (!od.length) return;
  openDialog({
    title: 'ライブラリに新しい版があります',
    body: `<p>この図面で使っている図記号・共通部品のうち、ライブラリの方が新しいものです。合わせるものを選んでください（選ばなければ、図面はそのままです）。</p>
      <table class="tbl"><tr><th></th><th>種類</th><th>ID</th><th>図面の版</th><th>ライブラリの版</th></tr>${od.map((o, i) => `<tr><td><input type="checkbox" data-o="${i}"></td><td>${o.kind === 'part' ? '共通部品' : '図記号'}</td><td>${esc(o.id)}</td><td>${o.have}</td><td>${o.latest}</td></tr>`).join('')}</table>`,
    buttons: [{ label: 'そのまま', value: null }, {
      label: '選んだものを合わせる', cls: 'primary', run() {
        const ids = [...document.querySelectorAll('#dlgBody [data-o]:checked')].map(c => od[Number(c.dataset.o)].id);
        if (ids.length) commit(() => updateToLatest(S.project, S.lib, ids));
        return true;
      }
    }]
  });
}

// ---------- プロパティの変更 ----------
function onPropChange(e) {
  const t = e.target;
  const sheet = app.sheet();
  const items = selectedItems();
  const val = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.i) { commit(() => { S.project.info[t.dataset.i] = val.trim() || (t.dataset.i === 'name' ? '無題' : ''); }); return; }
  if (t.dataset.r !== undefined && t.dataset.k) { commit(() => { sheet.revisions[Number(t.dataset.r)][t.dataset.k] = val.trim(); }); return; }
  if (t.dataset.a && items.length === 1) {
    commit(() => { const it = items[0]; if (val.trim()) it.attrs[t.dataset.a] = val.trim(); else delete it.attrs[t.dataset.a]; });
    return;
  }
  const f = t.dataset.f;
  if (!f) return;
  if (items.length === 1) {
    const it = items[0];
    commit(() => {
      if (f === 'no' && it.t === 'wire') setWireNo(S.project, it.id, val.trim());
      else if (f === 'rot' || f === 'h') it[f] = Number(val);
      else if (['mir', 'showNo', 'box', 'dash'].includes(f)) it[f] = !!val;
      else if (f === 'text') it.text = val;
      else it[f] = typeof val === 'string' ? val.trim() : val;
    });
    return;
  }
  commit(() => {
    if (/^bus\d$/.test(f)) { const i = Number(f[3]); while (sheet.buses.length < 4) sheet.buses.push(''); sheet.buses[i] = val.trim(); }
    else if (f === 'seqNo') { const n = Number(val); sheet.seqNo = val.trim() && Number.isFinite(n) ? n : null; }
    else if (f === 'code') { const c = val.trim(); if (!c || CODE_RE.test(c)) sheet.code = c; else toast('ページコードは半角の英数字 1〜8 文字で入れてください（例 10、21、BOM001）'); }
    else if (f === 'scaleN') { const n = Number(val); sheet.scale = val.trim() && n > 0 ? 1 / n : 1; }
    else sheet[f] = val.trim();
  });
}

function onPropClick(e) {
  const b = e.target.closest('[data-pa]');
  if (!b) return;
  const sheet = app.sheet();
  if (b.dataset.pa === 'addRev') commit(() => sheet.revisions.push({ no: nextRevNo(sheet), text: '', date: todayIso(), drawn: S.project.info.author, checked: '', approved: '' }));
  else if (b.dataset.pa === 'delRev') commit(() => sheet.revisions.splice(Number(b.dataset.r), 1));
  else if (b.dataset.pa === 'regPart') app.registerPart && app.registerPart(selectedItems()[0]);
  else if (app.dialogs[b.dataset.pa]) app.dialogs[b.dataset.pa](selectedItems()[0]);
}

// ---------- キー ----------
function onKey(e) {
  if ($('#dlg').open || !$('#symEditor').hidden) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) {
    if (e.key === 'Escape') a.blur();
    if (e.key === 'Enter' && a.id === 'newAttr' && a.value.trim()) {
      const k = a.value.trim();
      const it = selectedItems()[0];
      if (it && it.t === 'sym') commit(() => { it.attrs[k] = it.attrs[k] || ''; });
    }
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl) {
    const map = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', c: 'copy', v: 'paste', d: 'dup', a: 'selectAll', s: 'save' };
    if (map[k]) { e.preventDefault(); A[map[k]](); }
    return;
  }
  if (e.key === 'Escape') {
    if (S.placing) setTool('select');
    else if (S.draft && S.draft.length) { S.draft = null; view.drawGhost(null); }
    else if (S.tool !== 'select') setTool('select');
    else if (S.sel.size) selectOnly([]);
    return;
  }
  if (e.key === 'Enter' && S.tool === 'wire') { finishWire(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); A.del(); return; }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key] && S.sel.size) {
    e.preventDefault();
    const [dx, dy] = arrows[e.key];
    commit(() => moveItems(S.project, app.sheet(), S.sel, dx * S.grid, dy * S.grid));
    return;
  }
  if (k === 'r') A.rotate();
  else if (k === 'm') A.mirror();
  else if (k === 'w') setTool('wire');
  else if (k === 't') setTool('text');
  else if (k === 'f') A.fit();
}

// ---------- 起動 ----------
// 保存してある図面・ライブラリを読む。前の図面を開けたら restored
async function restore() {
  let data = {}, late = {}, restored = false;
  try { ({ data, late } = await box.load()); } catch (e) { console.warn(e); saveWarn(LOAD_NG); }
  // 読めない（壊れた）ものは使わないが、上書きで消えないように、別の名前で残す
  const broken = async k => { if (await box.setAside(k, data[k])) toast('前回の自動保存に、読めないデータがありました（消さずに残してあります）'); else saveWarn(LOAD_NG); };
  if (data.library) try { S.lib = parseLibrary(data.library).lib; } catch (e) { await broken('library'); }
  if (data.autosave) {
    try { const p = parseProject(data.autosave).project; if (p.sheets.length) { S.project = p; restored = true; } } catch (e) { /* 下で残す */ }
    if (!restored) await broken('autosave');
  }
  if (!restored) S.project = buildSampleApt();
  // 前の版のデータが、あとから見つかったとき（前回は空に見えていた）。ライブラリは合わせ、図面は選んでもらう
  if (late.library) {
    try { S.lib = mergeParsedLibrary(S.lib, parseLibrary(late.library)); saveLib(); } catch (e) { /* 元のデータは残っている */ }
    await box.settle('library');
  }
  return { restored, late: late.autosave };
}

async function offerLate(text) {
  let old = null;
  try { old = parseProject(text).project; } catch (e) { /* 読めないものは出さない。元のデータは残っている */ }
  if (old && old.sheets.length && confirm(`前の版で自動保存した図面「${old.info.name}」が見つかりました。開きますか？\n（いまの図面には「元に戻す」で戻れます。「キャンセル」を選ぶと、次からは聞きません）`)) {
    commit(() => { S.project = old; S.sheetId = old.sheets[0].id; S.sel.clear(); });
    view.fit();
  }
  await box.settle('autosave');
}

async function init() {
  view = new View($('#paperHost'));
  app.view = view;
  const { restored, late } = await restore();
  S.sheetId = S.project.sheets[0].id;

  const host = $('#paperHost');
  host.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  host.addEventListener('contextmenu', e => e.preventDefault());
  host.addEventListener('dblclick', () => { if (S.tool === 'wire') finishWire(); });
  host.addEventListener('wheel', e => { e.preventDefault(); view.zoomAt(e.clientX, e.clientY, e.deltaY > 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  window.addEventListener('keydown', onKey);
  // 別のタブに替えた・閉じたとき：待っている自動保存があれば、すぐ保存する
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && autosave.t) autosaveNow(); });

  document.addEventListener('click', e => {
    const b = e.target.closest('#top [data-act], #top [data-tool], #top [data-color], #pages [data-act]');
    if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.color) { const c = b.dataset.color; const its = selectedItems().filter(i => 'color' in i); if (its.length) commit(() => its.forEach(i => { i.color = c; })); }
    else if (A[b.dataset.act]) A[b.dataset.act]();
    b.blur();
  });
  $('#pages .list').addEventListener('click', e => {
    const li = e.target.closest('li[data-sheet]');
    if (!li) return;
    S.sheetId = li.dataset.sheet; S.sel.clear(); S.draft = null; refresh(false);
  });
  $('#palette').addEventListener('click', e => {
    const b = e.target.closest('.sym');
    if (!b) return;
    if (b.dataset.part) { const p = S.project.parts[b.dataset.part] || S.lib.parts[b.dataset.part]; placeSymbol(p.sym, p.id); }
    else placeSymbol(b.dataset.sym);
    b.blur();
  });
  $('#symSearch').addEventListener('input', () => renderPalette(app));
  $('#props').addEventListener('change', onPropChange);
  $('#props').addEventListener('click', onPropClick);
  $('#gridSel').addEventListener('change', e => { S.grid = Number(e.target.value); e.target.blur(); });
  $('#projName').addEventListener('change', e => commit(() => { S.project.info.name = e.target.value.trim() || '無題'; }));
  const openFile = async f => {
    try {
      const { project, dropped } = parseProject(await f.text());
      if (!project.sheets.length) addSheet(project, { frame: 'zone' });
      commit(() => { S.project = project; S.sheetId = project.sheets[0].id; S.sel.clear(); });
      view.fit();
      toast(`「${f.name}」を開きました${dropped ? `（読めなかったもの ${dropped}個を除きました）` : ''}`);
      checkOutdated();
    } catch (err) { toast(err.message); }
  };
  $('#file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); });
  $('#dxfFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) app.dialogs.dxfIn(f); });
  $('#libFile').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { loadLibText(await f.text()); } catch (err) { toast(err.message); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f) return; if (/\.(dxf|dwg)$/i.test(f.name)) app.dialogs.dxfIn(f); else openFile(f); });

  $('#newFrame').innerHTML = PAGE_KINDS.map(k => `<option value="${k.id}">${esc(k.name)}</option>`).join('');
  initSymEditor(app);
  initOutput(app);
  initDialogs(app);
  setTool('select');
  renderPalette(app);
  refresh(false);
  if (restored) toast('前回の続きを開きました');
  window.__denki = { S, view, A, app, history, refresh, symedit: window.__denkiSymedit, core: { buildNets, buildXref, renderSheet, BUILTIN, runChecks, pageLabel }, dwgToDxf, startImport };
  if (late) await offerLate(late);
}

init();
