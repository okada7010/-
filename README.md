# 社内ツール（ブラウザで動くもの）

URL を開くだけで使えます。インストールは要りません。更新すると、同じ URL のまま新しい版になります（開いている画面は再読み込みしてください）。

| ツール | URL | 内容 |
|---|---|---|
| 電気図面CAD | https://okada7010.github.io/-/denki/ | 制御盤の電気図面（展開接続図）を社内標準様式で作る（Ver2.0）。盤ごとの図面番号・ページコード、表紙・目次・配線仕様書・部品表、I/O 表からの入出力回路、出図前チェック、PDF・DXF |
| 造作3DCAD | https://okada7010.github.io/-/zosaku/ | 建築造作（間仕切り壁の下地・ボード、角材・板材、建具、造作家具）を mm 単位で3Dに組み立て、部材表と寸法表示を出す |
| 施工管理資料ツール | https://okada7010.github.io/-/sekou/ | 現場ごとに、現場情報・工程表・日報・月報・TODO・図面仕様書・施工資料を作り、取り込み、出力する（Ver1.2） |
| 駆動部検討ツール | https://okada7010.github.io/-/kudo/ | 既設の部品（軸・ブラケット・架台・スプロケットなど）を採寸・写真・DXF から写し、変更後と比べて強度計算する。駆動部の更新での取り合い、チェーン・軸、車輪・レールも調べ、社内検討用の計算書にする（Ver2.0） |
| 録音・文字起こし・要約 | https://okada7010.github.io/-/rokuon/ | 録音して文字起こし・要約する |

## 注意

- 図面などのデータは、使っている PC のブラウザの中にだけ保存されます（サーバーには送りません）。大事なものは各ツールの「保存」でファイルにして、Box に置いてください
- 別の PC・別のブラウザでは、保存したファイルを「開く」で読み込みます
- このページと各ツールは、URL を知っている人なら誰でも開けます（GitHub Pages の公開ページ）。客先の図面などはツールの中に入れて公開するのではなく、各自の PC で開いて使ってください

## 作り直すとき・公開のしかた

1. 各フォルダの README（`denki/README.md`、`zosaku/README.md`、`sekou/README.md`、`kudo/README.md`）の手順でソースを直し、`npm run build` で `index.html` を作り、main に取り込む
2. 公開ページ（GitHub Pages）は **`gh-pages` ブランチ**から出ている。ビルドした `denki/index.html`・`zosaku/index.html` を `gh-pages` の同じ場所に写して取り込むと、数分で同じ URL が新しい版になる。電気図面CAD は、`denki/dwg/`（DWG を読む部品）と `denki/LICENSE` も一緒に写す
3. `gh-pages` には、ほかにゲーム（PIXEL HORIZON）と録音ツール（`rokuon/`）がある。消さないように、写すのは該当フォルダの中だけにする（造作3DCAD は `zosaku/index.html`、施工管理資料ツールは `sekou/index.html`・`sekou/LICENSE-THIRD-PARTY.txt`、駆動部検討ツールは `kudo/index.html`、電気図面CAD は `denki/index.html`・`denki/dwg/`・`denki/LICENSE`）
