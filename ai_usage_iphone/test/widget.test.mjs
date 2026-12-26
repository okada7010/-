// ai_usage_widget.js のテスト（node --test で実行）
// 時刻は日本時間で固定する（PC と iPhone が同じ時間帯にある前提のため）
process.env.TZ = "Asia/Tokyo";
import test from "node:test";
import assert from "node:assert/strict";
import { load, texts, fixedDate, sample } from "./scriptable_mock.mjs";

const NOW = "2026-12-26T14:35:00+09:00";
const at = (iso) => new Date(iso);
// スクリプトは別の実行環境で動くので、返ってきた値は、ただのデータに直してから比べる
const plain = (x) => JSON.parse(JSON.stringify(x));

test("parseUsage：ai_usage.json も usage.js も読める。壊れた中身は null", async () => {
  const { api } = await load();
  const json = JSON.stringify(sample());
  assert.equal(api.parseUsage(json).updated, "2026-12-26 14:32:10");
  assert.equal(api.parseUsage("\uFEFFwindow.AI_USAGE = " + json + ";\n").claude.limits.length, 3);
  assert.equal(api.parseUsage('{"claude": {"lim'), null);
  assert.equal(api.parseUsage("<html>ログインしてください</html>"), null);
  assert.equal(api.parseUsage('{"other": 1}'), null);
  assert.equal(api.parseUsage("[1,2]"), null);
  assert.equal(api.parseUsage(undefined), null);
});

test("fmtTok：桁に合わせて短くする", async () => {
  const { api } = await load();
  assert.equal(api.fmtTok(0), "0");
  assert.equal(api.fmtTok(999), "999");
  assert.equal(api.fmtTok(12345), "12K");
  assert.equal(api.fmtTok(1260000), "1.3M");
  assert.equal(api.fmtTok(2.5e9), "2.5B");
  assert.equal(api.fmtTok(undefined), "0");
});

test("fmtReset：同じ日は時刻だけ、別の日は日付も付ける", async () => {
  const { api } = await load();
  const now = at(NOW);
  assert.deepEqual(plain(api.fmtReset("2026-12-26T19:30:00+09:00", now)), { abs: "19:30", rel: "あと4時間55分" });
  assert.deepEqual(plain(api.fmtReset("2026-12-29T09:00:00+09:00", now)), { abs: "12/29 09:00", rel: "あと2日18時間" });
  assert.deepEqual(plain(api.fmtReset("2026-12-26T14:50:00+09:00", now)), { abs: "14:50", rel: "あと15分" });
  assert.equal(api.fmtReset("2026-12-26T14:00:00+09:00", now).rel, "まもなくリセット");
  assert.deepEqual(plain(api.fmtReset(null, now)), { abs: "", rel: "" });
  assert.deepEqual(plain(api.fmtReset("こわれた値", now)), { abs: "", rel: "" });
});

test("summarize：利用枠・今日の値・7日の合計・更新時刻", async () => {
  const { api } = await load();
  const v = api.summarize(sample(), at(NOW));
  assert.deepEqual(v.limits.map((L) => [L.short, L.pct, L.level, L.resetAbs]), [
    ["5時間", 42, "ok", "19:30"],
    ["週間", 18, "ok", "12/29 09:00"],
    ["週間 Opus", 73, "warn", "12/29 09:00"],
  ]);
  assert.equal(v.code.today, 1260000);
  assert.equal(v.code.total, 7810000);
  assert.equal(v.gemini.today, 340000);
  assert.equal(v.code.rows[6].isToday, true);
  assert.equal(v.code.rows[6].label, "26");
  assert.equal(v.updatedText, "14:32");
  assert.equal(v.stale, false);
});

test("summarize：90% 以上は警告、PC の値が古いと stale、日付が変わると今日は 0", async () => {
  const { api } = await load();
  const s = sample();
  s.claude.limits[0].pct = 93.2;
  assert.equal(api.summarize(s, at(NOW)).limits[0].level, "danger");
  assert.equal(api.summarize(s, at("2026-12-26T14:43:00+09:00")).stale, true);
  const next = api.summarize(s, at("2026-12-27T08:00:00+09:00"));
  assert.equal(next.stale, true);
  assert.equal(next.code.today, 0);          // 27日の行はまだない
  assert.equal(next.code.total, 7810000);
  assert.equal(next.updatedText, "12/26 14:32");
});

