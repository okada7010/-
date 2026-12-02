// サンプルの図面一式（一般的な名前。見本PDFの客先名・工番は使わない）
import { newProject, addSheet, addItem } from './model.js';
import { makeBoxSymbol } from './symbols.js';
import { ladderLineY } from './frame.js';

export function buildSample() {
  const p = newProject();
  Object.assign(p.info, {
    name: 'サンプル_昇降インバータ更新', customer: 'サンプル工業', jobNo: 'S-0001', model: 'サンプル', dwgPrefix: 'SMP',
    author: '作成者', date: '2026-12-02'
  });
  const sym = (s, id, x, y, tag, extra = {}) => addItem(p, s, { t: 'sym', sym: id, x, y, rot: 0, mir: false, tag, part: null, attrs: {}, color: 'k', ...extra });
  const wire = (s, pts, extra = {}) => addItem(p, s, { t: 'wire', pts, no: '', size: '', style: 'solid', color: 'k', showNo: false, ...extra });
  const conn = (s, x, y, signal, rot = 0) => addItem(p, s, { t: 'conn', x, y, rot, signal, color: 'k' });
  const text = (s, x, y, t, h = 3, extra = {}) => addItem(p, s, { t: 'text', x, y, text: t, h, rot: 0, color: 'k', box: false, ...extra });

  // 独自の機器ボックス（図面に同梱）
  const boxes = [
    makeBoxSymbol({ id: 'smp_reactor', name: '入力リアクトル', prefix: 'PFL', left: ['U', 'V', 'W'], right: ['X', 'Y', 'Z'] }),
    makeBoxSymbol({ id: 'smp_inv', name: 'インバータ', prefix: 'INV', left: ['R', 'S', 'T'], right: ['U', 'V', 'W'], bottom: ['PA', 'PB'] }),
    makeBoxSymbol({ id: 'smp_bu', name: '回生ユニット', prefix: 'BU', top: ['PA', 'PB'] }),
    makeBoxSymbol({ id: 'smp_psu', name: '電源ユニット DC24V', prefix: 'PW', left: ['L', 'N'], right: ['+V', '-V'] })
  ];
  for (const b of boxes) p.symbols[b.id] = b;

  // 1. 表紙・目次
  addSheet(p, { frame: 'cover', title: '表紙・目次' });

  // 2. 電源回路（ゾーン枠）
  const s2 = addSheet(p, { frame: 'zone', title: '電源回路' });
  text(s2, 22, 30, '3φ AC200V 50Hz', 3);
  [['R0', 50], ['S0', 55], ['T0', 60]].forEach(([t, y]) => sym(s2, 'terminal', 30, y, t));
  sym(s2, 'nfb3', 60, 50, 'ELB1', { attrs: { 型式: '225AF/125AT（100mA）' } });
  for (const y of [50, 55, 60]) wire(s2, [[30, y], [55, y]]);
  sym(s2, 'nfb3', 120, 50, 'NFB1', { attrs: { 型式: '100AF/75AT' } });
  for (const y of [50, 55, 60]) wire(s2, [[65, y], [115, y]], y === 50 ? { size: '38□' } : {});
  [['R1', 50], ['S1', 55], ['T1', 60]].forEach(([sig, y]) => { wire(s2, [[125, y], [200, y]]); conn(s2, 200, y, sig); });
  text(s2, 140, 43, '昇降モータ動力', 3);
  sym(s2, 'nfb2', 120, 90, 'NFB2', { attrs: { 型式: '30AF/10AT' } });
  wire(s2, [[90, 50], [90, 90], [115, 90]]);
  wire(s2, [[100, 55], [100, 95], [115, 95]]);
  [['R2', 90], ['S2', 95]].forEach(([sig, y]) => { wire(s2, [[125, y], [200, y]]); conn(s2, 200, y, sig); });
  text(s2, 140, 83, '制御電源', 3);
  // 制御電源（DC24V）：NFB3 → トランス → 電源ユニット
  sym(s2, 'nfb2', 120, 130, 'NFB3', { attrs: { 型式: '30AF/5AT' } });
  wire(s2, [[110, 90], [110, 130], [115, 130]]);
  wire(s2, [[105, 95], [105, 135], [115, 135]]);
  sym(s2, 'trans', 160, 130, 'TR1', { attrs: { 型式: '200V/100V 300VA' } });
  wire(s2, [[125, 130], [155, 130]]);
  wire(s2, [[125, 135], [155, 135]]);
  sym(s2, 'smp_psu', 195, 130, 'PW1');
  wire(s2, [[165, 130], [185, 130]]);
  wire(s2, [[165, 135], [185, 135]]);
  sym(s2, 'terminal', 230, 130, '');
  sym(s2, 'terminal', 230, 135, '');
  wire(s2, [[205, 130], [230, 130]]);
  wire(s2, [[205, 135], [230, 135]]);
  text(s2, 233, 130, 'DC24', 2.5);
  text(s2, 233, 135, 'DC0', 2.5);
  text(s2, 140, 115, '制御電源（DC24V）', 3);

  // 3. 昇降モータ回路（ゾーン枠）
  const s3 = addSheet(p, { frame: 'zone', title: '昇降モータ回路' });
  [['R1', 60], ['S1', 65], ['T1', 70]].forEach(([sig, y]) => conn(s3, 40, y, sig, 180));
  sym(s3, 'smp_reactor', 80, 60, 'PFL1', { attrs: { 型式: 'UZBA-B' } });
  for (const y of [60, 65, 70]) wire(s3, [[40, y], [72.5, y]]);
  sym(s3, 'smp_inv', 140, 60, 'INV1', { color: 'r', attrs: { 型式: 'CIMR-サンプル', メーカー: 'サンプル電機' } });
  for (const y of [60, 65, 70]) wire(s3, [[87.5, y], [130, y]], y === 60 ? { size: '22□' } : {});
  sym(s3, 'mc_main3', 190, 60, 'MC1');
  for (const y of [60, 65, 70]) wire(s3, [[150, y], [185, y]], { no: { 60: 'U1', 65: 'V1', 70: 'W1' }[y], showNo: true });
  sym(s3, 'motor3', 240, 62.5, 'M1');
  wire(s3, [[195, 60], [232.5, 60]]);
  wire(s3, [[195, 65], [210, 65], [210, 62.5], [232.5, 62.5]]);
  wire(s3, [[195, 70], [215, 70], [215, 65], [232.5, 65]]);
  wire(s3, [[232.5, 67.5], [225, 67.5], [225, 80]]);
  sym(s3, 'ground', 225, 80, '');
  text(s3, 250, 58, '昇降モータ 15kW', 3);
  sym(s3, 'smp_bu', 140, 100, 'BU1', { attrs: { 型式: 'LKEB-サンプル' } });
  wire(s3, [[137.5, 75], [137.5, 95]], { style: 'twist' });
  wire(s3, [[142.5, 75], [142.5, 95]]);
  addItem(p, s3, { t: 'rev', x: 140, y: 45, no: '1' });
  text(s3, 150, 45, 'インバータを更新', 2.5, { color: 'b', box: true });
  s3.revisions.push({ no: '1', text: 'インバータ更新', date: '2026-12-02', drawn: '作成者', checked: '', approved: '' });

  // 4. 制御回路（ラダー枠）
  const s4 = addSheet(p, { frame: 'ladder', title: '制御回路' });
  s4.buses = ['R2', 'S2', '', ''];
  const L = 32.5, R = 172.5, y = ladderLineY;
  // 01：停止・起動・自己保持 → CR1
  sym(s4, 'pb_b', 50, y(1), 'PB1');
  sym(s4, 'pb_a', 70, y(1), 'PB2');
  sym(s4, 'coil', 150, y(1), 'CR1', { attrs: { 型式: 'MY2N' } });
  wire(s4, [[L, y(1)], [45, y(1)]]);
  wire(s4, [[55, y(1)], [65, y(1)]]);
  wire(s4, [[75, y(1)], [145, y(1)]]);
  wire(s4, [[155, y(1)], [R, y(1)]]);
  sym(s4, 'relay_a', 70, y(2), 'CR1');
  wire(s4, [[60, y(1)], [60, y(2)], [65, y(2)]]);
  wire(s4, [[75, y(2)], [80, y(2)], [80, y(1)]]);
  text(s4, 176, y(1) - 6, '運転', 2.5);
  // 04：CR1 → MC1
  sym(s4, 'relay_a', 60, y(4), 'CR1');
  sym(s4, 'mc_coil', 150, y(4), 'MC1', { attrs: { 型式: 'SC-サンプル' } });
  wire(s4, [[L, y(4)], [55, y(4)]]);
  wire(s4, [[65, y(4)], [145, y(4)]]);
  wire(s4, [[155, y(4)], [R, y(4)]]);
  text(s4, 176, y(4) - 6, '昇降INV 主回路', 2.5);
  // 05：CR1 → 運転表示
  sym(s4, 'relay_a', 60, y(5), 'CR1');
  sym(s4, 'lamp', 150, y(5), 'PL1');
  wire(s4, [[L, y(5)], [55, y(5)]]);
  wire(s4, [[65, y(5)], [145, y(5)]]);
  wire(s4, [[155, y(5)], [R, y(5)]]);
  text(s4, 176, y(5) - 6, '運転表示', 2.5);
  // 07：CR1 b → ブザー
  sym(s4, 'relay_b', 60, y(7), 'CR1');
  sym(s4, 'buzzer', 150, y(7), 'BZ1');
  wire(s4, [[L, y(7)], [55, y(7)]]);
  wire(s4, [[65, y(7)], [145, y(7)]]);
  wire(s4, [[155, y(7)], [R, y(7)]]);
  text(s4, 176, y(7) - 6, '停止中ブザー', 2.5);
  // 09〜11：上昇端の検出 → CR2 → CR3 → ブレーキ開放
  sym(s4, 'ls_a', 60, y(10), 'LS1');
  sym(s4, 'coil', 150, y(10), 'CR2', { attrs: { 型式: 'MY2N' } });
  wire(s4, [[L, y(10)], [55, y(10)]]);
  wire(s4, [[65, y(10)], [145, y(10)]]);
  wire(s4, [[155, y(10)], [R, y(10)]]);
  text(s4, 176, y(10) - 6, '上昇端', 2.5);
  sym(s4, 'relay_a', 60, y(11), 'CR2');
  sym(s4, 'coil', 150, y(11), 'CR3', { attrs: { 型式: 'MY2N' } });
  wire(s4, [[L, y(11)], [55, y(11)]]);
  wire(s4, [[65, y(11)], [145, y(11)]]);
  wire(s4, [[155, y(11)], [R, y(11)]]);
  text(s4, 176, y(11) - 6, '昇降動作可', 2.5);
  sym(s4, 'relay_a', 60, y(9), 'CR3');
  sym(s4, 'brake', 150, y(9), 'BR1');
  wire(s4, [[L, y(9)], [55, y(9)]]);
  wire(s4, [[65, y(9)], [145, y(9)]]);
  wire(s4, [[155, y(9)], [R, y(9)]]);
  text(s4, 176, y(9) - 6, '昇降ブレーキ開放', 2.5);
  return p;
}
