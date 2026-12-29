# Locally AI as an installable app: plan

Goal: someone downloads one file, installs it, and a setup guide does the rest. No terminal, no `llm` command.

## Decisions
| Question | Choice | Why |
|---|---|---|
| Window | Electron (Chromium inside) | Works the same on every distribution. The GNOME window (desktop/) needs very new system parts, so it can't be shipped widely |
| Files offered | `.AppImage` (any distro) and `.deb` (Ubuntu, Debian, Mint); x64 | One build makes both |
| Engines | Official portable builds, downloaded in setup at a fixed version and checked by SHA-256 | Our own builds only run on processors like this laptop's |
| Python | A private copy, downloaded in setup | Nothing is installed system-wide, no password needed |
| Data | `~/.local/share/locally-ai` (`LAI_HOME`); the developer copy keeps `~/AI` | Normal place for app data; the two never mix |
| Ports | 41080 / 41090, the next free ones if taken | 8080 is often in use |
| Models offered | Openly licensed (Apache 2.0) from their makers or well-known converters | Safe to recommend to strangers. Uncensored models aren't suggested, but anyone can add their own |
| Oldest systems | Ubuntu 22.04, Debian 12, Fedora 35 (glibc 2.34). Pictures and video: Ubuntu 24.04, Debian 13 (glibc 2.38) | What the engine builds need |

## The setup guide
1. **Welcome**: what it is, what will happen.
2. **What gets installed**: every part with size, source, licence and folder; needed ones are fixed, extras (voice typing, pictures) can be ticked. Shows total and free space. Nothing is downloaded before "Yes, install".
   The folder for models is asked here and on the next two steps. It's kept in `app.json`; `paths.models_dir()` and `parts.js` read it.
3. **Your computer**: the hardware and what it means, then a choice: our suggestion, only models already here, or choose yourself.
4. **Choose models**: files already on the computer and new ones by use, with size and expected speed. Files that are found are used where they are.
5. **News**: ready sets of topics, your own topics, all topics, a daily time.
6. **Mail and calendar**: Gmail with an app password, other mail, a calendar link.
7. **Terms**: short version, full terms, privacy notice (`ui/legal.js`). Asked again when the version changes.
8. **Dashboard**. Model downloads continue in the background.

Closing half-way is fine: it continues at the same step.

## Building steps
- [x] 1. Free the code from `~/AI` and fixed ports
- [x] 2. Part installer: download, check, unpack, resume
- [x] 3. App shell: starts and stops the engines, window, mascot icon
- [x] 4. Hardware scan for any graphics card, search for existing models, recommendations
- [x] 5. Setup guide screens
- [x] 6. Build AppImage and .deb; test on clean Ubuntu 22.04 and Debian
- [x] 7. Release: version 0.1.0 and the website were published on 29 December 2026 under the MIT licence. Signing and automatic updates aren't done

Checked on 29 December 2026: the whole guide on clean Ubuntu 22.04 and Debian 13 (.deb, in containers without a graphics card) and on Fedora 44 (AppImage, NVIDIA card).
Not checked: a desktop session on another real computer, AMD and Intel cards, picture making, connecting a real mail account.

## Website
`site/` is a static page for GitHub Pages; `.github/workflows/pages.yml` publishes it from main. Its download links point to the release called v0.1.0.
- `site/demo/` is the app's own interface with a pretend backend. Don't edit it: change `site/make/` and run `python3 site/make/build-demo.py`, also after changes to `ui/`
- `site/make/benchmark/` holds the questions, scoring and results behind the numbers on the page. Repeat them before changing a number
- `site/tiles.js` runs the interactive tiles. Its model list and grades copy `tools/firstrun.py` and `fit()` in `tools/advisor.py`: change both together
- `site/pages/` holds pages really made by small models; `site/make/pages/` has the requests, the models' answers and the scoring. Don't edit the pages by hand: the site says nobody did
- The comparison with other apps was checked on 29 December 2026 and goes out of date quickly

## Before publishing
- Licence: MIT, chosen by the owner on 29 December 2026 (`LICENSE`, `THIRD-PARTY.md`)
- Someone qualified should read the terms: see `legal/REVIEW.md`
- **Add-ons** (Settings, Add-ons; `tools/extras.py`, `ui/extras.js`): private search (SearXNG, no Docker), reading aloud, more voices, browser control. Each has its own Python environment in `engines/<name>`; packages are pinned with hashes in `tools/locks/`. To update: change the version, run `uv pip compile --generate-hashes`, test
- Anything that isn't installed is hidden or shows a Set up button (`can()` in `server.py`, `usable()` in `extras.js`)
- Without private search the app uses DuckDuckGo, then Wikipedia; news comes from Google News. Bing isn't used: it answers automated searches with unrelated, sometimes adult, pages
- Clips need the Wan models, which the app can't download yet; the option only shows when they're there
- Raise the version in package.json, run build.sh, attach both files and SHA256SUMS to a GitHub release

## Not in the first version
Reading aloud and browser control (they need large extra Python packages), automatic updates, Windows and Mac.

## Left to do after 0.1.0 (29 December 2026)
- Try a real mailbox, AMD and Intel cards, and the `.deb` on a real desktop
- Have the terms read by someone qualified
- Signing and automatic updates
