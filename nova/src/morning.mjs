// その日はじめて画面を開いたときの、朝のあいさつ。
// 前回の日報（【ナレッジ】NOVA日報_….md）の「次のアクション」を短く読み上げる。Claude Code は呼ばない。
import fs from 'node:fs';
import path from 'node:path';

const two = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const REPORT = /^【ナレッジ】NOVA日報_(\d{4})年(\d{2})月(\d{2})日(?:_v(\d+))?\.md$/;

// 今日より前の、一番新しい日報。{ file, date: Date } か null
export function findLastReport(dir, today) {
  if (!dir) return null;
  let months;
  try { months = fs.readdirSync(dir).filter((n) => /^\d{4}年\d{2}月$/.test(n)).sort().reverse(); } catch { return null; }
  const todayKey = dayKey(today);
  for (const m of months) {
    let best = null;
    let names = [];
    try { names = fs.readdirSync(path.join(dir, m)); } catch { continue; }
    for (const n of names) {
      const r = REPORT.exec(n);
      if (!r) continue;
      const key = `${r[1]}-${r[2]}-${r[3]}`;
      if (key >= todayKey) continue;
      const v = Number(r[4] ?? 1);
      if (!best || key > best.key || (key === best.key && v > best.v)) best = { key, v, file: path.join(dir, m, n), date: new Date(+r[1], +r[2] - 1, +r[3]) };
    }
    if (best) return { file: best.file, date: best.date };
  }
  return null;
}

// 日報の「## 次のアクション」の箇条書き（最大 3 つ、1 つ 60 文字まで）
export function nextActions(text) {
  const out = [];
  let take = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) { take = /^##\s*次のアクション/.test(line); continue; }
    if (!take) continue;
    const m = /^\s*(?:[-*・]|\d+[.)．])\s+(.*)$/.exec(line);
    if (!m) continue;
    const t = m[1].replace(/\*\*|`/g, '').trim();
    if (t && !/^(なし|特になし)。?$/.test(t)) out.push(t.length > 60 ? `${t.slice(0, 60)}…` : t);
    if (out.length >= 3) break;
  }
  return out;
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
export function greeting(d, report = null) {
  const h = d.getHours();
  const hello = h < 11 ? 'おはようございます' : h < 17 ? 'こんにちは' : 'おつかれさまです';
  let s = `${hello}。${d.getMonth() + 1}月${d.getDate()}日、${WEEK[d.getDay()]}曜日です。`;
  if (report) {
    let acts = [];
    try { acts = nextActions(fs.readFileSync(report.file, 'utf8')); } catch { /* 読めなければ言わない */ }
    if (acts.length) s += `前回、${report.date.getMonth() + 1}月${report.date.getDate()}日の日報の次のアクションは、${acts.join('。')}。です。`;
  }
  return s;
}
