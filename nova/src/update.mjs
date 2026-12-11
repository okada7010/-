// NOVA を新しい版に入れ替える（UPDATE.bat から呼ぶ）。
// 置き場所（updateDir）にある NOVA.zip（無ければ NOVA_Ver*.zip の一番新しいもの）を展開し、
// 中身が変わったファイルだけを書き換える。書き換える前のファイルは _backup に残す。
// 利用者のファイル（config.local.json・words.txt）は書き換えない。消すファイルは無い。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

// 利用者が書き換えるファイル。新しい版に入っていても、今のものを残す
export const KEEP = new Set(['config.local.json', 'words.txt', 'word-counts.json', 'nova-state.json', 'voice-profile.json']);
const SKIP_DIRS = new Set(['_backup', 'node_modules', '.git', '__pycache__']);

// "NOVA_Ver2_3.zip" → [2, 3]。合わなければ null
export function zipVersion(name) {
  const m = /^NOVA_Ver(\d+(?:_\d+)*)\.zip$/i.exec(name);
  return m ? m[1].split('_').map(Number) : null;
}

// "2.3.0" → [2, 3, 0]
export function parseVersion(v) {
  return String(v ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
}

export function compareVersion(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

// 置き場所の中で使う zip の名前。NOVA.zip が先、無ければ一番新しい NOVA_Ver*.zip
export function findLatestZip(names) {
  const fixed = names.find((n) => n.toLowerCase() === 'nova.zip');
  if (fixed) return fixed;
  let best = null;
  for (const n of names) {
    const v = zipVersion(n);
    if (v && (!best || compareVersion(v, best.v) > 0)) best = { name: n, v };
  }
  return best?.name ?? null;
}

// 置き場所：config.local.json の updateDir、無ければ defaults.local.json の updateDir
export function readUpdateDir(appDir) {
  for (const f of ['config.local.json', 'defaults.local.json']) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(appDir, f), 'utf8').replace(/^\uFEFF/, ''));
      if (j && typeof j.updateDir === 'string' && j.updateDir) return j.updateDir;
    } catch { /* 無ければ次へ */ }
  }
  return '';
}

// 更新履歴.md から、今の版より新しい分（"## 2.4.0（…）" の節）を取り出す
export function newerHistory(text, current) {
  const out = [];
  let take = false;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^##\s+(\d+(?:\.\d+)*)/.exec(line);
    if (m) take = compareVersion(parseVersion(m[1]), parseVersion(current)) > 0;
    else if (/^#\s/.test(line)) take = false;
    if (take) out.push(line);
  }
  return out.join('\n').trim();
}

// 更新履歴.md の一番上の版（"## 2.9.0（…）"）。無ければ null
export function latestInHistory(text) {
  const m = /^##\s+(\d+(?:\.\d+)*)/m.exec(String(text ?? ''));
  return m ? m[1] : null;
}

// 置き場所の 更新履歴.md を見て、今より新しい版があるかを調べる（NOVA の起動中に使う。zip は開かない）
// 戻り値：{ current, latest, notes } か null（新しい版が無い・置き場所が無い）
export function checkUpdate({ appDir, updateDir = readUpdateDir(appDir) }) {
  if (!updateDir) return null;
  let text;
  try { text = fs.readFileSync(path.join(updateDir, '更新履歴.md'), 'utf8'); } catch { return null; }
  const latest = latestInHistory(text);
  const current = readVersion(appDir);
  if (!latest || compareVersion(parseVersion(latest), parseVersion(current)) <= 0) return null;
  return { current, latest, notes: newerHistory(text, current).slice(0, 4000) };
}

// NOVA が動いているか（ポートに繋がるか）
export function isRunning(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(800, () => done(false));
  });
}

function readPort(appDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(appDir, 'config.local.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (Number.isInteger(j?.port)) return j.port;
  } catch { /* 既定 */ }
  return 8765;
}

function readVersion(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version ?? '0'; }
  catch { return '0'; }
}

// 展開した中から、package.json のあるフォルダ（NOVA/）を探す
export function findAppRoot(dir) {
  if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'package.json'))) return path.join(dir, e.name);
  }
  return null;
}

function listFiles(root, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? path.join(rel, e.name) : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) out.push(...listFiles(root, r)); }
    else if (e.isFile()) out.push(r);
  }
  return out;
}

// 新しい版（srcRoot）と今の版（appDir）を比べ、書き換えるファイルを決める
export function planCopy(srcRoot, appDir) {
  const plan = { add: [], change: [], kept: [] };
  for (const r of listFiles(srcRoot)) {
    const dst = path.join(appDir, r);
    if (!fs.existsSync(dst)) { plan.add.push(r); continue; }
    if (KEEP.has(r)) { plan.kept.push(r); continue; }
    if (!fs.readFileSync(path.join(srcRoot, r)).equals(fs.readFileSync(dst))) plan.change.push(r);
  }
  return plan;
}

