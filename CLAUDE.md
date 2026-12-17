# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 概要

株式会社APT の社内向け小規模ツールを集めたリポジトリです。ツール同士は独立しており、共通のビルドやパッケージ管理はありません。画面・メッセージ・ドキュメントはすべて日本語で、利用者は機械・制御・施工などの現場系エンジニアで、ソフトウェア開発が専門ではない社員を想定しています（README もプログラミング用語を避けた、操作手順中心の日本語）。

| パス | 内容 | 実行環境 |
|---|---|---|
| `app.py` ＋ `template_sagyo.xlsx` / `template_trouble.xlsx` | 現場報告書（作業報告書・トラブル報告書）の Excel 生成アプリ | Streamlit（Python） |
| `rokuon/index.html` | 録音・文字起こし・要約ツール（単一HTML、スマホ対応） | ブラウザのみ（静的公開） |
| `anken/` | 案件管理ボード（カンバン） | Google Apps Script ＋ スプレッドシート |

## コマンド

```bash
# 現場報告書アプリ
pip install -r requirements.txt
streamlit run app.py

# 案件管理ボードのテスト（Node のみ、依存パッケージなし）
node anken/test/code.test.js

# 案件管理ボードを GAS へ反映（anken/ で実行。.clasp.json は Git 管理外）
clasp push -f
clasp deploy --deploymentId <ID> --description vN   # 既存デプロイを更新（URLは変わらない）
```

- テストは自前の簡易ランナー（`test(name, fn)` で配列に登録して順に実行）で、単体実行のオプションはありません。1件だけ動かしたいときは一時的に他の `test(...)` をコメントアウトします。
- lint・ビルドの設定はありません。

## アーキテクチャ

### app.py（現場報告書）
- テンプレート Excel を openpyxl で開き、**固定のセル番地**（例：`A2`, `E3`, `B16`, 写真は `AM10` など）に書き込んで返します。セル番地はテンプレートのレイアウトと一対一で対応しているため、テンプレートを変えたら `edit_excel()` の番地も合わせて直す必要があります。
- `write_cell()` は結合セルなら左上セルに書き込み、`wrap_text=True` で改行を有効にします。
- 写真は EXIF 回転を補正して縮小し、一時 PNG（`tmp_<セル>.png`）経由で貼り付け後に削除します。

### rokuon/index.html（録音・文字起こし・要約）
- サーバーを持たない単一ファイル。CSS・JS もすべてインラインです。
- 文字起こしは transformers.js（`cdn.jsdelivr.net`）＋ Whisper（ONNX、Hugging Face からダウンロード）を**ブラウザ内**で実行。Worker 内で動かし、Worker が使えない環境では画面側にフォールバックします。WebGPU 対応時は GPU を使用。
- 要約は利用者が入力した Claude API キーでブラウザから直接 `api.anthropic.com/v1/messages` を呼びます（ストリーミング）。**APIキーは保存しない**設計（画面にも明記）なので、localStorage 等に保存する変更はしないこと。
- 「音声は外部に送信しない」ことを画面で約束しているため、音声データを外部送信する処理は追加しないこと。

### anken/（案件管理ボード）
- `Code.gs`（サーバー）と `Index.html`（画面）の2ファイル構成。`.claspignore` で `Code.gs`・`Index.html`・`appsscript.json` 以外は送信しません。
- **データ定義は `DEF` に集約**：シート名と「内部キー ↔ 見出し名」の対応を持ち、読み書きは見出し名で列を特定します（列順の入れ替えに強い）。シートの見出し名は利用者に「変えない」と案内しているので、変える場合は `DEF` と README も更新します。
- 公開 API は `api*` 関数（`apiLogin`, `apiLoad`, `apiSaveProject` …）。書き込み系はすべて `write_()` を通り、トークン検証 → 利用者の有効確認 → `LockService` で排他 → 処理 → 最新データ全体を返す、の流れです。
- 認証：ウェブアプリは「全員（匿名）」公開。共通パスワードのソルト付きハッシュとトークン秘密鍵はスクリプト プロパティに保存し、コードやシートには書きません。Box のアップロード先アドレスも同様です。
- 「状態」シートの並び順が最後の状態を「完了」扱いにします（固定の名前ではない）。
- 案件は削除せずアーカイブ。`archiveOld_()` は、完了/アーカイブ済みで `KEEP_MONTHS` を過ぎた案件とタスクを CSV（BOM付きUTF-8）にしてメール送信し、**送信に成功したときだけ**削除します。
- シートへの書き込み値は `safe_()` で数式として解釈されないようにしています（テストでも `=` 始まりの書き込みを検出）。
- `Index.html` は `google.script.run` があれば GAS と通信し、なければ localStorage を使う**デモモード**で動きます。画面の変更はファイルをブラウザで直接開いて確認できます。
- テスト（`anken/test/code.test.js`）は `vm` で `Code.gs` を読み込み、SpreadsheetApp・PropertiesService・LockService・MailApp などを Node 上のモックで置き換えています。新しい GAS API を使う場合はモックの追加が必要です。Google の実環境での動作確認は別途必要（README の「確認状況」に記載）。

## 変更時の注意

- 機能を追加・変更したら、各ツールの README（`anken/README.md` など）の手順・仕様メモも合わせて更新します。
- 画面の文言は既存のトーン（です・ます調、短く具体的）に合わせます。
