#!/usr/bin/env python3
"""Local tools helper for the Locally AI chat page.

Endpoints (127.0.0.1:8090, JSON):
  GET /search?q=...&n=6   -> DuckDuckGo results [{title, url, snippet}]
  GET /fetch?url=...      -> readable text of a public web page
  GET /health
  GET /skills             -> skills found on this laptop (Claude Code, Codex, agents, plugins, imported)
  GET /skill?id=...       -> one skill's instructions (frontmatter stripped, size-capped)
  POST /skills/import     -> {"url": github link to a SKILL.md, a skill folder, or a repo} saves into ~/AI/skills
  POST /skills/delete     -> {"id": ...} removes an imported skill
  POST /transcribe?lang=auto&quality=fast  (body: recorded audio) -> {"text": ...}
       speech-to-text with whisper.cpp on the AMD iGPU; servers start on first use, stop when idle
  GET  /memory            -> {"items": [{id, text, created, source}]}   (~/AI/memory.json)
  POST /memory/add {"text","source"} | /memory/update {"id","text"} | /memory/delete {"id"} | /memory/clear
  POST /speak {"text","voice","lang","speed"} -> audio/wav
  POST /gen/start {"kind": "image"|"video", "prompt", "quality", "shape", "seed", "image"(data URL)} -> {"job": {...}}
  GET  /gen/jobs | /gen/job?id= | /gen/status ;  POST /gen/cancel {"id"} ;  GET /outputs/<date>/<file>
  POST /browser {"op": open|read|click|type|scroll|back|screenshot|close, ...}   (visible Chrome, own profile)
  GET  /connectors ; POST /connectors/gmail {"address","app_password"} | /connectors/gmail/remove
  POST /gmail/search {"query","max"} | /gmail/read {"id"} | /gmail/draft {...} | /gmail/send {..., "confirmed": true}
  GET  /mcp ; POST /mcp/add {"name","command","env"} | /mcp/remove | /mcp/update {"id","enabled","trust"} | /mcp/call {"server","tool","arguments"}   (Kokoro, via ~/AI/tools/tts.py in ~/AI/venv)

Only standard library. Refuses localhost / private-network URLs so the model
can't be used to poke at your own machine or LAN.
"""
import email
import email.header
import email.policy
import hashlib
import imaplib
import shlex
import smtplib
import ipaddress
import os
import pathlib
import json
import re
import socket
import subprocess
import tempfile
import threading
import time
import uuid
import base64
import zipfile
import xml.etree.ElementTree as ET
import urllib.parse
import urllib.error
import urllib.request
from email.message import EmailMessage
from email.utils import getaddresses, make_msgid, parseaddr
from html import unescape
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST, PORT = "127.0.0.1", 8090
ALLOWED_ORIGINS = {"http://localhost:8080", "http://127.0.0.1:8080"}
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/151.0 Safari/537.36")
MAX_PAGE_BYTES = 3_000_000
MAX_TEXT_CHARS = 9000


def is_public_url(url: str) -> bool:
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        return False
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80))
    except socket.gaierror:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return False
    return True


HONEST_UA = "LocallyAI-tools/1.0 (personal offline assistant; python-urllib)"


def http_get(url: str, data: bytes | None = None) -> tuple[str, str]:
    try:
        return _get(url, data, UA)
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):          # some sites (Wikipedia) want an honest bot UA
            return _get(url, data, HONEST_UA)
        raise


def _get(url: str, data: bytes | None, ua: str) -> tuple[str, str]:
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": ua, "Accept-Language": "en-IN,en;q=0.9,hi;q=0.8"})
    with urllib.request.urlopen(req, timeout=15) as r:
        final = r.geturl()
        if not is_public_url(final):
            raise ValueError("redirected to a non-public address")
        ctype = r.headers.get("Content-Type", "")
        raw = r.read(MAX_PAGE_BYTES)
        charset = r.headers.get_content_charset() or "utf-8"
    if "html" not in ctype and "text" not in ctype and "json" not in ctype:
        raise ValueError(f"not a text page ({ctype or 'unknown type'})")
    return raw.decode(charset, "replace"), final


# ---------------- search ----------------
class DDGParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.results, self.cur, self.field = [], None, None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = a.get("class", "")
        if tag == "a" and "result__a" in cls:
            self.cur = {"title": "", "url": self._clean(a.get("href", "")), "snippet": ""}
            self.results.append(self.cur)
            self.field = "title"
        elif tag in ("a", "div") and "result__snippet" in cls and self.cur is not None:
            self.field = "snippet"

    def handle_endtag(self, tag):
        if tag in ("a", "div"):
            self.field = None

    def handle_data(self, data):
        if self.cur is not None and self.field:
            self.cur[self.field] += data

    @staticmethod
    def _clean(href):
        if href.startswith("//"):
            href = "https:" + href
        q = urllib.parse.urlparse(href)
        if "duckduckgo.com" in q.netloc and q.path.startswith("/l/"):
            return urllib.parse.parse_qs(q.query).get("uddg", [href])[0]
        return href


SEARXNG = "http://127.0.0.1:8888/search"


def search(q: str, n: int = 6):
    try:
        url = SEARXNG + "?" + urllib.parse.urlencode({"q": q, "format": "json", "language": "en-IN"})
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": HONEST_UA}), timeout=20) as r:
            data = json.load(r)
        out = [{"title": x.get("title", ""), "url": x.get("url", ""), "snippet": x.get("content", "")}
               for x in data.get("results", []) if x.get("url", "").startswith("http")]
        if out:
            return out[:n]
    except (urllib.error.URLError, OSError, ValueError):
        pass  # SearXNG not running -> try DuckDuckGo
    return search_ddg(q, n)


def search_ddg(q: str, n: int = 6):
    body = urllib.parse.urlencode({"q": q, "kl": "in-en"}).encode()
    html, _ = http_get("https://html.duckduckgo.com/html/", data=body)
    p = DDGParser()
    p.feed(html)
    out = []
    for r in p.results:
        if not r["url"].startswith("http") or "duckduckgo.com/y.js" in r["url"]:
            continue  # skip ads
        out.append({k: re.sub(r"\s+", " ", unescape(v)).strip() for k, v in r.items()})
        if len(out) >= n:
            break
    if not out and "anomaly" in html:
        raise RuntimeError("DuckDuckGo blocked the automated search; start SearXNG (see ~/AI/README.md)")
    return out


# ---------------- fetch ----------------
class TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form", "aside", "iframe"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "section", "article", "pre", "blockquote"}

    def __init__(self):
        super().__init__()
        self.parts, self.skip, self.title, self.in_title = [], 0, "", False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag == "title":
            self.in_title = True
        elif tag in self.BLOCK:
            self.parts.append("\n")
        if tag in ("h1", "h2", "h3"):
            self.parts.append("\n## ")
        if tag == "li":
            self.parts.append("- ")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        elif tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        elif not self.skip:
            self.parts.append(data)


def fetch(url: str):
    if not is_public_url(url):
        raise ValueError("only public http(s) pages can be opened")
    html, final = http_get(url)
    t = TextExtractor()
    t.feed(html)
    text = unescape("".join(t.parts))
    text = re.sub(r"[ \t\xa0]+", " ", text)
    # drop menu/nav debris: lines with almost no letters, and short link-list items
    lines = [ln.strip() for ln in text.split("\n")]
    lines = [ln for ln in lines if len(re.findall(r"\w", ln)) >= 3 and not re.fullmatch(r"[-#\s]*\S{0,20}", ln)]
    text = "\n".join(lines)
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    # start from the first real paragraph-ish line (skips leftover top menus)
    m = re.search(r"^.{120,}$", text, re.M)
    if m and m.start() > 0:
        text = text[m.start():]
    truncated = len(text) > MAX_TEXT_CHARS
    return {"url": final, "title": re.sub(r"\s+", " ", t.title).strip(),
            "text": text[:MAX_TEXT_CHARS], "truncated": truncated}



