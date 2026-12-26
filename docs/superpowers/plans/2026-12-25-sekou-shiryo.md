# 施工管理資料ツール Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1つの現場の現場情報・工程表・日報・月報・TODO・図面仕様書・施工資料を、作る／取り込む／直す／出力する単一HTMLのブラウザアプリ（`sekou/index.html`）を作る。

**Architecture:** 既存の `zosaku/`・`denki/` と同じ。計算は `src/core/`（画面なし、`node --test` で確認）、画面は `src/ui/`、`build.mjs`（esbuild）で1つの `index.html` にまとめる。データは IndexedDB（現場の JSON と、取り込んだファイルの Blob を別に持つ）。

**Tech Stack:** JavaScript（ES modules）、esbuild、ExcelJS（xlsx の読み書き）、JSZip（現場ファイル）、Playwright（画面の確認）

**Spec:** `docs/superpowers/specs/2026-12-25-sekou-shiryo-design.md`

## Global Constraints

- 画面・帳票・README は日本語。日付の表示は「yyyy年MM月dd日」、内部は `yyyy-MM-dd`、日時は `yyyy-MM-ddTHH:mm`
- データを外へ送らない（通信するコードを書かない）。ライブラリは同梱する
- 取り込み・改訂・読み込みで、もとのデータを黙って消さない（追加か置き換えを選ぶ／前の版を残す）
- 版は 1 から始まる整数で、表示は「第n版」
- 既存ツールの見た目（`denki/src/ui/style.css` の色・ボタン）に合わせる
- 帳票に出す利用者の文字は、必ず HTML エスケープする

## Review Focus

1. Excel の日付が Date 型・シリアル値・「12/26」「2026年12月26日」など混ざる → どれも日付として読む。読めない値は空にして、行は落とさない（Task 2 のテスト）
2. 工程表の作業が、終了＜開始、表示時間の外、日をまたぐ → 落ちずに、棒は表示範囲で切り、警告を出す（Task 3）
3. 空の現場（作業・日報・TODO・文書が 0 件）→ どの出力も空の表で出る（Task 6・7）
4. 同じ id の現場ファイルを読み込む → 置き換えか、別の現場として追加かを選ぶ。黙って上書きしない（Task 8・9）
5. 利用者の文字に `<`・`&`・改行が入る → 帳票でそのまま文字として出る（Task 6）

---

## File Structure

```
sekou/
  package.json  build.mjs  .gitignore  README.md  index.html（ビルドで作る）
  src/core/
    util.js       日付・時刻・エスケープ・id
    model.js      現場のデータの形、項目の定義、足りない項目を補う
    table.js      CSV、表の見出し探し・列当て、日付や時刻のセルの読み取り、見出しと値の対の読み取り
    schedule.js   工程表：日の並び、棒の位置、警告、その日の作業、ファイル名
    daily.js      日報の時間計算、工事の月報、AL月報、工程表からの下書き
    todo.js       TODO：番号、期限切れ、絞り込み、取り込み
    docs.js       文書：番号、改訂（版）、発行、取り出すときのフォルダ
    templates.js  施工資料の型（施工計画書・施工要領書・作業手順書・作業指示書・KYシート・作業完了報告書）
    report.js     印刷用の HTML（文字列）
    xlsx.js       Excel の書き出し・読み込み（ExcelJS）
    archive.js    現場ファイル（zip）の書き出し・読み込み（JSZip）
  src/ui/
    db.js  ui.js  importer.js  app.js
    tab_info.js  tab_sched.js  tab_daily.js  tab_todo.js  tab_docs.js  help.js
    style.css  index.template.html
  test/core.test.js  test/e2e.mjs
```

## Task 1: 土台（util・model）

**Files:** Create `sekou/package.json`, `sekou/.gitignore`, `sekou/src/core/util.js`, `sekou/src/core/model.js`, `sekou/test/core.test.js`

**Produces:**
- `util.js`: `uid(): string`、`today(): 'yyyy-MM-dd'`、`fmtDate(iso): 'yyyy年MM月dd日'`（空は `''`）、`fmtMD(iso): 'M/d'`、`youbi(iso): '月'…`、`addDays(iso, n)`、`dayDiff(a, b): number`、`toMin('HH:mm'): number`、`esc(s)`、`nl2br(s)`、`num(v): number`
- `model.js`: `INFO_FIELDS: [{k,label,type:'text'|'date'|'area',group}]`、`EQUIP_COLS`、`newStore()`、`newSite(name)`、`normalizeSite(obj)`、`siteLabel(site)`、`TODO_STATUS = ['未着手','対応中','完了','保留']`、`TODO_BUNRUI = ['欠品','追加作業','改造','設計ミス','不良品','懸念','その他']`、`DOC_TYPES = {zumen:[…], shiryo:[…]}`

- [ ] テスト：`fmtDate('2026-12-25') === '2026年12月25日'`、`addDays('2026-12-31',1) === '2027-01-01'`、`normalizeSite({})` が `info`・`schedules`・`daily`・`todos`・`docs`・`issues`・`monthly` を持つ、`esc('<a&b>')`
- [ ] 実装 → `npm test` → コミット

