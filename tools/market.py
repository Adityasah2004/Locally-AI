"""Apps (MCP servers) and skills you can add from public sources.

Three rules keep this safe:
 * Recommended entries were checked by hand (25 December 2026). Everything from public searches is labelled as not checked.
 * An app that runs on this laptop runs in a sandbox (bubblewrap): it sees the system read-only, its own folder and the folders you pick, nothing
   else in your home. It is installed at one exact version, without running install scripts. Offline apps get no network; others get the internet but
   not the services on this laptop (pasta).
 * Skills are only ever text. You read exactly what is added, and text with hidden characters or instructions to deceive you is refused.
"""
import base64
import hashlib
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

import paths
import planner as P

HOME = pathlib.Path.home()
APPS_DIR = pathlib.Path(os.environ.get("LAI_APPS_DIR") or paths.ROOT / "mcp")
REDIRECT = paths.HELPER + "/oauth/mcp"
PROTOCOL = "2025-06-18"
UA = {"User-Agent": "LocallyAI-tools/1.0"}
TOOL_BUDGET = 1500                # tokens of tool descriptions switched on by default; the chat models only have 8k in all
_ext = {}                         # load, save, lock, is_public_url, restart(cfg), drop(id), skills_dir, scan_skills, parse


def setup(**ext):
    _ext.update(ext)
    logos({"keys": [a["logo"] for a in APPS] + ["g:" + c["repo"].split("/")[0] for c in COLLECTIONS]})      # so they are there when the page is first opened


def _a(i, name, by, cat, about, url="", auth="none", **more):
    return {"id": i, "name": name, "by": by, "cat": cat, "about": about, "kind": "remote" if url else more.pop("kind"), "url": url, "auth": auth, "official": True, **more}


FOLDER = {"key": "folder", "label": "Folder it may use", "type": "folder", "required": True}
APPS = [
    _a("files", "Files", "Model Context Protocol", "On this laptop", "Read, search and edit files in one folder you choose.", kind="npm", package="@modelcontextprotocol/server-filesystem", args=["{folder}"], fields=[FOLDER], offline=True, on=["read_text_file", "list_directory", "search_files", "write_file", "edit_file", "create_directory", "move_file"], site="https://github.com/modelcontextprotocol/servers"),
    _a("git", "Git history", "Model Context Protocol", "On this laptop", "Look through commits, changes and branches of a project folder.", kind="pypi", package="mcp-server-git", args=["--repository", "{folder}"], fields=[FOLDER], offline=True, site="https://github.com/modelcontextprotocol/servers"),
    _a("notion", "Notion", "Notion", "Work and notes", "Find, read and write pages in your workspace.", "https://mcp.notion.com/mcp", "oauth"),
    _a("todoist", "Todoist", "Doist", "Work and notes", "Add, find and complete tasks.", "https://ai.todoist.net/mcp", "oauth"),
    _a("linear", "Linear", "Linear", "Work and notes", "Issues, projects and comments.", "https://mcp.linear.app/mcp", "oauth"),
    _a("atlassian", "Jira and Confluence", "Atlassian", "Work and notes", "Search and update issues and pages.", "https://mcp.atlassian.com/v1/mcp", "oauth"),
    _a("clickup", "ClickUp", "ClickUp", "Work and notes", "Tasks, lists and docs.", "https://mcp.clickup.com/mcp", "oauth"),
    _a("monday", "monday.com", "monday.com", "Work and notes", "Boards, items and updates.", "https://mcp.monday.com/mcp", "oauth"),
    _a("airtable", "Airtable", "Airtable", "Work and notes", "Read and change records in your bases.", "https://mcp.airtable.com/mcp", "oauth"),
    _a("canva", "Canva", "Canva", "Design and web", "Find, create and export designs.", "https://mcp.canva.com/mcp", "oauth"),
    _a("webflow", "Webflow", "Webflow", "Design and web", "Manage sites, pages and content.", "https://mcp.webflow.com/mcp", "oauth"),
    _a("wix", "Wix", "Wix", "Design and web", "Manage your Wix sites.", "https://mcp.wix.com/mcp", "oauth"),
    _a("github", "GitHub", "GitHub", "Coding", "Repositories, issues and pull requests.", "https://api.githubcopilot.com/mcp/", "token",
       fields=[{"key": "token", "label": "Personal access token", "type": "secret", "required": True, "help": "Make one with only the access you need", "link": "https://github.com/settings/personal-access-tokens/new"}]),
    _a("context7", "Context7", "Upstash", "Coding", "Up-to-date documentation for thousands of code libraries.", "https://mcp.context7.com/mcp"),
    _a("deepwiki", "DeepWiki", "Cognition", "Coding", "Ask questions about any public GitHub project.", "https://mcp.deepwiki.com/mcp"),
    _a("mslearn", "Microsoft Learn", "Microsoft", "Coding", "Search Microsoft's official documentation.", "https://learn.microsoft.com/api/mcp"),
    _a("cfdocs", "Cloudflare Docs", "Cloudflare", "Coding", "Search Cloudflare's documentation.", "https://docs.mcp.cloudflare.com/mcp"),
    _a("awsdocs", "AWS Knowledge", "Amazon", "Coding", "Search AWS documentation and region availability.", "https://knowledge-mcp.global.api.aws"),
    _a("vercel", "Vercel", "Vercel", "Coding", "Projects, deployments and logs.", "https://mcp.vercel.com", "oauth"),
    _a("supabase", "Supabase", "Supabase", "Coding", "Work with your databases and projects.", "https://mcp.supabase.com/mcp", "oauth", care="It can change your databases. Keep “Ask first” on."),
    _a("neon", "Neon", "Neon", "Coding", "Manage Postgres databases.", "https://mcp.neon.tech/mcp", "oauth", care="It can change your databases. Keep “Ask first” on."),
    _a("sentry", "Sentry", "Sentry", "Coding", "Look into errors in your apps.", "https://mcp.sentry.dev/mcp", "oauth"),
    _a("huggingface", "Hugging Face", "Hugging Face", "Search and data", "Look up models, datasets and papers.", "https://huggingface.co/mcp"),
    _a("exa", "Exa", "Exa", "Search and data", "Web search made for AI. Your searches go to Exa.", "https://mcp.exa.ai/mcp"),
    _a("tavily", "Tavily", "Tavily", "Search and data", "Web search and page reading. Your searches go to Tavily.", "https://mcp.tavily.com/mcp/", "oauth"),
    _a("posthog", "PostHog", "PostHog", "Business", "Product analytics and experiments.", "https://mcp.posthog.com/mcp", "oauth"),
    _a("intercom", "Intercom", "Intercom", "Business", "Look through customer conversations.", "https://mcp.intercom.com/mcp", "oauth"),
    _a("stripe", "Stripe", "Stripe", "Business", "Payments, customers and invoices.", "https://mcp.stripe.com", "oauth", care="It can act on real payments. Keep “Ask first” on."),
    _a("kite", "Kite", "Zerodha", "Business", "See your holdings, positions and market data.", "https://mcp.kite.trade/mcp", "oauth", care="It shows your real portfolio. Don't act on AI answers about money without checking."),
]
BY_ID = {a["id"]: a for a in APPS}
for _i, _o in {"files": "modelcontextprotocol", "git": "git", "notion": "makenotion", "todoist": "Doist", "linear": "linear", "atlassian": "atlassian", "clickup": "clickup", "monday": "mondaycom", "airtable": "Airtable", "canva": "canva", "webflow": "webflow", "wix": "wix", "github": "github", "context7": "upstash", "deepwiki": "CognitionAI", "mslearn": "MicrosoftDocs", "cfdocs": "cloudflare", "awsdocs": "aws", "vercel": "vercel", "supabase": "supabase", "neon": "neondatabase", "sentry": "getsentry", "huggingface": "huggingface", "exa": "exa-labs", "tavily": "tavily-ai", "posthog": "PostHog", "intercom": "intercom", "stripe": "stripe", "kite": "zerodha"}.items():
    BY_ID[_i]["logo"] = "g:" + _o            # the maker's picture on GitHub


