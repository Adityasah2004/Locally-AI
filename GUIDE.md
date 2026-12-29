# How each part works

A reference for the parts of Locally AI. For installing the app, see the [README](README.md).

Paths here are for running from source in `~/AI`. The installed app keeps the same files in `~/.local/share/locally-ai` and doesn't need the `llm` command.

## The `llm` command (from source only)

| Command | What it does |
|---|---|
| `llm app` | opens the desktop window (`desktop/`, GNOME) |
| `llm open` | opens http://localhost:8080 in a browser |
| `llm start` / `stop` / `restart` | model server (:8080), tools helper (:8090) and SearXNG (:8888, if installed) |
| `llm status` | shows which parts are running |
| `llm setup-search` | one time: installs SearXNG in Docker for web search |
| `llm log` | follows the model server's log |

## Web search
DuckDuckGo blocks automated searches, so search goes through a private SearXNG on your laptop.
One-time setup:

    sudo systemctl enable --now docker.socket
    llm setup-search

Opening pages ("read this link") works without SearXNG.

## In the chat
- **Tools**: web search, open pages, calculator, date & time. The model decides when to use them. They don't work with Translate and Reason models.
- **Skill**: saved instructions. Built-in ones (Hinglish buddy, UPSC mentor, …), your own, every SKILL.md on this laptop (Claude Code, Codex, installed Claude plugins — search box at the top), and **Find more skills** (a SKILL.md link, a skill folder, or a whole repo; saved to `~/AI/skills`). Only the instructions are used — scripts inside skills never run. Long skills are cut to ~3k tokens; they work best with the 8B models.
- **Show thinking** (in the model menu): shows the reasoning of Think and Reason models.
- **Check facts** (in the model menu, on by default): for factual questions the app searches the web and reads pages first, then marks any number or name in the answer that those pages don't contain. Your question goes to the search engines and Wikipedia. Turn it off to stay offline.
- **Think harder** (`/think`): works the answer out step by step before replying. Sums do this on their own.
- **Memory** (under the message box): how much of the model's memory this chat has used. When it fills up, older messages are summarised.
- **＋**: attach documents (PDF, Word, Excel, slides, text, code) or images (images need a Vision model).

Files: `models.ini` (model list), `ui/index.html` (chat page), `tools/server.py` (helper), `download-models.sh`, `download-voice.sh`, `download-gen.sh`.

