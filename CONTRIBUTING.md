# Contributing

Bug reports and pull requests are welcome. For a large change, open an issue first.

## Folders

| Folder | What's in it |
|---|---|
| `ui/` | the interface: plain HTML, CSS and JavaScript, with no build step |
| `tools/` | the helper: Python, mostly the standard library |
| `app/` | the Electron window, the setup guide and the installers |
| `site/` | the website. `site/demo/` is generated: change `site/make/` and run `python3 site/make/build-demo.py` |
| `bin/`, `desktop/` | the `llm` command and a GNOME window for running from source |

## Test

```bash
python3 -m unittest discover -s tools/tests
```

If you change `ui/`, rebuild the demo too, because the website uses the same files.

## Build the installers

You need Node.js and Docker.

```bash
bash app/build.sh
```

The AppImage, the `.deb` and `SHA256SUMS` are written to `~/.cache/locally-ai-dist`.

## Release

1. Raise the version in `app/package.json` and add it to `CHANGELOG.md`.
2. Change the version in the links in `README.md` and on the website.
3. Build, then attach the three files to a GitHub release named after the version, such as `v0.1.0`.

## Rules for changes

- Don't include personal data, keys, or paths from your own computer.
- Say how you tested the change.
- If you change a number on the website, repeat the measurement in `site/make/` first.

Your contribution is published under the [MIT licence](LICENSE).
