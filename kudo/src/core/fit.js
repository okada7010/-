// 取り合い：既設と、新しい品の候補を、寸法ごとに比べる
import { fmt, isBlank } from './calc.js';

export const MOUNTS = [['foot', '脚取付'], ['flange', 'フランジ取付'], ['hollow', '中空軸（トルクアーム）']];
const F = ['foot'], FL = ['flange'], H = ['hollow'], SOLID = ['foot', 'flange'], ALL = ['foot', 'flange', 'hollow'];
// rule：eq＝同じ値がいる（tol まで許す）、max＝大きいと困る（空きと比べる）、mass＝質量、sel＝同じ種類がいる
// up・down：新しい品が大きい・小さいときの直し方。{d} は差
export const FIT_ITEMS = [
  { k: 'd', label: '出力軸の径', grp: '軸', on: SOLID, rule: 'eq', tol: 0, up: '相手（スプロケット・カップリング・車輪）の穴を広げられるか確かめる。肉厚が足りなければ作り直す', down: '相手を作り直すか、ブッシュを入れる（キーと回り止めも確かめる）' },
  { k: 'd2', label: '中空軸の穴の径', grp: '軸', on: H, rule: 'eq', tol: 0, up: '軸を太いものに作り直す', down: '軸を細く加工するか、作り直す（強度は「チェーン・軸」で確かめる）' },
  { k: 'kb', label: 'キーの幅', grp: '軸', on: ALL, rule: 'eq', tol: 0, up: '相手のキー溝を広げるか、作り直す', down: '相手を作り直すか、段付きキーにする' },
  { k: 'sl', label: '軸の出の長さ', grp: '軸', on: SOLID, rule: 'eq', tol: 1, up: '{d} 長い。相手の位置と、先の物との当たりを確かめる', down: '{d} 短い。相手の固定長さとキーの長さが足りるか確かめる' },
  { k: 'hl', label: '中空軸の長さ', grp: '軸', on: H, rule: 'eq', tol: 1, up: '{d} 長い。軸の長さと抜け止めを直す', down: '{d} 短い。カラーで詰める' },
  { k: 'H', label: '芯高（取付面から軸の中心）', grp: '取付', on: F, rule: 'eq', tol: 0.1, up: '架台を {d} 下げるか、相手側を {d} 上げる', down: 'ライナー・かさ上げの台を {d} 入れる' },
  { k: 'pa', label: '取付穴のピッチ（軸の方向）', grp: '取付', on: F, rule: 'eq', tol: 0.5, up: '取付板を作るか、架台に穴をあけ直す', down: '取付板を作るか、架台に穴をあけ直す' },
  { k: 'pb', label: '取付穴のピッチ（軸と直角）', grp: '取付', on: F, rule: 'eq', tol: 0.5, up: '取付板を作るか、架台に穴をあけ直す', down: '取付板を作るか、架台に穴をあけ直す' },
  { k: 'e', label: '軸の先から取付穴まで', grp: '取付', on: F, rule: 'eq', tol: 1, up: '取付の位置を {d} ずらす', down: '取付の位置を {d} ずらす' },
  { k: 'sp', label: 'いんろうの径', grp: '取付', on: FL, rule: 'eq', tol: 0, up: '相手の穴を広げるか、中間フランジを作る', down: 'リングを入れるか、中間フランジを作る' },
  { k: 'pcd', label: '取付穴の中心円の径（PCD）', grp: '取付', on: FL, rule: 'eq', tol: 0.5, up: '中間フランジを作るか、穴をあけ直す', down: '中間フランジを作るか、穴をあけ直す' },
  { k: 'ta', label: '軸の中心からトルクアームの穴まで', grp: '取付', on: H, rule: 'eq', tol: 1, up: 'トルクアームか受けを {d} 直す', down: 'トルクアームか受けを {d} 直す' },
  { k: 'hd', label: '取付穴の径', grp: '取付', on: ALL, rule: 'eq', tol: 1, up: 'ボルトの呼びを確かめる（座金か、太いボルトに替える）', down: '今のボルトが通らないおそれ。細いボルトで足りるか確かめるか、穴を広げる' },
  { k: 'hn', label: '取付穴の数', grp: '取付', on: ALL, rule: 'eq', tol: 0, up: '架台・相手に穴を足す', down: 'ボルトの強さが足りるか確かめる' },
  { k: 'L', label: '全長', grp: '外形', on: ALL, rule: 'max' }, { k: 'W', label: '全幅', grp: '外形', on: ALL, rule: 'max' }, { k: 'T', label: '全高', grp: '外形', on: ALL, rule: 'max' },
  { k: 'm', label: '質量', grp: '外形', on: ALL, unit: 'kg', rule: 'mass' },
  { k: 'tb', label: '端子箱の向き', grp: '外形', on: ALL, rule: 'sel', opts: ['', '上', '右（軸の側から見て）', '左（軸の側から見て）', '下'] }
];
const unitOf = it => it.unit ?? (it.rule === 'sel' || it.k === 'hn' ? '' : 'mm');
const nameOf = m => MOUNTS.find(x => x[0] === m)?.[1] || '';
export const itemsFor = mount => FIT_ITEMS.filter(it => it.on.includes(mount)).map(it => ({ ...it, unit: unitOf(it) }));
export const newCand = name => ({ name, mount: 'foot', v: {} });
export const candName = (cand, i) => String(cand.name || '').trim() || `候補${i + 1}`;

