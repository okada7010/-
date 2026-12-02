# 電気図面CAD 段階1（Ver1_0）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 主回路・シーケンス回路を一から描け、相手先番号・目次・改訂・共通ライブラリ・図記号の編集・PDF/DXF/部品表の出力を備えた、単一HTMLのブラウザ電気CAD（Ver1_0）を作る。

**Architecture:** 計算部分（`denki/src/core/`）は画面を持たない純粋な関数で、図面一式データ → 「描画リスト」（線・円・弧・文字などの基本図形の配列）を作る。画面（SVG）・印刷・DXF はすべてこの描画リストを描くだけにする。つながり（ネット）と相手先番号も core で計算する。画面（`denki/src/ui/`）は操作だけを受け持つ。esbuild で1つの HTML にまとめる（`zosaku/` と同じ作り）。

**Tech Stack:** JavaScript（ES modules）、esbuild 0.28（ビルド時のみ）、SVG、Node 22 の `node --test`、Playwright（全体に入っているもの、`NODE_PATH=$(npm root -g)`）。実行時の外部ライブラリなし。

**Spec:** `docs/superpowers/specs/2026-12-02-denki-cad-design.md`（付録A・16章・17章を含む）。見本PDFはリポジトリにない。見た目の手本は付録Aの表。

## Global Constraints

- 単一HTML、オフラインで動く。Edge／Chrome。実行時に外部から何も読まない
- 用紙 A3 横、座標は用紙上の mm（x 右向き、y 下向き。DXF では y を反転）
- 画面・図面の文言は日本語、です・ます調ではなく簡潔な名詞・動詞。図面の日付は「yyyy年MM月dd日」
- 図枠の会社名の既定は「株式会社APT」。他社のロゴ・社名を使わない
- サンプル・テストに見本PDFの客先名・工番を使わない（「サンプル」「○○工業」などの一般名）
- 色は 黒（k）・赤（r）・青（b）の3つだけ
- ツールは電気的な正しさを判定しない。「要確認」は 16.2・16.3 の条件だけ
- 図面一式ファイル `app: 'denkicad'`、ライブラリ `app: 'denkicad-lib'`、どちらも `version: 1`
- 版は `denki/build.mjs` の `VER = '1.0'`。配るファイル名は `電気図面CAD_Ver1_0.html`

## Review Focus

1. 図記号を回転・反転したあとも、端子の位置と線のつながりが正しい（回転した接点に線を引いて、つながる）→ Task 2・4 のテスト
2. 部品をページ間でコピー＆貼り付け・ページを並べ替えたあと、相手先番号が新しい位置に付け直される → Task 5 のテスト
3. 壊れた／別アプリの JSON、古い版のライブラリを開いても落ちず、読めない部分だけ捨てて知らせる → Task 1・7 のテスト
4. 図面一式ファイルだけを、ライブラリのない環境で開いても、独自の図記号・共通部品が同じ形で出る → Task 7 のテスト
5. DXF の日本語が、Jw_cad 向け（Shift_JIS）で文字化けしない（全角の記号・半角カナを含む）→ Task 8 のテスト

---

## File Structure

```
denki/
  package.json, build.mjs, .gitignore, README.md
  src/core/
    model.js     図面一式・ページ・置いたもの・番号・保存/読込（検証）・元に戻す
    geom.js      2D 変換（回転 0/90/180/270・左右反転・平行移動）、外接箱、点と線分
    symbols.js   内蔵の図記号の定義、機器ボックスの生成、図記号→ワールドの図形と端子
    frame.js     図枠（ゾーン・ラダー・表紙）の寸法、位置の求め方、表題欄の図形
    net.js       つながり（端子・線・T字の黒丸・ネット・ページ間接続）、線番、部品移動に線を追従
    xref.js      相手先番号（本体↔付属、ページ間接続）、要確認
    render.js    ページ → 描画リスト（図枠・置いたもの・相手先の枠・黒丸・線番）
    toc.js       表紙の目次の行
    library.js   共通部品・独自図記号（ID と版）、ライブラリファイル、図面への同梱、新しい版に合わせる
    dxf.js       描画リスト → DXF（AutoCAD 向け／Jw_cad 向け）
    sjis.js      Shift_JIS 変換（TextDecoder から逆引き表を作る）
    bom.js       部品表 CSV
    sample.js    サンプルの図面一式
  src/ui/
    index.template.html, style.css
    app.js       全体の状態・ツールの切替・保存・自動保存・キー操作
    view.js      SVG の用紙（拡大・縮小・平行移動、描画リストの描画、クリック位置→mm）
    tools.js     選択・移動・配線・文字・線/四角・改訂▲・置く
    panels.js    ページ一覧・図記号一覧・プロパティ
    symedit.js   図記号の編集画面
    output.js    印刷（PDF）・DXF・部品表の画面
  test/
    core.test.js（Task 1〜8 のテストをここに追記）、e2e.mjs
```

