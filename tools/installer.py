"""Install, add and remove local models from the page.

Installing: check -> download (one at a time, resumable) -> compare the checksum -> add a section to models.ini ->
ask the running model server to refresh its list -> load the model and ask it one question. If that last step fails, the
section is taken out again. models.ini is copied to models.ini.bak before every change, and other sections are never touched.
"""
import hashlib
import json
import os
import pathlib
import re
import shutil
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import advisor as A
import paths
import planner as P
import radar

AI = paths.ROOT
INI = pathlib.Path(os.environ.get("LAI_MODELS_INI") or AI / "models.ini")
HF = "https://huggingface.co/"
KEEP_FREE = 4 * 10 ** 9           # never fill the disk completely
GROUPS = ["Chat", "Fast", "Think", "Code", "Vision", "Translate"]
SCHEMA = "CREATE TABLE IF NOT EXISTS installs(id TEXT PRIMARY KEY, data TEXT, at REAL);"
_jobs, _order, _wake, _ini_lock = {}, [], threading.Event(), threading.RLock()
_started = False


# ---------------- folders ----------------
def default_dir():
    return pathlib.Path(os.environ.get("LAI_MODELS_DIR") or paths.models_dir())


def _path(p):
    s = str(p or "").strip()
    if not s:
        raise ValueError("choose a folder")
    q = pathlib.Path(s).expanduser()
    if not q.is_absolute():
        raise ValueError("give the full path of the folder, starting with / or ~")
    return pathlib.Path(os.path.normpath(q))


def _show(p):
    s, home = str(p), str(pathlib.Path.home())
    return "~" + s[len(home):] if s == home or s.startswith(home + "/") else s


def config():
    c = P.setting("models_cfg") or {}
    return {"install_dir": c.get("install_dir") or str(default_dir()), "extra_dirs": c.get("extra_dirs") or []}


def _free(p):
    p = pathlib.Path(p)
    while not p.exists() and p != p.parent:
        p = p.parent
    return shutil.disk_usage(p).free


def _writable(p):
    try:
        t = p / f".lai-test-{os.getpid()}"
        t.touch()
        t.unlink()
        return True
    except OSError:
        return False


def cfg_get(_):
    c = config()
    ok = pathlib.Path(c["install_dir"]).is_dir()
    return {"install_dir": _show(c["install_dir"]), "install_ok": ok, "free": _free(c["install_dir"]), "default_dir": _show(default_dir()),
            "extra_dirs": [{"path": _show(x), "ok": pathlib.Path(x).is_dir()} for x in c["extra_dirs"]]}


def cfg_save(d):
    c = config()
    if d.get("install_dir"):
        p = _path(d["install_dir"])
        if not p.exists():
            if not d.get("create"):
                raise ValueError(f"{_show(p)} doesn't exist yet")
            try:
                p.mkdir(parents=True)
            except OSError as e:
                raise ValueError(f"the folder couldn't be made: {e.strerror}")
        if not p.is_dir() or not _writable(p):
            raise ValueError(f"files can't be saved in {_show(p)}")
        c["install_dir"] = str(p)
    if d.get("add_dir"):
        p = _path(d["add_dir"])
        if not p.is_dir():
            raise ValueError(f"{_show(p)} isn't a folder")
        if str(p) in ("/", str(pathlib.Path.home())):
            raise ValueError("choose the folder that holds your models, not everything")
        c["extra_dirs"] = list(dict.fromkeys(c["extra_dirs"] + [str(p)]))[:10]
    if d.get("remove_dir"):
        c["extra_dirs"] = [x for x in c["extra_dirs"] if x != str(_path(d["remove_dir"]))]
    P.set_setting("models_cfg", c)
    return cfg_get({})


