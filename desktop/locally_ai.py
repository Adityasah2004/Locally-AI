#!/usr/bin/python3
"""Locally AI as a desktop app: a GTK window around the chat page, using the web engine that comes with GNOME.

It starts the models and tools when needed (llm start). Closing the window leaves them running, because
scheduled tasks need them; "Quit and stop everything" in the menu ends them too.
"""
import json
import os
import pathlib
import re
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("WebKit", "6.0")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk, WebKit  # noqa: E402

APP_ID = "io.github.locallyai.LocallyAI"
URL = os.environ.get("LAI_URL", "http://localhost:8080")
HOME = pathlib.Path.home()
LLM = os.environ.get("LAI_LLM") or next((str(p) for p in (HOME / ".local/bin/llm", HOME / "AI/bin/llm") if p.exists()), "llm")
DATA = pathlib.Path(GLib.get_user_data_dir()) / "locally-ai"
CACHE = pathlib.Path(GLib.get_user_cache_dir()) / "locally-ai"
STATE = DATA / "window.json"
CSS = """
window.lai, window.lai toolbarview, window.lai .top-bar, window.lai headerbar, window.lai headerbar:backdrop { background: #1b1714; color: #ece6df; }
window.lai headerbar { min-height: 38px; border: none; box-shadow: none; }
window.lai headerbar menubutton > button { background: none; border: none; box-shadow: none; }
window.lai headerbar menubutton > button:hover { background: rgba(255,255,255,.08); }
"""


def origin(url):
    p = urllib.parse.urlparse(url)
    return p.scheme, p.hostname, p.port


def is_ours(url):
    return origin(url) == origin(URL) or url.startswith(("about:", "blob:" + URL, "data:"))


def answers(timeout=1.0):
    try:
        with urllib.request.urlopen(URL + "/health", timeout=timeout) as r:
            return r.status == 200
    except OSError:
        return False


def free_name(folder, name):
    name = re.sub(r"[/\x00-\x1f]", "_", name or "").strip(". ") or "download"
    out, n = folder / name, 1
    while out.exists():
        n += 1
        out = folder / f"{pathlib.Path(name).stem} ({n}){pathlib.Path(name).suffix}"
    return out