# ---------------- skills ----------------
HOME = pathlib.Path.home()
IMPORT_DIR = HOME / "AI" / "skills"
SKILL_SOURCES = [                       # first one wins when two skills share a name
    ("Imported", IMPORT_DIR),
    ("Claude Code", HOME / ".claude" / "skills"),
    ("Codex", HOME / ".codex" / "skills"),
    ("Agents", HOME / ".agents" / "skills"),
    ("Claude plugins", HOME / ".claude" / "plugins" / "cache"),   # installed plugins only
]
MAX_SKILL_CHARS = 12000                 # ~3k tokens: leaves room in an 8k context
MAX_IMPORT_BYTES = 300_000
_skill_index: dict[str, dict] = {}


def parse_frontmatter(text: str):
    meta, body = {}, text
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text, re.S)
    if m:
        body = text[m.end():]
        key = None
        for line in m.group(1).split("\n"):
            km = re.match(r"^([A-Za-z_-]+):\s*(.*)$", line)
            if km:
                key, val = km.group(1), km.group(2).strip()
                meta[key] = "" if val in (">", "|", ">-", "|-") else val.strip("\"'")
            elif key and line.startswith((" ", "\t")):
                meta[key] = (meta[key] + " " + line.strip()).strip()
    return meta, body


def scan_skills():
    found, seen = {}, set()
    for source, root in SKILL_SOURCES:
        if not root.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(root, followlinks=True):
            dirnames[:] = [d for d in dirnames if (not d.startswith(".") or d == ".system") and d != "node_modules"]
            if "SKILL.md" not in filenames:
                continue
            path = pathlib.Path(dirpath) / "SKILL.md"
            try:
                head = path.read_text("utf-8", "replace")[:6000]
            except OSError:
                continue
            meta, _ = parse_frontmatter(head)
            name = (meta.get("name") or path.parent.name).strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            sid = hashlib.sha1(str(path).encode()).hexdigest()[:12]
            found[sid] = {"id": sid, "name": name, "description": meta.get("description", "")[:300],
                          "source": source, "path": str(path), "size": path.stat().st_size}
    _skill_index.clear()
    _skill_index.update(found)
    return [{k: v for k, v in x.items() if k != "path"} for x in found.values()]


def read_skill(sid: str):
    if sid not in _skill_index:
        scan_skills()
    s = _skill_index.get(sid)
    if not s:
        raise ValueError("skill not found")
    text = pathlib.Path(s["path"]).read_text("utf-8", "replace")
    _, body = parse_frontmatter(text)
    body = body.strip()
    others = sorted(p.name for p in pathlib.Path(s["path"]).parent.glob("*.md") if p.name != "SKILL.md")
    return {"id": sid, "name": s["name"], "description": s["description"], "source": s["source"],
            "text": body[:MAX_SKILL_CHARS], "truncated": len(body) > MAX_SKILL_CHARS, "extra_files": others}


def _github_raw(url: str) -> list[str]:
    """Turn a GitHub link into raw SKILL.md URLs (one for a file/folder, all of them for a repo)."""
    p = urllib.parse.urlparse(url.strip())
    if p.scheme != "https" or p.hostname not in ("github.com", "raw.githubusercontent.com"):
        raise ValueError("paste a https://github.com/… link")
    parts = [x for x in p.path.split("/") if x]
    if p.hostname == "raw.githubusercontent.com":
        return [url if url.endswith(".md") else url.rstrip("/") + "/SKILL.md"]
    if len(parts) < 2:
        raise ValueError("that link doesn't point at a repository")
    owner, repo = parts[0], parts[1].removesuffix(".git")
    if len(parts) >= 4 and parts[2] in ("blob", "tree"):
        branch, sub = parts[3], "/".join(parts[4:])
        if parts[2] == "blob" or sub.endswith(".md"):
            return [f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{sub}"]
        prefix = sub + "/" if sub else ""
    else:
        branch, prefix = None, ""
    # whole repo or folder: list every SKILL.md under it via the GitHub tree API
    if not branch:
        meta = json.loads(_get(f"https://api.github.com/repos/{owner}/{repo}", None, HONEST_UA)[0])
        branch = meta.get("default_branch", "main")
    tree = json.loads(_get(f"https://api.github.com/repos/{owner}/{repo}/git/trees/{branch}?recursive=1", None, HONEST_UA)[0])
    paths = [t["path"] for t in tree.get("tree", [])
             if t["path"].endswith("SKILL.md") and t["path"].startswith(prefix)]
    if not paths:
        raise ValueError("no SKILL.md files found there")
    return [f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{x}" for x in paths[:60]]


def import_skills(url: str):
    saved = []
    for raw in _github_raw(url):
        text, _ = _get(raw, None, HONEST_UA)
        if len(text.encode()) > MAX_IMPORT_BYTES:
            continue
        meta, body = parse_frontmatter(text)
        if not body.strip():
            continue
        name = meta.get("name") or raw.rstrip("/").split("/")[-2]
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "skill"
        dest = IMPORT_DIR / slug
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "SKILL.md").write_text(text, "utf-8")
        (dest / "SOURCE.txt").write_text(raw + "\n", "utf-8")
        saved.append(name)
    if not saved:
        raise ValueError("nothing could be imported from that link")
    scan_skills()
    return {"imported": saved}


def delete_skill(sid: str):
    s = _skill_index.get(sid)
    if not s or s["source"] != "Imported":
        raise ValueError("only imported skills can be removed here")
    folder = pathlib.Path(s["path"]).parent
    if folder.parent != IMPORT_DIR:
        raise ValueError("refusing to delete outside ~/AI/skills")
    for f in folder.iterdir():
        f.unlink()
    folder.rmdir()
    scan_skills()
    return {"ok": True}



# ---------------- speech to text (whisper.cpp) ----------------
WHISPER_BIN = HOME / "AI" / "whisper.cpp" / "build" / "bin" / "whisper-server"
WHISPER_MODELS = {   # quality -> (model file, port)
    "fast": (HOME / "AI" / "models" / "stt-whisper" / "ggml-small-q5_1.bin", 8091),
    "accurate": (HOME / "AI" / "models" / "stt-whisper" / "ggml-large-v3-turbo-q5_0.bin", 8092),
}
WHISPER_IDLE_SECS = 600
MAX_AUDIO_BYTES = 25_000_000
_whisper = {}            # quality -> {"proc": Popen, "last": time}
_whisper_lock = threading.Lock()


def _port_open(port):
    try:
        socket.create_connection(("127.0.0.1", port), timeout=0.3).close()
        return True
    except OSError:
        return False


def ensure_whisper(quality):
    model, port = WHISPER_MODELS[quality]
    with _whisper_lock:
        w = _whisper.get(quality)
        if w and w["proc"].poll() is None and _port_open(port):
            w["last"] = time.time()
            return port
        if not model.exists():
            raise RuntimeError(f"speech model missing: {model.name}")
        env = dict(os.environ, GGML_VK_VISIBLE_DEVICES="0")   # Vulkan0 = AMD iGPU; the NVIDIA card runs the chat model
        proc = subprocess.Popen([str(WHISPER_BIN), "-m", str(model), "--host", "127.0.0.1", "--port", str(port),
                                 "-t", "4", "-l", "auto"], env=env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=False)
        for _ in range(120):
            if _port_open(port):
                break
            if proc.poll() is not None:
                raise RuntimeError("speech server failed to start")
            time.sleep(0.25)
        else:
            proc.kill()
            raise RuntimeError("speech server took too long to start")
        _whisper[quality] = {"proc": proc, "last": time.time()}
        return port


def _whisper_reaper():
    while True:
        time.sleep(60)
        with _whisper_lock:
            for q, w in list(_whisper.items()):
                if time.time() - w["last"] > WHISPER_IDLE_SECS:
                    w["proc"].terminate()
                    del _whisper[q]
            if _tts.get("proc") and time.time() - _tts.get("last", 0) > WHISPER_IDLE_SECS:
                _tts.pop("proc").terminate()


def _is_pcm16k(b: bytes):
    """Already a 16 kHz mono 16-bit WAV (what the live recorder sends)? Then ffmpeg can be skipped."""
    return (len(b) > 44 and b[:4] == b"RIFF" and b[8:16] == b"WAVEfmt " and int.from_bytes(b[20:22], "little") == 1
            and int.from_bytes(b[22:24], "little") == 1 and int.from_bytes(b[24:28], "little") == 16000
            and int.from_bytes(b[34:36], "little") == 16)


def transcribe(audio: bytes, lang: str, quality: str, live: bool = False, prompt: str = ""):
    if quality not in WHISPER_MODELS:
        quality = "fast"
    if not re.fullmatch(r"auto|[a-z]{2,3}", lang or ""):
        lang = "auto"
    if _is_pcm16k(audio):
        port, wav_bytes = ensure_whisper(quality), audio
    else:
        port, wav_bytes = _to_wav(audio, quality)
    return _whisper_infer(port, wav_bytes, lang, quality, live, prompt)


def _to_wav(audio: bytes, quality: str):
    with tempfile.TemporaryDirectory() as td:
        src, wav = os.path.join(td, "in.audio"), os.path.join(td, "in.wav")
        with open(src, "wb") as f:
            f.write(audio)
        r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", src, "-ar", "16000", "-ac", "1",
                            "-c:a", "pcm_s16le", wav], capture_output=True, timeout=60)
        if r.returncode != 0:
            raise ValueError("couldn't read the recording")
        port = ensure_whisper(quality)
        return port, open(wav, "rb").read()