def browse(d):
    """Sub-folders of a folder, for the folder picker: your home folder and other drives only."""
    home = pathlib.Path.home()
    p = _path(d.get("path") or home)
    p = p if p.is_dir() else home
    p = p.resolve()
    roots = [home] + [r for r in map(pathlib.Path, ("/mnt", "/media", "/run/media")) if r.is_dir()]
    if not any(p == r or r in p.parents for r in roots):
        raise ValueError("choose a folder in your home folder or on another drive")
    if d.get("make"):
        name = str(d["make"]).strip()
        if not name or "/" in name or name.startswith("."):
            raise ValueError("use a simple folder name")
        try:
            (p / name).mkdir()
        except FileExistsError:
            raise ValueError("that folder already exists")
        except OSError as e:
            raise ValueError(f"the folder couldn't be made: {e.strerror}")
        p = p / name
    try:
        subs = sorted((x.name for x in p.iterdir() if not x.name.startswith(".") and x.is_dir()), key=str.lower)[:500]
    except OSError:
        raise ValueError("that folder can't be opened")
    return {"path": _show(p), "up": None if p in roots else _show(p.parent), "dirs": subs, "free": _free(p), "writable": os.access(p, os.W_OK),
            "roots": [_show(r) for r in roots if r == home or any(r.iterdir())]}


# ---------------- models.ini ----------------
def _ini_text():
    return INI.read_text("utf-8") if INI.exists() else "version = 1\n"


def sections():
    """[{name, model, mmproj, start, end}] in file order; start/end are line numbers"""
    out, cur = [], None
    lines = _ini_text().split("\n")
    for n, ln in enumerate(lines):
        m = re.match(r"\s*\[(.+)\]\s*(?:;.*)?$", ln)
        if m:
            if cur:
                cur["end"] = n
            cur = {"name": m[1], "start": n, "end": len(lines)}
            out.append(cur)
        elif cur:
            k = re.match(r"\s*(model|mmproj)\s*=\s*([^;]+)", ln)
            if k:
                cur[k[1]] = k[2].strip()
    return [s for s in out if s["name"] != "*"]


def _real(p):
    q = pathlib.Path(p).expanduser()
    return pathlib.Path(os.path.normpath(q if q.is_absolute() else INI.parent / q))


def _write_ini(text):
    if INI.exists():
        shutil.copy2(INI, INI.with_name(INI.name + ".bak"))
    tmp = INI.with_name(INI.name + ".tmp")
    tmp.write_text(text, "utf-8")
    os.replace(tmp, INI)


def _add_section(name, model, mmproj, note):
    rel = lambda p: str(p.relative_to(INI.parent)) if INI.parent in p.parents else str(p)
    with _ini_lock:
        if any(s["name"] == name for s in sections()):
            raise ValueError(f"there is already a model called {name}")
        text = _ini_text().rstrip("\n") + f"\n\n[{name}]\n; {note}\nmodel = {rel(model)}\n"
        if mmproj:
            text += f"mmproj = {rel(mmproj)}\nfit-target = 1900        ; leave room on the GPU for the image encoder\n"
        think = "" if name.startswith("Think") else "reasoning = off         ; answer straight away; models under Think take their time\n"
        _write_ini(text + "temp = 0.7\n" + think)


def _drop_section(name):
    with _ini_lock:
        s = next((s for s in sections() if s["name"] == name), None)
        if not s:
            return False
        lines = _ini_text().split("\n")
        a, b = s["start"], s["end"]
        while b > a + 1 and (not lines[b - 1].strip() or lines[b - 1].lstrip().startswith(";")) and b < len(lines):
            b -= 1                # blank lines and headings before the next model stay
        _write_ini("\n".join(lines[:a] + lines[b:]))
        return True


def _reload():
    try:
        with urllib.request.urlopen(P.LLAMA + "/models?reload=1", timeout=60) as r:
            return [m["id"] for m in json.load(r)["data"]]
    except OSError:
        return None


# ---------------- what is on the disk ----------------
def gguf_info(path):
    """Architecture and name from a GGUF file's header."""
    size = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}
    out = {}
    with open(path, "rb") as f:
        if f.read(4) != b"GGUF":
            raise ValueError("not a model file")
        ver, _tensors, count = struct.unpack("<IQQ", f.read(20))
        if ver < 2:
            raise ValueError("this model file is too old")

        def text():
            n = struct.unpack("<Q", f.read(8))[0]
            if n > 1_000_000:
                raise ValueError("damaged model file")
            return f.read(n).decode("utf-8", "replace")
        for _ in range(min(count, 60)):
            key, t = text(), struct.unpack("<I", f.read(4))[0]
            if t == 8:
                v = text()
            elif t == 9:
                break             # the word list: everything useful comes before it
            elif t in size:
                f.read(size[t])
                v = None
            else:
                break
            if key in ("general.architecture", "general.name", "general.type"):
                out[key.split(".")[1]] = v
    return out


