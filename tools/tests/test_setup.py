"""The setup guide: python3 -m unittest discover -s ~/AI/tools/tests"""
import hashlib
import json
import os
import pathlib
import struct
import sys
import tempfile
import unittest

TMP = pathlib.Path(tempfile.mkdtemp())
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import safe  # noqa: E402,F401
import firstrun as F  # noqa: E402
import installer as I  # noqa: E402
import planner as P  # noqa: E402

G = 1e9


def hw(ram, vram=0):
    return {"ram": ram * 2**30 * 0.95, "vram": vram * 2**30, "max_model": F.budget(ram * 2**30 * 0.95, vram * 2**30)}


def gguf(path, name="Test", arch="qwen3", pad=5000):
    s = lambda t: struct.pack("<Q", len(t)) + t.encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"GGUF" + struct.pack("<IQQ", 3, 0, 2) + b"".join(s(k) + struct.pack("<I", 8) + s(v) for k, v in (("general.architecture", arch), ("general.name", name))) + b"\0" * pad)
    return path


class Cards(unittest.TestCase):
    def test_own_card_first(self):
        c = F.parse_cards("Available devices:\n  Vulkan0: AMD Radeon Graphics (RADV RENOIR) (8181 MiB, 6938 MiB free)\n  Vulkan1: NVIDIA GeForce GTX 1650 (4342 MiB, 3861 MiB free)\n")
        self.assertEqual([(x["device"], x["own"]) for x in c], [("Vulkan1", True), ("Vulkan0", False)])

    def test_kinds(self):
        for line, own in (("AMD Radeon RX 6700 XT (RADV NAVI22)", True), ("AMD Radeon 780M Graphics (RADV PHOENIX)", False), ("Intel(R) Arc(TM) A770 Graphics (DG2)", True), ("Intel(R) Iris(R) Xe Graphics (TGL GT2)", False), ("Intel(R) Arc(TM) Graphics (MTL)", False), ("Intel(R) UHD Graphics 620 (KBL GT2)", False)):
            c = F.parse_cards(f"  Vulkan0: {line} (8000 MiB, 7000 MiB free)")
            self.assertEqual(c[0]["own"], own, line)

    def test_software_only(self):
        self.assertEqual(F.parse_cards("  Vulkan0: llvmpipe (LLVM 19.1.0, 256 bits) (15000 MiB, 14000 MiB free)"), [])


class Bundles(unittest.TestCase):
    def test_every_size_gets_something_that_fits(self):
        for ram, vram in ((4, 0), (8, 0), (8, 4), (16, 0), (16, 4), (16, 8), (32, 0), (32, 12), (64, 24)):
            h = hw(ram, vram)
            b = F.bundle(h, 500 * G)
            print(f"\n  {ram} GB RAM, {vram} GB card -> {b}", end="")
            if ram >= 8:
                self.assertTrue(b, (ram, vram))
            for k in b:
                self.assertLessEqual(F.MODELS[k][3] + F.MODELS[k][4], h["max_model"])

    def test_small_disk(self):
        for free in (3, 6, 9, 20):
            self.assertLessEqual(sum(F.MODELS[k][3] + F.MODELS[k][4] for k in F.bundle(hw(32, 12), free * G)), max(0, (free - 4) * G))


class Found(unittest.TestCase):
    def setUp(self):
        self.home = pathlib.Path(tempfile.mkdtemp())
        self.old, self.o2, self.i2, self.dd = F.APPS, F.OLLAMA, I.INI, I.default_dir
        I.default_dir = lambda: self.home / "models"
        F.APPS, F.OLLAMA, I.INI = {"LM Studio": (str(self.home / "lms"),)}, (str(self.home / "ollama"),), self.home / "models.ini"
        with P._lock, P._db() as c:
            c.executescript(P.SCHEMA + I.SCHEMA)

    def tearDown(self):
        F.APPS, F.OLLAMA, I.INI, I.default_dir = self.old, self.o2, self.i2, self.dd

    def test_finds_and_names(self):
        gguf(self.home / "lms/pub/Repo/Cool-7B-Q4_K_M.gguf")
        gguf(self.home / "lms/pub/Emb/nomic-embed-text.gguf", arch="nomic-bert")
        (self.home / "lms/broken.gguf").write_bytes(b"nope")
        raw = gguf(self.home / "x.gguf", pad=6000).read_bytes()
        dg = "sha256-" + hashlib.sha256(raw).hexdigest()
        (self.home / "ollama/blobs").mkdir(parents=True)
        (self.home / "ollama/blobs" / dg).write_bytes(raw)
        m = self.home / "ollama/manifests/registry.ollama.ai/library/llama9/8b"
        m.parent.mkdir(parents=True)
        m.write_text(json.dumps({"layers": [{"mediaType": "application/vnd.ollama.image.model", "digest": dg.replace("-", ":")}]}))
        f = F.found()["files"]
        self.assertEqual([(x["app"], x["name"]) for x in f], [("LM Studio", "Cool-7B-Q4_K_M"), ("Ollama", "llama9 8b")])

    def test_only_found_files_can_be_added(self):
        self.assertEqual(F.use({"paths": ["/etc/passwd", "~/.ssh/id_rsa"]})["jobs"], [])

    def test_terms_before_finish(self):
        P.set_setting("setup", {"step": 0, "done": False})
        with self.assertRaises(ValueError):
            F.state({"done": True})
        self.assertTrue(F.state({"terms": "1", "done": True})["done"])


if __name__ == "__main__":
    unittest.main()