const bad = v => !(Number.isFinite(Number(v)) && Number(v) > 0);
const round = v => Math.round(v * 1000) / 1000;

export function fitItem(it, old, now, room, cname) {
  const row = { id: `c.${it.k}`, group: it.grp, name: it.label, unit: it.unit, value: now, limit: old, need: [], err: [], note: '', st: 'ok', formula: '', sub: '' };
  if (isBlank(old)) row.need.push({ label: `既設：${it.label}`, who: 'field' });
  if (isBlank(now)) row.need.push({ label: `${cname}：${it.label}`, who: 'maker' });
  if (it.rule !== 'sel') for (const [v, n] of [[old, '既設'], [now, cname]]) if (!isBlank(v) && bad(v)) row.err.push(`${n}：0 より大きい数を入れてください`);
  if (row.err.length) return { ...row, st: 'err' };
  if (row.need.length) return { ...row, st: 'none' };
  if (it.rule === 'sel') return old === now ? row : { ...row, st: 'warn', note: '配線の取り出しと、端子箱が当たらないかを確かめる（向きを変えられる品もある）' };
  const df = round(now - old), abs = fmt(Math.abs(df), it.unit);
  if (it.rule === 'mass') return now > old * 1.1 ? { ...row, st: 'warn', note: `${abs} 重い。架台・取付ボルトの強さと、吊り方を確かめる` } : row;
  if (it.rule === 'eq') return Math.abs(df) <= it.tol ? { ...row, note: df ? `差 ${abs}（許す差 ${it.tol} mm）` : '' } : { ...row, st: 'ng', note: (df > 0 ? it.up : it.down).replaceAll('{d}', abs) };
  if (df <= 0) return row;
  if (isBlank(room)) return { ...row, st: 'none', need: [{ label: `${it.label}の方向の空き`, who: 'field' }], note: `${abs} 大きい。まわりの空きを測る` };
  if (!Number.isFinite(+room) || +room < 0) return { ...row, st: 'err', err: [`${it.label}の方向の空き：0 以上の数を入れてください`] };
  return df <= +room ? { ...row, note: `${abs} 大きいが、空き ${fmt(+room, 'mm')} に入る` } : { ...row, st: 'ng', note: `${abs} 大きく、空き ${fmt(+room, 'mm')} に入らない。まわりの物を動かすか、別の品にする` };
}

export function fitChecks(c) {
  return c.cands.map((cand, i) => {
    const cname = candName(cand, i), same = cand.mount === c.mount;
    // 取付方式は、違うときだけ判定に出す（はじめの値どうしが同じなだけで、OK と数えないため）
    const mount = { id: 'c.mount', group: '取付', name: '取付方式', unit: '', value: nameOf(cand.mount), limit: nameOf(c.mount), need: [], err: [], formula: '', sub: '', st: 'ng', note: '取付方式が違う。取付部を設計し直す（軸・取付の寸法は比べていません）' };
    const items = itemsFor(c.mount).filter(it => same || it.grp === '外形');
    return { name: cname, mount: mount.value, rows: [...(same ? [] : [mount]), ...items.map(it => fitItem(it, c.old[it.k], cand.v[it.k], c.room[it.k], cname))].map(r => ({ ...r, id: `${r.id}.${i}` })) };
  });
}
