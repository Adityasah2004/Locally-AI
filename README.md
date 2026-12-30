# Locally AI

A free Linux app that runs AI models on your own computer. It finds the models you already have, picks one for each request, and lets it use your calendar, mail, notes and files.

**[Website and live demo](https://adityasah2004.github.io/Locally-AI/)** | **[Download](https://github.com/Adityasah2004/Locally-AI/releases/latest)** | [What's new](#whats-new) | [Plans](#plans)

[![Releases](https://adityasah2004.github.io/Locally-AI/downloads.svg)](https://github.com/Adityasah2004/Locally-AI/releases)

![Three requests in the app: what's on the calendar tomorrow, a chart of daily steps, and a website for a pottery class.](site/img/demo.gif)

*Recorded in the [live demo](https://adityasah2004.github.io/Locally-AI/), which uses made-up data and replies written in advance. In the app, your own model answers.*

## Install

You need 64-bit Linux and 8 GB of memory. A graphics card helps but isn't required.

**AppImage, for any distribution**

```bash
curl -LO https://github.com/Adityasah2004/Locally-AI/releases/download/v0.1.0/Locally-AI-0.1.0-x86_64.AppImage
chmod +x Locally-AI-0.1.0-x86_64.AppImage
./Locally-AI-0.1.0-x86_64.AppImage
```

**Ubuntu, Debian and Mint**

```bash
curl -LO https://github.com/Adityasah2004/Locally-AI/releases/download/v0.1.0/locally-ai_0.1.0_amd64.deb
sudo apt install ./locally-ai_0.1.0_amd64.deb
```

`SHA256SUMS` on the release page lets you check a download with `sha256sum -c --ignore-missing SHA256SUMS`.

On the first start, a setup guide lists every file it will download with its size and source, checks your hardware, and suggests models. Mail, calendar and news are optional.

## What it does

- **Models in one list.** It finds GGUF files from Ollama, LM Studio, Jan and GPT4All and uses them where they are. Auto picks a model for each request.
- **Tools.** Models can search the web, read pages, run small programs, and work with your calendar, mail and notes. Mail is sent only after you approve it.
- **Canvas.** Ask for a report, a spreadsheet, a chart or a web page. It opens beside the chat, where you can edit it, go back to an older version and download it.
- **Charts and widgets in the reply.** A chart or a small calculator can appear inside the answer.
- **Memory.** Tell it a fact once and later chats use it. You can edit or delete each one.
- **Voice.** Speak instead of typing, and have answers read aloud. Both run on your computer.
- **Pictures.** It makes pictures from a description. This is an optional 6 GB download.
- **Scheduled jobs.** Describe a job in a sentence and say when. The computer has to be on.
- **Overview.** News on your topics, summed up by your own model.
- **Apps and skills.** Connect other apps through MCP and add skills written as `SKILL.md`.
- **Compare.** Two models answer without names and you vote.

[GUIDE.md](GUIDE.md) explains each part.

## What's new

**0.1.0, 29 December 2026.** The first release as an installable app.

- AppImage for any 64-bit Linux, and a `.deb` for Ubuntu, Debian and Mint
- Setup guide that shows every download with its size and source, and finds models you already have
- Canvas, charts and small widgets in replies
- Memory, voice, pictures and scheduled jobs

The [changelog](CHANGELOG.md) lists every change, fix and known problem.

## Plans

The goal is an assistant like Claude or ChatGPT that runs on your own computer, knows your work, and keeps everything it learns in files you control.

These have no dates, and the order may change.

**First, make it solid**

- [ ] Test on AMD and Intel graphics cards, and on cards with more memory
- [ ] Test the `.deb` on a real desktop, and mail with a real account
- [ ] Automatic updates and signed downloads

**Your data**

- [ ] One export with everything: chats, notes, calendar, memory and files, in formats other programs can open
- [ ] A page that shows all the data the app keeps, where you can open or delete any of it
- [ ] Bring in your old chats from Claude and ChatGPT

**Knows your work**

- [ ] Projects: a place for each piece of work, with its own chats, files, instructions and memory
- [ ] Ask questions about a whole folder of your documents, with links to the pages it used
- [ ] A morning summary of your calendar, to-dos, mail and news

**Does more for you**

- [ ] Longer jobs: it writes a plan, you approve it, and it works through the steps
- [ ] Work on files in a folder you choose, and show each change before saving it
- [ ] Better use of bigger models on bigger cards

You can help with the first group by trying the app and saying [which hardware it worked on](https://github.com/Adityasah2004/Locally-AI/discussions). For code, start with a [good first issue](https://github.com/Adityasah2004/Locally-AI/labels/good%20first%20issue). To suggest something else, open an issue.

## What leaves your computer

Your chats, notes and files stay on your computer. The app goes online when you download parts or models, when a model searches the web or opens a page, and when you connect mail, a calendar, news or an app. There are no accounts and no usage tracking. The privacy notice in the app (Settings, Privacy) lists each case.

## Known limits

- Version 0.1.0 is the first release. It was tested on Fedora 44 with an NVIDIA card, and in Ubuntu 22.04 and Debian 13 containers without a graphics card.
- Not tested yet: AMD and Intel graphics cards, a real mail account, and the `.deb` on a real desktop.
- Small models make mistakes. Check anything that matters.
- The app doesn't update itself. Windows and Mac aren't supported.

## Measurements

The questions, scoring and answers behind the numbers on the website are in [`site/make/benchmark`](site/make/benchmark) and [`site/make/pages`](site/make/pages). Models and their speeds are in [MODELS.md](MODELS.md).

## Run or build it from source

- [SETUP.md](SETUP.md): run it from source without the installer
- [CONTRIBUTING.md](CONTRIBUTING.md): folders, tests and how to build the AppImage and `.deb`
- [app/PLAN.md](app/PLAN.md): how the installable app is put together

## Help and security

Report problems in [Issues](https://github.com/Adityasah2004/Locally-AI/issues). For a security problem, follow [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). Parts made by others keep their own licences, listed in [THIRD-PARTY.md](THIRD-PARTY.md). Models have licences of their own, shown before you download them.
