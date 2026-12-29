"""Where everything lives and which ports are used. The installed app sets these; without them it's the developer copy in ~/AI."""
import json
import os
import pathlib

HOME = pathlib.Path.home()
ROOT = pathlib.Path(os.environ.get("LAI_HOME") or HOME / "AI")          # chats, notes, models, engines
PACKAGED = bool(os.environ.get("LAI_HOME"))
CODE = pathlib.Path(__file__).resolve().parent
PORT = int(os.environ.get("LAI_PORT") or 8080)                          # model server, which also serves the page
TOOLS_PORT = int(os.environ.get("LAI_TOOLS_PORT") or PORT + 10)         # the helper (the page expects it at +10); the next few are for speech and the browser
LLAMA = f"http://127.0.0.1:{PORT}"
HELPER = f"http://127.0.0.1:{TOOLS_PORT}"


def engine(name, dev):
    """A program from the installed app's engines folder, or the developer's own build."""
    return ROOT / "engines" / name if PACKAGED else ROOT / dev


def models_dir():
    """Where models are saved: the folder chosen in the setup guide (the app writes it to app.json), or the usual one."""
    if PACKAGED:
        try:
            p = pathlib.Path(json.loads((ROOT / "app.json").read_text("utf-8")).get("models") or "")
            if p.is_absolute():
                return p
        except (OSError, ValueError, AttributeError, TypeError):
            pass
    return ROOT / "models"


def model_file(rel):
    """A voice or picture file. One saved before another folder was chosen still counts."""
    new, usual = models_dir() / rel, ROOT / "models" / rel
    return usual if usual.exists() and not new.exists() else new


def shown(p):
    s, home = str(p), str(HOME)
    return "~" + s[len(home):] if s == home or s.startswith(home + "/") else s
