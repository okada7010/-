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
  : createClaudeBrain({ command: config.claudeCommand, cwd: config.workDir, extraDirs: config.extraDirs, port: config.port, token: hookToken, wordsFile: path.join(root, 'words.txt'), model: (text) => resolveModel(config.model, text), effort: () => config.effort, keepAlive: config.keepClaudeRunning });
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
const whisper = createWhisper({ python: config.pythonCommand, port: config.whisperPort, model: config.whisperModel, wordsFile: wordsPath, voiceFile: path.join(root, 'voice-profile.json'), voiceThreshold: config.voiceThreshold, log: (m) => console.log(`[Whisper] ${m}`) });
if (config.speechEngine === 'whisper') whisper.start();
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
const stateStore = fake ? null : createStateStore(path.join(root, 'nova-state.json'));
const app = createApp({ stateStore, startUpdate: process.platform === 'win32' && !fake ? startUpdate : null, usage, whisper, wordsFile: wordsPath, countsFile: path.join(root, 'word-counts.json'), config, brain, token, hookToken, saveSetting: fake ? () => {} : saveSetting,
  // ふだんの Claude Code の許可設定に合わせる（config.local.json の followClaudeSettings を false にすると、NOVA だけの決まりで聞く）
  loadRules: config.followClaudeSettings ? () => loadClaudeRules({ home: os.homedir(), workDir: config.workDir }) : () => undefined });

app.server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`ポート ${config.port} は、ほかで使われています。NOVA がすでに動いていないか確かめるか、config.local.json の port を変えてください。`);
  } else {
    console.error(`サーバーを起動できませんでした：${e.message}`);
  }
  process.exit(1);
});
app.server.listen(config.port, '127.0.0.1', () => {
  console.log('NOVA を起動しました。ブラウザ（Chrome か Edge）で次を開いてください。');
  console.log(`  http://127.0.0.1:${config.port}/`);
  console.log(`作業フォルダ：${config.workDir}`);
  usage?.start();
  // 新しい版が置き場所に来ていないか、起動のときと 30 分おきに見る
  const lookUpdate = () => { try { app.setUpdate(checkUpdate({ appDir: root })); } catch { /* 見られなくても動く */ } };
  lookUpdate();
  setInterval(lookUpdate, 30 * 60 * 1000).unref();
  console.log(config.speechEngine === 'whisper' ? `聞き取り：Whisper（${config.whisperModel}）。初めての起動では、モデルのダウンロードに時間がかかります` : '聞き取り：ブラウザ');
  console.log(config.logDir ? `会話の記録：${config.logDir}` : '会話の記録：保存しない（画面の「設定」で保存先を決められます）');
  if (fake) console.log('※ 試験用の頭脳で動いています（Claude Code は呼びません）');
  console.log('止めるときは、この窓で Ctrl+C を押してください。');
  selfTest();
  if (process.env.NOVA_OPEN === '1' && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${config.port}/`], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
});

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