def _whisper_infer(port, wav_bytes, lang, quality, live, prompt):
    boundary = uuid.uuid4().hex
    fields = {"language": lang, "response_format": "verbose_json" if lang == "auto" else "json",
              "temperature": "0.0", "no_timestamps": "true"}
    if live:                       # quick preview while you speak: greedy decoding
        fields.update(beam_size="1", best_of="1", temperature_inc="0.0")
    prompt = re.sub(r"[\r\n]+", " ", prompt or "")[-300:]
    if prompt:                     # the words just before this part, for consistent spelling and context
        fields["prompt"] = prompt
    body = b""
    for k, v in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="in.wav"\r\n'
             f'Content-Type: audio/wav\r\n\r\n').encode() + wav_bytes + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"http://127.0.0.1:{port}/inference", data=body,
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=180) as resp:
        out = json.load(resp)
    with _whisper_lock:
        if quality in _whisper:
            _whisper[quality]["last"] = time.time()
    text = re.sub(r"\s+", " ", out.get("text", "")).strip()
    text = re.sub(r"^\[(BLANK_AUDIO|Music|music)\]$", "", text)
    probs = out.get("language_probabilities") or {}
    detected = max(probs, key=probs.get) if probs else (lang if lang != "auto" else "")
    return {"text": text, "quality": quality, "live": live, "lang": detected,
            "lang_prob": round(probs.get(detected, 1.0), 3), "seconds": round(time.time() - t0, 2)}



# ---------------- documents: extract text from attached files (kept in ~/AI/docs) ----------------
DOCS_DIR = HOME / "AI" / "docs"
MAX_DOC_BYTES = 40_000_000
MAX_DOC_CHARS = 600_000
TEXT_EXT = {"txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yaml", "yml", "log", "ini", "toml", "py", "js", "ts",
            "jsx", "tsx", "java", "c", "cpp", "h", "go", "rs", "rb", "php", "sh", "sql", "css", "tex", "srt", "vtt"}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _docx_text(z):
    root = ET.fromstring(z.read("word/document.xml"))
    out = []
    body = root.find(W + "body")
    for el in (body if body is not None else []):
        if el.tag == W + "p":
            out.append("".join(t.text or "" for t in el.iter(W + "t")))
        elif el.tag == W + "tbl":
            for tr in el.iter(W + "tr"):
                cells = ["".join(t.text or "" for t in tc.iter(W + "t")).strip() for tc in tr.iter(W + "tc")]
                out.append(" | ".join(cells))
            out.append("")
    return "\n".join(out), None


def _col_index(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def _xlsx_text(z):
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(S + "si"):
            shared.append("".join(t.text or "" for t in si.iter(S + "t")))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    names = [sh.get("name") for sh in wb.iter(S + "sheet")]
    rels = {}
    if "xl/_rels/workbook.xml.rels" in z.namelist():
        for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")):
            rels[r.get("Id")] = r.get("Target")
    sheets = []
    for i, sh in enumerate(wb.iter(S + "sheet")):
        rid = sh.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        target = rels.get(rid, f"worksheets/sheet{i + 1}.xml").lstrip("/")
        path = target if target.startswith("xl/") else "xl/" + target
        if path not in z.namelist():
            continue
        rows = []
        for row in ET.fromstring(z.read(path)).iter(S + "row"):
            vals = {}
            for c in row.iter(S + "c"):
                v = c.find(S + "v"); t = c.get("t")
                if t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(S + "t"))
                elif v is None:
                    continue
                elif t == "s":
                    val = shared[int(v.text)] if v.text and int(v.text) < len(shared) else ""
                else:
                    val = v.text or ""
                vals[_col_index(c.get("r", "A1"))] = val.replace("\n", " ")
            if vals:
                rows.append(",".join(('"' + x.replace('"', '""') + '"') if ("," in x or '"' in x) else x
                                     for x in (vals.get(k, "") for k in range(max(vals) + 1))))
            if len(rows) >= 5000:
                rows.append("… (more rows not shown)"); break
        sheets.append(f"## Sheet: {names[i] if i < len(names) else i + 1}\n" + "\n".join(rows))
    return "\n\n".join(sheets), len(sheets)


def _pptx_text(z):
    slides = sorted((n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=lambda n: int(re.findall(r"\d+", n)[0]))
    out = []
    for i, n in enumerate(slides, 1):
        paras = ["".join(t.text or "" for t in p.iter(A + "t")) for p in ET.fromstring(z.read(n)).iter(A + "p")]
        out.append(f"## Slide {i}\n" + "\n".join(x for x in paras if x.strip()))
    return "\n\n".join(out), len(slides)


def _pdf_text(path, td):
    pages = None
    info = subprocess.run(["pdfinfo", path], capture_output=True, text=True, timeout=30)
    m = re.search(r"^Pages:\s+(\d+)", info.stdout, re.M)
    if m:
        pages = int(m.group(1))
    r = subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", path, "-"], capture_output=True, timeout=120)
    text = r.stdout.decode("utf-8", "replace").replace("\f", "\n\n--- page break ---\n\n")
    images = []
    if len(re.sub(r"\s|--- page break ---", "", text)) < 40 * (pages or 1):   # scanned: no text layer
        subprocess.run(["pdftoppm", "-r", "90", "-png", "-l", "4", path, os.path.join(td, "pg")], capture_output=True, timeout=120)
        for f in sorted(pathlib.Path(td).glob("pg*.png"))[:4]:
            images.append("data:image/png;base64," + base64.b64encode(f.read_bytes()).decode())
    return text, pages, images


def _office_convert(path, td, to):
    subprocess.run(["soffice", "--headless", "--norestore", f"-env:UserInstallation=file://{td}/lo", "--convert-to", to, "--outdir", td, path],
                   capture_output=True, timeout=120)
    out = [f for f in pathlib.Path(td).iterdir() if f.is_file() and f.suffix.lower() == "." + to.split(":")[0] and f.name != os.path.basename(path)]
    if not out:
        raise ValueError("couldn't convert this file")
    return out[0].read_text("utf-8", "replace")


def doc_extract(name: str, data: bytes):
    name = os.path.basename(name or "document")[:160]
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    pages, images = None, []
    with tempfile.TemporaryDirectory() as td:
        path = os.path.join(td, "in." + (ext or "bin"))
        with open(path, "wb") as f:
            f.write(data)
        if ext == "pdf" or data[:5] == b"%PDF-":
            text, pages, images = _pdf_text(path, td)
        elif ext in ("docx", "xlsx", "pptx") and zipfile.is_zipfile(path):
            with zipfile.ZipFile(path) as z:
                text, pages = {"docx": _docx_text, "xlsx": _xlsx_text, "pptx": _pptx_text}[ext](z)
        elif ext in ("html", "htm"):
            ex = TextExtractor(); ex.feed(data.decode("utf-8", "replace")); text = unescape("".join(ex.parts))
        elif ext in ("doc", "odt", "rtf", "ppt", "odp", "pages", "wpd"):
            text = _office_convert(path, td, "txt:Text")
        elif ext in ("xls", "ods"):
            text = _office_convert(path, td, "csv")
        elif ext in TEXT_EXT or not ext:
            text = data.decode("utf-8", "replace")
            if text.count("\ufffd") > len(text) * 0.05:
                raise ValueError("this looks like a binary file, not text")
        else:
            raise ValueError(f".{ext} files aren't supported yet")
    text = re.sub(r"(\n*--- page break ---\s*)+$", "", text.replace("\ufeff", ""))
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{4,}", "\n\n\n", text).strip()
    truncated = len(text) > MAX_DOC_CHARS
    text = text[:MAX_DOC_CHARS]
    if not text and not images:
        raise ValueError("no text found in this file")
    did = hashlib.sha1(data).hexdigest()[:16]
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    meta = {"id": did, "name": name, "ext": ext, "pages": pages, "chars": len(text), "truncated": truncated,
            "scanned": bool(images) and len(text) < 200, "created": time.strftime("%Y-%m-%d %H:%M")}
    (DOCS_DIR / f"{did}.json").write_text(json.dumps({**meta, "text": text}))
    return {**meta, "images": images}


CONVERT = {("html", "docx"): "docx:MS Word 2007 XML", ("html", "pdf"): "pdf:writer_web_pdf_Export", ("html", "odt"): "odt",
           ("csv", "xlsx"): "xlsx:Calc MS Excel 2007 XML", ("csv", "pdf"): "pdf:calc_pdf_Export", ("csv", "ods"): "ods"}


def doc_convert(src_kind: str, to: str, content: str):
    """Canvas downloads: HTML -> Word/PDF, CSV -> Excel/PDF, with LibreOffice."""
    filt = CONVERT.get((src_kind, to))
    if not filt:
        raise ValueError(f"can't make .{to} from {src_kind}")
    if len(content) > 5_000_000:
        raise ValueError("too large")
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "canvas." + src_kind)
        with open(src, "w", encoding="utf-8") as f:
            f.write(content)
        args = ["soffice", "--headless", "--norestore", f"-env:UserInstallation=file://{td}/lo"]
        if src_kind == "csv":
            args += ["--infilter=CSV:44,34,76,1"]          # comma, quote, UTF-8, first line
        if src_kind == "html" and to in ("docx", "odt"):
            args += ["--infilter=HTML (StarWriter)"]       # open as a document, not a web page
        r = subprocess.run(args + ["--convert-to", filt, "--outdir", td, src], capture_output=True, timeout=120)
        out = pathlib.Path(td) / f"canvas.{to}"
        if not out.exists():
            raise ValueError("conversion failed: " + r.stderr.decode("utf-8", "replace")[-200:])
        return out.read_bytes()


