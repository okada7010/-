// 内蔵の図記号。形は見本PDF（日本の制御盤図面の一般的な書き方）に合わせる。
// 座標は図記号の原点からの mm（y 下向き）。端子は 2.5mm の刻みに乗せる。
// 文字の {tag} は置いた部品の記号に置き換わる。
import { xform, xformAngle, rnd } from './geom.js';

const L = (x1, y1, x2, y2) => ({ k: 'line', x1, y1, x2, y2 });
const C = (cx, cy, r, fill = false) => ({ k: 'circle', cx, cy, r, fill });
const R = (x, y, w, h) => ({ k: 'rect', x, y, w, h });
const A = (cx, cy, r, a0, a1) => ({ k: 'arc', cx, cy, r, a0, a1 });
const P = (pts, closed = false, fill = false) => ({ k: 'poly', pts, closed, fill });
const T = (x, y, s, h = 2.5, anchor = 'middle') => ({ k: 'text', x, y, s, h, anchor });
const TAG = (x = 0, y = -4, anchor = 'middle') => ({ x, y, anchor });

function def(id, name, cat, role, prefix, shapes, pins, extra = {}) {
  return {
    id, name, cat, role, prefix, shapes, pins,
    tagPos: extra.tagPos || TAG(), refPos: extra.refPos || (role === 'body' ? { x: 7.5, y: 0, anchor: 'start' } : { x: 0, y: -7, anchor: 'middle' }),
    version: 1, custom: false
  };
}

const two = [{ name: '1', x: -5, y: 0 }, { name: '2', x: 5, y: 0 }];

// 接点（─○ ○─）
const contactCore = () => [L(-5, 0, -2.1, 0), C(-1.5, 0, 0.6), C(1.5, 0, 0.6), L(2.1, 0, 5, 0)];
const bBar = () => [L(-1.5, 0.6, 1.5, 0.6), L(-1.5, 0.6, -1.5, 1.4), L(-1.5, 1.4, 1.5, 1.4)]; // 下で結ぶ（b接点）
const pushRod = () => [L(-1.8, -1.5, 1.8, -1.5), L(0, -1.5, 0, -3)];
const wedge = () => [P([[-1.2, -1.2], [1.2, -1.2], [0, -2.6]], true)];
const timerMark = () => [P([[-1, -1.2], [1, -1.2], [0, -2.4]], true), L(-1, -2.6, 1, -2.6)];
const heatMark = () => [P([[-1.5, -1.6], [-0.75, -2.6], [0, -1.6], [0.75, -2.6], [1.5, -1.6]])];

// 主接点（─┤├─）
const mcPole = y => [L(-5, y, -0.8, y), L(-0.8, y - 1.5, -0.8, y + 1.5), L(0.8, y - 1.5, 0.8, y + 1.5), L(0.8, y, 5, y)];
// 丸の記号（コイル・ブレーキなど）
const circleSym = () => [L(-5, 0, -2.5, 0), C(0, 0, 2.5), L(2.5, 0, 5, 0), T(0, 0, '{tag}', 1.8)];
// ブレーカの1極
const nfbPole = y => [L(-5, y, -2, y), C(-1.5, y, 0.5), L(-1.1, y - 0.3, 1.9, y - 1.6), C(1.5, y, 0.5), L(2, y, 5, y)];
const heaterPole = y => [L(-5, y, -2.5, y), R(-2.5, y - 0.9, 5, 1.8), L(2.5, y, 5, y)];
const poles = (n, f) => Array.from({ length: n }, (_, i) => f(i * 5)).flat();
const polePins = n => Array.from({ length: n }, (_, i) => [{ name: String(i * 2 + 1), x: -5, y: i * 5 }, { name: String(i * 2 + 2), x: 5, y: i * 5 }]).flat();
const linkDash = n => ({ k: 'line', x1: 0, y1: -1.8, x2: 0, y2: (n - 1) * 5 + 1.8, dash: true });

