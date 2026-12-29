"""Add-ons the person switches on in Settings: private web search, reading aloud, more voices and browser control.
Each gets a Python environment of its own in engines/<name>, so removing one is deleting a folder. Packages are fixed in locks/*.txt and every
file is checked against its SHA-256 before it's used."""
import hashlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request

import paths

LOCKS = paths.CODE / "locks"
ENGINES = paths.ROOT / "engines"
SEARCH_PORT = paths.TOOLS_PORT + 5
SEARXNG = {"url": "https://github.com/searxng/searxng/archive/d32e8c0b9d3457cb8fac222ab7696fe0dd1a7504.tar.gz", "size": 7002924,
           "sha256": "d5040481f9a86afb5e50f22d9c2c887677b3a124e50a35c7488d07abaa9975e7"}
VOICES = json.loads((LOCKS / "voices.json").read_text("utf-8"))
# disk: what the packages take once unpacked; get: what they are as a download
LIST = {"search": {"disk": 165_000_000, "get": 45_000_000}, "speech": {"disk": 215_000_000, "get": 75_000_000}, "voices": {"disk": 0, "get": 0}, "browser": {"disk": 170_000_000, "get": 50_000_000}}
KEEP_FREE = 1_000_000_000
_jobs, _lock, _search, _wake = {}, threading.Lock(), {}, threading.Event()


class Stopped(Exception):
    pass


def python(name):
    """The add-on's own Python, or the developer copy's shared one."""
    own = ENGINES / name / "bin/python"
    return own if (ENGINES / name / "ready").exists() or paths.PACKAGED else paths.ROOT / "venv/bin/python"


def _have(f):
    try:
        return paths.model_file(f["to"]).stat().st_size == f["size"]
    except OSError:
        return False


def installed(name):
    if name == "voices":
        return installed("speech") and all(map(_have, VOICES["voices"]))
    ok = (ENGINES / name / "ready").exists() or (name != "search" and not paths.PACKAGED and python(name).exists())
    return ok and (name != "speech" or all(map(_have, VOICES["speech"])))


def browser_program():
    """A browser of the Chrome family; browser control drives one that's already on the computer."""
    for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "brave-browser", "microsoft-edge", "microsoft-edge-stable", "vivaldi"):
        p = shutil.which(n)
        if p:
            return p
    return ""


def search_url():
    """Where a private search engine answers: the app's own, or one the person already runs."""
    for port in (SEARCH_PORT, 8888):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=0.8) as r:
                if r.status == 200:
                    return f"http://127.0.0.1:{port}/search"
        except (OSError, ValueError):
            pass
    return ""


def status():
    out = {}
    for k, x in LIST.items():
        files = [f for f in VOICES.get(k, []) if not _have(f)]
        out[k] = {"installed": installed(k), "get": x["get"] + sum(f["size"] for f in files), "disk": x["disk"] + sum(f["size"] for f in files), **{"busy": False, "stage": "", "error": "", "share": None}, **{a: b for a, b in list(_jobs.get(k, {}).items()) if a in ("busy", "stage", "error", "share")}}
    out["search"]["running"] = bool(search_url())
    out["search"]["own"] = out["search"]["installed"]
    out["browser"]["program"] = pathlib.Path(browser_program()).name
    return out


# ---------------- installing ----------------
def install(d):
    name = str(d.get("id"))
    if name not in LIST:
        raise ValueError("unknown add-on")
    if name == "voices" and not installed("speech"):
        raise ValueError("Set up reading aloud first")
    with _lock:
        if _jobs.get(name, {}).get("busy"):
            return status()
        _jobs[name] = {"busy": True, "stage": "Starting", "error": "", "share": None}
    threading.Thread(target=_work, args=(name,), daemon=True).start()
    return status()


def cancel(d):
    j = _jobs.get(str(d.get("id")))
    if j and j["busy"]:
        j["stop"] = True
        p = j.get("_p")
        if p:
            p.terminate()
    return {"ok": True}


def remove(d):
    name = str(d.get("id"))
    if name not in LIST or name == "voices" or _jobs.get(name, {}).get("busy"):
        raise ValueError("this can't be removed now")
    if name == "search":
        stop_search()
    shutil.rmtree(ENGINES / name, ignore_errors=True)
    _jobs.pop(name, None)
    return status()


def _work(name):
    j = _jobs[name]
    try:
        _install(name, j)
        _jobs[name] = {"busy": False, "stage": "", "error": "", "share": None}
        _wake.set()
    except Exception as e:
        stopped = j.get("stop") or isinstance(e, Stopped)
        msg = str(e) if isinstance(e, (ValueError, RuntimeError)) else "The download didn't work. Check the internet connection and try again" if isinstance(e, OSError) else f"{type(e).__name__}: {e}"
        _jobs[name] = {"busy": False, "stage": "", "error": "" if stopped else msg[:300], "share": None}


def _install(name, j):
    files = [f for f in VOICES.get(name, []) if not _have(f)]
    ENGINES.mkdir(parents=True, exist_ok=True)
    for where, need in ((ENGINES, LIST[name]["disk"] + LIST[name]["get"]), (paths.models_dir(), sum(f["size"] for f in files))):
        while not where.exists():
            where = where.parent
        if need and shutil.disk_usage(where).free < need + KEEP_FREE:
            raise ValueError(f"Not enough free space: this needs {(need + KEEP_FREE) / 1e9:.1f} GB free in {paths.shown(where)}")
    if name != "voices" and not (ENGINES / name / "ready").exists():
        _packages(name, j)
    total, done = sum(f["size"] for f in files) or 1, 0
    for f in files:
        to = paths.models_dir() / f["to"]
        if to.exists():
            raise ValueError(f"There's already another file called {to.name} in {paths.shown(to.parent)}. Move it away and try again")
        _get(f, to, j, lambda n, d=done: j.update(stage="Downloading voices", share=(d + n) / total))
        done += f["size"]