---

### Task 1: 土台と図面データ

**Files:**
- Create: `denki/package.json`, `denki/build.mjs`, `denki/.gitignore`, `denki/src/core/model.js`, `denki/src/core/geom.js`, `denki/test/core.test.js`

**Interfaces:**
- Produces:
  - `newProject(): Project` … `{ app:'denkicad', version:1, info:{name:'無題',customer:'',jobNo:'',model:'',dwgPrefix:'',author:'',date:''}, sheets:[], parts:{}, symbols:{}, seq:1 }`
  - `addSheet(p, {frame:'zone'|'ladder'|'cover', title?}) : Sheet` … `{ id:'s'+n, seqNo:null, dwgNo:'', title, frame, scale:1, buses:[], revisions:[], items:[] }`
  - `addItem(p, sheet, props) : Item`（id を `i`+seq で振る）
  - Item の形（`t` で種類）：`sym {sym, x, y, rot, mir, tag, part, attrs, color}`／`wire {pts:[[x,y]..], no, size, style:'solid'|'dash'|'shield'|'twist', color, showNo}`／`conn {x, y, rot, signal, color}`／`text {x, y, text, h, rot, color, box}`／`line {x1,y1,x2,y2,dash,color}`／`rect {x,y,w,h,dash,color}`／`circle {cx,cy,r,dash,color}`／`rev {x, y, no}`
  - `sheetNo(p, sheet): number`（`seqNo` があればそれ、なければ並び順＋1）
  - `serializeProject(p): string`、`parseProject(text): {project, dropped: number}`（`app` 違いは `Error('電気図面CADのファイルではありません')`、形の崩れた item は捨てて数える）
  - `class History { push(state); undo(cur); redo(cur); canUndo; canRedo }`（上限 200、`zosaku/src/core/model.js` と同じ振る舞い）
  - geom: `xform({x,y,rot,mir}, [px,py]) : [x,y]`（反転→回転→平行移動の順。rot は時計回り、y 下向き）、`bboxOf(points)`, `distPointSeg(p, a, b)`, `onSegment(p, a, b, eps=0.01)`

- [ ] **Step 1:** `zosaku/package.json`・`build.mjs`・`.gitignore` を写して `denki/` を作る（name `denki-cad`、依存は esbuild のみ、`test` は `node --test test/*.test.js`、build は `src/ui/app.js` を束ね `index.html` に出す、`__VER__` を `1.0` に置換）。`npm install`
- [ ] **Step 2: 失敗するテストを書く**（`test/core.test.js`）
  - `newProject と addSheet：ページの番号は並び順、seqNo で上書きできる`（3枚追加→`sheetNo` が 1,2,3、2枚目に `seqNo=11` → 11）
  - `addItem：id が重複しない`
  - `serialize→parse で同じ内容`、`parseProject：別アプリは読まない`、`parseProject：座標が数値でない item は捨てて dropped に数える`、`parseProject：seq は既存の id より大きくなる`
  - `History：元に戻す・やり直し・新しい操作でやり直しが消える`
  - `xform：rot 90 で [10,0] が [0,10]`、`xform：mir で x が反転してから回る（mir+rot 90 で [10,0] → [0,-10]）`、`onSegment：線分の途中・端・外`
- [ ] **Step 3:** `npm test` が「関数がない」で失敗することを確認
- [ ] **Step 4:** `model.js`・`geom.js` を実装
- [ ] **Step 5:** `npm test` が全部通る
- [ ] **Step 6:** コミット `電気図面CAD：土台と図面データ`

### Task 2: 内蔵の図記号

