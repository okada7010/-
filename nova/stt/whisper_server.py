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
import urllib.request
import wave
from urllib.parse import parse_qs, urlparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

TOKEN = os.environ.get("NOVA_STT_TOKEN", "")
MAX_BODY = 20 * 1024 * 1024
# 無音や雑音のときに Whisper が出しがちな言葉。これだけなら「聞こえなかった」とする
# ※「はい」は確認への返事で使うため、ここでは消さず画面側（会話モードの通常待機時）で弾く
HALLUCINATIONS = re.compile(r"^(ご視聴ありがとうございました|ご清聴ありがとうございました|ありがとうございました|お疲れ様でした|字幕.*|チャンネル登録.*|おやすみなさい|うん|えー|あの)[。．、！!？?\s]*$")

state = {"ready": False, "error": None, "model": None, "device": None,
         "speaker": {"available": False, "enrolled": False, "error": None}}
lock = threading.Lock()
kind = "whisper"  # 聞き取りのモデルの種類（whisper / sensevoice）
model = None

# ── 声の聞き分け（自分の声だけに反応する）。sherpa-onnx の話者埋め込みで、登録した声と比べる
SPEAKER_MODEL_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx"
SHORT_SEC = 1.0  # これより短い声（「はい」など）は聞き分けが当てにならないので、はじかない
spk_lock = threading.Lock()
extractor = None
voice_ref = None  # 登録した声の特徴（正規化したベクトル）
opts = {"voice_file": "", "model_dir": "", "threshold": 0.5}


# SenseVoice（速い聞き取り。日本語にも対応）。sherpa-onnx で動かす
SENSEVOICE_URL = "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/"


def download(url, path, what, min_size):
    if os.path.exists(path) and os.path.getsize(path) > min_size:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    print(f"{what}をダウンロードしています（初めてのときだけ）…", flush=True)
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
    os.replace(tmp, path)
    return path


def fetch_speaker_model(model_dir):
    return download(SPEAKER_MODEL_URL, os.path.join(model_dir, "speaker.onnx"), "声の聞き分けのモデル（約 40MB）", 1_000_000)


def unit(v):
    v = np.asarray(v, dtype=np.float32)
    n = float(np.linalg.norm(v))
    return v / n if n > 0 else v


def load_voice():
    global voice_ref
    voice_ref = None
    try:
        with open(opts["voice_file"], encoding="utf-8") as f:
            voice_ref = unit(json.load(f)["embedding"])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    state["speaker"]["enrolled"] = voice_ref is not None


def load_speaker():
    global extractor
    sp = state["speaker"]
    try:
        import sherpa_onnx
        path = fetch_speaker_model(opts["model_dir"])
        cfg = sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=path, num_threads=1, provider="cpu")
        extractor = sherpa_onnx.SpeakerEmbeddingExtractor(cfg)
        load_voice()
        sp.update(available=True, error=None)
        print("声の聞き分けの準備ができました" + ("（声を登録済み）" if sp["enrolled"] else "（声はまだ登録されていません）"), flush=True)
    except Exception as e:  # 無くても聞き取りは動く
        sp.update(available=False, error=str(e))


def embed(audio):
    with spk_lock:
        st = extractor.create_stream()
        st.accept_waveform(sample_rate=16000, waveform=audio)
        st.input_finished()
        return unit(extractor.compute(st))


def voice_score(audio):
    return float(np.dot(embed(audio), voice_ref))


def speech_part(audio):
    # 声の聞き分けには、無音のところを除いた部分を使う（20ms ごとの大きさで判断）
    hop = 320
    n = len(audio) // hop
    if n == 0:
        return audio
    frames = audio[: n * hop].reshape(n, hop)
    rms = np.sqrt((frames ** 2).mean(axis=1))
    keep = rms > max(0.01, float(np.percentile(rms, 30)) * 1.5)
    return frames[keep].reshape(-1) if keep.any() else audio


def load_sensevoice():
    global model, kind
    import sherpa_onnx
    d = os.path.join(opts["model_dir"], "sensevoice")
    onnx = download(SENSEVOICE_URL + "model.int8.onnx", os.path.join(d, "model.int8.onnx"), "SenseVoice のモデル（約 230MB）", 100_000_000)
    tokens = download(SENSEVOICE_URL + "tokens.txt", os.path.join(d, "tokens.txt"), "SenseVoice の文字の表", 100_000)
    threads = max(2, min(8, os.cpu_count() or 4))
    model = sherpa_onnx.OfflineRecognizer.from_sense_voice(model=onnx, tokens=tokens, language="ja", use_itn=True, num_threads=threads)
    kind = "sensevoice"


def load(name):
    global model
    try:
        if name.lower() == "sensevoice":
            load_sensevoice()
            state.update(ready=True, model="sensevoice", device="cpu")
            print("聞き取りの準備ができました（SenseVoice・cpu）", flush=True)
            return
        from faster_whisper import WhisperModel
        import ctranslate2
        cuda = ctranslate2.get_cuda_device_count() > 0
        device, compute = ("cuda", "float16") if cuda else ("cpu", "int8")
        # CPU では使う芯の数を増やす（既定は 4）。多すぎると遅くなるので 8 まで
        threads = max(4, min(8, os.cpu_count() or 4))
        model = WhisperModel(name, device=device, compute_type=compute, cpu_threads=threads)
        state.update(ready=True, model=name, device=device)
        print(f"Whisper の準備ができました（{name}・{device}）", flush=True)
    except Exception as e:  # 読み込めなければ、NOVA はブラウザの聞き取りに戻る
        state["error"] = str(e)
        print(f"Whisper を読み込めませんでした：{e}", file=sys.stderr, flush=True)


