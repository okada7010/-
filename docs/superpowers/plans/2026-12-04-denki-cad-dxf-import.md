# 電気図面CAD：DXF の読み込み（Ver2.1）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DXF（ASCII）の図形を読み、ページに1つの「下絵」として置けるようにする。

**Architecture:** `core/dxfin.js` が DXF のバイト列 → 文字列 → 図形の一覧（DXF 座標）→ 用紙の座標の形（shapes）まで行う。新しい物 `draft` が shapes を持ち、`render.js` がそのまま描く。画面は読み込みの画面と「ばらす」だけ。

**Tech Stack:** 素の JavaScript（ES modules）、`TextDecoder`、`node --test`、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-04-denki-cad-dxf-import-design.md`

## Global Constraints

- 作業フォルダ `denki/`。`node --test test/*.test.js`、`node build.mjs`、`NODE_PATH=$(npm root -g) node test/e2e.mjs`
- 既存のテスト（`core.test.js` 74 件、`v2.test.js`、e2e）は書き換えずに通す。新しいテストは `test/dxfin.test.js` と e2e の後ろ
- 形は 60,000 個まで、折れ線 1 本 5,000 点まで、文字 500 文字まで、ファイル 20MB まで
- 利用者から預かった DWG・DXF はリポジトリに入れない。テストの DXF は自作の文字列だけ
- 画面に出す文字（画層名・ファイル名・DXF の文字）は `esc()` を通す
- 最後に `build.mjs` の `VER` を `'2.1'` にする

## Review Focus

1. 壊れた DXF（途中で切れる、グループコードが数字でない、値が NaN、SECTION が閉じない）：落ちずに、読めた所まで返すか、分かる文言で断る
2. 自分自身を呼ぶブロック・深い入れ子・巨大な配列挿入：固まらない（8 段・60,000 個で止まる）
3. 図形が1つも無い／全部の画層を外した：分かる文言で止まる。大きさが 0（点だけ・縦線だけ）でも 0 で割らない
4. Shift_JIS の DXF・UTF-8 の DXF・`\U+XXXX`：日本語が化けない
5. 下絵を含むファイルを保存 → 開く → DXF に書き出す：形が変わらない

---

### Task 1: 下絵（`draft`）のデータと描画、元に戻すの上限

**Files:** Modify `src/core/model.js`、`src/core/render.js`、`src/ui/tools.js`（`itemBox`）／Test `test/dxfin.test.js`

**Interfaces — Produces:**
- `model.js`：`DRAFT_MAX = 60000`、`cleanDraftShape(s): shape|null`（設計書 3章。`c` は `k`/`r`/`b` だけ、`anchor` は start/middle/end、`rot` は有限の数、文字は 500 文字で切る、折れ線は 2〜5,000 点）、`cleanItem` の `draft`（`x,y` 数値、`name` 文字、`shapes` は配列。合わない形を捨てる。60,000 個で切る。形が 0 個なら `null`）
- `History`：`constructor(limit = 200, maxChars = 60_000_000)`。`push` のあと、合計の文字数が `maxChars` を超える間、古いものから捨てる（少なくとも 1 つは残す）
- `render.js`：`draft` は shapes を `(x,y)` だけずらして描く。層は線・円・弧・折れ線が `aux`、文字が `text`。色は `c`（無ければ物の色）。`dash`・`fill`・`closed`・`rot`・`anchor` をそのまま渡す
- `draftBox(it): {x0,y0,x1,y1}`（`model.js` か `dxfin.js`。全部の形の囲み＋`x,y`）

- [ ] **Step 1: テスト** — `cleanItem({t:'draft', x:0,y:0,name:'a', shapes:[線, 円, 弧, 折れ線, 文字, {k:'line',x1:NaN…}, {k:'bad'}]})` → 5 個が残る／形が全部だめ → `null`／`c:'x'` は消える／文字 600 文字 → 500／`serialize→parse` で同じ／`renderSheet`：`x:10,y:20` の下絵の線 `(0,0)-(5,0)` が `(10,20)-(15,20)`、`c:'r'` の形は赤、文字の `rot:90` が残る、全部に `itemId`／`History(200, 100)`：60 文字を 3 回 push → 残りは 1 つ、`undo` できる
- [ ] **Step 2〜5:** 落ちる → 実装 → 全テスト → Commit

### Task 2: DXF を読む（文字コード・構造・図形）

**Files:** Create `src/core/dxfin.js`／Test `test/dxfin.test.js`

**Interfaces — Produces:**
- `decodeDxf(bytes: Uint8Array): {text, encoding}` — 断るもの（設計書 4章）は `throw new Error(日本語の文言)`
- `parseDxf(text): {version, units, layers: Map<name,{color, ltype, off}>, blocks: Map<name,{base:[x,y], ents}>, ents, skipped: {種類: 数}}` — `ents` の1つは `{type, layer, color, ltype, g: Map<code, string[]>, vertices?, attribs?}` のような内部の形でよい（外には出さない）
- `flattenDxf(doc, {layers?: Set<string>}): {shapes, counts: {line,poly,circle,arc,text}, byLayer: Map<name, number>, skipped}` — shapes は **DXF 座標のまま（y 上向き）** の `{k, …, c, dash, layer}`。円弧は `{k:'arc', cx, cy, r, a0, a1}`（DXF の向き＝反時計回りに a0→a1、度）。60,000 個を超えたら `throw new Error('図形が多すぎます…')`
- `placeShapes(shapes, {mode: 'fit'|'scale', scale = 1, unitMm = 1, area = {x:15,y:15,w:390,h:245}}): {shapes, scale, box}` — 用紙の座標（y 下向き）の shapes。`fit`：囲みが `area` に入る最大の倍率で中央に。`scale`：`unitMm * scale` 倍で、囲みの左上を `area` の左上に。円弧は `a0 = -DXFの終わり`、`a1 = -DXFの始まり`。文字の高さは 用紙の `h = DXF の高さ × 倍率 × 1.25`（このCADの文字の高さは、DXF の文字の高さの 1.25 倍）。層の名前は落とす
- `importDxf(bytes, opts): {item の元（{name?, shapes}）, info}` はまとめの関数（画面が使う）

決めておくこと：
- TEXT の位置：72/73 が 0 以外なら 11/21、そうでなければ 10/20。横は 72（0 左・1 中央・2 右・4 中央、3・5 は左）、縦は 73（0 基線・1 下 → 中心は +0.5h、2 中央、3 上 → −0.5h）。DXF 座標で中心の y にしてから渡す
- MTEXT：71（1〜9＝左上…右下）。行の間は高さの 1.67 倍。書式：`\P`→改行、`\~`→空白、`\\`→`\`、`{` `}` を取る、`\f…;` `\H…;` `\C…;` `\A…;` `\W…;` `\Q…;` `\T…;` `\L` `\l` `\O` `\o` `\K` `\k` を取る、`\S上^下;`・`\S上/下;` → `上/下`
- 回転：TEXT・MTEXT・INSERT の 50（度、反時計回り）。MTEXT は 11/21 の向きがあればそちら。用紙の `rot = −角度`（0〜360 に直す）
- INSERT：`点 = 挿入点 + R(回転) · S(41,42) · (ブロックの点 − 基点)`。44/45/70/71 の配列挿入は読まない（1 個だけ置く）。属性（66=1 のあとの ATTRIB）は文字として描く。ATTDEF は描かない
- 押し出し方向 230 が負の図形（CIRCLE・ARC・TEXT・INSERT・LWPOLYLINE）は x を反転して読む
- 円弧を折れ線にするとき：1 周 48 分割。ふくらみ（bulge）は、角度 `4·atan(bulge)` の円弧
- 色：`aciColor(n): 'k'|'r'|'b'`（1・10〜19・240〜249 → r、4・5・140〜179 → b、ほか k）

- [ ] **Step 1: テスト（自作の DXF 文字列。`dxf(...)` という組み立ての補助をテストに置く）**
  - LINE／CIRCLE／ARC（30°→120°）／LWPOLYLINE（閉じる・ふくらみ 1 の半円）／POLYLINE＋VERTEX／TEXT（72=1 中央）／MTEXT（`{\fMS Gothic|b0;制御\P電源}` → 2 行）それぞれの形と数
  - 画層：色 1 の画層の BYLAYER の線が `r`、線種 DASHED の画層 → `dash`、`layers` を絞ると数が減る、`byLayer` の数
  - INSERT：基点 (1,1)・倍率 2・回転 90 のブロックの線 (1,1)-(2,1) が、挿入点 (10,10) で (10,10)-(10,12)。入れ子、自分自身を呼ぶブロックで止まる。属性の文字
  - 左右反転（41=-1）のブロックの円弧 → 折れ線になる
  - 読まない図形（HATCH）→ `skipped.HATCH === 1`。ペーパー空間（67=1）は数えない
  - `decodeDxf`：UTF-8（AC1027）／Shift_JIS（AC1015＋ANSI_932 のバイト列）／`\U+5236\U+5FA1` → `制御`／バイナリ DXF・DWG（`AC1032` で始まる）・`SECTION` なし → 文言つきで throw
  - 壊れた入力：途中で切れた DXF、グループコードが文字、値が `abc` → throw しないか、文言つきの Error
  - 上限：線 60,001 本 → 文言つきで throw
  - `placeShapes`：`fit` で (0,0)-(800,400) の図が area に入り中央（倍率 0.4875）、y が反転、円弧の角度、文字の高さ ×1.25；`scale` で 1:1、インチ（unitMm 25.4）；点だけ・縦線だけでも NaN にならない
  - 往復：`toDxf`（autocad／jwcad）でサンプルの電源系統図を書き出し → `decodeDxf`→`parseDxf`→`flattenDxf`：文字に `電源系統図`・`サンプル工業株式会社` があり、線の数が書き出した LINE の数と同じ
- [ ] **Step 2〜5:** 落ちる → 実装 → 全テスト → Commit

### Task 3: 画面（DXF読込・下絵のプロパティ・ばらす）

**Files:** Modify `src/ui/app.js`、`src/ui/dialogs.js`、`src/ui/panels.js`、`src/ui/index.template.html`／Create（必要なら）`src/core/dxfin.js` に `explodeDraft`／Test `test/dxfin.test.js`、`test/e2e.mjs`

**Interfaces — Produces:**
- `explodeDraft(item): {items: [置くものの元…], rest: shapes}` — 線 → `line`、折れ線の辺 → `line`（閉じていれば最後の辺も。`fill` の折れ線は rest）、円 → `circle`、文字 → `text`（`rot` は 90° 刻みに丸める。`anchor` が middle・end のときは、文字数×h×0.95 の幅で左端に直す）。円弧は rest
- 画面：`<button data-act="dxfIn">DXF読込</button>`、`<input type="file" id="dxfFile" accept=".dxf">`。ドロップしたファイルが `.dxf` なら読み込みへ（`.dwg` は「DWG は読めません。AutoCAD で DXF（ASCII）で保存してください」）
- 読み込みの画面（設計書 6章）：`#dxLayers`（画層ごとの `<input type="checkbox" data-layer>`＋数）、`[name=dxSize]`（fit／real／scale）＋`#dxScale`、`[name=dxDest]`（new／cur）、読めなかった種類と数。「読み込む」で `commit`
- 下絵のプロパティ：名前（`data-f="name"`）・形の数・`data-pa="explode"`

- [ ] **Step 1: テスト** — `explodeDraft` の単体（線 2・閉じた折れ線 4 点・円・弧・文字 rot 80 → 線 6・円 1・文字 1（rot 90）・rest に弧 1）／e2e：`#dxfFile` に自作の DXF（線・円・文字「制御電源」・画層 2 つ）→ 画面に画層 2 つと数 → 1 つ外して「読み込む」→ 新しいページ（図枠のみ）に下絵 1 つ、SVG に「制御電源」→ ドラッグで動く → 「ばらす」→ 物が増えて下絵が消える → Ctrl+Z 2 回で読み込む前に戻る／`.dwg` を選ぶ → 文言／壊れた DXF → 文言、図面は変わらない
- [ ] **Step 2〜5:** 落ちる → 実装 → ビルド＋e2e → Commit

### Task 4: 仕上げ

- [ ] **Step 1:** 使い方・README（DXF の読み込み、DWG は DXF で保存してから）。`VER = '2.1'`
- [ ] **Step 2:** 全テスト・ビルド・e2e。利用者の DXF（もらえたら）で確かめる。実ファイルはリポジトリに入れない
- [ ] **Step 3:** Commit。別の目のレビュー（ブランチの今回の範囲）を受けて直す