**Files:**
- Create: `denki/src/core/symbols.js`
- Test: `denki/test/core.test.js`（追記）

**Interfaces:**
- Consumes: `xform`（Task 1）
- Produces:
  - `SymbolDef = { id, name, cat, role:'body'|'acc'|'solo', prefix, shapes:[Shape], pins:[{name,x,y}], tagPos:{x,y,anchor}, refPos:{x,y,anchor}, version:1, custom:false }`
  - `Shape = {k:'line',x1,y1,x2,y2} | {k:'rect',x,y,w,h} | {k:'circle',cx,cy,r} | {k:'arc',cx,cy,r,a0,a1} | {k:'poly',pts} | {k:'text',x,y,s,h,anchor}`（座標は図記号の原点からの mm。`s` に `{tag}` を書くと記号に置き換わる）
  - `BUILTIN: {[id]: SymbolDef}`。id と分類・役割・記号の頭：
    - 接点・スイッチ：`relay_a`(acc,CR)、`relay_b`(acc,CR)、`mc_main1`(acc,MC)、`mc_main3`(acc,MC、端子6)、`pb_a`(solo,PB)、`pb_b`(solo,PB)、`sel_sw`(solo,SS)、`ls_a`(solo,LS)、`ls_b`(solo,LS)、`timer_a`(acc,TR)、`thr_b`(acc,THR)
    - コイル・表示：`coil`(body,CR)、`mc_coil`(body,MC)、`timer_coil`(body,TR)、`thr_heater`(body,THR、端子6)、`brake`(solo,BR)、`lamp`(solo,PL)、`buzzer`(solo,BZ)、`fan`(solo,FAN)
    - 電源・保護：`nfb2`(solo,NFB)、`nfb3`(solo,NFB)、`cp`(solo,CP)、`fuse`(solo,F)、`trans`(solo,TR、端子4)、`ground`(solo,'')
    - 機器：`motor3`(solo,M、端子 U V W E)、`resistor`(solo,R)、`diode`(solo,D)、`capacitor`(solo,C)、`surge`(solo,SK)
    - 端子・接続：`terminal`(solo,''、◎、端子1)、`node`(solo,''、○、端子1)
  - 形は付録Aどおり：a接点 ─○ ○─、b接点はそれに斜線、主接点 ─┤├─、コイルは丸に `{tag}`。横向きの2端子部品は端子を (−5,0) と (5,0)、刻み 2.5mm の上に端子が乗る
  - `makeBoxSymbol({id, name, left:[名前], right:[名前], top?:[名前], bottom?:[名前], w?}) : SymbolDef`（機器ボックス。端子の間隔 5mm、箱の外側に端子、端子名を箱の内側に書く。role 'solo'）
  - `symbolWorld(def, inst) : {shapes:[Shape(ワールド座標、text は回転角つき)], pins:[{name,x,y}]}`

- [ ] **Step 1: 失敗するテストを書く**
  - `BUILTIN：全部の図記号の端子が 2.5mm の刻みに乗る`
  - `BUILTIN：role と prefix が上の表どおり`（`coil` は body/CR、`relay_a` は acc/CR、`pb_a` は solo）
  - `symbolWorld：relay_a を rot 90 で置くと端子が縦に並ぶ`（x 同じ、y が 10 離れる）
  - `symbolWorld：{tag} が記号に置き換わる`
  - `makeBoxSymbol：左3・右3の端子名と位置、箱が端子名を全部囲む`
- [ ] **Step 2:** 失敗を確認 → **Step 3:** 実装 → **Step 4:** 通る → **Step 5:** コミット `電気図面CAD：内蔵の図記号`

### Task 3: 図枠と位置

**Files:**
- Create: `denki/src/core/frame.js`
- Test: 追記