def _packages(name, j):
    base = ENGINES / "python/bin/python3.12"
    if not base.exists():
        base = pathlib.Path(sys.executable)
    if not paths.PACKAGED and sys.version_info[:2] != (3, 12) and base == pathlib.Path(sys.executable):
        raise ValueError("Add-ons are installed from the desktop app, not from the developer copy")
    d = ENGINES / name
    shutil.rmtree(d, ignore_errors=True)                    # a half-finished try
    try:
        j["stage"] = "Preparing"
        _run(j, [base, "-I", "-m", "venv", "--without-pip", d])
        if name == "search":
            pack = d / "searxng.tar.gz"
            _get(SEARXNG, pack, j, lambda n: j.update(stage="Downloading SearXNG"))
            with tarfile.open(pack) as t:
                t.extractall(d / "src", filter="data")
            pack.unlink()
            top = next((d / "src").iterdir())
            top.rename(d / "searxng")
            (d / "src").rmdir()
        j.update(stage="Downloading and installing", share=None)
        _run(j, [base, "-I", "-m", "pip", "--python", d / "bin/python", "install", "-q", "--require-hashes", "--only-binary", ":all:", "--no-cache-dir", "--disable-pip-version-check", "-r", LOCKS / f"{name}.txt"])
        (d / "ready").write_text("1")
    except BaseException:
        shutil.rmtree(d, ignore_errors=True)
        raise


def _run(j, cmd):
    if j.get("stop"):
        raise Stopped
    p = j["_p"] = subprocess.Popen([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env={k: v for k, v in os.environ.items() if not k.startswith(("PIP_", "PYTHON"))})
    out = p.communicate()[0]
    j.pop("_p", None)
    if j.get("stop"):
        raise Stopped
    if p.returncode:
        print(out[-3000:], flush=True)                      # for the log page
        raise RuntimeError("The installation didn't work. Check the internet connection and try again. Details are in Settings, Logs")


def _get(f, to, j, tick):
    """Downloads one file next to its place, checks it, and only then gives it its name. Continues a stopped download."""
    to.parent.mkdir(parents=True, exist_ok=True)
    part, h, n = to.with_name(to.name + ".part"), hashlib.sha256(), 0
    if part.exists() and part.stat().st_size < f["size"]:
        with open(part, "rb") as r:
            while b := r.read(1 << 20):
                h.update(b)
                n += len(b)
    with urllib.request.urlopen(urllib.request.Request(f["url"], headers={"User-Agent": "Locally-AI", **({"Range": f"bytes={n}-"} if n else {})}), timeout=30) as r:
        if n and r.status != 206:
            h, n = hashlib.sha256(), 0
        with open(part, "ab" if n else "wb") as w:
            while b := r.read(1 << 18):
                if j.get("stop"):
                    raise Stopped
                w.write(b)
                h.update(b)
                n += len(b)
                if n > f["size"]:
                    break
                tick(n)
    if n < f["size"]:
        raise OSError("the download ended early")
    if n != f["size"] or h.hexdigest() != f["sha256"]:
        part.unlink()
        raise RuntimeError(f"{to.name} isn't the file it should be, so it was deleted. Try again later")
    os.replace(part, to)


# ---------------- the search engine ----------------
SETTINGS = """# Written by Locally AI at each start.
use_default_settings: true
general: {instance_name: "Locally AI search", enable_metrics: false}
server: {secret_key: "%s", limiter: false, image_proxy: false, port: %d, bind_address: "127.0.0.1"}
search: {formats: [html, json], safe_search: 1}
outgoing: {request_timeout: 5.0}
engines:
  - {name: yahoo, disabled: false}
  - {name: bing, disabled: true}
"""


def start_search():
    with _lock:
        p, d = _search.get("proc"), ENGINES / "search"
        if (p and p.poll() is None) or not (d / "ready").exists():
            return
        cfg = d / "settings.yml"
        cfg.write_text(SETTINGS % (secrets.token_hex(24), SEARCH_PORT), "utf-8")
        cfg.chmod(0o600)
        env = {"PATH": os.environ.get("PATH", "/usr/bin"), "HOME": str(d), "LANG": "C.UTF-8", "SEARXNG_SETTINGS_PATH": str(cfg), "PYTHONPATH": str(d / "searxng")}
        with open(paths.ROOT / "search.log", "wb") as log:
            _search["proc"] = subprocess.Popen([sys.executable, "-I", str(paths.CODE / "launch.py"), str(d / "bin/python"), "-m", "granian", "--interface", "wsgi", "--host", "127.0.0.1", "--port", str(SEARCH_PORT), "--no-ws", "searx.webapp:app"],
                                               cwd=d / "searxng", env=env, stdout=log, stderr=log)


def stop_search():
    p = _search.pop("proc", None)
    if p and p.poll() is None:
        p.terminate()
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()


def begin():
    """At the start of the helper: the search engine takes a few seconds, so it starts before it's needed. If it stops, it's started again.
    Only this thread starts it: launch.py ends a program when the thread that started it is gone."""
    def watch():
        while True:
            try:
                start_search()
            except OSError as e:
                print("search engine:", e, flush=True)
            _wake.wait(30)
            _wake.clear()
    threading.Thread(target=watch, daemon=True).start()
