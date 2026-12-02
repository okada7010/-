// 図記号の編集画面・機器ボックスの作成・共通部品の登録
import { BUILTIN, makeBoxSymbol, symbolWorld } from '../core/symbols.js';
import { validateSymbol, registerSymbol, registerPartFromItem, ensurePart, updateToLatest } from '../core/library.js';
import { primToSvg } from './view.js';
import { renderPalette, esc } from './panels.js';

const $ = s => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const snap = (v, g) => Math.round(v / g) * g;
const r3 = v => Math.round(v * 1000) / 1000;

export function initSymEditor(app) {
  const { S } = app;
  const root = $('#symEditor');
  const E = { def: null, tool: 'line', draft: null, grid: 0.5, vb: { x: -25, y: -16, w: 50, h: 32 }, sel: null };

  root.innerHTML = `
    <div class="row" style="background:var(--panel);border-bottom:1px solid var(--line)">
      <div class="brand">図記号の編集</div>
      <div class="grp"><span class="cap">道具</span>
        <button data-st="select">選択</button><button data-st="line">線</button><button data-st="rect">四角</button>
        <button data-st="circle">円</button><button data-st="arc">弧</button><button data-st="text">文字</button><button data-st="pin">端子</button>
      </div>
      <div class="grp"><span class="cap">刻み</span><select id="seGrid"><option value="0.25">0.25mm</option><option value="0.5" selected>0.5mm</option><option value="1">1mm</option><option value="2.5">2.5mm</option></select></div>
      <div class="grp"><span class="cap">開く・写す</span><select id="seCopy"></select></div>
      <div class="spacer"></div>
      <button data-se="new">白紙から</button><button data-se="save" class="primary">登録する</button><button data-se="close">閉じる</button>
    </div>
    <div style="flex:1;display:flex;min-height:0">
      <div id="seHost" style="flex:1;position:relative;background:var(--stage)"><svg id="seSvg" xmlns="${NS}" style="width:100%;height:100%;display:block"></svg>
        <div style="position:absolute;left:10px;bottom:8px;color:#fff;background:rgba(0,0,0,.45);padding:2px 8px;border-radius:5px;font-size:12px" id="seHint"></div></div>
      <aside style="width:320px;border-left:1px solid var(--line);padding:10px 12px;overflow-y:auto;background:var(--panel)">
        <div class="f">
          <label>ID</label><input type="text" id="seId" placeholder="半角英数字（例 relay_my）">
          <label>名前</label><input type="text" id="seName" placeholder="一覧に出る名前">
          <label>分類</label><input type="text" id="seCat" value="独自">
          <label>役割</label><select id="seRole"><option value="acc">付属（接点など）</option><option value="body">本体（コイルなど）</option><option value="solo" selected>単独</option></select>
          <label>記号の頭</label><input type="text" id="sePrefix" placeholder="例 CR、MC、PB">
          <label>記号の位置</label><span><input type="number" id="seTagX" step="0.5" style="width:70px"> <input type="number" id="seTagY" step="0.5" style="width:70px"></span>
          <label>相手先の位置</label><span><input type="number" id="seRefX" step="0.5" style="width:70px"> <input type="number" id="seRefY" step="0.5" style="width:70px"></span>
        </div>
        <p id="seErr" style="color:var(--danger);white-space:pre-line"></p>
        <h4>端子（線をつなぐ点。2.5mm の刻みに乗る）</h4><div id="sePins"></div>
        <h4>形</h4><div id="seShapes"></div>
        <p class="note">文字に {tag} と書くと、置いた部品の記号（例 CR1）に置き換わります。原点（十字）が部品の位置になります。</p>
      </aside>
    </div>`;
  const svg = $('#seSvg');
  const host = $('#seHost');

  const HINT = {
    select: '形をクリックで選び、Delete で消す', line: '始点と終点をクリック', rect: '2つの角をクリック', circle: '中心と、円の上の1点をクリック',
    arc: '中心・始点・終点の順にクリック（時計回り）', text: 'クリックで文字を置き、右で直す', pin: 'クリックで端子を置く（名前は右で直す）'
  };

  function blank() {
    return { id: '', name: '', cat: '独自', role: 'solo', prefix: '', shapes: [], pins: [], tagPos: { x: 0, y: -4, anchor: 'middle' }, refPos: { x: 0, y: -7, anchor: 'middle' } };
  }
  function load(def) {
    E.def = JSON.parse(JSON.stringify(def));
    $('#seId').value = def.id || ''; $('#seName').value = def.name || ''; $('#seCat').value = def.cat || '独自';
    $('#seRole').value = def.role || 'solo'; $('#sePrefix').value = def.prefix || '';
    $('#seTagX').value = def.tagPos.x; $('#seTagY').value = def.tagPos.y; $('#seRefX').value = def.refPos.x; $('#seRefY').value = def.refPos.y;
    $('#seErr').textContent = '';
    draw(); lists();
  }
  function setTool(t) {
    E.tool = t; E.draft = null;
    root.querySelectorAll('[data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === t));
    $('#seHint').textContent = HINT[t];
    draw();
  }
  function apply() {
    const r = host.getBoundingClientRect();
    if (!r.width) return;
    const k = r.width / r.height;
    if (E.vb.w / E.vb.h > k) { const h = E.vb.w / k; E.vb.y -= (h - E.vb.h) / 2; E.vb.h = h; } else { const w = E.vb.h * k; E.vb.x -= (w - E.vb.w) / 2; E.vb.w = w; }
    svg.setAttribute('viewBox', `${E.vb.x} ${E.vb.y} ${E.vb.w} ${E.vb.h}`);
  }
  const toMm = (cx, cy) => { const r = host.getBoundingClientRect(); return [E.vb.x + (cx - r.left) / r.width * E.vb.w, E.vb.y + (cy - r.top) / r.height * E.vb.h]; };
  const toClient = (x, y) => { const r = host.getBoundingClientRect(); return { x: r.left + (x - E.vb.x) / E.vb.w * r.width, y: r.top + (y - E.vb.y) / E.vb.h * r.height }; };

  function draw(ghost) {
    const g = [];
    const x0 = Math.floor(E.vb.x), x1 = Math.ceil(E.vb.x + E.vb.w), y0 = Math.floor(E.vb.y), y1 = Math.ceil(E.vb.y + E.vb.h);
    g.push(`<rect x="${E.vb.x}" y="${E.vb.y}" width="${E.vb.w}" height="${E.vb.h}" fill="#fff"/>`);
    for (let x = x0; x <= x1; x++) g.push(`<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${x % 5 ? '#eef1f5' : '#cfd6df'}" stroke-width="0.05"/>`);
    for (let y = y0; y <= y1; y++) g.push(`<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${y % 5 ? '#eef1f5' : '#cfd6df'}" stroke-width="0.05"/>`);
    g.push(`<line x1="-1.5" y1="0" x2="1.5" y2="0" stroke="#e8590c" stroke-width="0.08"/><line x1="0" y1="-1.5" x2="0" y2="1.5" stroke="#e8590c" stroke-width="0.08"/>`);
    const d = currentDef();
    const w = symbolWorld(d, { x: 0, y: 0, rot: 0, mir: false, tag: d.prefix ? d.prefix + '1' : 'TAG' });
    w.shapes.forEach((s, i) => g.push(primToSvg({ ...s, layer: 'symbol', color: 'k' }, { color: i === E.sel ? '#1f8fff' : undefined, width: 0.2 })));
    for (const p of d.pins) g.push(`<circle cx="${p.x}" cy="${p.y}" r="0.45" fill="none" stroke="#e8590c" stroke-width="0.12"/><text x="${p.x}" y="${p.y + 1.4}" font-size="1.1" text-anchor="middle" fill="#e8590c">${esc(p.name)}</text>`);
    g.push(`<text x="${d.tagPos.x}" y="${d.tagPos.y}" font-size="1.6" text-anchor="middle" dominant-baseline="central" fill="#1b5fd6" opacity=".7">記号</text>`);
    if (d.role === 'acc') g.push(`<text x="${d.refPos.x}" y="${d.refPos.y}" font-size="1.4" text-anchor="middle" dominant-baseline="central" fill="#1b5fd6" opacity=".7">相手先</text>`);
    if (ghost) g.push(primToSvg({ ...ghost, layer: 'symbol' }, { color: '#1f8fff', width: 0.2 }));
    svg.innerHTML = g.join('');
  }

  function currentDef() {
    const n = v => (Number.isFinite(Number(v)) && v !== '' ? Number(v) : 0);
    return {
      ...E.def, id: $('#seId').value.trim(), name: $('#seName').value.trim() || $('#seId').value.trim(), cat: $('#seCat').value.trim() || '独自',
      role: $('#seRole').value, prefix: $('#sePrefix').value.trim(),
      tagPos: { x: n($('#seTagX').value), y: n($('#seTagY').value), anchor: 'middle' },
      refPos: { x: n($('#seRefX').value), y: n($('#seRefY').value), anchor: $('#seRole').value === 'body' ? 'start' : 'middle' }
    };
  }

  const shapeName = s => ({ line: '線', rect: '四角', circle: '円', arc: '弧', text: '文字', poly: '折れ線' }[s.k] || s.k);
  function lists() {
    $('#sePins').innerHTML = E.def.pins.map((p, i) => `<div class="f" style="grid-template-columns:1fr 70px 50px;margin-bottom:3px"><input type="text" data-pin="${i}" value="${esc(p.name)}"><span class="note">(${p.x}, ${p.y})</span><button data-delpin="${i}" class="danger">消す</button></div>`).join('') || '<p class="note">端子はありません。</p>';
    $('#seShapes').innerHTML = E.def.shapes.map((s, i) => `<div class="f" style="grid-template-columns:60px 1fr 50px;margin-bottom:3px"><span>${shapeName(s)}</span>${s.k === 'text' ? `<input type="text" data-stext="${i}" value="${esc(s.s)}">` : '<span></span>'}<button data-delshape="${i}" class="danger">消す</button></div>`).join('') || '<p class="note">形はまだありません。</p>';
  }

  function nearestShape(x, y) {
    let best = null, bd = 1;
    E.def.shapes.forEach((s, i) => {
      let d = Infinity;
      if (s.k === 'line') { const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = dx * dx + dy * dy; let t = L ? ((x - s.x1) * dx + (y - s.y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); d = Math.hypot(x - s.x1 - t * dx, y - s.y1 - t * dy); }
      else if (s.k === 'circle' || s.k === 'arc') d = Math.abs(Math.hypot(x - s.cx, y - s.cy) - s.r);
      else if (s.k === 'rect') d = Math.min(Math.abs(x - s.x), Math.abs(x - s.x - s.w), Math.abs(y - s.y), Math.abs(y - s.y - s.h));
      else if (s.k === 'text') d = Math.hypot(x - s.x, y - s.y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const [mx, my] = toMm(e.clientX, e.clientY);
    const p = [r3(snap(mx, E.grid)), r3(snap(my, E.grid))];
    const t = E.tool;
    if (t === 'select') { E.sel = nearestShape(mx, my); draw(); return; }
    if (t === 'pin') {
      const q = [r3(snap(mx, 2.5)), r3(snap(my, 2.5))];
      let n = 1; while (E.def.pins.some(pp => pp.name === String(n))) n++;
      E.def.pins.push({ name: String(n), x: q[0], y: q[1] });
      draw(); lists(); return;
    }
    if (t === 'text') { E.def.shapes.push({ k: 'text', x: p[0], y: p[1], s: '{tag}', h: 2, anchor: 'middle' }); draw(); lists(); return; }
    if (!E.draft) { E.draft = [p]; return; }
    E.draft.push(p);
    const [a, b, c] = E.draft;
    if (t === 'line') E.def.shapes.push({ k: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
    else if (t === 'rect') E.def.shapes.push({ k: 'rect', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]) || E.grid, h: Math.abs(b[1] - a[1]) || E.grid });
    else if (t === 'circle') E.def.shapes.push({ k: 'circle', cx: a[0], cy: a[1], r: r3(Math.max(E.grid / 2, Math.hypot(b[0] - a[0], b[1] - a[1]))) });
    else if (t === 'arc') {
      if (!c) return; // 3点目を待つ
      const ang = q => r3((Math.atan2(q[1] - a[1], q[0] - a[0]) * 180 / Math.PI + 360) % 360);
      E.def.shapes.push({ k: 'arc', cx: a[0], cy: a[1], r: r3(Math.hypot(b[0] - a[0], b[1] - a[1])), a0: ang(b), a1: ang(c) });
    }
    E.draft = null;
    draw(); lists();
  });
  svg.addEventListener('pointermove', e => {
    if (!E.draft) return;
    const [mx, my] = toMm(e.clientX, e.clientY);
    const b = [snap(mx, E.grid), snap(my, E.grid)], a = E.draft[0];
    const g = E.tool === 'line' || (E.tool === 'arc' && E.draft.length === 1) ? { k: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }
      : E.tool === 'rect' ? { k: 'rect', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) }
        : E.tool === 'circle' ? { k: 'circle', cx: a[0], cy: a[1], r: Math.max(0.1, Math.hypot(b[0] - a[0], b[1] - a[1])) } : null;
    draw(g);
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const [mx, my] = toMm(e.clientX, e.clientY);
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    E.vb = { x: mx - (mx - E.vb.x) * k, y: my - (my - E.vb.y) * k, w: E.vb.w * k, h: E.vb.h * k };
    apply(); draw();
  }, { passive: false });

  root.addEventListener('click', e => {
    const st = e.target.closest('[data-st]');
    if (st) { setTool(st.dataset.st); return; }
    const dp = e.target.closest('[data-delpin]');
    if (dp) { E.def.pins.splice(Number(dp.dataset.delpin), 1); draw(); lists(); return; }
    const ds = e.target.closest('[data-delshape]');
    if (ds) { E.def.shapes.splice(Number(ds.dataset.delshape), 1); E.sel = null; draw(); lists(); return; }
    const b = e.target.closest('[data-se]');
    if (!b) return;
    if (b.dataset.se === 'close') close();
    else if (b.dataset.se === 'new') load(blank());
    else if (b.dataset.se === 'save') save();
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.pin !== undefined) E.def.pins[Number(t.dataset.pin)].name = t.value.trim();
    else if (t.dataset.stext !== undefined) E.def.shapes[Number(t.dataset.stext)].s = t.value;
    draw();
  });
  $('#seGrid').addEventListener('change', e => { E.grid = Number(e.target.value); });
  // 内蔵の図記号は写して始める（別 ID）。登録した独自図記号は、そのまま開いて直す（同じ ID で版が上がる）
  const customs = () => ({ ...S.project.symbols, ...S.lib.symbols });
  function fillCopy() {
    const own = Object.values(customs());
    $('#seCopy').innerHTML = `<option value="">（選ぶ）</option>`
      + (own.length ? `<optgroup label="登録した図記号を直す">${own.map(d => `<option value="edit:${esc(d.id)}">${esc(d.name)}（版 ${d.version || 1}）</option>`).join('')}</optgroup>` : '')
      + `<optgroup label="内蔵の図記号を写す">${Object.values(BUILTIN).map(d => `<option value="copy:${d.id}">${esc(d.name)}</option>`).join('')}</optgroup>`;
  }
  $('#seCopy').addEventListener('change', e => {
    const [kind, id] = e.target.value.split(':');
    if (kind === 'edit' && customs()[id]) load(customs()[id]);
    else if (kind === 'copy' && BUILTIN[id]) { const d = BUILTIN[id]; load({ ...JSON.parse(JSON.stringify(d)), id: d.id + '_my', name: d.name + '（写し）', cat: '独自' }); }
    e.target.value = '';
  });
  window.addEventListener('keydown', e => {
    if (root.hidden) return;
    if (e.key === 'Escape') { if (E.draft) { E.draft = null; draw(); } else close(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && E.sel !== null && document.activeElement.tagName !== 'INPUT') {
      E.def.shapes.splice(E.sel, 1); E.sel = null; draw(); lists();
    }
  });

  function open(def) {
    root.hidden = false;
    fillCopy();
    E.vb = { x: -25, y: -16, w: 50, h: 32 };
    apply();
    load(def || blank());
    setTool('line');
  }
  function close() { root.hidden = true; }
  function save() {
    const d = currentDef();
    const errs = validateSymbol(d);
    if (errs.length) { $('#seErr').textContent = errs.join('\n'); return; }
    const saved = registerSymbol(S.lib, d);
    app.saveLib();
    if (S.project.symbols[d.id]) app.commit(() => updateToLatest(S.project, S.lib, [d.id]));
    close();
    renderPalette(app);
    app.toast(`図記号「${saved.name}」を登録しました（版 ${saved.version}）。左の一覧から置けます`);
  }

  app.A.symedit = () => open();

  app.A.boxedit = async () => {
    const v = await app.openDialog({
      title: '機器ボックスを作る',
      body: `<div class="form"><p class="note" style="grid-column:1/-1">インバータ・パワーモジュール・電源などの、四角に端子を並べた部品を作ります。端子名は1行に1つ。端子は 5mm 間隔に並びます。</p>
        <label>ID</label><input type="text" data-k="id" placeholder="半角英数字（例 inv_a1000）">
        <label>名前</label><input type="text" data-k="name" placeholder="例 インバータ A1000">
        <label>記号の頭</label><input type="text" data-k="prefix" placeholder="例 INV">
        <label>左の端子</label><textarea data-k="left" rows="5" placeholder="R&#10;S&#10;T"></textarea>
        <label>右の端子</label><textarea data-k="right" rows="5" placeholder="U&#10;V&#10;W"></textarea>
        <label>上の端子</label><textarea data-k="top" rows="2"></textarea>
        <label>下の端子</label><textarea data-k="bottom" rows="2"></textarea>
        <p id="boxErr" style="grid-column:1/-1;color:var(--danger)"></p></div>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '作る', cls: 'primary', run() {
          const get = k => document.querySelector(`#dlgBody [data-k=${k}]`).value;
          const lines = k => get(k).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          const d = makeBoxSymbol({ id: get('id').trim(), name: get('name').trim() || get('id').trim(), prefix: get('prefix').trim(), left: lines('left'), right: lines('right'), top: lines('top'), bottom: lines('bottom') });
          const errs = validateSymbol(d);
          if (!d.pins.length) errs.push('端子を1つ以上入れてください');
          if (errs.length) { document.querySelector('#boxErr').textContent = errs.join(' ／ '); return false; }
          return d;
        }
      }]
    });
    if (!v) return;
    const saved = registerSymbol(S.lib, v);
    app.saveLib();
    renderPalette(app);
    app.toast(`機器ボックス「${saved.name}」を登録しました`);
  };

  app.registerPart = async item => {
    if (!item || item.t !== 'sym') return;
    const v = await app.openDialog({
      title: '共通部品として登録',
      body: `<div class="form"><p class="note" style="grid-column:1/-1">この部品の図記号・記号の頭・属性（型式・メーカーなど）を、共通部品としてライブラリに登録します。同じ ID で登録し直すと版が上がります。</p>
        <label>ID</label><input type="text" data-k="id" value="${esc(item.part || '')}" placeholder="半角英数字">
        <label>名前</label><input type="text" data-k="name" value="${esc(item.part && S.project.parts[item.part] ? S.project.parts[item.part].name : '')}" placeholder="例 リレー MY2N">
        <p id="partErr" style="grid-column:1/-1;color:var(--danger)"></p></div>`,
      buttons: [{ label: 'やめる', value: null }, {
        label: '登録する', cls: 'primary', run() {
          const id = document.querySelector('#dlgBody [data-k=id]').value.trim();
          const name = document.querySelector('#dlgBody [data-k=name]').value.trim();
          if (!/^[A-Za-z0-9_\-]+$/.test(id)) { document.querySelector('#partErr').textContent = 'ID は半角の英数字・_・- で入れてください'; return false; }
          return { id, name };
        }
      }]
    });
    if (!v) return;
    const part = registerPartFromItem(S.lib, S.project, item, v);
    app.saveLib();
    app.commit(() => { item.part = part.id; delete S.project.parts[part.id]; ensurePart(S.project, S.lib, part.id); });
    renderPalette(app);
    app.toast(`共通部品「${part.name}」を登録しました（版 ${part.version}）`);
  };

  window.__denkiSymedit = { mmToClient: toClient, open };
}
