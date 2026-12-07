// NOVA を起動する。
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { isInside } from './classify.mjs';
import { spawn } from 'node:child_process';
import { HOOK_PATH } from './brain.mjs';
import { createApp } from './server.mjs';
import { createClaudeBrain } from './brain.mjs';
import { createFakeBrain } from './fakeBrain.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
let config;
try { config = loadConfig(root); } catch (e) { console.error(e.message); process.exit(1); }

const token = crypto.randomBytes(24).toString('hex');
const hookToken = crypto.randomBytes(24).toString('hex');
const fake = process.env.NOVA_FAKE === '1';
if (!fake && isInside(config.workDir, [root], root)) {
  console.error('作業フォルダ（workDir）が決まっていないか、NOVA のフォルダの中になっています。');
  console.error('config.example.json を写して config.local.json を作り、workDir に仕事用のフォルダを書いてください。');
  process.exit(1);
}
const brain = fake
  ? createFakeBrain()
  : createClaudeBrain({ command: config.claudeCommand, cwd: config.workDir, extraDirs: config.extraDirs, port: config.port, token: hookToken });
const app = createApp({ config, brain, token, hookToken });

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
  if (fake) console.log('※ 試験用の頭脳で動いています（Claude Code は呼びません）');
  console.log('止めるときは、この窓で Ctrl+C を押してください。');
  selfTest();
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
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { app.close(); process.exit(0); });
