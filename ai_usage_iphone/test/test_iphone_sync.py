# -*- coding: utf-8 -*-
"""iphone_sync.py のテスト（python -m unittest discover -s ai_usage_iphone/test で実行）"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import iphone_sync as S  # noqa: E402

DATA = {
    "updated": "2026-12-26 14:32:10",
    "claude": {
        "limits": [{"key": "five_hour", "label": "5時間枠", "pct": 42.0, "resets_at": "2026-12-26T10:30:00Z"}],
        "daily": [{"date": "2026-12-26", "in": 1, "out": 2, "cache": 3}],
        "files": 12,
        "stats": {"max_context_model": "x", "latest_model": "y"},
    },
    "gemini": {"daily": [{"date": "2026-12-26", "in": 4, "out": 5, "cache": 0}], "sources": ["会話記録 3件"]},
}
JS = "window.AI_USAGE = " + json.dumps(DATA, ensure_ascii=False) + ";\n"


class ParseTest(unittest.TestCase):
    def test_usage_js_and_json(self):
        self.assertEqual(S.parse_usage_js(JS)["updated"], "2026-12-26 14:32:10")
        self.assertEqual(S.parse_usage_js("\ufeff" + JS)["gemini"]["sources"], ["会話記録 3件"])
        self.assertEqual(S.parse_usage_js(json.dumps(DATA))["claude"]["files"], 12)

    def test_broken(self):
        for text in ["", None, "window.AI_USAGE = {\"claude\": ", "window.AI_USAGE {}", "[1, 2]", '{"other": 1}']:
            self.assertIsNone(S.parse_usage_js(text), text)

    def test_slim_keeps_only_what_the_phone_shows(self):
        out = S.slim(DATA)
        self.assertEqual(set(out), {"updated", "claude", "gemini"})
        self.assertEqual(set(out["claude"]), {"limits", "daily"})
        self.assertEqual(out["claude"]["limits"][0]["pct"], 42.0)
        self.assertEqual(S.slim({"claude": {"error": "期限切れ"}})["claude"],
                         {"limits": [], "daily": [], "error": "期限切れ"})
        self.assertEqual(S.slim({"gemini": None})["gemini"], {"daily": [], "sources": []})


class FilesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.addCleanup(self.tmp.cleanup)

    def path(self, *parts):
        return os.path.join(self.dir, *parts)

    def write(self, name, text):
        os.makedirs(os.path.dirname(self.path(name)), exist_ok=True)
        with open(self.path(name), "w", encoding="utf-8") as f:
            f.write(text)

    def test_find_src_same_folder_then_parent(self):
        os.makedirs(self.path("collector", "iphone"))
        self.assertIsNone(S.find_src(self.path("collector", "iphone")))
        self.write(os.path.join("collector", "usage.js"), JS)
        self.assertEqual(S.find_src(self.path("collector", "iphone")), self.path("collector", "usage.js"))
        self.write(os.path.join("collector", "iphone", "usage.js"), JS)
        self.assertEqual(S.find_src(self.path("collector", "iphone")), self.path("collector", "iphone", "usage.js"))

    def test_read_dests(self):
        self.write("dest.txt", "\ufeff# 書き出し先\n\n  \"G:\\マイドライブ\\AI使用量\"  \n" + self.path("b") + "\n")
        self.assertEqual(S.read_dests(self.path("dest.txt")), ["G:\\マイドライブ\\AI使用量", self.path("b")])
        self.assertEqual(S.read_dests(self.path("none.txt")), [])

    def test_default_icloud_dir(self):
        self.assertIsNone(S.default_icloud_dir(self.dir))
        os.makedirs(self.path("iCloudDrive", "iCloud~dk~simonbs~Scriptable"))
        self.assertEqual(S.default_icloud_dir(self.dir), self.path("iCloudDrive", "iCloud~dk~simonbs~Scriptable"))

    def test_sync_writes_then_skips_until_changed(self):
        self.write("usage.js", JS)
        dests, state = [self.path("out", "日本語のフォルダ"), self.path("out2")], {}
        self.assertEqual([r for _, r in S.sync_once(self.path("usage.js"), dests, state)], ["written", "written"])
        with open(os.path.join(dests[0], "ai_usage.json"), encoding="utf-8") as f:
            got = json.load(f)
        self.assertEqual(got, S.slim(DATA))
        self.assertNotIn("stats", got["claude"])

        self.assertEqual([r for _, r in S.sync_once(self.path("usage.js"), dests, state)], ["same", "same"])

        changed = dict(DATA, updated="2026-12-26 14:33:10")
        self.write("usage.js", "window.AI_USAGE = " + json.dumps(changed, ensure_ascii=False) + ";\n")
        self.assertEqual([r for _, r in S.sync_once(self.path("usage.js"), dests, state)], ["written", "written"])

        os.remove(os.path.join(dests[1], "ai_usage.json"))   # 消されたら書き直す
        self.assertEqual([r for _, r in S.sync_once(self.path("usage.js"), dests, state)], ["same", "written"])

    def test_sync_overwrites_the_same_file(self):
        self.write("usage.js", JS)
        dest = self.path("out")
        S.sync_once(self.path("usage.js"), [dest], {})
        before = os.stat(os.path.join(dest, "ai_usage.json")).st_ino
        self.write("usage.js", JS.replace("14:32:10", "14:40:00"))
        S.sync_once(self.path("usage.js"), [dest], {})
        self.assertEqual(os.stat(os.path.join(dest, "ai_usage.json")).st_ino, before)

    def test_sync_reports_problems_without_touching_output(self):
        dest = self.path("out")
        self.assertIn("読めません", S.sync_once(self.path("none.js"), [dest], {})[0][1])
        self.write("usage.js", "window.AI_USAGE = {こわれた")
        self.assertEqual(S.sync_once(self.path("usage.js"), [dest], {})[0][1], "usage.js の形式を読み取れません")
        self.assertFalse(os.path.exists(dest))

        self.write("usage.js", JS)
        self.write("afile", "x")          # フォルダにできない場所
        r = S.sync_once(self.path("usage.js"), [self.path("afile")], {})
        self.assertIn("書き出せません", r[0][1])

    def test_once_reports_missing_settings(self):
        os.makedirs(self.path("empty"))
        self.assertEqual(S.main(["--once", "--src", self.path("none.js"), "--dest", self.path("out")]), 1)
        self.write("usage.js", JS)
        self.assertEqual(S.main(["--once", "--src", self.path("usage.js"), "--dest", self.path("out")]), 0)
        self.assertTrue(os.path.isfile(self.path("out", "ai_usage.json")))


if __name__ == "__main__":
    unittest.main()
