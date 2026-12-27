// 画面の設定（Ver1.42〜）：選べる値の一覧と、覚えた内容の読み取り。標準は def（無ければ、先頭の値）。
//   帳票（印刷・PDF・Excel）と、現場のデータには、関わらない
export const PREF_KEY = 'sekou.ui';
export const PREFS = [
  { k: 'theme', label: '明るさ', note: '「自動」は、PC・スマホの設定（ライト／ダークモード）に合わせます。', opts: [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']] },
  { k: 'tone', label: '色合い', note: 'メニュー・ボタン・背景の色が替わります。遅れの赤・今日の黄などの印は、替わりません。',
    opts: [['teal', '青緑（標準）', '#17607a'], ['blue', '青', '#1f5fae'], ['green', '緑', '#25693f'], ['purple', '紫', '#6a45a3'], ['brown', '茶', '#8f4a12'], ['gray', 'グレー', '#46525c']] },
  { k: 'bg', label: '背景', opts: [['pic', '倉庫の絵'], ['plain', '無地']] },
  { k: 'size', label: '文字の大きさ', note: '画面全体の大きさが替わります。', def: 'm', opts: [['s', '小'], ['m', '標準'], ['l', '大'], ['xl', '特大']] },
  { k: 'motion', label: '画面の動き', note: 'PC・スマホで「視覚効果を減らす」設定にしているときは、「あり」でも動きません。', opts: [['on', 'あり'], ['off', 'なし']] },
  { k: 'start', label: 'はじめに開く画面', note: '次にこのツールを開いたときから、この画面が出ます。', opts: [['home', 'ホーム'], ['sched', '工程表'], ['daily', '日報・月報'], ['shiryo', '施工資料'], ['zumen', '図面・仕様書'], ['todo', 'TODO']] },
  { k: 'backup', label: 'バックアップの知らせ', note: 'ファイルに保存していない変更が、この日数を過ぎると、右上に出ます。', def: '3', opts: [['1', '1日'], ['3', '3日'], ['7', '7日'], ['0', '知らせない']] },
  { k: 'ask', label: '「保存」のあと', note: '「出さない」でも、報告メールは右上の「報告」から作れます。', opts: [['on', '報告メールの画面を出す'], ['off', '出さない']] }
];
export const ZOOM = { s: 0.9, m: 1, l: 1.12, xl: 1.25 };
export const stdOf = d => d.def || d.opts[0][0];

export function readPrefs(text) {
  let v = null;
  try { v = JSON.parse(text); } catch { /* 壊れていたら、標準に戻す */ }
  return Object.fromEntries(PREFS.map(d => [d.k, d.opts.some(o => o[0] === v?.[d.k]) ? v[d.k] : stdOf(d)]));
}
