// モデルの「自動」：頼みの内容から、Haiku（あいさつ・ひとこと）か Sonnet（ふつう）か Opus（深く考える）かを決める。
// 別のモデルに問い合わせず、言葉と長さだけで決める（決めるために使用量を使わない）。

// 深く考える頼みに出やすい言葉
const DEEP = [
  '設計', '分析', '比較', '検討', '原因', 'なぜ', '理由', '見積', '積算', '提案', '計画', '方針', '戦略',
  'レビュー', '評価', '改善', '最適', 'エラー', 'バグ', '不具合', '障害', '調査', '仕様', '要件',
  '手順書', '要領書', '設計書', '報告書', '稿', '資料を作', '書いて', '作って', '作成', 'まとめて',
  'プログラム', 'コード', 'SQL', 'ラダー', '考えて', '整理して', '洗い出', 'リスク', '安全',
];
// 簡単な頼みに出やすい言い方（これだけなら Sonnet）
const LIGHT = ['開いて', '読んで', '教えて', '何時', '何日', '今日', '探して', '見せて', 'ありがとう', 'こんにちは', 'おはよう'];

// あいさつ・ひとことの雑談（いちばん速い Haiku で答える）
const CHAT = ['ありがとう', 'こんにちは', 'こんばんは', 'おはよう', 'おつかれ', 'お疲れ', 'よろしく', '何時', '何日', '何曜日', 'ただいま', 'おやすみ', '元気'];
// あいさつの言葉が無ければ、短くても Haiku にしない（Haiku は調べずに「ありません」と答えがちなため）
// 道具（ファイル・フォルダ・ほかのサービス）を使いそうな言葉。これがあれば Haiku にしない
const TASK = ['ファイル', 'フォルダ', '開いて', '探して', '読んで', '見せて', '保存', '送って', 'メール', '予定', 'カレンダー', 'ドライブ', '図面', '写真', '調べて', '検索', '直して', '消して', '移して', 'コピー',
  'タスク', 'やること', 'ToDo', 'TODO', 'todo', '進捗', '案件', 'メモ', '日報', '記録', '履歴', '確認', 'ナレッジ', '天気', 'ニュース'];

export function pickModel(text) {
  const t = String(text ?? '');
  const deep = DEEP.find((w) => t.includes(w));
  if (deep) return { model: 'opus', why: `「${deep}」があるので、深く考える頼み` };
  if (t.length > 80) return { model: 'opus', why: '長い頼み' };
  const task = TASK.find((w) => t.includes(w));
  const chat = CHAT.find((w) => t.includes(w));
  if (!task && chat && t.length <= 30) return { model: 'haiku', why: `「${chat}」のひとこと` };
  const light = LIGHT.find((w) => t.includes(w));
  return { model: 'sonnet', why: light ? `「${light}」の簡単な頼み` : '短い頼み' };
}

// 設定のモデル（"auto" なら頼みごとに決める）を、claude に渡す名前にする
export function resolveModel(setting, text) {
  return setting === 'auto' ? pickModel(text).model : (setting ?? '');
}