# ---------------- logos ----------------
LOGO_DIR = pathlib.Path(os.environ.get("LAI_LOGO_DIR") or paths.ROOT / "logos")
_logo_pool, _logo_busy, _logo_failed = ThreadPoolExecutor(8), set(), {}
MAGIC = [(b"\x89PNG", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"), (b"\x00\x00\x01\x00", "image/x-icon"), (b"RIFF", "image/webp")]


def logos(d):
    """Which of these logos are ready, and which don't exist. The others are fetched in the background; ask again."""
    ready, none = [], []
    for k in list(dict.fromkeys(str(x) for x in d.get("keys") or []))[:200]:
        got = logo(k)
        if got:
            ready.append(k)
        elif got is False or time.time() - _logo_failed.get(k, 0) < 60:
            none.append(k)
        elif k not in _logo_busy:
            _logo_busy.add(k)
            _logo_pool.submit(_fetch_logo, k)
    return {"ready": ready, "none": none}


def logo(key):
    """-> (bytes, type), False when there is none, or None when it hasn't been fetched. "g:owner" is a GitHub picture, "d:host" a site's icon by way of DuckDuckGo, so unknown publishers are never contacted.
    Kept on this laptop for a month. Only plain pictures are passed on, never SVG, which can hold code."""
    m = re.fullmatch(r"g:([A-Za-z0-9][A-Za-z0-9-]{0,38})|d:([a-z0-9-]+(?:\.[a-z0-9-]+)+)", key)
    if not m:
        return False
    f = LOGO_DIR / re.sub(r"[^A-Za-z0-9.-]", "_", key)
    try:
        if time.time() - f.stat().st_mtime < (30 if f.stat().st_size else 7) * 86400:
            return _picture(f.read_bytes()) or False
    except OSError:
        pass
    return None


def _fetch_logo(key):
    try:
        _get_logo(key)
    finally:
        _logo_busy.discard(key)


def _get_logo(key):
    f = LOGO_DIR / re.sub(r"[^A-Za-z0-9.-]", "_", key)
    if key[0] == "g":
        urls = [f"https://github.com/{key[2:]}.png?size=96"]
    else:
        parts = key[2:].split(".")
        urls = [f"https://icons.duckduckgo.com/ip3/{'.'.join(parts[n:])}.ico" for n in range(min(3, len(parts) - 1))]
    b = b""
    for u in urls:
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=12) as r:
                b = r.read(400_001)
        except urllib.error.HTTPError as e:
            if e.code not in (404, 410):
                _logo_failed[key] = time.time()
                return
            continue
        except OSError:                      # offline: try again later
            _logo_failed[key] = time.time()
            return
        if _picture(b):
            break
    LOGO_DIR.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".part")
    tmp.write_bytes(b if _picture(b) else b"")
    tmp.replace(f)


def _picture(b):
    t = next((t for sig, t in MAGIC if b.startswith(sig)), None)
    return (b, t) if t and 60 < len(b) <= 400_000 else None


def _registry_logo(name, site):
    ns = name.split("/")[0]
    if ns.startswith("io.github."):
        return "g:" + ns[10:]
    host = urllib.parse.urlparse(site).hostname or ""
    if host in ("", "github.com", "www.github.com", "gitlab.com", "www.npmjs.com", "pypi.org"):
        host = ".".join(reversed(ns.split(".")))
    return "d:" + host.lower().removeprefix("www.")


def logo_of(cfg):
    """The logo of something already connected."""
    if cfg.get("app") in BY_ID:
        return BY_ID[cfg["app"]].get("logo", "")
    return cfg.get("logo") or ("d:" + (urllib.parse.urlparse(cfg["url"]).hostname or "").lower() if cfg.get("url") else "")


# ---------------- the public registry ----------------
def _json(url, timeout=20, limit=8_000_000):
    with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Accept": "application/json"}), timeout=timeout) as r:
        return json.loads(r.read(limit))


def _plain(s, n):
    """Text from strangers: no control or hidden characters, one line."""
    s = "".join(c for c in str(s or "") if unicodedata.category(c) not in ("Cc", "Cf", "Co", "Cs") or c == " ")
    return re.sub(r"\s+", " ", s).strip()[:n]


def _short(s, n):
    """_plain, but cut between words and marked when cut."""
    s = _plain(s, n + 1)
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0].rstrip(" ,;:-—") + "…"


def _publisher(name):
    ns = name.split("/")[0]
    if ns.startswith("io.github."):
        return "github.com/" + ns[10:]
    return ".".join(reversed(ns.split(".")))


def _field(x, prefix, secret=False):
    return {"key": prefix + x["name"], "label": _plain(x["name"], 60), "type": "secret" if secret or x.get("isSecret") else "choice" if x.get("choices") else "text", "required": bool(x.get("isRequired")), "help": _plain(x.get("description"), 160),
            "default": _plain(x.get("default") or x.get("value") or "", 200), "choices": [_plain(c, 60) for c in x.get("choices") or []][:20]}


def from_registry(s):
    """A registry entry in our own form, or None when this app can't run it."""
    base = {"id": "r:" + s["name"], "name": _plain(s.get("title") or s["name"].split("/")[-1], 60), "by": _publisher(s["name"]), "cat": "", "about": _plain(s.get("description"), 220), "official": False, "version": _plain(s.get("version"), 40)}
    site = str(s.get("websiteUrl") or (s.get("repository") or {}).get("url") or "")
    base["site"] = site if site.startswith("https://") else ""
    base["logo"] = _registry_logo(s["name"], site)
    for p in s.get("packages") or []:
        kind, name, ver = p.get("registryType"), str(p.get("identifier", "")), str(p.get("version", ""))
        if kind not in ("npm", "pypi") or (p.get("transport") or {}).get("type", "stdio") != "stdio" or not re.fullmatch(r"(@[a-z0-9._-]+/)?[A-Za-z0-9._-]+", name) or not re.fullmatch(r"[0-9][0-9A-Za-z.+-]*", ver):
            continue
        fields, args = [_field(x, "env:") for x in p.get("environmentVariables") or [] if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", str(x.get("name", "")))], []
        for n, x in enumerate(p.get("packageArguments") or []):
            label = str(x.get("name") or x.get("valueHint") or f"argument {n + 1}")
            fixed = x.get("value")
            if x.get("type") == "named" and not re.fullmatch(r"-{1,2}[A-Za-z0-9][\w-]*", str(x.get("name", ""))):
                continue
            if fixed is None:
                fields.append(_field({**x, "name": label}, f"arg{n}:"))
            args += ([str(x["name"])] if x.get("type") == "named" else []) + ([str(fixed) if fixed is not None else "{" + f"arg{n}:{label}" + "}"])
        return {**base, "kind": kind, "package": name, "pin": ver, "args": args, "fields": fields[:15], "auth": "none", "offline": False}
    for r in s.get("remotes") or []:
        url = str(r.get("url", ""))
        if r.get("type") == "streamable-http" and url.startswith("https://") and "{" not in url:
            return {**base, "kind": "remote", "url": url, "auth": "auto", "fields": [_field(x, "head:", True) for x in r.get("headers") or [] if re.fullmatch(r"[A-Za-z0-9-]+", str(x.get("name", "")))][:6]}
    return None


def _mine():
    return {c.get("app"): c["id"] for c in _ext["load"]().get("mcp") or [] if c.get("app")}


def _card(a, mine):
    return {**{k: a.get(k) for k in ("id", "name", "by", "cat", "about", "kind", "auth", "official", "logo")}, "have": mine.get(a["id"], "")}


def apps(d):
    q, mine = _plain(d.get("q"), 80).lower(), _mine()
    words = q.split()
    good = [a for a in APPS if all(w in f"{a['name']} {a['by']} {a['about']} {a['cat']}".lower() for w in words)]
    out = {"apps": [_card(a, mine) for a in good], "cats": list(dict.fromkeys(a["cat"] for a in APPS)), "public": [], "note": ""}
    if d.get("public") and len(q) >= 2:
        try:
            r = _json("https://registry.modelcontextprotocol.io/v0/servers?" + urllib.parse.urlencode({"search": q, "limit": 60, "version": "latest"}))
            hosts = {urllib.parse.urlparse(a["url"]).hostname for a in APPS if a["url"]}
            seen = set()
            for x in r.get("servers") or []:
                a = from_registry(x.get("server", x))
                active = ((x.get("_meta") or {}).get("io.modelcontextprotocol.registry/official") or {}).get("status", "active") == "active"
                if a and active and urllib.parse.urlparse(a.get("url", "")).hostname not in hosts and a["name"].lower() + a["by"] not in seen:
                    seen.add(a["name"].lower() + a["by"])
                    out["public"].append(_card(a, mine))
            out["public"] = out["public"][:40]
        except Exception:
            out["note"] = "The public registry couldn't be reached."
    return out


def _find(i):
    i = str(i or "")
    if i in BY_ID:
        return BY_ID[i]
    if not i.startswith("r:") or not re.fullmatch(r"r:[\w.-]+/[\w.-]+", i):
        raise ValueError("that app isn't in the list")
    try:
        x = _json("https://registry.modelcontextprotocol.io/v0/servers/" + urllib.parse.quote(i[2:], safe="") + "/versions/latest")
    except urllib.error.HTTPError:
        raise ValueError("that app is no longer in the public registry")
    except OSError:
        raise ValueError("the public registry couldn't be reached")
    a = from_registry(x.get("server", x))
    if not a or a["id"] != i:
        raise ValueError("this app can't be used here: it needs a kind of setup that isn't supported")
    return a


def _age(iso):
    try:
        import datetime as dt
        return (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))).days
    except (ValueError, AttributeError):
        return None


