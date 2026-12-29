"""The setup guide's questions: what is this computer, which models are already on it, and which ones suit it.
Every suggested model was checked on 29 December 2026: openly licensed (Apache 2.0), one file, no account needed."""
import json
import os
import pathlib
import re
import shutil
import subprocess

import advisor as A
import installer as I
import paths
import planner as P

GB = 1e9
# id: name, repository, file, size, picture part, what for, one plain sentence, share of the weights used per word
MODELS = {
    "tiny": ("Qwen3.5 0.8B", "unsloth/Qwen3.5-0.8B-GGUF", "Qwen3.5-0.8B-Q4_K_M.gguf", 532517120, 0, "Fast", "Very small and often wrong. Only for computers that can't run anything bigger.", 1),
    "quick": ("Qwen3.5 2B", "unsloth/Qwen3.5-2B-GGUF", "Qwen3.5-2B-Q4_K_M.gguf", 1280835840, 0, "Fast", "Quick answers, short rewrites and sorting mail.", 1),
    "daily": ("Qwen3.5 4B", "unsloth/Qwen3.5-4B-GGUF", "Qwen3.5-4B-Q4_K_M.gguf", 2740937888, 0, "Chat", "Good all-rounder for chat, writing and summaries.", 1),
    "better": ("Qwen3.5 9B", "unsloth/Qwen3.5-9B-GGUF", "Qwen3.5-9B-Q4_K_M.gguf", 5680522464, 0, "Chat", "Clearly better answers than the 4B, and slower.", 1),
    "big": ("gpt-oss 20B", "ggml-org/gpt-oss-20b-GGUF", "gpt-oss-20b-MXFP4.gguf", 12109566624, 0, "Think", "Thinks before it answers. For harder questions.", 0.2),
    "biggest": ("Qwen3.8 27B", "unsloth/Qwen3.8-27B-GGUF", "Qwen3.8-27B-UD-Q4_K_M.gguf", 16564000000, 0, "Chat", "The strongest here. Needs a big graphics card to be pleasant.", 1),
    "see-small": ("Qwen3-VL 4B", "Qwen/Qwen3-VL-4B-Instruct-GGUF", "Qwen3VL-4B-Instruct-Q4_K_M.gguf", 2497281312, 836000000, "Vision", "Reads photos, screenshots and documents.", 1),
    "see": ("Gemma 4 E4B", "unsloth/gemma-4-E4B-it-GGUF", "gemma-4-E4B-it-Q4_K_M.gguf", 4977000000, 990000000, "Vision", "Understands pictures, and knows many languages.", 1),
    "code": ("Qwen2.5 Coder 7B", "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF", "qwen2.5-coder-7b-instruct-q4_k_m.gguf", 4683073536, 0, "Code", "Writes and explains code.", 1),
    "code-big": ("Qwen3 Coder 30B", "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF", "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf", 18556686912, 0, "Code", "A much stronger coding model for computers with plenty of memory.", 0.11),
}
USES = {"Fast": "Quick tasks", "Chat": "Everyday chat", "Think": "Hard questions", "Vision": "Pictures", "Code": "Coding"}
# Where other apps keep their models. Used where they are; never moved, changed or deleted.
APPS = {"LM Studio": ("~/.lmstudio/models", "~/.cache/lm-studio/models"), "Jan": ("~/.local/share/Jan/data", "~/jan/models"), "GPT4All": ("~/.local/share/nomic.ai/GPT4All",),
        "Hugging Face": ("~/.cache/huggingface/hub",), "llama.cpp": ("~/.cache/llama.cpp",), "Downloads": ("~/Downloads",), "Models folder": ("~/models", "~/Models"), "Locally AI": ("~/AI/models",)}
OLLAMA = ("~/.ollama/models", "/usr/share/ollama/.ollama/models", "/var/lib/ollama/models")


# ---------------- this computer ----------------
def parse_cards(text):
    """Graphics cards from `llama-server --list-devices`, best first. Ones built into the processor share its memory, so they don't count as extra."""
    out = []
    for dev, name, mb in re.findall(r"^\s*((?:Vulkan|CUDA|ROCm|SYCL)\d+): (.+) \((\d+) MiB", text, re.M):
        if re.search(r"llvmpipe|softpipe|swiftshader", name, re.I):
            continue
        own = bool(re.search(r"nvidia|geforce|quadro|tesla|\bRX\b|Radeon (Pro )?(VII|W\d)|Instinct|Arc.*\b[AB]\d{2,3}\b", name, re.I))
        out.append({"device": dev, "name": re.sub(r"\((R|TM)\)|NVIDIA |\s*\((RADV|NVK|ACO)[^)]*\)", "", name).strip(), "memory": int(mb) * 2 ** 20, "own": own})
    return sorted(out, key=lambda c: (not c["own"], -c["memory"]))


