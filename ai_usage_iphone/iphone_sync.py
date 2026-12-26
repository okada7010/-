# -*- coding: utf-8 -*-
"""
iPhone 連携（AI使用量コレクターの付属ツール）

ai_usage_collector.py が 1 分ごとに書き出す usage.js を読み、iPhone の Scriptable から
読める場所へ ai_usage.json として書き出します（Python 標準ライブラリのみ）。

  置き場所:
    ai_usage_collector.py と同じフォルダ、またはその 1 つ下のフォルダ
  書き出し先:
    同じフォルダの iphone_sync_dest.txt に、フォルダを 1 行に 1 つ書く（UTF-8）
      例）G:\\マイドライブ\\AI使用量                 … Google ドライブ経由のとき
    ファイルがなければ、iCloud Drive の Scriptable フォルダ（あれば）へ書き出す

起動:
  pythonw iphone_sync.py            … 常駐（20 秒ごとに確認し、中身が変わったときだけ書く）
  python  iphone_sync.py --once     … 1 回だけ実行して結果を表示（動作確認用）
  python  iphone_sync.py --src "C:\\path\\to\\usage.js" --dest "D:\\out"   … 場所を直接指定
終了:
  同じフォルダに stop_iphone_sync.flag を作る（iphone_sync_stop.bat）

書き出すのは、利用枠の％とリセット時刻、日別のトークン量だけです。
ログイン情報は扱いません（usage.js にも入っていません）。
"""
import argparse
import datetime as dt
import json
import os
import sys
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STOP_FLAG = os.path.join(BASE_DIR, "stop_iphone_sync.flag")
LOG_FILE = os.path.join(BASE_DIR, "iphone_sync.log")
DEST_FILE = os.path.join(BASE_DIR, "iphone_sync_dest.txt")
OUT_NAME = "ai_usage.json"
JS_PREFIX = "window.AI_USAGE"
INTERVAL_SEC = 20


def log(msg):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")
    except OSError:
        pass


def parse_usage_js(text):
    """usage.js（window.AI_USAGE = {...};）または JSON の文字列から、値を取り出す"""
    s = (text or "").lstrip("\ufeff").strip()
    if s.startswith(JS_PREFIX):
        s = s[len(JS_PREFIX):].lstrip()
        if not s.startswith("="):
            return None
        s = s[1:].strip().rstrip(";").strip()
    try:
        data = json.loads(s)
    except ValueError:
        return None
    if not isinstance(data, dict) or not ("claude" in data or "gemini" in data):
        return None
    return data


def slim(data):
    """iPhone で表示する項目だけにする"""
    cl = data.get("claude") if isinstance(data.get("claude"), dict) else {}
    gm = data.get("gemini") if isinstance(data.get("gemini"), dict) else {}
    out_cl = {"limits": cl.get("limits") or [], "daily": cl.get("daily") or []}
    if cl.get("error"):
        out_cl["error"] = cl["error"]
    return {
        "updated": data.get("updated", ""),
        "claude": out_cl,
        "gemini": {"daily": gm.get("daily") or [], "sources": gm.get("sources") or []},
    }


def find_src(base=BASE_DIR):
    """usage.js を、このフォルダ、1 つ上のフォルダの順に探す"""
    for d in (base, os.path.dirname(base)):
        p = os.path.join(d, "usage.js")
        if os.path.isfile(p):
            return p
    return None


def read_dests(path=DEST_FILE):
    """iphone_sync_dest.txt から書き出し先のフォルダを読む（# で始まる行と空行は読み飛ばす）"""
    try:
        with open(path, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        s = line.strip().strip('"').strip()
        if not s or s.startswith("#"):
            continue
        out.append(os.path.expandvars(os.path.expanduser(s)))
    return out


def default_icloud_dir(home=None):
    """iCloud Drive の Scriptable フォルダ（Windows 用 iCloud を入れていれば、ある）"""
    home = home or os.path.expanduser("~")
    for name in ("iCloudDrive", "iCloud Drive"):
        p = os.path.join(home, name, "iCloud~dk~simonbs~Scriptable")
        if os.path.isdir(p):
            return p
    return None


def sync_once(src, dests, state):
    """usage.js を読み、中身が変わっていれば、それぞれの書き出し先へ書く。
    戻り値は (書き出し先, 結果) のリスト。結果は written / same / エラーの内容"""
    try:
        # 開いている時間を短くする（集計プログラムの書き換えと重ならないように）
        with open(src, encoding="utf-8") as f:
            text = f.read()
    except OSError as e:
        return [(src, f"usage.js を読めません（{type(e).__name__}）")]
    data = parse_usage_js(text)
    if data is None:
        return [(src, "usage.js の形式を読み取れません")]
    body = json.dumps(slim(data), ensure_ascii=False)
    results = []
    for d in dests:
        out = os.path.join(d, OUT_NAME)
        if state.get(d) == body and os.path.isfile(out):
            results.append((d, "same"))
            continue
        try:
            os.makedirs(d, exist_ok=True)
            # 同じファイルに上書きする（作り直すと、Google ドライブ側で別のファイル扱いになるため）
            with open(out, "w", encoding="utf-8", newline="\n") as f:
                f.write(body)
            state[d] = body
            results.append((d, "written"))
        except OSError as e:
            state.pop(d, None)
            results.append((d, f"書き出せません（{type(e).__name__}: {e.strerror or e}）"))
    return results


def resolve(args):
    """読む場所と書き出し先を決める。決まらないときは、理由を返す"""
    src = args.src or find_src()
    dests = args.dest or read_dests()
    if not dests:
        icloud = default_icloud_dir()
        dests = [icloud] if icloud else []
    if not src:
        return None, dests, "usage.js が見つかりません。ai_usage_collector.py と同じフォルダに置くか、--src で指定してください。"
    if not dests:
        return src, dests, "書き出し先が決まっていません。iphone_sync_dest.txt にフォルダを 1 行書いてください。"
    return src, dests, ""


def main(argv=None):
    ap = argparse.ArgumentParser(description="AI使用量を iPhone（Scriptable）へ渡す")
    ap.add_argument("--once", action="store_true", help="1 回だけ実行して結果を表示")
    ap.add_argument("--src", help="usage.js の場所")
    ap.add_argument("--dest", action="append", help="ai_usage.json の書き出し先フォルダ（複数可）")
    args = ap.parse_args(argv)

    src, dests, problem = resolve(args)
    if args.once:
        print("読む場所  :", src or "（なし）")
        print("書き出し先:", dests or "（なし）")
        if problem:
            print(problem)
            return 1
        ok = True
        for d, r in sync_once(src, dests, {}):
            print(f"  {d} … {'書き出しました' if r == 'written' else r}")
            ok = ok and r == "written"
        return 0 if ok else 1

    if problem:
        log(problem)
        return 1
    if os.path.exists(STOP_FLAG):
        os.remove(STOP_FLAG)
    log(f"start src={src} dests={dests}")
    state, last_error = {}, None
    while not os.path.exists(STOP_FLAG):
        errors = [f"{d}: {r}" for d, r in sync_once(src, dests, state) if r not in ("written", "same")]
        if errors != last_error:      # 同じエラーを毎回は書かない
            for e in errors:
                log(e)
            last_error = errors
        for _ in range(INTERVAL_SEC):
            if os.path.exists(STOP_FLAG):
                break
            time.sleep(1)
    try:
        os.remove(STOP_FLAG)
    except OSError:
        pass
    log("stop")
    return 0


if __name__ == "__main__":
    sys.exit(main())