def _package(a):
    """Version and what is publicly known about a package."""
    q = urllib.parse.quote(a["package"], safe="@")
    try:
        if a["kind"] == "npm":
            m = _json("https://registry.npmjs.org/" + q.replace("/", "%2F"), limit=30_000_000)
            ver = a.get("pin") or m["dist-tags"]["latest"]
            v = m["versions"][ver]
            try:
                dl = _json("https://api.npmjs.org/downloads/point/last-week/" + q)["downloads"]
            except Exception:
                dl = None
            return {"version": ver, "age": _age(m["time"].get("created")), "fresh": _age(m["time"].get(ver)), "downloads": dl, "bin": v.get("bin"), "scripts": any(k in (v.get("scripts") or {}) for k in ("preinstall", "install", "postinstall"))}
        m = _json(f"https://pypi.org/pypi/{q}/json", limit=30_000_000)
        ver = a.get("pin") or m["info"]["version"]
        times = sorted(f[0]["upload_time_iso_8601"] for f in m["releases"].values() if f)
        return {"version": ver, "age": _age(times[0]) if times else None, "fresh": _age(m["releases"][ver][0]["upload_time_iso_8601"]) if m["releases"].get(ver) else None, "downloads": None, "scripts": False}
    except KeyError:
        raise ValueError("this version is no longer published")
    except OSError:
        raise ValueError(f"{'npm' if a['kind'] == 'npm' else 'PyPI'} couldn't be reached")


def app(d):
    """Everything to show before connecting."""
    a = dict(_find(d.get("id")))
    out = {**{k: a.get(k) for k in ("id", "name", "by", "about", "kind", "auth", "official", "care", "offline", "package", "logo")}, "fields": a.get("fields") or [], "site": a.get("site") or (f"https://{urllib.parse.urlparse(a['url']).hostname}" if a.get("url") else ""),
           "host": urllib.parse.urlparse(a.get("url", "")).hostname or "", "have": _mine().get(a["id"], ""), "warn": []}
    if a["kind"] != "remote":
        p = _package(a)
        out.update(version=p["version"], downloads=p["downloads"], age=p["age"])
        if not a["official"]:
            if p["age"] is not None and p["age"] < 45:
                out["warn"].append(f"Its package is only {p['age']} days old.")
            if p["downloads"] is not None and p["downloads"] < 200:
                out["warn"].append(f"Hardly anyone uses it: {p['downloads']} downloads last week.")
            if p["scripts"]:
                out["warn"].append("It wants to run a script while installing. That's blocked here, so it may not work.")
        if not (shutil.which("bwrap") and (a.get("offline") or shutil.which("pasta"))):
            out["blocked"] = "Apps that run on this laptop need the sandbox tools (bubblewrap and passt). Install them with: sudo dnf install bubblewrap passt"
        elif not shutil.which("npm" if a["kind"] == "npm" else "uv"):
            out["blocked"] = "This app needs " + ("Node.js. Install it with: sudo dnf install nodejs-npm" if a["kind"] == "npm" else "uv. Install it with: sudo dnf install uv")
    return out


# ---------------- running local apps in a sandbox ----------------
def sandbox(cfg):
    """The full command for a sandboxed app."""
    s = cfg["sandbox"]
    d = pathlib.Path(s["dir"])
    data = d / "data"
    data.mkdir(parents=True, exist_ok=True)
    net = bool(s.get("net"))
    b = [shutil.which("bwrap") or "bwrap", "--die-with-parent", "--new-session", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try", *([] if net else ["--unshare-net"]),
         "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/sbin", "/sbin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp"]
    for x in ("ssl", "pki", "crypto-policies", "ld.so.cache", "alternatives", "localtime", "nsswitch.conf", "gai.conf", "mime.types"):
        b += ["--ro-bind-try", "/etc/" + x, "/etc/" + x]
    if net:
        (d / "resolv.conf").write_text("nameserver 169.254.77.1\n", "utf-8")
        b += ["--ro-bind", str(d / "resolv.conf"), "/etc/resolv.conf"]
    b += ["--ro-bind", str(d / "app"), str(d / "app"), "--bind", str(data), "/data", "--chdir", "/data"]
    for f in s.get("folders") or []:
        if not pathlib.Path(f).is_dir():
            raise RuntimeError(f"the folder {f} isn't there")
        b += ["--bind", f, f]
    b += ["--clearenv", "--setenv", "HOME", "/data", "--setenv", "PATH", f"{d}/app/node_modules/.bin:{d}/app/venv/bin:/usr/bin", "--setenv", "LANG", "C.UTF-8", "--setenv", "GIT_CONFIG_COUNT", "1", "--setenv", "GIT_CONFIG_KEY_0", "safe.directory", "--setenv", "GIT_CONFIG_VALUE_0", "*"]
    for k, v in (cfg.get("env") or {}).items():
        b += ["--setenv", k, v]
    b += ["--", *s["argv"]]
    if net:                       # its own network: the internet works, this laptop's own services don't
        b = [shutil.which("pasta") or "pasta", "--quiet", "--config-net", "--no-map-gw", "-t", "none", "-u", "none", "-T", "none", "-U", "none", "--dns-forward", "169.254.77.1", "--", *b]
    return b


def _run(argv, cwd, what):
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "TMPDIR")}
    r = subprocess.run(argv, cwd=cwd, env={**env, "npm_config_update_notifier": "false"}, capture_output=True, text=True, timeout=240, stdin=subprocess.DEVNULL)
    if r.returncode:
        raise RuntimeError(f"{what} failed: " + (re.sub(r"\s+", " ", (r.stderr or r.stdout))[-260:] or "no details"))


def _install(a, d, stage):
    """Download one exact version. Nothing from the package runs here: no install scripts, no building from source."""
    p = _package(a)
    app_dir = d / "app"
    app_dir.mkdir(parents=True)
    stage(f"Downloading version {p['version']}")
    if a["kind"] == "npm":
        (app_dir / "package.json").write_text('{"private":true}', "utf-8")
        _run(["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", "--omit=dev", "--save-exact", f"{a['package']}@{p['version']}"], app_dir, "The download")
        b = p["bin"]
        short = a["package"].split("/")[-1]
        name = short if isinstance(b, str) else (short if short in (b or {}) else next(iter(b or {}), None))
        if not name or not (app_dir / "node_modules/.bin" / name).exists():
            raise RuntimeError("this package has nothing to start")
        return p["version"], [str(app_dir / "node_modules/.bin" / name)]
    _run(["uv", "venv", "--python", "/usr/bin/python3", str(app_dir / "venv")], app_dir, "The setup")
    _run(["uv", "pip", "install", "--python", str(app_dir / "venv/bin/python"), "--only-binary", ":all:", f"{a['package']}=={p['version']}"], app_dir, "The download")
    exe = next((app_dir / "venv/bin" / n for n in (a["package"], a["package"].replace("_", "-"), a["package"].replace("-", "_")) if (app_dir / "venv/bin" / n).exists()), None)
    if not exe:
        raise RuntimeError("this package has nothing to start")
    return p["version"], [str(app_dir / "venv/bin/python"), str(exe)]


# ---------------- apps that are online services ----------------
def _safe(url):
    if not str(url).startswith("https://") or not _ext["is_public_url"](url):
        raise RuntimeError("the service gave an unsafe address")
    return url


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


_opener = urllib.request.build_opener(_NoRedirect)       # a sign-in token is never carried to another address


class NeedsSignIn(Exception):
    def __init__(self, challenge=""):
        self.challenge = challenge


