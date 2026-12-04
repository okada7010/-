# dwg/ — DWG を読む部品（LibreDWG の WebAssembly 版）

電気図面CAD が、DWG ファイルを DXF に変換して読むために使う部品です。DWG を選んだときにだけ読み込まれます。

| ファイル | 中身 |
|---|---|
| `libredwg-web.js` | WebAssembly を呼び出すための JavaScript（Emscripten が作ったもの） |
| `libredwg-web.wasm` | GNU LibreDWG を WebAssembly にしたもの（約 8MB） |

- 出どころ：npm の `@mlightcad/libredwg-web` 0.9.8 の `wasm/` フォルダの2つのファイルを、手を加えずにそのまま置いています（`denki/build.mjs` が `node_modules` から写します）
- ライセンス：GPL-3.0（GNU LibreDWG は GPL-3.0-or-later）。全文は `denki/LICENSE`
- ソースコード：<https://github.com/mlightcad/libredwg-web>（0.9.8。GNU LibreDWG のソースと、WebAssembly にするための手順を含みます）／GNU LibreDWG：<https://www.gnu.org/software/libredwg/>
- この部品を組み込んでいるため、電気図面CAD（`denki/`）全体を GPL-3.0 で配布しています。電気図面CAD のソースコードは、このリポジトリの `denki/src/` にあります
