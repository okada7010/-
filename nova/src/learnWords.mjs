// 言い直した言葉を words.txt に覚える。
// 「〇〇を覚えて」「〇〇を忘れて」は NOVA だけで答え、Claude Code には渡さない。
// 「△△じゃなくて〇〇」「違う、〇〇」は、〇〇を覚えたうえで、いつもどおり Claude Code に渡す。
import fs from 'node:fs';
import { parseWords } from './brain.mjs';

const END = /[。．.!！?？、,，\s]+$/u;
// 言葉の後ろに付きがちな言い方
const TAIL = /(?:のこと|って言った|って言ってる|と言った|って|だよ|ですよ|です|だ|ね|よ)+$/u;

// 覚える言葉として使えるか：2〜20 字、文の区切りが無い、ひらがなだけではない（設備や客先の名前を想定）
export function cleanWord(raw) {
  let w = String(raw ?? '').trim().replace(END, '').replace(/^[「『"']|[」』"']$/gu, '');
  w = w.replace(TAIL, '').replace(END, '').trim();
  if (w.length < 2 || w.length > 20) return null;
  if (/[。．!！?？\r\n#]/u.test(w)) return null;
  if (/^[\p{Script=Hiragana}ー\s]+$/u.test(w)) return null;
  // 「この手順」「それ」や、助詞を含むもの（文の一部）は覚えない
  if (/^(?:この|その|あの|どの|これ|それ|あれ|ここ|そこ)/u.test(w) || /[をはがにでへ]/u.test(w)) return null;
  // 「短くして」「やり直す」のような頼みの言い方は覚えない
  if (/(?:して|する|した|しない|て|る|た)$/u.test(w) && /[\p{Script=Hiragana}]$/u.test(w)) return null;
  return w;
}

// 発話から、覚える・忘れる言葉を探す。無ければ null
// { action: 'add'|'remove', word, only }：only は「NOVA だけで答え、Claude Code に渡さない」
export function findWordCommand(text) {
  const t = String(text ?? '').trim().replace(END, '');
  let m = /^(.+?)(?:を|って)?(?:覚え|おぼえ)(?:て|といて|ておいて|てください|てくれる|てくれ|てね|といてね|ておいてね)$/u.exec(t);
  if (m) { const w = cleanWord(m[1]); return w ? { action: 'add', word: w, only: true } : null; }
  // 「消して」はファイルの削除の頼みと紛れるので使わない。「忘れて」だけ
  m = /^(.+?)(?:を|って)?(?:忘れ|わすれ)(?:て|といて|ておいて|てください|てくれる|てくれ|てね|といてね|ておいてね)$/u.exec(t);
  if (m) { const w = cleanWord(m[1]); return w ? { action: 'remove', word: w, only: true } : null; }
  m = /^(.*?)(?:じゃなくて|じゃなく|ではなくて|ではなく|じゃない[、,\s]*)[、,\s]*(.+)$/u.exec(t);
  // 前の言葉（聞き違えた言葉）も名前らしいときだけ。「そうじゃなくて」は言い直しの頼みとして Claude Code に任せる
  if (m && cleanWord(m[1])) {
    m = [m[0], m[2]];
    // 「三森じゃなくて三守のフォルダを調べて」のように文が続くときは、最初の助詞の前までを言葉とみる
    const w = cleanWord(m[1]) ?? cleanWord(/^(.+?)(?:の|を|に|で|は|が|と|へ|から)/u.exec(m[1])?.[1]);
    return w ? { action: 'add', word: w, only: false } : null;
  }
  m = /^(?:違う|ちがう|違います)(?:よ|って)?(?:[、,\s]*(?:違う|ちがう))*[、,\s]+(.+)$/u.exec(t);
  if (m) { const w = cleanWord(m[1]); return w ? { action: 'add', word: w, only: false } : null; }
  return null;
}

// words.txt に 1 行足す。もうあれば何もしない。戻り値：'added'|'exists'
export function addWord(file, word) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* 無ければ作る */ }
  if (parseWords(text).includes(word)) return 'exists';
  const sep = text === '' || /\n$/.test(text) ? '' : '\r\n';
  fs.appendFileSync(file, `${sep}${word}\r\n`);
  return 'added';
}

// words.txt から、その言葉だけの行を外す。戻り値：'removed'|'missing'
export function removeWord(file, word) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return 'missing'; }
  const lines = text.split(/(?<=\n)/);
  const kept = lines.filter((l) => l.trim() !== word);
  if (kept.length === lines.length) return 'missing';
  fs.writeFileSync(file, kept.join(''));
  return 'removed';
}

// 言葉の命令を実行し、NOVA が言う言葉を返す
export function applyWordCommand(file, c) {
  if (c.action === 'add') {
    return addWord(file, c.word) === 'added'
      ? `「${c.word}」を覚えました。次から聞き取りやすくなります。`
      : `「${c.word}」は、もう覚えています。`;
  }
  return removeWord(file, c.word) === 'removed'
    ? `「${c.word}」を忘れました。`
    : `「${c.word}」は、覚えている言葉にありません。`;
}
