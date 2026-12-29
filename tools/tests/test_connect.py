"""Mail accounts, the models folder and the live readings, without going online."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import threading
import unittest

TMP = pathlib.Path(tempfile.mkdtemp())
TOOLS = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import safe  # noqa: E402,F401
import mailer as M  # noqa: E402
import system  # noqa: E402


class Mail(unittest.TestCase):
    def test_app_password(self):
        conn, old = {"gmail": {"address": "a@gmail.com", "app_password": "x" * 16}}, M._ext.copy()
        M.setup(load=lambda: json.loads(json.dumps(conn)), save=lambda c: (conn.clear(), conn.update(c)), lock=threading.Lock())
        try:
            self.assertEqual(M.account("gmail")["password"], "x" * 16)
            M.gmail_remove()
            self.assertEqual(M.accounts(), [])
        finally:
            M._ext.clear()
            M._ext.update(old)


class Folder(unittest.TestCase):
    """Run as the installed app, in a process of its own: the paths are read when the program starts."""
    def run_in(self, home, code):
        r = subprocess.run([sys.executable, "-c", f"import sys; sys.path.insert(0, {str(TOOLS)!r})\n" + code], capture_output=True, text=True, timeout=60,
                           env={**os.environ, "LAI_HOME": str(home), "LAI_PORT": "45080", "LAI_PLANNER_DB": str(home / "planner.db"), "HOME": str(home)})
        self.assertEqual(r.returncode, 0, r.stderr[-800:])
        return r.stdout.split("\n")[:-1]

    def setUp(self):
        self.home = pathlib.Path(tempfile.mkdtemp())
        self.mine = pathlib.Path(tempfile.mkdtemp())
        (self.home / "models/stt").mkdir(parents=True)
        (self.home / "models/stt/old").write_text("x")

    def test_choice_and_fallback(self):
        code = "import paths; print(paths.models_dir()); print(paths.model_file('stt/old')); print(paths.model_file('stt/new'))"
        self.assertEqual(self.run_in(self.home, code)[0], str(self.home / "models"))
        (self.home / "app.json").write_text(json.dumps({"models": str(self.mine)}))
        self.assertEqual(self.run_in(self.home, code), [str(self.mine), str(self.home / "models/stt/old"), str(self.mine / "stt/new")])
        for bad in ("{", "[]", '{"models": 5}', '{"models": "not/full"}'):
            (self.home / "app.json").write_text(bad)
            self.assertEqual(self.run_in(self.home, code)[0], str(self.home / "models"), bad)

    def test_models_in_the_chosen_folder_are_offered(self):
        (self.home / "app.json").write_text(json.dumps({"models": str(self.mine)}))
        for d in ("chat", "image-parts"):
            (self.mine / d).mkdir()
            (self.mine / d / "tiny-model.gguf").write_bytes(b"GGUF" + (3).to_bytes(4, "little") + bytes(16))
        out = self.run_in(self.home, "import planner as P, installer as I, firstrun as F, json\nP.setup(start_clock=False)\nprint(I.config()['install_dir'])\nprint(json.dumps([[f['path'], f['app']] for f in F.found()['files']]))")
        self.assertEqual(out[0], str(self.mine))
        self.assertEqual(json.loads(out[1]), [[str(self.mine / "chat/tiny-model.gguf"), "Your models folder"]])


class Computer(unittest.TestCase):
    def test_now(self):
        n = system.now()
        self.assertTrue(0 <= n["cpu"]["use"] <= 100)
        self.assertTrue(0 < n["ram"]["used"] < n["ram"]["total"])

    def test_log_names(self):
        with self.assertRaises(ValueError):
            system.log("../../etc/passwd")


if __name__ == "__main__":
    unittest.main()
