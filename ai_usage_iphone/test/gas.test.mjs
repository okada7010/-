// gas/Code.gs のテスト（node --test で実行）。DriveApp などは、代わりのものを渡す
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "gas", "Code.gs"), "utf8");

function run(files, opt = {}) {
  const list = files.map((f) => ({
    getLastUpdated: () => new Date(f.at),
    getBlob: () => ({ getDataAsString: (enc) => (enc === "UTF-8" ? f.text : "?") }),
  }));
  const ctx = {
    JSON, Date, console,
    DriveApp: {
      getFolderById: (id) => {
        if (opt.badFolder) throw new Error("Unexpected error while getting the method or property getFolderById");
        ctx.askedId = id;
        return { getFilesByName: (name) => {
          ctx.askedName = name;
          let i = 0;
          return { hasNext: () => i < list.length, next: () => list[i++] };
        } };
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text) => ({ text, setMimeType(m) { this.mime = m; return this; } }),
    },
  };
  vm.runInNewContext(SRC + "\nthis.result = doGet();", ctx);
  return ctx;
}

test("ai_usage.json の中身を、そのまま JSON として返す", () => {
  const r = run([{ at: "2026-12-26T05:00:00Z", text: '{"updated":"2026-12-26 14:00:00","claude":{}}' }]);
  assert.equal(r.result.text, '{"updated":"2026-12-26 14:00:00","claude":{}}');
  assert.equal(r.result.mime, "application/json");
  assert.equal(r.askedName, "ai_usage.json");
});

test("同じ名前のファイルが複数あるときは、いちばん新しいものを返す", () => {
  const r = run([
    { at: "2026-12-26T05:00:00Z", text: "old" },
    { at: "2026-12-26T05:30:00Z", text: "new" },
    { at: "2026-12-25T05:00:00Z", text: "older" },
  ]);
  assert.equal(r.result.text, "new");
});

test("ファイルがない・フォルダを開けないときは、理由を返す", () => {
  assert.match(JSON.parse(run([]).result.text).error, /ai_usage\.json がありません/);
  assert.match(JSON.parse(run([], { badFolder: true }).result.text).error, /フォルダの ID を確認/);
});