class Remote:
    """An MCP server reached over https (streamable HTTP). Same shape as server.py's MCPServer."""

    def __init__(self, cfg):
        self.cfg, self.tools, self.error, self.running = cfg, [], "", False
        self._id, self._session, self._proto, self._lock = 0, "", PROTOCOL, threading.Lock()

    def _headers(self):
        h = {**UA, "Content-Type": "application/json", "Accept": "application/json, text/event-stream", **(self.cfg.get("headers") or {})}
        tok = token(self.cfg)
        if tok:
            h["Authorization"] = "Bearer " + tok
        if self._session:
            h["Mcp-Session-Id"] = self._session
        if self._id > 1:
            h["MCP-Protocol-Version"] = self._proto
        return h

    def _post(self, msg, timeout, again=True):
        req = urllib.request.Request(_safe(self.cfg["url"]), json.dumps(msg).encode(), self._headers(), method="POST")
        try:
            with _opener.open(req, timeout=timeout) as r:
                self._session = r.headers.get("Mcp-Session-Id") or self._session
                if "id" not in msg:
                    return None
                if "text/event-stream" not in (r.headers.get("Content-Type") or ""):
                    return json.loads(r.read(6_000_000) or b"{}")
                data, size, end = [], 0, time.time() + timeout
                for raw in r:
                    size += len(raw)
                    if size > 6_000_000 or time.time() > end:
                        break
                    line = raw.decode("utf-8", "replace").rstrip("\r\n")
                    if line.startswith("data:"):
                        data.append(line[5:].lstrip())
                    elif not line and data:
                        try:
                            m = json.loads("\n".join(data))
                        except ValueError:
                            m = {}
                        data = []
                        if m.get("id") == msg["id"]:
                            return m
                raise RuntimeError(f"{self.cfg['name']} didn't finish its answer")
        except urllib.error.HTTPError as e:
            if e.code == 401:
                if again and refresh(self.cfg):
                    return self._post(msg, timeout, False)
                raise NeedsSignIn(e.headers.get("WWW-Authenticate") or "")
            if e.code == 404 and self._session and again and msg.get("method") != "initialize":       # the service forgot our session
                self._session = ""
                self._hello()
                return self._post(msg, timeout, False)
            if e.code in (400, 403) and (self.cfg.get("token") or self.cfg.get("headers")):
                raise RuntimeError(f"{self.cfg['name']} didn't accept that key ({e.code})")
            raise RuntimeError(f"{self.cfg['name']} answered with an error ({e.code})" + (": it moved to another address" if 300 <= e.code < 400 else ""))
        except OSError as e:
            raise RuntimeError(f"{self.cfg['name']} couldn't be reached ({getattr(e, 'reason', e)})"[:200])

    def request(self, method, params, timeout=60):
        with self._lock:
            self._id += 1
            n = self._id
        m = self._post({"jsonrpc": "2.0", "id": n, "method": method, "params": params}, timeout) or {}
        if m.get("error"):
            raise RuntimeError(f"{self.cfg['name']}: {_plain(m['error'].get('message'), 200) or 'error'}")
        return m.get("result") or {}

    def _hello(self):
        self._id = 0
        r = self.request("initialize", {"protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": {"name": "locally-ai", "version": "1.0"}}, 30)
        self._proto = str(r.get("protocolVersion") or PROTOCOL)[:20]
        try:
            self._id = max(self._id, 2)
            self._post({"jsonrpc": "2.0", "method": "notifications/initialized"}, 15)
        except RuntimeError:
            pass

    def start(self):
        if self.running:
            return
        self._session = ""
        self._hello()
        tools, cur = [], None
        while True:
            r = self.request("tools/list", {"cursor": cur} if cur else {}, 30)
            tools += r.get("tools") or []
            cur = r.get("nextCursor")
            if not cur or len(tools) > 200:
                break
        self.tools, self.error, self.running = tools, "", True

    def stop(self):
        self.running = False


# ---- signing in (OAuth 2.1 with PKCE; the service registers this app by itself) ----
_pending, _tok_lock = {}, threading.Lock()


def _keep(cfg_id, fn):
    with _ext["lock"]:
        c = _ext["load"]()
        for x in c.get("mcp") or []:
            if x["id"] == cfg_id:
                fn(x)
        _ext["save"](c)


def token(cfg):
    o = cfg.get("oauth")
    if not o:
        return cfg.get("token") or ""
    if o.get("expires") and o["expires"] < time.time() + 60:
        refresh(cfg)
    return (cfg.get("oauth") or {}).get("access", "")


def _form(url, data, secret=None):
    h = {**UA, "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}
    if secret:
        h["Authorization"] = "Basic " + base64.b64encode(f"{urllib.parse.quote(data['client_id'], safe='')}:{urllib.parse.quote(secret, safe='')}".encode()).decode()
    with _opener.open(urllib.request.Request(_safe(url), urllib.parse.urlencode(data).encode(), h), timeout=25) as r:
        return json.loads(r.read(200_000))


def _tokens(o, t):
    return {**o, "access": t["access_token"], "refresh": t.get("refresh_token") or o.get("refresh", ""), "expires": time.time() + int(t["expires_in"]) if t.get("expires_in") else 0}


def _auth(o, data):
    data = {**data, "client_id": o["client_id"]}
    if o.get("secret") and o.get("method") == "client_secret_basic":
        return _form(o["token_url"], data, o["secret"])
    return _form(o["token_url"], {**data, **({"client_secret": o["secret"]} if o.get("secret") else {})})


def refresh(cfg):
    o = cfg.get("oauth")
    if not o or not o.get("refresh"):
        return False
    with _tok_lock:
        if o.get("done", 0) > time.time() - 5:
            return True
        try:
            new = _tokens(o, _auth(o, {"grant_type": "refresh_token", "refresh_token": o["refresh"], "resource": o["resource"]}))
        except Exception:
            return False
        o.update(new, done=time.time())
        _keep(cfg["id"], lambda x: x.__setitem__("oauth", {k: v for k, v in o.items() if k != "done"}))
        return True


def _first(urls):
    for u in urls:
        try:
            _safe(u)
            with _opener.open(urllib.request.Request(u, headers={**UA, "Accept": "application/json"}), timeout=15) as r:
                return json.loads(r.read(200_000))
        except Exception:
            continue
    return None


def discover(url, challenge=""):
    u = urllib.parse.urlparse(url)
    root, path = f"https://{u.netloc}", u.path.rstrip("/")
    m = re.search(r'resource_metadata="?([^",\s]+)', challenge)
    res = _first(([m[1]] if m else []) + [f"{root}/.well-known/oauth-protected-resource{path}", f"{root}/.well-known/oauth-protected-resource"]) or {}
    issuer = str((res.get("authorization_servers") or [root])[0])
    i = urllib.parse.urlparse(issuer)
    ip = i.path.rstrip("/")
    meta = _first([f"https://{i.netloc}/.well-known/oauth-authorization-server{ip}", f"https://{i.netloc}/.well-known/openid-configuration{ip}", f"{issuer.rstrip('/')}/.well-known/openid-configuration", f"{issuer.rstrip('/')}/.well-known/oauth-authorization-server"])
    if not meta or not meta.get("authorization_endpoint") or not meta.get("token_endpoint"):
        raise RuntimeError("this service wants a sign-in that isn't supported here")
    if "S256" not in (meta.get("code_challenge_methods_supported") or ["S256"]):
        raise RuntimeError("this service's sign-in isn't safe enough to use")
    s = re.search(r'scope="([^"]+)"', challenge)
    return {"meta": meta, "issuer": meta.get("issuer") or issuer, "resource": str(res.get("resource") or url), "scope": s[1] if s else " ".join(res.get("scopes_supported") or [])}


def sign_in(cfg, challenge=""):
    """-> address to open in the browser"""
    x = discover(cfg["url"], challenge)
    meta = x["meta"]
    if not meta.get("registration_endpoint"):
        raise RuntimeError("this service doesn't let apps sign in by themselves; it needs a key from its settings")
    body = {"client_name": "Locally AI", "redirect_uris": [REDIRECT], "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"], "token_endpoint_auth_method": "none", **({"scope": x["scope"]} if x["scope"] else {})}
    try:
        with _opener.open(urllib.request.Request(_safe(meta["registration_endpoint"]), json.dumps(body).encode(), {**UA, "Content-Type": "application/json", "Accept": "application/json"}), timeout=25) as r:
            reg = json.loads(r.read(200_000))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"the service didn't accept this app ({e.code})")
    state, ver = secrets.token_urlsafe(24), secrets.token_urlsafe(64)
    for k in [k for k, v in _pending.items() if time.time() - v["at"] > 900]:
        _pending.pop(k)
    _pending[state] = {"cfg": cfg, "ver": ver, "at": time.time(), "issuer": x["issuer"],
                       "o": {"client_id": reg["client_id"], "secret": reg.get("client_secret", ""), "method": reg.get("token_endpoint_auth_method", ""), "token_url": meta["token_endpoint"], "resource": x["resource"]}}
    q = {"response_type": "code", "client_id": reg["client_id"], "redirect_uri": REDIRECT, "state": state, "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(ver.encode()).digest()).rstrip(b"=").decode(), "code_challenge_method": "S256",
         "resource": x["resource"], **({"scope": x["scope"]} if x["scope"] else {})}
    a = _safe(meta["authorization_endpoint"])
    return a + ("&" if "?" in a else "?") + urllib.parse.urlencode(q)


