"""Run: python3 -m unittest discover -s ~/AI/tools/tests   (uses temporary files; doesn't touch your data)"""
import http.client
import json
import os
import pathlib
import socket
import sqlite3
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

TMP = tempfile.TemporaryDirectory()
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import safe  # noqa: E402,F401
import chats  # noqa: E402
import safeget  # noqa: E402
import server  # noqa: E402


def serve(handler, host="127.0.0.1"):
    s = ThreadingHTTPServer((host, 0), handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, s.server_address[1]


class Opening(unittest.TestCase):
    """127.0.0.1 plays a public site, 127.0.0.2 something private."""
    def setUp(self):
        self.hits = hits = []

        class Secret(BaseHTTPRequestHandler):
            def do_GET(self):
                hits.append(self.path); self.send_response(200); self.send_header("Content-Type", "text/plain"); self.end_headers(); self.wfile.write(b"secret")
            def log_message(self, *a): pass
        self.secret, sp = serve(Secret, "127.0.0.2")

        class Public(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/ok":
                    self.send_response(200); self.send_header("Content-Type", "text/plain"); self.end_headers(); self.wfile.write(b"hello"); return
                self.send_response(302); self.send_header("Location", {"/file": "file:///etc/passwd"}.get(self.path, f"http://127.0.0.2:{sp}/x")); self.end_headers()
            def log_message(self, *a): pass
        self.public, self.port = serve(Public)
        real = safeget.is_public_ip
        p = mock.patch.object(safeget, "is_public_ip", lambda ip: ip == "127.0.0.1" or real(ip)); p.start(); self.addCleanup(p.stop)
        self.addCleanup(self.public.server_close); self.addCleanup(self.secret.server_close)

    def test_normal_page(self):
        self.assertEqual(server.http_get(f"http://127.0.0.1:{self.port}/ok")[0], "hello")

    def test_redirect_to_private_is_never_requested(self):
        with self.assertRaises(Exception):
            server.http_get(f"http://127.0.0.1:{self.port}/go")
        self.assertEqual(self.hits, [])

    def test_redirect_to_file(self):
        with self.assertRaises(Exception):
            server.http_get(f"http://127.0.0.1:{self.port}/file")

    def test_name_that_changes_after_the_check(self):
        answers = iter(["127.0.0.1"] + ["127.0.0.2"] * 9)
        look = lambda host, port, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (next(answers), port or 0))]
        port = self.secret.server_address[1]
        with mock.patch("socket.getaddrinfo", look):
            self.assertTrue(server.is_public_url(f"http://rebind.test:{port}/"))
            with self.assertRaises(Exception):
                server.http_get(f"http://rebind.test:{port}/")
        self.assertEqual(self.hits, [])


class Addresses(unittest.TestCase):
    def test_which_are_public(self):
        for ip in ("127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1%eth0", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "224.0.0.1", "junk"):
            self.assertFalse(safeget.is_public_ip(ip), ip)
        for ip in ("1.1.1.1", "142.250.183.14", "2606:4700:4700::1111", "64:ff9b::101:101"):
            self.assertTrue(safeget.is_public_ip(ip), ip)


