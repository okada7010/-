// 用紙（SVG）の表示：拡大・縮小・平行移動、描画リストの描画、画面座標⇔mm。
import { SHEET } from '../core/frame.js';
import { LOGO_RE } from '../core/library.js';

const NS = 'http://www.w3.org/2000/svg';
const COLOR = { k: '#111', r: '#d6201b', b: '#1b5fd6' };
const WIDTH = { frame: 0.25, symbol: 0.25, wire: 0.3, text: 0.18, aux: 0.25, rev: 0.25 };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f = v => (Math.round(v * 1000) / 1000).toString();

export function primToSvg(p, opts = {}) {
  if (p.screenOnly && opts.print) return '';
  if (p.dxfOnly) return ''; // DXF だけに出す文字（ロゴの代わりの会社名）
  const col = opts.color || COLOR[p.color] || COLOR.k;
  const sw = opts.width || p.lw || WIDTH[p.layer] || 0.25;
  const dash = p.dash ? ` stroke-dasharray="${f(sw * 6)} ${f(sw * 4)}"` : '';
  const id = p.itemId && !opts.noId ? ` data-id="${esc(p.itemId)}"` : '';
  const stroke = `stroke="${col}" stroke-width="${f(sw)}"${dash}`;
  switch (p.k) {
    case 'line': return `<line x1="${f(p.x1)}" y1="${f(p.y1)}" x2="${f(p.x2)}" y2="${f(p.y2)}" ${stroke}${id}/>`;
    case 'rect': return `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" fill="${p.fill ? col : 'none'}" ${stroke}${id}/>`;
    case 'circle': return `<circle cx="${f(p.cx)}" cy="${f(p.cy)}" r="${f(p.r)}" fill="${p.fill ? col : 'none'}" ${stroke}${id}/>`;
    case 'poly': {
      const pts = p.pts.map(q => `${f(q[0])},${f(q[1])}`).join(' ');
      return p.closed ? `<polygon points="${pts}" fill="${p.fill ? col : 'none'}" ${stroke}${id}/>` : `<polyline points="${pts}" fill="none" ${stroke} stroke-linejoin="round"${id}/>`;
    }
    case 'arc': {
      const rad = a => (a * Math.PI) / 180;
      const sx = p.cx + p.r * Math.cos(rad(p.a0)), sy = p.cy + p.r * Math.sin(rad(p.a0));
      const ex = p.cx + p.r * Math.cos(rad(p.a1)), ey = p.cy + p.r * Math.sin(rad(p.a1));
      const sweep = ((p.a1 - p.a0) % 360 + 360) % 360;
      return `<path d="M${f(sx)} ${f(sy)} A${f(p.r)} ${f(p.r)} 0 ${sweep > 180 ? 1 : 0} 1 ${f(ex)} ${f(ey)}" fill="none" ${stroke}${id}/>`;
    }
    case 'text': {
      // 幅の倍率（下絵の文字）：文字の位置を中心に、横だけ伸び縮みさせる
      const wf = typeof p.wf === 'number' && p.wf >= 0.1 && p.wf <= 10 && p.wf !== 1 ? p.wf : 0;
      const parts = [];
      if (p.rot) parts.push(`rotate(${f(p.rot)} ${f(p.x)} ${f(p.y)})`);
      if (wf) parts.push(`translate(${f(p.x)} ${f(p.y)})`, `scale(${f(wf)} 1)`, `translate(${f(-p.x)} ${f(-p.y)})`);
      const tr = parts.length ? ` transform="${parts.join(' ')}"` : '';
      const anchor = ['start', 'middle', 'end'].includes(p.anchor) ? p.anchor : 'start';
      return `<text x="${f(p.x)}" y="${f(p.y)}" font-size="${f(p.h)}" text-anchor="${anchor}" dominant-baseline="central" fill="${col}"${tr}${id}>${esc(p.s)}</text>`;
    }
    case 'image':
      // 会社ロゴ：PNG・JPEG の data URL だけ
      return LOGO_RE.test(String(p.href)) ? `<image x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" href="${esc(p.href)}" preserveAspectRatio="xMidYMid meet"/>` : '';
    default: return '';
  }
}