**Interfaces:**
- Produces:
  - 定数：`SHEET = {w:420, h:297}`、`BORDER = {x:10, y:10, w:400, h:277}`、`TITLE_H = 22`（下辺の表題欄の帯）、ゾーン 列8×行5（A〜E）、ラダー 1列16行×2列、行の間隔 `LADDER_PITCH = 14`、最初の行 `LADDER_Y0 = 24`、左列の母線 x = 32・172、右列の母線 x = 232・372（行番号は 18 と 218、説明欄は母線の右）
  - `locate(sheet, x, y) : string` … ゾーン枠 `'3D'`、ラダー枠 `'07'`（右列は 16〜31）、表紙 `''`
  - `frameShapes(project, sheet) : Prim[]`（Task 6 の描画リストの形。外枠・区切り・列番号/行記号 or 行番号・母線（`sheet.buses` の名前を上に書く）・表題欄）
  - 表題欄：付録A の並び。改訂欄は新しい順に3行（表紙6行）、会社名は `opts.company ?? '株式会社APT'`、日付は「yyyy年MM月dd日」に整形 `fmtDate('2026-12-02') === '2026年12月02日'`
  - `ladderLineY(i) : number`（行 i の y）

- [ ] **Step 1: 失敗するテストを書く**
  - `locate：ゾーン枠の左上の区画は 1A、右下は 8E`
  - `locate：ラダー枠の左列の最初の行は 00、右列の最初は 16、行の間は近い方`
  - `frameShapes：表題欄に客先・図面名称・工番・図面番号・番地の文字が出る`（文字の `s` を集めて含むことを確かめる）
  - `frameShapes：改訂が5件あると、新しい順に3件だけ出る（表紙は6件まで）`
  - `fmtDate：yyyy年MM月dd日`
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る → コミット `電気図面CAD：図枠と位置`

### Task 4: つながりと線番

**Files:**
- Create: `denki/src/core/net.js`
- Test: 追記

**Interfaces:**
- Consumes: `symbolWorld`、`onSegment`
- Produces:
  - `sheetPins(project, sheet) : [{itemId, pin, x, y}]`（独自図記号は `project.symbols`、なければ `BUILTIN`）
  - `junctions(project, sheet) : [[x,y]]` … 線の端が別の線の途中に乗る点（T字）と、3本以上が集まる点。単なる交差は含めない
  - `buildNets(project) : {nets:[{id, items:Set<itemId>, pins:[...], no:string|null, sheets:Set}], netOf:Map<wireItemId, netId>, warnings:[{kind:'dupNo', no, nets}]}` … 同じページで端点が端子・別の線の点や線上にあればつなぐ。ページ間接続（`conn`）は同じ `signal` 同士をつなぐ。ネットの線番は、その中の線の `no`（空でないもの）。2種類以上あれば先のものを採り `warnings` に `kind:'conflict'`
  - `setWireNo(project, wireId, no)`：その線のネットの全部の線の `no` を書き換える
  - `followPins(project, sheet, movedIds:Set, dx, dy)`：動かす部品の端子に端が乗っている線（動かす対象でないもの）の、その端点を一緒に動かし、隣の点を縦横に保つよう1点だけ直す（端の線分が縦なら隣の点の x、横なら y を合わせる）

- [ ] **Step 1: 失敗するテストを書く**
  - `buildNets：端子と線の端がつながる`、`buildNets：線の端が別の線の途中に乗るとつながり、junctions に出る`、`buildNets：交差しただけの線はつながらず、黒丸もない`
  - `buildNets：rot 90 の relay_a の端子に引いた線がつながる`（Review Focus 1）
  - `buildNets：別ページの同じ信号名のページ間接続は同じネット`
  - `setWireNo：同じネットの全部の線が同じ線番になる`、`buildNets：別ネットに同じ線番があると dupNo`
  - `followPins：部品を右に 10 動かすと、端子につながる線の端も 10 動き、線は縦横のまま`
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る → コミット `電気図面CAD：つながりと線番`

### Task 5: 相手先番号

**Files:**
- Create: `denki/src/core/xref.js`
- Test: 追記

**Interfaces:**
- Consumes: `locate`、`sheetNo`、図記号の `role`
- Produces:
  - `buildXref(project) : { byItem: Map<itemId, {self:{page,pos}, refs:[{page,pos}]}>, warnings:[{kind:'noBody'|'dupBody', tag, items}] }`
    - body の `refs` は同じ `tag` の acc の位置（ページ番号→位置の順に並べる）
    - acc の `refs` は同じ `tag` の body の位置（1件）
    - conn の `refs` は同じ `signal` の別の conn の位置
    - solo は対象外
  - `fmtRef({page,pos}) : string` … `'13-07'`
  - 位置 `pos` は `locate(sheet, 部品の原点)`、`page` は `sheetNo`

