// なぞりの作業台：写真・図面・DXF を下に敷き、点を打って寸法を拾い、既設の欄に入れる
import { fmt, isBlank } from '../core/calc.js';
import { parseDxf } from '../core/dxf.js';
import { MAX_TRACES } from '../core/model.js';
import { dimsOf } from '../core/parts.js';
import { NEED, circle3, mapper, measure, recal } from '../core/trace.js';
import { getImage, newImageId, putImage } from './db.js';
import { clear, control, h, pickFile, toast } from './ui.js';

const MAX_PX = 2000, NS = 'http://www.w3.org/2000/svg';
const TOOL = { len: '長さ（2点）', cir: '円の直径（3点）', rad: '丸みの半径（3点）' };
const cache = new Map(), views = new Map();
export async function imageText(id) { if (!cache.has(id)) { const t = await getImage(id); if (t) cache.set(id, t); return t; } return cache.get(id); }
export async function keepImage(id, text) { if (!await getImage(id)) await putImage(id, text); }

async function readFile(f) {
  if (/\.dxf$/i.test(f.name)) { const d = parseDxf(await f.text()); return { kind: 'dxf', w: d.w, h: d.h, cal: { t: 'k', k: d.unit }, text: JSON.stringify(d) }; }
  if (/\.dwg$/i.test(f.name)) throw new Error('DWG は読めません。CAD で DXF にして保存してください。');
  if (/\.pdf$/i.test(f.name)) throw new Error('PDF は読めません。画面の切り取りなどで画像にして、貼り付けてください（Ctrl+V）。');
  let b;
  try { b = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { throw new Error('画像を読めませんでした。JPEG か PNG にして開いてください。'); }
  const k = Math.min(1, MAX_PX / Math.max(b.width, b.height)), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
  return { kind: 'img', w: c.width, h: c.height, cal: null, text: c.toDataURL('image/jpeg', .88) };
}

// ctx：{ part(): 今の部品, done(): 値を変えたあと, target(k): 入れ先を変えたあと }
export function createBoard(ctx) {
  let idx = 0, tool = 'len', target = '', pts = [], drag = null, ask = null, prims = null, loaded = '', busy = false;
  const svg = document.createElementNS(NS, 'svg'), base = document.createElementNS(NS, 'g'), over = document.createElementNS(NS, 'g');
  svg.setAttribute('class', 'tb'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'なぞる図'); svg.append(base, over);
  const bar = h('div', { class: 'tbar' }), msg = h('p', { class: 'tmsg', role: 'status' }), empty = h('div', { class: 'tempty' }), stage = h('div', { class: 'stage' }, svg, empty), files = h('div', { class: 'sw' }), el = h('div', { class: 'board' }, files, bar, msg, stage);
  const part = () => ctx.part(), trace = () => part().traces[idx], fields = () => dimsOf(part()).filter(f => f.type !== 'select'), field = () => fields().find(f => f.k === target);
  const view = () => { const t = trace(); if (!views.has(t.img)) fit(t); return views.get(t.img); };
  const fit = t => { const m = Math.max(t.w, t.h) * .06; views.set(t.img, { x: -m, y: -m, w: t.w + 2 * m, h: t.h + 2 * m }); };
  const unit = () => { const v = view(), r = stage.getBoundingClientRect(); return Math.max(v.w / (r.width || 600), v.h / (r.height || 400)); };   // 画面の1画素が、図でいくつか
  const auto = () => { const f = field(); tool = f && /^r\d$/.test(f.k) ? 'rad' : 'len'; };
  const next = () => { const l = fields(), i = l.findIndex(f => f.k === target), rest = [...l.slice(i + 1), ...l.slice(0, i + 1)].find(f => isBlank(part().old[f.k]) && !f.opt); if (rest) { target = rest.k; auto(); } };
  const say = () => {
    const t = trace(), f = field();
    msg.textContent = !t ? '' : ask ? '' : tool === 'cal2' ? `寸法が分かっている2点を押す（${pts.length}／2）` : tool === 'cal4' ? `寸法が分かっている長方形の角を、左上・右上・右下・左下の順に押す（${pts.length}／4）` : !t.cal ? 'はじめに、縮尺を合わせる。正面の写真・図面は「2点」、斜めの写真は「四角」' : !f ? '入れる欄を選ぶ' : `「${f.label}」：${t.kind === 'dxf' && tool !== 'len' ? '円か円弧を押す' : tool === 'len' ? '両端の2点を押す' : '円の上の3点を押す'}（${pts.length}／${NEED[tool]}）`;
  };

  function renderBar() {
    const t = trace(), p = part();
    clear(files).append(...p.traces.map((x, i) => h('button', { 'aria-pressed': i === idx ? 'true' : 'false', onclick: () => { idx = i; pts = []; ask = null; sync(); } }, x.name || `${i + 1}枚目`)), ...(p.traces.length < MAX_TRACES ? [h('button', { 'data-act': 'openTrace', onclick: choose }, p.traces.length ? '足す' : '写真・図面・DXF を開く')] : []));
    clear(bar); empty.hidden = !!t; svg.style.display = t ? '' : 'none';
    if (!t) return;
    const btn = (k, s, a = {}) => h('button', { 'aria-pressed': tool === k ? 'true' : 'false', 'data-tool': k, ...a, onclick: () => { tool = k; pts = []; ask = null; sync(); } }, s);
    bar.append(h('div', { class: 'tg' }, h('span', {}, '縮尺'), btn('cal2', '2点'), t.kind === 'img' ? btn('cal4', '四角') : null, h('small', {}, t.cal ? t.cal.t === 'k' ? `1 ＝ ${fmt(t.cal.k)} mm` : t.cal.t === '2' ? `1画素 ＝ ${fmt(t.cal.L / Math.hypot(t.cal.p[1][0] - t.cal.p[0][0], t.cal.p[1][1] - t.cal.p[0][1]))} mm` : `${fmt(t.cal.W)}×${fmt(t.cal.H)} mm で補正` : 'まだ')),
      h('div', { class: 'tg' }, h('span', {}, '入れる欄'), h('select', { 'aria-label': '入れる欄', 'data-act': 'target', disabled: !t.cal, onchange: e => { target = e.target.value; pts = []; auto(); ctx.target(target); sync(); } }, h('option', { value: '' }, '選ぶ'), fields().map(f => h('option', { value: f.k, selected: f.k === target }, `${f.label}${isBlank(p.old[f.k]) ? '' : `　${fmt(p.old[f.k])}`}`)))),
      h('div', { class: 'tg' }, Object.entries(TOOL).map(([k, s]) => btn(k, s, { disabled: !t.cal }))),
      h('div', { class: 'tg' }, h('button', { 'aria-label': '縮小', onclick: () => zoom(1.4) }, '−'), h('button', { 'aria-label': '拡大', onclick: () => zoom(1 / 1.4) }, '＋'), h('button', { onclick: () => { fit(t); draw(); } }, '全体'), h('button', { class: 'danger', 'data-act': 'delTrace', onclick: () => { p.traces.splice(idx, 1); idx = Math.max(0, idx - 1); pts = []; ask = null; ctx.done(); } }, '外す')));
    if (ask) {
      const v = {}, one = (k, label) => control({ label }, '', x => { v[k] = x; }, { 'data-ask': k, placeholder: label }), four = ask.t === '4';
      const ok = () => {
        const cal = four ? { t: '4', p: ask.p, W: v.W, H: v.H } : { t: '2', p: ask.p, L: v.L };
        if (!(four ? [v.W, v.H] : [v.L]).every(x => typeof x === 'number' && x > 0)) { toast('0 より大きい数字を入れてください。', 'err'); return; }
        if (!mapper(cal)) { toast(four ? '4つの角を、左上・右上・右下・左下の順に打ち直してください。' : '離れた2点を打ち直してください。', 'err'); ask = null; pts = []; sync(); return; }
        recal(p, t, cal); ask = null; pts = []; if (!field()) { target = ''; next(); } auto(); ctx.done();
      };
      bar.append(h('form', { class: 'tg ask', onsubmit: e => { e.preventDefault(); ok(); } }, h('span', {}, four ? '長方形の実物の寸法' : '2点の間の、実物の寸法'), four ? [one('W', '横 mm'), one('H', '縦 mm')] : one('L', '長さ mm'), h('button', { class: 'primary', type: 'submit' }, '決める'), h('button', { type: 'button', onclick: () => { ask = null; pts = []; sync(); } }, 'やり直す')));
      setTimeout(() => bar.querySelector('[data-ask]')?.focus());
    }
  }
  async function renderBase() {
    const t = trace(), id = t?.img || '';
    if (loaded === id) return;
    loaded = id; prims = null; base.replaceChildren();
    if (!t) return;
    const text = await imageText(id).catch(() => null);
    if (loaded !== id) return;
    if (!text) { toast('なぞりの元の画像が、このブラウザにありません。拾った寸法は残っています。', 'err'); return; }
    if (t.kind === 'img') { const im = document.createElementNS(NS, 'image'); for (const [k, v] of Object.entries({ href: text, width: t.w, height: t.h })) im.setAttribute(k, v); base.append(im); return; }
    try { prims = JSON.parse(text).prims.filter(p => Array.isArray(p) && p.slice(1).every(Number.isFinite)); } catch { prims = []; }
    const path = document.createElementNS(NS, 'path'), c = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    path.setAttribute('class', 'dx'); path.setAttribute('d', prims.map(p => p[0] === 'l' ? `M${p[1]} ${p[2]}L${p[3]} ${p[4]}` : p[0] === 'c' ? c(p[1], p[2], p[3]) : arcPath(p)).join('')); base.append(path);
  }
  const arcPath = ([, , , r, ax, ay, mx, my, bx, by]) => { const side = (mx - ax) * (by - ay) - (my - ay) * (bx - ax) > 0 ? 0 : 1; return `M${ax} ${ay}A${r} ${r} 0 0 ${side} ${mx} ${my}A${r} ${r} 0 0 ${side} ${bx} ${by}`; };

  function draw() {
    const t = trace(); over.replaceChildren(); if (!t) return;
    const v = view(); svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    const u = unit(), F = part().old, map = mapper(t.cal), back = mapper(t.cal, true);
    const dot = (q, cls, ref) => `<circle class="hd ${cls}" cx="${q[0]}" cy="${q[1]}" r="${6 * u}"${ref ? ` data-ref="${ref}"` : ''}/><path class="hx ${cls}" d="M${q[0] - 3 * u} ${q[1]}h${6 * u}M${q[0]} ${q[1] - 3 * u}v${6 * u}"/>`;
    const ring = p => { const c = map && circle3(p.map(map)); if (!c || c.r > 1e7) return ''; return `<path class="ml" d="M${Array.from({ length: 48 }, (_, i) => back([c.x + c.r * Math.cos(i * Math.PI / 24), c.y + c.r * Math.sin(i * Math.PI / 24)]).join(' ')).join('L')}z"/>`; };
    const tag = (q, s, c = '') => `<text class="mt ${c}" x="${q[0] + 9 * u}" y="${q[1] - 8 * u}" font-size="${14 * u}" stroke-width="${4 * u}">${s}</text>`, mid = p => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2], poly = (p, c, z) => `<path class="${c}" d="M${p.map(q => q.join(' ')).join('L')}${z ? 'z' : ''}"/>`;
    let s = '';
    if (t.cal?.p) s += poly(t.cal.p, 'cl', t.cal.t === '4') + t.cal.p.map((q, i) => dot(q, 'k', `cal.${i}`)).join('') + tag(mid(t.cal.p), t.cal.t === '4' ? `${fmt(t.cal.W)}×${fmt(t.cal.H)}` : fmt(t.cal.L), 'k');
    const label = Object.fromEntries(fields().map(f => [f.k, f.label]));
    t.marks.forEach((m, i) => { if (!label[m.f]) return; const x = measure(m, t.cal), on = m.f === target; s += `<g class="${on ? 'on' : ''}${x === F[m.f] ? '' : ' off'}">${m.t === 'len' ? poly(m.p, 'ml') : ring(m.p)}${m.p.map((q, j) => dot(q, '', `m.${i}.${j}`)).join('')}${tag(mid(m.p), `${label[m.f]} ${fmt(x)}`)}</g>`; });
    const now = ask ? ask.p : pts; s += `<g class="now">${now.length > 1 ? poly(now, 'ml', ask?.t === '4') : ''}${now.map(q => dot(q, '')).join('')}</g>`;
    over.innerHTML = s; say();
  }
  const at = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  // DXF は、近くの端・真ん中・中心に吸い付く
  function snap(q) {
    if (!prims) return q;
    let best = q, d = 12 * unit(); const see = (x, y) => { const e = Math.hypot(x - q[0], y - q[1]); if (e < d) { d = e; best = [x, y]; } };
    for (const p of prims) { if (p[0] === 'l') { see(p[1], p[2]); see(p[3], p[4]); see((p[1] + p[3]) / 2, (p[2] + p[4]) / 2); } else { see(p[1], p[2]); if (p[0] === 'a') { see(p[4], p[5]); see(p[8], p[9]); } else for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) see(p[1] + a * p[3], p[2] + b * p[3]); } }
    return best;
  }
  function pickRound(q) {
    let best = null, d = 12 * unit();
    for (const p of prims || []) if (p[0] !== 'l') { const e = Math.abs(Math.hypot(q[0] - p[1], q[1] - p[2]) - p[3]); if (e < d) { d = e; best = p; } }
    return best && [0, 2, 4].map(k => [best[1] + best[3] * Math.cos(k * Math.PI / 3), best[2] + best[3] * Math.sin(k * Math.PI / 3)]);
  }
  function tap(q) {
    const t = trace(), p = part();
    if (ask) return;
    if (tool === 'cal2' || tool === 'cal4') { pts.push(snap(q)); const n = tool === 'cal2' ? 2 : 4; if (pts.length === n) { ask = { t: String(n), p: pts }; pts = []; renderBar(); } draw(); return; }
    if (!t.cal) { toast('はじめに、縮尺を合わせてください（「2点」か「四角」）。', 'err'); return; }
    if (!field()) { toast('「入れる欄」を選んでください。', 'err'); return; }
    const round = tool !== 'len' && pickRound(q);
    if (round) pts = round; else pts.push(snap(q));
    if (pts.length < NEED[tool]) { draw(); return; }
    const m = { f: target, t: tool, p: pts }, x = measure(m, t.cal); pts = [];
    if (x == null) { toast('寸法を出せませんでした。離れた点を打ち直してください。', 'err'); draw(); return; }
    for (const z of p.traces) z.marks = z.marks.filter(y => y.f !== target);
    t.marks.push(m); p.old[target] = x; toast(`${field().label}：${fmt(x)} mm`); next(); ctx.done();
  }
  function zoom(k, c) {
    const t = trace(); if (!t) return;
    const v = view(), q = c || [v.x + v.w / 2, v.y + v.h / 2], w = v.w * k, big = Math.max(t.w, t.h); if (w > big * 6 || w < big / 400) return;
    views.set(t.img, { x: q[0] - (q[0] - v.x) * k, y: q[1] - (q[1] - v.y) * k, w, h: v.h * k }); draw();
  }
  const touch = new Map(); let pinch = 0;
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.18 : 1 / 1.18, at(e)); }, { passive: false });
  svg.addEventListener('pointerdown', e => {
    if (e.button) return;
    svg.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]);
    if (touch.size === 2) { const [a, b] = [...touch.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; return; }
    drag = { x: e.clientX, y: e.clientY, v: { ...view() }, u: unit(), ref: e.target.dataset?.ref, moved: false };
  });
  svg.addEventListener('pointermove', e => {
    if (touch.has(e.pointerId)) touch.set(e.pointerId, [e.clientX, e.clientY]);
    if (touch.size === 2) { const [a, b] = [...touch.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch > 0 && d > 0) zoom(pinch / d, at({ clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 })); pinch = d; return; }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (!drag.ref) { views.set(trace().img, { ...drag.v, x: drag.v.x - dx * drag.u, y: drag.v.y - dy * drag.u }); draw(); return; }
    // 打った点を動かして、合わせ直す
    const [kind, i, j] = drag.ref.split('.'), t = trace(), p = part(), q = snap(at(e));
    if (kind === 'cal') { const cal = { ...t.cal, p: t.cal.p.map((a, n) => n === +i ? q : a) }; if (mapper(cal)) recal(p, t, cal); }
    else { const m = t.marks[i], same = measure(m, t.cal) === p.old[m.f], n = { ...m, p: m.p.map((a, k) => k === +j ? q : a) }, x = measure(n, t.cal); if (x != null) { t.marks[i] = n; if (same) p.old[m.f] = x; } }
    draw();
  });
  const up = e => {
    const d = drag, many = touch.size > 1; touch.delete(e.pointerId); if (!touch.size) pinch = 0;
    drag = null; if (!d || many) return;
    if (!d.moved) { if (e.type === 'pointerup') tap(at(e)); } else if (d.ref) ctx.done();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);

  async function take(f) {
    const p = part(); if (!f || busy) return;
    if (p.traces.length >= MAX_TRACES) { toast(`1つの部品に、${MAX_TRACES}枚までです。`, 'err'); return; }
    busy = true;
    try {
      const r = await readFile(f), img = newImageId(); cache.set(img, r.text); await putImage(img, r.text);
      if (part().id !== p.id) return;
      part().traces.push({ img, kind: r.kind, name: f.name.replace(/\.[^.]+$/, '').slice(0, 24), w: r.w, h: r.h, cal: r.cal, marks: [] }); idx = part().traces.length - 1; pts = []; ask = null;
      if (r.cal) { if (!field()) { target = ''; next(); } auto(); } else tool = 'cal2';
      ctx.done();
    } catch (e) { toast(e.message || '読み込めませんでした。', 'err'); } finally { busy = false; }
  }
  const choose = async () => take(await pickFile('image/*,.dxf'));
  empty.append(h('p', {}, '既設の写真・古い図面の画像・DXF を敷いて、点を打つと寸法が入ります。'), h('ul', {}, ['写真は、部品の正面から、少し離れて撮る。スケールか、寸法の分かるものを、部品と同じ面に置く', '斜めにしか撮れないときは、寸法の分かる長方形（板・コピー用紙など）を、部品と同じ面に置いて「四角」で合わせる', '画像は、ここに落とすか、Ctrl+V で貼り付けてもよい'].map(t => h('li', {}, t))), h('button', { class: 'primary', onclick: choose }, '写真・図面・DXF を開く'));
  stage.addEventListener('dragover', e => e.preventDefault()); stage.addEventListener('drop', e => { e.preventDefault(); take(e.dataTransfer.files[0]); });
  addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f && el.isConnected && !document.querySelector('.modal')) { e.preventDefault(); take(f); } });
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (el.isConnected && trace()) draw(); }).observe(stage);

  function sync() { if (idx >= part().traces.length) idx = 0; const t = trace(); if (t && !t.cal && !ask && tool !== 'cal4') tool = 'cal2'; else if (t?.cal && !ask && !TOOL[tool] && !pts.length && !tool.startsWith('cal')) auto(); renderBar(); renderBase(); draw(); say(); }
  return { el, sync, reset() { idx = 0; pts = []; ask = null; target = ''; tool = 'len'; }, aim(k) { if (k === target || ask || !fields().some(f => f.k === k)) return; target = k; pts = []; if (trace()?.cal) { auto(); renderBar(); draw(); } } };
}
