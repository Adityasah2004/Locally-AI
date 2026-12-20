# Models and benchmarks

Every model is a quantised GGUF file run by llama.cpp (laptop: Vulkan, Colab: CUDA). "Abliterated" / "Heresy" models have their refusal behaviour removed, so they answer without lecturing; they keep the original model's knowledge and skills.

Speeds below were measured on this setup; "—" means not measured yet. Benchmark scores are the publishers' own figures from the model cards, linked in each row; they are not re-measured here.

## On the laptop (4 GB NVIDIA GPU, 14 GB RAM)

`models.ini` runs one model at a time (`--models-max 1`, `parallel = 1`); switching models takes 5–30 s.

| Group | Model | Quant | Size | What it's for | Measured speed |
|---|---|---|---|---|---|
| Chat | [Qwen3 8B Abliterated](https://huggingface.co/mradermacher/Qwen3-8B-abliterated-GGUF) | Q4_K_M | 4.7 GB | default all-rounder, tools, Hindi/Hinglish | 6.7 tok/s writing, ~100 tok/s reading |
| Think | Qwen3 8B Abliterated, thinking mode | Q4_K_M | (same file) | maths, planning, step-by-step | 6.7 tok/s |
| Chat | [Llama 3.1 8B Abliterated](https://huggingface.co/mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated-GGUF) | Q4_K_M | 4.6 GB | second opinion, writing style | — |
| Fast | [Qwen3 4B Abliterated](https://huggingface.co/mradermacher/Qwen3-4B-abliterated-GGUF) | Q4_K_M | 2.4 GB | quick answers, fits fully on the GPU | 19.7 tok/s |
| Fast | [Qwen3 1.7B Abliterated](https://huggingface.co/mradermacher/Qwen3-1.7B-abliterated-GGUF) | Q4_K_M | 1.1 GB | instant replies, summaries | — |
| Code | [Qwen2.5 Coder 7B](https://huggingface.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF) | Q4_K_M | 4.4 GB | writing and explaining code | — |
| Code | [Qwen2.5 Coder 3B / 1.5B](https://huggingface.co/bartowski/Qwen2.5-Coder-3B-Instruct-GGUF) | Q4_K_M | 1.8 / 0.9 GB | fast code, autocomplete | — |
| Reason | [DeepSeek R1 Distill Qwen 7B](https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF) | Q4_K_M | 4.4 GB | long reasoning, puzzles | — |
| Vision | [Gemma 3 4B](https://huggingface.co/ggml-org/gemma-3-4b-it-GGUF) | Q4_K_M | 2.4 GB + projector | photos, Indian-language text in images | — |
| Vision | [Qwen2.5 VL 3B](https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF) | Q4_K_M | 1.8 GB + projector | screenshots, documents, scanned PDFs | — |
| Translate | [Sarvam Translate](https://huggingface.co/mradermacher/sarvam-translate-GGUF) | Q4_K_M | 2.4 GB | 22 Indian languages | — |

Raising the throughput: `parallel = 1` (one conversation at a time) freed enough GPU memory to keep more layers on the card — the 4B went from 11.6 to 19.7 tok/s and the 8B from 3.5 to 6.7 tok/s. A q8_0 KV cache was tried and dropped to keep full accuracy.

### Voice, pictures, video

| Task | Model | Where it runs | Measured |
|---|---|---|---|
| Live transcription | [Whisper small q5_1](https://huggingface.co/ggerganov/whisper.cpp) | integrated GPU | preview every ~1.3 s, final ~1.3 s after you stop |
| Accurate transcription | Whisper large-v3-turbo | integrated GPU | 99 languages incl. Hindi, Marathi, Tamil… |
| Read aloud | [Kokoro 82M](https://github.com/thewh1teagle/kokoro-onnx) | CPU | English + Hindi voices |
| Read aloud | [Piper](https://huggingface.co/rhasspy/piper-voices) | CPU | Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Nepali, Tamil, Telugu, Urdu |
| Pictures | [Z-Image Turbo](https://huggingface.co/leejet/Z-Image-Turbo-GGUF) Q3_K | NVIDIA GPU | ~40 s per image |
| Video | [Wan 2.1 T2V 1.3B](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged), [Wan 2.2 TI2V 5B](https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF) | NVIDIA GPU | — |

## On Google Colab (free T4, 15 GB) — `llm cloud start`

Bigger models, reached through an SSH tunnel at `127.0.0.1:8180`. While connected, the chat uses them instead of the laptop's 8B and vision models.

| Model | Quant | Use | Measured on T4 | Published benchmarks |
|---|---|---|---|---|
| [GLM-4.7 Flash Heresy](https://huggingface.co/mradermacher/GLM-4.7-Flash-absolute-heresy-i1-GGUF) (30B MoE) | i1-Q3_K_M | **uncensored** chat | 25–36 tok/s writing, ~300 tok/s reading | as GLM-4.7 Flash |
| [GLM-4.7 Flash](https://huggingface.co/unsloth/GLM-4.7-Flash-GGUF) (30B MoE) | UD-Q3_K_XL | Think, Code | 29 tok/s | AIME25 91.6 · GPQA 75.2 · SWE-bench Verified 59.2 |
| [Gemma 4 26B-A4B](https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF) | UD-IQ4_XS + projector | Vision, many languages | 18.7 tok/s | MMLU-Pro 82.6 · GPQA 82.3 · LiveCodeBench 77.1 · τ²-bench 68.2 |

Tried and dropped:

| Model | Why |
|---|---|
| Qwen3.8 27B (official and [abliterated](https://huggingface.co/huihui-ai/Huihui-Qwen3.8-27B-abliterated)) — GPQA 89.2, LiveCodeBench 90.3 | the best scores, but on a T4 (sm75) llama.cpp falls back to the CPU: unusably slow. Worth it on a newer GPU. |
| Qwen3 14B / Qwen2.5 Coder 14B / Gemma 3 12B | the first lineup: 18 tok/s writing, 620 tok/s reading — replaced by the stronger GLM-4.7 / Gemma 4 set |
| Qwen4 35B-A3B | smallest file 28.7 GB, too big for the T4 |

Comparison: the laptop's 8B writes 6.7 tok/s, so Colab is 3–5× faster with much larger models. The free session can be reclaimed by Google; `llm cloud start` gets a new one (first start downloads ~40 GB on the Colab machine, about 4 minutes).

## Reproducing the measurements

```bash
python3 ask.py "Chat · Qwen3 8B Abliterated" "Explain monsoon winds in 5 lines"   # prints tokens/s writing and reading
```
Colab models answer the same API at `http://127.0.0.1:8180/v1/chat/completions`.
