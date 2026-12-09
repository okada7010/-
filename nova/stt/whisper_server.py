# NOVA の聞き取り（Whisper）。この PC の中だけで動き、音声を外へ送らない。
# NOVA（node）が起動する。127.0.0.1 だけで待ち、合言葉（NOVA_STT_TOKEN）が合う頼みだけ受ける。
import argparse
import hmac
import io
import json
import os
import re
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

TOKEN = os.environ.get("NOVA_STT_TOKEN", "")
MAX_BODY = 20 * 1024 * 1024
# 無音や雑音のときに Whisper が出しがちな言葉。これだけなら「聞こえなかった」とする
# ※「はい」は確認への返事で使うため、ここでは消さず画面側（会話モードの通常待機時）で弾く
HALLUCINATIONS = re.compile(r"^(ご視聴ありがとうございました|ご清聴ありがとうございました|ありがとうございました|お疲れ様でした|字幕.*|チャンネル登録.*|おやすみなさい|うん|えー|あの)[。．、！!？?\s]*$")

state = {"ready": False, "error": None, "model": None, "device": None}
lock = threading.Lock()
model = None


def load(name):
    global model
    try:
        from faster_whisper import WhisperModel
        import ctranslate2
        cuda = ctranslate2.get_cuda_device_count() > 0
        device, compute = ("cuda", "float16") if cuda else ("cpu", "int8")
        model = WhisperModel(name, device=device, compute_type=compute)
        state.update(ready=True, model=name, device=device)
        print(f"Whisper の準備ができました（{name}・{device}）", flush=True)
    except Exception as e:  # 読み込めなければ、NOVA はブラウザの聞き取りに戻る
        state["error"] = str(e)
        print(f"Whisper を読み込めませんでした：{e}", file=sys.stderr, flush=True)


def read_words(path):
    if not path:
        return []
    try:
        with open(path, encoding="utf-8-sig") as f:
            return [w.strip() for w in f if w.strip() and not w.strip().startswith("#")][:200]
    except OSError:
        return []


def wav_to_float(data):
    with wave.open(io.BytesIO(data)) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != 16000:
            raise ValueError("16kHz・モノラル・16bit の WAV にしてください")
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    return pcm.astype(np.float32) / 32768.0


def transcribe(audio, words):
    prompt = None
    if words:
        prompt = "次の言葉が出てきます。" + "、".join(words) + "。"
    with lock:
        segments, _ = model.transcribe(
            audio, language="ja", beam_size=5, vad_filter=True,
            condition_on_previous_text=False, initial_prompt=prompt,
        )
        text = "".join(s.text for s in segments if s.no_speech_prob < 0.6).strip()
    if HALLUCINATIONS.match(text) and len(audio) < 16000 * 2:
        return ""
    return text


class Handler(BaseHTTPRequestHandler):
    words_file = None

    def log_message(self, *args):  # 話した内容をログに残さない
        pass

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self):
        return bool(TOKEN) and hmac.compare_digest(self.headers.get("x-nova-token", ""), TOKEN)

    def do_GET(self):
        if self.path != "/health":
            return self.send_json(404, {"error": "not found"})
        if not self.authorized():
            return self.send_json(401, {"error": "unauthorized"})
        self.send_json(200, state)

    def do_POST(self):
        if self.path != "/transcribe":
            return self.send_json(404, {"error": "not found"})
        if not self.authorized():
            return self.send_json(401, {"error": "unauthorized"})
        if not state["ready"]:
            return self.send_json(503, {"error": "まだ準備中です"})
        n = int(self.headers.get("content-length") or 0)
        if n <= 0 or n > MAX_BODY:
            return self.send_json(413, {"error": "音声が大きすぎます"})
        try:
            audio = wav_to_float(self.rfile.read(n))
            self.send_json(200, {"text": transcribe(audio, read_words(self.words_file))})
        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except Exception as e:
            self.send_json(500, {"error": str(e)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--words", default="")
    a = ap.parse_args()
    if not TOKEN:
        print("NOVA_STT_TOKEN がありません。NOVA から起動してください。", file=sys.stderr)
        sys.exit(2)
    Handler.words_file = a.words
    threading.Thread(target=load, args=(a.model,), daemon=True).start()
    # --port 0 なら空いているポートを使い、NOVA に知らせる（前の Whisper が残っていてもぶつからない）
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    port = srv.server_address[1]
    print(f"NOVA_STT_PORT {port}", flush=True)
    print(f"Whisper の聞き取りを起動しました（127.0.0.1:{port}、モデル {a.model} を読み込み中）", flush=True)
    # NOVA が終わったら（窓を閉じたときも）、一緒に終わる。NOVA とは標準入力でつながっている
    threading.Thread(target=watch_parent, daemon=True).start()
    srv.serve_forever()


def watch_parent():
    try:
        while sys.stdin.read(1024):
            pass
    except Exception:
        pass
    os._exit(0)


if __name__ == "__main__":
    main()
