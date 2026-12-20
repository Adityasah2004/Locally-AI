#!/bin/bash
# Image + video generation models (stable-diffusion.cpp). Resumable: re-run to continue.
HF=https://huggingface.co
get() { local dir=$1 url=$2 name=$(basename "$2"); [ -f "$dir/$name.done" ] && { echo "OK (have) $name"; return; }
  curl -fL --retry 5 -C - -s -o "$dir/$name" "$url" && touch "$dir/$name.done" && echo "OK $name" || echo "FAIL $name"; }
I=~/AI/models/image-zimage; V=~/AI/models/video-wan
get $I $HF/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors
get $I $HF/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf
get $I $HF/leejet/Z-Image-Turbo-GGUF/resolve/main/z_image_turbo-Q3_K.gguf
echo "IMAGE DONE"
get $V $HF/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors
get $V $HF/city96/umt5-xxl-encoder-gguf/resolve/main/umt5-xxl-encoder-Q4_K_M.gguf
get $V $HF/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors
get $V $HF/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors
get $V $HF/QuantStack/Wan2.2-TI2V-5B-GGUF/resolve/main/Wan2.2-TI2V-5B-Q4_K_S.gguf
echo "ALL DONE"