## Overview, calendar, inbox, notes, scheduled tasks and compare
In the sidebar. Your data is in `~/AI/planner.db`, logins in `~/AI/connectors.json` (only you can read them). Code: `tools/planner.py`, `radar.py`, `mailer.py`, `calsync.py`, `advisor.py`, and `ui/workspace.js`/`.css`.
- **Overview**: *Scan now* checks news, Hacker News, GitHub, Product Hunt, Hugging Face models and papers, and RSS feeds for the topics you list. *Browse* next to Topics and Feeds offers 79 topics and 65 tested feeds (up to 16 and 40 at a time; the lists are in `tools/catalogue.py`), and you can add your own. Then the model opens the six most promising pages and describes each from what the page says (a scan takes about 3 minutes). Stories told by several sites are shown once. *Explain* gives a fuller explanation in place, and the thumbs teach it what to put first next time. It can also scan by itself every day.
- **Calendar**: month and week views, repeating events, to-dos and desktop notifications. *Dates in your mail* lets the model look for appointments and due dates in recent mail; you choose what gets added.
- **Inbox**: all your mail accounts together. Sorts, summarises and writes replies into your drafts. It never sends from there.
- **Notes**: a formatted editor (stored as Markdown), tags, sorting, and 30 days of *Recently deleted*. *Edit with AI* shortens, corrects, translates (with Sarvam when installed) or turns text into to-dos. *Save* on an Overview item makes a full note: the model reads the page (or, if the site blocks that, the product's own site found by search). *Fill in from the link* does the same for a short note with a link.
- **Scheduled**: describe a task in plain words, check the filled-in form, and try it before saving. Results have their own list. Tasks run only while `llm` is running; one missed by less than 12 hours runs at the next start, an older one is marked as skipped. On battery below 30% they wait for the charger. A task searches the web before it sees anything private, and links that weren't in its sources are removed.
- **Models → Compare**: two models answer without names and you vote, on one question or a set of five (everyday, coding, Hindi, UPSC, summarising, reasoning), with scores per topic. *My models* lists, removes and sets the default model; *Get more* installs popular ones that fit your hardware.

### Installing and removing models
*Models → Get more → Install*, or paste a Hugging Face GGUF link in the same box. The download can be paused and continues after a restart; the checksum is compared; the model is added to `models.ini` (backup in `models.ini.bak`), the model server refreshes its list, and the model is asked one question. If that fails it is taken out again. 4 GB of disk space is always kept free.
The folder new models are saved in, and extra folders to load `.gguf` files from, are at the bottom of *My models* and in **Settings → Models**. Code: `tools/installer.py`.

### Connecting accounts (Settings → Connectors)
- **Gmail**: an app password from myaccount.google.com/apppasswords.
- **Other mail**: any IMAP/SMTP server; the settings are filled in for known providers. Outlook.com/Hotmail doesn't work, because Microsoft stopped password sign-in for mail apps.
- **Google Calendar** (read-only): paste the calendar's secret iCal address.
- **CalDAV** (two-way): iCloud, Nextcloud, Fastmail, Zoho, Yahoo and others.
- **iCal link**: any calendar, read-only.

## Safety and your chats
- **Chats** are saved in `~/AI/chats.db`, so every browser on this laptop shows the same ones, and photos no longer fill the browser's storage. Without the helper they wait in the browser and are saved when it's back.
- **Daily copies** of the chats and planner databases are kept for 7 days in `~/AI/backups`. To go back to one: `llm stop`, copy it over `chats.db` or `planner.db`, `llm start`. Chats still open in a browser may be added again. Saved logins (`connectors.json`) are not copied.
- **Other websites** can't use the model server or the helpers; only the chat page can.
- **Pages the AI opens** are checked at every redirect, and can't lead to this laptop or your home network.
- **Links written by the model** need your OK once a chat has read your email, calendar, notes or an app.
- Check it all: `python3 -m unittest discover -s ~/AI/tools/tests`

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
- **Email:** connect accounts in Settings → Connectors (see above). The assistant can search, read and save drafts; it always shows the email and waits for your OK before sending.
- **Apps and skills** (sidebar): a marketplace for MCP apps, skills and plugins. Type `/` in a chat to use one. *Apps* has a hand-checked list (Files, Git, Notion, GitHub, Canva, Linear and more), and a search of the public MCP registry, which is labelled as not checked. Online apps connect over https and sign in through your browser. Apps from the list that run on this laptop are installed at one fixed version without install scripts and run in a sandbox (`bwrap` + `pasta`): they see only the folder you choose and can't reach other services on this laptop. *Skills* come from [skills.sh](https://www.skills.sh) (popular, growing, by topic, with its security scan results), known GitHub collections or a public search; you read the text before adding it, and text that hides something or tries to trick the model is refused. *Added* manages everything: which tools are on, ask first, remove. "Add custom" takes an https address or a command; commands run **without** the sandbox. Logos come from GitHub, or DuckDuckGo's icon service for other sites, and are kept in `~/AI/logos`. Code: `tools/market.py`.
- Saved logins and keys are kept in `~/AI/connectors.json` (only you can read it).

## Live voice input
Click the mic and talk: words appear as you speak (a quick preview about every second), and each sentence is finalised at your pauses with the quality you chose in Settings → Voice. Click the mic again to finish (Esc cancels). Turn off "Live transcription" in Settings → Voice to go back to transcribing once at the end. With the language on Auto, it detects the language on your first sentence and keeps it for the rest of that recording; set the language in Settings → Voice if you switch between languages within a recording.

## Documents
Attach PDFs, Word, Excel, PowerPoint, OpenDocument, CSV, text and code files with **+**. The tools helper extracts the text (`~/AI/docs`), scanned PDFs are sent to a Vision model as page pictures, and the chat keeps only a reference. Short documents go to the model whole; long ones are cut into parts and the parts that best match your question are used (you'll see a note when that happens).

## Canvas
Ask for a report, letter, plan, table, budget, chart or small web page and the model writes it into a panel beside the chat (the *Canvas* tool, on by default). Docs support headings, tables and maths; sheets are editable with formulas (`=SUM(B2:B5)`, `=B2*12`); charts use the bundled Chart.js; web pages run in a sealed frame. Every change is a new version (‹ ›), you can edit it yourself, and ask the model to change it. **Download** gives Word, PDF, Markdown, Excel, CSV, PNG or HTML (Word/PDF/Excel are made by LibreOffice through the tools helper). Maths in chat replies (`$…$`, `$$…$$`) is drawn with the bundled KaTeX.
