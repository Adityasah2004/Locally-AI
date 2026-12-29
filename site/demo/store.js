/* Chats are saved on disk by the tools helper (~/AI/chats.db). localStorage is only a quick copy: it holds a few MB,
   so when it is full the oldest chats that are already on disk leave it. "at" is when a chat last changed; the newest wins. */
const Store = (() => {
  const KEY = "lai.chats", GONE = "lai.deleted", url = `http://127.0.0.1:${(+location.port || 8080) + 10}/chats/`;
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const seen = new Map(), onDisk = new Map();            // id -> its text when last looked at / the "at" that is on disk
  const text = (c) => { const { at, ...rest } = c; return JSON.stringify(rest); };
  let gone = read(GONE, {}), list = () => [], busy = false, again = false, ready = false, warned = false;

  const post = async (op, body) => {
    const r = await fetch(url + op, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.status);
    return j;
  };
  const load = () => { const l = read(KEY, []); for (const c of l) { c.at = c.at || 1; seen.set(c.id, text(c)); } return l; };

  /* The quick copy. False when something that isn't on disk yet doesn't fit. */
  function cache() {
    let keep = [...list()];
    for (;;) {
      try { localStorage.setItem(KEY, JSON.stringify(keep)); return true; }
      catch {
        const i = keep.findLastIndex(c => onDisk.get(c.id) === c.at);
        if (i < 0) return false;
        keep.splice(i, 1);
      }
    }
  }
  function warn(on) {
    if (on === warned) return; warned = on;
    if (on && window.wsToast) wsToast("New messages aren't being saved: browser storage is full and the tools helper isn't running. Close Locally AI and open it again");
  }
  async function flush() {
    if (!ready) return;                                  // not before the first look at what's on disk
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        const changed = list().filter(c => onDisk.get(c.id) !== c.at).map(c => ({ ...c })), deleted = { ...gone };
        if (!changed.length && !Object.keys(deleted).length) break;
        await post("put", { chats: changed, deleted });
        for (const c of changed) onDisk.set(c.id, c.at);
        for (const id in deleted) if (gone[id] === deleted[id]) delete gone[id];
        try { localStorage.setItem(GONE, JSON.stringify(gone)); } catch {}
      } while (again);
      warn(!cache());
    } catch { warn(!cache()); }
    finally { busy = false; }
  }
  function save() {
    for (const c of list()) { const t = text(c); if (seen.get(c.id) !== t) { c.at = Math.max(Date.now(), (c.at || 0) + 1, (gone[c.id] || 0) + 1); seen.set(c.id, t); delete gone[c.id]; } }
    const fits = cache(); if (!fits && !ready) warn(true);
    flush();
  }
  function remove(chats) {
    for (const c of chats) { gone[c.id] = Math.max(Date.now(), (c.at || 0) + 1); seen.delete(c.id); onDisk.delete(c.id); }
    try { localStorage.setItem(GONE, JSON.stringify(gone)); } catch {}
  }
  const byAge = (l) => l.map((c, i) => [c, i, parseInt(c.id, 36) || 0]).sort((a, b) => b[2] - a[2] || a[1] - b[1]).map(x => x[0]);

  /* Newer copies replace ours; skip is the chat being answered right now. */
  function merge(mine, theirs, deleted, skip) {
    const m = new Map(mine.map(c => [c.id, c])); let added = false;
    for (const c of theirs) {
      const o = m.get(c.id); if (c.id === skip || (gone[c.id] || 0) >= (c.at || 1)) continue;
      if (!o) added = true; else if ((o.at || 1) >= (c.at || 1)) continue;
      m.set(c.id, c); seen.set(c.id, text(c));
    }
    for (const id in deleted) if (id !== skip && m.has(id) && (m.get(id).at || 1) <= deleted[id]) { m.delete(id); seen.delete(id); }
    const out = [...m.values()]; return added ? byAge(out) : out;
  }
  async function pull(skip) {
    const have = Object.fromEntries(list().map(c => [c.id, c.at || 1])), r = await post("sync", { have }), want = new Set(r.want);
    for (const id in have) if (!want.has(id)) onDisk.set(id, have[id]);
    for (const c of r.chats) onDisk.set(c.id, c.at);
    ready = true;
    return merge(list(), r.chats, r.deleted, skip);
  }
  return { load, save, flush, remove, merge, pull, info: () => post("info", {}), cached: () => { const l = read(KEY, []); l.forEach(c => { c.at = c.at || 1; }); return l; },
    deleted: () => read(GONE, {}), use: (fn) => { list = fn; }, get ready() { return ready; } };
})();
