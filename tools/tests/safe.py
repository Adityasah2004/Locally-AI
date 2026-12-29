"""Imported first by every test: all data goes to a temporary folder, never to the person's own."""
import atexit
import os
import pathlib
import shutil
import sys
import tempfile

if "LAI_TEST_DIR" not in os.environ:
    os.environ["LAI_TEST_DIR"] = tempfile.mkdtemp(prefix="lai-test-")
    atexit.register(shutil.rmtree, os.environ["LAI_TEST_DIR"], ignore_errors=True)
TMP = pathlib.Path(os.environ["LAI_TEST_DIR"])
os.environ.update(LAI_CHATS_DB=str(TMP / "chats.db"), LAI_BACKUPS=str(TMP / "backups"), LAI_PLANNER_DB=str(TMP / "planner.db"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import chats  # noqa: E402
import planner  # noqa: E402

for p in (chats.DB_FILE, chats.BACKUPS, planner.DB_FILE):
    if TMP not in pathlib.Path(p).parents:
        raise SystemExit(f"Tests stopped: they would have used {p}")