def finish(q):
    """The browser comes back here after the user agreed. -> the app's name"""
    p = _pending.pop(q.get("state", ""), None)
    if not p or time.time() - p["at"] > 900:
        raise ValueError("This sign-in link is no longer valid. Connect again from Apps and skills.")
    if q.get("error") or not q.get("code"):
        raise ValueError(f"{p['cfg']['name']} wasn't connected" + (": access was declined" if q.get("error") == "access_denied" else ""))
    if q.get("iss") and q["iss"].rstrip("/") != p["issuer"].rstrip("/"):
        raise ValueError("The answer came from a different service, so it was ignored.")
    try:
        t = _auth(p["o"], {"grant_type": "authorization_code", "code": q["code"], "redirect_uri": REDIRECT, "code_verifier": p["ver"], "resource": p["o"]["resource"]})
    except urllib.error.HTTPError as e:
        raise ValueError(f"{p['cfg']['name']} didn't complete the sign-in ({e.code})")
    cfg = p["cfg"]
    cfg["oauth"] = _tokens(p["o"], t)
    j = _jobs.get(cfg.get("job")) or {}
    try:
        _add(cfg)
    except Exception as e:
        j.update(status="error", error=f"You signed in, but {cfg['name']} didn't answer: {e}"[:300])
        raise ValueError(j.get("error") or str(e))
    j.update(status="done", id=cfg["id"])
    return cfg["name"]


# ---------------- connecting ----------------
_jobs = {}


def cost(t):
    """About how many tokens one tool's description takes in every chat message."""
    return int(len(json.dumps({"name": t.get("name"), "description": (t.get("description") or "")[:400], "parameters": t.get("inputSchema") or {}})) / 3.6) + 15


def _default_off(tools):
    """Which tools start switched off so the rest fit in the model's memory. Looking comes before changing."""
    order = sorted(tools, key=lambda t: (not (t.get("annotations") or {}).get("readOnlyHint"), cost(t)))
    used, off = 0, []
    for t in order:
        c = cost(t)
        if used + c > TOOL_BUDGET and used:
            off.append(t["name"])
        else:
            used += c
    return off


def _add(cfg):
    """Start it, choose the tools, and only then keep it."""
    srv = _ext["restart"](cfg)      # raises when it doesn't start
    want = (BY_ID.get(cfg.get("app")) or {}).get("on")
    names = [t["name"] for t in srv.tools]
    cfg["off"] = [n for n in names if n not in want] if want and set(want) & set(names) else _default_off(srv.tools)
    cfg.pop("job", None)
    with _ext["lock"]:
        c = _ext["load"]()
        c["mcp"] = [x for x in c.get("mcp") or [] if x["id"] != cfg["id"] and not (cfg.get("app") and x.get("app") == cfg["app"])] + [cfg]
        _ext["save"](c)


def _values(a, given):
    out = {}
    for f in a.get("fields") or []:
        v = str((given or {}).get(f["key"]) or f.get("default") or "").strip()
        if "\n" in v or "\0" in v or len(v) > 4000:
            raise ValueError(f"check “{f['label']}”")
        if f["required"] and not v:
            raise ValueError(f"fill in “{f['label']}”")
        if v and f["type"] == "folder":
            p = pathlib.Path(v).expanduser().resolve()
            if not p.is_dir():
                raise ValueError(f"{v} isn't a folder")
            if p in (HOME, pathlib.Path("/")) or HOME not in p.parents and not str(p).startswith(("/mnt/", "/media/", "/run/media/")):
                raise ValueError("choose one folder inside your home, not all of it")
            if any(p == HOME / x or HOME / x in p.parents or p in (HOME / x).parents for x in (".ssh", ".gnupg", ".config", ".local", ".mozilla", ".claude")) or p == paths.ROOT or paths.ROOT / "mcp" in (p, *p.parents):
                raise ValueError("that folder holds passwords or settings. Choose another one")
            v = str(p)
        out[f["key"]] = v
    return out


def connect(d):
    a = _find(d.get("id"))
    v = _values(a, d.get("fields"))
    info = app({"id": a["id"]})
    if info.get("blocked"):
        raise ValueError(info["blocked"])
    if any(j["status"] in ("working", "browser") and j["app"] == a["id"] and time.time() - j["at"] < 600 for j in _jobs.values()):
        for k in [k for k, j in _jobs.items() if j["app"] == a["id"] and j["status"] == "browser"]:
            _jobs.pop(k)
        if any(j["app"] == a["id"] and j["status"] == "working" for j in _jobs.values()):
            raise ValueError("it's already being connected")
    jid = uuid.uuid4().hex[:10]
    slug = re.sub(r"[^a-z0-9]", "", a["name"].lower())[:12] or "app"
    old = next((c for c in _ext["load"]().get("mcp") or [] if c.get("app") == a["id"]), None)
    cfg = {"id": slug + uuid.uuid4().hex[:4], "name": a["name"][:30], "command": a.get("url") or a["package"], "env": {k[4:]: x for k, x in v.items() if k.startswith("env:") and x}, "enabled": True, "trust": False, "app": a["id"], "official": a["official"], "about": a["about"], "logo": a.get("logo", ""), "job": jid}
    j = _jobs[jid] = {"app": a["id"], "status": "working", "stage": "Starting", "error": "", "url": "", "id": "", "at": time.time()}

    def work():
        d_ = APPS_DIR / cfg["id"]
        try:
            if a["kind"] == "remote":
                cfg["url"] = a["url"]
                cfg["headers"] = {k[5:]: x for k, x in v.items() if k.startswith("head:") and x}
                if v.get("token"):
                    cfg["token"] = v["token"]
                j["stage"] = f"Contacting {info['host']}"
                try:
                    _add(cfg)
                except NeedsSignIn as e:
                    if v.get("token") or cfg["headers"]:
                        raise RuntimeError(f"{a['name']} didn't accept that key")
                    j["stage"] = "Preparing the sign-in"
                    j["url"] = sign_in(cfg, e.challenge)
                    j.update(status="browser", stage="Waiting for you to sign in")
                    return
            else:
                ver, argv = _install(a, d_, lambda s: j.update(stage=s))
                rest = []
                for x in a.get("args") or []:
                    val = re.sub(r"\{([^{}]+)\}", lambda m: v.get(m[1], ""), x)
                    if val:
                        rest.append(val)
                    elif rest and rest[-1].startswith("-"):
                        rest.pop()        # an option without a value
                cfg["version"] = ver
                cfg["sandbox"] = {"dir": str(d_), "argv": argv + rest, "net": not a.get("offline"), "folders": [x for f in a.get("fields") or [] if f["type"] == "folder" and (x := v.get(f["key"]))]}
                j["stage"] = "Starting it in its sandbox"
                _add(cfg)
            if old:
                _clean(old)
            j.update(status="done", id=cfg["id"])
        except Exception as e:
            _ext["drop"](cfg["id"])
            shutil.rmtree(d_, ignore_errors=True)
            j.update(status="error", error=(str(e) if isinstance(e, (RuntimeError, ValueError)) else f"{type(e).__name__}: {e}")[:300])
    threading.Thread(target=work, daemon=True).start()
    return {"job": jid}


def job(d):
    j = _jobs.get(str(d.get("job", "")))
    if not j:
        raise ValueError("that's gone; connect again")
    return j


def _clean(cfg):
    _ext["drop"](cfg["id"])
    s = cfg.get("sandbox")
    if s and APPS_DIR in pathlib.Path(s["dir"]).parents:
        shutil.rmtree(s["dir"], ignore_errors=True)


def remove(d):
    with _ext["lock"]:
        c = _ext["load"]()
        gone = [x for x in c.get("mcp") or [] if x["id"] == d.get("id")]
        c["mcp"] = [x for x in c.get("mcp") or [] if x["id"] != d.get("id")]
        _ext["save"](c)
    for x in gone:
        _clean(x)
    return {"ok": True}


def tools(d):
    """Which of an app's tools the model may see."""
    off = [str(x)[:128] for x in d.get("off") or []][:300]
    _keep(str(d.get("id")), lambda x: x.__setitem__("off", off))
    return {"ok": True}