- [ ] **Step 1: 失敗するテストを書く**
  - `buildXref：コイル CR3 と2ページにある接点 CR3 が互いを指す`
  - `buildXref：接点を別のページにコピーすると、コイル側の一覧に増える`（Review Focus 2）
  - `buildXref：ページを並べ替えると番号が付け直される`（Review Focus 2）
  - `buildXref：コイルのない接点は noBody、同じ記号のコイル2つは dupBody、押しボタンには何も出さない`
  - `buildXref：ページ間接続 R5 は相手のページ・位置を指す`
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る → コミット `電気図面CAD：相手先番号`

### Task 6: 描画リストと目次

**Files:**
- Create: `denki/src/core/render.js`, `denki/src/core/toc.js`
- Test: 追記

**Interfaces:**
- Consumes: Task 2〜5 のすべて
- Produces:
  - `Prim = {k:'line'|'poly'|'rect'|'circle'|'arc'|'text', ...座標, layer:'frame'|'symbol'|'wire'|'text'|'aux'|'rev', color:'k'|'r'|'b', dash?:bool, fill?:bool, itemId?}`（text は `{x,y,s,h,rot,anchor:'start'|'middle'|'end'}`）
  - `renderSheet(project, sheet, ctx={nets,xref}) : Prim[]` … 図枠＋置いたもの＋次の付けもの：
    - body の右に refs の2段の枠（上段ページ・下段位置、幅 6mm×高さ 3.5mm×2段、横に並べる）、続けて `attrs.型式` があれば文字
    - acc の上に `fmtRef`
    - conn の外側に2段の枠
    - 黒丸（junctions、半径 0.8、fill）
    - 線番（`showNo` の線の最初の線分の中点の上）、太さ注記（`size`）
    - 線の種類：shield は破線の楕円を線の中ほどに、twist はねじれの形（サイン曲線の poly）
    - 改訂▲（一辺 5mm の三角形＋番号）
    - 要確認の部品に赤い破線の丸（layer 'aux'。印刷・DXF では出さないよう `screenOnly:true`）
  - `tocRows(project) : [{item, title, dwgNo, page, rev}]`（表紙以外のページを並び順に。`rev` は最新の改訂番号か空）
  - 表紙ページの `renderSheet` は目次の表（項目・題名・図面番号・番地・△ の5列、15行×2段）と、図面一式の名称・客先・工番を中央に描く

- [ ] **Step 1: 失敗するテストを書く**
  - `renderSheet：コイルの右に相手先の2段の枠と、ページ番号・位置の文字`
  - `renderSheet：接点の上に 13-07 形式の文字`
  - `renderSheet：T字の分岐に黒丸が1つ、交差には出ない`
  - `renderSheet：赤の線は color r の prim になる`
  - `renderSheet：要確認の丸は screenOnly`
  - `tocRows：表紙を除いた並び順、最新の改訂番号`
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る → コミット `電気図面CAD：描画リストと目次`

### Task 7: 共通ライブラリと独自図記号

**Files:**
- Create: `denki/src/core/library.js`
- Test: 追記

**Interfaces:**
- Consumes: `SymbolDef`、`makeBoxSymbol`、Project
- Produces:
  - `PartDef = { id, version, name, sym, prefix, attrs:{}, box?:{left,right,top,bottom} }`（`box` があれば `makeBoxSymbol` で図記号を作る）
  - `newLibrary() : {app:'denkicad-lib', version:1, company:'株式会社APT', people:[], frameLabels:{}, parts:{}, symbols:{}}`
  - `parseLibrary(text) : {lib, dropped}`、`serializeLibrary(lib)`
  - `validateSymbol(def) : string[]`（エラー文。id 空・shapes 空・座標が数値でない・端子名の重複）
  - `registerSymbol(lib, def)`：同じ id があれば `version+1`
  - `registerPartFromItem(lib, project, item, {id, name}) : PartDef`（置いた部品の図記号・記号の頭・属性から作る。同じ id なら version+1）
  - `embedUsed(project, lib)`：図面一式で使っている独自図記号・共通部品の定義を `project.symbols`・`project.parts` に写す（保存の前に呼ぶ）
  - `resolveSymbol(project, id) : SymbolDef|null`（`project.symbols` → `BUILTIN` の順。ライブラリは見ない）
  - `outdated(project, lib) : [{kind:'part'|'symbol', id, have, latest}]`、`updateToLatest(project, lib, ids)`

