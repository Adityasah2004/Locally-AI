#!/usr/bin/env python3
"""Browser control service for Locally AI (runs in ~/AI/venv, started by the tools helper on first use).

Drives a visible Google Chrome window with its own profile (~/AI/browser-profile), separate from the
user's normal Chrome. Only reachable through the tools helper on 127.0.0.1:8090.

POST /op {"op": "open"|"read"|"click"|"type"|"scroll"|"back"|"screenshot"|"close", ...}
GET  /health
"""
import json
import pathlib
import queue
import re
import socket
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import Error as PWError
from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright

sys.path.append(str(pathlib.Path(__file__).resolve().parent))     # python -I leaves this folder out
import paths  # noqa: E402
import safeget  # noqa: E402

HOST, PORT = "127.0.0.1", paths.TOOLS_PORT + 4
HOME = pathlib.Path.home()
PROFILE = paths.ROOT / "browser-profile"
SHOTS = paths.ROOT / "outputs" / "browser"
MAX_TEXT = 3500
MAX_ELEMENTS = 70

# Marks visible interactive elements with data-lai-id and describes them.
MARK_JS = r"""
(maxEls) => {
  document.querySelectorAll('[data-lai-id]').forEach(e => e.removeAttribute('data-lai-id'));
  const sel = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=option], [contenteditable=""], [contenteditable=true]';
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.bottom > -40 && r.top < innerHeight + 40; };
  const label = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.title || e.name || e.alt || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const all = [...document.querySelectorAll(sel)].filter(vis);
  const order = [...all.filter(inView), ...all.filter(e => !inView(e))].slice(0, maxEls);
  return order.map((e, i) => {
    e.setAttribute('data-lai-id', String(i + 1));
    const tag = e.tagName.toLowerCase();
    let kind = e.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? 'input:' + (e.type || 'text') : tag);
    const out = { id: i + 1, kind, label: label(e), visible: inView(e) };
    if (tag === 'a') out.href = e.href.slice(0, 120);
    if (tag === 'select') out.options = [...e.options].slice(0, 12).map(o => o.text.trim()).filter(Boolean);
    if ((tag === 'input' || tag === 'textarea') && e.value && e.type !== 'password') out.value = e.value.slice(0, 60);
    return out;
  });
}
"""
TEXT_JS = r"""
() => {
  const main = document.querySelector('main, article, [role=main]') || document.body;
  return (main.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
}
"""


def check_url(url: str) -> str:
    url = url.strip()
    if re.match(r"^[a-z][a-z0-9+.-]*:", url, re.I) and not re.match(r"^https?://", url, re.I):
        raise ValueError("only http(s) web addresses can be opened")
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("only http(s) web addresses can be opened")
    try:
        for info in socket.getaddrinfo(p.hostname, None):
            if not safeget.is_public_ip(info[4][0]):
                raise ValueError("pages on this laptop or your home network can't be opened by the AI")
    except socket.gaierror:
        raise ValueError(f"couldn't find the site {p.hostname}")
    return url