test("summarize：欠けた値でも落ちない。Gemini の記録がなければ hasData は偽", async () => {
  const { api } = await load();
  const v = api.summarize({ claude: { error: "ログインの有効期限切れ" } }, at(NOW));
  assert.deepEqual(plain(v.limits), []);
  assert.equal(v.code.hasData, false);
  assert.equal(v.gemini.hasData, false);
  assert.equal(v.stale, true);
  assert.equal(v.updatedText, "--:--");
  assert.equal(v.error, "ログインの有効期限切れ");
});

test("ウィジェット：どの大きさでも組み上がり、主な値が入る", async () => {
  const { api } = await load({ Date: fixedDate(NOW) });
  const view = api.summarize(sample(), at(NOW));
  const small = texts(api.buildWidget(view, "small"));
  assert.ok(small.includes("42%") && small.includes("18%"));
  assert.ok(small.includes("19:30 リセット"));
  assert.ok(small.some((t) => t.includes("Code 1.3M") && t.includes("Gemini 340K")));
  const medium = texts(api.buildWidget(view, "medium"));
  assert.ok(medium.includes("Claude Code 今日") && medium.includes("1.3M") && medium.includes("7日 7.8M"));
  const large = texts(api.buildWidget(view, "large"));
  assert.ok(large.includes("週間（Opus）") && large.includes("73%"));
  assert.ok(large.includes("今日 340K ・ 7日 850K"));
  const lock = texts(api.buildWidget(view, "accessoryRectangular"));
  assert.equal(lock[0], "Claude 5時間 42%  週間 18%");
});

test("ウィジェット：値が古いときは見出しに「PC停止?」と前回の時刻を出す", async () => {
  const { api } = await load();
  const view = api.summarize(sample(), at("2026-12-26T18:00:00+09:00"));
  assert.ok(texts(api.buildWidget(view, "medium")).includes("PC停止? 14:32"));
});

test("ウィジェット：Gemini の記録がないときは「—」「記録なし」", async () => {
  const { api } = await load();
  const s = sample();
  s.gemini = { daily: [], sources: [] };
  const view = api.summarize(s, at(NOW));
  assert.ok(texts(api.buildWidget(view, "medium")).includes("記録なし"));
  assert.ok(texts(api.buildWidget(view, "small")).some((t) => t.includes("Gemini —")));
});

test("読み込み（url）：読めたら保存し、次に失敗したら前回の値を使う", async () => {
  const body = JSON.stringify(sample());
  const key = { ai_usage_url: "https://example.invalid/exec" };
  const ok = await load({ keychain: key, body });
  const r1 = await ok.api.loadData();
  assert.equal(r1.error, "");
  assert.equal(r1.data.updated, "2026-12-26 14:32:10");
  assert.equal(ok.out.requests[0].url, "https://example.invalid/exec");

  const ng = await load({ keychain: key, requestError: "The request timed out.", files: Object.fromEntries(ok.files) });
  const r2 = await ng.api.loadData();
  assert.equal(r2.error, "The request timed out.");
  assert.equal(r2.data.updated, "2026-12-26 14:32:10");

  const html = await load({ keychain: key, body: "<html>error</html>" });
  const r3 = await html.api.loadData();
  assert.equal(r3.data, null);
  assert.equal(r3.error, "値の形式を読み取れません");

  const gas = await load({ keychain: key, body: '{"error":"ai_usage.json が見つかりません"}' });
  assert.equal((await gas.api.loadData()).error, "ai_usage.json が見つかりません");

  const e500 = await load({ keychain: key, body: "x", status: 500 });
  assert.equal((await e500.api.loadData()).error, "取得できません（HTTP 500）");

  const none = await load({});
  assert.match((await none.api.loadData()).error, /URL が未設定/);
});