- [ ] **Step 1: 失敗するテストを書く**
  - `registerSymbol：同じ id で登録し直すと version が上がる`
  - `validateSymbol：shapes なし・端子名の重複はエラー`
  - `embedUsed→serialize→parse：ライブラリのない状態でも独自図記号の形と端子が同じ`（Review Focus 4）
  - `outdated と updateToLatest：新しい版を選んだときだけ置き換わる。置いた部品の attrs の手直しは残る`
  - `parseLibrary：別アプリ・壊れた JSON はエラー、形の崩れた部品は捨てて数える`（Review Focus 3）
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る → コミット `電気図面CAD：共通ライブラリと独自図記号`

### Task 8: 出力（DXF・部品表）

**Files:**
- Create: `denki/src/core/dxf.js`, `denki/src/core/sjis.js`, `denki/src/core/bom.js`
- Modify: `docs/superpowers/specs/2026-12-02-denki-cad-design.md` 11章の DXF の行（下の決め事に合わせる）
- Test: 追記

**Interfaces:**
- Consumes: `renderSheet`、Prim
- Produces:
  - `toDxf(sheetsPrims:[{name, prims}], {target:'autocad'|'jwcad'}) : Uint8Array`
    - どちらも DXF R12（`$ACADVER AC1009`）。`screenOnly` の prim は出さない。y は `297 - y`。複数ページは x 方向に 440mm ずつずらして1ファイルに並べる
    - 画層：FRAME・SYMBOL・WIRE・TEXT・AUX・REV。色：k→7、r→1、b→5。破線は線種 DASHED（TABLES に LTYPE を定義）
    - 文字：TEXT（高さ h、回転、anchor は 72 グループ）。autocad は日本語を `\U+XXXX` に置き換えた ASCII、jwcad は `$DWGCODEPAGE ANSI_932` で Shift_JIS のバイト
    - poly は POLYLINE/VERTEX/SEQEND、arc は ARC（角度は y 反転に合わせて付け直す）
  - `encodeSjis(str) : Uint8Array`（`new TextDecoder('shift_jis')` で 0x8140〜0xFCFC と半角カナを総当たりに復号して逆引き表を一度だけ作る。表にない文字は `?`）
  - `bomRows(project) : [{tag, name, model, maker, qty, pages}]`（sym の item を記号ごとにまとめる。solo・body を数え、acc は数えない）、`bomCsv(rows) : string`（BOM 付き UTF-8、CRLF、式の注入を防ぐ：zosaku の `cutlistCsv` と同じ）

- [ ] **Step 1: 失敗するテストを書く**
  - `toDxf：SECTION/ENTITIES/EOF があり、線の数が prim の数と合う`
  - `toDxf：y が反転する（y=10 の線が 287 になる）`
  - `toDxf autocad：日本語「昇降」が \U+6607\U+964D になり、ファイルが ASCII だけ`
  - `toDxf jwcad：「昇降」「ｱｲ」「㎜」が Shift_JIS のバイトになり、TextDecoder で戻すと同じ文字`（Review Focus 5）
  - `toDxf：screenOnly は出ない`
  - `bomRows：同じ記号は1行、接点は数えない、使っているページの一覧`
  - `bomCsv：BOM 付き・CRLF・=で始まる値に ' を付ける`
- [ ] **Step 2〜5:** 失敗確認 → 実装 → 通る
- [ ] **Step 6:** 設計書 11章の DXF の行を「どちらも R12。AutoCAD 向けは日本語を \U+ の形で、Jw_cad 向けは Shift_JIS」に直す。コミット `電気図面CAD：DXF と部品表`

### Task 9: 作図画面

**Files:**
- Create: `denki/src/ui/index.template.html`, `style.css`, `app.js`, `view.js`, `tools.js`, `panels.js`, `denki/test/e2e.mjs`
- Modify: `denki/build.mjs`（CSS・テンプレートの差し込み。zosaku と同じ）

