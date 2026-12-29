"""Word, Excel and OpenDocument files, and the add-ons' lists."""
import hashlib
import io
import json
import os
import pathlib
import re
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import safe  # noqa: E402,F401
import extras  # noqa: E402
import office  # noqa: E402
import server  # noqa: E402

HTML = """<html><head><title>No</title><style>p{}</style></head><body><h1>Trip &amp; plan</h1><p>Some <b>bold <i>both</i></b> and <a href="https://example.org/?a=1&amp;b=2">a link</a>.</p>
<ul><li>One<ul><li>Inner</li></ul></li><li><p>Two</p></li></ul><ol><li>First</li></ol><ol><li>Again first</li></ol><pre><code>a = 1
  b = 2</code></pre><blockquote><p>Said</p></blockquote><table><thead><tr><th>Name</th><th>No</th></tr></thead><tbody><tr><td>हिन्दी</td><td>5</td></tr><tr><td>Short row</td></tr></tbody></table><hr><p>End\x0b</p></body></html>"""


class Office(unittest.TestCase):
    def test_word(self):
        z = zipfile.ZipFile(io.BytesIO(server.doc_convert("html", "docx", HTML)))
        for n in z.namelist():
            ET.fromstring(z.read(n))
        text = server._docx_text(z)
        text = text[0] if isinstance(text, tuple) else text
        for w in ("Trip & plan", "bold ", "both", "a link", "Inner", "Two", "Again first", "a = 1", "Said", "हिन्दी", "Short row", "End"):
            self.assertIn(w, text)
        x = z.read("word/document.xml").decode()
        self.assertNotIn(">No<", x.split("Name")[0])
        self.assertEqual(len(set(re.findall(r'<w:numId w:val="(\d+)"/>', x))), 3)          # bullets, and two lists that each start at 1
        self.assertIn("https://example.org/?a=1&amp;b=2", z.read("word/_rels/document.xml.rels").decode())

    def test_excel(self):
        z = zipfile.ZipFile(io.BytesIO(server.doc_convert("csv", "xlsx", 'Name,Phone,Sum\n"A, B",0070,12.5\n=1+1,<x>,-3\n')))
        for n in z.namelist():
            ET.fromstring(z.read(n))
        x = z.read("xl/worksheets/sheet1.xml").decode()
        self.assertIn("<v>12.5</v>", x)
        self.assertIn(">0070<", x)
        self.assertNotIn("<f>", x)
        self.assertEqual(office._col(27), "AB")

    def test_opendocument(self):
        ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("content.xml", f'<office:document-content {ns}><office:body><office:text><text:h text:outline-level="2">Head</text:h><text:p>One<text:s text:c="2"/>two <text:span>three</text:span></text:p><table:table><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell table:number-columns-repeated="900"/></table:table-row></table:table></office:text></office:body></office:document-content>')
        with mock.patch.object(server, "DOCS_DIR", pathlib.Path(tempfile.mkdtemp())):
            did = server.doc_extract("x.odt", b.getvalue())["id"]
            self.assertEqual(server.doc_get(did)["text"], "## Head\nOne  two three\na")


class Extras(unittest.TestCase):
    def test_everything_is_pinned(self):
        for n in ("search", "speech", "browser"):
            t = (extras.LOCKS / f"{n}.txt").read_text()
            for block in re.split(r"\n(?=\S)", t.strip()):
                self.assertRegex(block, r"^[\w.\-\[\]]+==[^\s;]+[\s\S]*--hash=sha256:[0-9a-f]{64}")
        for f in extras.VOICES["speech"] + extras.VOICES["voices"]:
            self.assertRegex(f["sha256"], "^[0-9a-f]{64}$")
            self.assertTrue(f["url"].startswith("https://") and not f["to"].startswith("/") and ".." not in f["to"])

    def test_download_is_checked_and_continues(self):
        d, data, asked = pathlib.Path(tempfile.mkdtemp()), os.urandom(700_000), []

        class R(io.BytesIO):
            status = 200

        def opener(req, timeout):
            asked.append(req.headers.get("Range"))
            n = int(req.headers["Range"][6:-1]) if req.headers.get("Range") else 0
            r = R(data[n:])
            r.status = 206 if n else 200
            return r
        f = {"url": "https://x.example/a", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        with mock.patch("urllib.request.urlopen", opener):
            (d / "a.part").write_bytes(data[:1000])
            extras._get(f, d / "a", {}, lambda n: None)
            self.assertEqual((d / "a").read_bytes(), data)
            self.assertEqual(asked, ["bytes=1000-"])
            with self.assertRaises(RuntimeError):
                extras._get({**f, "sha256": "0" * 64}, d / "b", {}, lambda n: None)
            self.assertEqual(sorted(p.name for p in d.iterdir()), ["a"])
            with self.assertRaises(extras.Stopped):
                extras._get(f, d / "c", {"stop": True}, lambda n: None)

    def test_status_while_working(self):
        with mock.patch.dict(extras._jobs, {"search": {"busy": True, "stage": "x", "error": "", "share": None, "_p": object(), "stop": True}}):
            self.assertEqual(json.loads(json.dumps(extras.status()))["search"]["stage"], "x")

    def test_search_falls_back(self):
        with mock.patch.object(extras, "search_url", lambda: ""), mock.patch.object(server, "search_ddg", side_effect=RuntimeError("no")), mock.patch.object(server, "search_wiki", lambda q, n: [{"title": "W"}]):
            self.assertEqual(server.search("x"), [{"title": "W"}])
        self.assertNotIn("bing,yahoo", pathlib.Path(server.__file__).read_text())


if __name__ == "__main__":
    unittest.main()