def cards():
    exe = paths.engine("llama/llama-server", "llama.cpp/build/bin/llama-server")
    try:
        r = subprocess.run([str(exe), "--list-devices"], capture_output=True, text=True, timeout=25)
        return parse_cards(r.stdout + r.stderr)
    except (OSError, subprocess.SubprocessError):
        return []


def budget(ram, vram):
    """The biggest model file that still leaves room for the desktop and a browser."""
    keep = min(7 * GB, max(3.5 * GB, 0.48 * ram))
    return max(0, vram - A.GPU_RESERVE) + max(0, ram - keep)


def computer():
    hw, all_cards = A.hardware(), cards()
    best = next((c for c in all_cards if c["own"]), None)
    hw.update(gpu=best["name"] if best else "", vram=best["memory"] if best else 0, device=best["device"] if best else "none")
    hw["max_model"] = budget(hw["ram"], hw["vram"])
    hw["shared_gpu"] = "" if best or not all_cards else all_cards[0]["name"]
    hw["disk_free"] = I._free(I.config()["install_dir"])
    return hw


def machine(_=None):
    hw = computer()
    P.set_setting("computer", hw)
    if paths.PACKAGED:
        _use_card(hw["device"])
    return {"computer": hw}


def _use_card(device):
    """Write the chosen graphics card into the models file's general section."""
    with I._ini_lock:
        text = I._ini_text()
        if re.search(r"^device\s*=", text, re.M):
            new = re.sub(r"^device\s*=.*$", f"device = {device}", text, count=1, flags=re.M)
        else:
            new = text.rstrip("\n") + f"\n\n[*]\ndevice = {device}\nfit = on\nfit-target = 400\ncache-type-k = q8_0\ncache-type-v = q8_0\nc = 8192\nflash-attn = auto\njinja = true\nparallel = 1\n"
        if new != text:
            I.INI.parent.mkdir(parents=True, exist_ok=True)
            I._write_ini(new)


# ---------------- models already here ----------------
def _ollama():
    """Ollama keeps files under their checksum; the names are in its manifests."""
    out = []
    for root in map(lambda p: pathlib.Path(p).expanduser(), OLLAMA):
        try:
            manifests = [p for p in (root / "manifests").rglob("*") if p.is_file()][:300]
        except OSError:
            continue
        for m in manifests:
            try:
                layers = json.loads(m.read_text("utf-8"))["layers"]
                blob = lambda kind: next((root / "blobs" / x["digest"].replace(":", "-") for x in layers if x.get("mediaType", "").endswith("image." + kind)), None)
                p, proj = blob("model"), blob("projector")
                info = I.gguf_info(p) if p else {}
                size = p.stat().st_size
            except (OSError, ValueError, KeyError, TypeError, I.struct.error):
                continue
            name = f"{m.parent.name} {m.name}".replace(" latest", "")
            out.append(_row(p, name, size, proj if proj and proj.exists() else None, info, "Ollama"))
    return out


def _row(p, name, size, proj, info, app):
    arch = A._supported()
    return {"path": I._show(p), "name": name, "size": size, "supported": not arch or info.get("architecture") in arch, "arch": info.get("architecture", ""), "mmproj": I._show(proj) if proj else "",
            "title": I._title(name), "group": I._group("vision" if proj else I._kind(name), A.fit(size, P.setting("computer") or A.hardware())), "app": app}


def _embedding(f):
    return bool(re.search(r"embed|bge-|rerank|nomic-bert|mxbai|tts|voice|whisper|tokenizer|transcribe|parakeet", f["name"] + f["arch"], re.I)) or "bert" in f["arch"]


def found(_=None):
    """Models already in the chosen folder, in other apps, and in the folders the person added."""
    used = {I._real(s["model"]) for s in I.sections() if s.get("model")}
    out, seen = _ollama(), set()
    places = [("Your models folder", pathlib.Path(p)) for p in dict.fromkeys([I.config()["install_dir"], str(I.default_dir())])] + [(app, pathlib.Path(p).expanduser()) for app, ps in APPS.items() for p in ps] + [("Your folder", pathlib.Path(p)) for p in I.config()["extra_dirs"]]
    for app, base in places:
        if not base.is_dir():
            continue
        for n, (d, dirs, files) in enumerate(os.walk(base)):
            if re.match(r"(image|video)-", os.path.basename(d)):                    # parts of picture and video making
                continue
            depth = len(pathlib.Path(d).relative_to(base).parts)
            dirs[:] = [] if n > 4000 or depth >= (2 if app == "Downloads" else 7) else [x for x in dirs if not x.startswith(".")]
            gg = sorted(x for x in files if x.lower().endswith(".gguf"))
            proj = next((x for x in gg if "mmproj" in x.lower()), None)
            for x in gg:
                if "mmproj" in x.lower() or re.search(r"-0000[2-9]-of-|-000[1-9]\d-of-", x):
                    continue
                p = pathlib.Path(d) / x
                try:
                    info, size = I.gguf_info(p), p.stat().st_size
                except (OSError, ValueError, I.struct.error):
                    continue
                if info.get("type") in (None, "model"):
                    out.append(_row(p, x[:-5], size, pathlib.Path(d) / proj if proj else None, info, app))
    rows = []
    for f in out:
        real = os.path.realpath(pathlib.Path(f["path"]).expanduser())
        if real in seen or I._path(f["path"]) in used or _embedding(f) or any(x in f["name"].lower() for x in I._not_chat()):
            continue
        seen.add(real)
        rows.append(f)
    return {"files": sorted(rows, key=lambda f: (f["app"], f["name"].lower()))}


