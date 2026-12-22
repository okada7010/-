// NOVA を起動する。
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { firstSetup } from './setup.mjs';
import { isInside } from './classify.mjs';
import { spawn } from 'node:child_process';
import { HOOK_PATH } from './brain.mjs';
import { createApp } from './server.mjs';
import os from 'node:os';
import { loadClaudeRules } from './userRules.mjs';
import { resolveModel } from './modelPick.mjs';
import { createUsageWatcher } from './usage.mjs';
import { createWhisper } from './whisper.mjs';
import { checkUpdate } from './update.mjs';
import { createStateStore } from './state.mjs';
import { whoIsOnPort, askToQuit } from './already.mjs';
import net from 'node:net';
import { createClaudeBrain } from './brain.mjs';
import { createFakeBrain } from './fakeBrain.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fake = process.env.NOVA_FAKE === '1';
// 設定ファイルが無ければ、仕事用のフォルダを聞いて作る
if (!fake && !fs.existsSync(path.join(root, 'config.local.json'))) {
  if (await firstSetup({ root }) === null) { console.error('仕事用のフォルダが決まらなかったので、終了します。'); process.exit(1); }
}
// PC の起動直後は、Googleドライブなどのフォルダがまだ見えないことがある。見えるまで少し待つ。
let config;
for (let waited = 0; ; waited += 3) {
  try { config = loadConfig(root); break; } catch (e) {
    if (!/workDir のフォルダが見つかりません/.test(e.message) || waited >= 120) { console.error(e.message); process.exit(1); }
    if (waited === 0) console.log('仕事用のフォルダが、まだ見えません。見えるまで待ちます（最長 2 分）…');
    await new Promise((r) => setTimeout(r, 3000));
  }
}

// よく使う言葉を書くファイル。無ければ、書き方の見本を作っておく
const wordsPath = path.join(root, 'words.txt');
// 配られた自分用の言葉（my-words.txt。更新で入れ替わる）と、自分で書き足す言葉（words.txt。更新でも残す）
const personalWords = [path.join(root, 'my-words.txt'), wordsPath];
if (!fs.existsSync(wordsPath)) {
  try { fs.writeFileSync(wordsPath, '# NOVA が聞き違えやすい言葉を、1 行に 1 つ書きます（設備の名前、客先の名前、社内の言い方など）。\r\n# 書き足したら、次に話しかけたときから効きます。# で始まる行は読みません。\r\n'); } catch { /* 作れなくても動く */ }
}
const token = crypto.randomBytes(24).toString('hex');
const hookToken = crypto.randomBytes(24).toString('hex');
if (!fake && isInside(config.workDir, [root], root)) {
  console.error('作業フォルダ（workDir）が決まっていないか、NOVA のフォルダの中になっています。');
  console.error('NOVA のフォルダの config.local.json を消して、起動し直してください。仕事用のフォルダを聞き直します。');
  process.exit(1);
}
const brain = fake
  ? createFakeBrain()
  : createClaudeBrain({ command: config.claudeCommand, cwd: config.workDir, extraDirs: config.extraDirs, port: config.port, token: hookToken, wordsFile: path.join(root, 'words.txt'), wordsFiles: personalWords, aboutFile: path.join(root, 'about-me.txt'), model: (text) => resolveModel(config.model, text), effort: () => config.effort, keepAlive: config.keepClaudeRunning, weatherArea: () => config.weatherArea, taskNotes: () => config.taskNotes });