def doc_get(did: str):
    if not re.fullmatch(r"[0-9a-f]{16}", did or ""):
        raise ValueError("bad document id")
    f = DOCS_DIR / f"{did}.json"
    if not f.exists():
        raise ValueError("document not found")
    return json.loads(f.read_text())


# ---------------- Colab GPU (cloud.sh: session + SSH tunnel to port 8180) ----------------
CLOUD_SH = HOME / "AI" / "cloud" / "cloud.sh"
CLOUD_IDLE_SECS = 45 * 60
_cloud = {"busy": False, "last": "", "used": 0.0, "wanted": False}


def _cloud_run(cmd, timeout=1800):
    r = subprocess.run(["bash", str(CLOUD_SH), cmd], capture_output=True, text=True, timeout=timeout)
    lines = [l for l in (r.stdout + r.stderr).splitlines() if l.strip()]
    return r.returncode, lines


def cloud_status():
    try:
        _, lines = _cloud_run("status", timeout=60)
        st = json.loads(lines[-1]) if lines and lines[-1].startswith("{") else {}
    except Exception:
        st = {}
    st.update(busy=_cloud["busy"], last=_cloud["last"])
    return st


def cloud_start():
    if _cloud["busy"]:
        return {"started": False, "busy": True}
    def job():
        _cloud.update(busy=True, last="asking Colab for a T4 GPU…", wanted=True, used=time.time())
        try:
            p = subprocess.Popen(["bash", str(CLOUD_SH), "start"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            for line in p.stdout:
                if line.strip():
                    _cloud["last"] = line.strip()[:200]
            p.wait()
            if p.returncode:
                _cloud["wanted"] = False
        except Exception as e:
            _cloud["last"] = f"ERROR: {e}"
        finally:
            _cloud["busy"] = False
    threading.Thread(target=job, daemon=True).start()
    return {"started": True}


def cloud_stop():
    _cloud.update(wanted=False)
    code, lines = _cloud_run("stop", timeout=120)
    _cloud["last"] = lines[-1] if lines else ""
    return {"stopped": code == 0}


def _cloud_watch():
    """Release the free GPU when unused; reopen the tunnel if it dropped."""
    while True:
        time.sleep(60)
        if not _cloud["wanted"] or _cloud["busy"]:
            continue
        try:
            if time.time() - _cloud["used"] > CLOUD_IDLE_SECS:
                cloud_stop(); _cloud["last"] = "stopped after 45 minutes unused"
            else:
                _cloud_run("tunnel", timeout=60)
        except Exception:
            pass


# ---------------- text to speech (tts.py in the venv) ----------------
TTS_PY = [str(HOME / "AI" / "venv" / "bin" / "python"), "-I", str(HOME / "AI" / "tools" / "tts.py")]
TTS_PORT = 8093
_tts = {}


def ensure_tts():
    with _whisper_lock:
        p = _tts.get("proc")
        if p and p.poll() is None and _port_open(TTS_PORT):
            _tts["last"] = time.time()
            return
        proc = subprocess.Popen(TTS_PY, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(160):
            if _port_open(TTS_PORT):
                break
            if proc.poll() is not None:
                raise RuntimeError("voice service failed to start")
            time.sleep(0.25)
        else:
            proc.kill()
            raise RuntimeError("voice service took too long to start")
        _tts.update(proc=proc, last=time.time())


def speak(payload: dict) -> bytes:
    ensure_tts()
    body = json.dumps({k: payload.get(k) for k in ("text", "voice", "lang", "speed")}).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{TTS_PORT}/speak", data=body,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            audio = r.read()
    except urllib.error.HTTPError as e:
        raise ValueError(json.loads(e.read() or b"{}").get("error", "speech failed"))
    _tts["last"] = time.time()
    return audio



# ---------------- memory (facts the assistant keeps about the user) ----------------
MEMORY_FILE = HOME / "AI" / "memory.json"
MAX_MEMORIES, MAX_MEMORY_CHARS = 150, 400
_mem_lock = threading.Lock()


def _mem_load():
    try:
        return json.loads(MEMORY_FILE.read_text("utf-8")).get("items", [])
    except (OSError, ValueError):
        return []


def _mem_save(items):
    tmp = MEMORY_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1), "utf-8")
    os.replace(tmp, MEMORY_FILE)


def memory_op(op: str, data: dict):
    with _mem_lock:
        items = _mem_load()
        if op == "add":
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:MAX_MEMORY_CHARS]
            if not text:
                raise ValueError("empty memory")
            low = text.lower()
            for it in items:                      # same fact again -> keep one copy
                if it["text"].lower() == low:
                    return {"item": it, "duplicate": True}
            it = {"id": uuid.uuid4().hex[:10], "text": text, "created": time.strftime("%Y-%m-%d"),
                  "source": str(data.get("source", "assistant"))[:20]}
            items.append(it)
            items = items[-MAX_MEMORIES:]
            _mem_save(items)
            return {"item": it}
        if op == "update":
            for it in items:
                if it["id"] == data.get("id"):
                    it["text"] = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:MAX_MEMORY_CHARS] or it["text"]
                    _mem_save(items)
                    return {"item": it}
            raise ValueError("memory not found")
        if op == "delete":
            items = [it for it in items if it["id"] != data.get("id")]
            _mem_save(items)
            return {"ok": True}
        if op == "clear":
            _mem_save([])
            return {"ok": True}
    raise ValueError("unknown memory operation")