const list = [
  // 接点・スイッチ
  def('relay_a', 'リレー a接点', '接点・スイッチ', 'acc', 'CR', contactCore(), two, { tagPos: TAG(0, -2.5) }),
  def('relay_b', 'リレー b接点', '接点・スイッチ', 'acc', 'CR', [...contactCore(), ...bBar()], two, { tagPos: TAG(0, -2.5) }),
  def('mc_main1', '電磁接触器 主接点 1P', '接点・スイッチ', 'acc', 'MC', mcPole(0), two, { tagPos: TAG(0, -3) }),
  def('mc_main3', '電磁接触器 主接点 3P', '接点・スイッチ', 'acc', 'MC', [...poles(3, mcPole), linkDash(3)], polePins(3), { tagPos: TAG(0, -3.5) }),
  def('pb_a', '押しボタン a', '接点・スイッチ', 'solo', 'PB', [...contactCore(), ...pushRod()], two, { tagPos: TAG(0, -4.5) }),
  def('pb_b', '押しボタン b', '接点・スイッチ', 'solo', 'PB', [...contactCore(), ...bBar(), ...pushRod()], two, { tagPos: TAG(0, -4.5) }),
  def('sel_sw', '切替スイッチ', '接点・スイッチ', 'solo', 'SS', [L(-5, 0, -2.1, 0), C(-1.5, 0, 0.6), L(-1.1, -0.4, 1.4, -2.2), C(1.5, -2.5, 0.6), L(2.1, -2.5, 5, -2.5), C(1.5, 2.5, 0.6), L(2.1, 2.5, 5, 2.5)],
    [{ name: 'C', x: -5, y: 0 }, { name: '1', x: 5, y: -2.5 }, { name: '2', x: 5, y: 2.5 }], { tagPos: TAG(0, -5) }),
  def('ls_a', 'リミットスイッチ a', '接点・スイッチ', 'solo', 'LS', [...contactCore(), ...wedge()], two, { tagPos: TAG(0, -4) }),
  def('ls_b', 'リミットスイッチ b', '接点・スイッチ', 'solo', 'LS', [...contactCore(), ...bBar(), ...wedge()], two, { tagPos: TAG(0, -4) }),
  def('timer_a', '限時 a接点', '接点・スイッチ', 'acc', 'TR', [...contactCore(), ...timerMark()], two, { tagPos: TAG(0, -4) }),
  def('thr_b', '熱動リレー b接点', '接点・スイッチ', 'acc', 'THR', [...contactCore(), ...bBar(), ...heatMark()], two, { tagPos: TAG(0, -4) }),
  // コイル・表示
  def('coil', 'リレー コイル', 'コイル・表示', 'body', 'CR', circleSym(), two, { tagPos: TAG(0, -4) }),
  def('mc_coil', '電磁接触器 コイル', 'コイル・表示', 'body', 'MC', circleSym(), two, { tagPos: TAG(0, -4) }),
  def('timer_coil', 'タイマ コイル', 'コイル・表示', 'body', 'TR', [...circleSym(), ...timerMark().map(s => s.k === 'line' ? { ...s, y1: s.y1 - 1.6, y2: s.y2 - 1.6 } : { ...s, pts: s.pts.map(([x, y]) => [x, y - 1.6]) })], two, { tagPos: TAG(0, -5.5) }),
  def('thr_heater', '熱動リレー ヒーター 3P', 'コイル・表示', 'body', 'THR', [...poles(3, heaterPole), linkDash(3)], polePins(3), { tagPos: TAG(0, -3.5), refPos: { x: 7.5, y: 0, anchor: 'start' } }),
  def('brake', 'ブレーキ', 'コイル・表示', 'solo', 'BR', circleSym(), two, { tagPos: TAG(0, -4) }),
  def('lamp', '表示灯', 'コイル・表示', 'solo', 'PL', [L(-5, 0, -2.5, 0), C(0, 0, 2.5), L(-1.77, -1.77, 1.77, 1.77), L(-1.77, 1.77, 1.77, -1.77), L(2.5, 0, 5, 0)], two, { tagPos: TAG(0, -4) }),
  def('buzzer', 'ブザー', 'コイル・表示', 'solo', 'BZ', circleSym(), two, { tagPos: TAG(0, -4) }),
  def('fan', 'ファン', 'コイル・表示', 'solo', 'FAN', [...circleSym().slice(0, 3), P([[-1.5, -1], [1.5, 1], [1.5, -1], [-1.5, 1]], true)], two, { tagPos: TAG(0, -4) }),
  // 電源・保護
  def('nfb2', 'ブレーカ 2P', '電源・保護', 'solo', 'NFB', [...poles(2, nfbPole), linkDash(2)], polePins(2), { tagPos: TAG(0, -3.5) }),
  def('nfb3', 'ブレーカ 3P', '電源・保護', 'solo', 'NFB', [...poles(3, nfbPole), linkDash(3)], polePins(3), { tagPos: TAG(0, -3.5) }),
  def('cp', 'サーキットプロテクタ', '電源・保護', 'solo', 'CP', [...nfbPole(0), R(-0.5, -2.6, 1, 1)], two, { tagPos: TAG(0, -4) }),
  def('fuse', 'ヒューズ', '電源・保護', 'solo', 'F', [L(-5, 0, -2.5, 0), R(-2.5, -1, 5, 2), L(-2.5, 0, 2.5, 0), L(2.5, 0, 5, 0)], two, { tagPos: TAG(0, -3) }),
  def('trans', 'トランス', '電源・保護', 'solo', 'TR', [
    L(-5, 0, -2.5, 0), L(-5, 5, -2.5, 5), A(-2.5, 0.83, 0.83, 270, 90), A(-2.5, 2.5, 0.83, 270, 90), A(-2.5, 4.17, 0.83, 270, 90),
    L(-0.6, -0.5, -0.6, 5.5), L(0.6, -0.5, 0.6, 5.5),
    A(2.5, 0.83, 0.83, 90, 270), A(2.5, 2.5, 0.83, 90, 270), A(2.5, 4.17, 0.83, 90, 270), L(2.5, 0, 5, 0), L(2.5, 5, 5, 5)
  ], [{ name: '1', x: -5, y: 0 }, { name: '2', x: -5, y: 5 }, { name: '3', x: 5, y: 0 }, { name: '4', x: 5, y: 5 }], { tagPos: TAG(0, -3) }),
  def('ground', '接地', '電源・保護', 'solo', '', [L(0, 0, 0, 2.5), L(-2, 2.5, 2, 2.5), L(-1.3, 3.3, 1.3, 3.3), L(-0.6, 4.1, 0.6, 4.1)], [{ name: '1', x: 0, y: 0 }], { tagPos: TAG(2.5, 2, 'start') }),
  // 機器
  def('motor3', 'モーター 3相', '機器', 'solo', 'M', [
    C(0, 0, 4), T(0, 0, '{tag}', 2.5),
    L(-7.5, -2.5, -3, -2.5), L(-7.5, 0, -4, 0), L(-7.5, 2.5, -3, 2.5), L(-7.5, 5, -2.5, 5), L(-2.5, 5, -2.5, 3.2)
  ], [{ name: 'U', x: -7.5, y: -2.5 }, { name: 'V', x: -7.5, y: 0 }, { name: 'W', x: -7.5, y: 2.5 }, { name: 'E', x: -7.5, y: 5 }], { tagPos: TAG(0, -5.5) }),
  def('resistor', '抵抗', '機器', 'solo', 'R', [L(-5, 0, -2.5, 0), R(-2.5, -1, 5, 2), L(2.5, 0, 5, 0)], two, { tagPos: TAG(0, -3) }),
  def('diode', 'ダイオード', '機器', 'solo', 'D', [L(-5, 0, -1.2, 0), P([[-1.2, -1.4], [-1.2, 1.4], [1.2, 0]], true), L(1.2, -1.4, 1.2, 1.4), L(1.2, 0, 5, 0)], two, { tagPos: TAG(0, -3) }),
  def('capacitor', 'コンデンサ', '機器', 'solo', 'C', [L(-5, 0, -0.6, 0), L(-0.6, -2, -0.6, 2), L(0.6, -2, 0.6, 2), L(0.6, 0, 5, 0)], two, { tagPos: TAG(0, -3.5) }),
  def('surge', 'サージ吸収器', '機器', 'solo', 'SK', [L(-5, 0, -1.5, 0), R(-1.5, -0.8, 3, 1.6), L(1.5, 0, 5, 0)], two, { tagPos: TAG(0, -2.5) }),
  // 端子・接続
  def('terminal', '端子台の端子', '端子・接続', 'solo', '', [C(0, 0, 1), C(0, 0, 0.6)], [{ name: '1', x: 0, y: 0 }], { tagPos: TAG(-1.8, 0, 'end') }),
  def('node', '接続点', '端子・接続', 'solo', '', [C(0, 0, 0.8)], [{ name: '1', x: 0, y: 0 }], { tagPos: TAG(0, -2.5) })
];