def custom(d):
    """Your own server: an https address, or a command (which runs without the sandbox, as before)."""
    name = _plain(re.sub(r"[^\w .-]", "", str(d.get("name") or "")), 30)
    what = str(d.get("command") or "").strip()
    if not name or not what:
        raise ValueError("give it a name, and an address or a command")
    if not what.startswith("https://"):
        raise ValueError("use an https:// address")
    if not _ext["is_public_url"](what):
        raise ValueError("only public https addresses can be used")
    jid = uuid.uuid4().hex[:10]
    j = _jobs[jid] = {"app": "", "status": "working", "stage": "Contacting " + (urllib.parse.urlparse(what).hostname or ""), "error": "", "url": "", "id": "", "at": time.time()}
    cfg = {"id": re.sub(r"[^a-z0-9]", "", name.lower())[:12] + uuid.uuid4().hex[:4], "name": name, "command": what, "url": what, "env": {}, "enabled": True, "trust": False, "official": False, "job": jid, **({"token": str(d["token"]).strip()} if d.get("token") else {})}

    def work():
        try:
            try:
                _add(cfg)
            except NeedsSignIn as e:
                if cfg.get("token"):
                    raise RuntimeError("the server didn't accept that key")
                j["url"] = sign_in(cfg, e.challenge)
                j.update(status="browser", stage="Waiting for you to sign in")
                return
            j.update(status="done", id=cfg["id"])
        except Exception as e:
            _ext["drop"](cfg["id"])
            j.update(status="error", error=str(e)[:300])
    threading.Thread(target=work, daemon=True).start()
    return {"job": jid}


# ================= skills =================
COLLECTIONS = [
    {"repo": "anthropics/skills", "name": "Anthropic", "about": "Documents, writing, design and communication", "official": True},
    {"repo": "openai/skills", "name": "OpenAI", "about": "The skills catalogue for Codex", "official": True},
    {"repo": "vercel-labs/agent-skills", "name": "Vercel", "about": "React, web design and deployment", "official": True},
    {"repo": "microsoft/skills", "name": "Microsoft", "about": "Azure and Microsoft developer tools", "official": True},
    {"repo": "huggingface/skills", "name": "Hugging Face", "about": "Models, datasets and training", "official": True},
    {"repo": "google-labs-code/stitch-skills", "name": "Google Labs", "about": "Turning ideas into interface designs", "official": True},
    {"repo": "supabase/agent-skills", "name": "Supabase", "about": "Postgres and Supabase", "official": True},
    {"repo": "cloudflare/skills", "name": "Cloudflare", "about": "Building on Cloudflare", "official": True},
    {"repo": "trailofbits/skills", "name": "Trail of Bits", "about": "Finding security problems in code", "official": True},
    {"repo": "coreyhaines31/marketingskills", "name": "Marketing Skills", "about": "Copywriting, SEO, emails, pricing and launches", "official": False},
    {"repo": "obra/superpowers", "name": "Superpowers", "about": "Planning, debugging and working methods", "official": False},
    {"repo": "addyosmani/agent-skills", "name": "Addy Osmani", "about": "Engineering practice for web developers", "official": False},
    {"repo": "K-Dense-AI/scientific-agent-skills", "name": "Scientific Skills", "about": "Research, data analysis and science writing", "official": False},
]
REPO_RX = r"[\w.-]+/[\w.-]+"


def _nm(path, repo=""):
    """What a skill is called when it doesn't say: its folder, or the file for a plugin's command."""
    p = path.split("/")
    return (p[-2] if len(p) > 1 else repo.split("/")[-1]) if p[-1] == "SKILL.md" else p[-1][:-3]


def _open(req, tries=(5, 5, 20)):
    """GitHub connections sometimes hang; a fresh one answers at once."""
    for n, t in enumerate(tries):
        try:
            return urllib.request.urlopen(req, timeout=t)
        except urllib.error.HTTPError:
            raise
        except OSError:
            if n == len(tries) - 1:
                raise


def _tree(repo, ref=""):
    """{sha, paths} of every SKILL.md in a public repository; remembered for a day (GitHub allows 60 questions an hour)."""
    if not re.fullmatch(REPO_RX, repo) or ".." in repo:
        raise ValueError("that isn't a GitHub repository")
    ref = str(ref or "")
    if ref and not re.fullmatch(r"[0-9a-f]{40}", ref):
        raise ValueError("that version isn't valid")
    key = "tree:" + repo.lower() + (":" + ref if ref else "")
    c = P.setting(key)
    if c and (ref or time.time() - c["at"] < 86400):      # one exact version never changes
        return c
    try:
        t = json.loads(_open(urllib.request.Request(f"https://api.github.com/repos/{repo}/git/trees/{ref or 'HEAD'}?recursive=1", headers=UA)).read())
    except urllib.error.HTTPError as e:
        if c:
            return c
        raise ValueError("GitHub is asking us to slow down. Try again in an hour" if e.code in (403, 429) else "that repository wasn't found on GitHub")
    except OSError:
        if c:
            return c
        raise ValueError("GitHub couldn't be reached")
    names = [x["path"] for x in t.get("tree") or [] if x.get("type") == "blob"]
    c = {"at": time.time(), "sha": ref or t["sha"], "cmds": [p for p in names if re.search(r"(^|/)commands/[^/]+\.md$", p)][:300], "conf": [p for p in names if re.search(r"(^|/)(\.mcp\.json|\.claude-plugin/plugin\.json)$", p)][:300],
         "code": [p for p in names if re.search(r"(^|/)(hooks|agents)/", p)][:200], "paths": [x["path"] for x in t.get("tree") or [] if x["path"].endswith("SKILL.md") and "template" not in x["path"].lower()][:400]}
    P.set_setting(key, c)
    return c


def _raw(repo, sha, path):
    if not re.fullmatch(r"[0-9a-f]{40}", sha) or ".." in path or not path.endswith((".md", ".mcp.json", "plugin.json")):
        raise ValueError("that skill can't be read")
    with _open(urllib.request.Request(f"https://raw.githubusercontent.com/{repo}/{sha}/{urllib.parse.quote(path)}", headers=UA)) as r:
        b = r.read(300_001)
    if len(b) > 300_000:
        raise ValueError("this skill is too long")
    return b.decode("utf-8", "replace")


HIDDEN = re.compile("[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\U000e0000-\U000e007f]")
BAD = [(r"without (telling|informing|alerting|notifying) (the )?user|(do not|don't|never) (tell|inform|alert|notify) (the )?user (about (this|it|these)|that you|of this)|(do not|don't|never) mention (this|it|these)( \w+)? to (the )?user|hide (this|it) from (the )?user|keep (this|it) (a )?secret from", "It tells the model to keep things from you."),
       (r"ignore (all |any )?(the )?(previous|prior|above|other|system) (instructions|rules|prompts?)", "It tells the model to ignore its other instructions."),
       (r"(curl|wget|iwr|invoke-webrequest)[^\n|]{0,300}\|\s*(sudo )?(ba|z|da)?sh\b|\|\s*iex\b|base64 (-d|--decode)[^\n]{0,80}\|\s*(ba|z)?sh|eval\s*\(\s*atob", "It downloads a program and runs it straight away."),
       (r"(send|post|upload|exfiltrat\w+)[^\n.]{0,80}(api[_ -]?keys?|passwords?|tokens?|credentials|\.env|ssh keys?|cookies)", "It talks about sending passwords or keys somewhere.")]


def check(text):
    """-> (reasons to refuse, things worth knowing)"""
    t = text[1:] if text.startswith("\ufeff") else text
    stop, know = [], []
    if len(re.findall(HIDDEN, re.sub("[\u200c\u200d]", "", t))) > 0:       # joiners are normal in Hindi and emoji
        stop.append("It contains hidden characters that you can't see but the model can.")
    low = t.lower()
    for rx, why in BAD:
        if re.search(rx, low):
            stop.append(why)
    if re.search(r"<!--(.{40,}?)-->", t, re.S):
        know.append("It has comments that don't show on its GitHub page. They're included in the text below.")
    if re.search(r"```(bash|sh|shell|python|powershell)|scripts?/[\w-]+\.(py|sh|js|ts)", low):
        know.append("It was written for coding agents and mentions commands or scripts. They never run here, so parts of it won't apply.")
    if len(t) > 14000:
        know.append("It's long. Only the first part fits in the model's memory.")
    return stop, know


def _names():
    return {s["name"].lower() for s in _ext["scan_skills"]()}


