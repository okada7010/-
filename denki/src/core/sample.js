// サンプルの図面一式（一般的な名前。見本PDFの客先名・工番は使わない）
import { newProject, addSheet, addItem } from './model.js';
import { makeBoxSymbol } from './symbols.js';
import { ladderLineY } from './frame.js';
import { newAptProject } from './pages.js';
import { seqRows } from './iocard.js';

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

// サンプル（APT様式）。客先・氏名は架空。
export function buildSampleApt() {
  const p = newAptProject();
  Object.assign(p.info, {
    name: 'クレーン地上盤図面', customer: 'サンプル工業株式会社', dwgNo: 'AE-26SM03-SCC0001', qty: '2',
    author: 'YAMADA', date: '2026-03-01', checker: 'SATO', checkDate: '2026-03-02', approver: 'SUZUKI', approveDate: '2026-03-05'
  });
  const maker = 'サンプル電機';
  const sym = (s, id, x, y, tag, attrs = {}) => addItem(p, s, { t: 'sym', sym: id, x, y, rot: 0, mir: false, tag, part: null, attrs, color: 'k' });
  const wire = (s, pts, extra = {}) => addItem(p, s, { t: 'wire', pts, no: '', size: '', style: 'solid', color: 'k', showNo: false, ...extra });
  const conn = (s, x, y, signal, rot) => addItem(p, s, { t: 'conn', x, y, rot, signal, color: 'k' });
  const text = (s, x, y, t, h = 2.5) => addItem(p, s, { t: 'text', x, y, text: t, h, rot: 0, color: 'k', box: false });
  const psu = makeBoxSymbol({ id: 'smp_psu', name: '電源ユニット DC24V', prefix: 'PS', left: ['L', 'N'], right: ['+V', '-V'] });
  p.symbols[psu.id] = psu;

  p.spec = { mainVolt: [3], ctrlVolt: [5, 10], colorMain: [4], colorCtrlAc: [1], colorCtrlDc: [4], makerSpec: [2], endCap: [2], markTube: [1], wireMain: [2], wireCtrl: [2, 4], shield: [3], twist: [3], twistShield: [2], lugMain: [1], lugCtrl: [2], marker: [1], plate: [1], duct: [1], doorRelay: [2], tbMaker: [3], tbCap: [2], tbCover: [1], sizeCommon: [3], sizeGeneral: [2], sizeMain: [2], sizeEarth: [2] };
  p.specNote = { tbCap: '主回路は容量あわせ' };
  p.bom = [
    { tag: '', name: '【盤外部品】', model: '', maker: '', qty: '', rating: '' },
    { tag: '', name: '端子台', model: 'T-20', maker: 'サンプル技研', qty: '25', rating: '' }
  ];

  // 10 電源系統図
  const s10 = p.sheets[3];
  text(s10, 22, 40, '3φ AC200V 50Hz', 3);
  [['R0', 50], ['S0', 55], ['T0', 60]].forEach(([no, y]) => { sym(s10, 'terminal', 30, y, ''); wire(s10, [[30, y], [55, y]], { no, showNo: true }); });
  sym(s10, 'nfb3', 60, 50, 'ELB1', { 型式: 'NV63-CVF', メーカー: maker, 定格: '3P 60AF/60AT 100mA' });
  for (const y of [50, 55, 60]) { wire(s10, [[65, y], [140, y]]); sym(s10, 'terminal', 140, y, ''); }
  text(s10, 145, 55, 'トロリー電源', 2.5);
  wire(s10, [[90, 50], [90, 90], [115, 90]]);
  wire(s10, [[100, 55], [100, 95], [115, 95]]);
  sym(s10, 'nfb2', 120, 90, 'ELB2', { 型式: 'NV32-CVF', メーカー: maker, 定格: '2P 30AF/10AT 30mA' });
  wire(s10, [[125, 90], [185, 90]], { no: 'R1', showNo: true });
  wire(s10, [[125, 95], [185, 95]], { no: 'S1', showNo: true });
  sym(s10, 'smp_psu', 195, 90, 'PS1', { 型式: 'S8VS-12024', メーカー: maker, 定格: 'DC24V 120W 5A' });
  wire(s10, [[205, 90], [260, 90]], { no: 'P24', showNo: true });
  wire(s10, [[205, 95], [260, 95]], { no: 'N24', showNo: true });
  conn(s10, 260, 90, 'P24', 0);
  conn(s10, 260, 95, 'N24', 0);
  text(s10, 215, 82, '制御電源 DC24V', 2.5);

  // 20 PLC配置
  const s20 = addSheet(p, { frame: 'apt', title: 'PLC配置', code: '20' }, 4);
  text(s20, 60, 42, 'PLC1　ユニットの並び', 3);
  addItem(p, s20, {
    t: 'table', x: 60, y: 50, cols: [24, 30, 34, 30, 30], rowH: 8, h: 2.8, color: 'k',
    cells: [['スロット', '―', '0', '1', '2'], ['アドレス', '―', '00～1F', '40～4F', '50～5F'], ['ユニット', 'PU', 'CPU', 'I/O1', 'I/O2'], ['型式', 'R61P', 'R04ENCPU', 'RX40C7', 'RY40NT5P'], ['点数', '', '', '16点', '16点']]
  });

  // 21 入力回路1
  const s21 = addSheet(p, { frame: 'apt', title: '入力回路1（X040～X04F）', code: '21' }, 5);
  const inRows = seqRows({ start: 'X40', count: 16, extra: ['COM'] });
  ['【負】非常停止', '起動PB', '停止PB'].forEach((c, i) => { inRows[i].comment = c; });
  for (let i = 3; i < 16; i++) inRows[i].comment = 'アキ';
  addItem(p, s21, { t: 'iocard', x: 150, y: 45, dir: 'in', model: 'RX40C7', volt: 'DC24V', slot: '1', rows: inRows, color: 'k' });
  conn(s21, 30, 25, 'P24', 270); wire(s21, [[30, 25], [30, 250]]); conn(s21, 30, 250, 'P24', 90);
  conn(s21, 40, 25, 'N24', 270); wire(s21, [[40, 25], [40, 250]]); conn(s21, 40, 250, 'N24', 90);
  [['pb_b', 'ESX40', 'HW1B-V402R', '22Φ 2b'], ['pb_a', 'PBX41', 'ALFW22211DG', '22Φ 緑'], ['pb_a', 'PBX42', 'ALFW22211DR', '22Φ 赤']].forEach(([id, tag, model, rating], i) => {
    const y = 45 + 10 * i;
    sym(s21, id, 90, y, tag, { 型式: model, メーカー: maker, 定格: rating });
    wire(s21, [[30, y], [85, y]]);
    wire(s21, [[95, y], [150, y]]);
  });
  wire(s21, [[40, 205], [150, 205]]);

  // 22 出力回路1
  const s22 = addSheet(p, { frame: 'apt', title: '出力回路1（Y050～Y05F）', code: '22' }, 6);
  const outRows = seqRows({ start: 'Y50', count: 16, extra: ['DC24V', 'COM'] });
  ['運転表示灯', '異常表示灯', 'ブザー'].forEach((c, i) => { outRows[i].comment = c; });
  for (let i = 3; i < 15; i++) outRows[i].comment = 'アキ';
  outRows[15].comment = 'レーザー距離計電源ON';
  addItem(p, s22, { t: 'iocard', x: 160, y: 45, dir: 'out', model: 'RY40NT5P', volt: 'DC24V', slot: '2', rows: outRows, color: 'k' });
  conn(s22, 290, 25, 'P24', 270); wire(s22, [[290, 25], [290, 250]]);
  conn(s22, 300, 25, 'N24', 270); wire(s22, [[300, 25], [300, 250]]);
  [['lamp', 'PL50', 'APW226DG', 'DC24V 緑'], ['lamp', 'PL51', 'APW226DR', 'DC24V 赤'], ['buzzer', 'BZ52', 'BZ-24', 'DC24V']].forEach(([id, tag, model, rating], i) => {
    const y = 45 + 10 * i;
    sym(s22, id, 200, y, tag, { 型式: model, メーカー: maker, 定格: rating });
    wire(s22, [[160, y], [195, y]]);
    wire(s22, [[205, y], [300, y]]);
  });
  sym(s22, 'coil', 200, 195, 'RY5F', { 型式: 'G2R-2-SND', メーカー: maker, 定格: 'コイル DC24V' });
  wire(s22, [[160, 195], [195, 195]]);
  wire(s22, [[205, 195], [300, 195]]);
  wire(s22, [[160, 205], [290, 205]]);
  wire(s22, [[160, 215], [300, 215]]);
  sym(s22, 'relay_a', 340, 100, 'RY5F');
  wire(s22, [[290, 100], [335, 100]]);
  wire(s22, [[345, 100], [380, 100]], { no: 'L+', showNo: true });
  sym(s22, 'terminal', 380, 100, '');
  text(s22, 345, 108, 'レーザー距離計電源', 2.5);
  return p;
}