export const BUILTIN = Object.fromEntries(list.map(d => [d.id, d]));
export const CATEGORIES = ['接点・スイッチ', 'コイル・表示', '電源・保護', '機器', '端子・接続'];

const ceil5 = v => Math.ceil(v / 5) * 5;

// 機器ボックス：四角の左右（上下）に端子。端子の間隔 5mm、端子名は箱の内側
export function makeBoxSymbol({ id, name, left = [], right = [], top = [], bottom = [], w, cat = '機器', prefix = '' }) {
  const n = Math.max(left.length, right.length, 1);
  const longest = Math.max(1, ...left.map(s => s.length), ...right.map(s => s.length));
  const width = Math.max(w || 0, ceil5(longest * 1.6 * 2 + 6), ceil5(Math.max(top.length, bottom.length) * 5 + 5), 10);
  const hw = width / 2;
  const y0 = -2.5, y1 = (n - 1) * 5 + 2.5;
  const shapes = [R(-hw, y0, width, y1 - y0)];
  const pins = [];
  left.forEach((nm, i) => {
    const y = i * 5;
    shapes.push(L(-hw - 2.5, y, -hw, y), T(-hw + 0.8, y, nm, 2, 'start'));
    pins.push({ name: nm, x: -hw - 2.5, y });
  });
  right.forEach((nm, i) => {
    const y = i * 5;
    shapes.push(L(hw, y, hw + 2.5, y), T(hw - 0.8, y, nm, 2, 'end'));
    pins.push({ name: nm, x: hw + 2.5, y });
  });
  const side = (names, yEdge, dir) => names.forEach((nm, i) => {
    const x = -(names.length - 1) * 2.5 + i * 5;
    shapes.push(L(x, yEdge, x, yEdge + dir * 2.5), T(x, yEdge - dir * 1.6, nm, 1.8));
    pins.push({ name: nm, x, y: yEdge + dir * 2.5 });
  });
  side(top, y0, -1);
  side(bottom, y1, 1);
  // 名前は箱の下（端子名と重ならないように）
  shapes.push(T(0, y1 + (bottom.length ? 6.5 : 2.2), name || '', 2.2));
  return {
    id, name: name || id, cat, role: 'solo', prefix, shapes, pins,
    tagPos: { x: 0, y: y0 - (top.length ? 5.5 : 2), anchor: 'middle' }, refPos: { x: 0, y: y0 - 8, anchor: 'middle' },
    version: 1, custom: true, box: { left, right, top, bottom, w: width }
  };
}

