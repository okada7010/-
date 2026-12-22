// 「終了」と言われたら、その日の NOVA との会話の記録から日報を作る。
// 日報の文は Claude Code に書いてもらい、ファイルは NOVA が保存する（Claude Code にはファイルを触らせない）。
import fs from 'node:fs';
import path from 'node:path';
import { logFilePath } from './convlog.mjs';

const two = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}年${two(d.getMonth() + 1)}月${two(d.getDate())}日`;
const MAX_LOG = 60000; // 長すぎる記録は、新しい方を残す

// 日報を作る言い方か
export function isReportCommand(text) {
  const t = String(text ?? '').trim().replace(/[。．.!！]+$/u, '');
  return /^(?:終了|しゅうりょう|今日はここまで|きょうはここまで|日報(?:を)?(?:作って|まとめて|お願い)?|今日の日報(?:を)?(?:作って|まとめて|お願い)?)$/u.test(t);
}

// その日の会話の記録を読む。無ければ ''
export function readTodayLog(dir, d) {
  try {
    const s = fs.readFileSync(logFilePath(dir, d), 'utf8');
    return s.length > MAX_LOG ? `（前半は長いので省きました）\n${s.slice(-MAX_LOG)}` : s;
  } catch { return ''; }
}

export function reportPrompt(log, d) {
  return [
    `次は、${ymd(d)} の NOVA（音声アシスタント）との会話の記録です。これをもとに日報を書いてください。`,
    'ファイルの読み書きや、ほかの道具は使わないでください。返事は日報の Markdown だけにしてください（前置きや結びの言葉は要りません）。',
    '日本語の です・ます 調で、短く要点だけ。記録に無いことは書かないでください。パスワードなどの秘密の情報は書かないでください。',
    '形式：',
    `# 【ナレッジ】NOVA日報_${ymd(d)}`,
    `- 日付：${ymd(d)}`,
    '- プロジェクト名：プロジェクトなし（記録から案件名が分かれば、その名前）',
    '- トークの名前：NOVA',
    '## 背景',
    '## 決定事項',
    '## 成果物名と保存先',
    '## 課題',
    '## 次のアクション',
    '',
    '--- 会話の記録 ---',
    log,
  ].join('\n');
}

// 保存先：会話の記録と同じ月のフォルダ。同じ名前があれば _v2、_v3…（上書きしない）
export function reportPath(dir, d, exists = fs.existsSync) {
  const folder = path.dirname(logFilePath(dir, d));
  const base = `【ナレッジ】NOVA日報_${ymd(d)}`;
  for (let n = 1; ; n++) {
    const p = path.join(folder, `${base}${n === 1 ? '' : `_v${n}`}.md`);
    if (!exists(p)) return p;
  }
}

export function saveReport(dir, d, text) {
  const p = reportPath(dir, d);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${String(text).trim()}\n`);
  return p;
}
