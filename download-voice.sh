#!/bin/bash
# Voice models: Whisper (speech to text), Kokoro + Piper (read aloud). Resumable: re-run to continue.
M=~/AI/models; HF=https://huggingface.co
get() { local dir=$1 url=$2 name=${3:-$(basename "$2")}; mkdir -p "$dir"; [ -f "$dir/$name.done" ] && { echo "OK (have) $name"; return; }
  curl -fL --retry 5 -C - -s -o "$dir/$name" "$url" && touch "$dir/$name.done" && echo "OK $name" || echo "FAIL $name"; }
# Whisper: small = live/fast transcription, large-v3-turbo = accurate (download-models.sh also fetches the large ones)
get $M/stt-whisper $HF/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin
get $M/stt-whisper $HF/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
# Kokoro: English + Hindi voices
K=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1
get $M/tts-kokoro $K/kokoro-v1.0.onnx
get $M/tts-kokoro $K/voices-v1.0.bin
# Piper: Indian languages (path in rhasspy/piper-voices: lang/lang_REGION/name/quality/)
for v in hi_IN-priyamvada-medium hi_IN-rohan-medium bn_BD-google-medium gu_IN-google-medium kn_IN-google-medium \
         ml_IN-meera-medium mr_IN-google-medium ne_NP-google-medium ta_IN-google-medium te_IN-padmavathi-medium ur_PK-fasih-medium; do
  IFS=- read -r lr name q <<<"$v"; l=${lr%%_*}
  for ext in onnx onnx.json; do get $M/tts-piper "$HF/rhasspy/piper-voices/resolve/main/$l/$lr/$name/$q/$v.$ext"; done
done
echo "ALL DONE"