def _not_chat():
    """Files that belong to picture and video making."""
    return {"z_image", "umt5", "wan2", "t5xxl", "clip", "vae"}


def scan(_=None):
    """Model files in your folders that aren't in the menu yet."""
    c, used = config(), {_real(s[k]) for s in sections() for k in ("model", "mmproj") if s.get(k)}
    arch, out, seen = A._supported(), [], set()
    for root in dict.fromkeys([str(default_dir()), c["install_dir"], *c["extra_dirs"]]):
        base = pathlib.Path(root)
        if not base.is_dir():
            continue
        for depth, (dirpath, dirs, files) in enumerate(os.walk(base)):
            dirs[:] = [x for x in dirs if not x.startswith(".")]
            if depth > 3000 or len(out) >= 200:
                break
            proj = sorted(x for x in files if x.lower().endswith(".gguf") and "mmproj" in x.lower())
            for n in files:
                p = pathlib.Path(dirpath) / n
                if not n.lower().endswith(".gguf") or n in proj or p in used or p in seen or re.search(r"-0000[2-9]-of-|-000[1-9]\d-of-", n) or any(x in n.lower() for x in _not_chat()):
                    continue
                if re.match(r"(image|video)-", p.parent.name):
                    continue
                seen.add(p)
                try:
                    info = gguf_info(p)
                except (OSError, ValueError, struct.error):
                    continue
                if info.get("type") not in (None, "model"):
                    continue
                size = p.stat().st_size
                out.append({"path": _show(p), "name": re.sub(r"\.gguf$", "", n, flags=re.I), "size": size, "supported": not arch or info.get("architecture") in arch, "arch": info.get("architecture", ""),
                            "mmproj": _show(p.parent / proj[0]) if proj else "", "title": _title(n), "group": _group("vision" if proj else _kind(n), A.fit(size, A.hardware()))})
    return {"files": sorted(out, key=lambda x: x["name"].lower())}


def installed(_=None):
    out, secs = [], sections()
    for s in secs:
        if not s.get("model"):
            continue
        p = _real(s["model"])
        out.append({"id": s["name"], "path": _show(p), "exists": p.exists(), "size": sum(q.stat().st_size for q in (p, _real(s["mmproj"]) if s.get("mmproj") else None) if q and q.exists()),
                    "shared": [x["name"] for x in secs if x is not s and x.get("model") and _real(x["model"]) == p]})
    return {"models": out}


# ---------------- planning an install ----------------
def _kind(name):
    return "code" if re.search(r"cod(e|er|ing)|devstral|swe", name, re.I) else "reasoning" if re.search(r"reason|think|r1\b|math", name, re.I) else "translate" if re.search(r"translat", name, re.I) else "chat"


def _group(kind, fit):
    return {"code": "Code", "reasoning": "Think", "vision": "Vision", "translate": "Translate"}.get(kind) or ("Fast" if fit["speed"] >= 13 else "Chat")


def _title(name):
    t = re.sub(r"\.gguf$", "", name.split("/")[-1], flags=re.I)
    t = re.sub(r"[-_.]?(i1-)?gguf$", "", t, flags=re.I)
    t = re.sub(r"[-_.](UD-)?(i1-)?(I?Q\d\w*|BF16|F16|F32)$", "", t, flags=re.I)
    return re.sub(r"\s+", " ", re.sub(r"[-_]+", " ", t)).strip()[:60]


def _clean_name(group, title):
    g = str(group or "Chat")
    if g not in GROUPS:
        raise ValueError("choose a group from the list")
    t = re.sub(r"\s+", " ", re.sub(r"[^\w .()+-]", " ", str(title or ""))).strip()[:60]
    if not t:
        raise ValueError("give the model a name")
    name, n = f"{g} · {t}", 2
    have = {s["name"] for s in sections()} | {j["name"] for j in _jobs.values() if j["status"] not in ("done", "failed", "cancelled")}
    while name in have:
        name, n = f"{g} · {t} {n}", n + 1
    return name


def repo_of(text):
    s = str(text or "").strip()
    m = re.match(r"(?:https?://(?:www\.)?huggingface\.co/|hf\.co/)?([\w.-]+/[\w.-]+)", s)
    if not m or ".." in m[1]:
        raise ValueError("paste a Hugging Face link, like https://huggingface.co/owner/model-GGUF")
    return m[1]


