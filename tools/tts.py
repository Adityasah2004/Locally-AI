#!/usr/bin/env python3
"""Text-to-speech service for Locally AI (runs in ~/AI/venv).

POST /speak  {"text": "...", "voice": "af_heart", "lang": "en-us", "speed": 1.0}  -> audio/wav
     Kokoro for English and Hindi; Piper ("piper:<name>") for other Indian languages and extra Hindi voices.
GET  /voices -> {"kokoro": [...], "piper": {lang: [names]}}
GET  /health

Only reachable through the tools helper on 127.0.0.1:8090, which starts it on first use.
"""
import io
import json
import pathlib
import sys
import threading
import wave
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import soundfile as sf
from kokoro_onnx import Kokoro
from piper_tts import PiperVoice, SynthesisConfig

sys.path.append(str(pathlib.Path(__file__).resolve().parent))     # python -I leaves this folder out
import paths  # noqa: E402
import safeget  # noqa: E402

HOST, PORT = "127.0.0.1", paths.TOOLS_PORT + 3
MAX_CHARS = 1500

kokoro = Kokoro(str(paths.model_file("tts-kokoro/kokoro-v1.0.onnx")), str(paths.model_file("tts-kokoro/voices-v1.0.bin")))
KOKORO_VOICES = set(kokoro.get_voices())
lock = threading.Lock()   # one synthesis at a time keeps the CPU responsive

PIPER_DIR = paths.model_file("tts-piper")
PIPER_DEFAULT = {"bn": "bn_BD-google-medium", "gu": "gu_IN-google-medium", "kn": "kn_IN-google-medium",
                 "ml": "ml_IN-meera-medium", "mr": "mr_IN-google-medium", "ne": "ne_NP-google-medium",
                 "ta": "ta_IN-google-medium", "te": "te_IN-padmavathi-medium", "ur": "ur_PK-fasih-medium",
                 "hi": "hi_IN-priyamvada-medium"}
_piper = OrderedDict()    # name -> PiperVoice, most recent last (keep 3 in memory)


def piper_voices():
    out = {}
    for f in sorted(PIPER_DIR.glob("*.onnx")):
        out.setdefault(f.stem.split("_")[0], []).append(f.stem)
    return out


def piper_voice(name):
    if name in _piper:
        _piper.move_to_end(name)
        return _piper[name]
    path = PIPER_DIR / f"{name}.onnx"
    if not path.exists() or "/" in name:
        raise ValueError(f"voice not installed: {name}")
    v = PiperVoice.load(str(path))
    _piper[name] = v
    while len(_piper) > 3:
        _piper.popitem(last=False)
    return v


def piper_speak(name, text, speed):
    v = piper_voice(name)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(v.config.sample_rate)
        for chunk in v.synthesize(text, syn_config=SynthesisConfig(length_scale=1.0 / speed)):
            w.writeframes(chunk.audio_int16_bytes)
    return buf.getvalue()


def wav_bytes(samples, sr):
    buf = io.BytesIO()
    sf.write(buf, samples, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def speak(text, voice, lang, speed):
    text = text.strip()[:MAX_CHARS]
    if not text:
        raise ValueError("nothing to say")
    speed = min(2.0, max(0.5, float(speed or 1.0)))
    lang = (lang or "en-us").lower()
    base = lang.split("-")[0]
    if voice.startswith("piper:") or (base not in ("en", "hi") and base in PIPER_DEFAULT):
        name = voice[6:] if voice.startswith("piper:") else ""
        if not name or not name.startswith(base + "_"):
            name = PIPER_DEFAULT.get(base, name)
        with lock:
            return piper_speak(name, text, speed)
    if base not in ("en", "hi"):
        raise ValueError(f"no voice for language '{lang}' yet")
    if voice not in KOKORO_VOICES:
        voice = "hf_alpha" if base == "hi" else "af_heart"
    with lock:
        samples, sr = kokoro.create(text, voice=voice, lang=lang or "en-us", speed=speed)
    return wav_bytes(samples, sr)


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not safeget.from_helper(self.headers, PORT):
            return self._json(403, {"error": "forbidden"})
        if self.path == "/health":
            return self._json(200, {"ok": True})
        if self.path == "/voices":
            return self._json(200, {"kokoro": sorted(KOKORO_VOICES), "piper": piper_voices()})
        self._json(404, {"error": "not found"})

    def do_POST(self):
        if not safeget.from_helper(self.headers, PORT):
            return self._json(403, {"error": "forbidden"})
        if self.path != "/speak":
            return self._json(404, {"error": "not found"})
        try:
            n = min(int(self.headers.get("Content-Length", "0")), 20_000)
            d = json.loads(self.rfile.read(n) or b"{}")
            audio = speak(str(d.get("text", "")), str(d.get("voice", "")), str(d.get("lang", "en-us")), d.get("speed", 1.0))
        except Exception as e:
            return self._json(400, {"error": f"{type(e).__name__}: {e}"})
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"tts on http://{HOST}:{PORT}", file=sys.stderr)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