export function resolveSymbol(project, id) {
  return (project && project.symbols && project.symbols[id]) || BUILTIN[id] || null;
}

// 図記号を置いた位置へ。文字は回転させず、左右反転では寄せる向きを入れ替える
export function symbolWorld(d, inst) {
  const X = p => xform(inst, p);
  const sub = s => String(s).replaceAll('{tag}', inst.tag || '');
  const flipAnchor = a => (inst.mir ? (a === 'start' ? 'end' : a === 'end' ? 'start' : a) : a);
  const shapes = [];
  for (const s of d.shapes) {
    switch (s.k) {
      case 'line': {
        const [x1, y1] = X([s.x1, s.y1]), [x2, y2] = X([s.x2, s.y2]);
        shapes.push({ k: 'line', x1, y1, x2, y2, dash: !!s.dash });
        break;
      }
      case 'rect':
        shapes.push({ k: 'poly', closed: true, fill: !!s.fill, pts: [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map(X) });
        break;
      case 'circle': {
        const [cx, cy] = X([s.cx, s.cy]);
        shapes.push({ k: 'circle', cx, cy, r: s.r, fill: !!s.fill });
        break;
      }
      case 'arc': {
        const [cx, cy] = X([s.cx, s.cy]);
        let a0 = xformAngle(inst, s.a0), a1 = xformAngle(inst, s.a1);
        if (inst.mir) [a0, a1] = [a1, a0];
        shapes.push({ k: 'arc', cx, cy, r: s.r, a0: rnd(a0), a1: rnd(a1) });
        break;
      }
      case 'poly':
        shapes.push({ k: 'poly', closed: !!s.closed, fill: !!s.fill, pts: s.pts.map(X) });
        break;
      case 'text': {
        const [x, y] = X([s.x, s.y]);
        shapes.push({ k: 'text', x, y, s: sub(s.s), h: s.h, rot: 0, anchor: flipAnchor(s.anchor || 'middle') });
        break;
      }
      default: break;
    }
  }
  const pins = d.pins.map(p => { const [x, y] = X([p.x, p.y]); return { name: p.name, x, y }; });
  return { shapes, pins };
}

// 記号・相手先の文字を出す位置（回転・反転のあとも、部品の上や右に来るよう原点からの相対で置く）
export function labelPos(d, inst, which) {
  const base = which === 'ref' ? d.refPos : d.tagPos;
  const rot = ((inst.rot || 0) % 180 + 180) % 180;
  if (rot === 90) {
    // 縦向きのときは右側へ
    return { x: rnd(inst.x + 4), y: rnd(inst.y + (which === 'ref' ? -3 : 0)), anchor: 'start' };
  }
  const x = inst.mir ? -base.x : base.x;
  const anchor = inst.mir ? (base.anchor === 'start' ? 'end' : base.anchor === 'end' ? 'start' : base.anchor) : base.anchor;
  return { x: rnd(inst.x + x), y: rnd(inst.y + base.y), anchor };
}