def plan(d):
    """Everything to show before installing: files to choose from, sizes, how each would run, space."""
    repo = repo_of(d.get("repo"))
    try:
        m = radar._json(f"https://huggingface.co/api/models/{urllib.parse.quote(repo)}?blobs=true")
    except urllib.error.HTTPError as e:
        raise ValueError("that model wasn't found on Hugging Face" if e.code in (401, 404) else f"Hugging Face answered with an error ({e.code})")
    except OSError:
        raise ValueError("Hugging Face couldn't be reached. Check your internet connection")
    if m.get("gated"):
        raise ValueError("this model is locked: its owner asks you to accept a licence on Hugging Face first, so it can't be installed from here")
    hw, files, proj = A.hardware(), [], []
    a = re.search(r"-A(\d+(?:\.\d+)?)B", repo, re.I)
    total = (m.get("gguf") or {}).get("total") or 0
    active = min(1.0, float(a[1]) * 1e9 / total) if a and total else 1.0
    for f in m.get("siblings") or []:
        n, sha = f["rfilename"], (f.get("lfs") or {}).get("sha256")
        if not n.lower().endswith(".gguf") or not f.get("size") or not sha:
            continue
        if "mmproj" in n.lower():
            proj.append({"file": n, "size": f["size"], "sha": sha})
        elif not re.search(r"-of-\d+|draft|dflash|mtp|imatrix|adapter|lora", n, re.I):
            q = re.search(r"(I?Q\d[A-Z0-9_]*|BF16|F16|F32)", n.split("/")[-1], re.I)
            files.append({"file": n, "size": f["size"], "sha": sha, "quant": q[1].upper() if q else "", **{k: v for k, v in A.fit(f["size"], hw, active).items() if k != "size"}})
    if not files:
        raise ValueError("there is no single-file GGUF model there. Look for a version with “GGUF” in its name")
    files.sort(key=lambda x: x["size"])
    proj.sort(key=lambda x: (not re.search(r"(?<!B)F16|Q8", x["file"], re.I), x["size"]))
    want = d.get("file") if any(x["file"] == d.get("file") for x in files) else None
    best = A._quant([{"rfilename": x["file"], "size": x["size"]} for x in files if x["fits"]])
    arch = (m.get("gguf") or {}).get("architecture") or ""
    known = A._supported()
    title = _title(repo)
    fit = next((x for x in files if x["file"] == (want or (best and best[0]))), files[0])
    c = config()
    return {"repo": repo, "rev": m.get("sha") or "main", "files": files, "pick": fit["file"], "mmproj": proj[0] if proj else None, "title": title, "group": _group("vision" if proj and _kind(repo) == "chat" else _kind(repo), fit), "groups": GROUPS,
            "supported": not known or arch in known, "arch": arch, "free": _free(c["install_dir"]), "keep_free": KEEP_FREE, "dir": _show(c["install_dir"]), "dir_ok": pathlib.Path(c["install_dir"]).is_dir(),
            "licence": next((t.split(":", 1)[1] for t in m.get("tags") or [] if t.startswith("license:")), "")}


# ---------------- jobs ----------------
LIVE = ("queued", "downloading", "checking", "testing")


def _save(j):
    P._put("installs", {"id": j["id"], "data": json.dumps({k: v for k, v in j.items() if not k.startswith("_")}), "at": time.time()})


def _public(j):
    size = sum(f["size"] for f in j["files"])
    left = (size - j["got"]) / j["_speed"] if j.get("_speed") and j["status"] == "downloading" else None
    return {k: j.get(k) for k in ("id", "kind", "name", "repo", "status", "stage", "error", "reply", "measured", "keep")} | {"size": size, "got": j["got"], "rate": j.get("_speed", 0), "left": left}


def jobs(_=None):
    return {"jobs": [_public(_jobs[i]) for i in _order if i in _jobs], "active": any(j["status"] in LIVE for j in _jobs.values())}


def _new(j):
    j = {"id": P._nid(), "status": "queued", "stage": "Waiting", "got": 0, "error": "", "reply": "", "measured": 0, "keep": True, **j}
    _jobs[j["id"]] = j
    _order.insert(0, j["id"])
    _save(j)
    _wake.set()
    return {"job": _public(j)}