## Task 2: 表の読み取り（table.js）

**Produces:** `parseCSV(text): string[][]`、`toCSV(rows): string`（先頭に BOM、CRLF）、`findHeaderRow(rows, targets): number`、`guessMapping(headers, targets): {[key]: colIndex|-1}`（`targets: [{k,label,alias:[]}]`）、`mapRows(rows, headerIdx, mapping): object[]`（空行は飛ばす）、`parseDateCell(v, baseYear): 'yyyy-MM-dd'|''`、`parseTimeCell(v): 'HH:mm'|''`、`labelPairs(rows, labels): {[key]: string}`

- [ ] テスト：CSV の引用符・改行入りセル。`parseDateCell` に `new Date(2026,11,26)`、`46382`（シリアル値）、`'2026/12/26'`、`'12/26'`（年は baseYear）、`'2026年12月26日'`、`'abc'`→`''`。`parseTimeCell(0.375) === '09:00'`、`'9:00'`、`'9時'`。`guessMapping` が「作業内容」「開始」「終了」を別名込みで当てる。`labelPairs` が見出しの右のセルを取る
- [ ] 実装 → テスト → コミット

## Task 3: 工程表（schedule.js）

**Produces:** `newSchedule(name, unit='hour')` → `{id,name,unit,hourFrom:9,hourTo:18,tasks:[],notes:[],crew:[],created,updated}`、`newTask()`、`scheduleDays(s): string[]`（作業と入場の日付の最小〜最大。空なら `[]`）、`slotsPerDay(s)`、`barRange(s, task, days): {from,to}|null`（列の番号、表示範囲で切る）、`scheduleWarnings(s): string[]`、`tasksOnDate(s, iso): task[]`、`kubunList(s)`、`scheduleFileName(site, s)`、`importTasks(s, records, mode:'add'|'replace')`、定数 `DEFAULT_NOTES`（「作業工程は予定であり、現地の状況により前後する場合があります。」）

- [ ] テスト：2日・時間刻みで 9〜12時の作業が `{from:0,to:3}`、2日目 13〜18時が `{from:13,to:18}`。日をまたぐ作業は1本の範囲。終了＜開始は `null` と警告。8時開始は 9時で切る。日刻みで3日間の作業が `{from:0,to:3}`。`scheduleFileName` が `【工程表】A社_ワイヤ交換_工程表_20261226～28.xlsx`（月をまたぐと `20261230～20270104`）。`importTasks` の add／replace
- [ ] 実装 → テスト → コミット

## Task 4: 日報・月報・TODO（daily.js、todo.js）

**Produces:**
- `daily.js`: `newDaily(date)`、`newWorker()` → `{company,name,from:'09:00',to:'18:00',rest:1,overtime:0,route:'',fare:0,stay:'',allowance:0}`、`workerHours(w): number`、`dailyTotals(d): {people,hours,overtime,fare,byCompany}`、`draftFromSchedule(site, date): string`、`monthlyReport(site, ym): {ym,workDays,manDays,hours,overtime,byCompany,byPerson,rows}`、`alMonthly(sites, name, ym): {rows,totals}`、`personNames(sites): string[]`
- `todo.js`: `newTodo(todos)`（No. は最大＋1）、`isOverdue(t, todayIso)`、`filterTodos(todos, {status,tanto,text})`、`todoStats(todos, todayIso)`、`TODO_TARGETS`、`importTodos(site, records, mode)`

- [ ] テスト：9:00〜18:00・休憩1 が 8 時間。月報が稼働日数・延べ人数・会社別・人別を数える（別の月の日報は入らない）。AL月報が2つの現場の同じ氏名を日付順に並べ、合計が合う。TODO の No. 採番、完了は期限切れにしない、取り込みの add／replace と状態の読み替え（「済」「完了」→完了）
- [ ] 実装 → テスト → コミット

## Task 5: 文書と施工資料（docs.js、templates.js）

**Produces:**
- `docs.js`: `newDoc({group,type,title,no,file,body,tpl})`（版 1）、`autoDocNo(docs, type)`（`図-001` など。種別ごとの頭文字は `DOC_PREFIX`）、`revUp(doc, {date,note,by,file})`（前の版を `history` へ。本文つきは写しを残す）、`allRevs(doc)`、`newIssue(site, {date,to,purpose,docIds,memo,by})`（番号 `発-001`、文書の状態を「発行済」に）、`docFolder(doc)`、`fileIdsOf(site)`
- `templates.js`: `TEMPLATES: {[key]: {name,type,fields:[{k,label,type:'text'|'date'|'area'|'table',cols?}]}}`（keiaku: `keikaku`,`youryou`,`tejun`,`shiji`,`ky`,`kanryo`）、`newBody(key, site, opt)`、`shijiRows(site, sched, date)`

