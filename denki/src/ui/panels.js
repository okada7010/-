// 左：ページ一覧・図記号一覧、右：プロパティ。
import { BUILTIN, CATEGORIES, symbolWorld, resolveSymbol } from '../core/symbols.js';
import { sheetNo } from '../core/model.js';
import { primToSvg } from './view.js';
import { bboxOf } from '../core/geom.js';
import { isApt, pageLabel, defaultTitle } from '../core/pages.js';

const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FRAME_NAMES = { apt: '回路', aptCover: '表紙', aptToc: '目次', aptSpec: '配線仕様書', aptBom: '部品表', aptPlain: '図枠のみ', zone: 'ゾーン枠', ladder: 'ラダー枠', cover: '表紙・目次' };
const FRAME_OPTS = [['apt', '回路（APT様式）'], ['aptCover', '表紙'], ['aptToc', '目次'], ['aptSpec', '配線仕様書'], ['aptBom', '部品表'], ['aptPlain', '図枠のみ'], ['zone', '旧様式：ゾーン枠'], ['ladder', '旧様式：ラダー枠'], ['cover', '旧様式：表紙・目次']];

// ---------- ページ一覧 ----------
export function renderPages(app) {
  const { S } = app;
  $('#pages .list').innerHTML = S.project.sheets.map(s => `<li data-sheet="${esc(s.id)}" class="${s.id === S.sheetId ? 'on' : ''}">
    <span class="no">${esc(pageLabel(S.project, s))}</span><span>${esc(defaultTitle(s) || '（題名なし）')}</span><span class="note">${FRAME_NAMES[s.frame]}</span></li>`).join('');
}

// ---------- 図記号一覧 ----------
export function symThumb(def, size = [56, 32]) {
  const w = symbolWorld(def, { x: 0, y: 0, rot: 0, mir: false, tag: def.prefix || '' });
  const pts = [];
  for (const s of w.shapes) {
    if (s.k === 'line') pts.push([s.x1, s.y1], [s.x2, s.y2]);
    else if (s.k === 'poly') pts.push(...s.pts);
    else if (s.k === 'circle' || s.k === 'arc') pts.push([s.cx - s.r, s.cy - s.r], [s.cx + s.r, s.cy + s.r]);
    else if (s.k === 'text') pts.push([s.x - 2, s.y - 1.5], [s.x + 2, s.y + 1.5]);
  }
  for (const p of w.pins) pts.push([p.x, p.y]);
  const b = pts.length ? bboxOf(pts) : { x0: -5, y0: -5, x1: 5, y1: 5 };
  const pad = 1.5, vw = b.x1 - b.x0 + pad * 2, vh = b.y1 - b.y0 + pad * 2;
  return `<svg viewBox="${b.x0 - pad} ${b.y0 - pad} ${vw} ${vh}" width="${size[0]}" height="${size[1]}" preserveAspectRatio="xMidYMid meet">${w.shapes.map(s => primToSvg({ ...s, layer: 'symbol', color: 'k' }, { width: 0.35 })).join('')}</svg>`;
}

export function renderPalette(app) {
  const { S } = app;
  const q = ($('#symSearch').value || '').trim().toLowerCase();
  const hit = (name, id, prefix) => !q || [name, id, prefix].some(v => String(v || '').toLowerCase().includes(q));
  const btn = (attr, def, label) => `<button class="sym${S.placing && S.placing[attr === 'data-part' ? 'part' : 'sym'] === def.key ? ' on' : ''}" ${attr}="${esc(def.key)}" title="${esc(label)}">${symThumb(def.d)}<span>${esc(label)}</span></button>`;
  let html = '';
  for (const cat of CATEGORIES) {
    const list = Object.values(BUILTIN).filter(d => d.cat === cat && hit(d.name, d.id, d.prefix));
    if (list.length) html += `<h4>${esc(cat)}</h4><div class="grid">${list.map(d => btn('data-sym', { key: d.id, d }, d.name)).join('')}</div>`;
  }
  const customs = new Map();
  for (const d of Object.values(S.project.symbols)) customs.set(d.id, d);
  for (const d of Object.values(S.lib.symbols)) customs.set(d.id, d);
  const cl = [...customs.values()].filter(d => hit(d.name, d.id, d.prefix));
  if (cl.length) html += `<h4>独自の図記号・機器ボックス</h4><div class="grid">${cl.map(d => btn('data-sym', { key: d.id, d }, d.name)).join('')}</div>`;
  const parts = Object.values({ ...S.project.parts, ...S.lib.parts }).filter(p => hit(p.name, p.id, p.prefix));
  const pl = parts.map(p => ({ p, d: resolveSymbol(S.project, p.sym) || S.lib.symbols[p.sym] })).filter(x => x.d);
  if (pl.length) html += `<h4>共通部品</h4><div class="grid">${pl.map(x => btn('data-part', { key: x.p.id, d: x.d }, x.p.name)).join('')}</div>`;
  $('#palette .cats').innerHTML = html || '<p class="empty">見つかりません</p>';
}