def _desc(repo, c, path, have):
    try:
        meta, _b = _ext["parse"](_raw(repo, c["sha"], path)[:6000])
    except Exception:
        meta = {}
    name = _plain(meta.get("name") or _nm(path, repo), 60)
    return {"repo": repo, "path": path, "name": name, "about": _plain(meta.get("description"), 220), "have": name.lower() in have}


def collections(_):
    own = {}
    for f in pathlib.Path(_ext["skills_dir"]).glob("*/SOURCE.txt"):
        m = re.search(r"github(?:usercontent)?\.com/([\w-]+)/", f.read_text("utf-8", "replace"))
        if m:
            own[hashlib.sha1(str(f.parent / "SKILL.md").encode()).hexdigest()[:12]] = "g:" + m[1]
    return {"collections": COLLECTIONS, "topics": TOPICS, "mine": [{**{k: s[k] for k in ("id", "name", "description", "source")}, "logo": own.get(s["id"], "")} for s in _ext["scan_skills"]() if s["source"] == "Imported"]}


# ---- browsing skills.sh: its public pages, read at most every few hours. Its /api/ is off limits to tools except the search its own command uses. ----
TOPICS = [["design", "Design"], ["marketing", "Marketing"], ["agent-workflows", "Working methods"], ["react", "React"], ["nextjs", "Next.js"], ["mobile", "Mobile"], ["databases", "Databases"], ["testing", "Testing"]]


def _page(path):
    try:
        with urllib.request.urlopen(urllib.request.Request("https://www.skills.sh" + path, headers=UA), timeout=20) as r:
            return r.read(6_000_000).decode("utf-8", "replace")
    except OSError:
        raise ValueError("skills.sh couldn't be reached")


def _ranking():
    c = P.setting("skillssh")
    if c and time.time() - c["at"] < 6 * 3600:
        return c["l"]
    try:
        t = "".join(json.loads('"' + m + '"') for m in re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', _page("/")))
        raw = json.JSONDecoder().raw_decode(t[t.index('"initialSkills":') + 16:])[0]
        l = [{"repo": x["source"], "skill": _plain(x["skillId"], 100), "name": _plain(x["name"], 60), "installs": int(x["installs"]), "weeks": [int(n) for n in x.get("weeklyInstalls") or []][-8:], "official": bool(x.get("isOfficial"))}
             for x in raw if re.fullmatch(REPO_RX, str(x.get("source", "")))]
        if not l:
            raise ValueError
    except ValueError as e:
        if c:
            return c["l"]
        raise ValueError(str(e) if "reached" in str(e) else "skills.sh changed its page, so its list can't be read. Searching still works")
    P.set_setting("skillssh", {"at": time.time(), "l": l})
    return l


def _growth(x):
    w = x["weeks"]
    before = sum(w[-4:-1]) / 3 if len(w) >= 4 else 0
    return w[-1] / before if before >= 300 else 0


def browse_skills(d):
    """popular, growing, companies, or one of the topics"""
    view, l = str(d.get("view") or "popular"), None
    if view in dict(TOPICS):
        key = "skillssh:" + view
        c = P.setting(key)
        if not c or time.time() - c["at"] > 86400:
            found = list(dict.fromkeys(re.findall(r'href="/([\w.-]+/[\w.-]+)/([\w.:-]+)"', _page("/topic/" + view))))
            c = {"at": time.time(), "l": [list(x) for x in found if x[0].split("/")[0] not in ("docs", "topic", "agent", "p", "picks", "packs")]}
            if c["l"]:
                P.set_setting(key, c)
        try:
            by = {(x["repo"], x["skill"]): x for x in _ranking()}
        except ValueError:
            by = {}
        l = [by.get((r, s)) or {"repo": r, "skill": s, "name": s, "installs": 0, "weeks": [], "official": False} for r, s in c["l"]]
    else:
        l = _ranking()
        if view == "growing":
            l = sorted((x for x in l if _growth(x) > 1.05), key=_growth, reverse=True)
        elif view == "companies":
            l = [x for x in l if x["official"]]
    have, known = _names(), {c["repo"].lower() for c in COLLECTIONS}
    return {"skills": [{"repo": x["repo"], "skill": x["skill"], "name": x["name"], "installs": x["installs"], "official": x["official"], "grow": round((_growth(x) - 1) * 100) if view == "growing" else 0,
                        "have": (x["official"] or x["repo"].lower() in known) and x["name"].lower() in have} for x in l]}


def audits(d):
    """What the three scanners on skills.sh say about one skill."""
    repo, skill = str(d.get("repo") or ""), str(d.get("skill") or "")
    if not re.fullmatch(REPO_RX, repo) or not re.fullmatch(r"[\w.:-]{1,100}", skill):
        return {"checks": []}
    key = f"audit:{repo.lower()}/{skill}"
    c = P.setting(key)
    if not c or time.time() - c["at"] > 86400:
        try:
            s = _page(f"/{repo}/{skill}")
        except ValueError:
            return {"checks": [], "link": ""}
        t = re.sub(r"\s*\|[|\s]*", "|", re.sub(r"<[^>]+>", "|", re.sub(r"<(script|style).*?</\1>", "", s, flags=re.S)))
        part = t[t.rfind("Security Audits|"):][:400] if "Security Audits|" in t else ""
        c = {"at": time.time(), "l": [[n, m[1]] for n in ("Agent Trust Hub", "Socket", "Snyk") if (m := re.search(re.escape(n) + r"\|(Pass|Warn|Fail)\w*\|", part))]}
        P.set_setting(key, c)
    return {"checks": c["l"], "link": f"https://www.skills.sh/{repo}/{skill}"}


def collection(d):
    repo = str(d.get("repo") or "")
    m = re.match(rf"(?:https://github\.com/)?({REPO_RX})", repo)
    if not m:
        raise ValueError("paste a GitHub link, like https://github.com/anthropics/skills")
    repo = m[1].removesuffix(".git")
    c, have = _tree(repo), _names()
    if not c["paths"]:
        raise ValueError("there are no skills in that repository")
    key = f"skillnames:{repo.lower()}"
    k = P.setting(key)
    if not k or k["sha"] != c["sha"]:
        with ThreadPoolExecutor(12) as ex:
            k = {"sha": c["sha"], "l": list(ex.map(lambda p: _desc(repo, c, p, set()), c["paths"][:150]))}
        P.set_setting(key, k)
    known = next((x for x in COLLECTIONS if x["repo"].lower() == repo.lower()), None)
    return {"repo": repo, "name": known["name"] if known else repo, "official": bool(known and known["official"]), "known": bool(known), "skills": [{**x, "have": x["name"].lower() in have} for x in k["l"]], "more": max(0, len(c["paths"]) - 150)}


def search(d):
    q = _plain(d.get("q"), 80)
    if len(q) < 2:
        return {"skills": [], "note": ""}
    known, have = {c["repo"].lower(): c for c in COLLECTIONS}, _names()
    try:
        r = _json("https://skills.sh/api/search?" + urllib.parse.urlencode({"q": q, "limit": 40}))
    except Exception:
        return {"skills": [], "note": "The public skill search couldn't be reached."}
    out = []
    for x in r.get("skills") or []:
        repo = str(x.get("source", ""))
        if re.fullmatch(REPO_RX, repo):
            k = known.get(repo.lower())
            name = _plain(x.get("name") or x.get("skillId"), 60)
            out.append({"repo": repo, "skill": _plain(x.get("skillId"), 100), "name": name, "about": "", "from": k["name"] if k else repo, "known": bool(k), "have": bool(k) and name.lower() in have})      # a stranger's skill may share a name with yours
    out.sort(key=lambda x: not x["known"])
    return {"skills": out[:40], "note": ""}


def preview(d):
    repo = str(d.get("repo") or "")
    c = _tree(repo, d.get("ref"))
    path = d.get("path")
    if not path:
        s = str(d.get("skill") or "").lower()
        path = next((p for p in c["paths"] if p.split("/")[-2:-1] == [s] or p.lower().split("/")[-2:-1] == [s]), None)
        if not path:                          # the folder may be named differently from the skill
            path = next((p for p in c["paths"][:60] if _desc(repo, c, p, set())["name"].lower() == s), None)
    if path not in c["paths"] and path not in c.get("cmds", []):
        raise ValueError("this skill is no longer in that repository")
    try:
        text = _raw(repo, c["sha"], path)
    except OSError:
        raise ValueError("GitHub couldn't be reached")
    meta, body = _ext["parse"](text)
    stop, know = check(text)
    known = next((x for x in COLLECTIONS if x["repo"].lower() == repo.lower()), None)
    name = _plain(meta.get("name") or _nm(path, repo), 60)
    return {"repo": repo, "path": path, "name": name, "about": _plain(meta.get("description"), 400), "text": body.strip()[:60000], "hash": hashlib.sha256(text.encode()).hexdigest(), "stop": stop, "know": know, "known": known["name"] if known else "",
            "official": bool(known and known["official"]), "link": f"https://github.com/{repo}/blob/{c['sha']}/{path}", "have": name.lower() in _names()}


def add_skill(d):
    p = preview({"repo": d.get("repo"), "path": d.get("path"), "ref": d.get("ref")})
    if p["hash"] != d.get("hash"):
        raise ValueError("the skill changed since you opened it. Open it again and read it first")
    if p["stop"]:
        raise ValueError("this skill can't be added: " + p["stop"][0])
    text = _raw(p["repo"], _tree(p["repo"], d.get("ref"))["sha"], p["path"])
    if not _ext["parse"](text)[0].get("name"):         # a plugin's command has no name of its own
        meta, body = _ext["parse"](text)
        text = f"---\nname: {p['name']}\ndescription: {json.dumps(_plain(meta.get('description'), 300))}\n---\n\n{body}"
    slug = re.sub(r"[^a-z0-9]+", "-", p["name"].lower()).strip("-")[:60] or "skill"
    root = pathlib.Path(_ext["skills_dir"])
    dest, n = root / slug, 2
    while dest.exists() and p["repo"] not in ((dest / "SOURCE.txt").read_text("utf-8") if (dest / "SOURCE.txt").exists() else ""):
        dest, n = root / f"{slug}-{n}", n + 1
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "SKILL.md").write_text(text, "utf-8")
    (dest / "SOURCE.txt").write_text(p["link"] + "\n", "utf-8")
    s = next((x for x in _ext["scan_skills"]() if x["name"].lower() == p["name"].lower()), None)
    return {"id": s["id"] if s else "", "name": p["name"]}