- [ ] テスト：番号が種別ごとに連番。`revUp` で版が 2、`history[0].rev === 1`、前の本文が変わらない。発行で番号・状態・発行した版が残る。`newBody('youryou', site)` の工事概要に客先名・工事名・工期が入る。`shijiRows` が工程表のその日の作業を時刻順に返す
- [ ] 実装 → テスト → コミット

## Task 6: 帳票（report.js）

**Produces:** どれも HTML の文字列を返す：`infoHtml(site)`、`scheduleHtml(site, s)`、`dailyHtml(site, d, kind:'houkoku'|'al')`、`monthlyHtml(site, ym)`、`alMonthlyHtml(sites, name, ym)`、`todoHtml(site, todos)`、`ledgerHtml(site, group)`、`issueHtml(site, issue)`、`docHtml(site, doc)`、`PRINT_CSS`

- [ ] テスト：空の現場でどの関数も例外なく文字列を返す。客先名 `<A&B>` が `&lt;A&amp;B&gt;` で出る。工程表の HTML に区分の行と「1日目」が出る。文書の HTML に「第2版」と改訂履歴が出る
- [ ] 実装 → テスト → コミット

## Task 7: Excel と現場ファイル（xlsx.js、archive.js）

**Produces:**
- `xlsx.js`: `scheduleWorkbook(site, s)`（A4横・1ページに収める・游ゴシック・区分の色帯・ガントの塗り・備考・入場人数と車両）、`todoWorkbook(site)`、`infoWorkbook(site)`、`ledgerWorkbook(site, group)`、`dailyWorkbook(site, d)`、`monthlyWorkbook(site, ym)`、`alMonthlyWorkbook(sites, name, ym)`、`readWorkbook(buf): Promise<[{name, rows}]>`（セルは文字・数・Date。数式は結果、リッチテキストは文字に）、`toBuffer(wb)`
- `archive.js`: `packSite(site, files:[{id,name,data:Uint8Array}]): Promise<Uint8Array>`、`unpackSite(buf): Promise<{site, files}>`

- [ ] テスト：工程表を書き出して読み戻すと、作業名・開始・終了の列が読め、`importTasks` で同じ作業に戻る。TODO も往復。空の現場でも書き出せる。`packSite`→`unpackSite` で JSON とファイルの中身が同じ。zip でない入力は分かる文で例外
- [ ] 実装 → テスト → コミット

## Task 8: 画面の土台（db・ui・importer・app・現場情報・ビルド）

**Files:** Create `src/ui/db.js`, `ui.js`, `importer.js`, `app.js`, `tab_info.js`, `help.js`, `style.css`, `index.template.html`, `build.mjs`

**Produces:**
- `db.js`: `loadStore()`、`saveStore(store)`、`putFile(id, blob)`、`getFile(id)`、`delFile(id)`
- `ui.js`: `h(tag, attrs, ...kids)`、`field(def, obj, onChange)`、`tableEdit({cols, rows, onChange, newRow})`、`dialog({title, body, buttons})`、`toast(msg)`、`download(name, data, mime)`、`pickFile(accept, multiple)`、`printHtml(html, landscape)`
- `importer.js`: `importTable({title, targets, onDone(records, mode)})`（ファイルを選ぶ→シートを選ぶ→見出しの行と列の対応を確かめる→追加／置き換え）
- `app.js`: `ctx = {store, site, save(), render(), files}` を各タブへ渡す。タブは `render(root, ctx)` を持つ

- [ ] 現場の切り替え・新しい現場・名前の変更・削除（確かめる）・保存（zip）・開く（同じ id は置き換え／別の現場を選ぶ）・サンプル
- [ ] 現場情報タブ：入力、Excel／JSON 取り込み（`labelPairs`）、印刷、Excel
- [ ] `npm run build` で `index.html` ができ、ブラウザで開いて現場情報が入力・再読み込みで残る → コミット

## Task 9: 各タブと通しの確認

**Files:** Create `src/ui/tab_sched.js`, `tab_daily.js`, `tab_todo.js`, `tab_docs.js`, `test/e2e.mjs`, `README.md`; Modify 直下の `README.md`

- [ ] 工程表タブ：工程表の選択・追加・複製・削除、刻みと時間帯、作業の表、ガント、備考、入場人数、警告、取り込み、Excel、印刷
- [ ] 日報・月報タブ：日報の一覧と編集、工程表から下書き、作業報告書／AL日報の出力、工事の月報、AL月報
- [ ] TODO タブ：表、絞り込み、期限切れの色、取り込み、Excel・CSV・印刷
- [ ] 図面・仕様書タブ／施工資料タブ（同じ部品）：ファイル取り込み（複数）、型から作る、編集、改訂、履歴、発行、送付状、台帳、ファイルの取り出し（1つ・zip）
- [ ] `test/e2e.mjs`：現場を作る→工程表に作業→日報→月報→TODO→ファイル取り込み→改訂→発行→施工要領書→保存→削除→読み込みで元に戻る。画面の写しを確かめる
- [ ] README（使い方・作り直し方・版の履歴）、直下の README の表に追加 → コミット
