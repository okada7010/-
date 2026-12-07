// 相棒を起動する。
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { createApp } from './server.mjs';
import { createClaudeBrain } from './brain.mjs';
import { createFakeBrain } from './fakeBrain.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
let config;
try { config = loadConfig(root); } catch (e) { console.error(e.message); process.exit(1); }

const token = crypto.randomBytes(24).toString('hex');
const fake = process.env.AIBOU_FAKE === '1';
const brain = fake
  ? createFakeBrain()
  : createClaudeBrain({ command: config.claudeCommand, cwd: config.workDir, extraDirs: config.extraDirs, port: config.port, token });
const app = createApp({ config, brain, token });

app.server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`ポート ${config.port} は、ほかで使われています。相棒がすでに動いていないか確かめるか、config.local.json の port を変えてください。`);
  } else {
    console.error(`サーバーを起動できませんでした：${e.message}`);
  }
  process.exit(1);
});
app.server.listen(config.port, '127.0.0.1', () => {
  console.log('相棒を起動しました。ブラウザ（Chrome か Edge）で次を開いてください。');
  console.log(`  http://127.0.0.1:${config.port}/`);
  console.log(`作業フォルダ：${config.workDir}`);
  if (fake) console.log('※ 試験用の頭脳で動いています（Claude Code は呼びません）');
  console.log('止めるときは、この窓で Ctrl+C を押してください。');
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { app.close(); process.exit(0); });
