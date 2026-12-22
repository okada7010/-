// 会話の記録。日ごとの .md に追記する（フォルダ\yyyy年MM月\【ナレッジ】NOVA会話_yyyy年MM月dd日.md）。
import fs from 'node:fs';
import path from 'node:path';

const two = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}年${two(d.getMonth() + 1)}月${two(d.getDate())}日`;
const hms = (d) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

export function logFilePath(dir, d) {
  return path.join(dir, `${d.getFullYear()}年${two(d.getMonth() + 1)}月`, `【ナレッジ】NOVA会話_${ymd(d)}.md`);
}

// 保存先として受け付けるか。空は「保存しない」。この PC のドライブの絶対パスだけ（ネットワークの場所は使わない）
export function checkLogDir(v) {
  if (typeof v !== 'string') return { ok: false, error: 'フォルダの場所を文字で入れてください' };
  const dir = v.trim().replace(/^"(.*)"$/, '$1').trim();
  if (dir === '') return { ok: true, dir: '' };
  if (dir.length > 400) return { ok: false, error: 'フォルダの場所が長すぎます' };
  if (dir.startsWith('\\\\') || dir.startsWith('//')) return { ok: false, error: 'ネットワークの場所（\\\\ で始まる場所）は使えません' };
  if (!(path.win32.isAbsolute(dir) && /^[A-Za-z]:[\\/]/.test(dir)) && !path.posix.isAbsolute(dir)) return { ok: false, error: 'G:\\… のように、ドライブから書いてください' };
  return { ok: true, dir };
}

const oneLine = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
const indent = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim().split('\n').join('\n  ');

export function createConvLog({ getDir, now = () => new Date() }) {
  // 書けたら null、記録しないときも null、書けなければ Error を返す（会話は止めない）
  function write(text) {
    const dir = getDir();
    if (!dir) return null;
    try {
      const d = now();
      const file = logFilePath(dir, d);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (!fs.existsSync(file)) fs.appendFileSync(file, `# NOVA 会話の記録 ${ymd(d)}\n\n`);
      fs.appendFileSync(file, text(d));
      return null;
    } catch (e) { return e; }
  }
  return {
    user: (t) => write((d) => `- **あなた**（${hms(d)}）：${oneLine(t)}\n`),
    bot: (t) => write((d) => `- **NOVA**（${hms(d)}）：${indent(t)}\n\n`),
    confirm: (label, detail, yes) => write(() => `- 確認：${oneLine(label)}（${oneLine(detail).slice(0, 300)}）→ ${yes ? '実行した' : '取りやめた'}\n`),
    newConversation: () => write(() => '\n---\n（新しい会話）\n\n'),
  };
}