class WhoMayAsk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        chats.setup()
        cls.s, cls.port = serve(server.Handler)
        cls.p = mock.patch.object(server, "ALLOWED_HOSTS", {f"127.0.0.1:{cls.port}"}); cls.p.start()

    @classmethod
    def tearDownClass(cls):
        cls.p.stop(); cls.s.server_close()

    def ask(self, path, method="GET", body=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, body, {k.replace("_", "-"): v for k, v in headers.items()})
        r = c.getresponse(); r.read(); c.close()
        return r.status

    def test_get(self):
        page = "http://localhost:8080"
        self.assertEqual(self.ask("/memory", Origin=page, Sec_Fetch_Site="cross-site"), 200)
        self.assertEqual(self.ask("/memory"), 200)                                                   # curl
        self.assertEqual(self.ask("/memory", Host=f"evil.test:{self.port}"), 403)                    # rebinding
        self.assertEqual(self.ask("/memory", Host=f"evil.test:{self.port}", Sec_Fetch_Site="same-origin"), 403)
        self.assertEqual(self.ask("/memory", Origin="https://evil.test"), 403)
        self.assertEqual(self.ask("/memory", Origin="null"), 403)                                    # sandboxed frame
        self.assertEqual(self.ask("/fetch?url=x", Sec_Fetch_Site="cross-site"), 403)                 # <img src> on a website
        self.assertEqual(self.ask("/logo?k=none", Sec_Fetch_Site="cross-site"), 404)                 # allowed through, no such logo
        self.assertNotEqual(self.ask("/oauth/mcp?state=x", Sec_Fetch_Site="cross-site"), 403)

    def test_post(self):
        ok = "http://127.0.0.1:8080"
        self.assertEqual(self.ask("/chats/info", "POST", "{}", Origin=ok), 200)
        self.assertEqual(self.ask("/chats/info", "POST", "{}"), 403)
        self.assertEqual(self.ask("/chats/info", "POST", "{}", Origin="https://evil.test"), 403)
        self.assertEqual(self.ask("/chats/info", "POST", "{}", Origin=ok, Host="evil.test"), 403)

    def test_services_behind_the_helper(self):
        self.assertTrue(safeget.from_helper({"Host": "127.0.0.1:8094"}, 8094))
        for h in ({"Host": "evil.test:8094"}, {"Host": "127.0.0.1:8094", "Origin": "https://evil.test"}, {"Host": "127.0.0.1:8094", "Sec-Fetch-Site": "cross-site"}):
            self.assertFalse(safeget.from_helper(h, 8094))


class Chats(unittest.TestCase):
    def setUp(self):
        chats.setup()
        with sqlite3.connect(chats.DB_FILE) as c:
            c.execute("DELETE FROM chats")
        c.close()

    def test_newest_wins_and_deleted_stays_deleted(self):
        chats.put({"chats": [{"id": "a", "at": 5, "title": "new"}]})
        chats.put({"chats": [{"id": "a", "at": 3, "title": "old"}]})
        self.assertEqual(chats.sync({"have": {}})["chats"][0]["title"], "new")
        chats.put({"deleted": {"a": 9}})
        chats.put({"chats": [{"id": "a", "at": 5, "title": "new"}]})
        r = chats.sync({"have": {"a": 5, "b": 1}})
        self.assertEqual((r["chats"], r["deleted"], r["want"]), ([], {"a": 9}, ["b"]))
        chats.put({"chats": [{"id": "a", "at": 10, "title": "undone"}]})
        self.assertEqual(len(chats.sync({"have": {}})["chats"]), 1)

    def test_private_file(self):
        self.assertEqual(chats.DB_FILE.stat().st_mode & 0o777, 0o600)

    def test_backups_rotate(self):
        chats.put({"chats": [{"id": "a", "at": 5, "title": "ನಮಸ್ತೆ"}]})
        for d in range(1, 11):
            chats.backup([chats.DB_FILE, "/nonexistent.db"], f"2026-01-{d:02}")
        left = sorted(p.name for p in chats.BACKUPS.glob("*"))
        self.assertEqual(left, [f"chats-2026-01-{d:02}.db" for d in range(4, 11)])
        c = sqlite3.connect(chats.BACKUPS / left[-1])
        self.assertIn("ನಮಸ್ತೆ", c.execute("SELECT data FROM chats").fetchone()[0]); c.close()
        self.assertEqual((chats.BACKUPS / left[-1]).stat().st_mode & 0o777, 0o600)


class Pictures(unittest.TestCase):
    def test_no_folder_paths_inside_pictures(self):
        f = pathlib.Path("/x/m.gguf")
        with mock.patch.object(server, "gen_files", return_value=(f, f, f)):
            for job in ({"kind": "image", "quality": "quick", "shape": next(iter(server.IMAGE_SIZES["quick"]))}, {"kind": "video", "quality": next(iter(server.VIDEO_PRESETS)), "shape": None}):
                if job["kind"] == "video":
                    job["shape"] = next(iter(server.VIDEO_PRESETS[job["quality"]]["sizes"]))
                self.assertIn("--disable-image-metadata", server._gen_cmd({"prompt": "a", "negative": "", "seed": 1, "_file": "a.png", **job}))


if __name__ == "__main__":
    unittest.main()
