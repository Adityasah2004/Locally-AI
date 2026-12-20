#!/bin/bash
# Downloads the laptop model set into ~/AI/models. Safe to re-run: resumes partial files, skips finished ones.
M=~/AI/models
HF=https://huggingface.co

get() { # repo  file  dest-dir
  local dir="$M/$3"; mkdir -p "$dir"
  local out="$dir/$(basename "$2")"
  if [ -f "$out.done" ]; then echo "SKIP  $3/$(basename "$2")"; return; fi
  echo "GET   $3/$(basename "$2")"
  if curl -fL -C - --retry 10 --retry-delay 5 --retry-all-errors -s -o "$out" "$HF/$1/resolve/main/$2"; then
    touch "$out.done"; echo "OK    $3/$(basename "$2")  $(du -h "$out" | cut -f1)"
  else
    echo "FAIL  $3/$(basename "$2")"
  fi
}

# Fast / small first, so something is usable early
get mradermacher/Qwen3-4B-abliterated-GGUF        Qwen3-4B-abliterated.Q4_K_M.gguf               chat-qwen3-4b
get ggerganov/whisper.cpp                         ggml-large-v3-turbo.bin                        stt-whisper
get ggml-org/gemma-3-4b-it-GGUF                   gemma-3-4b-it-Q4_K_M.gguf                      vision-gemma3-4b
get ggml-org/gemma-3-4b-it-GGUF                   mmproj-model-f16.gguf                          vision-gemma3-4b
get mradermacher/Qwen3-8B-abliterated-GGUF        Qwen3-8B-abliterated.Q4_K_M.gguf               chat-qwen3-8b
get bartowski/Qwen2.5-Coder-7B-Instruct-GGUF      Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf          code-qwen25-7b
get mradermacher/sarvam-translate-GGUF            sarvam-translate.Q4_K_M.gguf                   translate-sarvam
get mradermacher/Qwen3-1.7B-abliterated-GGUF      Qwen3-1.7B-abliterated.Q4_K_M.gguf             chat-qwen3-1.7b
get bartowski/Qwen2.5-Coder-3B-Instruct-GGUF      Qwen2.5-Coder-3B-Instruct-Q4_K_M.gguf          code-qwen25-3b
get bartowski/Qwen2.5-Coder-1.5B-Instruct-GGUF    Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf        code-qwen25-1.5b
get ggml-org/Qwen2.5-VL-3B-Instruct-GGUF          Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf             vision-qwen25vl-3b
get ggml-org/Qwen2.5-VL-3B-Instruct-GGUF          mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf        vision-qwen25vl-3b
get mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated-GGUF meta-llama-3.1-8b-instruct-abliterated.Q4_K_M.gguf chat-llama31-8b
get bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF    DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf        reason-deepseek-r1-7b
get ggerganov/whisper.cpp                         ggml-large-v3-turbo-q5_0.bin                   stt-whisper

echo "ALL DONE"; du -sh "$M"