export function sheetSvg(prims, opts = {}) {
  return `<svg xmlns="${NS}" viewBox="0 0 ${SHEET.w} ${SHEET.h}" width="${opts.width || SHEET.w + 'mm'}" height="${opts.height || SHEET.h + 'mm'}" font-family="'MS Gothic','Yu Gothic','Hiragino Sans',monospace"><rect width="${SHEET.w}" height="${SHEET.h}" fill="#fff"/>${prims.map(p => primToSvg(p, opts)).join('')}</svg>`;
}

export class View {
  constructor(host) {
    this.host = host;
    host.innerHTML = `<svg id="paper" xmlns="${NS}" font-family="'MS Gothic','Yu Gothic','Hiragino Sans',monospace">
      <rect class="sheet" x="0" y="0" width="${SHEET.w}" height="${SHEET.h}" fill="#fff"/>
      <g class="draw"></g><g class="sel"></g><g class="ghost"></g><g class="band"></g></svg>`;
    this.svg = host.querySelector('svg');
    this.g = { draw: this.svg.querySelector('.draw'), sel: this.svg.querySelector('.sel'), ghost: this.svg.querySelector('.ghost'), band: this.svg.querySelector('.band') };
    this.vb = { x: -10, y: -10, w: SHEET.w + 20, h: SHEET.h + 20 };
    new ResizeObserver(() => this.apply()).observe(host);
    this.fit();
  }
  apply() {
    const r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // 縦横比を画面に合わせる
    const k = r.width / r.height;
    if (this.vb.w / this.vb.h > k) { const h = this.vb.w / k; this.vb.y -= (h - this.vb.h) / 2; this.vb.h = h; }
    else { const w = this.vb.h * k; this.vb.x -= (w - this.vb.w) / 2; this.vb.w = w; }
    this.svg.setAttribute('viewBox', `${this.vb.x} ${this.vb.y} ${this.vb.w} ${this.vb.h}`);
  }
  fit() { this.vb = { x: -8, y: -8, w: SHEET.w + 16, h: SHEET.h + 16 }; this.apply(); }
  get mmPerPx() { const r = this.host.getBoundingClientRect(); return this.vb.w / (r.width || 1); }
  clientToMm(cx, cy) {
    const r = this.host.getBoundingClientRect();
    return [this.vb.x + ((cx - r.left) / r.width) * this.vb.w, this.vb.y + ((cy - r.top) / r.height) * this.vb.h];
  }
  mmToClient(x, y) {
    const r = this.host.getBoundingClientRect();
    return { x: r.left + ((x - this.vb.x) / this.vb.w) * r.width, y: r.top + ((y - this.vb.y) / this.vb.h) * r.height };
  }
  zoomAt(cx, cy, factor) {
    const [mx, my] = this.clientToMm(cx, cy);
    const w = Math.min(Math.max(this.vb.w * factor, 20), 2000);
    const k = w / this.vb.w;
    this.vb = { x: mx - (mx - this.vb.x) * k, y: my - (my - this.vb.y) * k, w, h: this.vb.h * k };
    this.apply();
  }
  panBy(dxPx, dyPx) {
    const k = this.mmPerPx;
    this.vb.x -= dxPx * k; this.vb.y -= dyPx * k;
    this.apply();
  }
  draw(prims) { this.g.draw.innerHTML = prims.map(p => primToSvg(p)).join(''); }
  drawSel(prims) { this.g.sel.innerHTML = prims.map(p => primToSvg(p, { color: '#1f8fff', width: 0.6, noId: true })).join(''); }
  drawGhost(prims) { this.g.ghost.innerHTML = (prims || []).map(p => primToSvg(p, { color: '#1f8fff', noId: true })).join(''); }
  drawBand(r) {
    this.g.band.innerHTML = r ? `<rect x="${Math.min(r.x0, r.x1)}" y="${Math.min(r.y0, r.y1)}" width="${Math.abs(r.x1 - r.x0)}" height="${Math.abs(r.y1 - r.y0)}" fill="rgba(31,143,255,.08)" stroke="#1f8fff" stroke-width="0.2" stroke-dasharray="1 1"/>` : '';
  }
}
