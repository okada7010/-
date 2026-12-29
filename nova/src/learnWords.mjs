// 言い直した言葉を words.txt に覚える。
// 「〇〇を覚えて」「〇〇を忘れて」は NOVA だけで答え、Claude Code には渡さない。
// 「△△じゃなくて〇〇」「違う、〇〇」は、いつもどおり Claude Code に渡し、同じ言葉の言い直しを数える。
// 3 回目になったら、NOVA から「覚えますか」と聞く（数は word-counts.json に残す）。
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
    // 「ダイフクの資料」も「ダイフク」として数える（助詞の前を先に見る）
    const w = cleanWord(/^(.+?)(?:の|を|に|で|は|が|と|へ|から)/u.exec(m[1])?.[1]) ?? cleanWord(m[1]);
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

// 言い直しの回数を数える。{ counts: { 言葉: 回数 }, declined: [覚えないと答えた言葉] }
export function createWordCounter({ countsFile, wordsFile, threshold = 3 }) {
  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(countsFile, 'utf8'));
      return { counts: j.counts && typeof j.counts === 'object' ? j.counts : {}, declined: Array.isArray(j.declined) ? j.declined : [] };
    } catch { return { counts: {}, declined: [] }; }
  }
  const save = (d) => {
    const tmp = `${countsFile}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
      fs.renameSync(tmp, countsFile);
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* 無視 */ }
      throw e;
    }
  };
  const known = (w) => { try { return parseWords(fs.readFileSync(wordsFile, 'utf8')).includes(w); } catch { return false; } };
  return {
    threshold,
    // 言い直しを 1 回数える。戻り値：'ask'（聞くとき）／'counted'／'known'（もう覚えている）／'declined'（覚えないと答えた）
    note(word) {
      if (known(word)) return 'known';
      const d = load();
      if (d.declined.includes(word)) return 'declined';
      d.counts[word] = (d.counts[word] ?? 0) + 1;
      save(d);
      return d.counts[word] >= threshold ? 'ask' : 'counted';
    },
    count(word) { return load().counts[word] ?? 0; },
    // 覚えた・覚えないと決まったら、数を消す
    settle(word, yes) {
      const d = load();
      delete d.counts[word];
      if (!yes && !d.declined.includes(word)) d.declined.push(word);
      if (yes) d.declined = d.declined.filter((w) => w !== word);
      save(d);
    },
  };
}