**Interfaces:**
- Consumes: core のすべて
- Produces: `window.__denki = { S, view, A, history, refresh }`（e2e 用。zosaku と同じ流儀）。`S.project`、`S.sheetId`、`S.sel:Set`、`S.tool`、`S.lib`
- 画面：設計書 6章の配置。用紙は SVG（viewBox 0 0 420 297）。拡大・縮小（ホイール）、平行移動（右ドラッグ・中ドラッグ）、「全体」
- 毎回の描き直しは `renderSheet` の結果を SVG に置き換える（`itemId` を data 属性に持たせ、クリック判定に使う）
- ツール：選択（クリック・Shift 追加・範囲選択）、移動（ドラッグ。刻み 2.5／5mm、`followPins` を呼ぶ）、置く（図記号一覧から選んでクリック、R で回転、M で反転、Esc で中止）、配線（クリックで点、縦横を基本、端子・線に吸着、ダブルクリック／Enter で終わる）、文字、線・四角・円、改訂▲（置くと、そのページの改訂の行を1つ足すかを聞く）、ページ間接続
- 編集：削除、複製、コピー・貼り付け（ページをまたぐ）、元に戻す・やり直し、色（黒・赤・青）
- プロパティ：記号・属性（型式・メーカー・定格は既定の項目、ほかは自由に足せる）・線番（`setWireNo`）・太さ・線の種類・文字・ページの値（番地・図面番号・題名・枠・母線の名前・改訂の行）・図面一式の情報
- 図記号一覧：分類ごとに開閉、名前・記号の頭で絞り込む検索欄、ライブラリの共通部品も同じ一覧に出す
- ページ一覧：追加（枠を選ぶ）・複製・並べ替え（上へ・下へ）・削除
- 保存：JSON に書き出し（`embedUsed` してから）、開く（ボタン・ドロップ）、自動保存（localStorage `denkicad.autosave.v1`）、要確認の一覧（クリックでそのページ・部品へ）

- [ ] **Step 1: 失敗する e2e を書く**（`test/e2e.mjs`、zosaku の e2e と同じ書き方）
  - 新規 → ラダー枠のページを足す → コイル `coil` を置き記号 CR3 → 接点 `relay_a` を置き記号 CR3 → 母線から接点・コイルへ配線 → 接点の上に `1-` で始まる相手先の文字、コイルの右に相手先の枠
  - 接点を R で回転して置き、配線がつながる（線番を付けると両方の線に出る）
  - 部品をドラッグで動かすと、つながる線の端が付いてくる
  - Ctrl+Z で戻る、保存→再読み込みで同じページ数・部品数、コンソールエラーなし
- [ ] **Step 2:** `npm run build && NODE_PATH=$(npm root -g) node test/e2e.mjs` が失敗する
- [ ] **Step 3:** 画面を実装
- [ ] **Step 4:** e2e が通る。`npm test` も通る
- [ ] **Step 5:** 画面を撮って見た目を確かめる（付録Aの書き方に近いか、文字が重ならないか、明暗の配色）
- [ ] **Step 6:** コミット `電気図面CAD：作図画面`

### Task 10: 図記号の編集画面とライブラリ

**Files:**
- Create: `denki/src/ui/symedit.js`
- Modify: `denki/src/ui/app.js`, `panels.js`, `style.css`, `test/e2e.mjs`

**Interfaces:**
- Consumes: `validateSymbol`、`registerSymbol`、`registerPartFromItem`、`parseLibrary`・`serializeLibrary`、`outdated`・`updateToLatest`、`makeBoxSymbol`
- 編集画面：全画面の重ね表示。格子 0.5mm／1mm、拡大表示。道具：線・四角・円・弧（中心・半径・角度を数値で）・文字（`{tag}` を挿入するボタン）・端子（名前を付ける）・選択/移動/削除。右に id・名前・分類・役割（本体／付属／単独）・記号の頭・記号の文字の位置・相手先の文字の位置。「内蔵の図記号を写して始める」。保存で `validateSymbol` のエラーを出す／なければ `registerSymbol` して図記号一覧に出す
- 機器ボックスの作成：左・右・上・下の端子名を1行ずつ入力 → `makeBoxSymbol` → 登録
- 共通部品として登録：置いた部品を右クリック（またはプロパティのボタン）→ id・名前 → `registerPartFromItem`
- ライブラリ：読み込む（`parseLibrary`、localStorage `denkicad.library.v1` に残す）、書き出す（`電気図面CAD_共通ライブラリ_yyyyMMdd.json`）。図面を開いたとき `outdated` があれば「新しい版があります」と一覧を出し、選んだものだけ `updateToLatest`
- 図枠の設定（会社名・表題欄の見出し）をライブラリから読む