class Browser:
    """Owns Playwright on one thread (Playwright's sync API isn't thread-safe)."""

    def __init__(self):
        self.jobs = queue.Queue()
        self.pw = self.ctx = None
        self.nav = {}                 # page -> its latest main response, to see which address really answered
        threading.Thread(target=self._loop, daemon=True).start()

    def call(self, op, args, timeout=60):
        box = {}
        done = threading.Event()
        self.jobs.put((op, args, box, done))
        if not done.wait(timeout):
            raise TimeoutError("the browser took too long")
        if "error" in box:
            raise box["error"]
        return box["result"]

    def _loop(self):
        while True:
            op, args, box, done = self.jobs.get()
            try:
                box["result"] = self._do(op, args)
            except PWTimeout:
                box["error"] = TimeoutError("the page didn't respond in time")
            except PWError as e:
                msg = str(e).split("\n")[0]
                if "closed" in msg.lower():
                    self.ctx = None
                    msg = "the browser window was closed — run the step again to reopen it"
                box["error"] = RuntimeError(msg[:300])
            except Exception as e:
                box["error"] = e
            done.set()

    def _ensure(self):
        if self.ctx:
            try:
                _ = self.ctx.pages
                return
            except PWError:
                self.ctx = None
        if not self.pw:
            self.pw = sync_playwright().start()
        PROFILE.mkdir(parents=True, exist_ok=True)
        self.ctx = self.pw.chromium.launch_persistent_context(
            str(PROFILE), **({"executable_path": sys.argv[1]} if len(sys.argv) > 1 else {"channel": "chrome"}), headless=False, viewport={"width": 1280, "height": 800}, chromium_sandbox=True,
            args=["--no-first-run", "--no-default-browser-check"])
        self.ctx.on("close", lambda *_: setattr(self, "ctx", None))
        self.ctx.set_default_timeout(10000)
        self.ctx.on("page", self._watch)
        for p in self.ctx.pages:
            self._watch(p)

    def _watch(self, page):
        def keep(r):
            if r.request.is_navigation_request() and r.frame == page.main_frame:
                self.nav[page] = r
        page.on("response", keep)
        page.on("close", lambda *_: self.nav.pop(page, None))

    def _guard(self, page):
        """A public page can redirect to this laptop or the home network: leave before anything on it is read."""
        r = self.nav.get(page)
        try:
            at = r.server_addr() if r else None
        except PWError:
            at = None
        bad = bool(at and at.get("ipAddress") and not safeget.is_public_ip(at["ipAddress"].strip("[]")))
        if not bad and page.url.startswith(("http:", "https:")):
            try:
                check_url(page.url)
            except ValueError as e:
                bad = "home network" in str(e)
        if bad:
            self.nav.pop(page, None)
            page.goto("about:blank")
            raise ValueError("the page led to this laptop or your home network, so it was closed")

    def page(self):
        self._ensure()
        pages = [p for p in self.ctx.pages if not p.is_closed()]
        return pages[-1] if pages else self.ctx.new_page()

    def _settle(self, page):
        try:
            page.wait_for_load_state("domcontentloaded", timeout=8000)
            page.wait_for_load_state("networkidle", timeout=2500)
        except PWTimeout:
            pass

    def _state(self, page, full=True):
        self._guard(page)
        els = page.evaluate(MARK_JS, MAX_ELEMENTS)
        text = page.evaluate(TEXT_JS) if full else ""
        lines = []
        for e in els:
            s = f"[{e['id']}] {e['kind']}: {e['label'] or '(no label)'}"
            if e.get("value"):
                s += f" (contains: {e['value']})"
            if e.get("options"):
                s += f" options={e['options']}"
            if not e["visible"]:
                s += " (below)"
            lines.append(s)
        out = {"url": page.url, "title": page.title(), "elements": "\n".join(lines)}
        if full:
            out["text"] = text[:MAX_TEXT] + (" …" if len(text) > MAX_TEXT else "")
        return out

    def _el(self, page, args):
        if args.get("id"):
            loc = page.locator(f'[data-lai-id="{int(args["id"])}"]')
            if loc.count() == 0:
                raise ValueError(f"element [{args['id']}] isn't on the page any more — call browser_read again")
            return loc.first
        text = str(args.get("text", "")).strip()
        if not text:
            raise ValueError("say which element: give its [number] from browser_read")
        loc = page.get_by_role("button", name=text).or_(page.get_by_role("link", name=text)).or_(page.get_by_text(text, exact=False))
        if loc.count() == 0:
            raise ValueError(f"nothing on the page matches '{text}'")
        return loc.first

    def _do(self, op, a):
        if op == "status":
            return {"open": bool(self.ctx), "url": self.page().url if self.ctx else None}
        if op == "close":
            if self.ctx:
                self.ctx.close()
                self.ctx = None
            return {"closed": True}
        page = self.page()
        if op == "open":
            page.goto(check_url(str(a.get("url", ""))), wait_until="domcontentloaded", timeout=25000)
            self._settle(page)
            return self._state(page)
        if op == "read":
            return self._state(page)
        if op == "click":
            el = self._el(page, a)
            n_pages = len(self.ctx.pages)
            el.scroll_into_view_if_needed(timeout=4000)
            el.click(timeout=8000)
            time.sleep(0.6)
            page = self.page() if len(self.ctx.pages) > n_pages else page
            self._settle(page)
            return self._state(page)
        if op == "type":
            el = self._el(page, a)
            if (el.get_attribute("type") or "").lower() == "password" or "password" in (el.get_attribute("autocomplete") or ""):
                raise ValueError("that's a password box — please type passwords yourself in the browser window")
            tag = el.evaluate("e => e.tagName.toLowerCase()")
            if tag == "select":
                el.select_option(label=str(a.get("text", "")))
            else:
                el.fill(str(a.get("text", ""))[:2000])
            if a.get("submit"):
                el.press("Enter")
                time.sleep(0.6)
                self._settle(page)
            return self._state(page, full=bool(a.get("submit")))
        if op == "scroll":
            dy = -650 if a.get("direction") == "up" else 650
            page.mouse.wheel(0, dy)
            time.sleep(0.5)
            return self._state(page)
        if op == "back":
            page.go_back(wait_until="domcontentloaded")
            self._settle(page)
            return self._state(page)
        if op == "screenshot":
            self._guard(page)
            SHOTS.mkdir(parents=True, exist_ok=True)
            f = SHOTS / f"{time.strftime('%Y%m%d-%H%M%S')}.jpg"
            page.screenshot(path=str(f), type="jpeg", quality=70)
            return {"url": page.url, "title": page.title(), "image": "/outputs/browser/" + f.name}
        raise ValueError(f"unknown browser action {op}")


browser = Browser()


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not safeget.from_helper(self.headers, PORT):
            return self._json(403, {"error": "forbidden"})
        if self.path == "/health":
            return self._json(200, {"ok": True})
        self._json(404, {"error": "not found"})

    def do_POST(self):
        if not safeget.from_helper(self.headers, PORT):
            return self._json(403, {"error": "forbidden"})
        if self.path != "/op":
            return self._json(404, {"error": "not found"})
        try:
            n = min(int(self.headers.get("Content-Length", "0")), 20_000)
            d = json.loads(self.rfile.read(n) or b"{}")
            self._json(200, browser.call(str(d.get("op", "")), d))
        except Exception as e:
            self._json(200, {"error": str(e) or type(e).__name__})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"browser service on http://{HOST}:{PORT}", flush=True)
    import signal
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(SystemExit))      # so that Chrome is closed properly
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        srv.serve_forever()
    finally:
        try:
            browser.call("close", {}, timeout=5)
        except Exception:
            pass
