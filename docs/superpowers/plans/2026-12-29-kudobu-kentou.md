# 駆動部検討ツール Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 取り合い比較・チェーンと軸・車輪とレールの検討と計算書を、1つの HTML（`kudo/index.html`）で行う。

**Architecture:** 計算は `src/core/`（画面なし、`node --test`）、画面は `src/ui/`、`build.mjs`（esbuild）で1つにまとめる。見た目と部品は `sekou/` から要る分だけ写す。

**Tech Stack:** JavaScript（ES modules）、esbuild、Playwright

**Spec:** `docs/superpowers/specs/2026-12-29-kudobu-kentou-design.md`

## Global Constraints

- 画面・帳票・README は日本語。日付は「yyyy年MM月dd日」
- 外へ送らない。客先名・案件の情報を、リポジトリに入れない
- 値が足りない判定は `none`。`ok` にしない
- 利用者の文字は、帳票でエスケープする

## Review Focus

1. 0・負の数・空欄 → 未確認か入力の誤り。NaN や Infinity を画面に出さない（Task 1）
2. 荷重の位置が軸受の間の外 → 入力の誤り（Task 1）
3. 荷なしのほうが空滑りしやすい → 両方を見て、悪いほうを出す（Task 2）
4. 取付方式の違う候補 → 寸法を比べず「要改造」（Task 3）
5. 壊れた・別のツールの JSON を開く → 知らせるだけで、今のデータは変えない（Task 4）

判定の形（全 Task 共通）：`{ id, group, name, st, value, unit, limit, op, formula, sub, note, need: [{ label, who }] }`

### Task 1: 共通の計算とチェーン・軸
**Files:** Create `kudo/src/core/{calc,tables,chain}.js`、Test `kudo/test/core.test.js`
**Produces:** `checkOf(def)`、`shaftChecks(p)`、`keyChecks(p)`、`bearingChecks(p)`、`chainChecks(b): Check[]`
- [x] テスト：#80 Z12 のピッチ円径 98.14mm、10リンク 257.81mm の伸び 1.5%、両持ち中央の M＝FL/4、L10h の手計算値、空欄・0・範囲外
- [x] 実装し、`npm test` が通る → コミット

### Task 2: 車輪・レール
**Files:** Create `kudo/src/core/wheel.js`
**Produces:** `wheelChecks(a): Check[]`、`hertzLine`、`hertzPoint`
- [x] テスト：輪重の和＝全重量、線接触 0.418√(FE/bR)、球と平面の点接触の厳密解、浮き上がり、荷なしの空滑り
- [x] 実装 → テスト → コミット

### Task 3: 取り合い
**Files:** Create `kudo/src/core/fit.js`
**Produces:** `fitChecks(c): { cand, rows: Check[] }[]`
- [x] テスト：一致・芯高の差・余裕・質量・取付方式の違い・空欄の担当（現地／メーカー）
- [x] 実装 → テスト → コミット

### Task 4: 案件・まとめ・計算書
**Files:** Create `kudo/src/core/{model,summary,report,undo}.js`
**Produces:** `newProject`、`normalize`、`parseFile`、`summarize(p)`、`measureList(p)`、`reportHtml(p)`
- [x] テスト：数え方、採寸リストの重なりを除く、壊れた JSON、エスケープ → 実装 → コミット

### Task 5: 画面・組み立て・README
**Files:** Create `kudo/src/ui/*`、`kudo/build.mjs`、`kudo/test/e2e.mjs`、`kudo/README.md`、Modify `README.md`
- [x] e2e：はじめに → サンプル → 入力で判定が変わる → 元に戻す → 再読み込みで残る → 保存と読み込み → 計算書 → 幅390pxで横にはみ出さない → コンソールのエラー0
- [x] 画面を撮って目で見る → コミット