def install(d):
    p = plan(d)                   # looked up again here: the page can't name its own files, sizes or checksums
    f = next((x for x in p["files"] if x["file"] == d.get("file")), None)
    if not f:
        raise ValueError("choose a version")
    if not p["supported"]:
        raise ValueError(f"your llama.cpp doesn't support this kind of model yet ({p['arch']}). Update llama.cpp first")
    if not f["fits"]:
        raise ValueError("that version is too big for this laptop's memory")
    if not p["dir_ok"]:
        raise ValueError(f"the folder {p['dir']} isn't there. Is its drive connected? You can change it in Settings → Models")
    if any(j["status"] in (*LIVE, "paused") and j.get("repo") == p["repo"] and j["files"][0]["file"] == f["file"] for j in _jobs.values()):
        raise ValueError("this model is already being installed")
    group = d.get("group") or p["group"]
    files = [{k: f[k] for k in ("file", "size", "sha")}]
    if p["mmproj"] and group == "Vision":
        files.append(p["mmproj"])
    folder = pathlib.Path(config()["install_dir"]) / re.sub(r"[^\w.-]+", "-", p["repo"].split("/")[-1]).strip(".-").lower()
    waiting = sum(sum(x["size"] for x in j["files"]) - j["got"] for j in _jobs.values() if j["status"] in (*LIVE, "paused") and j["kind"] == "download")
    need = sum(x["size"] for x in files) + waiting + KEEP_FREE
    if need > p["free"]:
        raise ValueError(f"not enough space in {p['dir']}: this needs {need / 1e9:.1f} GB including a 4 GB reserve, and {p['free'] / 1e9:.1f} GB is free")
    for x in files:
        x["path"] = str(folder / x["file"].split("/")[-1])
        if _real(x["path"]) in {_real(s["model"]) for s in sections() if s.get("model")}:
            raise ValueError("this model is already in your list")
    return _new({"kind": "download", "name": _clean_name(group, d.get("title") or p["title"]), "repo": p["repo"], "rev": p["rev"], "files": files})


def add_local(d):
    f = next((x for x in scan()["files"] if x["path"] == d.get("path")), None)
    if not f:
        raise ValueError("that file isn't in your model folders any more")
    if not f["supported"]:
        raise ValueError(f"your llama.cpp doesn't support this kind of model yet ({f['arch'] or 'unknown'})")
    group = d.get("group") or f["group"]
    files = [{"file": f["name"], "size": f["size"], "sha": "", "path": str(_path(f["path"]))}]
    if f["mmproj"] and group == "Vision":
        q = _path(f["mmproj"])
        files.append({"file": q.name, "size": q.stat().st_size, "sha": "", "path": str(q)})
    return _new({"kind": "local", "name": _clean_name(group, d.get("title") or f["title"]), "repo": "", "rev": "", "files": files, "got": sum(x["size"] for x in files)})


def pause(d):
    j = _jobs.get(str(d.get("id")))
    if j and j["status"] in ("queued", "downloading"):
        j["_stop"] = True
        if j["status"] == "queued":
            j.update(status="paused", stage="Paused")
            _save(j)
    return jobs()


def resume(d):
    j = _jobs.get(str(d.get("id")))
    if not j or j["status"] not in ("paused", "failed"):
        raise ValueError("there's nothing to continue")
    j.update(status="queued", stage="Waiting", error="", _stop=False)
    _save(j)
    _wake.set()
    return jobs()


def _part(f):
    return pathlib.Path(f["path"] + ".part")


def cancel(d):
    """Stop and delete the unfinished download. Finished model files are only deleted when asked (delete=True)."""
    j = _jobs.get(str(d.get("id")))
    if not j:
        return jobs()
    if j["status"] in ("checking", "testing"):
        raise ValueError("it's almost done; remove the model afterwards if you don't want it")
    j["_stop"] = j["_gone"] = True
    for _ in range(100):
        if not j.get("_busy"):
            break
        time.sleep(0.1)
    if j["kind"] == "download" and j["status"] != "done":
        used = {_real(s[k]) for s in sections() for k in ("model", "mmproj") if s.get(k)}
        for f in j["files"]:
            for p in (_part(f), pathlib.Path(f["path"])):
                if p.exists() and p not in used:
                    p.unlink()
            _rmdir(pathlib.Path(f["path"]).parent)
    _jobs.pop(j["id"], None)
    P._run("DELETE FROM installs WHERE id=?", j["id"])
    return jobs()