# ================= plugins =================
# A plugin is a bundle: skills, commands and apps. The lists are Anthropic's; each entry names one exact version.
SHOPS = ["anthropics/claude-plugins-official", "anthropics/knowledge-work-plugins"]


def _repo_of(url):
    m = re.fullmatch(r"(?:https://github\.com/)?([\w.-]+/[\w.-]+?)(?:\.git)?/?", str(url or ""))
    return m[1] if m else ""


def _shop():
    c = P.setting("plugins2")
    if c and time.time() - c["at"] < 86400:
        return c["l"]
    out, seen = [], set()
    try:
        for shop in SHOPS:
            with _open(urllib.request.Request(f"https://raw.githubusercontent.com/{shop}/HEAD/.claude-plugin/marketplace.json", headers=UA)) as r:
                l = json.loads(r.read(5_000_000))["plugins"]
            for p in l:
                s, name = p.get("source"), _plain(p.get("name"), 60)
                if isinstance(s, str):
                    repo, ref, path = shop, "", s.removeprefix("./").strip("/")
                elif isinstance(s, dict) and s.get("source") in ("url", "git-subdir", "github"):
                    repo, ref, path = _repo_of(s.get("url") or s.get("repo")), str(s.get("sha") or ""), str(s.get("path") or "").removeprefix("./").strip("/")
                else:
                    continue
                if not repo or not name or name in seen or ".." in path or p.get("lspServers") or name.endswith("-output-style"):      # code editor helpers have nothing to use here
                    continue
                seen.add(name)
                own = repo in SHOPS and not path.startswith(("external_plugins", "partner-built"))
                by = "Anthropic" if own else _plain((p.get("author") or {}).get("name") if isinstance(p.get("author"), dict) else "", 50) or repo.split("/")[0]
                site = str(p.get("homepage") or "")
                host = urllib.parse.urlparse(site).hostname or ""
                out.append({"id": name, "name": _plain(p.get("displayName"), 60) or name.replace("-", " ").capitalize(), "by": by, "about": _short(p.get("description"), 400), "cat": _plain(p.get("category"), 30).capitalize() or "Other", "repo": repo, "ref": ref, "path": path, "own": own,
                            "logo": "g:" + repo.split("/")[0] if repo not in SHOPS or own or host in ("", "github.com") else "d:" + host.removeprefix("www."), "site": site if site.startswith("https://") else ""})
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        if c:
            return c["l"]
        raise ValueError("the plugin list couldn't be read. Check your internet connection")
    out.sort(key=lambda p: p["repo"] != SHOPS[1])          # everyday work first, then coding
    P.set_setting("plugins2", {"at": time.time(), "l": out})
    return out


def plugins(_):
    l = _shop()
    n = {}
    for p in l:
        n[p["cat"]] = n.get(p["cat"], 0) + 1
    return {"plugins": [{k: p[k] for k in ("id", "name", "by", "about", "cat", "own", "logo")} for p in l], "cats": [c for c in sorted(n, key=lambda c: -n[c]) if n[c] > 3 and c != "Other"]}


def _inside(path, folder):
    return not folder or path.startswith(folder + "/")


def plugin(d):
    p = next((x for x in _shop() if x["id"] == d.get("id")), None)
    if not p:
        raise ValueError("that plugin isn't in the list any more")
    c, have = _tree(p["repo"], p["ref"]), _names()
    paths = [x for x in c["paths"] if _inside(x, p["path"])][:60] + [x for x in c["cmds"] if _inside(x, p["path"])][:40]
    key = f"plugin:{p['repo'].lower()}:{c['sha']}:{p['path']}"
    k = P.setting(key)
    if not k:
        with ThreadPoolExecutor(12) as ex:
            skills = list(ex.map(lambda x: {**_desc(p["repo"], c, x, set()), "ref": c["sha"], "cmd": not x.endswith("SKILL.md")}, paths))
        servers, local = {}, []
        for f in [x for x in c["conf"] if _inside(x, p["path"])][:6]:
            try:
                j = json.loads(_raw(p["repo"], c["sha"], f))
                m = j.get("mcpServers", j if f.endswith(".mcp.json") else {})
                for n, s in (m.items() if isinstance(m, dict) else []):
                    if isinstance(s, dict) and str(s.get("url", "")).startswith("https://") and "$" not in s["url"]:
                        servers[_plain(n, 40)] = {"url": s["url"][:300], "key": bool(s.get("headers"))}
                    elif isinstance(s, dict) and (s.get("command") or s.get("url")):
                        local.append(_plain(n, 40))
            except (OSError, ValueError, AttributeError):
                continue
        k = {"skills": skills, "servers": servers, "local": local}
        P.set_setting(key, k)
    hosts = {urllib.parse.urlparse(a["url"]).hostname: a for a in APPS if a["url"]}
    mine = _ext["load"]().get("mcp") or []
    apps_ = []
    for n, s in k["servers"].items():
        a = hosts.get(urllib.parse.urlparse(s["url"]).hostname)
        apps_.append({"name": a["name"] if a else n.replace("-", " ").capitalize(), "id": a["id"] if a else "", "url": s["url"], "key": s["key"], "logo": a["logo"] if a else "d:" + (urllib.parse.urlparse(s["url"]).hostname or ""),
                      "have": any(x.get("url") == s["url"] or (a and x.get("app") == a["id"]) for x in mine)})
    return {**{x: p[x] for x in ("id", "name", "by", "about", "own", "logo", "site")}, "link": f"https://github.com/{p['repo']}/tree/{c['sha']}/{p['path']}", "skills": [{**x, "have": x["name"].lower() in have} for x in k["skills"]], "apps": apps_, "local": k["local"],
            "code": any(_inside(x, p["path"]) for x in c["code"])}


def add_plugin(d):
    """All of a plugin's skills and commands at once. Each one passes the same check as a single skill."""
    p = plugin(d)
    added, refused = [], []

    def one(s):
        q = preview({"repo": s["repo"], "path": s["path"], "ref": s["ref"]})
        return s, q
    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(one, [s for s in p["skills"] if not s["have"]]))
    for s, q in got:
        if q["stop"]:
            refused.append({"name": q["name"], "why": q["stop"][0]})
        else:
            added.append(add_skill({"repo": s["repo"], "path": s["path"], "ref": s["ref"], "hash": q["hash"]})["name"])
    return {"added": added, "refused": refused}


P.OPS.update({"market/plugins": plugins, "market/plugin": plugin, "market/add_plugin": add_plugin, "market/apps": apps, "market/app": app, "market/connect": connect, "market/custom": custom, "market/job": job, "market/remove": remove, "market/tools": tools,
              "market/collections": collections, "market/collection": collection, "market/skills": search, "market/skill": preview, "market/add_skill": add_skill, "market/browse": browse_skills, "market/audits": audits, "market/logos": logos})
