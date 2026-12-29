"""Which models suit this laptop: reads the hardware, looks at what's popular on Hugging Face right now (GGUF files for llama.cpp),
works out how each would fit, and lets the model choose for a stated use. Speeds are estimates, scaled from measurements on this laptop (MODELS.md)."""
import pathlib
import re
import shutil
import subprocess
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import paths
import planner as P
import radar

AI = paths.ROOT
GB = 1e9
# Seconds to pass 1 GB of model weights once, fitted to measured speeds here: 2.5 GB all on the GPU = 19.7 tok/s, 5.0 GB split = 6.7 tok/s.
GPU_S, CPU_S, GPU_RESERVE = 0.0203, 0.041, 1.45 * GB
KINDS = {"text-generation": "chat", "image-text-to-text": "vision", None: "chat", "": "chat"}


def hardware():
    mem = {k: int(v) * 1024 for k, v in re.findall(r"^(\w+):\s+(\d+) kB", pathlib.Path("/proc/meminfo").read_text(), re.M)}
    cpu = re.search(r"model name\s*:\s*(.+)", pathlib.Path("/proc/cpuinfo").read_text())
    gpu, vram = "", 0
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=8).stdout.strip().split("\n")[0]
        gpu, mb = out.rsplit(",", 1)
        vram = int(mb) * 2 ** 20
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    seen = P.setting("computer") if paths.PACKAGED else None        # the setup guide's scan knows AMD and Intel cards too
    if seen:
        gpu, vram = seen["gpu"], seen["vram"]
    disk = shutil.disk_usage(AI if AI.exists() else pathlib.Path.home())
    ram = mem.get("MemTotal", 0)
    # what a model may take: the graphics card plus the RAM left after the desktop and a browser
    return {"cpu": re.sub(r"\s+with .*", "", cpu[1]) if cpu else "", "ram": ram, "gpu": gpu.replace("NVIDIA ", ""), "vram": vram, "disk_free": disk.free,
            "max_model": max(0, vram - GPU_RESERVE) + max(0, ram - min(7 * GB, max(3.5 * GB, 0.48 * ram)))}


def fit(size, hw, active=1.0):
    """How a model file of `size` bytes would run. active: share of the weights a mixture-of-experts model uses per word."""
    on_gpu = min(size, max(0, hw["vram"] - GPU_RESERVE))
    on_cpu = size - on_gpu
    share = min(1.0, active * 1.4) if active < 1 else 1.0
    card = min(1.0, 4.3 * 2 ** 30 / hw["vram"]) if hw["vram"] else 1.0        # bigger cards are faster, roughly in step with their memory
    sec = (on_gpu * GPU_S * card + on_cpu * CPU_S) / GB * share
    speed = 1 / sec if sec else 0
    return {"size": size, "gpu_share": round(on_gpu / size, 2), "speed": round(speed, 1 if speed < 10 else 0), "fits": size <= hw["max_model"],
            "grade": "Too big" if size > hw["max_model"] else "Fast" if speed >= 13 else "Good" if speed >= 5.5 else "Slow"}


def _quant(files):
    """The usual 4-bit file, or the nearest there is. Only single-file models."""
    ok = [f for f in files if f["rfilename"].endswith(".gguf") and f.get("size") and not re.search(r"mmproj|-of-\d+|draft|dflash|mtp|imatrix", f["rfilename"], re.I)]
    for want in ("Q4_K_M", "Q4_K_XL", "Q4_K_S", "Q4_0", "IQ4_XS", "Q4_K", "Q5_K_M", "Q3_K_M", "Q8_0"):
        hit = next((f for f in ok if re.search(rf"(?<![A-Z0-9]){want}(?![A-Z0-9_])", f["rfilename"], re.I)), None)
        if hit:
            return hit["rfilename"], hit["size"], want
    return None


def _installed():
    import installer              # which files the menu uses, wherever they are
    return [pathlib.Path(s["model"]).name.lower() for s in installer.sections() if s.get("model")]


def _supported():
    try:
        return set(re.findall(r'\{\s*LLM_ARCH_\w+,\s*"([^"]+)"', (AI / "llama.cpp/src/llama-arch.cpp").read_text("utf-8")))
    except OSError:
        return set()


def _look(limit):
    base = "https://huggingface.co/api/models?filter=gguf&sort=trendingScore&expand[]=pipeline_tag&expand[]=likes&expand[]=tags"
    lists = [f"{base}&limit=30&num_parameters=min:{a},max:{b}" for a, b in (("1B", "5B"), ("5B", "10B"), ("10B", "40B"))]
    with ThreadPoolExecutor(8) as ex:
        found = [m for part in ex.map(radar._json, lists) for m in [x for x in part if x.get("pipeline_tag") in KINDS and "lora" not in " ".join(x.get("tags") or [])][:limit]]

        def detail(m):
            try:
                return radar._json("https://huggingface.co/api/models/" + urllib.parse.quote(m["id"]) + "?blobs=true")
            except Exception:
                return None
        return [d for d in ex.map(detail, list({m["id"]: m for m in found}.values())) if d]