def _rmdir(p):
    try:
        if p != default_dir() and str(p) != config()["install_dir"] and str(p) not in config()["extra_dirs"]:
            p.rmdir()             # only works when it's empty
    except OSError:
        pass


class _Stopped(Exception):
    pass


def _download(j, f, before):
    out, part = pathlib.Path(f["path"]), _part(f)
    if out.exists() and out.stat().st_size == f["size"]:
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    url = f"{HF}{j['repo']}/resolve/{j['rev']}/{urllib.parse.quote(f['file'])}"
    tries = 0
    while True:
        have = part.stat().st_size if part.exists() else 0
        if have > f["size"]:
            part.unlink()
            have = 0
        j["got"] = before + have
        if have == f["size"]:
            break
        try:
            req = urllib.request.Request(url, headers={**radar.UA, **({"Range": f"bytes={have}-"} if have else {})})
            with urllib.request.urlopen(req, timeout=30) as r, open(part, "ab" if have and r.status == 206 else "wb") as w:
                if have and r.status != 206:
                    have = 0      # the server started over
                mark, at = have, time.time()
                while True:
                    if j.get("_stop"):
                        raise _Stopped
                    b = r.read(1 << 20)
                    if not b:
                        break
                    w.write(b)
                    have += len(b)
                    j["got"] = before + have
                    now = time.time()
                    if now - at >= 1:
                        rate = (have - mark) / (now - at)
                        j["_speed"] = rate if not j.get("_speed") else 0.7 * j["_speed"] + 0.3 * rate
                        mark, at, tries = have, now, 0
                        if now - j.get("_kept", 0) > 10:
                            j["_kept"] = now
                            _save(j)
                            if _free(out.parent) < KEEP_FREE / 4:
                                raise RuntimeError("the disk is almost full, so the download was stopped")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 404, 410):
                raise RuntimeError("Hugging Face no longer offers this file" if e.code in (404, 410) else "Hugging Face doesn't allow this download without an account")
            tries += 1
        except (_Stopped, RuntimeError):
            raise
        except OSError as e:
            if getattr(e, "errno", None) == 28:
                raise RuntimeError("the disk is full")
            tries += 1
        except Exception:         # a cut-off transfer
            tries += 1
        if tries:
            j["_speed"] = 0
            if tries > 8:
                raise ConnectionError
            j["stage"] = "Connection lost, trying again"
            for _ in range(min(60, 2 ** tries) * 2):
                if j.get("_stop"):
                    raise _Stopped
                time.sleep(0.5)
            j["stage"] = "Downloading"


def _check(f):
    if not f["sha"]:
        return
    out, part = pathlib.Path(f["path"]), _part(f)
    p = part if part.exists() else out
    h = hashlib.sha256()
    with open(p, "rb") as r:
        while b := r.read(1 << 22):
            h.update(b)
    if h.hexdigest() != f["sha"]:
        p.unlink()
        raise RuntimeError("the downloaded file was damaged and has been deleted. Try again")
    if p is part:
        os.replace(part, out)


