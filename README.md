# Locally AI

A private, Claude/ChatGPT-style assistant that runs on your own laptop with open models (llama.cpp, Vulkan). **New here? Start with [SETUP.md](SETUP.md).** Models and speeds: [MODELS.md](MODELS.md).

Open: `llm open` → http://localhost:8080

| Command | What it does |
|---|---|
| `llm start` / `stop` / `restart` | models server (:8080) + web-tools helper (:8090) + SearXNG (:8888, if installed) |
| `llm status` | shows which parts are running |
| `llm setup-search` | one-time: installs SearXNG in Docker so web search works |
| `llm log` | follow the model server log |

## Web search
DuckDuckGo blocks automated searches, so search goes through a private SearXNG on your laptop.
One-time setup:

    sudo systemctl enable --now docker.socket
    llm setup-search

Opening pages ("read this link") works without SearXNG.

## In the chat
- **Tools**: web search, open pages, calculator, date & time. The model decides when to use them. They don't work with Translate and Reason models.
- **Skill**: saved instructions. Built-in ones (Hinglish buddy, UPSC mentor, …), your own, every SKILL.md on this laptop (Claude Code, Codex, installed Claude plugins — search box at the top), and **Import from GitHub** (a SKILL.md link, a skill folder, or a whole repo; saved to `~/AI/skills`). Only the instructions are used — scripts inside skills never run. Long skills are cut to ~3k tokens; they work best with the 8B models.
- **Show thinking**: shows the reasoning of Think and Reason models.
- **＋**: attach documents (PDF, Word, Excel, slides, text, code) or images (images need a Vision model).

Files: `models.ini` (model list), `ui/index.html` (chat page), `tools/server.py` (helper), `download-models.sh`, `download-voice.sh`, `download-gen.sh`.

## Pictures and videos
- In the message box, click **Create → Image** (or **Video**), type a description and send. Or in a normal chat just say "draw a…".
- Image: Z-Image Turbo. Quick = 512 px, about 50 s. Good = 768 px, about 3–4 min. It's good at putting short words into the picture.
- Video: Wan 2.1 1.3B (Fast, 480×288, about 8 min for 1.5 s). Better = Wan 2.2 5B, and can start from a picture you attach with **+** (much slower).
- While something is being made, the chat model is unloaded to free the graphics card, and chat messages wait until it's done (or press Cancel).
- Results are saved in `~/AI/outputs/<date>/` next to a `.json` file with the prompt and seed. Settings → Creations shows them all.
- Engine: `~/AI/sdcpp` (stable-diffusion.cpp, Vulkan). Models: `~/AI/models/image-zimage`, `~/AI/models/video-wan`. Re-download with `~/AI/download-gen.sh`.

## Agents, browser control and connectors
- New agents (Settings → Agents): Deep researcher (several searches, cited report), Email assistant, Writer & editor, Study tutor, Translator, Browser agent.
- **Browser control:** the Browser agent (or Tools → Browser control) opens sites in a separate Chrome window with its own profile (`~/AI/browser-profile`). It asks before every click or typing, unless you press "Allow for this chat". It refuses password boxes, and it can't open pages on this laptop or your home network.
- **Gmail:** Settings → Connectors. Use an app password from myaccount.google.com/apppasswords (needs 2-Step Verification). The assistant can search, read and save drafts; it always shows the email and waits for your OK before sending.
- **MCP servers:** Settings → Connectors → add the command, e.g. `npx -y @modelcontextprotocol/server-filesystem ~/Documents`. Each tool use asks first unless you turn on "No asking" for that server.
- Saved logins and keys are kept in `~/AI/connectors.json` (only you can read it).

## Live voice input
Click the mic and talk: words appear as you speak (a quick preview about every second), and each sentence is finalised at your pauses with the quality you chose in Settings → Voice. Click the mic again to finish (Esc cancels). Turn off "Live transcription" in Settings → Voice to go back to transcribing once at the end. With the language on Auto, it detects the language on your first sentence and keeps it for the rest of that recording; set the language in Settings → Voice if you switch between languages within a recording.

## Colab GPU (free T4, 15 GB)
Settings → Models → **Start** (or `llm cloud start`) asks Google Colab for a free T4 and runs bigger models on it:
- **GLM-4.7 Flash Heresy** — uncensored chat (abliterated GLM-4.7 Flash, 30B MoE). Measured 25–36 words/s.
- **GLM-4.7 Flash** — the official model, as *Think* (reasoning on) and *Code* (SWE-bench Verified 59, AIME25 92). 29 words/s.
- **Gemma 4 26B** — vision, many languages including Indian ones (MMLU-Pro 83, GPQA 82). 19 words/s.

An SSH tunnel makes them appear at http://127.0.0.1:8180; while connected, chats that would use the laptop's Chat, Think, Code or Vision models use the Colab ones instead (turn off "Prefer Colab when connected" to choose yourself). The laptop's 8B writes 6.7 words/s. Qwen3.8 27B was tried and dropped: on a T4 it falls back to the CPU and is unusably slow. The first start downloads about 40 GB onto the Colab machine (4 minutes); a free session can be taken back by Google after a while, and Start gets a new one.

## Documents
Attach PDFs, Word, Excel, PowerPoint, OpenDocument, CSV, text and code files with **+**. The tools helper extracts the text (`~/AI/docs`), scanned PDFs are sent to a Vision model as page pictures, and the chat keeps only a reference. Short documents go to the model whole; long ones are cut into parts and the parts that best match your question are used (you'll see a note when that happens).

## Canvas
Ask for a report, letter, plan, table, budget, chart or small web page and the model writes it into a panel beside the chat (the *Canvas* tool, on by default). Docs support headings, tables and maths; sheets are editable with formulas (`=SUM(B2:B5)`, `=B2*12`); charts use the bundled Chart.js; web pages run in a sealed frame. Every change is a new version (‹ ›), you can edit it yourself, and ask the model to change it. **Download** gives Word, PDF, Markdown, Excel, CSV, PNG or HTML (Word/PDF/Excel are made by LibreOffice through the tools helper). Maths in chat replies (`$…$`, `$$…$$`) is drawn with the bundled KaTeX.
It switches off after 45 minutes unused, and `llm stop` releases it too (`llm restart` keeps it). Free GPUs aren't always available; if Start fails, try again later. Files: `~/AI/cloud/` (cloud.sh runs on the laptop; remote_*.sh run on Colab).