def use(d):
    """Add chosen files to the menu, from where they are."""
    have, out = {f["path"]: f for f in found()["files"]}, []
    for path in list(d.get("paths") or [])[:40]:
        f = have.get(path)
        if not f or not f["supported"]:
            continue
        files = [{"file": f["name"], "size": f["size"], "sha": "", "path": str(I._path(f["path"]))}]
        if f["mmproj"] and f["group"] == "Vision":
            q = I._path(f["mmproj"])
            files.append({"file": q.name, "size": q.stat().st_size, "sha": "", "path": str(q)})
        out.append(I._new({"kind": "local", "name": I._clean_name(f["group"], f["title"]), "repo": "", "rev": "", "files": files, "got": sum(x["size"] for x in files)})["job"])
    return {"jobs": out}


# ---------------- what to install ----------------
def bundle(hw, free):
    """The recommended set: the best everyday model that runs well, a quick one, then pictures and coding if they fit."""
    row = {k: A.fit(m[3] + m[4], hw, m[7]) for k, m in MODELS.items()}
    good = lambda k: row[k]["grade"] in ("Fast", "Good")
    space, pick = free - I.KEEP_FREE, []

    def add(*names):
        nonlocal space
        for k in names:
            size = MODELS[k][3] + MODELS[k][4]
            if k not in pick and good(k) and size <= space:
                pick.append(k)
                space -= size
                return
    add("biggest", "better", "daily", "quick", "tiny")
    if pick and pick[0] in ("biggest", "better", "daily"):
        add("quick")
        add("see", "see-small")
        add("code-big", "code")
    if not pick:                                                                    # nothing runs well: the smallest that runs at all
        pick = [k for k in ("quick", "tiny") if row[k]["fits"] and MODELS[k][3] <= space][-1:]
    return pick


def _on_disk(files=None):
    """Offered models whose file is already somewhere on this computer: same name and about the same size."""
    out = {}
    for f in found()["files"] if files is None else files:
        name = pathlib.Path(f["path"]).name.lower()
        for k, m in MODELS.items():
            if f["supported"] and name == m[2].lower() and abs(f["size"] - m[3]) < m[3] * 0.02:
                out.setdefault(k, f["path"])
    return out


def offer(_=None):
    hw = P.setting("computer") or computer()
    c = I.config()
    free, have = I._free(c["install_dir"]), A._installed()
    rows, here = [], _on_disk()
    for k, (name, repo, file, size, extra, group, about, active) in MODELS.items():
        f = A.fit(size + extra, hw, active)
        rows.append({"id": k, "name": name, "by": repo.split("/")[0], "url": "https://huggingface.co/" + repo, "size": size + extra, "group": group, "use": USES[group], "about": about, "licence": "Apache 2.0",
                     "grade": f["grade"], "fits": f["fits"], "installed": file.lower() in have, "found": here.get(k, "")})
    return {"models": rows, "bundle": bundle(hw, free), "free": free, "keep_free": I.KEEP_FREE, "dir": I._show(c["install_dir"]), "usual": c["install_dir"] == str(paths.ROOT / "models"), "computer": hw}


def get(d):
    """Queue the chosen models. One that can't be added is reported and the rest go on."""
    jobs, problems, here = [], [], _on_disk()
    for k in dict.fromkeys(d.get("ids") or []):
        if k not in MODELS:
            continue
        name, repo, file, _s, _e, group, _a, _x = MODELS[k]
        if here.get(k) and use({"paths": [here[k]]})["jobs"]:                       # it's on this computer already: nothing to download
            continue
        try:
            jobs.append(I.install({"repo": repo, "file": file, "group": group, "title": name})["job"])
        except ValueError as e:
            problems.append({"name": name, "why": str(e)})
    return {"jobs": jobs, "problems": problems}


# ---------------- progress through the guide ----------------
def state(d):
    s = P.setting("setup") or {"step": 0, "done": False}
    if "step" in d:
        s["step"] = max(0, min(20, int(d["step"])))
    if d.get("terms"):
        s["terms"] = {"version": str(d["terms"])[:20], "at": P.time.time()}
    if d.get("again"):                                                             # show the guide again
        s.update(done=False, step=1)
    if d.get("done"):
        if not s.get("terms"):
            raise ValueError("please read and accept the terms first")
        s["done"] = True
    P.set_setting("setup", s)
    return s


P.OPS.update({"setup/computer": machine, "setup/found": found, "setup/use": use, "setup/offer": offer, "setup/get": get, "setup/state": state})