def _setup(j):
    """Add it to the menu and make sure it really answers; otherwise take it out again."""
    files = [pathlib.Path(f["path"]) for f in j["files"]]
    note = (f"installed from {HF}{j['repo']}" if j["repo"] else "added from a folder") + " by Locally AI on " + time.strftime("%Y-%m-%d")
    _add_section(j["name"], files[0], files[1] if len(files) > 1 else None, note)
    ids = _reload()
    if ids is None:
        return "It's in your list. The model server isn't running, so it wasn't tested"
    try:
        if j["name"] not in ids:
            raise RuntimeError("the model server didn't accept it")
        with P._llm_lock:
            while P._ext["gpu_busy"]():
                time.sleep(3)
            body = {"model": j["name"], "messages": [{"role": "user", "content": "In one short sentence, say hello."}], "max_tokens": 400, "temperature": 0.3}
            req = urllib.request.Request(P.LLAMA + "/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=600) as r:
                a = json.load(r)
        msg = a["choices"][0]["message"]
        text = re.sub(r"<think>.*?(</think>|\Z)", "", msg.get("content") or "", flags=re.S).strip()
        if not text and not msg.get("reasoning_content"):
            raise RuntimeError("it loaded but gave an empty answer")
        j["reply"], j["measured"] = text[:300], round((a.get("timings") or {}).get("predicted_per_second") or 0, 1)
        return ""
    except Exception as e:
        why = str(e)
        if isinstance(e, urllib.error.HTTPError):
            try:
                why = json.load(e)["error"]["message"]
            except Exception:
                why = f"HTTP {e.code}"
        _drop_section(j["name"])
        _reload()
        raise RuntimeError(f"the model couldn't be started ({why[:160]}), so it was left out of your list")


def _work(j):
    j["_busy"] = True
    try:
        if j["kind"] == "download":
            j.update(status="downloading", stage="Downloading")
            _save(j)
            done = 0
            for f in j["files"]:
                _download(j, f, done)
                done += f["size"]
                j["got"] = done
            j.update(status="checking", stage="Checking the file", _speed=0)
            _save(j)
            for f in j["files"]:
                _check(f)
        j.update(status="testing", stage="Setting it up and asking it a question")
        _save(j)
        j["stage"] = _setup(j) or "Ready"
        j["status"] = "done"
        P.notify(j["name"].split(" · ")[-1], "Installed and ready to use." if j["reply"] else j["stage"])
    except _Stopped:
        j.update(status="paused", stage="Paused")
    except ConnectionError:
        j.update(status="paused", stage="Paused: the connection was lost. Continue when you're online")
    except Exception as e:
        j.update(status="failed", stage="Failed", error=str(e) if isinstance(e, (RuntimeError, ValueError)) else f"{type(e).__name__}: {e}"[:200])
        P.notify(j["name"].split(" · ")[-1], "Couldn't be installed: " + j["error"][:140])
    finally:
        j["_speed"], j["_busy"] = 0, False
        if not j.get("_gone"):
            _save(j)


def _worker():
    while True:
        j = next((_jobs[i] for i in reversed(_order) if i in _jobs and _jobs[i]["status"] == "queued"), None)
        if j:
            _work(j)
        else:
            _wake.wait(5)
            _wake.clear()


def remove(d):
    """Take a model out of the menu, and delete its file if asked and nothing else uses it."""
    name = str(d.get("id", ""))
    s = next((s for s in sections() if s["name"] == name), None)
    if not s:
        raise ValueError("that model isn't in your list")
    if len(sections()) < 2:
        raise ValueError("this is your only model")
    files = [_real(s[k]) for k in ("model", "mmproj") if s.get(k)]
    others = {_real(x[k]) for x in sections() if x["name"] != name for k in ("model", "mmproj") if x.get(k)}
    _drop_section(name)
    _reload()
    freed, c = 0, config()
    if d.get("delete"):
        roots = [pathlib.Path(x) for x in (default_dir(), c["install_dir"], *c["extra_dirs"])]
        time.sleep(0.5)
        for p in files:
            if p in others or not p.exists() or not any(r in p.parents for r in roots):
                continue
            freed += p.stat().st_size
            p.unlink()
            _rmdir(p.parent)
    for i in [i for i, j in _jobs.items() if j["name"] == name and j["status"] == "done"]:
        _jobs.pop(i)
        P._run("DELETE FROM installs WHERE id=?", i)
    return {"freed": freed, **installed()}


def clear(d):
    """Forget a finished entry in the progress list; the model stays."""
    j = _jobs.get(str(d.get("id")))
    if j and j["status"] == "done":
        _jobs.pop(j["id"])
        P._run("DELETE FROM installs WHERE id=?", j["id"])
    return jobs()


def start():
    """Called once by server.py. Downloads that were running when Locally AI closed continue by themselves."""
    global _started
    if _started:
        return
    _started = True
    with P._lock, P._db() as c:
        c.executescript(SCHEMA)
    for r in P._rows("SELECT * FROM installs ORDER BY at DESC"):
        j = json.loads(r["data"])
        if j["status"] in LIVE:
            if any(s["name"] == j["name"] for s in sections()):       # closed during the test: it was already in the list
                j.update(status="done", stage="Ready")
            else:
                j.update(status="queued", stage="Waiting")
        _jobs[j["id"]] = j
        _order.append(j["id"])
    threading.Thread(target=_worker, daemon=True).start()


P.OPS.update({"models/config": cfg_get, "models/config_save": cfg_save, "models/browse": browse, "models/scan": scan, "models/installed": installed, "models/plan": plan, "models/install": install,
              "models/add": add_local, "models/jobs": jobs, "models/pause": pause, "models/resume": resume, "models/cancel": cancel, "models/clear": clear, "models/remove": remove})
