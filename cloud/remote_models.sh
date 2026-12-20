#!/bin/bash
# Runs ON the Colab VM: downloads the cloud models (resumable), one at a time, most important first.
mkdir -p /content/models && cd /content/models
rm -f Qwen3-14B-* gemma-3-12b-* Qwen2.5-Coder-14B-* mmproj-model-f16.gguf* qwen38-*     # older lineups (Qwen3.8 runs on CPU on a T4)
get() { [ -f "$3.done" ] && return; echo "downloading $3"; curl -sSL --retry 5 -C - -o "$3" "https://huggingface.co/$1/resolve/main/$2" && touch "$3.done" && echo "ok $3"; }
get mradermacher/GLM-4.7-Flash-absolute-heresy-i1-GGUF GLM-4.7-Flash-absolute-heresy.i1-Q3_K_M.gguf glm47-flash-heresy.gguf
get unsloth/GLM-4.7-Flash-GGUF GLM-4.7-Flash-UD-Q3_K_XL.gguf glm47-flash.gguf
get unsloth/gemma-4-26B-A4B-it-GGUF gemma-4-26B-A4B-it-UD-IQ4_XS.gguf gemma4-26b.gguf
get unsloth/gemma-4-26B-A4B-it-GGUF mmproj-F16.gguf gemma4-mmproj.gguf
echo ALL_DONE