test("読み込み（icloud / bookmark）：ファイルから読む。なければ理由を返す", async () => {
  const body = "window.AI_USAGE = " + JSON.stringify(sample()) + ";\n";
  const a = await load({ icloud: { "/icloud/docs/ai_usage.json": body } });
  a.api.CFG.source = "icloud";
  assert.equal((await a.api.loadData()).data.updated, "2026-12-26 14:32:10");

  const b = await load({});
  b.api.CFG.source = "icloud";
  assert.match((await b.api.loadData()).error, /ai_usage\.json がありません/);

  const c = await load({ noICloud: true });
  c.api.CFG.source = "icloud";
  assert.match((await c.api.loadData()).error, /iCloud is not available/);

  const d = await load({ bookmarks: { ai_usage: "/drive/ai_usage.json" }, files: { "/drive/ai_usage.json": body } });
  d.api.CFG.source = "bookmark";
  assert.equal((await d.api.loadData()).data.updated, "2026-12-26 14:32:10");

  const e = await load({});
  e.api.CFG.source = "bookmark";
  assert.match((await e.api.loadData()).error, /File Bookmark/);
});

test("実行（ウィジェット）：値があれば表示、一度も読めなければ理由を表示", async () => {
  const key = { ai_usage_url: "https://example.invalid/exec" };
  const ok = await load({ run: true, keychain: key, body: JSON.stringify(sample()), Date: fixedDate(NOW),
    config: { widgetFamily: "small" } });
  assert.ok(texts(ok.out.widget).includes("42%"));
  assert.equal(ok.out.completed, true);
  assert.ok(ok.out.widget.refreshAfterDate > new Date(NOW));

  const ng = await load({ run: true, config: { widgetFamily: "small" } });
  assert.ok(texts(ng.out.widget).some((t) => /URL が未設定/.test(t)));
});

test("実行（ショートカット）：文章で返す", async () => {
  const s = await load({ run: true, keychain: { ai_usage_url: "https://example.invalid/exec" },
    body: JSON.stringify(sample()), Date: fixedDate(NOW), config: { runsInWidget: false } });
  assert.equal(s.out.shortcut,
    "5時間枠 42%、週間（全モデル） 18%、週間（Opus） 73%、Claude Code 今日 1.3M、Gemini CLI 今日 340K");
});

test("実行（アプリ内）：初回は URL を聞いて保存し、表を出し、タイマーで読み直す", async () => {
  let seen = null;
  const app = await load({
    run: true, Date: fixedDate(NOW), body: JSON.stringify(sample()),
    config: { runsInApp: true, runsInWidget: false },
    alertAnswer: " https://example.invalid/exec ",
    onPresent: async (out) => {
      const t = out.tables[0];
      seen = t.rows.map((r) => r.cells.map((c) => c.title).join(" | "));
      await out.timers[0].fn();               // タイマーが 1 回動いたことにする
      await new Promise((r) => setTimeout(r, 0));
      const pv = t.rows.find((r) => r.cells[0].title.includes("（小）"));
      pv.onSelect(0);
    },
  });
  assert.equal(app.keychain.get("ai_usage_url"), "https://example.invalid/exec");
  assert.ok(seen.includes("5時間枠 | 42%"));
  assert.ok(seen.includes("今日 | 1.3M"));
  assert.ok(seen.includes("12/26（今日） | 340K"));
  assert.ok(seen.includes("読み込み元の URL を設定し直す"));
  assert.equal(app.out.timers[0].timeInterval, 30000);
  assert.equal(app.out.timers[0].repeats, true);
  assert.equal(app.out.timers[0].stopped, true);
  assert.equal(app.out.tables[0].reloads, 1);
  assert.equal(app.out.requests.length, 2);
});

test("実行（アプリ内）：URL の入力をやめても落ちずに、値なしの表を出す", async () => {
  let seen = null;
  const app = await load({
    run: true, config: { runsInApp: true, runsInWidget: false },
    onPresent: async (out) => { seen = out.tables[0].rows.map((r) => r.cells[0].title); },
  });
  assert.equal(app.keychain.has("ai_usage_url"), false);
  assert.ok(seen.includes("値がありません"));
  assert.ok(seen.some((t) => /URL が未設定/.test(t)));
});

test("URL は https だけ受け付ける", async () => {
  const app = await load({
    run: true, config: { runsInApp: true, runsInWidget: false }, alertAnswer: "http://192.168.0.5/usage",
  });
  assert.equal(app.keychain.has("ai_usage_url"), false);
});
