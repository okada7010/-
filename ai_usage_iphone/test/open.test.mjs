// ai_usage_open.js（タップで使用量のページを開くウィジェット）のテスト（node --test で実行）
import test from "node:test";
import assert from "node:assert/strict";
import { load, texts, OPEN_SCRIPT_PATH } from "./scriptable_mock.mjs";

const CLAUDE = "https://claude.ai/settings/usage";
const GEMINI = "https://gemini.google.com/usage";
const open = (opt = {}) => load(Object.assign({ script: OPEN_SCRIPT_PATH }, opt));
// 木の中から、タップ先（url）の付いた部品を集める
const links = (node, acc = []) => {
  if (node.url) acc.push(node.url);
  for (const c of node.children || []) links(c, acc);
  return acc;
};

test("中・大：Claude と Gemini のボタンが並び、それぞれのページが開く", async () => {
  for (const family of ["medium", "large", "extraLarge"]) {
    const r = await open({ run: true, config: { widgetFamily: family } });
    assert.deepEqual(links(r.out.widget), [CLAUDE, GEMINI], family);
    const t = texts(r.out.widget);
    assert.ok(t.includes("Claude") && t.includes("Gemini"));
    assert.equal(r.out.widget.url, undefined);       // 全体のタップ先は付けない（ボタンを優先）
    assert.equal(r.out.completed, true);
  }
});

test("小：Parameter で決めたページを、ウィジェット全体で開く", async () => {
  const c = await open({ run: true, config: { widgetFamily: "small" }, param: "claude" });
  assert.equal(c.out.widget.url, CLAUDE);
  assert.ok(texts(c.out.widget).includes("Claude"));
  const g = await open({ run: true, config: { widgetFamily: "small" }, param: " Gemini " });
  assert.equal(g.out.widget.url, GEMINI);
});

test("小：Parameter が空・知らない名前なら、タップ先を付けず「タップして選ぶ」と出す", async () => {
  for (const param of [undefined, "", "chatgpt"]) {
    const r = await open({ run: true, config: { widgetFamily: "small" }, param });
    assert.equal(r.out.widget.url, undefined);
    assert.ok(texts(r.out.widget).includes("タップして選ぶ"));
  }
});

test("ロック画面：Parameter のページを開く。なければ選ぶ画面へ", async () => {
  const g = await open({ run: true, config: { widgetFamily: "accessoryRectangular" }, param: "gemini" });
  assert.equal(g.out.widget.url, GEMINI);
  assert.deepEqual(texts(g.out.widget), ["Gemini", "使用量を開く"]);
  const n = await open({ run: true, config: { widgetFamily: "accessoryCircular" } });
  assert.equal(n.out.widget.url, undefined);
});

test("アプリ内：選んだページを Safari で開く。やめたら何も開かない", async () => {
  const app = { runsInApp: true, runsInWidget: false };
  const c = await open({ run: true, config: app, sheetAnswer: 0 });
  assert.deepEqual(c.out.opened, [CLAUDE]);
  assert.deepEqual(c.out.alerts[0].actions, ["Claude の使用量", "Gemini の使用量"]);
  const g = await open({ run: true, config: app, sheetAnswer: 1 });
  assert.deepEqual(g.out.opened, [GEMINI]);
  const none = await open({ run: true, config: app });
  assert.deepEqual(none.out.opened, []);
  assert.equal(none.out.widget, null);
});

test("ページの URL は https の公式ページだけ", async () => {
  const { api } = await open();
  assert.deepEqual(JSON.parse(JSON.stringify(api.CFG.pages.map((p) => p.url))), [CLAUDE, GEMINI]);
  assert.equal(api.pageOf("CLAUDE").key, "claude");
  assert.equal(api.pageOf(null), null);
});
