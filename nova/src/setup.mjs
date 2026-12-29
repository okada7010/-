// 初めて起動したときに、仕事用のフォルダを聞いて、設定ファイル（config.local.json）を作る。
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { isInside } from './classify.mjs';

// 貼り付けられた道を確かめる。使えるなら { ok: true, dir }、だめなら { ok: false, why }。
export function checkWorkDir(answer, root) {
  const dir = String(answer ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (dir === '') return { ok: false, why: '何も入っていません。' };
  if (!path.isAbsolute(dir)) return { ok: false, why: 'C:\\ や G:\\ から始まる、フォルダの場所を入れてください。' };
  if (!fs.existsSync(dir)) return { ok: false, why: `そのフォルダが見つかりません：${dir}` };
  if (!fs.statSync(dir).isDirectory()) return { ok: false, why: 'それはフォルダではなくファイルです。フォルダの場所を入れてください。' };
  if (isInside(dir, [root], root)) return { ok: false, why: 'NOVA のフォルダ自身は指定できません。仕事のファイルを置いているフォルダを入れてください。' };
  return { ok: true, dir };
}

export function firstSetup({ root, input = process.stdin, output = process.stdout }) {
  const say = (s) => output.write(s + '\n');
  say('');
  say('はじめての起動です。NOVA に仕事をさせるフォルダを、1 つ決めます。');
  say('NOVA は、このフォルダの中のファイルを、確認なしで読み書きします。');
  say('');
  say('  1. エクスプローラーで、仕事用のフォルダを開く');
  say('  2. 上の「場所の欄」をクリックして、Ctrl+C でコピーする');
  say('  3. この黒い窓の上で右クリックして貼り付け、Enter を押す');
  say('');
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output, terminal: false });
    let settled = false;
    const finish = (v) => { if (settled) return; settled = true; rl.close(); resolve(v); };
    output.write('仕事用のフォルダ > ');
    rl.on('line', (line) => {
      const r = checkWorkDir(line, root);
      if (!r.ok) { say(r.why + ' もう一度お願いします。'); output.write('仕事用のフォルダ > '); return; }
      fs.writeFileSync(path.join(root, 'config.local.json'), JSON.stringify({ workDir: r.dir }, null, 2) + '\n');
      say(`決めました：${r.dir}`);
      say('（変えたいときは、NOVA のフォルダの config.local.json を消して、起動し直してください）');
      finish(r.dir);
    });
    rl.on('close', () => finish(null));
  });
}
