# Setting up Locally AI from scratch

A private ChatGPT/Claude-style assistant that runs on your own laptop: a dozen open models you can switch between, a chat page, web search, documents, a canvas, charts, voice in and out, image and video generation, browser control, Gmail and MCP connectors, and an optional free Google Colab GPU for bigger models. No Ollama, no cloud account needed.

Built and tested on Fedora 44 (GNOME, Wayland) on a laptop with 14 GB RAM, a 4 GB NVIDIA GPU and an integrated AMD GPU. Other Linux distributions work with the equivalent packages. Model list and speed measurements: [MODELS.md](MODELS.md).

## 1. What you need

| | Minimum | Used here |
|---|---|---|
| RAM | 8 GB | 14 GB |
| GPU | any Vulkan GPU (or CPU only, slower) | 4 GB NVIDIA GPU for models, integrated AMD GPU for Whisper |
| Disk | 15 GB for a small set | ~52 GB for everything |

```bash
sudo dnf install -y git cmake gcc-c++ make curl python3 python3-pip \
  vulkan-headers vulkan-loader-devel glslc libcurl-devel openssl-devel \
  ffmpeg poppler-utils libreoffice-core libreoffice-writer libreoffice-calc
```
- `ffmpeg`: voice input. `poppler-utils`: PDFs. LibreOffice: Word/Excel/PowerPoint reading and canvas downloads.
- NVIDIA users: the proprietary driver (`akmod-nvidia`) provides Vulkan; check with `vulkaninfo --summary`.

## 2. Get the code

The scripts expect the folder at `~/AI`.

```bash
git clone https://github.com/Adityasah2004/Locally-AI.git ~/AI
cd ~/AI
mkdir -p ~/.local/bin && ln -sf ~/AI/bin/llm ~/.local/bin/llm
```

## 3. Build the engines (Vulkan)

```bash
cd ~/AI
git clone https://github.com/ggml-org/llama.cpp.git
cmake -S llama.cpp -B llama.cpp/build -DGGML_VULKAN=ON -DCMAKE_BUILD_TYPE=Release
cmake --build llama.cpp/build -j --target llama-server

git clone https://github.com/ggml-org/whisper.cpp.git
cmake -S whisper.cpp -B whisper.cpp/build -DGGML_VULKAN=ON -DCMAKE_BUILD_TYPE=Release
cmake --build whisper.cpp/build -j --target whisper-server

# optional: pictures and videos
git clone --recursive https://github.com/leejet/stable-diffusion.cpp.git sdcpp
cmake -S sdcpp -B sdcpp/build -DSD_VULKAN=ON -DCMAKE_BUILD_TYPE=Release
cmake --build sdcpp/build -j
```
Tested with llama.cpp `80d05b1`, whisper.cpp `c331e9c`, stable-diffusion.cpp `3bde50d`.

## 4. Python helpers (voice output, browser control)

The tools helper itself (`tools/server.py`) uses only the Python standard library. Read-aloud and browser control run in a virtual environment:

```bash
python3 -m venv ~/AI/venv
~/AI/venv/bin/pip install kokoro-onnx piper-tts soundfile onnxruntime playwright
~/AI/venv/bin/playwright install chromium
```

## 5. Download the models

All resumable — re-run if a download stops.

```bash
~/AI/download-models.sh   # chat, think, code, reasoning, vision, translation (~35 GB)
~/AI/download-voice.sh    # Whisper speech-to-text, Kokoro + Piper voices (Hindi, Bengali, Tamil, Telugu, …)
~/AI/download-gen.sh      # optional: Z-Image Turbo (pictures), Wan 2.1/2.2 (video)
```

| Group | Models |
|---|---|
| Chat | Qwen3 8B Abliterated, Llama 3.1 8B Abliterated, Qwen3 4B / 1.7B Abliterated (fast) |
| Think / Reason | Qwen3 8B thinking mode, DeepSeek R1 Distill 7B |
| Code | Qwen2.5 Coder 7B / 3B / 1.5B |
| Vision | Gemma 3 4B (Indian languages), Qwen2.5 VL 3B (screenshots, documents) |
| Translate | Sarvam Translate (22 Indian languages) |
| Voice | Whisper small (live) + large-v3-turbo (accurate), Kokoro, Piper |
| Create | Z-Image Turbo, Wan 2.1 1.3B, Wan 2.2 TI2V 5B |

Model paths in `models.ini` are relative to `~/AI` (`llm start` runs from there). To add or change a model, edit `models.ini` (one `[Group · Name]` section per model) and run `llm restart`.

## 6. Start it

```bash
llm start      # model server :8080 (serves the chat page), tools helper :8090
llm open       # opens http://localhost:8080
llm status
```

Optional extras:
- **Web search** (private SearXNG in Docker): `sudo systemctl enable --now docker.socket && llm setup-search`
- **Colab GPU** (free T4, bigger models): install the `colab` CLI and sign in, then Settings → Models → Start, or `llm cloud start`. See the Colab section in README.md.
- **Gmail**: Settings → Connectors, with a Google app password. Sending always asks you first.

## Layout

| Path | What it is |
|---|---|
| `ui/index.html` | the whole chat app (one file) + `ui/vendor` (KaTeX, Chart.js) |
| `tools/server.py` | helper: search, page reading, documents, memory, voice, image/video jobs, connectors, Colab control |
| `tools/tts.py`, `tools/browser.py` | read-aloud and browser-control services (run in the venv) |
| `models.ini` | model list for the llama.cpp router |
| `bin/llm` | start / stop / status command |
| `cloud/` | Colab GPU scripts |

Private data never leaves `~/AI` and isn't in this repository: chats live in the browser, memory in `memory.json`, attached documents in `docs/`, connector settings in `connectors.json` (mode 0600), pictures in `outputs/`.