def suggest(d):
    hw, cache = hardware(), P.setting("models_seen")
    if d.get("refresh") or not cache or time.time() - cache["at"] > 86400 or cache.get("v") != 1:
        arch, out = _supported(), []
        try:
            raw = _look(14)
        except OSError:
            if not cache:
                raise ValueError("Hugging Face couldn't be reached. Check your internet connection")
            raw = None
        if raw is not None:
            for m in raw:
                q, g = _quant(m.get("siblings") or []), m.get("gguf") or {}
                if not q or m.get("gated"):
                    continue
                total = g.get("total") or 0
                a = re.search(r"-A(\d+(?:\.\d+)?)B", m["id"], re.I)
                name = m["id"].split("/")[-1]
                tags = set(m.get("tags") or [])
                kind = "code" if re.search(r"cod(e|er|ing)|devstral|swe", name, re.I) else "reasoning" if re.search(r"reason|think|r1\b|math", name, re.I) else KINDS[m.get("pipeline_tag")]
                if kind == "chat" and re.search(r"image|audio|tts|speech|embed|rerank|ocr|whisper", name + " ".join(tags & {"text-to-image", "text-to-speech", "feature-extraction"}), re.I):
                    continue
                out.append({"id": m["id"], "name": re.sub(r"[-_.]?(i1-)?gguf$", "", name, flags=re.I), "by": m["id"].split("/")[0], "file": q[0], "size": q[1], "quant": q[2], "params": total, "kind": kind,
                            "active": round(min(1.0, float(a[1]) * 1e9 / total), 3) if a and total else 1.0, "arch": g.get("architecture", ""), "context": g.get("context_length") or 0,
                            "supported": not arch or g.get("architecture") in arch, "likes": m.get("likes", 0), "url": "https://huggingface.co/" + m["id"], "updated": m.get("lastModified", "")[:10]})
            cache = {"v": 1, "at": time.time(), "models": out}
            P.set_setting("models_seen", cache)
    have = _installed()
    rows = [{**m, **fit(m["size"], hw, m["active"]), "installed": m["file"].split("/")[-1].lower() in have} for m in cache["models"]]
    rows = [m for m in rows if m["grade"] != "Too big"]
    rows.sort(key=lambda m: (not m["supported"], {"Fast": 0, "Good": 0, "Slow": 1}[m["grade"]], -m["likes"]))
    return {"hardware": hw, "at": cache["at"], "models": rows, "too_big": len(cache["models"]) - len(rows), "picks": P.setting("models_picks")}


def advise(d):
    s = suggest({})
    use = P._text(d.get("use"), 300) or "everyday chat, writing and questions"
    pool = [m for m in s["models"] if m["supported"]][:24]
    if not pool:
        raise ValueError("no fitting models were found to choose from")
    hw = s["hardware"]
    text = "\n".join(f"{n}. {m['name']} | {m['kind']} | {m['params'] / 1e9:.1f}B parameters | {m['size'] / GB:.1f} GB | about {m["speed"]:g} tokens a second, {m['grade'].lower()} here | {m['likes']} likes | updated {m['updated']}" for n, m in enumerate(pool, 1))
    schema = {"type": "object", "properties": {"picks": {"type": "array", "minItems": min(3, len(pool)), "maxItems": 3, "items": {"type": "object", "properties": {"n": {"type": "integer"}, "why": {"type": "string", "maxLength": 220}},
              "required": ["n", "why"]}}}, "required": ["picks"]}
    with P._llm_lock:
        r = P._chat(P._pick_model(None), f"You help someone choose local AI models for a laptop with {hw['ram'] / GB:.0f} GB RAM and a {hw['vram'] / 2**30:.0f} GB {hw['gpu']}. Choose the 3 best from the list for their use, best first. "
                    "Weigh the type, size (more parameters usually means better answers), speed on this laptop and how recent it is. In `why`, say in one or two plain sentences what it's good for here and its trade-off. "
                    "Judge only from the list; don't claim benchmark results.", f"Their use: {use}\n\nModels:\n{text}", 500, schema=schema, temperature=0.3)
    picks, used = [], set()
    for x in r["picks"]:
        if 1 <= x["n"] <= len(pool) and x["n"] not in used:
            used.add(x["n"])
            picks.append({"id": pool[x["n"] - 1]["id"], "why": x["why"][:300]})
    P.set_setting("models_picks", {"use": use, "at": time.time(), "picks": picks})
    return suggest({})


P.OPS.update({"models/suggest": suggest, "models/advise": advise})
