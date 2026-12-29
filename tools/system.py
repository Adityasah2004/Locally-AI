"""What the computer is doing right now, how much room the app takes, its logs, and a check of every part. Read-only."""
import os
import pathlib
import re
import shutil
import subprocess
import threading
import time

import paths

_last, _lock = {"cpu": None}, threading.Lock()
LOGS = {"helper": "What the helper did: notes, mail, news, downloads", "engine": "The AI engine: loading models and answering", "search": "The private search engine, if you set it up"}
DEV_LOGS = {"helper": "tools.log", "engine": "server.log", "search": "search.log"}


def _text(p):
    try:
        return pathlib.Path(p).read_text("utf-8", "replace")
    except OSError:
        return ""


def _cpu_times():
    v = [int(x) for x in _text("/proc/stat").split("\n", 1)[0].split()[1:9]]
    return sum(v), v[3] + v[4]                # everything, idle


def cpu():
    """Share of the processor in use since the last look."""
    with _lock:
        now, was = _cpu_times(), _last["cpu"]
        if not was or now[0] - was[0] < 5:
            time.sleep(0.2)
            was, now = was or now, _cpu_times()
        _last["cpu"] = now
    total = now[0] - was[0]
    info = _text("/proc/cpuinfo")
    name = re.search(r"model name\s*:\s*(.+)", info)
    mhz = [float(x) for x in re.findall(r"cpu MHz\s*:\s*([\d.]+)", info)]
    cores = len(set(zip(re.findall(r"physical id\s*:\s*(\d+)", info), re.findall(r"core id\s*:\s*(\d+)", info))))
    return {"name": re.sub(r"\s+with .*|\((R|TM)\)", "", name[1]) if name else "Processor", "use": round(100 * (1 - (now[1] - was[1]) / total)) if total else 0,
            "cores": cores or os.cpu_count(), "threads": os.cpu_count(), "ghz": round(max(mhz) / 1000, 1) if mhz else 0}


def memory():
    m = {k: int(v) * 1024 for k, v in re.findall(r"^(\w+):\s+(\d+) kB", _text("/proc/meminfo"), re.M)}
    return {"total": m.get("MemTotal", 0), "used": m.get("MemTotal", 0) - m.get("MemAvailable", 0)}


def gpus():
    out = []
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=6)
        for line in r.stdout.strip().splitlines() if r.returncode == 0 else []:
            name, use, used, total = [x.strip() for x in line.rsplit(",", 3)]
            num = lambda x: int(x) if x.isdigit() else 0
            out.append({"name": name.replace("NVIDIA ", ""), "use": num(use), "used": num(used) * 2 ** 20, "total": num(total) * 2 ** 20})
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    if not out:                                # AMD cards report through the kernel; Intel has no simple reading
        for d in sorted(pathlib.Path("/sys/class/drm").glob("card[0-9]/device")):
            use, total = _text(d / "gpu_busy_percent").strip(), _text(d / "mem_info_vram_total").strip()
            if use.isdigit() and total.isdigit():
                out.append({"name": "AMD graphics", "use": int(use), "used": int(_text(d / "mem_info_vram_used").strip() or 0), "total": int(total)})
    return sorted(out, key=lambda g: -g["total"])[:2]


def now():
    return {"cpu": cpu(), "ram": memory(), "gpus": gpus()}


def _size(p):
    p = pathlib.Path(p)
    if p.is_symlink() or not p.exists():
        return 0
    if p.is_file():
        return p.stat().st_blocks * 512
    total = 0
    for d, _dirs, files in os.walk(p):
        for f in files:
            try:
                total += os.lstat(os.path.join(d, f)).st_blocks * 512
            except OSError:
                pass
    return total


def storage(model_dir):
    R = paths.ROOT
    dirs = {str(pathlib.Path(model_dir).resolve()), str(paths.models_dir().resolve()), str((R / "models").resolve())}
    dirs = [d for d in dirs if not any(d != o and d.startswith(o + "/") for o in dirs)]
    items = [("Models", sum(_size(d) for d in dirs), paths.shown(model_dir)),
             ("Pictures and videos", _size(R / "outputs"), paths.shown(R / "outputs")),
             ("Chats, notes and calendar", sum(_size(f) for n in ("chats.db", "planner.db") for f in R.glob(n + "*")) + _size(R / "docs"), paths.shown(R)),
             ("Daily copies", _size(R / "backups"), paths.shown(R / "backups"))]
    if paths.PACKAGED:
        items.append(("Programs the app installed", _size(R / "engines"), paths.shown(R / "engines")))
        items.append(("Unfinished downloads", _size(R / "downloads"), paths.shown(R / "downloads")))
    d = shutil.disk_usage(R)
    return {"items": [{"name": n, "size": s, "path": p} for n, s, p in items if s or n == "Models"], "free": d.free, "total": d.total, "home": paths.shown(R)}


def log(name):
    if name not in LOGS:
        raise ValueError("no such log")
    f = paths.ROOT / (name + ".log" if paths.PACKAGED else DEV_LOGS[name])
    try:
        with f.open("rb") as h:
            h.seek(max(0, f.stat().st_size - 60_000))
            text = h.read().decode("utf-8", "replace")
    except OSError:
        text = ""
    lines = [re.sub(r"\x1b\[[0-9;]*m", "", x).replace(str(paths.HOME), "~") for x in text.splitlines()]
    return {"name": name, "about": LOGS[name], "path": paths.shown(f), "text": "\n".join(lines[-400:])}
