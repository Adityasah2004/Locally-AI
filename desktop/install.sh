#!/bin/bash
# Adds Locally AI to the app grid.  install.sh | install.sh remove
ID=io.github.locallyai.LocallyAI; HERE="$(cd "$(dirname "$0")" && pwd)"; D="${XDG_DATA_HOME:-$HOME/.local/share}"
APP="$D/applications/$ID.desktop"; ICON="$D/icons/hicolor/scalable/apps/$ID.svg"
if [ "$1" = remove ]; then rm -f "$APP" "$ICON"; echo "Removed from the app grid"; exit; fi
/usr/bin/python3 -c 'import gi; gi.require_version("WebKit","6.0"); gi.require_version("Adw","1")' 2>/dev/null || { echo "Missing parts. Fedora: sudo dnf install webkitgtk6.0 libadwaita python3-gobject"; exit 1; }
mkdir -p "$(dirname "$APP")" "$(dirname "$ICON")"; cp "$HERE/$ID.svg" "$ICON"
cat > "$APP" <<EOF
[Desktop Entry]
Type=Application
Name=Locally AI
Comment=Your private assistant, running on this laptop
Exec=/usr/bin/python3 "$HERE/locally_ai.py"
Icon=$ID
Terminal=false
Categories=Utility;
Keywords=chat;ai;assistant;llm;notes;calendar;
StartupNotify=true
StartupWMClass=$ID
EOF
gtk-update-icon-cache -qtf "$D/icons/hicolor" 2>/dev/null; update-desktop-database -q "$D/applications" 2>/dev/null
echo "Installed: look for Locally AI in your apps"
