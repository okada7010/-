// 印刷物の折り返し：日付・時刻・数量などの「ひとまとまり」を、行の途中で切らない
//   例：「12/21（月）」「2026年12月26日」「9:00〜17:30」「第2版」「5名」は、入りきらなければ、まとまりごと次の行へ送る
//   期間（「2026年12月26日 〜 2027年01月04日」）も、ひとまとまり。欄より長い日付・期間は、字を小さくして1行に収める（report.js の fitTables）
//   帳票の HTML の「文字の部分」だけを <nobr> で囲む（タグの中・文字参照・印の絵には手を入れない。文字そのものは変えない）

const YOUBI = '(?:（[月火水木金土日祝]）|\\([月火水木金土日祝]\\))';
const UNIT = ['日目', '日間', '時間', '週間', '年間', '年度', 'か月', 'ヶ月', 'ケ月', 'カ月', '号機', '箇所', 'か所', 'ヶ所', 'カ所', '回目', '番目', '次',
  '年', '月', '日', '時', '分', '秒', '名', '人', '台', '本', '回', '枚', '式', '円', '版', '個', '件', '階', '号', '度', '倍', '割', '歳', '社', '点', '組', '班',
  '便', '部', '面', '列', '段', '缶', '袋', '箱', '束', '基', '棟', '室', '巻', '連', '桁', '項', '条', '章', '頁', '％', '℃', '㎜', '㎝', '㎏', '㎡'].join('|');
const DATE = `(?:\\d{4}年)?\\d{1,2}月\\d{1,2}日${YOUBI}?|(?:\\d{4}/)?\\d{1,2}/\\d{1,2}${YOUBI}?`;   // 2026年12月26日（土）・12/26（土）
const TIME = '\\d{1,2}[:：]\\d{2}';
const WHEN = `(?:${DATE}|${TIME})`;
const NUM = `(?:第|約|計|全|各|延べ|No\\.?|№)?\\d[\\d,]*(?:\\.\\d+)?(?:${UNIT})?`;                  // 第2版・5名・1日目・2026年
const CODE = `(?:[0-9A-Za-z]+|[一-龠]{1,2})(?:-[0-9A-Za-z]+)+(?:${UNIT})?`;                         // 番号：E26-999・KY-001・要-001（「-」のあとで切らない）
// まとまりの前後の括弧・句読点も、いっしょに囲む（「（」が行の終わりに、「）」「、」が行の頭に来ないように）
const OPEN = '[（「『【〔［〈《(\\[]*', CLOSE = '[）」』】〕］〉》)\\]、。，．]*';
const TOKEN = new RegExp(`(${OPEN})(?:(${WHEN})(?:( ?[〜～~－-] ?)(${WHEN}))?|\\d{4}年\\d{1,2}月|${CODE}|${NUM})(${CLOSE})`, 'g');
const PART = /(<svg[\s\S]*?<\/svg>|<style[\s\S]*?<\/style>|<nobr>[\s\S]*?<\/nobr>|<[^>]+>|&[#\w]+;)/;                      // タグ・文字参照・印の絵、もう囲んである語（そのまま残す所）
const LONG = /[!-~]{25,}/g;                                                                        // 長い英数字（URL・ファイル名など）

const CODE_MAX = 20;                                                                               // これより長い番号は、囲まない（欄をはみ出さないように）
const wide = s => /[^\x00-\x7f]/.test(s) || (s.includes('-') && s.length <= CODE_MAX);   // 半角の英数字・記号だけなら、「-」のあと以外では、もともと折り返さない
const nb = s => (wide(s) ? `<nobr>${s}</nobr>` : s);

function text(t) {
  return t
    .replace(LONG, m => m.replace(/(.{16})(?=.)/g, '$1<wbr>'))
    .replace(TOKEN, (m, _open, when) => (when ? `<nobr>${m}</nobr>` : nb(m)));   // 日付・時刻は、「12/20」だけでも囲む（狭い欄では「/」のあとで切れる）
}

// 日付・時刻と、その期間（「2026年12月26日 〜 2027年01月04日」）。どの欄でも、途中で行を分けない
const TERM = new RegExp(`(${WHEN})(?:([ 　]*[〜～~－-][ 　]*)(${WHEN}))?`);
// まとまり全体が日付・期間なら、分けてよい所の前と後ろ（期間でなければ1つだけ）。日付・期間でなければ null
export function termParts(t) {
  const m = String(t).match(TERM);
  return !m ? null : m[2] ? [t.slice(0, m.index + m[1].length + m[2].trimEnd().length), t.slice(m.index + m[1].length + m[2].length)] : [t];
}
// 文の中の日付・期間の場所 [始まり, 終わり]（字の番号）。fits：その語が、1行に入るか。入らない期間は、前と後ろの日付に分ける
export function termSpans(text, fits = () => true) {
  const out = [], all = new RegExp(TERM, 'g');
  for (const m of String(text).matchAll(all)) {
    const b = m.index + m[0].length;
    if (!m[2] || fits(m[0])) out.push([m.index, b]);
    else out.push([m.index, m.index + m[1].length + m[2].length], [b - m[3].length, b]);
  }
  return out;
}

export function keepWhole(html) {
  return String(html ?? '').split(PART).map((p, n) => (n % 2 ? p : text(p))).join('');
}