// ---------- プロパティ ----------
const inp = (f, v, extra = '') => `<input type="text" data-f="${f}" value="${esc(v)}"${extra}>`;
const sel = (f, v, opts) => `<select data-f="${f}">${opts.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const chk = (f, v) => `<input type="checkbox" data-f="${f}"${v ? ' checked' : ''}>`;
const BASE_ATTRS = ['型式', 'メーカー', '定格'];

export function renderProps(app) {
  const { S } = app;
  const el = $('#props');
  const act = document.activeElement;
  const keep = el.contains(act) && act.dataset ? Object.entries(act.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}="${CSS.escape(v)}"]`).join('') : null;
  el.innerHTML = propsHtml(app);
  if (keep) { const again = el.querySelector(keep); if (again) again.focus(); }
}

function propsHtml(app) {
  const { S } = app;
  const sheet = app.sheet();
  const items = sheet.items.filter(i => S.sel.has(i.id));
  if (items.length > 1) return `<h4>${items.length}個を選択中</h4><p class="note">上の「色」で色をまとめて変えられます。Delete で削除、ドラッグで移動。</p>`;
  if (items.length === 1) return itemHtml(app, items[0]);
  const p = S.project, i = p.info;
  const busRow = sheet.frame === 'ladder'
    ? `<h4>母線（ラダー枠）</h4><div class="f"><label>左列の左</label>${inp('bus0', sheet.buses[0] || '')}<label>左列の右</label>${inp('bus1', sheet.buses[1] || '')}<label>右列の左</label>${inp('bus2', sheet.buses[2] || '')}<label>右列の右</label>${inp('bus3', sheet.buses[3] || '')}</div>` : '';
  const revs = sheet.revisions.map((r, k) => `<div class="rev"><label>△</label>${revInp(k, 'no', r.no)}<label>内容</label>${revInp(k, 'text', r.text)}<label>日付</label>${revInp(k, 'date', r.date, 'yyyy-MM-dd')}<label>作成</label>${revInp(k, 'drawn', r.drawn)}<label>検図</label>${revInp(k, 'checked', r.checked)}<label>承認</label>${revInp(k, 'approved', r.approved)}<span></span><button data-pa="delRev" data-r="${k}" class="danger">この行を消す</button></div>`).join('');
  if (isApt(sheet)) {
    return `<h4>このページ</h4><div class="f">
      <label>ページコード</label>${inp('code', sheet.code, ' maxlength="8" placeholder="例 10、21、BOM001"')}
      <label>頁名</label>${inp('title', sheet.title, ` placeholder="${esc(defaultTitle(sheet) || '例 入力回路1（X040～X04F）')}"`)}
      <label>種類</label>${sel('frame', sheet.frame, FRAME_OPTS)}
      <label>尺度 1/</label>${inp('scaleN', sheet.scale && sheet.scale !== 1 ? Math.round(1 / sheet.scale) : '', ' placeholder="空欄＝書かない"')}
    </div>
    <h4>改訂</h4><div class="revs">${revs || '<p class="note">改訂はありません。</p>'}</div><div class="btns"><button data-pa="addRev">改訂の行を足す</button></div>
    <h4>図面の情報（この盤の全ページに出る）</h4><div class="f">
      <label>御納入先</label>${infoInp('customer', i.customer, '例 ○○株式会社')}
      <label>図面名称</label>${infoInp('name', i.name === '無題' ? '' : i.name, '例 クレーン地上盤図面')}
      <label>図面番号</label>${infoInp('dwgNo', i.dwgNo, '例 AE-26SM03-SCC0001')}
      <span></span><button data-pa="dwgNo">図面番号を組み立てる…</button>
      <label>製作台数</label>${infoInp('qty', i.qty)}
      <label>機器の記号</label><select data-i="tagStyle"><option value="jem"${i.tagStyle === 'iec' ? '' : ' selected'}>CR・MC・NFB（今までの書き方）</option><option value="iec"${i.tagStyle === 'iec' ? ' selected' : ''}>K・Q・F（JIS C 0452-2）</option></select>
      <label>設計</label>${infoInp('author', i.author, 'ローマ字の姓')}<label>設計日</label>${infoInp('date', i.date, 'yyyy-MM-dd')}
      <label>検図</label>${infoInp('checker', i.checker)}<label>検図日</label>${infoInp('checkDate', i.checkDate, 'yyyy-MM-dd')}
      <label>承認</label>${infoInp('approver', i.approver)}<label>承認日</label>${infoInp('approveDate', i.approveDate, 'yyyy-MM-dd')}
    </div><p class="note">御納入先・図面名称・図面番号・サインは、ここだけに入れます。表題欄・表紙・目次に自動で出ます。</p>`;
  }
  return `<h4>このページ</h4><div class="f">
      <label>題名</label>${inp('title', sheet.title)}
      <label>番地</label>${inp('seqNo', sheet.seqNo ?? '', ` placeholder="自動（${sheetNo(p, sheet)}）"`)}
      <label>図面番号</label>${inp('dwgNo', sheet.dwgNo, ` placeholder="${esc(p.info.dwgPrefix ? `${p.info.dwgPrefix}-${String(sheetNo(p, sheet)).padStart(4, '0')}` : '自動')}"`)}
      <label>枠</label>${sel('frame', sheet.frame, FRAME_OPTS)}
    </div>${busRow}
    <h4>改訂</h4><div class="revs">${revs || '<p class="note">改訂はありません。</p>'}</div><div class="btns"><button data-pa="addRev">改訂の行を足す</button></div>
    <h4>図面一式（図枠・表紙に出る）</h4><div class="f">
      <label>客先</label>${infoInp('customer', i.customer)}
      <label>工番</label>${infoInp('jobNo', i.jobNo)}
      <label>形式</label>${infoInp('model', i.model)}
      <label>図番の頭</label>${infoInp('dwgPrefix', i.dwgPrefix)}
      <label>機器の記号</label><select data-i="tagStyle"><option value="jem"${i.tagStyle === 'iec' ? '' : ' selected'}>CR・MC・NFB（今までの書き方）</option><option value="iec"${i.tagStyle === 'iec' ? ' selected' : ''}>K・Q・F（JIS C 0452-2）</option></select>
      <label>作成</label>${infoInp('author', i.author)}<label>作成日</label>${infoInp('date', i.date, 'yyyy-MM-dd')}
      <label>検図</label>${infoInp('checker', i.checker)}<label>検図日</label>${infoInp('checkDate', i.checkDate, 'yyyy-MM-dd')}
      <label>承認</label>${infoInp('approver', i.approver)}<label>承認日</label>${infoInp('approveDate', i.approveDate, 'yyyy-MM-dd')}
    </div>`;
}
const revInp = (k, key, v, ph = '') => `<input type="text" data-r="${k}" data-k="${key}" value="${esc(v)}"${ph ? ` placeholder="${ph}"` : ''}>`;
const infoInp = (k, v, ph = '') => `<input type="text" data-i="${k}" value="${esc(v)}"${ph ? ` placeholder="${ph}"` : ''}>`;