PROMPT_CHARS = 160


def read_words(paths):
    # 配られた言葉（my-words.txt）と自分の言葉（words.txt）を合わせる。重なりは 1 つにする
    if isinstance(paths, str):
        paths = [paths]
    out = []
    for path in paths or []:
        if not path:
            continue
        try:
            with open(path, encoding="utf-8-sig") as f:
                out += [w.strip() for w in f if w.strip() and not w.strip().startswith("#")]
        except OSError:
            pass
    return list(dict.fromkeys(out))[:200]


def wav_to_float(data):
    with wave.open(io.BytesIO(data)) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != 16000:
            raise ValueError("16kHz・モノラル・16bit の WAV にしてください")
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    return pcm.astype(np.float32) / 32768.0


def transcribe_sensevoice(audio):
    # SenseVoice は手がかり（言葉の一覧）を使えない。そのかわり、とても速い
    with lock:
        s = model.create_stream()
        s.accept_waveform(16000, audio)
        model.decode_stream(s)
        return s.result.text.strip()


def transcribe(audio, words, prev="", part=False):
    if kind == "sensevoice":
        text = transcribe_sensevoice(audio)
        # 雑音から 1 文字だけ出ることがある（「こ。」など）。中身が 1 文字以下なら聞こえなかったとする
        if len(re.sub(r"[。、．，！？!?\s]", "", text)) <= 1:
            return ""
        if HALLUCINATIONS.match(text) and (part or len(audio) < 16000 * 2):
            return ""
        return text
    prompt = None
    if words:
        # Whisper が手がかりにできるのは 220 トークンほど。前から順に、収まる分だけ使う
        picked, size = [], 0
        for w in words:
            if size + len(w) + 1 > PROMPT_CHARS:
                break
            picked.append(w)
            size += len(w) + 1
        prompt = "次の言葉が出てきます。" + "、".join(picked) + "。"
    if prev:
        # 話の途中で区切ったとき、直前に文字にした言葉を続きの手がかりにする
        prompt = (prompt or "") + prev[-60:]
    with lock:
        segments, _ = model.transcribe(
            audio, language="ja", beam_size=5, vad_filter=True,
            condition_on_previous_text=False, initial_prompt=prompt,
            without_timestamps=True,  # 時刻の印を作らない分、少し速い
        )
        text = "".join(s.text for s in segments if s.no_speech_prob < 0.6).strip()
    # 区切った一部（part）は短く、決まり文句の聞き違いが出やすいので、長さによらず捨てる
    if HALLUCINATIONS.match(text) and (part or len(audio) < 16000 * 2):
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

    def read_audio(self):
        n = int(self.headers.get("content-length") or 0)
        if n <= 0 or n > MAX_BODY:
            raise OverflowError("音声が大きすぎます")
        return wav_to_float(self.rfile.read(n))

    def do_POST(self):
        url = urlparse(self.path)
        if url.path not in ("/transcribe", "/enroll", "/forget"):
            return self.send_json(404, {"error": "not found"})
        if not self.authorized():
            return self.send_json(401, {"error": "unauthorized"})
        try:
            if url.path == "/forget":
                try:
                    os.remove(opts["voice_file"])
                except OSError:
                    pass
                load_voice()
                return self.send_json(200, {"ok": True})
            if url.path == "/enroll":
                if extractor is None:
                    return self.send_json(503, {"error": state["speaker"]["error"] or "声の聞き分けはまだ準備中です"})
                voice = speech_part(self.read_audio())
                sec = len(voice) / 16000
                if sec < 4:
                    return self.send_json(400, {"error": f"声が短すぎます（{sec:.1f} 秒）。もう少し長く話してください"})
                emb = embed(voice)
                tmp = opts["voice_file"] + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump({"embedding": [float(x) for x in emb], "seconds": round(sec, 1)}, f)
                os.replace(tmp, opts["voice_file"])
                load_voice()
                return self.send_json(200, {"ok": True, "seconds": round(sec, 1)})
            if not state["ready"]:
                return self.send_json(503, {"error": "まだ準備中です"})
            audio = self.read_audio()
            query = parse_qs(url.query)
            only = query.get("speaker") == ["1"]
            prev = (query.get("prev") or [""])[0][:200]
            part = query.get("part") == ["1"]
            score = None
            if only and extractor is not None and voice_ref is not None:
                voice = speech_part(audio)
                if len(voice) >= 16000 * SHORT_SEC:
                    score = round(voice_score(voice), 3)
                    if score < opts["threshold"]:
                        return self.send_json(200, {"text": "", "rejected": True, "score": score})
            self.send_json(200, {"text": transcribe(audio, read_words(self.words_file), prev, part), "score": score})
        except OverflowError as e:
            self.send_json(413, {"error": str(e)})
        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except Exception as e:
            self.send_json(500, {"error": str(e)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--words", action="append", default=[])
    ap.add_argument("--voice-file", default="")
    ap.add_argument("--speaker-threshold", type=float, default=0.5)
    a = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    opts.update(voice_file=a.voice_file or os.path.join(here, "..", "voice-profile.json"),
                model_dir=os.path.join(here, "models"), threshold=a.speaker_threshold)
    if not TOKEN:
        print("NOVA_STT_TOKEN がありません。NOVA から起動してください。", file=sys.stderr)
        sys.exit(2)
    Handler.words_file = a.words
    threading.Thread(target=load, args=(a.model,), daemon=True).start()
    threading.Thread(target=load_speaker, daemon=True).start()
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
