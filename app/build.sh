#!/bin/bash
# Builds the .deb and the AppImage in a Debian container, so it works the same on any computer. Needs Docker.
set -e
cd "$(dirname "$0")"; OUT="${XDG_CACHE_HOME:-$HOME/.cache}/locally-ai-dist"; mkdir -p "$OUT" "$OUT-cache"
[ -d node_modules/electron ] || npm install --no-audit --no-fund
[ -x node_modules/electron/dist/electron ] || node node_modules/electron/install.js
docker run --rm --user "$(id -u):$(id -g)" --security-opt label=disable -e HOME=/cache -e XDG_CACHE_HOME=/cache -v "$OUT-cache:/cache" -v "$OUT:/out" \
  -v "$(realpath ..)/tools:/src/tools:ro" -v "$(realpath ..)/ui:/src/ui:ro" -v "$PWD:/src/app" -w /src/app node:22-bookworm \
  npx electron-builder --linux --x64 -c.directories.output=/out
(cd "$OUT" && sha256sum *.deb *.AppImage > SHA256SUMS && ls -lh *.deb *.AppImage)