class Window(Adw.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title="Locally AI")
        self.add_css_class("lai")
        try:
            st = json.loads(STATE.read_text())
        except (OSError, ValueError):
            st = {}
        self.set_default_size(int(st.get("w", 1280)), int(st.get("h", 820)))
        if st.get("max"):
            self.maximize()
        self.set_size_request(380, 420)

        self.web = self._web(float(st.get("zoom", 1)))
        self.status = Adw.StatusPage(title="Starting Locally AI", description="Getting the models and tools ready")
        self.status.set_icon_name(APP_ID)
        self.retry = Gtk.Button(label="Try again", halign=Gtk.Align.CENTER, css_classes=["pill", "suggested-action"])
        self.retry.connect("clicked", lambda *_: self.start())
        self.spin = Adw.Spinner(halign=Gtk.Align.CENTER, width_request=32, height_request=32)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        box.append(self.spin)
        box.append(self.retry)
        self.status.set_child(box)
        self.stack = Gtk.Stack(transition_type=Gtk.StackTransitionType.CROSSFADE)
        self.stack.add_named(self.status, "status")
        self.stack.add_named(self.web, "web")
        self.toasts = Adw.ToastOverlay(child=self.stack)

        menu = Gio.Menu()
        for items in ([("Reload", "win.reload"), ("Zoom in", "win.zoom-in"), ("Zoom out", "win.zoom-out"), ("Normal size", "win.zoom-reset")],
                      [("Open in browser", "win.browser"), ("Full screen", "win.fullscreen")],
                      [("Quit and stop everything", "win.stop")]):
            part = Gio.Menu()
            for label, action in items:
                part.append(label, action)
            menu.append_section(None, part)
        bar = Adw.HeaderBar(title_widget=Gtk.Label(label=""))
        bar.pack_end(Gtk.MenuButton(icon_name="open-menu-symbolic", menu_model=menu, tooltip_text="Menu", primary=True))
        view = Adw.ToolbarView(content=self.toasts)
        view.add_top_bar(bar)
        self.set_content(view)
        self.bar = view

        zoom = lambda f: self.web.set_zoom_level(1 if f is None else min(3, max(.5, round(self.web.get_zoom_level() + f, 2))))
        for name, fn, keys in (("reload", lambda: self.web.reload() if self.stack.get_visible_child_name() == "web" else self.start(), ["<Control>r", "F5"]),
                               ("zoom-in", lambda: zoom(.1), ["<Control>plus", "<Control>equal", "<Control>KP_Add"]),
                               ("zoom-out", lambda: zoom(-.1), ["<Control>minus", "<Control>KP_Subtract"]),
                               ("zoom-reset", lambda: zoom(None), ["<Control>0"]),
                               ("fullscreen", lambda: self.unfullscreen() if self.is_fullscreen() else self.fullscreen(), ["F11"]),
                               ("browser", lambda: self.outside(URL), []),
                               ("stop", self.stop_all, []),
                               ("close", self.close, ["<Control>w", "<Control>q"])):
            a = Gio.SimpleAction.new(name, None)
            a.connect("activate", lambda _a, _p, fn=fn: fn())
            self.add_action(a)
            app.set_accels_for_action("win." + name, keys)
        self.connect("notify::fullscreened", lambda *_: view.set_reveal_top_bars(not self.is_fullscreen()))
        self.connect("close-request", self._remember)
        self.start()

    # ---------- the page ----------
    def _web(self, zoom):
        session = WebKit.NetworkSession.new(str(DATA), str(CACHE))
        session.connect("download-started", self._download)
        s = WebKit.Settings(enable_media_stream=True, enable_webaudio=True, enable_mediasource=True, javascript_can_access_clipboard=True,
                            media_playback_requires_user_gesture=False, enable_developer_extras=bool(os.environ.get("LAI_DEBUG")))
        web = WebKit.WebView(network_session=session, settings=s, vexpand=True, hexpand=True)
        dark = Gdk.RGBA()
        dark.parse("#1b1714")
        web.set_background_color(dark)
        web.set_zoom_level(zoom)
        web.connect("decide-policy", self._policy)
        web.connect("permission-request", self._permission)
        web.connect("create", lambda _w, nav: self.outside(nav.get_request().get_uri()))
        web.connect("load-failed", self._failed)
        web.connect("web-process-terminated", lambda *_: self.fail("The page stopped working", "Your chats are saved."))
        return web

    def _policy(self, _web, decision, kind):
        if kind == WebKit.PolicyDecisionType.RESPONSE:
            return False
        nav = decision.get_navigation_action()
        url = nav.get_request().get_uri()
        if kind == WebKit.PolicyDecisionType.NEW_WINDOW_ACTION or not is_ours(url):
            decision.ignore()
            if nav.is_user_gesture() or kind == WebKit.PolicyDecisionType.NEW_WINDOW_ACTION:
                self.outside(url)
            return True
        return False

    def _permission(self, web, req):
        """Only the microphone, and only for our own page."""
        mic = isinstance(req, WebKit.UserMediaPermissionRequest) and WebKit.user_media_permission_is_for_audio_device(req) and not WebKit.user_media_permission_is_for_video_device(req)
        if is_ours(web.get_uri() or "") and (mic or isinstance(req, WebKit.DeviceInfoPermissionRequest)):
            req.allow()
        else:
            req.deny()
        return True

    def outside(self, url):
        if url and url.startswith(("http://", "https://", "mailto:")):
            Gtk.UriLauncher.new(url).launch(self, None, None)

    def _download(self, _session, dl):
        folder = pathlib.Path(GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) or HOME)

        def where(d, name):
            d.set_destination(str(free_name(folder, name)))
            return True

        def done(d):
            f = d.get_destination()
            if not f:
                return
            t = Adw.Toast(title=GLib.markup_escape_text(f"Saved {pathlib.Path(f).name}"), button_label="Show")
            t.connect("button-clicked", lambda *_: Gtk.FileLauncher.new(Gio.File.new_for_path(f)).open_containing_folder(self, None, None))
            self.toasts.add_toast(t)
        dl.connect("decide-destination", where)
        dl.connect("finished", done)
        dl.connect("failed", lambda _d, e: self.toasts.add_toast(Adw.Toast(title="The download didn't finish")))

    # ---------- starting and stopping ----------
    def start(self):
        self.status.set_title("Starting Locally AI")
        self.status.set_description("Getting the models and tools ready")
        self.spin.set_visible(True)
        self.retry.set_visible(False)
        self.stack.set_visible_child_name("status")
        threading.Thread(target=self._start, daemon=True).start()

    def _start(self):
        started = None
        try:      # also when the models already run: it starts the tools and search if they are missing
            started = subprocess.Popen([LLM, "start"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError:
            pass
        end = time.time() + 45
        while time.time() < end:
            if answers():
                GLib.idle_add(self._show)
                if started:
                    started.wait()
                return
            time.sleep(.3)
        GLib.idle_add(self.fail, "Locally AI didn't start", "Look at the log with: llm log" if started else "The llm command wasn't found")

    def _show(self):
        self.web.load_uri(URL + "/")
        self.stack.set_visible_child_name("web")
        self.web.grab_focus()

    def _failed(self, _web, _event, url, error):
        if error.matches(WebKit.NetworkError.quark(), WebKit.NetworkError.CANCELLED) or error.matches(WebKit.PolicyError.quark(), WebKit.PolicyError.FRAME_LOAD_INTERRUPTED_BY_POLICY_CHANGE):
            return True
        self.fail("The models aren't answering", "They may have been stopped.")
        return True

    def fail(self, title, text):
        self.status.set_title(title)
        self.status.set_description(text)
        self.spin.set_visible(False)
        self.retry.set_visible(True)
        self.stack.set_visible_child_name("status")

    def stop_all(self):
        subprocess.Popen([LLM, "stop"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        self.close()

    def _remember(self, *_):
        w, h = self.get_default_size()
        try:
            DATA.mkdir(parents=True, exist_ok=True)
            STATE.write_text(json.dumps({"w": w, "h": h, "max": self.is_maximized(), "zoom": self.web.get_zoom_level()}))
        except OSError:
            pass
        return False


class App(Adw.Application):
    def __init__(self, app_id=APP_ID):
        super().__init__(application_id=app_id)

    def do_startup(self):
        Adw.Application.do_startup(self)
        self.get_style_manager().set_color_scheme(Adw.ColorScheme.FORCE_DARK)
        css = Gtk.CssProvider()
        css.load_from_string(CSS)
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1)      # above custom themes, which recolour title bars

    def do_activate(self):
        (self.get_active_window() or Window(self)).present()


if __name__ == "__main__":
    GLib.set_prgname(APP_ID)
    GLib.set_application_name("Locally AI")
    sys.exit(App().run(sys.argv))