# ---------------- image & video generation (stable-diffusion.cpp, one job at a time) ----------------
SD_CLI = HOME / "AI" / "sdcpp" / "build" / "bin" / "sd-cli"
OUT_DIR = HOME / "AI" / "outputs"
LLAMA = "http://127.0.0.1:8080"
ZI, WAN = HOME / "AI" / "models" / "image-zimage", HOME / "AI" / "models" / "video-wan"
GEN_FILES = {
    "image": [ZI / "z_image_turbo-Q3_K.gguf", ZI / "ae.safetensors", ZI / "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"],
    "video-fast": [WAN / "wan2.1_t2v_1.3B_fp16.safetensors", WAN / "wan_2.1_vae.safetensors", WAN / "umt5-xxl-encoder-Q4_K_M.gguf"],
    "video-better": [WAN / "Wan2.2-TI2V-5B-Q4_K_S.gguf", WAN / "wan2.2_vae.safetensors", WAN / "umt5-xxl-encoder-Q4_K_M.gguf"],
}
IMAGE_SIZES = {   # quality -> shape -> (w, h)
    "quick": {"square": (512, 512), "portrait": (448, 640), "landscape": (640, 448)},
    "good": {"square": (768, 768), "portrait": (640, 896), "landscape": (896, 640)},
}
VIDEO_PRESETS = {  # quality -> settings (sized for a 4 GB card)
    "fast": {"files": "video-fast", "sizes": {"landscape": (480, 288), "portrait": (288, 480), "square": (384, 384)},
             "frames": 25, "fps": 16, "steps": 20, "cfg": 6.0, "shift": 3.0},
    "better": {"files": "video-better", "sizes": {"landscape": (640, 352), "portrait": (352, 640), "square": (480, 480)},
               "frames": 25, "fps": 16, "steps": 20, "cfg": 5.0, "shift": 5.0},
}
MAX_GEN_BODY = 12_000_000
_jobs, _job_order = {}, []
_gen_lock = threading.Lock()
_gen_wake = threading.Event()


def gen_status():
    return {"engine": SD_CLI.exists(),
            "models": {k: all(f.exists() for f in v) for k, v in GEN_FILES.items()},
            "busy": any(j["status"] in ("queued", "running") for j in _jobs.values())}


def _preview_file(job):
    base = OUT_DIR / job["_file"]
    return base.with_name(base.stem + ("-preview.png" if job["kind"] == "image" else "-preview-000.png"))


def _public(job):
    out = {k: v for k, v in job.items() if not k.startswith("_")}
    if job["status"] == "running":
        pv = _preview_file(job)
        try:
            out["preview"] = "/outputs/" + pv.relative_to(OUT_DIR).as_posix() + f"?v={int(pv.stat().st_mtime * 1000)}"
        except OSError:
            pass
    return out


def gen_start(d: dict):
    kind = d.get("kind") if d.get("kind") in ("image", "video") else "image"
    prompt = re.sub(r"\s+", " ", str(d.get("prompt", ""))).strip()[:1500]
    if not prompt:
        raise ValueError("describe what to make")
    shape = d.get("shape") if d.get("shape") in ("square", "portrait", "landscape") else ("square" if kind == "image" else "landscape")
    quality = str(d.get("quality") or ("quick" if kind == "image" else "fast"))
    if kind == "image" and quality not in IMAGE_SIZES:
        quality = "quick"
    if kind == "video" and quality not in VIDEO_PRESETS:
        quality = "fast"
    if d.get("image") and kind == "video":
        quality = "better"                      # only the 5B model can start from a picture
    files = GEN_FILES["image" if kind == "image" else VIDEO_PRESETS[quality]["files"]]
    missing = [f.name for f in files if not f.exists()]
    if not SD_CLI.exists() or missing:
        raise ValueError("generation models are not installed yet: run ~/AI/download-gen.sh")
    try:
        seed = int(d.get("seed"))
    except (TypeError, ValueError):
        seed = -1
    if seed < 0:
        seed = int.from_bytes(os.urandom(3), "big")
    jid = uuid.uuid4().hex[:10]
    day = time.strftime("%Y-%m-%d")
    (OUT_DIR / day).mkdir(parents=True, exist_ok=True)
    init = None
    if d.get("image"):
        m = re.match(r"data:image/(png|jpe?g|webp);base64,(.+)", str(d["image"]), re.S)
        if not m:
            raise ValueError("the starting picture must be PNG, JPEG or WebP")
        init = OUT_DIR / day / f"{jid}-input.{m.group(1).replace('jpeg', 'jpg')}"
        init.write_bytes(__import__("base64").b64decode(m.group(2)))
    w, h = IMAGE_SIZES[quality][shape] if kind == "image" else VIDEO_PRESETS[quality]["sizes"][shape]
    job = {"id": jid, "kind": kind, "width": w, "height": h, "prompt": prompt, "negative": str(d.get("negative", ""))[:500], "quality": quality,
           "shape": shape, "seed": seed, "status": "queued", "stage": "Waiting", "progress": 0.0, "created": time.time(),
           "started": None, "finished": None, "output": None, "error": None, "_init": str(init) if init else None,
           "_file": f"{day}/{jid}.{'png' if kind == 'image' else 'webm'}"}
    with _gen_lock:
        _jobs[jid] = job
        _job_order.append(jid)
        while len(_job_order) > 40:
            _jobs.pop(_job_order.pop(0), None)
    _gen_wake.set()
    return {"job": _public(job)}


def gen_cancel(jid: str):
    job = _jobs.get(jid)
    if not job:
        raise ValueError("job not found")
    if job["status"] == "queued":
        job.update(status="cancelled", stage="Cancelled", finished=time.time())
    elif job["status"] == "running" and job.get("_proc"):
        job["_cancel"] = True
        job["_proc"].terminate()
    return {"job": _public(job)}


def _free_gpu():
    """Unload the chat model so the 4 GB NVIDIA card is free; the next chat message reloads it."""
    try:
        with urllib.request.urlopen(LLAMA + "/models", timeout=3) as r:
            data = json.load(r).get("data", [])
    except Exception:
        return
    for m in data:
        if (m.get("status") or {}).get("value") in ("loaded", "loading"):
            req = urllib.request.Request(LLAMA + "/models/unload?wait=1", data=json.dumps({"model": m["id"]}).encode(),
                                         headers={"Content-Type": "application/json"})
            try:
                urllib.request.urlopen(req, timeout=60).close()
            except Exception:
                pass


def _gen_cmd(job):
    out = OUT_DIR / job["_file"]
    pv = out.with_name(out.stem + ("-preview.png" if job["kind"] == "image" else "-preview-%03d.png"))
    common = ["--backend", "te=cpu,diffusion=vulkan1,vae=vulkan1", "--vae-tiling", "-s", str(job["seed"]), "-o", str(out),
              "--preview", "proj", "--preview-path", str(pv), "--preview-interval", "1"]   # cheap live preview for the UI
    if job["kind"] == "image":
        w, h = IMAGE_SIZES[job["quality"]][job["shape"]]
        diff, vae, llm = GEN_FILES["image"]
        return [str(SD_CLI), "--diffusion-model", str(diff), "--vae", str(vae), "--llm", str(llm), "-p", job["prompt"],
                "--cfg-scale", "1.0", "--steps", "8" if job["quality"] == "good" else "6",
                "-W", str(w), "-H", str(h)] + common
    p = VIDEO_PRESETS[job["quality"]]
    diff, vae, t5 = GEN_FILES[p["files"]]
    w, h = p["sizes"][job["shape"]]
    cmd = [str(SD_CLI), "-M", "vid_gen", "--diffusion-model", str(diff), "--vae", str(vae), "--t5xxl", str(t5),
           "-p", job["prompt"], "-n", job["negative"] or "blurry, distorted, low quality, static, watermark, text",
           "--cfg-scale", str(p["cfg"]), "--flow-shift", str(p["shift"]), "--sampling-method", "euler",
           "--steps", str(p["steps"]), "-W", str(w), "-H", str(h), "--video-frames", str(p["frames"]), "--fps", str(p["fps"])]
    if job.get("_init"):
        cmd += ["-i", job["_init"]]
    return cmd + common