// 書き換える前のファイルを _backup\Ver<今の版>_<日時> へ写してから、新しいものを書く
export function applyCopy(srcRoot, appDir, plan, { backupName }) {
  const backupDir = path.join(appDir, '_backup', backupName);
  for (const r of plan.change) {
    fs.mkdirSync(path.dirname(path.join(backupDir, r)), { recursive: true });
    fs.copyFileSync(path.join(appDir, r), path.join(backupDir, r));
  }
  for (const r of [...plan.add, ...plan.change]) {
    fs.mkdirSync(path.dirname(path.join(appDir, r)), { recursive: true });
    fs.copyFileSync(path.join(srcRoot, r), path.join(appDir, r));
  }
  return plan.change.length ? backupDir : null;
}

// zip を展開する。Windows は PowerShell の Expand-Archive（日本語の道でも動く）、ほかは unzip
export function defaultExtract(zip, dest) {
  const r = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Expand-Archive -LiteralPath $env:NOVA_ZIP -DestinationPath $env:NOVA_DEST -Force'],
    { env: { ...process.env, NOVA_ZIP: zip, NOVA_DEST: dest }, stdio: 'inherit' })
    : spawnSync('unzip', ['-q', '-o', zip, '-d', dest], { stdio: 'inherit' });
  if (r.error || r.status !== 0) throw new Error('zip を展開できませんでした');
}

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// 戻り値：0＝入れ替えた／2＝もう最新／1＝できなかった／3＝NOVA が動いている
// waitMs：NOVA の画面の「入れ替える」から呼ばれたとき、NOVA が閉じるのをこの時間まで待つ
export async function runUpdate({ appDir, updateDir = readUpdateDir(appDir), extract = defaultExtract, log = console.log, now = new Date(), running = () => isRunning(readPort(appDir)), waitMs = 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let t = 0; t < waitMs && await running(); t += 500) await sleep(500);
  if (await running()) { log('NOVA が動いています。NOVA の黒い窓を閉じてから、もう一度 UPDATE.bat を押してください。'); return 3; }
  if (!updateDir) { log('新しい版の置き場所（updateDir）が決まっていません。config.local.json に "updateDir" を書いてください。'); return 1; }
  if (!fs.existsSync(updateDir)) { log(`置き場所が見つかりません：${updateDir}`); return 1; }
  const latest = findLatestZip(fs.readdirSync(updateDir));
  if (!latest) { log(`置き場所に NOVA_Ver*.zip がありません：${updateDir}`); return 1; }

  const current = readVersion(appDir);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-update-'));
  try {
    // Drive の同期中のファイルを直接開かないよう、いったん写してから展開する
    const zipCopy = path.join(tmp, 'nova.zip');
    fs.copyFileSync(path.join(updateDir, latest), zipCopy);
    const out = path.join(tmp, 'x');
    fs.mkdirSync(out);
    extract(zipCopy, out);
    const srcRoot = findAppRoot(out);
    if (!srcRoot) { log(`${latest} の中に NOVA が見つかりません`); return 1; }
    const next = readVersion(srcRoot);
    if (compareVersion(parseVersion(next), parseVersion(current)) <= 0) {
      log(`今の NOVA（${current}）が最新です。（置き場所の一番新しい版：${latest}）`);
      return 2;
    }
    const plan = planCopy(srcRoot, appDir);
    const backup = applyCopy(srcRoot, appDir, plan, { backupName: `Ver${current}_${stamp(now)}` });
    log(`NOVA を ${current} から ${next} に入れ替えました（${latest}）。`);
    log(`  書き換え ${plan.change.length} 件・追加 ${plan.add.length} 件・そのまま残したもの ${plan.kept.join('、') || 'なし'}`);
    if (backup) log(`  書き換える前のファイル：${backup}`);
    try {
      const h = newerHistory(fs.readFileSync(path.join(srcRoot, '更新履歴.md'), 'utf8'), current);
      if (h) log(`\n${h}\n`);
    } catch { /* 更新履歴が無い版 */ }
    return 0;
  } catch (e) {
    log(`入れ替えに失敗しました：${e.message}`);
    return 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const waitMs = process.argv.includes('--wait') ? 20000 : 0;
  if (waitMs) console.log('NOVA が閉じるのを待っています…');
  process.exitCode = await runUpdate({ appDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), waitMs });
}