- [ ] **Step 1: 失敗する e2e を書く**
  - 編集画面で 線2本・円1つ・端子2つ（名前 1・2）を描き、id `my_relay`・役割 付属・記号の頭 CR で保存 → 図記号一覧に出る → 置ける → 配線がつながる
  - 端子名が重複していると保存できず、エラー文が出る
  - 機器ボックス（左 R S T、右 U V W）を作って置き、端子に配線できる
  - ライブラリを書き出し → 新規の状態（localStorage を消す）で図面一式を開くと、独自図記号が同じ形で出る（Review Focus 4）
- [ ] **Step 2〜4:** 失敗確認 → 実装 → 通る（`npm test` も）
- [ ] **Step 5:** コミット `電気図面CAD：図記号の編集画面とライブラリ`

### Task 11: 出力画面・表紙・サンプル・仕上げ

**Files:**
- Create: `denki/src/ui/output.js`, `denki/src/core/sample.js`, `denki/README.md`
- Modify: `app.js`, `panels.js`, `test/core.test.js`, `test/e2e.mjs`

**Interfaces:**
- Consumes: `renderSheet`、`toDxf`、`bomRows`・`bomCsv`、`tocRows`
- 印刷（PDF）：ページを選ぶ画面（全部／チェックで選ぶ）→ 印刷用の要素に1ページ1枚の SVG（420mm×297mm、`screenOnly` を除く）を並べ、`@page { size: A3 landscape; margin: 0 }` で `window.print()`。案内「プリンターで『PDFに保存』を選ぶと PDF になります」
- DXF：ページを選ぶ・相手（AutoCAD 向け／Jw_cad 向け）を選ぶ → `電気図面CAD_図面一式名_yyyyMMdd.dxf`
- 部品表：表で見せ、CSV で保存
- 表紙：ページを足すときに「表紙・目次」を選べる。目次は自動
- `buildSample() : Project` … 名称「サンプル_昇降インバータ更新」、客先「サンプル工業」。ページ：表紙・目次／電源回路（ゾーン枠：ELB・NFB×3・トランス・電源ユニット）／昇降モータ回路（ゾーン枠：入力リアクトルの機器ボックス、インバータの機器ボックス R S T U V W PA PB、回生ユニット、モーター、ブレーキ、ページ間接続 R1 S1 T1）／制御回路（ラダー枠：母線 R1/S1、押しボタン・接点・コイル CR1〜CR3・MC・ランプ・ブザー、相手先番号が出る組合せ）。改訂を1件（▲1）入れる。初めて開いたとき、自動保存がなければこれを開く
- 「使い方」画面：作図の流れ、キー操作、図記号の登録とライブラリの共有、出力、注意（電気的な正しさ・法令の判断は有資格者が行う）

- [ ] **Step 1: 失敗するテストを書く**
  - core：`buildSample：要確認が出ない`、`buildSample：保存→読込で同じ`、`buildSample：全部のページの描画リストが作れて、DXF（両方）が作れる`
  - e2e：サンプルが開く → 表紙の目次に3ページが並ぶ → DXF（AutoCAD 向け・Jw_cad 向け）をダウンロードでき、中身に `ENTITIES` がある → 部品表 CSV が BOM 付き → 印刷用の要素に選んだページ数の SVG ができる → コンソールエラーなし
- [ ] **Step 2〜4:** 失敗確認 → 実装 → 通る（`npm test`、`npm run build`、e2e、既存の `zosaku` と `anken` のテストも）
- [ ] **Step 5:** 画面を撮って確かめる（表紙・ゾーン枠・ラダー枠・印刷の見た目、ダークモード）
- [ ] **Step 6:** README（できること・開き方・作り直し方・データの約束・版の履歴）。コミット `電気図面CAD Ver1.0`。push、PR #7 の説明に電気図面CAD を追記