def _run_job(job):
    job.update(status="running", stage="Freeing the graphics card", started=time.time())
    _free_gpu()
    job["stage"] = "Loading the model"
    proc = subprocess.Popen(_gen_cmd(job), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=str(OUT_DIR),
                            env={**os.environ, "GGML_VK_VISIBLE_DEVICES": "0,1"})
    job["_proc"] = proc
    sampling, buf, tail = False, b"", []
    while True:
        chunk = proc.stdout.read1(4096) if hasattr(proc.stdout, "read1") else proc.stdout.read(4096)
        if not chunk:
            break
        buf += chunk
        parts = re.split(rb"[\r\n]|\x1b\[K", buf)
        buf = parts.pop()
        for raw in parts:
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            tail = (tail + [line])[-12:]
            if "encode_prompt" in line or "sampling started" in line:
                sampling = "sampling started" in line
                job["stage"] = "Drawing" if sampling else "Reading the prompt"
            elif "sample completed" in line:
                sampling = False
                job.update(stage="Finishing (decoding)", progress=0.9,
                           eta=(10 if job["quality"] == "quick" else 60) if job["kind"] == "image" else 90)
            m = re.search(r"\|\s*(\d+)/(\d+)\s*-\s*([\d.]+)(s/it|it/s)", line)
            if m and sampling:
                i, n = int(m.group(1)), int(m.group(2))
                per = float(m.group(3)) if m.group(4) == "s/it" else 1 / max(float(m.group(3)), 1e-6)
                job.update(progress=round(0.05 + 0.85 * i / n, 3), stage=f"Drawing · step {i} of {n}",
                           eta=int(per * (n - i) + ((10 if job["quality"] == "quick" else 60) if job["kind"] == "image" else 90)))
    code = proc.wait()
    job.pop("_proc", None)
    out = OUT_DIR / job["_file"]
    for f in out.parent.glob(out.stem + "-preview*.png"):
        f.unlink(missing_ok=True)
    if job.get("_cancel"):
        job.update(status="cancelled", stage="Cancelled")
        out.unlink(missing_ok=True)
    elif code == 0 and out.exists():
        job.update(status="done", stage="Done", progress=1.0, output="/outputs/" + job["_file"])
        meta = {k: job[k] for k in ("kind", "prompt", "negative", "quality", "shape", "seed")}
        out.with_suffix(".json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), "utf-8")
    else:
        err = next((l for l in reversed(tail) if re.search(r"error|fail|out of memory|\[E\]", l, re.I)), tail[-1] if tail else "")
        job.update(status="error", stage="Failed", error=("The graphics card ran out of memory — try Quick or a smaller shape."
                   if re.search(r"out of (device )?memory|OutOfDeviceMemory", " ".join(tail), re.I) else err[:300] or f"exit code {code}"))
    job["finished"] = time.time()


def _gen_worker():
    while True:
        _gen_wake.wait(5)
        _gen_wake.clear()
        while True:
            with _gen_lock:
                job = next((_jobs[j] for j in _job_order if _jobs.get(j, {}).get("status") == "queued"), None)
            if not job:
                break
            try:
                _run_job(job)
            except Exception as e:
                job.update(status="error", stage="Failed", error=f"{type(e).__name__}: {e}", finished=time.time())


def safe_output(rel: str):
    p = (OUT_DIR / urllib.parse.unquote(rel)).resolve()
    if OUT_DIR.resolve() not in p.parents or not p.is_file() or p.suffix.lower() not in (".png", ".webm", ".mp4", ".webp", ".jpg", ".json"):
        return None
    return p



# ---------------- browser control (Playwright service in ~/AI/venv) ----------------
BROWSER_PY = [str(HOME / "AI" / "venv" / "bin" / "python"), "-I", str(HOME / "AI" / "tools" / "browser.py")]
BROWSER_PORT = 8094
_browser = {}


def ensure_browser():
    with _whisper_lock:
        p = _browser.get("proc")
        if p and p.poll() is None and _port_open(BROWSER_PORT):
            return
        log = open(HOME / "AI" / "browser.log", "ab")
        proc = subprocess.Popen(BROWSER_PY, stdout=log, stderr=log)
        for _ in range(80):
            if _port_open(BROWSER_PORT):
                break
            if proc.poll() is not None:
                raise RuntimeError("browser service failed to start (see ~/AI/browser.log)")
            time.sleep(0.25)
        else:
            proc.kill()
            raise RuntimeError("browser service took too long to start")
        _browser["proc"] = proc


def browser_op(d: dict):
    if d.get("op") == "close" and not _port_open(BROWSER_PORT):
        return {"closed": True}
    ensure_browser()
    req = urllib.request.Request(f"http://127.0.0.1:{BROWSER_PORT}/op", data=json.dumps(d).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


# ---------------- connectors: settings file (0600, never sent to the page) ----------------
CONN_FILE = HOME / "AI" / "connectors.json"
_conn_lock = threading.Lock()


def conn_load():
    try:
        return json.loads(CONN_FILE.read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def conn_save(c):
    tmp = CONN_FILE.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=1)
    os.replace(tmp, CONN_FILE)
    os.chmod(CONN_FILE, 0o600)


def connectors_public():
    c = conn_load()
    g = c.get("gmail") or {}
    return {"gmail": {"connected": bool(g.get("address")), "address": g.get("address", "")},
            "mcp": mcp_list()}


# ---------------- Gmail (IMAP read/search/draft, SMTP send after the user approves) ----------------
def _gmail_creds():
    g = conn_load().get("gmail") or {}
    if not g.get("address") or not g.get("app_password"):
        raise ValueError("Gmail isn't connected yet — open Settings → Connectors")
    return g["address"], g["app_password"]


def _imap():
    addr, pw = _gmail_creds()
    m = imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=20)
    try:
        m.login(addr, pw)
    except imaplib.IMAP4.error:
        raise ValueError("Gmail refused the login — check the address and the 16-letter app password")
    return m


def _special(m, flag):
    typ, data = m.list()
    for line in data or []:
        s = line.decode("utf-8", "replace")
        if flag in s:
            name = s.rsplit(' "/" ', 1)[-1].strip()
            return name if name.startswith('"') else f'"{name}"'
    return '"[Gmail]/All Mail"' if flag == "\\All" else '"[Gmail]/Drafts"'


def _hdr(v):
    try:
        return str(email.header.make_header(email.header.decode_header(v or "")))
    except Exception:
        return v or ""


def _body_text(msg):
    plain = html = None
    attachments = []
    for part in msg.walk() if msg.is_multipart() else [msg]:
        if part.is_multipart():
            continue
        disp = (part.get("Content-Disposition") or "").lower()
        if "attachment" in disp:
            attachments.append(part.get_filename() or "file")
            continue
        try:
            payload = part.get_content()
        except Exception:
            continue
        if part.get_content_type() == "text/plain" and plain is None:
            plain = payload
        elif part.get_content_type() == "text/html" and html is None:
            html = payload
    if plain is None and html:
        ex = TextExtractor()
        ex.feed(html)
        plain = unescape("".join(ex.parts))
    return re.sub(r"\n{3,}", "\n\n", (plain or "").strip()), attachments


def _summary(uid, raw):
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    body, att = _body_text(msg)
    return {"id": uid, "from": _hdr(msg["From"]), "to": _hdr(msg["To"]), "subject": _hdr(msg["Subject"]),
            "date": msg["Date"] or "", "snippet": re.sub(r"\s+", " ", body)[:220], "attachments": att}


def gmail_search(d):
    query = str(d.get("query") or "in:inbox").strip()[:300]
    n = max(1, min(15, int(d.get("max") or 8)))
    m = _imap()
    try:
        m.select(_special(m, "\\All"), readonly=True)
        typ, data = m.uid("SEARCH", "X-GM-RAW", '"' + query.replace("\\", "").replace('"', "'") + '"')
        uids = (data[0] or b"").split()[-n:][::-1]
        out = []
        for u in uids:
            typ, msg = m.uid("FETCH", u, "(BODY.PEEK[]<0.120000>)")
            raw = next((x[1] for x in msg if isinstance(x, tuple)), b"")
            out.append(_summary(u.decode(), raw))
        return {"query": query, "count": len(out), "messages": out}
    finally:
        m.logout()


def gmail_read(d):
    uid = re.sub(r"\D", "", str(d.get("id", "")))
    if not uid:
        raise ValueError("which email? give its id from email_search")
    m = _imap()
    try:
        m.select(_special(m, "\\All"), readonly=True)
        typ, msg = m.uid("FETCH", uid, "(BODY.PEEK[]<0.400000>)")
        raw = next((x[1] for x in msg if isinstance(x, tuple)), None)
        if not raw:
            raise ValueError("email not found")
        em = email.message_from_bytes(raw, policy=email.policy.default)
        body, att = _body_text(em)
        return {"id": uid, "from": _hdr(em["From"]), "to": _hdr(em["To"]), "cc": _hdr(em["Cc"]), "subject": _hdr(em["Subject"]),
                "date": em["Date"] or "", "message_id": em["Message-ID"] or "", "body": body[:8000], "attachments": att}
    finally:
        m.logout()


def _build(d):
    addr, _ = _gmail_creds()
    to = [a for _, a in getaddresses([str(d.get("to", ""))]) if "@" in a]
    if not to:
        raise ValueError("who should it go to? give an email address")
    msg = EmailMessage()
    msg["From"], msg["To"] = addr, ", ".join(to)
    if d.get("cc"):
        msg["Cc"] = ", ".join(a for _, a in getaddresses([str(d["cc"])]) if "@" in a)
    msg["Subject"] = str(d.get("subject", ""))[:300]
    msg["Message-ID"] = make_msgid(domain=addr.split("@")[-1])
    if d.get("in_reply_to"):
        msg["In-Reply-To"] = msg["References"] = str(d["in_reply_to"])[:500]
    msg.set_content(str(d.get("body", ""))[:20000])
    return msg


def gmail_draft(d):
    msg = _build(d)
    m = _imap()
    try:
        typ, _ = m.append(_special(m, "\\Drafts"), "(\\Draft)", imaplib.Time2Internaldate(time.time()), msg.as_bytes())
        if typ != "OK":
            raise RuntimeError("Gmail didn't accept the draft")
        return {"saved_draft": True, "to": msg["To"], "subject": msg["Subject"]}
    finally:
        m.logout()


def gmail_send(d):
    if d.get("confirmed") is not True:      # the page sets this only after the user clicks Send
        raise ValueError("sending needs the user's approval")
    msg = _build(d)
    addr, pw = _gmail_creds()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as s:
        s.login(addr, pw)
        s.send_message(msg)
    return {"sent": True, "to": msg["To"], "subject": msg["Subject"]}


def gmail_connect(d):
    addr = parseaddr(str(d.get("address", "")))[1].strip().lower()
    pw = re.sub(r"\s+", "", str(d.get("app_password", "")))
    if "@" not in addr or len(pw) < 12:
        raise ValueError("enter your Gmail address and the 16-letter app password")
    m = imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=20)
    try:
        m.login(addr, pw)
    except imaplib.IMAP4.error:
        raise ValueError("Gmail refused the login. Use an app password (not your normal password); it needs 2-Step Verification on.")
    finally:
        try:
            m.logout()
        except Exception:
            pass
    with _conn_lock:
        c = conn_load()
        c["gmail"] = {"address": addr, "app_password": pw}
        conn_save(c)
    return {"connected": True, "address": addr}