// 画面で決めた設定（会話の記録の保存先・確認の多さ）を、config.local.json に書き足す（ほかの設定はそのまま）
// Google ドライブ同期中と衝突してファイルが壊れないよう、一時ファイルに書いてから差し替える
function saveSetting(key, value) {
  const file = path.join(root, 'config.local.json');
  let cur = {};
  if (fs.existsSync(file)) cur = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  cur[key] = value;
  const tmp = path.join(root, `.config.local.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(cur, null, 2));
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* 無視 */ }
    throw e;
  }
}
// PC の中の聞き取り（Whisper）。使う設定のときだけ起動する（画面から切り替えたときも起動する）
const whisper = createWhisper({ python: config.pythonCommand, port: config.whisperPort, model: config.whisperModel, wordsFile: wordsPath, wordsFiles: [wordsPath, personalWords[0]], voiceFile: path.join(root, 'voice-profile.json'), voiceThreshold: config.voiceThreshold, log: (m) => console.log(`[Whisper] ${m}`) });
// 使用量：数分おきに /usage を読む（偽の頭脳のときは読まない）
const usage = fake ? null : createUsageWatcher({ command: config.claudeCommand, cwd: config.workDir, intervalMs: config.usageIntervalSec * 1000, onUpdate: (u) => app.setUsage(u) });
// 画面の「入れ替える」：UPDATE.bat を別の窓で起こす（NOVA が閉じるのを待ってから入れ替え、新しい NOVA を開く）
function startUpdate() {
  const line = `"start "NOVA update" /d "${root}" "${path.join(root, 'UPDATE.bat')}" --wait"`;
  const p = spawn('cmd.exe', ['/d', '/s', '/c', line], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  p.on('error', () => {});
  p.unref();
  // 返事が画面に届いてから閉じる。10 は「入れ替えのために閉じた」（NOVA.bat が止まらずに閉じる）
  setTimeout(() => { whisper.stop(); app.close(); brain.cleanup?.(); process.exit(10); }, 800);
  return true;
}
// Claude Code のログインが切れたとき、ログインの窓を開く（Windows だけ）。窓の中で claude auth login が動く
function startLogin() {
  const cmd = String(config.claudeCommand || 'claude').replace(/"/g, '');
  const line = `"start "Claude Code login" cmd /k ""${cmd}" auth login""`;
  const p = spawn('cmd.exe', ['/d', '/s', '/c', line], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  p.on('error', () => {});
  p.unref();
  return true;
}
const stateStore = fake ? null : createStateStore(path.join(root, 'nova-state.json'));
const version = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version ?? ''; } catch { return ''; } })();
// 新しく開いた NOVA から「閉じて」と頼まれたとき。11 は NOVA.bat が止まらずに閉じる
const quitForNewer = () => { console.log('新しく開いた NOVA に代わります。この窓は閉じます。'); whisper.stop(); app.close(); brain.cleanup?.(); setTimeout(() => process.exit(11), 100); };
const app = createApp({ version, onQuit: quitForNewer, stateStore, startUpdate: process.platform === 'win32' && !fake ? startUpdate : null, startLogin: process.platform === 'win32' && !fake ? startLogin : null, usage, whisper, wordsFile: wordsPath, countsFile: path.join(root, 'word-counts.json'), config, brain, token, hookToken, saveSetting: fake ? () => {} : saveSetting,
  // ふだんの Claude Code の許可設定に合わせる（config.local.json の followClaudeSettings を false にすると、NOVA だけの決まりで聞く）
  loadRules: config.followClaudeSettings ? () => loadClaudeRules({ home: os.homedir(), workDir: config.workDir }) : () => undefined });

const openPage = () => { if (process.env.NOVA_OPEN === '1' && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${config.port}/`], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); };
const portFree = () => new Promise((r) => { const t = net.createServer(); t.once('error', () => r(false)); t.listen(config.port, '127.0.0.1', () => t.close(() => r(true))); });
let triedReplace = false;
app.server.on('error', async (e) => {
  if (e.code !== 'EADDRINUSE') {
    console.error(`サーバーを起動できませんでした：${e.message}`);
    return process.exit(1);
  }
  // ポートを使っているのが NOVA なら、開き直しか入れ替えで済ませる
  const who = triedReplace ? { kind: 'other' } : await whoIsOnPort(config.port);
  if (who.kind === 'nova' && who.version === version) {
    console.log('NOVA はもう動いています。その画面を開きます（この窓は閉じます）。');
    openPage();
    return setTimeout(() => process.exit(11), 300);
  }
  if (who.kind === 'nova') {
    console.log(`前の NOVA（${who.version || '版不明'}）が動いています。閉じてもらって、この版（${version}）に代わります…`);
    triedReplace = true;
    if (await askToQuit(config.port, { isFree: portFree })) return listen();
  }
  if (who.kind === 'old-nova') {
    console.error('前の NOVA（古い版）がまだ動いています。前の黒い窓を閉じてから、もう一度 NOVA.bat を開いてください。');
    console.error('黒い窓が見当たらないときは、PC を再起動するか、タスクマネージャーで「Node.js JavaScript Runtime」を終了してください。');
    return process.exit(1);
  }
  console.error(`ポート ${config.port} は、ほかで使われています。NOVA がすでに動いていないか確かめるか、config.local.json の port を変えてください。`);
  process.exit(1);
});
// 起動できたときの処理は 1 回だけ（取り直しで listen を 2 回呼んでも重ならない）
app.server.once('listening', onListening);
const listen = () => app.server.listen(config.port, '127.0.0.1');
listen();
function onListening() {
  console.log('NOVA を起動しました。ブラウザ（Chrome か Edge）で次を開いてください。');
  console.log(`  http://127.0.0.1:${config.port}/`);
  console.log(`作業フォルダ：${config.workDir}`);
  usage?.start();
  // ポートが取れてから（2 つ目の NOVA が重ねて起動しないように）
  if (config.speechEngine === 'whisper') whisper.start();
  app.warm();
  // 新しい版が置き場所に来ていないか、起動のときと 30 分おきに見る
  const lookUpdate = () => { try { app.setUpdate(checkUpdate({ appDir: root })); } catch { /* 見られなくても動く */ } };
  lookUpdate();
  setInterval(lookUpdate, 30 * 60 * 1000).unref();
  console.log(config.speechEngine === 'whisper' ? `聞き取り：Whisper（${config.whisperModel}）。初めての起動では、モデルのダウンロードに時間がかかります` : '聞き取り：ブラウザ');
  console.log(config.logDir ? `会話の記録：${config.logDir}` : '会話の記録：保存しない（画面の「設定」で保存先を決められます）');
  if (fake) console.log('※ 試験用の頭脳で動いています（Claude Code は呼びません）');
  console.log('止めるときは、この窓で Ctrl+C を押してください。');
  selfTest();
  openPage();
}

// フックがサーバーに届くかを、起動のときに 1 回確かめる。届かないなら、確認の仕組みが働かないので止める。
function selfTest() {
  const p = spawn(process.execPath, [HOOK_PATH], { env: { ...process.env, NOVA_PORT: String(config.port), NOVA_TOKEN: hookToken }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  const bad = () => { console.error('確認の仕組み（フック）がサーバーに届きません。安全のため終了します。'); app.close(); process.exit(1); };
  p.on('error', bad);
  p.on('close', () => { if (!out.includes('作業中ではありません')) bad(); });
  p.stdin.end(JSON.stringify({ tool_name: 'SelfTest', tool_input: {} }));
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { whisper.stop(); app.close(); brain.cleanup?.(); process.exit(0); });
process.on('exit', () => { whisper.stop(); brain.cleanup?.(); });
