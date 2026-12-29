"""Chats on disk (~/AI/chats.db), and a daily copy of the app's databases in ~/AI/backups.

The page keeps a quick copy in the browser, but that is limited to a few MB and is lost when site data is
cleared. This file is the full copy. Each chat has "at", the time it last changed; the newest one wins.
A deleted chat leaves its id and time behind, so another browser can't bring it back.
"""
import datetime as dt
import json
import os
import pathlib
import re
import sqlite3
import threading
import time

import paths

ROOT = paths.ROOT
DB_FILE = pathlib.Path(os.environ.get("LAI_CHATS_DB") or ROOT / "chats.db")
BACKUPS = pathlib.Path(os.environ.get("LAI_BACKUPS") or ROOT / "backups")
KEEP = 7                                  # daily copies kept of each database
MAX_BODY = 150_000_000
_lock = threading.RLock()


class _Conn(sqlite3.Connection):
    def __exit__(self, *a):
        try:
            return super().__exit__(*a)
        finally:
            self.close()


def _db():
    return sqlite3.connect(DB_FILE, timeout=15, factory=_Conn)


def setup():
    os.close(os.open(DB_FILE, os.O_RDWR | os.O_CREAT, 0o600))
    os.chmod(DB_FILE, 0o600)
    with _lock, _db() as c:
        c.execute("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT)")     # data is NULL once deleted


def _id(v):
    v = str(v or "")
    if not re.fullmatch(r"[\w-]{1,64}", v):
        raise ValueError("bad chat id")
    return v


def _at(v):
    return max(1, min(int(v or 1), int(time.time() * 1000) + 86_400_000))      # a wrong clock can't block later changes for good


_PUT = "INSERT INTO chats(id, at, data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at, data=excluded.data WHERE excluded.at >= chats.at"


def put(d):
    """{"chats": [...], "deleted": {id: at}} -> {"saved": [ids]}"""
    rows = [(_id(c.get("id")), _at(c.get("at")), json.dumps(c, ensure_ascii=False)) for c in d.get("chats") or []]
    rows += [(_id(k), _at(v), None) for k, v in (d.get("deleted") or {}).items()]
    with _lock, _db() as c:
        c.executemany(_PUT, rows)
    return {"saved": [r[0] for r in rows]}


def sync(d):
    """{"have": {id: at}} -> chats that are newer or missing there, what was deleted, and the ids wanted from there."""
    have = {_id(k): int(v or 1) for k, v in (d.get("have") or {}).items()}
    with _lock, _db() as c:
        meta = {i: (at, gone) for i, at, gone in c.execute("SELECT id, at, data IS NULL FROM chats")}
        send = [i for i, (at, gone) in meta.items() if not gone and at > have.get(i, 0)]
        chats = [json.loads(c.execute("SELECT data FROM chats WHERE id=?", (i,)).fetchone()[0]) for i in send]
    return {"chats": chats, "deleted": {i: at for i, (at, gone) in meta.items() if gone and i in have and at >= have[i]},
            "want": [i for i, at in have.items() if i not in meta or at > meta[i][0]]}


def info(_=None):
    with _lock, _db() as c:
        n = c.execute("SELECT COUNT(*) FROM chats WHERE data IS NOT NULL").fetchone()[0]
    copies = sorted(BACKUPS.glob("chats-*.db"))
    return {"count": n, "bytes": DB_FILE.stat().st_size, "file": str(DB_FILE), "backups": str(BACKUPS), "last": copies[-1].stem[6:] if copies else ""}


OPS = {"put": put, "sync": sync, "info": info}


def handle(op, data):
    f = OPS.get(op)
    if not f:
        raise ValueError("unknown chats request")
    return f(data if isinstance(data, dict) else {})


# ---------------- daily copies ----------------
def backup(files, day=None):
    """A consistent copy of each database, once a day; the newest KEEP stay."""
    day = day or dt.date.today().isoformat()
    BACKUPS.mkdir(mode=0o700, parents=True, exist_ok=True)
    made = []
    for f in map(pathlib.Path, files):
        out = BACKUPS / f"{f.stem}-{day}.db"
        if f.exists() and not out.exists():
            tmp = out.with_suffix(".tmp")
            tmp.unlink(missing_ok=True)
            os.close(os.open(tmp, os.O_WRONLY | os.O_CREAT, 0o600))
            src, dst = sqlite3.connect(f, timeout=15), sqlite3.connect(tmp)
            try:
                src.backup(dst)
                ok = dst.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            finally:
                src.close()
                dst.close()
            if not ok:                       # never let a damaged copy push out good ones
                tmp.unlink()
                continue
            os.replace(tmp, out)
            made.append(out)
        copies = sorted(p for p in BACKUPS.glob(f"{f.stem}-*.db") if re.fullmatch(re.escape(f.stem) + r"-\d{4}-\d\d-\d\d", p.stem))
        for old in copies[:-KEEP]:
            old.unlink()
    return made


def start_backups(files):
    def loop():
        while True:
            try:
                backup(files)
            except (OSError, sqlite3.Error) as e:
                print("backup failed:", e, flush=True)
            time.sleep(3600)
    threading.Thread(target=loop, daemon=True).start()