function itemHtml(app, it) {
  const { S } = app;
  const colorName = { k: '黒', r: '赤', b: '青' }[it.color] || '黒';
  switch (it.t) {
    case 'sym': {
      const d = resolveSymbol(S.project, it.sym);
      const part = it.part ? S.project.parts[it.part] : null;
      const extra = Object.keys(it.attrs || {}).filter(k => !BASE_ATTRS.includes(k));
      return `<h4>${esc(d ? d.name : it.sym)}${part ? `（共通部品：${esc(part.name)}）` : ''}</h4><div class="f">
        <label>記号</label>${inp('tag', it.tag)}
        <label>回転</label>${sel('rot', it.rot, [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']])}
        <label>左右反転</label>${chk('mir', it.mir)}
        <label>色</label><span>${colorName}</span>
      </div><h4>属性</h4><div class="f">
        ${[...BASE_ATTRS, ...extra].map(k => `<label>${esc(k)}</label><input type="text" data-a="${esc(k)}" value="${esc((it.attrs || {})[k] || '')}">`).join('')}
        <label>項目を足す</label><input type="text" id="newAttr" placeholder="項目名を入れて Enter">
      </div><div class="btns"><button data-pa="regPart">共通部品として登録…</button></div>`;
    }
    case 'wire':
      return `<h4>配線</h4><div class="f">
        <label>線番</label>${inp('no', it.no)}
        <label>線番を表示</label>${chk('showNo', it.showNo)}
        <label>太さ等</label>${inp('size', it.size, ' placeholder="例 2□、8□IV"')}
        <label>線の種類</label>${sel('style', it.style, [['solid', '実線'], ['dash', '破線'], ['shield', 'シールド'], ['twist', 'ツイスト']])}
        <label>色</label><span>${colorName}</span>
      </div><p class="note">線番は、つながった線（同じネット）の全部に付きます。</p>`;
    case 'conn':
      return `<h4>行き先（ページ間接続）</h4><div class="f"><label>信号名</label>${inp('signal', it.signal)}<label>向き</label>${sel('rot', it.rot, [[0, '右'], [180, '左'], [90, '下'], [270, '上']])}</div>
        <p class="note">同じ信号名の行き先どうしがつながり、相手のページ・位置が枠に出ます。</p>`;
    case 'text':
      return `<h4>文字</h4><div class="f"><label>文字</label><textarea data-f="text" rows="2">${esc(it.text)}</textarea>
        <label>大きさ</label>${sel('h', it.h, [[2, '2mm'], [2.5, '2.5mm'], [3.5, '3.5mm'], [5, '5mm'], [7, '7mm']])}
        <label>枠で囲む</label>${chk('box', it.box)}<label>色</label><span>${colorName}</span></div>`;
    case 'iocard':
      return `<h4>I/O カード</h4><div class="f">
        <label>向き</label>${sel('dir', it.dir, [['in', '入力（端子が左）'], ['out', '出力（端子が右）']])}
        <label>型式</label>${inp('model', it.model, ' placeholder="例 RX40C7"')}
        <label>電圧</label>${inp('volt', it.volt, ' placeholder="例 DC24V"')}
        <label>スロットNo.</label>${inp('slot', it.slot)}
        <label>行</label><span>${it.rows.length} 行</span>
      </div><div class="btns"><button data-pa="editIo">I/O表を編集…</button></div>
      <p class="note">アドレス（X40 など）は、端子につないだ線の線番になります。行の間隔は 10mm です。</p>`;
    case 'draft':
      return `<h4>下絵（読み込んだ図形）</h4><div class="f">
        <label>名前</label>${inp('name', it.name)}
        <label>形の数</label><span>${it.shapes.length.toLocaleString()} 個</span>
        <label>色</label><span>${colorName}（色の付いていない形）</span>
      </div><div class="btns"><button data-pa="explode">ばらす（線・円・文字を1つずつに）</button></div>
      <p class="note">下絵は、電気的なつながり・部品表には入りません。上に図記号・配線を置いて描き直せます。ばらすと、線・円・文字を1つずつ直せます（円弧・塗りは下絵のまま残ります）。</p>`;
    case 'table':
      return `<h4>表</h4><div class="f"><label>大きさ</label><span>${it.cols.length} 列 × ${it.cells.length} 行</span><label>色</label><span>${colorName}</span></div>
      <div class="btns"><button data-pa="editTable">表を編集…</button></div>`;
    case 'rev':
      return `<h4>改訂▲</h4><div class="f"><label>番号</label>${inp('no', it.no)}</div><p class="note">ページの改訂の行（何もない所をクリックして右に出る欄）と番号を合わせます。</p>`;
    default:
      return `<h4>${{ line: '線', rect: '四角', circle: '円' }[it.t]}</h4><div class="f"><label>破線</label>${chk('dash', it.dash)}<label>色</label><span>${colorName}</span></div>`;
  }
}
