# Locally AI roadmap

| # | Feature | Status |
|---|---|---|
| 1 | Voice input — whisper.cpp on the AMD iGPU (Vulkan0), mic button in the composer | done |
| 2 | Read-aloud — Kokoro (English + Hindi voices), speaker button on replies | done |
| 3 | Indian-language voices — Piper voices, picked by the script of the reply | done |
| 4 | Auto model select — "Auto" in the model menu; rules: image→Vision, code→Coder, translate→Sarvam, hard reasoning→Think, else Fast/Chat | done |
| 5 | Memory — `remember` tool, stored on the laptop, injected into chats, editable in Settings | done |
| 6 | Context compression — summarise older turns when nearing the context limit | done |
| 7 | Deep research — sub-questions → search → read → notes → cited report [1][2] + sources (needs SearXNG) | done as the Deep researcher agent |
| 8 | More agents — Deep researcher, Email assistant, Writer, Study tutor, Translator, Browser agent | done |
| 9 | Connectors — Gmail via IMAP + app password (send always asks first); MCP client support | done (Gmail needs your app password) |
| 10 | Browser control — Playwright tools (open, read, click by text, type, screenshot) with approval before actions | done |
| 11 | Image generation — Z-Image Turbo via stable-diffusion.cpp (Vulkan), Image button + generate_image tool | done |
| 12 | Video generation — Wan 2.1 1.3B (text→video) and Wan 2.2 TI2V 5B (text/image→video), background jobs | done (Fast tested; Better = untested on this card) |

Web search needs SearXNG: `sudo systemctl enable --now docker.socket` then `llm setup-search`.
