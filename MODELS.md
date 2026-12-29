# Models and benchmarks

Every model is a quantised GGUF file run by llama.cpp (Vulkan). "Abliterated" / "Heresy" models have their refusal behaviour removed, so they answer without lecturing; they keep the original model's knowledge and skills.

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

## Reproducing the measurements

```bash
python3 ask.py "Chat · Qwen3 8B Abliterated" "Explain monsoon winds in 5 lines"   # prints tokens/s writing and reading
```
