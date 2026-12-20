#!/bin/bash
# Runs ON the Colab VM: make sure llama-server (CUDA) exists, then start the model router on 127.0.0.1:8080.
set -u
BIN=/content/lai/bin
export LD_LIBRARY_PATH=$BIN:/usr/lib64-nvidia
TAG=b13548   # official llama.cpp CUDA build (no compiling needed)
if ! $BIN/llama-server --list-devices 2>/dev/null | grep -q CUDA0; then
  echo "downloading llama.cpp CUDA build ($TAG)…"
  cd /content && rm -rf pre && mkdir -p pre $BIN
  U=https://github.com/ggml-org/llama.cpp/releases/download/$TAG
  curl -sSL $U/llama-$TAG-bin-ubuntu-cuda-12.8-x64.tar.gz | tar xz -C pre && curl -sSL $U/cudart-llama-$TAG-bin-ubuntu-cuda-12.8-x64.tar.gz | tar xz -C pre \
    || { echo "ERROR: download of llama.cpp failed"; exit 1; }
  for d in pre/*/; do cp -a "$d". $BIN/; done; rm -rf pre
  $BIN/llama-server --list-devices 2>/dev/null | grep -q CUDA0 || { echo "ERROR: the GPU isn't visible to llama.cpp"; exit 1; }
fi
cat > /content/models.ini <<'INI'
version = 1
[*]
fit = on
c = 16384
flash-attn = on
jinja = true
parallel = 1
threads = 2
[Cloud · GLM-4.7 Flash Heresy (uncensored)]
model = /content/models/glm47-flash-heresy.gguf
temp = 0.7
top-p = 0.95
reasoning = off
[Cloud Think · GLM-4.7 Flash (thinking mode)]
model = /content/models/glm47-flash.gguf
temp = 0.7
top-p = 0.95
reasoning = on
[Cloud Code · GLM-4.7 Flash]
model = /content/models/glm47-flash.gguf
temp = 0.6
top-p = 0.95
reasoning = off
[Cloud Vision · Gemma 4 26B (fast, many languages)]
model = /content/models/gemma4-26b.gguf
mmproj = /content/models/gemma4-mmproj.gguf
temp = 1.0
top-p = 0.95
top-k = 64
INI
pkill -x llama-server; sleep 1
cd /content && setsid -f nohup $BIN/llama-server --models-preset /content/models.ini --models-max 1 --host 127.0.0.1 --port 18080 > /content/server.log 2>&1 < /dev/null
for i in $(seq 60); do curl -sf 127.0.0.1:18080/health >/dev/null && { echo SERVER_UP; exit 0; }; sleep 1; done
echo "SERVER FAILED"; tail -20 /content/server.log; exit 1
