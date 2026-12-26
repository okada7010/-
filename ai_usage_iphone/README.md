# AI 使用量ウィジェット（iPhone・Scriptable 用） v1.1

iPhone の [Scriptable](https://apps.apple.com/app/id1405459188)（無料）で、Claude と Gemini の使用量を見るためのスクリプトです。2 種類あります。

| スクリプト | できること | 準備 |
|---|---|---|
| `ai_usage_open.js`（かんたん版） | タップすると、Claude・Gemini の公式の使用量ページが Safari で開く。数字はページで見る | iPhone だけ |
| `ai_usage_widget.js`（数字を出す版） | 使用率やトークン量を、ウィジェットにそのまま表示する | PC での集計が必要 |

## かんたん版：タップで使用量のページを開く（iPhone だけ）

![見本（開くウィジェット）](preview_open.png)

開くページ（どちらも、いまの値が出る公式のページ。Safari でログイン済みならそのまま見られます）

| ボタン | 開くページ | 見られるもの |
|---|---|---|
| Claude | https://claude.ai/settings/usage （設定 → 使用量） | 5時間枠・週間枠の使用率とリセットまでの時間 |
| Gemini | https://gemini.google.com/usage | Gemini アプリの使用量と上限 |

### 導入手順

1. Scriptable を開き、右上の「＋」で新しいスクリプトを作り、`ai_usage_open.js` の内容をすべて貼り付けます。名前は「AI使用量を開く」などにします。
2. 再生ボタン（▶）で実行し、「Claude の使用量」を選んで、Safari でページが開くことを確認します（初回はログインが必要なことがあります）。
3. ホーム画面を長押し →「編集」→「ウィジェットを追加」→ Scriptable →**中**（横長）を選んで追加します。
4. 追加したウィジェットを長押し →「ウィジェットを編集」→ Script で、1 のスクリプトを選びます。

**小**やロック画面のウィジェットは、iOS の決まりでボタンを分けられません。「ウィジェットを編集」の Parameter に `claude` か `gemini` と書くと、ウィジェット全体でそのページを開きます（空のままだと、タップで選ぶ画面が出ます）。小を 2 つ並べて、片方を `claude`、もう片方を `gemini` にする使い方もできます。

ページの URL が変わったときは、スクリプト冒頭の `CFG` の `url` を書き換えます。

## 数字を出す版：ウィジェットに使用量を表示する（PC での集計が必要）

ホーム画面・ロック画面のウィジェットと、アプリ内の画面（開いている間は 30 秒ごとに読み直す）で表示します。

![見本](preview.png)

※ 上の画像は、PC 上で描いた見本です。実機では、文字の幅や間隔が少し違います。

## 表示する内容

| 項目 | 内容 |
|---|---|
| Claude 利用枠 | 5時間枠・週間枠の使用率（％）とリセット時刻。claude.ai と Claude Code の合計。70% で黄、90% で赤 |
| Claude Code | 今日と直近 7 日のトークン量（入力＋出力。集計している PC の分） |
| Gemini CLI | 今日と直近 7 日のトークン量（集計している PC の分） |
| 更新 | PC で集計した時刻。10 分以上更新がないと「PC停止?」と表示 |

### 表示できないもの

- **金額**：定額プランのため、金額ではなく使用率とトークン量を表示します。
- **Gemini アプリ・Google Workspace の Gemini**：使用量をウィジェットに取り込む手段がないため、対象外です（Gemini CLI の分だけ）。Gemini アプリの使用量は、かんたん版で開くページ（https://gemini.google.com/usage ）で見られます。
- **PC の電源が切れている間の値**：集計は PC で行うため、PC が止まると値は止まります（最後の値と時刻を表示）。

## しくみ

iPhone だけでは値を取れないため、PC で集計した値を iPhone に渡します。

```
PC   ai_usage_collector.py（既存）… 1 分ごとに usage.js を書き出す
      └ iphone_sync.py（このフォルダ）… usage.js が変わったら ai_usage.json を書き出す
           ├ 方法A：Google ドライブのフォルダ → Apps Script（gas/Code.gs）の URL
           └ 方法B：iCloud Drive の Scriptable フォルダ
iPhone  Scriptable の ai_usage_widget.js が読んで表示
```

前提：PC で「動くデスクトップ」の `ai_usage_collector.py` が動いていること（Lively 版・Rainmeter 版のどちらでも可）。

## ファイル

| ファイル | 使う場所 | 内容 |
|---|---|---|
| `ai_usage_open.js` | iPhone | かんたん版。Scriptable に貼り付けるスクリプト（これだけで使える） |
| `ai_usage_widget.js` | iPhone | 数字を出す版。Scriptable に貼り付けるスクリプト |
| `iphone_sync.py` | PC | usage.js を ai_usage.json にして書き出す（Python 標準ライブラリのみ） |
| `iphone_sync_check.bat` | PC | 1 回だけ書き出して結果を表示（動作確認用） |
| `iphone_sync_start.bat` / `iphone_sync_stop.bat` | PC | 常駐起動／終了 |
| `iphone_sync_autostart_on.bat` / `iphone_sync_autostart_off.bat` | PC | Windows 起動時の自動起動を登録／解除 |
| `iphone_sync_dest.example.txt` | PC | 書き出し先の設定の見本 |
| `gas/Code.gs`、`gas/appsscript.json` | Google | 方法A で使う Apps Script |

## 導入手順（方法A：Google ドライブ経由・おすすめ）

PC 版 Google ドライブを使っている場合の手順です。PC に入れるものは増えません。

### 1. PC

1. このフォルダの `iphone_sync` で始まるファイルを、`ai_usage_collector.py` と同じフォルダに置きます（1 つ下のフォルダでも可）。
2. Google ドライブに、値を置くフォルダを作ります（例：`G:\マイドライブ\AI使用量`）。
3. `iphone_sync_dest.example.txt` を `iphone_sync_dest.txt` という名前で写し、2 のフォルダを 1 行書きます（メモ帳で、UTF-8 で保存）。
4. `iphone_sync_check.bat` を実行し、「書き出しました」と出ることを確認します。
5. `iphone_sync_start.bat` で常駐させます。毎回自動で動かす場合は `iphone_sync_autostart_on.bat`。

### 2. Apps Script（1 回だけ）

1. ブラウザで Google ドライブを開き、2 のフォルダを開きます。URL の `folders/` の後ろがフォルダの ID です。
2. https://script.google.com で「新しいプロジェクト」を作り、最初からある中身を消して、`gas/Code.gs` の内容を貼り付けます。
3. `FOLDER_ID` の `"ここにフォルダのIDを貼り付ける"` を、1 の ID に書き換えて保存します。
4. 関数 `check` を選んで「実行」します。初回は権限の確認が出ます（「詳細」→「（プロジェクト名）に移動」→「許可」）。実行ログに値が出れば成功です。
5. 「デプロイ」→「新しいデプロイ」→種類「ウェブアプリ」
   - 次のユーザーとして実行：**自分**
   - アクセスできるユーザー：**全員**
6. 表示された URL（末尾が `/exec`）を控えます。**この URL を知っている人は値を見られるので、人に渡さないでください。**

権限を「ドライブの読み取りだけ」に絞りたい場合は、エディタの「プロジェクトの設定」で「appsscript.json を表示」をオンにし、`gas/appsscript.json` の内容に置き換えてから 4 を行います。

### 3. iPhone

1. Scriptable を開き、右上の「＋」で新しいスクリプトを作り、`ai_usage_widget.js` の内容をすべて貼り付けます。名前は「AI使用量」などにします。
2. 再生ボタン（▶）で実行します。初回は URL を聞かれるので、2-6 の URL を貼り付けて「保存」します（URL は iPhone の Keychain に保存され、スクリプトには書かれません）。
3. 値の一覧が出れば成功です。一覧の下の「ウィジェットの見た目を確認」で、小・中・大の見た目を確認できます。
4. ホーム画面を長押し →「編集」→「ウィジェットを追加」→ Scriptable → 大きさを選んで追加します。
5. 追加したウィジェットを長押し →「ウィジェットを編集」→ Script で、1 のスクリプトを選びます。
6. ロック画面に置く場合は、ロック画面を長押し →「カスタマイズ」→ ウィジェット欄に Scriptable（横長）を追加し、同じスクリプトを選びます。

## 導入手順（方法B：iCloud Drive 経由）

PC に「Windows 用 iCloud」を入れて、iCloud Drive をオンにしている場合の手順です。Apps Script は使いません。

1. PC：方法A の 1-1 と同じ場所にファイルを置きます。`iphone_sync_dest.txt` は作りません（iCloud Drive の Scriptable フォルダ `%USERPROFILE%\iCloudDrive\iCloud~dk~simonbs~Scriptable` へ自動で書き出します。このフォルダは、iPhone で Scriptable を一度開くとできます）。
2. PC：`iphone_sync_check.bat` で確認し、`iphone_sync_start.bat` で常駐させます。
3. iPhone：`ai_usage_widget.js` を貼り付け、冒頭の `CFG` の `source: "url"` を `source: "icloud"` に書き換えて実行します。以降は方法A の 3-3 からと同じです。

iCloud Drive は、PC から iPhone へ届くまでに数分かかることがあります。

## どのくらい新しい値か

| 場所 | 間隔 |
|---|---|
| PC の集計（トークン量） | 1 分ごと |
| PC の集計（Claude 利用枠） | 10 分ごと（Anthropic への問い合わせを控えめにしているため） |
| PC → Google ドライブ | 値が変わってから 20 秒以内に書き出し、その後ドライブが送る（数秒〜1 分ほど） |
| iPhone のアプリ内の画面 | 開いている間、30 秒ごと |
| iPhone のウィジェット | iOS が決める（めやす 15 分以上。こちらからは早められない） |

ウィジェットは iOS の決まりで、秒単位では更新されません。いまの値をすぐ見たいときは、ウィジェットをタップして Scriptable を開くか、スクリプトを実行します。

## 設定（`ai_usage_widget.js` の冒頭の `CFG`）

| 項目 | 内容 |
|---|---|
| `source` | `"url"`（方法A）／`"icloud"`（方法B）／`"bookmark"`（Scriptable の File Bookmarks に登録したファイル） |
| `fileName` / `bookmark` | `"icloud"` のときのファイル名／`"bookmark"` のときのブックマーク名 |
| `widgetRefreshMin` | ウィジェットの更新の希望間隔（分）。実際の間隔は iOS が決める |
| `appRefreshSec` | アプリ内の画面の更新間隔（秒） |
| `staleMin` | この分数、PC からの更新がないと「PC停止?」と表示 |
| `warnPct` / `dangerPct` | 黄・赤にする使用率（％） |

## うまくいかないとき

| 表示 | 確認すること |
|---|---|
| URL が未設定です | Scriptable のアプリ内で一度実行し、URL を保存する |
| ドライブのフォルダに ai_usage.json がありません | PC で `iphone_sync_check.bat` を実行する。`iphone_sync_dest.txt` のフォルダと、`Code.gs` の `FOLDER_ID` が同じフォルダか確認する |
| 値の形式を読み取れません | URL が `/exec` で終わるウェブアプリの URL か、デプロイの「アクセスできるユーザー」が「全員」か確認する |
| PC停止? | PC で `ai_usage_collector.py` と `iphone_sync.py` が動いているか確認する（`iphone_sync.log` に理由が残る） |
| 利用枠が出ない | PC 側の集計の問題。`ai_usage_check.bat` で確認する（Claude Code のログインが切れていることが多い） |

## 値について

- Claude 利用枠は、PC の Claude Code のログイン情報で Anthropic に問い合わせた値です（Claude Code の `/usage` と同じ情報源）。公開仕様ではないため、将来取れなくなる可能性があります。
- `ai_usage.json` に入るのは、使用率・リセット時刻・日別のトークン量だけです。ログイン情報は入りません。

## テスト（作り直すとき）

```
node --test ai_usage_iphone/test/widget.test.mjs ai_usage_iphone/test/open.test.mjs ai_usage_iphone/test/gas.test.mjs
python -m unittest discover -s ai_usage_iphone/test -p "test_*.py"
# 見本画像の作り直し（Playwright が必要）
node ai_usage_iphone/test/preview.mjs ai_usage_iphone/preview.png ai_usage_iphone/preview_open.png
```

テストは、Scriptable の代わりの部品（`test/scriptable_mock.mjs`）を使って PC 上で動かしています。実機の Scriptable での表示は、数字を出す版の導入手順 3-3 の「ウィジェットの見た目を確認」で確かめてください。