def gmail_remove():
    with _conn_lock:
        c = conn_load()
        c.pop("gmail", None)
        conn_save(c)
    return {"connected": False}


# ---------------- MCP client (stdio servers the user adds in Settings) ----------------
MCP_PROTOCOL = "2025-06-18"
_mcp = {}            # id -> MCPServer
_mcp_lock = threading.Lock()


class MCPServer:
    def __init__(self, cfg):
        self.cfg, self.proc, self.tools, self.error = cfg, None, [], ""
        self._id, self._pending, self._lock = 0, {}, threading.Lock()

    def start(self):
        if self.proc and self.proc.poll() is None:
            return
        argv = shlex.split(self.cfg["command"])
        env = {**os.environ, **(self.cfg.get("env") or {})}
        log = open(HOME / "AI" / f"mcp-{self.cfg['id']}.log", "ab")
        self.proc = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, env=env, cwd=str(HOME))
        threading.Thread(target=self._reader, daemon=True).start()
        self.request("initialize", {"protocolVersion": MCP_PROTOCOL, "capabilities": {},
                                    "clientInfo": {"name": "locally-ai", "version": "1.0"}}, timeout=60)
        self.notify("notifications/initialized")
        tools, cursor = [], None
        while True:
            r = self.request("tools/list", {"cursor": cursor} if cursor else {}, timeout=30)
            tools += r.get("tools", [])
            cursor = r.get("nextCursor")
            if not cursor or len(tools) > 200:
                break
        self.tools = tools
        self.error = ""

    def _reader(self):
        for line in self.proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if "id" in msg and msg["id"] in self._pending:
                box, ev = self._pending.pop(msg["id"])
                box.update(msg)
                ev.set()
        for box, ev in list(self._pending.values()):
            box["error"] = {"message": "the server stopped"}
            ev.set()

    def _write(self, obj):
        self.proc.stdin.write((json.dumps(obj) + "\n").encode())
        self.proc.stdin.flush()

    def notify(self, method, params=None):
        self._write({"jsonrpc": "2.0", "method": method, **({"params": params} if params else {})})

    def request(self, method, params, timeout=60):
        with self._lock:
            self._id += 1
            rid = self._id
        box, ev = {}, threading.Event()
        self._pending[rid] = (box, ev)
        self._write({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        if not ev.wait(timeout):
            self._pending.pop(rid, None)
            raise TimeoutError(f"{self.cfg['name']} didn't answer in {timeout}s")
        if "error" in box:
            raise RuntimeError(f"{self.cfg['name']}: {box['error'].get('message', 'error')}")
        return box.get("result", {})

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()


def _mcp_cfgs():
    return conn_load().get("mcp", [])


def _mcp_server(cfg):
    with _mcp_lock:
        srv = _mcp.get(cfg["id"])
        if not srv:
            srv = _mcp[cfg["id"]] = MCPServer(cfg)
        srv.cfg = cfg
    return srv


def mcp_list(start=False):
    out = []
    for cfg in _mcp_cfgs():
        srv = _mcp_server(cfg)
        if start and cfg.get("enabled", True) and not (srv.proc and srv.proc.poll() is None):
            try:
                srv.start()
            except Exception as e:
                srv.error = str(e)[:300]
                srv.stop()
        running = bool(srv.proc and srv.proc.poll() is None)
        out.append({"id": cfg["id"], "name": cfg["name"], "command": cfg["command"], "enabled": cfg.get("enabled", True),
                    "trust": cfg.get("trust", False), "running": running, "error": srv.error,
                    "env_keys": sorted((cfg.get("env") or {}).keys()),
                    "tools": [{"name": t["name"], "description": (t.get("description") or "")[:400],
                               "inputSchema": t.get("inputSchema") or {"type": "object", "properties": {}}} for t in srv.tools] if running else []})
    return out


def mcp_add(d):
    name = re.sub(r"[^A-Za-z0-9 _-]", "", str(d.get("name", ""))).strip()[:30]
    command = str(d.get("command", "")).strip()
    if not name or not command:
        raise ValueError("give the server a name and the command that starts it")
    shlex.split(command)                      # fails early on bad quoting
    env = {}
    for line in str(d.get("env", "")).splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", k.strip()):
                env[k.strip()] = v.strip()
    cfg = {"id": re.sub(r"[^a-z0-9]", "", name.lower())[:12] + uuid.uuid4().hex[:4], "name": name, "command": command,
           "env": env, "enabled": True, "trust": False}
    with _conn_lock:
        c = conn_load()
        c.setdefault("mcp", []).append(cfg)
        conn_save(c)
    srv = _mcp_server(cfg)
    try:
        srv.start()
    except Exception as e:
        srv.error = str(e)[:300]
        srv.stop()
    return {"servers": mcp_list()}


def mcp_update(d):
    with _conn_lock:
        c = conn_load()
        for cfg in c.get("mcp", []):
            if cfg["id"] == d.get("id"):
                for k in ("enabled", "trust"):
                    if k in d:
                        cfg[k] = bool(d[k])
                if not cfg.get("enabled", True) and cfg["id"] in _mcp:
                    _mcp[cfg["id"]].stop()
        conn_save(c)
    return {"servers": mcp_list(start=True)}


def mcp_remove(d):
    with _conn_lock:
        c = conn_load()
        c["mcp"] = [x for x in c.get("mcp", []) if x["id"] != d.get("id")]
        conn_save(c)
    srv = _mcp.pop(str(d.get("id")), None)
    if srv:
        srv.stop()
    return {"servers": mcp_list()}


def mcp_call(d):
    cfg = next((x for x in _mcp_cfgs() if x["id"] == d.get("server")), None)
    if not cfg or not cfg.get("enabled", True):
        raise ValueError("that connector isn't available")
    srv = _mcp_server(cfg)
    if not (srv.proc and srv.proc.poll() is None):
        srv.start()
    r = srv.request("tools/call", {"name": str(d.get("tool", "")), "arguments": d.get("arguments") or {}}, timeout=120)
    parts = []
    for c in r.get("content", []):
        if c.get("type") == "text":
            parts.append(c["text"])
        elif c.get("type") == "resource" and isinstance(c.get("resource"), dict):
            parts.append(str(c["resource"].get("text", ""))[:4000])
        else:
            parts.append(f"[{c.get('type')} content]")
    out = {"result": "\n".join(parts)[:12000]}
    if r.get("isError"):
        out["error"] = out.pop("result") or "the tool reported an error"
    return out


# ---------------- server ----------------
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        try:
            if u.path == "/health":
                try:
                    urllib.request.urlopen("http://127.0.0.1:8888/healthz", timeout=1).close()
                    searx = True
                except Exception:
                    searx = False
                return self._send(200, {"ok": True, "searxng": searx})
            if u.path == "/search":
                query = (q.get("q") or [""])[0].strip()
                if not query:
                    return self._send(400, {"error": "missing q"})
                n = max(1, min(10, int((q.get("n") or ["6"])[0])))
                return self._send(200, {"query": query, "results": search(query, n)})
            if u.path.startswith("/outputs/"):
                return self._send_file(safe_output(u.path[len("/outputs/"):]))
            if u.path == "/docs/get":
                return self._send(200, doc_get((urllib.parse.parse_qs(u.query).get("id") or [""])[0]))
            if u.path == "/cloud/status":
                return self._send(200, cloud_status())
            if u.path == "/gen/status":
                return self._send(200, gen_status())
            if u.path == "/gen/jobs":
                return self._send(200, {"jobs": [_public(_jobs[j]) for j in reversed(_job_order) if j in _jobs]})
            if u.path == "/gen/job":
                j = _jobs.get((q.get("id") or [""])[0])
                return self._send(200 if j else 404, {"job": _public(j)} if j else {"error": "job not found"})
            if u.path == "/gen/outputs":
                files = sorted(OUT_DIR.glob("*/*.json"), key=lambda f: f.stat().st_mtime, reverse=True)[:60]
                items = []
                for f in files:
                    media = next((f.with_suffix(x) for x in (".png", ".webm") if f.with_suffix(x).exists()), None)
                    if media:
                        try:
                            meta = json.loads(f.read_text("utf-8"))
                        except ValueError:
                            meta = {}
                        items.append({**meta, "url": "/outputs/" + media.relative_to(OUT_DIR).as_posix(), "time": int(media.stat().st_mtime)})
                return self._send(200, {"items": items, "folder": str(OUT_DIR)})
            if u.path == "/connectors":
                return self._send(200, connectors_public())
            if u.path == "/mcp":
                return self._send(200, {"servers": mcp_list(start=True)})
            if u.path == "/memory":
                with _mem_lock:
                    return self._send(200, {"items": _mem_load()})
            if u.path == "/skills":
                return self._send(200, {"skills": scan_skills()})
            if u.path == "/skill":
                return self._send(200, read_skill((q.get("id") or [""])[0]))
            if u.path == "/fetch":
                return self._send(200, fetch((q.get("url") or [""])[0].strip()))
            self._send(404, {"error": "not found"})
        except Exception as e:  # report the problem to the model instead of crashing
            self._send(200, {"error": f"{type(e).__name__}: {e}"})

    def _send_audio(self, audio: bytes):
        self.send_response(200)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)

    def _send_file(self, path):
        if not path:
            return self._send(404, {"error": "not found"})
        ctype = {".png": "image/png", ".webm": "video/webm", ".mp4": "video/mp4", ".webp": "image/webp",
                 ".jpg": "image/jpeg", ".json": "application/json"}[path.suffix.lower()]
        body = path.read_bytes()
        self.send_response(200)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=86400")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        # only the chat page may change files (blocks other websites posting here)
        if self.headers.get("Origin", "") not in ALLOWED_ORIGINS:
            return self._send(403, {"error": "forbidden"})
        try:
            u = urllib.parse.urlparse(self.path)
            if u.path == "/docs/convert":
                n = int(self.headers.get("Content-Length", "0"))
                data = json.loads(self.rfile.read(n) or b"{}")
                to = str(data.get("to", ""))
                body = doc_convert(str(data.get("from", "")), to, str(data.get("content", "")))
                ctype = {"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf": "application/pdf",
                         "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}.get(to, "application/octet-stream")
                self.send_response(200)
                if self.headers.get("Origin", "") in ALLOWED_ORIGINS:
                    self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
                self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body))); self.end_headers()
                self.wfile.write(body); return
            if u.path == "/docs/extract":
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= MAX_DOC_BYTES:
                    return self._send(400, {"error": "file missing or too large (40 MB max)"})
                q = urllib.parse.parse_qs(u.query)
                return self._send(200, doc_extract((q.get("name") or ["document"])[0], self.rfile.read(n)))
            if u.path == "/transcribe":
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= MAX_AUDIO_BYTES:
                    return self._send(400, {"error": "recording missing or too large"})
                q = urllib.parse.parse_qs(u.query)
                return self._send(200, transcribe(self.rfile.read(n), (q.get("lang") or ["auto"])[0],
                                                  (q.get("quality") or ["fast"])[0],
                                                  live=(q.get("live") or ["0"])[0] == "1",
                                                  prompt=(q.get("prompt") or [""])[0]))
            if u.path == "/gen/start":
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= MAX_GEN_BODY:
                    return self._send(400, {"error": "request missing or too large"})
                return self._send(200, gen_start(json.loads(self.rfile.read(n))))
            n = min(int(self.headers.get("Content-Length", "0")), 20_000)
            data = json.loads(self.rfile.read(n) or b"{}")
            if u.path == "/browser":
                return self._send(200, browser_op(data))
            gm = {"/gmail/search": gmail_search, "/gmail/read": gmail_read, "/gmail/draft": gmail_draft,
                  "/gmail/send": gmail_send, "/connectors/gmail": gmail_connect}
            if u.path in gm:
                return self._send(200, gm[u.path](data))
            if u.path == "/connectors/gmail/remove":
                return self._send(200, gmail_remove())
            mc = {"/mcp/add": mcp_add, "/mcp/update": mcp_update, "/mcp/remove": mcp_remove, "/mcp/call": mcp_call}
            if u.path in mc:
                return self._send(200, mc[u.path](data))
            if u.path == "/cloud/start":
                return self._send(200, cloud_start())
            if u.path == "/cloud/stop":
                return self._send(200, cloud_stop())
            if u.path == "/cloud/touch":
                _cloud.update(used=time.time(), wanted=True)
                return self._send(200, {"ok": True})
            if u.path == "/gen/cancel":
                return self._send(200, gen_cancel(str(data.get("id", ""))))
            if u.path == "/speak":
                return self._send_audio(speak(data))
            if u.path.startswith("/memory/"):
                return self._send(200, memory_op(u.path.split("/")[2], data))
            if u.path == "/skills/import":
                return self._send(200, import_skills(str(data.get("url", ""))))
            if u.path == "/skills/delete":
                return self._send(200, delete_skill(str(data.get("id", ""))))
            self._send(404, {"error": "not found"})
        except Exception as e:
            self._send(200, {"error": f"{type(e).__name__}: {e}"})

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    print(f"tools helper on http://{HOST}:{PORT}")
    import signal
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(SystemExit))   # run cleanup on llm stop
    threading.Thread(target=_whisper_reaper, daemon=True).start()
    threading.Thread(target=_cloud_watch, daemon=True).start()
    threading.Thread(target=_gen_worker, daemon=True).start()
    try:
        ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    finally:
        for w in _whisper.values():
            w["proc"].terminate()
        if _tts.get("proc"):
            _tts["proc"].terminate()
        if _browser.get("proc"):
            _browser["proc"].terminate()
        for srv in _mcp.values():
            srv.stop()
        for j in _jobs.values():
            if j.get("_proc"):
                j["_proc"].terminate()
