/* Overview, Calendar, Notes, Scheduled tasks, Inbox and Compare. Loaded after the main script in index.html and uses its helpers
   ($, el, btn, tgl, row, picker, md, models, …). Data lives in ~/AI/planner.db through the tools helper. */
(() => {
const post = async (path, data = {}) => {
  let j;
  try { j = await (await fetch(TOOLS_API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })).json(); }
  catch { throw new Error("The tools helper isn't running. Close Locally AI and open it again"); }
  if (j.error) throw new Error(j.error.replace(/^\w+Error: /, "").replace(/^unknown planner request$/i, "The tools helper is still the old version. Close Locally AI and open it again"));
  return j;
};
const P = (op, data) => post("/planner/" + op, data);
const conns = async () => { try { return await (await fetch(TOOLS_API + "/connectors")).json(); } catch { throw new Error("The tools helper isn't running. Close Locally AI and open it again"); } };
const svg = (p) => `<svg class="i" viewBox="0 0 24 24">${p}</svg>`;
const PAGES = {
  overview: { label: "Overview", icon: '<path d="M4 5h16M4 10h9M4 15h9M4 20h9M17 10h3v10h-3z"/>', draw: drawOverview },
  calendar: { label: "Calendar", icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', draw: drawCalendar },
  inbox: { label: "Inbox", icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>', draw: drawInbox },
  notes: { label: "Notes", icon: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7"/>', draw: drawNotes },
  tasks: { label: "Scheduled", icon: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M5 3L2 6M19 3l3 3"/>', draw: drawTasks },
  compare: { label: "Models", icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>', draw: drawCompare },
  market: { label: "Apps", icon: '<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/><path d="M16.500 3.500v7M13 7h7"/>', draw: drawMarket },
};
let page = null, drawNo = 0, timer = 0;
const X = '<path d="M6 6l12 12M18 6L6 18"/>';

/* ---------- shell ---------- */
for (const [k, d] of Object.entries(PAGES)) {
  const b = el("button"); b.dataset.p = k; b.innerHTML = `${svg(d.icon)}<span class="lb">${d.label}</span>`;
  b.onclick = (e) => { if (k === "notes") { flushNote(); note = null; } open(k); if (e.detail) b.blur(); }; $("wsNav").appendChild(b);
}
function open(k) {
  closeSettings();
  flushNote(); if (typeof closeCanvas === "function") closeCanvas();
  page = k; sessionStorage.setItem("lai.ws", k);
  document.body.classList.add("ws-open"); $("ws").hidden = false; paintNav(); draw();
}
window.wsClose = () => {
  if (!page) return;
  flushNote(); page = null; clearTimeout(timer); sessionStorage.removeItem("lai.ws");
  document.body.classList.remove("ws-open"); $("ws").hidden = true; paintNav();
};
window.wsRefresh = () => { badges(); if (page === "calendar" || page === "overview" || (page === "notes" && !noteDirty)) draw(); };
const typing = () => page && $("ws").contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !/^(checkbox|file)$/.test(document.activeElement.type) || !!(page && document.activeElement && document.activeElement.isContentEditable);
window.wsBusy = () => noteDirty || !!noteAI || ov.busy.size > 0 || !!cmp.ctl || !!document.querySelector(".ws-dlg.open") || !!typing() || !!(reply && reply.body);
function paintNav() { if (page) $("chatNav").removeAttribute("aria-current"); else $("chatNav").setAttribute("aria-current", "page"); $("wsNav").querySelectorAll("button").forEach(b => { b.classList.toggle("on", b.dataset.p === page); if (b.dataset.p === page) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); }
/* Remembers which control had the focus, so the keyboard stays in place when a page is redrawn. */
function focusMark() {
  const a = document.activeElement, w = $("ws"); if (!a || !w.contains(a) || a === document.body) return () => {}; const key = (x) => x.tagName + "|" + (x.getAttribute("aria-label") || x.textContent.slice(0, 40)), k = key(a), n = [...w.querySelectorAll(a.tagName)].filter(x => key(x) === k).indexOf(a);
  return () => { if (document.activeElement && document.activeElement !== document.body) return; const x = [...w.querySelectorAll(a.tagName)].filter(y => key(y) === k)[Math.max(0, n)]; if (x) x.focus({ preventScroll: true }); };
}
/* A page draws into a fresh container; if a newer draw started meanwhile, the old one is dropped. Scroll positions are kept. */
async function draw() {
  clearTimeout(timer);
  const mine = ++drawNo, k = page, box = el("div"); box.style.cssText = "display:contents"; box.dataset.p = k;
  const h = el("header", "ws-head"), body = el("div", "ws-body"), t = el("div", "ttl"); t.append(el("h2", null, PAGES[k].label)); h.appendChild(t); box.append(h, body);
  const cur = $("ws").firstElementChild, slow = cur && cur.dataset.p === k ? 0 : setTimeout(() => { if (mine !== drawNo || page !== k) return; const w = el("div"); w.style.cssText = "display:contents"; const hh = el("header", "ws-head"), tt = el("div", "ttl"); tt.append(el("h2", null, PAGES[k].label)); hh.appendChild(tt); const bb = el("div", "ws-body"); bb.append(waitBar()); w.append(hh, bb); $("ws").dataset.p = k; $("ws").replaceChildren(w); }, 90);
  try { await PAGES[k].draw(h, body); } catch (e) { body.innerHTML = ""; const m = el("div", "ws-empty"); m.append(el("h3", null, "This page couldn't load"), el("p", null, e.message), btn("Try again", "", draw)); body.appendChild(m); }
  clearTimeout(slow); if (mine !== drawNo || page !== k) return; const back = focusMark();
  const old = $("ws").firstElementChild, keep = old && old.dataset.p === k && (old.dataset.v || "") === (box.dataset.v || "") ? [...old.querySelectorAll(".ws-body,[data-keep]")].map(x => [x.dataset.keep || "", x.scrollTop]) : [];
  $("ws").dataset.p = k; $("ws").replaceChildren(box);
  for (const [key, y] of keep) { const x = key ? box.querySelector(`[data-keep="${key}"]`) : body; if (x) x.scrollTop = y; }
  if (box._after) box._after(); back(); slideSegs(box);
}
/* Redraws with the clicked thing growing into its page (and back). Plain redraw where that isn't supported or motion is reduced. */
function morph(from, fn) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return fn(); if (from) from.style.viewTransitionName = "sheet"; const t = document.startViewTransition(fn); t.finished.finally(() => document.querySelectorAll("[style*=view-transition-name]").forEach(x => { x.style.viewTransitionName = ""; })).catch(() => {}); return t.updateCallbackDone;
}
const ARROW = '<path d="M12 19V5M6 11l6-6 6 6"/>', BACK = '<path d="M15 5l-7 7 7 7"/>';
/* A toolbar that floats over the bottom of the page */
function floatBar(body, ...parts) { const d = el("div", "dock"), b = el("div", "fbar"); b.append(...parts.filter(Boolean)); d.appendChild(b); body.after(d); body.classList.add("docked"); return d; }
function tagHue(t) { const known = { overview: 24, scheduled: 215, chat: 150 }, k = (t || "").toLowerCase(); if (!k) return null; if (k in known) return known[k]; let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 997; return [340, 48, 185, 275, 95, 5, 165, 310, 70][h % 9]; }
const subtitle = (h, text) => h.querySelector(".ttl").appendChild(el("div", "sub", text));
async function badges() {
  try {
    const s = await P("summary"), set = (k, n, tip) => { const b = $("wsNav").querySelector(`[data-p=${k}]`); let t = b.querySelector(".badge"); if (!n) { if (t) t.remove(); return; } if (!t) b.appendChild(t = el("span", "badge")); t.textContent = n; t.setAttribute("aria-label", tip); };
    set("calendar", s.due_todos, `${s.due_todos} to-dos due`); set("tasks", s.new_results, `${s.new_results} new results`);
  } catch { /* helper offline: the footer already says so */ }
}
/* Buttons of which one is on. In "segs" the highlight slides to the clicked one straight away, before the page has redrawn. */
function seg2(cls, opts, value, fn, label) {
  const g = el("div", cls); g.setAttribute("role", "group"); g.setAttribute("aria-label", label); const slide = cls === "segs"; if (slide) g.appendChild(el("i", "seg-on"));
  for (const [v, text, n] of opts) { const b = el("button", null, text); if (n != null) b.appendChild(el("small", null, n)); b.setAttribute("aria-pressed", String(v === value)); b.onclick = () => { g.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); if (slide) moveThumb(g, true); fn(v); }; g.appendChild(b); } return g;
}
function moveThumb(g, go) { const t = g.querySelector(".seg-on"), b = g.querySelector('[aria-pressed="true"]'); if (!t || !b || !b.offsetWidth) return; t.style.transition = go ? "" : "none"; t.style.transform = `translateX(${b.offsetLeft}px)`; t.style.width = b.offsetWidth + "px"; if (!go) { void t.offsetWidth; t.style.transition = ""; } g.classList.add("set"); }
const slideSegs = (root) => root.querySelectorAll(".segs").forEach(g => moveThumb(g, false)); addEventListener("resize", () => slideSegs(document));
/* A small menu that opens from a button. items: [label, fn, "danger"?] */
const pop = el("div", "menu ws-pop"); pop.setAttribute("role", "menu"); document.body.appendChild(pop);
function moreButton(items, label = "More", path = '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>') {
  const b = el("button", "icon-btn picker-like"); b.innerHTML = svg(path); b.title = label; b.setAttribute("aria-label", label); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
  b.onclick = (e) => {
    e.stopPropagation(); const was = pop.classList.contains("open") && pop._for === b; closeMenus(); if (was) return; pop._for = b; pop.replaceChildren(...items().filter(Boolean).map(([t, fn, cls]) => { const x = el("button", "menu-item " + (cls || ""), t); x.setAttribute("role", "menuitem"); x.onclick = () => { closeMenus(); b.setAttribute("aria-expanded", "false"); fn(); }; return x; }));
    b.setAttribute("aria-expanded", "true"); placeMenu(pop, b); const r = b.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + "px"; pop.style.transformOrigin = `100% ${pop.offsetTop > r.top ? "0" : "100%"}`; if (!e.detail) pop.firstElementChild.focus(); };
  return b;
}
pop.onkeydown = (e) => { const l = [...pop.children], i = l.indexOf(document.activeElement); if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length].focus(); } if (e.key === "Escape" && pop._for) { pop._for.setAttribute("aria-expanded", "false"); pop._for.focus(); } };
document.addEventListener("click", () => { if (pop._for && !pop.classList.contains("open")) pop._for.setAttribute("aria-expanded", "false"); });
function section(title, ...right) { const s = el("section"), h = el("header"); h.append(el("h3", null, title), ...right.filter(Boolean)); s.appendChild(h); return s; }
function link(text, fn) { const b = el("button", "link", text); b.onclick = fn; return b; }
function ext(url, text) { const a = el("a", null, text); a.href = /^https?:\/\//i.test(url) ? url : "#"; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }
/* Small actions inside a page: run, redraw, and show a problem in `err`. */
const doer = (err) => (fn, redraw = true) => async (ev) => { const b = ev && ev.currentTarget; if (b && "disabled" in b) b.disabled = true; err.textContent = ""; try { await fn(); badges(); if (redraw) draw(); } catch (e) { err.textContent = e.message; } finally { if (b && "disabled" in b) b.disabled = false; } };
const errBox = () => { const e = el("div", "ws-err"); e.setAttribute("role", "alert"); return e; };
/* A short message at the bottom with one action, e.g. Undo. */
function toast(text, label, fn) {
  const old = document.querySelector(".ws-toast"); if (old) old.remove(); const t = el("div", "ws-toast"); t.setAttribute("role", "status"); t.append(el("span", null, text)); const gone = () => { t.classList.add("out"); setTimeout(() => t.remove(), 180); }; let end = setTimeout(gone, 7000); t.onpointerenter = () => clearTimeout(end); t.onpointerleave = () => { end = setTimeout(gone, 3000); };
  if (label) t.append(link(label, async () => { clearTimeout(end); gone(); await fn(); })); document.body.appendChild(t);
}
const waitBar = () => { const b = el("div", "bar-run wait"); b.appendChild(el("i")); return b; };
function dialog(title, build) {
  const w = el("div", "modalwrap ws-dlg open"), d = el("div", "dialog"); d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", title);
  d.appendChild(el("h3", null, title)); w.appendChild(d); document.body.appendChild(w);
  const from = document.activeElement, close = () => { w.classList.remove("open"); };
  new MutationObserver(() => { if (!w.classList.contains("open") && !w._out) { w._out = true; setTimeout(() => w.remove(), 160); if (from && from.isConnected) from.focus(); } }).observe(w, { attributes: true });   // Escape removes "open" too
  const err = el("div", "ws-err"); err.setAttribute("role", "alert");
  const attempt = (fn) => async (ev) => { const b = ev && ev.currentTarget; err.textContent = ""; if (b) b.disabled = true; try { await fn(); } catch (e) { err.textContent = e.message; } finally { if (b) b.disabled = false; } };
  build(d, close, attempt, err);
  const f = d.querySelector("input:not([type=checkbox]), textarea"); if (f) f.focus();
  return close;
}
let uid = 0;
function labelled(d, text, input) { const l = el("label", null, text); input.id = input.id || "wsf" + ++uid; l.htmlFor = input.id; d.append(l, input); return input; }
function inp(type, value, ph) { const i = el(type === "area" ? "textarea" : "input"); if (type !== "area") i.type = type; i.value = value || ""; if (ph) i.placeholder = ph; return i; }
function check(text, on) { const l = el("label", "ck"), i = el("input"); i.type = "checkbox"; i.checked = !!on; l.append(i, text); l.box = i; return l; }
function mbtn(text, cls, fn) { const b = el("button", "btn " + (cls || ""), text); b.onclick = fn; return b; }
function icon(path, title, fn) { const b = el("button", "icon-btn"); b.title = title; b.setAttribute("aria-label", title); b.innerHTML = svg(path); b.onclick = fn; return b; }

/* ---------- dates (all local) ---------- */
const p2 = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const day = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const when = (s) => new Date(s.length > 10 ? s : s + "T00:00");
const fmt = (d, o) => d.toLocaleDateString("en-IN", o);
const clock = (d) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
function nice(ts) { const d = new Date(ts * 1000), t = ymd(new Date()); return (ymd(d) === t ? "today" : ymd(d) === ymd(plus(new Date(), 1)) ? "tomorrow" : ymd(d) === ymd(plus(new Date(), -1)) ? "yesterday" : fmt(d, { weekday: "short", day: "numeric", month: "short" })) + ", " + clock(d); }

function ago(ts) { const m = (Date.now() / 1000 - ts) / 60; return m < 1.5 ? "just now" : m < 60 ? `${Math.round(m)} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? "" : "s"} ago` : nice(ts); }
const evTime = (e) => e.all_day ? "All day" : `${clock(when(e.start))} – ${clock(when(e.end))}`;

/* ---------- overview ---------- */
const ov = { kind: "all", topic: "", page: 1, open: new Set(), busy: new Set(), hid: new Set(), expl: {} };
const UP = '<path d="M7 11v9H4v-9zM7 11l4-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/>', DOWN = '<path d="M17 13V4h3v9zM17 13l-4 8a2.5 2.5 0 0 1-2.5-2.5V15H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17"/>';
/* The row of actions under an item, the explanation it opens, and the "hidden" line after "not interested". `box` is the item's element. */
function itemActions(i, box, err) {
  const row = el("div", "act"), out = el("div", "expl"); out.setAttribute("aria-live", "polite");
  const say = (label, text) => { if (text) { const p = el("p"); p.append(el("b", null, label + " "), text); out.appendChild(p); } };
  const paint = () => {
    const x = ov.expl[i.id] || i.expl, open = ov.open.has(i.id), busy = ov.busy.has(i.id); out.replaceChildren(); out.hidden = !open; box.classList.toggle("opened", open); ex.textContent = open && !busy ? "Close" : "Explain"; ex.setAttribute("aria-expanded", String(open)); if (!open) return;
    if (busy) out.append(el("p", "quiet", "Your model is reading the page. This takes up to a minute."), waitBar());
    else if (x && x.error) out.append(el("p", "ws-err", x.error)); else if (x) { say("What it is.", x.what); say("Why it could matter.", x.why); say("Watch out for.", x.limits); const f = (x.from || []).filter(y => y.url !== i.url); if (f.length) { const p = el("p", "also", "Read from "); f.forEach((y, k) => p.append(k ? " and " : "", ext(y.url, new URL(y.url).hostname.replace(/^www\./, "")))); out.appendChild(p); } }
  };
  const ex = link("Explain", async () => {
    if (ov.busy.has(i.id)) return; if (ov.open.has(i.id)) { ov.open.delete(i.id); if (ov.expl[i.id] && ov.expl[i.id].error) delete ov.expl[i.id]; return paint(); }
    ov.open.add(i.id); if (!i.expl && !ov.expl[i.id]) { ov.busy.add(i.id); paint(); try { ov.expl[i.id] = (await P("radar/explain", { id: i.id })).explain; } catch (e) { ov.expl[i.id] = { error: e.message }; } ov.busy.delete(i.id); }
    const live = document.querySelector(`#ws [data-item="${i.id}"]`); if (live && live !== box && live._paint) live._paint(); paint();
  });
  const thumb = (path, tip, v) => { const b = icon(path, tip, async () => { const was = i.vote, now = was === v ? 0 : v; i.vote = now; mark(); try { await P("radar/vote", { id: i.id, v: now }); if (now < 0) hide(); } catch (e) { i.vote = was; mark(); err.textContent = e.message; } }); b.classList.add("th"); return b; };
  const up = thumb(UP, "More like this", 1), dn = thumb(DOWN, "Not interested", -1), mark = () => { up.setAttribute("aria-pressed", String(i.vote > 0)); dn.setAttribute("aria-pressed", String(i.vote < 0)); box.classList.toggle("liked", i.vote > 0); };
  const keep = async () => { try { const r = await P("radar/note", { id: i.id }); toast("Saved. Your model is filling in the note.", "Open note", () => { flushNote(); note = { id: r.note }; noteTag = noteQ = ""; open("notes"); }); } catch (e) { err.textContent = e.message; } };
  const hide = () => { const g = el("div", "gone"); g.append(el("span", null, "You'll see less like this."), link("Undo", async () => { try { await P("radar/vote", { id: i.id, v: 0 }); i.vote = 0; ov.hid.delete(i.id); mark(); g.replaceWith(box); } catch (e) { err.textContent = e.message; } })); ov.hid.add(i.id); if (box.classList.contains("pick")) g.classList.add("pick"); box.replaceWith(g); g.querySelector("button").focus(); };
  row.append(ex, el("span", "sp"), up, dn, moreButton(() => [["Save to Notes", keep], ["Ask about it in a chat", () => askAbout(i.title, i.url, i.text)], ["Copy link", () => navigator.clipboard.writeText(i.url)]], "More for " + i.title.slice(0, 40))); mark(); box.dataset.item = i.id; box._paint = paint; paint(); return [row, out];
}
function pager(now, pages, label, go) {
  const n = el("nav", "pager"); n.setAttribute("aria-label", "Pages"); const step = (text, to) => { const b = btn(text, "", () => go(to)); b.disabled = to < 1 || to > pages; return b; };
  const show = [...new Set([1, now - 1, now, now + 1, pages])].filter(x => x >= 1 && x <= pages).sort((a, b) => a - b), nums = el("span", "nums"); let prev = 0;
  for (const x of show) { if (x - prev === 2) nums.appendChild(num(x - 1)); else if (x - prev > 2) nums.appendChild(el("span", "gap", "…")); nums.appendChild(num(x)); prev = x; }
  function num(x) { const b = el("button", null, x); b.setAttribute("aria-label", "Page " + x); if (x === now) b.setAttribute("aria-current", "page"); b.onclick = () => go(x); return b; }
  n.append(el("span", "quiet", label), step("Previous", now - 1), nums, step("Next", now + 1)); return n;
}
/* A list to choose from: groups of buttons that switch on and off, a search box, and a way to add your own. */
function chooser({ title, lead, groups, chosen, max, noun, extra, addLabel, addHint, onAdd, onSave }) {
  dialog(title, (d, close, attempt, err) => {
    d.classList.add("choose"); const pick = new Map(chosen.map(x => [x.value.toLowerCase(), x])), q = inp("search", "", "Search"), list = el("div", "cg"), count = el("span", "quiet"), save = mbtn("Save", "primary", attempt(async () => { await onSave([...pick.values()].map(x => x.value)); close(); draw(); })); q.setAttribute("aria-label", "Search the list");
    const known = new Set(groups.flatMap(g => g.items.map(i => i.value.toLowerCase()))), own = [...pick.values()].filter(x => !known.has(x.value.toLowerCase()));
    const paint = () => {
      const f = q.value.trim().toLowerCase(); list.replaceChildren(); count.textContent = `${pick.size} of ${max} chosen`; save.disabled = pick.size > max; count.classList.toggle("over", pick.size > max);
      for (const g of [{ name: "Added by you", items: own }, ...groups]) {
        const items = g.items.filter(i => !f || i.label.toLowerCase().includes(f) || g.name.toLowerCase().includes(f)); if (!items.length) continue; const all = items.every(i => pick.has(i.value.toLowerCase())), h = el("header"), box = el("div", "opts");
        h.append(el("h4", null, g.name), link(all ? "Remove all" : "Add all", () => { items.forEach(i => all ? pick.delete(i.value.toLowerCase()) : pick.set(i.value.toLowerCase(), i)); paint(); }));
        for (const i of items) { const k = i.value.toLowerCase(), b = el("button", "opt", i.label); b.setAttribute("aria-pressed", String(pick.has(k))); if (i.bad) { b.classList.add("bad"); b.title = "Last scan: " + i.bad; } b.onclick = () => { pick.has(k) ? pick.delete(k) : pick.set(k, i); const at = list.scrollTop; paint(); list.scrollTop = at; const again = [...list.querySelectorAll(".opt")].find(x => x.textContent === i.label); if (again) again.focus(); }; box.appendChild(b); }
        list.append(h, box);
      }
      if (!list.children.length) list.appendChild(el("p", "quiet", "Nothing in the list matches. You can add it below."));
    };
    const f = el("form", "addrow"), a = inp("text", "", addHint); a.setAttribute("aria-label", addLabel); f.append(a, el("button", "btn", "Add"));
    f.onsubmit = (e) => { e.preventDefault(); if (!a.value.trim()) return; const b = f.lastChild; attempt(async () => { const x = await onAdd(a.value.trim()); if (!pick.has(x.value.toLowerCase())) { pick.set(x.value.toLowerCase(), x); if (!known.has(x.value.toLowerCase())) own.push(x); } a.value = ""; q.value = ""; paint(); list.scrollTop = 0; })({ currentTarget: b }); };
    q.oninput = paint; paint(); const act = el("div", "actions"); count.style.marginRight = "auto"; act.append(count, mbtn("Cancel", "", close), save); d.append(el("p", "quiet", lead), q, list, f, err, act);
  });
}
async function chooseTopics(c) {
  const k = await P("radar/catalogue"); chooser({ title: "Choose topics", lead: "Each topic is searched in News, Hacker News and GitHub.", max: k.max_topics, chosen: c.topics.map(x => ({ value: x, label: x })), groups: Object.entries(k.topics).map(([name, v]) => ({ name, items: v.map(x => ({ value: x, label: x })) })),
    addLabel: "Your own topic", addHint: "Your own topic", onAdd: async (v) => ({ value: v.slice(0, 60), label: v.slice(0, 60) }), onSave: (v) => P("radar/save", { topics: v }) });
}
async function chooseFeeds(c, last, names) {
  const k = await P("radar/catalogue"), bad = (n) => (last.errors || {})["Feed " + n]; let sources = c.sources;
  chooser({ title: "Choose feeds", lead: "The newest posts of each feed are added to every scan.", max: k.max_feeds, chosen: c.feeds.map(u => ({ value: u, label: names[u] || u, bad: bad(names[u]) })), groups: Object.entries(k.feeds).map(([name, v]) => ({ name, items: v.map(x => ({ value: x.url, label: x.name, bad: bad(x.name) })) })),
    addLabel: "Address of another feed", addHint: "Address of another RSS or Atom feed", onAdd: async (v) => { const r = await P("radar/save", { add_feed: v }); const u = r.config.feeds.find(x => x === v) || r.config.feeds[r.config.feeds.length - 1]; let n = u; try { n = new URL(u).hostname.replace(/^www\./, ""); } catch {} return { value: u, label: n }; },
    onSave: (v) => P("radar/save", { feeds: v, sources: v.length ? [...new Set([...sources, "feeds"])] : sources }) });
}
/* Everything that shapes a scan, in one place. Changes are saved as you make them. */
async function customise() {
  const { config: c0 } = await P("radar/get");
  dialog("Customise Overview", (d, close, attempt, err) => {
    d.classList.add("tall"); const body = el("div", "cz"); let c = c0, votes = 0; const save = (data) => attempt(async () => { c = (await P("radar/save", data)).config; await paint(); })(), paint = async () => {
      const r = await P("radar/get"); c = r.config; votes = r.votes || 0; const l = r.last || {}; body.replaceChildren(el("h4", null, "Where to look"));
      for (const [k, label] of Object.entries(r.sources)) { if (k === "feeds" && !c.feeds.length) continue; const bad = Object.entries(l.errors || {}).find(([n]) => k === "models" ? n === "Hugging Face" : k === "papers" ? n.endsWith("papers") : k === "feeds" ? n.startsWith("Feed") : n === label); body.appendChild(row(label, bad ? "Last scan: " + bad[1] : { news: "From many news sites, for your topics", hn: "What developers are discussing", github: "Trending and new projects", producthunt: "New launches", models: "Popular new models on Hugging Face", papers: "Research getting attention", feeds: `${c.feeds.length} blogs and sites you follow` }[k], tgl(c.sources.includes(k), v => save({ sources: v ? [...c.sources, k] : c.sources.filter(y => y !== k) }), label))); }
      body.append(row(c.feeds.length ? "Choose feeds" : "Follow blogs and sites", "65 tested feeds, or add your own", btn("Browse", "", () => { close(); chooseFeeds(c, l, r.feed_names || {}); })), el("h4", null, "When"));
      const t = inp("time", c.auto || "08:00"); t.setAttribute("aria-label", "Time of the daily scan"); t.onchange = () => save({ auto: t.value }); const at = el("span"); if (c.auto) at.appendChild(t); body.append(row("Scan every day", c.auto ? "Needs Locally AI to be on at that time" : "Have it ready when you sit down", at, tgl(!!c.auto, v => save({ auto: v ? t.value : "" }), "Scan every day")), el("h4", null, "Your taste"), row(votes ? `Learned from ${votes} vote${votes === 1 ? "" : "s"}` : "No votes yet", "Use the thumbs on any item. The next scan puts more of what you like first.", votes ? btn("Forget", "", attempt(async () => { await P("radar/forget"); await paint(); })) : null));
    };
    const a = el("div", "actions"); a.append(mbtn("Done", "primary", () => { close(); draw(); })); d.append(body, err, a); attempt(paint)();
  });
}
function alsoOn(i) { const all = i.more || [], more = all.filter((m, k) => m.source !== i.source && all.findIndex(x => x.source === m.source) === k); if (!more.length) return null; const p = el("p", "also", "Also covered by "); more.slice(0, 5).forEach((m, k) => { const a = ext(m.url, m.source.replace(/^www\./, "")); a.title = m.title; p.append(k ? ", " : "", a); }); if (more.length > 5) p.append(` and ${more.length - 5} more`); return p; }
function askAbout(title, url, text) { newChat(); $("input").value = /producthunt\.com/.test(url) ? `Search the web for “${title}” (${text}), open its own website, and tell me what it does, what it costs and whether it's useful for me.` : `Open ${url} and tell me what this is, why it matters and whether it's useful for me: ${title}`; if (!["open_url", "web_search"].every(k => enabledTools().includes(k))) { const t = prefs.tools; t.open_url = t.web_search = true; prefs.tools = t; syncToolsLabel(); } autosize(); $("input").focus(); }
async function drawOverview(h, body) {
  const t0 = new Date(), [r, { events }, { todos }, found] = await Promise.all([P("radar/get"), P("events/range", { from: ymd(t0), to: ymd(plus(t0, 1)) }), P("todos/list"), P("mailev/list")]);
  const { config: c, last, scan, sources } = r, items = r.items.filter(i => !(i.vote < 0)), err = errBox(), act = doer(err);
  h.querySelector("h2").textContent = "Overview"; if (last.at) subtitle(h, `${last.count} things found ${ago(last.at)}${last.read ? `, ${last.read} pages read` : ""}`);
  const go = btn(scan.running ? "Scanning…" : "Scan now", "primary", act(() => P("radar/scan"))); go.disabled = scan.running; h.appendChild(go);
  const prog = el("div", "bar-run"); prog.setAttribute("role", "progressbar"); prog.setAttribute("aria-label", "Scan progress"); prog.appendChild(el("i"));
  const stage = el("p", "quiet"); stage.style.marginBottom = "6px";
  const AI = /^(Choosing|Reading|Writing)/, show = (s) => { const w = /^(Choosing|Writing)/.test(s.stage); prog.classList.toggle("wait", w); prog.firstChild.style.width = w ? "" : `${Math.max(4, 100 * s.done / (s.total || 1))}%`; stage.textContent = s.stage.startsWith("Reading") ? `${s.stage} (${s.done + 1} of ${s.total}). Your model reads each page, so this takes a few minutes; you can use other pages meanwhile.` : `${s.stage}${s.total && !w ? `, ${s.done} of ${s.total}` : "…"}`; };
  body.append(err);
  const old = r.votes === undefined; if (old) err.textContent = "Overview was updated, but the background helper is still the old version, so pages aren't read yet. Close Locally AI, open it again, then scan again.";
  else if (last.at && last.read == null && last.digest && !scan.running) body.append(el("p", "quiet", "This scan was made before pages were read. Scan again for better descriptions."));
  if (scan.running) {
    show(scan); body.append(stage, prog); let picking = AI.test(scan.stage), done = scan.done;
    const poll = async () => { try { const { scan: s } = await P("radar/status"); if (page !== "overview") return; if (!s.running || (!picking && AI.test(s.stage)) || (picking && s.done !== done && !typing())) { badges(); return draw(); } show(s); } catch {} timer = setTimeout(poll, 1200); }; timer = setTimeout(poll, 1000);
  }
  const g = el("div", "ov"), main = el("div"), rail = el("div", "rail"); g.append(main, rail); body.appendChild(g);
  if (!items.length) {
    if (!scan.running) { const m = el("div", "ws-empty"); m.append(el("h3", null, "See what's new in the things you follow"), el("p", null, last.note || "Scan checks news, Hacker News, GitHub, Product Hunt and Hugging Face for your topics. Then your own model reads the most promising pages and tells you what's in them."), btn("Scan now", "primary", act(() => P("radar/scan")))); main.appendChild(m); }
  } else {
    const lead = last.digest ? el("p", "ov-digest", last.digest) : null; if (lead) main.appendChild(lead);
    if (last.note && !scan.running) { const n = el("p", "quiet", last.note); n.style.marginBottom = "16px"; main.appendChild(n); }
    const picks = items.filter(i => i.pick);
    if (picks.length) { const p = el("div", "picks"); for (const i of picks) { const d = el("div", "pick"); d.append(...[ext(i.url, i.title), el("p", null, i.why), alsoOn(i), el("small", null, sources[i.kind] + (i.num ? `, ${i.num.toLocaleString("en-IN")} ${i.unit}` : "") + (last.read != null && i.did_read === 0 ? ". The page couldn't be opened; this is its own description" : "")), ...itemActions(i, d, err)].filter(Boolean)); if ((i.read_from || []).length) { const s = d.querySelector(":scope > small"); s.append(". Read from "); i.read_from.forEach((y, k) => s.append(k ? " and " : "", ext(y.url, new URL(y.url).hostname.replace(/^www\./, "")))); } p.appendChild(d); } if (lead) { p.prepend(lead); p.classList.add("led"); } main.appendChild(p); }
    const rest = items.filter(i => !i.pick), topics = [...new Set(rest.map(i => i.topic).filter(Boolean))], byTopic = rest.filter(i => !ov.topic || i.topic === ov.topic), kinds = Object.keys(sources).filter(k => rest.some(i => i.kind === k));      // picks are shown above, not twice
    if (ov.topic && !topics.includes(ov.topic)) { ov.topic = ""; return drawOverviewAgain(h, body); } if (ov.kind !== "all" && !kinds.includes(ov.kind)) ov.kind = "all";
    const bar = el("div", "fd-bar"), list = byTopic.filter(i => ov.kind === "all" || i.kind === ov.kind);
    bar.append(seg2("tabs", [["all", "Everything", byTopic.length], ...kinds.map(k => [k, sources[k], byTopic.filter(i => i.kind === k).length])], ov.kind, v => { ov.kind = v; ov.page = 1; draw(); }, "Source"),
      picker([{ value: "", label: "All topics" }, ...topics.map(x => ({ value: x, label: x }))], ov.topic, v => { ov.topic = v; ov.page = 1; draw(); })); main.appendChild(bar);
    // "Everything" mixes the sources instead of listing one after another
    let order = list; if (ov.kind === "all") { const q = kinds.map(k => list.filter(i => i.kind === k)); order = []; while (q.some(x => x.length)) q.forEach(x => x.length && order.push(x.shift())); }
    const LIM = 16, pages = Math.max(1, Math.ceil(order.length / LIM)); ov.page = Math.min(Math.max(1, ov.page), pages);
    const fds = el("div", "fds"); main.appendChild(fds);
    for (const i of order.slice((ov.page - 1) * LIM, ov.page * LIM)) {
      const d = el("div", "fd"), n = el("div", "num", i.num ? (i.num >= 10000 ? Math.round(i.num / 1000) + "k" : i.num.toLocaleString("en-IN")) : ""), t = el("div"), by = el("div", "by"); if (i.unit && i.num) n.appendChild(el("small", null, i.unit));
      if (i.new) by.append(el("b", null, "New"), "  "); by.append([sources[i.kind], i.kind === "news" || i.kind === "feeds" || i.kind === "hn" ? i.source.replace(/^www\./, "") : "", i.at ? ago(i.at) : ""].filter(Boolean).join(", "));
      t.append(ext(i.url, i.title)); if (i.text) t.append(el("p", null, i.text)); const also = alsoOn(i); if (also) t.append(also); t.append(by); d.append(n, t, ...itemActions(i, d, err)); fds.appendChild(d);
    }
    if (!order.length) main.appendChild(el("p", "quiet", "Nothing here for this topic."));
    if (pages > 1) main.appendChild(pager(ov.page, pages, `${(ov.page - 1) * LIM + 1}–${Math.min(order.length, ov.page * LIM)} of ${order.length}`, n => { ov.page = n; ov.jump = true; draw(); }));
    if (ov.jump) { ov.jump = false; body.parentNode._after = () => { const b = body.querySelector(".fd-bar"); body.scrollTop += b.getBoundingClientRect().top - body.getBoundingClientRect().top; const f = body.querySelector(".fd a"); if (f) f.focus({ preventScroll: true }); }; }
  }
  /* today */
  const now = `${ymd(t0)}T${hm(t0)}`, up = events.filter(e => e.all_day ? e.end > ymd(t0) : e.end > now).slice(0, 5), due = todos.filter(x => !x.done && x.due && x.due.slice(0, 10) <= ymd(t0));
  const today = section(fmt(t0, { weekday: "long", day: "numeric", month: "long" }), link("Calendar", () => open("calendar")));
  up.forEach(e => today.appendChild(agendaRow(e, day(e.start) > t0 ? "Tomorrow, " : "")));
  due.slice(0, 5).forEach(x => today.appendChild(todoRow(x, act)));
  if (!up.length && !due.length) today.appendChild(el("p", "quiet", "Nothing planned today or tomorrow."));
  if (found.found.length) today.appendChild(link(`${found.found.length} date${found.found.length === 1 ? "" : "s"} found in your mail`, () => open("calendar")));
  rail.appendChild(today);
  /* what to follow */
  const tp = section("Topics", link("Browse", act(() => chooseTopics(c), false))), cs = el("div", "chipset"), f = el("form", "addrow"), ti = inp("text", "", "Add a topic"); ti.maxLength = 60; ti.setAttribute("aria-label", "Add a topic");
  for (const x of c.topics) { const s = el("span", "chipx", x), b = el("button"); b.innerHTML = svg(X); b.setAttribute("aria-label", "Remove " + x); b.onclick = act(() => P("radar/save", { topics: c.topics.filter(y => y !== x) })); s.appendChild(b); cs.appendChild(s); }
  f.append(ti, el("button", "sbtn", "Add")); f.onsubmit = (e) => { e.preventDefault(); if (ti.value.trim()) act(() => P("radar/save", { topics: [...c.topics, ti.value] }))(); };
  tp.append(cs, f); const hint = el("p", "quiet", "New topics show up after the next scan."); hint.style.marginTop = "7px"; tp.appendChild(hint); rail.append(tp);
  const n = c.sources.filter(k => k !== "feeds").length, cz = section("Scan", link("Customise", act(customise, false)));
  cz.appendChild(el("p", "quiet", `Looks in ${n} source${n === 1 ? "" : "s"}${c.feeds.length && c.sources.includes("feeds") ? ` and ${c.feeds.length} feed${c.feeds.length === 1 ? "" : "s"}` : ""}${c.sources.includes("news") ? "" : ", not in News"}. ${c.auto ? `Runs every day at ${clock(when(`2026-01-01T${c.auto}`))}.` : "Runs when you press Scan now."}`)); rail.append(cz);
}
async function drawOverviewAgain(h, body) { const t = h.querySelector(".ttl"); t.replaceChildren(el("h2")); h.replaceChildren(t); body.replaceChildren(); return drawOverview(h, body); }

/* ---------- calendar and to-dos ---------- */
let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1), picked = ymd(new Date()), calView = LS("lai.calView", "month");
const monday = (d) => plus(d, -((d.getDay() + 6) % 7));
const tint = (e) => e.color || (e.cal ? "var(--cal)" : "var(--accent)");
function agendaRow(e, pre = "") { const b = el("button", "ag"); b.style.setProperty("--c", tint(e)); const t = el("span", null, e.title); t.appendChild(el("small", null, pre + [evTime(e), e.location, e.cal_name].filter(Boolean).join(", "))); b.appendChild(t); b.onclick = () => eventDialog(e); return b; }
async function drawCalendar(h, body) {
  const today = ymd(new Date()), week = calView === "week", first = week ? monday(day(picked)) : monday(month), n = week ? 7 : 42, last = plus(first, n - 1), err = errBox(), act = doer(err);
  const [{ events }, { todos }, { cals }, found] = await Promise.all([P("events/range", { from: ymd(first), to: ymd(last) }), P("todos/list"), P("cals/list"), P("mailev/list")]);
  h.querySelector("h2").textContent = week ? `${fmt(first, { day: "numeric", month: first.getMonth() === last.getMonth() ? undefined : "short" })} – ${fmt(last, { day: "numeric", month: "long", year: "numeric" })}` : fmt(month, { month: "long", year: "numeric" });
  const go = (k) => { if (week) { picked = ymd(plus(day(picked), 7 * k)); month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1); } else { month = new Date(month.getFullYear(), month.getMonth() + k, 1); picked = ymd(month).slice(0, 7) === today.slice(0, 7) ? today : ymd(month); } draw(); };
  const word = week ? "week" : "month";
  h.append(icon('<path d="M15 6l-6 6 6 6"/>', "Previous " + word, () => go(-1)), btn("Today", "", () => { picked = today; month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); draw(); }), icon('<path d="M9 6l6 6-6 6"/>', "Next " + word, () => go(1)),
    seg2("segs", [["month", "Month"], ["week", "Week"]], calView, v => { calView = v; SS("lai.calView", v); if (v === "month") month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1); draw(); }, "View"), btn("New event", "primary", () => eventDialog(null, picked)));
  const on = {};
  for (const e of events) {
    let d = day(e.start); const end = e.all_day ? plus(day(e.end), -1) : (() => { const x = when(e.end); return e.end > e.start && hm(x) === "00:00" ? plus(x, -1) : day(e.end); })();
    if (d < first) d = first;
    for (let i = 0; i < 42 && ymd(d) <= ymd(end); i++, d = plus(d, 1)) (on[ymd(d)] = on[ymd(d)] || []).push(e);
  }
  const wrap = el("div", "cal"), main = el("div", "cal-main"), rail = el("div", "rail"), agenda = el("section"); rail.dataset.keep = "rail";
  const showDay = () => {
    main.querySelectorAll(".cal-day").forEach(c => { c.classList.toggle("sel", c.dataset.d === picked); c.setAttribute("aria-pressed", String(c.dataset.d === picked)); });
    const hd = el("header"); hd.append(el("h3", null, fmt(day(picked), { weekday: "long", day: "numeric", month: "long" })), link("Add", () => eventDialog(null, picked))); agenda.replaceChildren(hd);
    const list = on[picked] || []; if (!list.length) agenda.appendChild(el("p", "quiet", "Nothing planned.")); list.forEach(e => agenda.appendChild(agendaRow(e)));
  };
  if (week) main.appendChild(weekGrid(first, on, today)); else {
    const wd = el("div", "cal-wd"), grid = el("div", "cal-grid"); for (let i = 0; i < 7; i++) wd.appendChild(el("span", null, fmt(plus(first, i), { weekday: "short" })));
    for (let i = 0; i < 42; i++) {
      const d = plus(first, i), k = ymd(d), list = on[k] || [], c = el("button", "cal-day" + (d.getMonth() !== month.getMonth() ? " out" : "") + (k === today ? " today" : ""));
      c.dataset.d = k; c.setAttribute("aria-label", `${fmt(d, { day: "numeric", month: "long" })}, ${list.length} event${list.length === 1 ? "" : "s"}`); c.appendChild(el("span", "n", d.getDate()));
      list.slice(0, list.length > 3 ? 2 : 3).forEach(e => { const x = el("span", "cal-ev" + (e.all_day ? "" : " t"), (e.all_day || ymd(day(e.start)) !== k ? "" : hm(when(e.start)) + " ") + e.title); x.style.setProperty("--c", tint(e)); c.appendChild(x); });
      if (list.length > 3) c.appendChild(el("span", "cal-more", `${list.length - 2} more`));
      c.onclick = () => { picked = k; showDay(); }; c.ondblclick = () => eventDialog(null, k); grid.appendChild(c);
    }
    main.append(wd, grid);
  }
  showDay();
  rail.append(err, agenda); const fm = foundSection(found, cals, act); if (fm) rail.appendChild(fm); rail.append(todoSection(todos, act), calSection(cals, act)); wrap.append(main, rail); body.appendChild(wrap);
  if (week) body.parentNode._after = () => { const s = main.querySelector(".wk-sc"); if (s && !s.scrollTop) s.scrollTop = 48 * 7.5; };
}
function weekGrid(first, on, today) {
  const w = el("div", "wk"), top = el("div", "wk-top"), all = el("div", "wk-all"), sc = el("div", "wk-sc"), g = el("div", "wk-in"), hrs = el("div", "wk-hr"); sc.dataset.keep = "week"; top.appendChild(el("span")); all.appendChild(el("span"));
  for (let i = 1; i < 24; i++) { const s = el("span", null, `${p2(i)}:00`); s.style.top = i * 48 + "px"; hrs.appendChild(s); } g.appendChild(hrs);
  for (let i = 0; i < 7; i++) {
    const d = plus(first, i), k = ymd(d), hd = el("div", "wk-h" + (k === today ? " today" : ""), fmt(d, { weekday: "short" })); hd.appendChild(el("b", null, d.getDate())); top.appendChild(hd);
    const a = el("div"), col = el("div", "wk-col"), list = on[k] || [];
    list.filter(e => e.all_day).forEach(e => { const b = el("button", "cal-ev", e.title); b.style.setProperty("--c", tint(e)); b.onclick = () => eventDialog(e); a.appendChild(b); }); all.appendChild(a);
    // events that overlap share the width
    const ts = list.filter(e => !e.all_day).map(e => { const s = Math.max(0, (when(e.start) - d) / 6e4), x = Math.min(1440, (when(e.end) - d) / 6e4); return { e, s, x: Math.max(x, s + 25) }; }).sort((p, q) => p.s - q.s || q.x - p.x);
    let group = [], end = -1; const lay = () => { const lanes = []; group.forEach(t => { let l = lanes.findIndex(z => z <= t.s); if (l < 0) l = lanes.length; lanes[l] = t.x; t.l = l; }); group.forEach(t => { t.n = lanes.length; }); };
    for (const t of ts) { if (t.s >= end) { lay(); group = []; end = -1; } group.push(t); end = Math.max(end, t.x); } lay();
    for (const t of ts) { const b = el("button", "wk-ev", t.e.title); if (t.x - t.s >= 45) b.appendChild(el("small", null, clock(when(t.e.start)) + (t.e.location ? ", " + t.e.location : ""))); b.style.cssText = `top:${t.s * .8 + 1}px;height:${(t.x - t.s) * .8 - 2}px;left:calc(${100 * t.l / t.n}% + 2px);width:calc(${100 / t.n}% - 4px)`; b.style.setProperty("--c", tint(t.e)); b.title = `${t.e.title}, ${evTime(t.e)}`; b.onclick = (ev) => { ev.stopPropagation(); eventDialog(t.e); }; col.appendChild(b); }
    if (k === today) { const n = new Date(), l = el("div", "wk-now"); l.style.top = (n.getHours() * 60 + n.getMinutes()) * .8 + "px"; col.appendChild(l); }
    col.onclick = (ev) => { const m = Math.floor((ev.clientY - col.getBoundingClientRect().top) / 24) * 30; picked = k; eventDialog(null, k, Math.min(m, 1410)); }; g.appendChild(col);
  }
  sc.appendChild(g); w.append(top, all, sc); return w;
}
let mailSeen = 0;
function foundSection({ found, scan }, cals, act) {
  const s = section("Dates in your mail", scan.running ? null : link("Look now", act(async () => { const c = await conns(); if (!(c.mail || []).length) { openSettings("connectors"); throw new Error("Connect a mail account first."); } await P("mailev/scan"); })));
  if (scan.running) { s.appendChild(el("p", "quiet", scan.stage + "…")); clearTimeout(timer); timer = setTimeout(() => { if (page === "calendar" && !document.querySelector(".ws-dlg.open") && !typing()) draw(); else if (page === "calendar") timer = setTimeout(draw, 4000); }, 3000); mailSeen = 1; }
  if (scan.error) s.appendChild(el("p", "ws-err", scan.error));
  if (!found.length && !scan.running) s.appendChild(el("p", "quiet", mailSeen || scan.at ? "No new dates found." : "Your model can look through recent mail for appointments, bookings and due dates. You decide what gets added."));
  for (const m of found) {
    const d = el("div", "found", m.title), w = when(m.start); d.append(el("small", null, fmt(w, { weekday: "short", day: "numeric", month: "short" }) + (m.all_day ? "" : ", " + clock(w)) + (m.location ? ", " + m.location : "")), el("small", null, `From “${m.subject}”`));
    const b = el("div", "b"); b.append(btn("Add", "primary", act(async () => { await P("mailev/add", { id: m.id }); picked = m.start.slice(0, 10); month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1); })), btn("Not this", "", act(() => P("mailev/dismiss", { id: m.id })))); d.appendChild(b); s.appendChild(d);
  }
  return s;
}
function todoRow(x, act) {
  const now = new Date(), r = el("div", "todo" + (x.done ? " done" : "")), c = el("input"), tx = el("div", "tx", x.text); c.type = "checkbox"; c.checked = !!x.done; c.setAttribute("aria-label", "Done: " + x.text); c.onchange = act(() => P("todos/save", { id: x.id, done: c.checked }));
  if (x.due && !x.done) { const w = when(x.due); tx.appendChild(el("small", (x.due.length > 10 ? w : plus(w, 1)) < now ? "late" : "", fmt(w, { weekday: "short", day: "numeric", month: "short" }) + (x.due.length > 10 ? ", " + clock(w) : ""))); }
  const del = el("button", "x"); del.innerHTML = svg(X); del.title = "Delete"; del.setAttribute("aria-label", "Delete: " + x.text); del.onclick = act(() => P("todos/delete", { id: x.id })); r.append(c, tx, del); return r;
}
function todoSection(todos, act) {
  const s = section("To-dos"), f = el("form", "todo-add"), t = inp("text", "", "Add a to-do"), d = inp("datetime-local"); t.maxLength = 500; t.setAttribute("aria-label", "New to-do"); d.className = "when"; d.setAttribute("aria-label", "Notify me at (optional)"); d.title = "Notify me at (optional)";
  f.append(t, el("button", "sbtn", "Add"), d); t.oninput = d.oninput = () => f.classList.toggle("has", !!(t.value || d.value)); f.onsubmit = (e) => { e.preventDefault(); if (t.value.trim()) act(() => P("todos/save", { text: t.value, due: d.value }))(); };
  s.appendChild(f); todos.forEach(x => s.appendChild(todoRow(x, act))); return s;
}
function calSection(cals, act) {
  const s = section("Calendars", link(cals.length ? "Manage" : "Connect", () => openSettings("connectors")));
  if (!cals.length) { s.appendChild(el("p", "quiet", "Connect iCloud, Nextcloud and others, or add a Google Calendar link, to see everything here.")); return s; }
  for (const c of cals) { const r = el("div", "calrow"), l = el("label", "ck"), i = el("input"); r.style.setProperty("--c", c.color || "var(--cal)"); i.type = "checkbox"; i.checked = !c.hidden; i.onchange = act(() => P("cals/update", { id: c.id, hidden: !i.checked })); l.append(i, el("span", null, c.name)); r.appendChild(l); if (c.error && !c.hidden) { const b = el("span", "bad", "Not updated"); b.title = c.error; r.appendChild(b); } s.appendChild(r); }
  s.appendChild(link("Update now", act(() => P("cals/refresh")))); return s;
}
const REPEAT = [["", "Doesn't repeat"], ["FREQ=DAILY", "Every day"], ["FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Every weekday"], ["FREQ=WEEKLY", "Every week"], ["FREQ=MONTHLY", "Every month"], ["FREQ=YEARLY", "Every year"]];
const REMIND = [["", "No notification"], [0, "At the start"], [10, "10 minutes before"], [30, "30 minutes before"], [60, "1 hour before"], [1440, "1 day before"]];
async function eventDialog(e, onDay, mins) {
  if (e && !e.editable) return dialog(e.title, (d, close) => {
    d.append(el("p", null, `${fmt(day(e.start), { dateStyle: "full" })}${e.all_day ? "" : `, ${evTime(e)}`}`));
    if (e.location) d.append(el("p", null, e.location)); if (e.notes) d.append(el("div", "mailtext", e.notes));
    d.append(el("p", "quiet", `${e.cal_name} is read-only here.`)); const a = el("div", "actions"); a.append(mbtn("Close", "", close)); d.append(a);
  });
  const { cals, default: dflt } = await P("cals/list").catch(() => ({ cals: [], default: "" })), remote = e && e.cal;
  // a repeating event kept here or on CalDAV is edited as a whole, so its first date is shown
  let s, en;
  if (e) { const len = when(e.end) - when(e.start); s = when(e.first); en = new Date(+s + len); if (e.all_day) en = plus(day(ymd(s)), Math.round(len / 864e5) - 1); }
  else { const n = new Date(); s = day(onDay); if (mins != null) s.setHours(0, mins); else s.setHours(onDay === ymd(n) ? Math.min(n.getHours() + 1, 22) : 9); en = new Date(+s + 36e5); }
  dialog(e ? "Edit event" : "New event", (d, close, attempt, err) => {
    const title = labelled(d, "Title", inp("text", e && e.title)); title.maxLength = 300;
    const all = check("All day", e && e.all_day), l = el("div", "line"); l.style.marginTop = "12px"; l.appendChild(all); d.appendChild(l);
    const g = el("div", "two"), a = el("div"), b = el("div"), sd = labelled(a, "Starts", inp("date", ymd(s))), st = inp("time", e && e.all_day ? "09:00" : hm(s)), ed = labelled(b, "Ends", inp("date", ymd(en))), et = inp("time", e && e.all_day ? "10:00" : hm(en));
    st.setAttribute("aria-label", "Start time"); et.setAttribute("aria-label", "End time"); st.style.marginTop = et.style.marginTop = "6px"; a.appendChild(st); b.appendChild(et); g.append(a, b); d.appendChild(g);
    const sync = () => { st.hidden = et.hidden = all.box.checked; }; all.box.onchange = sync; sync();
    let gap = when(`${ed.value}T${et.value}`) - when(`${sd.value}T${st.value}`);      // moving the start keeps the length
    sd.onchange = st.onchange = () => { const n = when(`${sd.value}T${st.value}`); if (isNaN(n)) return; const x = new Date(+n + gap); ed.value = ymd(x); et.value = hm(x); };
    ed.onchange = et.onchange = () => { gap = Math.max(0, when(`${ed.value}T${et.value}`) - when(`${sd.value}T${st.value}`)) || 0; };
    const g2 = el("div", "two"), c1 = el("div"), c2 = el("div"), rep = REPEAT.map(([value, label]) => ({ value, label })), rem = REMIND.map(([value, label]) => ({ value, label }));
    if (e && !rep.some(x => x.value === e.rrule)) rep.push({ value: e.rrule, label: "Custom (keep as is)" });
    const rv = e ? (e.remind == null ? "" : e.remind) : 10; if (!rem.some(x => x.value === rv)) rem.push({ value: rv, label: `${rv} minutes before` });
    const rp = picker(rep, e ? e.rrule : ""), rm = picker(rem, rv); let cp = null;
    c1.append(el("label", null, "Repeat"), rp); if (!remote) c2.append(el("label", null, "Notify me"), rm); g2.append(c1, c2); if (c1.children.length || c2.children.length) d.appendChild(g2);
    const own = cals.filter(c => c.writable && !c.hidden);
    if (!e && own.length) { d.appendChild(el("label", null, "Calendar")); cp = picker([{ value: "", label: "Only on this computer" }, ...own.map(c => ({ value: c.id, label: c.name }))], own.some(c => c.id === dflt) ? dflt : ""); d.appendChild(cp); }
    const loc = labelled(d, "Place", inp("text", e && e.location)), notes = labelled(d, "Notes", inp("area", e && e.notes));
    if (remote) d.appendChild(el("p", "quiet", `Saved in ${e.cal_name}.${e.series ? " Changes apply to this date only." : ""}${e.guests ? " Guests won't be emailed about changes made here." : ""}`));
    const act = el("div", "actions"), done = () => { close(); draw(); }, many = e && (e.rrule || e.series); let armed = false;
    if (e) {
      const del = mbtn(many ? "Delete all dates" : "Delete", "danger", attempt(async () => { if (remote && !armed) { armed = true; del.textContent = `Click again to delete from ${e.cal_name}`; return; } await P("events/delete", { id: e.id }); done(); })); act.append(del);
      if (many) act.append(mbtn("Delete only " + fmt(day(e.start), { day: "numeric", month: "short" }), "", attempt(async () => { await P("events/delete", { id: e.id, only: e.start }); done(); })));
    }
    act.append(mbtn("Cancel", "", close), mbtn("Save", "primary", attempt(async () => {
      const A = all.box.checked; if (!sd.value || !ed.value || (!A && (!st.value || !et.value))) throw new Error("Choose the start and end.");
      await P("events/save", { id: e && e.id, cal: cp ? cp.value : undefined, title: title.value, all_day: A, start: A ? sd.value : `${sd.value}T${st.value}`, end: A ? ymd(plus(day(ed.value), 1)) : `${ed.value}T${et.value}`, rrule: rp.value, remind: rm.value === "" ? null : rm.value, location: loc.value, notes: notes.value });
      picked = sd.value; month = new Date(day(picked).getFullYear(), day(picked).getMonth(), 1); done();
    })));
    d.append(err, act);
  });
}

/* ---------- connectors (shown in Settings → Connectors) ---------- */
let mainAccount = ""; window.wsMainAccount = () => mainAccount;
async function connChanged() { mail = null; const c = await conns().catch(() => null); if (c) mainAccount = c.mail[0] ? c.mail[0].address : ""; if ($("settings").classList.contains("open")) renderSettings(); if (page) draw(); }
window.wsConnectors = async (box, c) => {
  box.className = "conn"; const err = errBox(), act = (fn) => async (ev) => { const b = ev.currentTarget; b.disabled = true; err.textContent = ""; try { await fn(); await connChanged(); } catch (e) { err.textContent = e.message; b.disabled = false; } };
  const sure = (label, fn) => { let armed = false; const b = btn(label, "danger", (ev) => { if (!armed) { armed = true; b.textContent = "Click again"; setTimeout(() => { armed = false; b.textContent = label; }, 3000); return; } act(fn)(ev); }); return b; };
  box.append(err, el("h5", null, "Mail"));
  for (const a of c.mail || []) box.appendChild(row(a.address, `${a.id === "gmail" ? "Gmail" : a.name}, ${a.server}`, sure("Disconnect", () => post(a.id === "gmail" ? "/connectors/gmail/remove" : "/connectors/mail/remove", { id: a.id }))));
  if ((c.mail || []).length) box.appendChild(row("Use email in chats", "The assistant can search, read and draft. It always asks you before sending.", tgl(groupTools("gmail").every(k => enabledTools().includes(k)), v => setGroup("gmail", v), "Use email in chats")));
  else box.appendChild(el("p", "quiet", "Read, sort and answer mail with your own model."));
  const am = el("div", "add"); am.append(btn("Connect Gmail", (c.mail || []).some(a => a.id === "gmail") ? "" : "primary", gmailDialog), btn("Connect another mail server", "", mailDialog)); box.appendChild(am);
  box.appendChild(el("h5", null, "Calendars")); const list = el("div"); box.appendChild(list);
  const ac = el("div", "add"); ac.append(btn("Connect a CalDAV server", "", caldavDialog), btn("Add an iCal link", "", icalDialog), btn("Import or export a file", "", fileDialog)); box.appendChild(ac);
  try {
    const { cals, default: d } = await P("cals/list");
    if (!cals.length) list.appendChild(el("p", "quiet", "See your other calendars next to your own events, and add events to them."));
    const own = cals.filter(x => x.writable); if (own.length) list.appendChild(row("Save new events in", "Also used when you ask in a chat.", picker([{ value: "", label: "Only on this computer" }, ...own.map(x => ({ value: x.id, label: x.name }))], d, v => P("cals/default", { id: v }).catch(e => { err.textContent = e.message; }))));
    const groups = [...(c.caldav || []).map(a => [a.id, a.name, `${a.user}, two-way`]), ...(cals.some(x => x.kind === "ics") ? [["", "iCal links", "Read-only"]] : [])];
    for (const [id, name, sub] of groups) {
      list.appendChild(row(name, sub, id ? sure("Disconnect", () => P("cals/disconnect", { account: id })) : null));
      for (const x of cals.filter(y => y.account === id)) {
        const n = tgl(x.notify, v => P("cals/update", { id: x.id, notify: v }).catch(e => { err.textContent = e.message; }), "Notify 10 minutes before events in " + x.name), sw = el("span", "swatch"); sw.style.setProperty("--c", x.color || "var(--cal)");
        const r = row(x.name, x.hidden ? "Hidden" : x.error || `Updated ${ago(x.synced)}${x.writable ? "" : ", read-only"}`, el("small", "quiet", "Notify"), n, id ? null : sure("Remove", () => P("cals/remove", { id: x.id }))); r.classList.add("sub"); r.prepend(sw); list.appendChild(r);
      }
    }
  } catch (e) { err.textContent = e.message; }
};
function steps(d, ...lines) { const o = el("ol"); for (const parts of lines) { const l = el("li"); l.append(...[].concat(parts)); o.appendChild(l); } d.appendChild(o); }
function gmailDialog() {
  dialog("Connect Gmail", (d, close, attempt, err) => {
    steps(d, "Turn on 2-Step Verification in your Google account.", ["Open ", ext("https://myaccount.google.com/apppasswords", "Google's app passwords page"), " and make one called “Locally AI”."], "Paste its 16 letters here. You can delete it there any time to cut access.");
    const a = labelled(d, "Gmail address", inp("email", "", "you@gmail.com")), p = labelled(d, "App password", inp("password")); p.autocomplete = "off"; const act = el("div", "actions");
    act.append(mbtn("Cancel", "", close), mbtn("Connect", "primary", attempt(async () => { await post("/connectors/gmail", { address: a.value, app_password: p.value }); setGroup("gmail", true); close(); await connChanged(); }))); d.append(err, act);
  });
}
function mailDialog() {
  dialog("Connect a mail server", (d, close, attempt, err) => {
    const a = labelled(d, "Email address", inp("email", "", "you@yourdomain.com")), more = el("div"), act = el("div", "actions"); d.append(more, err, act); let g = null;
    const next = mbtn("Continue", "primary", attempt(async () => {
      if (!g) {
        g = await post("/connectors/mail/guess", { address: a.value }); if (g.gmail) { close(); return gmailDialog(); }
        a.readOnly = true; next.textContent = "Connect";
        const pw = labelled(more, "Password", inp("password")); pw.autocomplete = "off"; if (g.hint) more.appendChild(el("p", "quiet", g.hint));
        const us = labelled(more, "User name", inp("text", g.user)), srv = (k, label) => { const l = el("div", "srv"); more.append(el("label", null, label), l); const hst = inp("text", g[k + "_host"]), prt = inp("number", g[k + "_port"]), sec = picker([{ value: "ssl", label: "SSL/TLS" }, { value: "starttls", label: "STARTTLS" }], g[k + "_security"]); hst.setAttribute("aria-label", label); prt.setAttribute("aria-label", label + " port"); l.append(hst, prt, sec); return () => ({ [k + "_host"]: hst.value, [k + "_port"]: prt.value, [k + "_security"]: sec.value }); };
        const im = srv("imap", "Incoming mail (IMAP)"), sm = srv("smtp", "Outgoing mail (SMTP)"); g.read = () => ({ password: pw.value, user: us.value, ...im(), ...sm() }); pw.focus(); return;
      }
      err.textContent = ""; next.textContent = "Checking both servers…"; try { await post("/connectors/mail", { address: a.value, ...g.read() }); } finally { next.textContent = "Connect"; } setGroup("gmail", true); close(); await connChanged();
    })); act.append(mbtn("Cancel", "", close), next); a.onkeydown = (e) => { if (e.key === "Enter" && !g) next.click(); };
  });
}
const DAV = [["", "Another server"], ["https://caldav.icloud.com", "iCloud"], ["https://caldav.fastmail.com", "Fastmail"], ["https://calendar.zoho.in/caldav", "Zoho (India)"], ["https://calendar.zoho.com/caldav", "Zoho"], ["https://caldav.calendar.yahoo.com", "Yahoo"]];
function caldavDialog() {
  dialog("Connect a CalDAV server", (d, close, attempt, err) => {
    d.appendChild(el("label", null, "Provider")); const u = inp("text", "", "https://cloud.example.com/remote.php/dav"); d.appendChild(picker(DAV.map(([value, label]) => ({ value, label })), "", v => { u.value = v; }));
    labelled(d, "Server address", u); const us = labelled(d, "User name", inp("text", "", "Often your email address")), p = labelled(d, "Password", inp("password")); p.autocomplete = "off";
    d.appendChild(el("p", "quiet", "iCloud, Fastmail, Zoho and Yahoo need an app password from their security settings. For Google Calendar, use “Add an iCal link”.")); const act = el("div", "actions");
    act.append(mbtn("Cancel", "", close), mbtn("Connect", "primary", attempt(async () => { await P("cals/caldav", { url: u.value, user: us.value, password: p.value }); close(); await connChanged(); }))); d.append(err, act);
  });
}
function icalDialog() {
  dialog("Add an iCal link", (d, close, attempt, err) => {
    const n = labelled(d, "Name", inp("text", "", "e.g. Work")), u = labelled(d, "Private address", inp("password", "", "https://…/basic.ics")); u.autocomplete = "off";
    d.appendChild(el("p", "quiet", "In Google Calendar on the web: Settings, your calendar, Integrate calendar, “Secret address in iCal format”. Read-only, updated every 15 minutes. Anyone with the address can read the calendar, so it stays on this computer.")); const act = el("div", "actions");
    act.append(mbtn("Cancel", "", close), mbtn("Add calendar", "primary", attempt(async () => { await P("cals/add", { name: n.value, url: u.value }); close(); await connChanged(); }))); d.append(err, act);
  });
}
function fileDialog() {
  dialog("Calendar files", (d, close, attempt, err) => {
    const msg = el("p", "quiet", "Import copies the events of an .ics file into your own calendar on this computer. Export saves that calendar as a file."), f = el("input"); f.type = "file"; f.accept = ".ics,text/calendar"; f.hidden = true;
    f.onchange = attempt(async () => { if (!f.files[0]) return; const r = await P("events/import", { ics: await f.files[0].text() }); f.value = ""; msg.textContent = `Added ${r.added} events.` + (r.already_there ? ` ${r.already_there} were already here.` : "") + (r.skipped ? ` ${r.skipped} were unusual and simplified or left out.` : ""); if (page) draw(); });
    const act = el("div", "actions"); act.append(mbtn("Export", "", attempt(async () => saveBlob(new Blob([(await P("events/export")).ics], { type: "text/calendar" }), "locally-ai.ics"))), mbtn("Import a file", "primary", () => f.click()), mbtn("Close", "", close)); d.append(msg, f, err, act);
  });
}

/* ---------- notes ---------- */
let note = null, noteDirty = false, noteTimer = 0, noteQ = "", saving = Promise.resolve(), noteState = () => {};
function saveNote() {
  clearTimeout(noteTimer); const n = note; if (!n || !noteDirty) return saving;
  noteDirty = false; const body = { title: n.title, body: n.body };
  return saving = saving.then(async () => {
    try { const r = await P("notes/save", { ...(n.id ? { id: n.id } : {}), ...body }); n.id = r.note.id; if (!noteDirty) noteState("Saved"); }
    catch (e) { if (note === n) { noteDirty = true; noteTimer = setTimeout(saveNote, 5000); } noteState("Not saved: " + e.message); }
  });
}
function flushNote() { if (noteDirty) saveNote(); }
addEventListener("beforeunload", (e) => { if (noteDirty) { saveNote(); e.preventDefault(); } });
let noteTag = "", noteSort = LS("lai.noteSort", "updated"), notePlain = false, noteAI = null;
/* ----- the formatted editor: Markdown in, Markdown out ----- */
function richInline(s) {
  const keep = [], put = (h) => `\u0002${keep.push(h) - 1}\u0002`;
  return esc(s).replace(/`([^`\n]+)`/g, (_, c) => put(`<code>${c}</code>`)).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => put(`<a href="${u}">${t}</a>`)).replace(/https?:\/\/[^\s<)\]]+/g, (u) => put(`<a href="${u}">${u}</a>`))
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*\w])\*([^*\s][^*\n]*)\*(?![*\w])/g, "$1<i>$2</i>").replace(/~~([^~\n]+)~~/g, "<s>$1</s>").replace(/\u0002(\d+)\u0002/g, (_, n) => keep[n]);
}
function richHTML(src) {
  const out = []; let para = [], stack = [], quote = [];
  const flush = () => { if (para.length) { out.push(`<p>${para.map(richInline).join("<br>")}</p>`); para = []; } }, shut = (n = 0) => { while (stack.length > n) out.push(`</li></${stack.pop()}>`); }, unquote = () => { if (quote.length) { out.push(`<blockquote>${quote.map(richInline).join("<br>")}</blockquote>`); quote = []; } };
  for (const l of src.replace(/\r/g, "").split("\n")) {
    let m; if (!(m = l.match(/^>\s?(.*)/))) unquote(); else { flush(); shut(); quote.push(m[1]); continue; }
    if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)) && !/^\s*([-*])(\s*\1){2,}\s*$/.test(l)) {
      flush(); const lv = Math.min(stack.length, Math.floor(m[1].replace(/\t/g, "  ").length / 2)), tag = /\d/.test(m[2]) ? "ol" : "ul";
      if (stack.length > lv + 1) shut(lv + 1); if (stack.length === lv + 1) { if (stack[lv] !== tag) { shut(lv); out.push(`<${tag}><li>`); stack.push(tag); } else out.push("</li><li>"); } else { out.push(`<${tag}><li>`); stack.push(tag); } out.push(richInline(m[3])); continue;
    }
    if (!l.trim()) { flush(); shut(); continue; } shut();
    if ((m = l.match(/^(#{1,3})\s+(.*)/))) { flush(); out.push(`<h${m[1].length}>${richInline(m[2])}</h${m[1].length}>`); continue; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) { flush(); out.push("<hr>"); continue; } para.push(l);
  }
  flush(); shut(); unquote(); return out.join("");
}
function richMD(root) {
  const inl = (n) => {
    if (n.nodeType === 3) return n.data.replace(/\u00a0/g, " ").replace(/\n/g, " "); if (n.nodeType !== 1) return ""; const t = n.tagName; if (t === "BR") return "\n"; if (t === "UL" || t === "OL") return "";
    const x = [...n.childNodes].map(inl).join(""), wrap = (m) => x.trim() ? x.split("\n").map(y => y.trim() ? y.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${m}$2${m}$3`) : y).join("\n") : x;
    if (t === "B" || t === "STRONG") return wrap("**"); if (t === "I" || t === "EM") return wrap("*"); if (t === "S" || t === "DEL" || t === "STRIKE") return wrap("~~"); if (t === "CODE") return x.trim() ? "`" + x + "`" : x;
    if (t === "A") { const u = n.getAttribute("href") || ""; return !/^https?:/.test(u) || x === u ? x : `[${x.replace(/\n/g, " ")}](${u})`; } return /^(P|DIV)$/.test(t) && n.previousSibling ? "\n" + x : x;
  };
  const list = (n, d) => { let k = 0; return [...n.children].map(li => { if (/^(UL|OL)$/.test(li.tagName)) return list(li, d + 1); k++; const t = inl(li).replace(/\s*\n\s*/g, " ").trim(), kids = [...li.children].filter(c => /^(UL|OL)$/.test(c.tagName)).map(c => list(c, d + 1)); return ["  ".repeat(d) + (n.tagName === "OL" ? `${k}. ` : "- ") + t, ...kids].join("\n"); }).join("\n"); };
  const out = []; let run = ""; const end = () => { if (run.trim()) out.push(run.trim()); run = ""; };
  const block = (n) => {
    if (n.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE|HR|PRE)$/.test(n.tagName)) {
      end(); const t = n.tagName; if (t === "HR") out.push("---"); else if (t === "UL" || t === "OL") out.push(list(n, 0)); else if (/^H/.test(t)) { const x = inl(n).replace(/\s*\n\s*/g, " ").trim(); if (x) out.push("#".repeat(Math.min(3, +t[1])) + " " + x); }
      else if (t === "BLOCKQUOTE") { const x = inl(n).trim(); if (x) out.push(x.split("\n").map(y => "> " + y).join("\n")); } else if ([...n.children].some(c => /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE|HR)$/.test(c.tagName))) { n.childNodes.forEach(block); end(); } else { const x = inl(n).replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, ""); if (x.trim()) out.push(x); }
    } else run += inl(n);
  };
  root.childNodes.forEach(block); end(); return out.join("\n\n");
}
const richSame = (a, b) => { const f = (s) => s.replace(/\r/g, "").split("\n").map(l => l.replace(/^\s*([*+-])\s+/, "- ").replace(/^\s*\d+[.)]\s+/, "1. ").replace(/^\s*(---+|\*\*\*+)\s*$/, "---").replace(/^>\s?/, "> ").replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"); return f(a) === f(b); };
/* Notes with tables, code or anything else the formatted editor can't give back exactly are shown as a page and edited as plain text, so nothing is ever lost. */
function richOK(src) { if (/^\s*\|.*\|\s*$|^\s*```|\$\$/m.test(src)) return false; const d = document.createElement("div"); d.innerHTML = richHTML(src); return richSame(src, richMD(d)); }
function richEditor(src, changed) {
  const e = el("div", "rich md"); e.contentEditable = "true"; e.setAttribute("role", "textbox"); e.setAttribute("aria-multiline", "true"); e.setAttribute("aria-label", "Note"); e.dataset.ph = "Start writing"; e.innerHTML = richHTML(src); const bare = () => e.classList.toggle("bare", !e.textContent.trim() && !e.querySelector("li,hr")); bare();
  const cmd = (c, v) => { e.focus(); document.execCommand(c, false, v); bare(); changed(); }, sel = () => { const s = getSelection(); return s.rangeCount && e.contains(s.anchorNode) ? s : null; }, top = (n) => { while (n && n.parentNode !== e) n = n.parentNode; return n; };
  e.onfocus = () => { document.execCommand("defaultParagraphSeparator", false, "p"); document.execCommand("styleWithCSS", false, false); }; e.oninput = () => { bare(); changed(); };
  e.onpaste = (ev) => { ev.preventDefault(); const t = (ev.clipboardData.getData("text/plain") || "").replace(/\r/g, ""); if (/\n|^#{1,3} |^[-*] /.test(t)) document.execCommand("insertHTML", false, richHTML(t)); else document.execCommand("insertText", false, t); };
  e.onclick = (ev) => { const a = ev.target.closest("a"); if (a && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); window.open(a.href, "_blank", "noopener"); } }; e.onpointerover = (ev) => { const a = ev.target.closest("a"); if (a) a.title = "Ctrl+click to open " + a.href; };
  const block = () => { const s = sel(); let n = s && s.anchorNode; while (n && n !== e && !/^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(n.nodeName)) n = n.parentNode; return n && n !== e ? n : null; }, fmtBlock = (t) => { const b = block(); cmd("formatBlock", b && b.nodeName === t ? "P" : t); };
  e.onkeydown = (ev) => {
    if (ev.key === "Tab" && block() && block().nodeName === "LI") { ev.preventDefault(); return cmd(ev.shiftKey ? "outdent" : "indent"); } if (ev.key !== " ") return; const s = sel(), b = block(); if (!s || !s.isCollapsed) return; const rg = document.createRange(); rg.setStart(b || e, 0); rg.setEnd(s.anchorNode, s.anchorOffset); const t = rg.toString();
    if (b && b.nodeName === "LI") return; const act = { "#": ["formatBlock", "H1"], "##": ["formatBlock", "H2"], "###": ["formatBlock", "H3"], "-": ["insertUnorderedList"], "*": ["insertUnorderedList"], "1.": ["insertOrderedList"], ">": ["formatBlock", "BLOCKQUOTE"] }[t]; if (!act) return;
    ev.preventDefault(); s.removeAllRanges(); s.addRange(rg); document.execCommand("delete"); cmd(...act); };
  return { node: e, get: () => richMD(e), bold: () => cmd("bold"), italic: () => cmd("italic"), heading: () => fmtBlock("H2"), list: () => cmd("insertUnorderedList"), numbers: () => cmd("insertOrderedList"), quote: () => fmtBlock("BLOCKQUOTE"), focus: () => e.focus(), lock: (v) => { e.contentEditable = String(!v); },
    link: () => { const s = sel(); const rg = s && s.getRangeAt(0).cloneRange(), text = s ? s.toString() : ""; dialog("Add a link", (d, close, attempt, err) => { const u = labelled(d, "Address", inp("text", "", "https://")), t = labelled(d, "Text", inp("text", text)); const act = el("div", "actions"); act.append(mbtn("Cancel", "", close), mbtn("Add", "primary", attempt(async () => { const v = u.value.trim(); if (!/^https?:\/\/\S+$/i.test(v)) throw new Error("Enter an address that starts with http:// or https://"); close(); e.focus(); const g = getSelection(); if (rg) { g.removeAllRanges(); g.addRange(rg); } document.execCommand("insertHTML", false, `<a href="${esc(v)}">${esc(t.value.trim() || v)}</a>`); changed(); }))); d.append(err, act); }); },
    grab: () => { const s = sel(), some = s && !s.isCollapsed, rg = some ? s.getRangeAt(0).cloneRange() : document.createRange(); if (!some) rg.selectNodeContents(e); const d = el("div"); d.appendChild(rg.cloneContents()); return { some, text: some && !d.querySelector("p,li,h1,h2,h3") ? richMD(d) : richMD(d),
      replace: (m) => { e.focus(); const g = getSelection(); g.removeAllRanges(); g.addRange(rg); let h = richHTML(m); if (some && /^<p>[^]*<\/p>$/.test(h) && h.lastIndexOf("<p>") === 0) h = h.slice(3, -4); if (!some) { e.innerHTML = h; } else document.execCommand("insertHTML", false, h); bare(); changed(); },
      below: (m) => { const b = some ? top(rg.endContainer) : null, d2 = el("div"); d2.innerHTML = richHTML(m); if (b) b.after(...d2.childNodes); else e.append(...d2.childNodes); bare(); changed(); } }; } };
}
function plainEditor(src, changed) {
  const b = inp("area", src, "Start writing"); b.setAttribute("aria-label", "Note"); b.oninput = changed;
  const wrap = (a) => { const { selectionStart: s, selectionEnd: x } = b; b.setRangeText(a + b.value.slice(s, x) + a, s, x, "end"); if (s === x) b.selectionStart = b.selectionEnd = s + a.length; b.focus(); changed(); };
  const lines = (mark) => { const s = b.value.lastIndexOf("\n", b.selectionStart - 1) + 1; let x = b.value.indexOf("\n", b.selectionEnd); if (x < 0) x = b.value.length; b.setRangeText(b.value.slice(s, x).split("\n").map(l => l.startsWith(mark) ? l.slice(mark.length) : mark + l).join("\n"), s, x, "end"); b.focus(); changed(); };
  return { node: b, get: () => b.value, bold: () => wrap("**"), italic: () => wrap("*"), heading: () => lines("## "), list: () => lines("- "), numbers: () => lines("1. "), quote: () => lines("> "), focus: () => b.focus(), lock: (v) => { b.readOnly = v; }, link: () => wrap(""),
    grab: () => { const some = b.selectionEnd > b.selectionStart, s = some ? b.selectionStart : 0, x = some ? b.selectionEnd : b.value.length; return { some, text: b.value.slice(s, x), replace: (m) => { b.setRangeText(m, s, x, "end"); changed(); }, below: (m) => { b.setRangeText("\n\n" + m, x, x, "end"); changed(); } }; } };
}
const SPARK = '<path d="M12 4l1.700 4.800L18.500 10.500l-4.800 1.700L12 17l-1.700-4.800L5.500 10.500l4.800-1.700zM18.500 15.500l.800 2 2 .800-2 .800-.800 2-.800-2-2-.800 2-.800z"/>';
function iconEl(path) { const x = el("span", "ic"); x.innerHTML = svg(path); return x; }
function aiPanelClose(ed, box) { noteAI = null; ed.lock(false); box.replaceChildren(); }
const AI_ACTIONS = [["shorten", "Make it shorter"], ["clearer", "Make it clearer"], ["grammar", "Fix spelling and grammar"], ["hindi", "Translate to Hindi"], ["english", "Translate to English"], ["todos", "Turn into to-dos"]];
function aiPanel(ed, note, box) {
  const hold = ed.grab(); if (!hold.text.trim()) { box.replaceChildren(el("p", "quiet", "Write something first.")); return; }
  const p = el("div", "ai-box"), err = errBox(), say = el("p", "quiet", hold.some ? `Works on the selected text: “${hold.text.replace(/\s+/g, " ").slice(0, 70)}${hold.text.length > 70 ? "…" : ""}”` : "Works on the whole note. Select some text first to change only that."), opts = el("div", "opts"), f = el("form", "addrow"), own = inp("text", "", "Or say what to do, e.g. make it a formal email"), out = el("div"); own.setAttribute("aria-label", "What to do with the text"); own.maxLength = 300;
  const close = () => { noteAI = null; ed.lock(false); box.replaceChildren(); }, x = icon(X, "Close", close); x.classList.add("cl");
  const go = async (action, instruction) => {
    const job = noteAI = {}; err.textContent = ""; ed.lock(true); opts.querySelectorAll("button").forEach(b => b.disabled = true); out.replaceChildren(el("p", "quiet", "Your model is working on it…"), waitBar());
    try {
      const r = await P("notes/ai", { action, instruction, text: hold.text }); if (noteAI !== job) return; out.replaceChildren(); const b = el("div", "b");
      if (r.todos) { if (!r.todos.length) out.append(el("p", "quiet", "It found nothing to do in this text.")); else { const picks = r.todos.map(t => { const c = check(t, true); c.t = t; out.appendChild(c); return c; }); b.append(btn("Add to my to-dos", "primary", async () => { const l = picks.filter(c => c.box.checked); try { for (const c of l) await P("todos/save", { text: c.t }); badges(); close(); toast(`Added ${l.length} to-do${l.length === 1 ? "" : "s"}.`, "Open calendar", () => open("calendar")); } catch (e) { err.textContent = e.message; } })); } }
      else { const m = el("div", "md res"); m.innerHTML = md(r.text); out.appendChild(m); b.append(btn(hold.some ? "Replace the selection" : "Replace the note", "primary", () => { const before = ed.get(); ed.lock(false); hold.replace(r.text); close(); toast("Text replaced.", "Undo", async () => { if (note.id) { await saving; await saveNoteBody(note, before); } }); }), btn("Add below", "", () => { ed.lock(false); hold.below(r.text); close(); }), btn("Copy", "", () => navigator.clipboard.writeText(r.text))); }
      b.append(btn("Discard", "", close)); out.appendChild(b);
    } catch (e) { if (noteAI === job) { out.replaceChildren(); err.textContent = e.message; } } finally { if (noteAI === job) { noteAI = null; ed.lock(false); opts.querySelectorAll("button").forEach(b => b.disabled = false); } }
  };
  for (const [k, label] of AI_ACTIONS) { const b = el("button", "opt", label); b.onclick = () => go(k); opts.appendChild(b); } f.append(own, el("button", "sbtn", "Do it")); f.onsubmit = (e) => { e.preventDefault(); if (own.value.trim()) go("", own.value.trim()); }; p.append(x, say, opts, f, err, out); box.replaceChildren(p);
}
async function saveNoteBody(n, body) { clearTimeout(noteTimer); noteDirty = false; await P("notes/save", { id: n.id, body }); n.body = body; if (page === "notes") draw(); }
function tagRow(n, all) {
  const r = el("div", "tags"), paint = () => {
    r.replaceChildren(); for (const t of n.tags || []) { const c = el("span", "chipx", t), b = el("button"); b.innerHTML = svg(X); b.setAttribute("aria-label", "Remove tag " + t); b.onclick = () => set(n.tags.filter(y => y !== t)); c.appendChild(b); r.appendChild(c); }
    const i = inp("text", "", n.tags && n.tags.length ? "Add tag" : "Add a tag, e.g. UPSC"), dl = el("datalist"); dl.id = "wsTags"; all.forEach(([t]) => { const o = el("option"); o.value = t; dl.appendChild(o); }); i.setAttribute("list", "wsTags"); i.setAttribute("aria-label", "Add a tag"); i.maxLength = 30; const add = () => { const v = i.value.trim(); if (v) set([...(n.tags || []), v]); }; i.onkeydown = (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }; i.onchange = add; r.append(i, dl);
  }, set = async (tags) => { n.tags = tags; if (!n.id) { noteDirty = true; flushNote(); await saving; } if (!n.id) return; try { const x = await P("notes/save", { id: n.id, tags }); n.tags = x.note.tags; paint(); if (n._list) n._list(); } catch (e) { noteState(e.message); } }; paint(); return r;
}
function trashDialog() {
  dialog("Recently deleted", (d, close, attempt, err) => { const l = el("div"); const show = async () => { const { notes } = await P("notes/trash"); l.replaceChildren(...(notes.length ? notes.map(n => row(n.title || "Untitled", `Deleted ${ago(n.at)}`, btn("Restore", "", attempt(async () => { await P("notes/restore", { id: n.id }); await show(); draw(); })))) : [el("p", "quiet", "Nothing here.")])); }; attempt(show)(); const a = el("div", "actions"); a.append(mbtn("Close", "", close)); d.append(el("p", "quiet", "Deleted notes are kept for 30 days."), l, err, a); });
}
let wallTop = 0;
function openNote(n, from) { const b = $("ws").querySelector(".ws-body"); if (b && !note) wallTop = b.scrollTop; note = n; notePlain = false; return morph(from, draw); }
async function closeNote() { flushNote(); await saving; const id = note && note.id; note = null; if (page !== "notes") return; await morph(null, async () => { const s = $("ws").querySelector(".sheet"); if (s) s.style.viewTransitionName = ""; await draw(); const c = id && $("ws").querySelector(`[data-note="${id}"]`); if (c) c.style.viewTransitionName = "sheet"; }); const c = id && $("ws").querySelector(`[data-note="${id}"]`); if (c) c.focus({ preventScroll: true }); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && page === "notes" && note && !document.querySelector(".ws-dlg.open, .modalwrap.open, .menu.open") && !e.defaultPrevented) { if (noteAI) return; const a = $("ws").querySelector(".ai-box .cl"); if (a) a.click(); else closeNote(); } });
async function drawNotes(h, body) { if (note && note.id && !noteDirty) note = (await P("notes/get", { id: note.id }).catch(() => ({ note: null }))).note; if (note && !note.id && note.body === undefined) note = null; return note ? drawNote(h, body) : drawWall(h, body); }
/* All notes as cards, tinted by their first tag */
async function drawWall(h, body) {
  await saving; body.parentNode.dataset.v = "wall"; const ask = () => P("notes/list", { q: noteQ, tag: noteTag, sort: noteSort }); let res = await ask(); if (noteTag && !res.tags.length && !noteQ) { noteTag = ""; res = await ask(); }
  const fresh = (from) => openNote({ title: "", body: "", pinned: 0, tags: noteTag ? [noteTag] : [] }, from).then(() => { const t = $("ws").querySelector(".sheet .title"); if (t) t.focus(); });
  const add = btn("New note", "primary", () => fresh(null)); if (!res.notes.length && !noteQ && !noteTag) { h.append(add); const m = el("div", "ws-empty"); m.append(el("h3", null, "Nothing written yet"), el("p", null, "Write a note, save something from Overview, or tell the assistant “save this as a note”. It can search them when you ask."), btn("Write a note", "primary", () => fresh(null)), ...(res.deleted ? [btn("Recently deleted", "", trashDialog)] : [])); body.appendChild(m); return; }
  const q = inp("search", noteQ, "Search your notes"), bar = el("div", "wall-top"), chips = el("div", "opts"), wall = el("div", "wall"); q.setAttribute("aria-label", "Search notes");
  h.append(moreButton(() => [["updated", "Last changed first"], ["created", "Newest first"], ["title", "A to Z"]].map(([v, l]) => [(noteSort === v ? "✓ " : "") + l, () => { noteSort = v; SS("lai.noteSort", v); draw(); }]).concat(res.deleted ? [[`Recently deleted (${res.deleted})`, trashDialog]] : []), "Sort and more"), add); bar.append(q, chips); body.append(bar, wall);
  const card = (n) => {
    const c = el("button", "card"), hue = tagHue((n.tags || [])[0]); c.dataset.note = n.id; if (hue != null) { c.style.setProperty("--h", hue); c.classList.add("tint"); } if (n.pinned) { const p = iconEl(PIN); p.classList.add("pinned"); p.setAttribute("aria-label", "Pinned"); c.appendChild(p); }
    c.append(el("b", null, n.title || n.preview.slice(0, 60) || "Untitled")); if (n.preview && n.title) c.append(el("span", "tx", n.preview)); const f = el("span", "ft"); f.append(el("span", null, ago(n.updated).replace(/^(yesterday|today), .*/, "$1").replace(/, \d.*$/, ""))); (n.tags || []).slice(0, 2).forEach(t => f.append(el("i", null, t))); c.append(f); c.onclick = () => openNote({ id: n.id }, c); return c;
  };
  let cols = 0; const lay = () => { const k = Math.max(1, Math.min(4, Math.floor((wall.clientWidth + 14) / 284))); if (k === cols && wall._for === res) return; cols = k; wall._for = res; const cs = Array.from({ length: k }, () => el("div", "col")), tall = cs.map(() => 0); for (const n of res.notes) { const i = tall.indexOf(Math.min(...tall)); cs[i].appendChild(card(n)); tall[i] += 90 + Math.min(5, Math.ceil((n.preview || "").length / 38)) * 22 + Math.ceil((n.title || "").length / 28) * 22; } wall.replaceChildren(...cs); if (!res.notes.length) wall.replaceChildren(el("p", "quiet", "No notes match.")); };
  const paint = () => { chips.replaceChildren(); if (res.tags.length) for (const [t] of [["", 0], ...res.tags.slice(0, 14)]) { const b = el("button", "opt", t || "All"); b.setAttribute("aria-pressed", String(noteTag === t)); if (t) { const x = tagHue(t); b.style.setProperty("--h", x); b.classList.add("hue"); } b.onclick = () => { noteTag = noteTag === t ? "" : t; draw(); }; chips.appendChild(b); } lay(); };
  let qt = 0; q.oninput = () => { clearTimeout(qt); qt = setTimeout(async () => { const v = noteQ = q.value, x = await ask().catch(() => null); if (x && v === q.value) { res = x; paint(); } }, 120); }; body.parentNode._after = () => { paint(); body.scrollTop = wallTop; new ResizeObserver(lay).observe(wall); };
}
const PIN = '<path d="M9 4h6l-1 6 3.500 3.500v1.500h-11v-1.500L10 10zM12 15v6"/>';
/* One note as a page of its own */
async function drawNote(h, body) {
  await saving; if (!note || note.body === undefined) { noteDirty = false; return drawNotes(h, body); } body.parentNode.dataset.v = "note"; const n = note, waiting = n.id && /^\*Your model is reading about this/m.test(n.body); if (waiting) timer = setTimeout(() => { if (page === "notes" && note === n && !document.querySelector(".ws-dlg.open") && !typing()) draw(); else if (page === "notes" && note === n) timer = setTimeout(draw, 4000); }, 3000);
  const all = (await P("notes/list", {}).catch(() => ({ tags: [] }))).tags, sheet = el("article", "sheet"), st = el("span", "st"), t = inp("area", n.title, "Title"), nerr = errBox(), aiBox = el("div", "ai-slot"), hue = tagHue((n.tags || [])[0]); if (hue != null) { sheet.style.setProperty("--h", hue); sheet.classList.add("tint"); } sheet.style.viewTransitionName = "sheet"; st.setAttribute("role", "status"); n._list = () => { const x = tagHue((n.tags || [])[0]); sheet.classList.toggle("tint", x != null); if (x != null) sheet.style.setProperty("--h", x); };
  t.setAttribute("aria-label", "Title"); t.maxLength = 200; t.rows = 1; t.className = "title"; const fitT = () => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }, can = richOK(n.body), rich = can && !notePlain, view = !can && !notePlain && !waiting; let ed = null;
  const words = () => { const k = ((ed ? ed.get() : n.body).match(/\S+/g) || []).length; return `${k} word${k === 1 ? "" : "s"}`; }; noteState = (s) => { st.textContent = s === "Saved" ? `Saved, ${words()}` : s; };
  const ch = () => { if (/\n/.test(t.value)) t.value = t.value.replace(/\n+/g, " "); fitT(); n.title = t.value; n.body = ed.get(); noteDirty = true; noteState("Saving…"); clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 700); };
  const swap = () => { flushNote(); notePlain = !notePlain; draw(); }, askIt = () => { flushNote(); newChat(); $("input").value = `\n\nMy note “${n.title || "Untitled"}”:\n${n.body.slice(0, 12000)}`; autosize(); $("input").focus(); $("input").setSelectionRange(0, 0); $("input").scrollTop = 0; };
  const del = async () => { clearTimeout(noteTimer); flushNote(); await saving; if (!n.id) { note = null; return draw(); } try { await P("notes/delete", { id: n.id }); note = null; await morph(null, draw); toast(`Deleted “${(n.title || "Untitled").slice(0, 50)}”.`, "Undo", async () => { await P("notes/restore", { id: n.id }); if (page === "notes" && !note) draw(); }); } catch (e) { nerr.textContent = e.message; } };
  const back = el("button", "back"); back.append(iconEl(BACK), "Notes"); back.onclick = closeNote; h.querySelector(".ttl").replaceChildren(back); st.textContent = waiting ? "Your model is writing…" : words();
  const pin = icon(PIN, n.pinned ? "Unpin" : "Pin to the top", async () => { noteDirty = noteDirty || !n.id; flushNote(); await saving; if (!n.id) return; await P("notes/save", { id: n.id, pinned: !n.pinned }).catch(e => noteState(e.message)); draw(); }); pin.setAttribute("aria-pressed", String(!!n.pinned)); pin.classList.add("pin");
  h.append(st, pin, moreButton(() => [["Ask about it in a chat", askIt], !waiting && [can ? (rich ? "Edit as plain text" : "Edit with formatting") : view ? "Edit as plain text" : "Show as a page", swap], ["Copy the text", () => navigator.clipboard.writeText(`${n.title}\n\n${n.body}`)], ["Delete", del, "danger"]], "More for this note"));
  const hasLink = /https?:\/\//.test(n.body) && (n.body.replace(/https?:\/\/\S+/g, "").match(/\S+/g) || []).length < 40 && !/^#{1,3} /m.test(n.body), fill = hasLink && !waiting && n.id ? el("div", "fill") : null;
  if (fill) { const b = btn("Fill in from the link", "primary", async () => { b.disabled = true; flushNote(); await saving; try { await P("notes/fill", { id: n.id }); draw(); } catch (e) { b.disabled = false; nerr.textContent = e.message; } }); fill.append(el("span", null, "There isn't much here yet. Your model can read the link and write the details."), b); }
  sheet.append(...[nerr, t, tagRow(n, all), fill].filter(Boolean)); body.appendChild(sheet); body.parentNode._after = fitT;
  if (waiting || view) { t.readOnly = true; const m = el("div", "md"); m.innerHTML = md(n.body); if (view && typeof vizHydrate === "function") vizHydrate(m); sheet.appendChild(m); if (waiting) sheet.appendChild(waitBar()); if (view) floatBar(body, btn("Edit", "primary", swap)); return; }
  ed = rich ? richEditor(n.body, ch) : plainEditor(n.body, ch); sheet.appendChild(ed.node); t.oninput = ch; t.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); ed.focus(); } }; if (!rich) ed.node.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "b" || e.key === "i")) { e.preventDefault(); (e.key === "b" ? ed.bold : ed.italic)(); } });
  sheet.onclick = (e) => { if (e.target === sheet) ed.focus(); }; const fm = (path, tip, fn) => { const x = icon(path, tip, fn); x.classList.add("fm"); x.onmousedown = (e) => e.preventDefault(); return x; };      // keep the selection
  const ai = btn("Edit with AI", "ai", () => aiBox.firstChild ? aiPanelClose(ed, aiBox) : aiPanel(ed, n, aiBox)); ai.onmousedown = (e) => e.preventDefault(); ai.prepend(iconEl(SPARK));
  const dock = floatBar(body, fm('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="2.4"/>', "Bold (Ctrl+B)", ed.bold), fm('<path d="M10 5h8M6 19h8M14 5l-4 14"/>', "Italic (Ctrl+I)", ed.italic), fm('<path d="M6 5v14M18 5v14M6 12h12"/>', "Heading (or type ## and a space)", ed.heading), fm('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', "List (or type - and a space)", ed.list), fm('<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 15.5c0-2 3-2 3 0 0 1.500-3 2-3 3.500h3"/>', "Numbered list (or type 1. and a space)", ed.numbers), rich && fm('<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200"/>', "Add a link", ed.link), el("i", "div"), ai); dock.prepend(aiBox);
}

/* ---------- scheduled tasks ---------- */
const SRC = [["web", "Web search"], ["calendar", "Calendar"], ["todos", "To-dos"], ["notes", "Notes"], ["email", "Email (last day)"]];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TEMPLATES = [
  { name: "Morning briefing", prompt: "Write my morning briefing: today's events and to-dos first, then the 5 most important India news stories in one line each.", schedule: { kind: "daily", time: "08:00" }, sources: ["web", "calendar", "todos"] },
  { name: "News on a topic", prompt: "Find what's new this week about [topic] and summarise the 5 most important developments.", schedule: { kind: "weekly", time: "09:00", days: [0] }, sources: ["web"] },
  { name: "Plan my week", prompt: "Look at my calendar, to-dos and notes for the coming week. Point out clashes and busy days, and suggest when to do each open to-do.", schedule: { kind: "weekly", time: "18:00", days: [6] }, sources: ["calendar", "todos", "notes"] },
];
function schedText(s) {
  if (s.kind === "once") return "Once, " + nice(when(s.at) / 1000);
  if (s.kind === "hours") return s.every === 1 ? "Every hour" : `Every ${s.every} hours`;
  const at = clock(when(`2026-01-01T${s.time}`));
  const d = [...(s.days || [])].sort().join("");
  return s.kind === "daily" ? `Every day at ${at}` : `${d === "01234" ? "Every weekday" : d === "56" ? "Every weekend" : d.length === 1 ? `Every ${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][+d]}` : [...d].map(x => DAYS[x]).join(", ")} at ${at}`;
}
let openRun = null, taskWords = "", taskParsing = false;
function until(ts) { const m = Math.round((ts - Date.now() / 1000) / 60); return m < 1 ? "any moment" : m < 60 ? `in ${m} minute${m === 1 ? "" : "s"}` : m < 1440 ? `in ${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? "" : "s"}` : `in ${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? "" : "s"}`; }
function wordsBar(err) {
  const f = el("form", "composer2"), i = inp("text", taskWords, "Every weekday at 8, find UPSC news and list the 5 most important"), b = el("button", "go"); i.maxLength = 600; i.setAttribute("aria-label", "Say what should happen and when"); const lit = () => { b.disabled = taskParsing || !i.value.trim(); b.classList.toggle("busy", taskParsing); b.innerHTML = taskParsing ? '<span class="spin2"></span>' : svg(ARROW); b.setAttribute("aria-label", taskParsing ? "Setting up" : "Set it up"); }; lit(); i.oninput = () => { taskWords = i.value; lit(); }; f.append(i, b);
  f.onsubmit = async (e) => { e.preventDefault(); if (!i.value.trim() || taskParsing) return; taskParsing = true; lit(); err.textContent = ""; try { const { task } = await P("tasks/parse", { text: i.value }); taskParsing = false; if (page === "tasks") taskDialog(null, task, true); } catch (x) { err.textContent = x.message; } taskParsing = false; lit(); }; return f;
}
function runBody(r, act, err) {
  const o = el("div"); if (r.status === "running") o.append(el("p", "quiet", r.stage + "…"), waitBar());
  else if (r.status === "error" || r.status === "missed") { o.append(el("p", r.status === "error" ? "ws-err" : "quiet", r.output), btn(r.status === "error" ? "Try again" : "Run it now", "primary", act(async () => { await P("tasks/run", { id: r.task }); openRun = null; }))); }
  else {
    const m = el("div", "md"); m.innerHTML = md(r.output); o.appendChild(m); if (r.sources.length) { const s = el("div", "from", "Read: "); r.sources.forEach((x, k) => s.append(k ? ", " : "", ext(x.url, x.title || x.url))); o.appendChild(s); }
    const b = el("div", "b"), sv = btn("Save as note", "", async () => { sv.disabled = true; try { const x = await P("notes/save", { title: `${r.name}, ${fmt(new Date(r.started * 1000), { day: "numeric", month: "short" })}`, body: r.output, tags: ["Scheduled"] }); sv.replaceWith(link("Saved, open note", () => { note = { id: x.note.id }; noteTag = noteQ = ""; open("notes"); })); } catch (e) { sv.disabled = false; err.textContent = e.message; } }); b.append(btn("Continue in chat", "", () => continueChat(r, r)), sv, btn("Run again", "", act(async () => { await P("tasks/run", { id: r.task }); openRun = null; }))); o.appendChild(b);
  } return o;
}
/* A task as a tile: when it runs is the biggest thing on it */
function routine(x, act) {
  const s = x.schedule, l = x.last, busy = l && l.status === "running", d = el("article", "rt" + (x.enabled ? "" : " off")), top = el("header"), big = el("div", "big"), sw = tgl(x.enabled, (v) => act(() => P("tasks/save", { id: x.id, enabled: v }))(), "On: " + x.name);
  const parts = s.kind === "hours" ? [`${s.every}`, s.every === 1 ? "hour" : "hours"] : clock(s.kind === "once" ? when(s.at) : when(`2026-01-01T${s.time}`)).split(" "); if (s.kind === "hours") big.append(el("small", null, "every ")); big.append(parts[0], el("small", null, " " + (parts[1] || ""))); top.append(big, sw); d.appendChild(top);
  if (s.kind === "daily" || s.kind === "weekly") { const w = el("div", "days"), on = s.kind === "daily" ? [0, 1, 2, 3, 4, 5, 6] : s.days; w.setAttribute("role", "img"); w.setAttribute("aria-label", schedText(s)); [..."MTWTFSS"].forEach((c, i) => w.appendChild(el("span", on.includes(i) ? "on" : "", c))); d.appendChild(w); } else d.appendChild(el("div", "days text", s.kind === "once" ? `Once, ${fmt(when(s.at), { weekday: "short", day: "numeric", month: "short" })}` : "Around the clock"));
  const nm = el("h3", null, x.name), st = el("p", "st", busy ? l.stage + "…" : l && l.status === "error" ? "The last run failed" : !x.enabled ? "Off" : x.next_run ? `Runs ${until(x.next_run)}` : "Finished"); if (l && l.status === "error" && !busy) st.classList.add("bad"); d.append(nm, st); if (busy) d.appendChild(waitBar());
  const b = el("footer"), go = btn(busy ? "Running…" : l && l.status === "error" ? "Try again" : "Run now", "", act(async () => { await P("tasks/run", { id: x.id }); })); go.disabled = !!busy; b.append(go, btn("Edit", "", () => taskDialog(x))); d.appendChild(b); return d;
}
/* What runs on each of the next seven days */
function weekAhead(tasks) {
  const g = el("section", "ahead"), now = new Date(); g.setAttribute("aria-label", "The week ahead");
  for (let i = 0; i < 7; i++) {
    const d = plus(now, i), wd = (d.getDay() + 6) % 7, c = el("div"), h = el("h4"), l = []; h.append(el("b", null, i === 0 ? "Today" : i === 1 ? "Tomorrow" : fmt(d, { weekday: "short" })), " " + fmt(d, { day: "numeric", month: "short" })); c.append(h);
    for (const t of tasks) { const s = t.schedule; if (!t.enabled) continue; const at = s.kind === "daily" || (s.kind === "weekly" && s.days.includes(wd)) ? s.time : s.kind === "once" && s.at.slice(0, 10) === ymd(d) ? s.at.slice(11, 16) : ""; if (at && !(i === 0 && at < hm(now))) l.push([at, t]); else if (s.kind === "hours") l.push(["", t]); }
    l.sort((a, b) => a[0].localeCompare(b[0])).forEach(([at, t]) => { const b = el("button"); b.append(el("time", null, at ? clock(when(`2026-01-01T${at}`)) : `Every ${t.schedule.every} h`), t.name); b.title = t.name; b.onclick = () => taskDialog(t); c.append(b); }); g.append(c);
  }
  return g;
}
async function drawTasks(h, body) {
  const [{ tasks }, sum, { runs }] = await Promise.all([P("tasks/list"), P("summary"), P("runs/recent")]), err = errBox(), act = doer(err);
  if (runs.some(x => x.status === "running")) timer = setTimeout(() => { if (page === "tasks" && !document.querySelector(".ws-dlg.open") && !typing()) draw(); else if (page === "tasks") timer = setTimeout(draw, 4000); }, 3000);
  const hero = el("section", "hero2"); h.append(btn("Set up by hand", "", () => taskDialog())); hero.append(el("h3", "ask", tasks.length ? "What else should run by itself?" : "What should your model do by itself, and when?"), wordsBar(err), err); const ideas = TEMPLATES.filter(x => !tasks.some(y => y.name === x.name)); if (ideas.length && !tasks.length) { const o = el("div", "opts"); ideas.forEach(x => { const b = el("button", "opt", x.name); b.title = x.prompt; b.onclick = () => taskDialog(null, x); o.appendChild(b); }); hero.appendChild(o); } if (!tasks.length) body.appendChild(hero);
  if (sum.low_battery && tasks.some(x => x.enabled)) hero.appendChild(el("p", "quiet mid2", "Battery is low, so tasks are waiting for the charger. “Run now” still works."));
  if (tasks.length) hero.classList.add("less"); else { hero.classList.add("solo"); hero.appendChild(el("p", "quiet mid2", "The result appears here with a notification. Tasks run while Locally AI is on; one missed by less than 12 hours runs when it starts again.")); return; }
  const g = el("div", "rts"); [...tasks].sort((a, b) => !!b.enabled - !!a.enabled || (a.next_run || 9e12) - (b.next_run || 9e12)).forEach(x => g.appendChild(routine(x, act))); const cols = el("div", "sched"), left = el("div"); left.append(hero, g); cols.append(left); body.append(weekAhead(tasks), cols);
  const f = el("section", "feed2"); f.appendChild(el("h3", "sec", "Results")); cols.appendChild(f); if (!runs.length) { f.appendChild(el("p", "quiet", "Results show up here after a task has run.")); return; }
  if (openRun === null) openRun = (runs.find(x => !x.seen && x.status !== "running") || runs.find(x => x.status === "done") || runs[0]).id; let last = "";
  for (const x of runs) {
    const d = new Date(x.started * 1000), k = ymd(d) === ymd(new Date()) ? "Today" : ymd(d) === ymd(plus(new Date(), -1)) ? "Yesterday" : fmt(d, { weekday: "long", day: "numeric", month: "long" }); if (k !== last) f.appendChild(el("h4", null, last = k));
    const open = x.id === openRun, it = el("article", "res2" + (open ? " open" : "") + (!x.seen && x.status !== "running" ? " unread" : "")), b = el("button", "hd2"), sm = el("span", "sm", x.status === "running" ? x.stage + "…" : x.summary); if (x.status === "error") sm.classList.add("bad"); b.setAttribute("aria-expanded", String(open)); b.append(el("time", null, clock(d)), el("b", null, x.name), sm, iconEl('<path d="M6 9l6 6 6-6"/>')); it.appendChild(b);
    if (open) { const c = el("div", "bd2"); c.appendChild(runBody(x, act, err)); it.appendChild(c); if (!x.seen && x.status !== "running") P("runs/seen", { id: x.id }).then(badges).catch(() => {}); } b.onclick = () => { openRun = open ? "" : x.id; draw(); }; f.appendChild(it);
  }
}
function continueChat(t, r) {
  newChat(); current.title = t.name; current.messages.push({ role: "user", content: t.prompt }, { role: "assistant", content: r.output, reasoning: "", model: t.model || prefs.model, steps: [] });
  chats.unshift(current); save(); renderThread(); placeComposer(); renderList();
}
function taskDialog(t, preset, fromWords) {
  const x = t || preset || { name: "", prompt: "", schedule: { kind: "daily", time: "08:00" }, sources: ["web"] }, s = x.schedule;
  dialog(t ? "Edit task" : fromWords ? "Check your task" : "New task", (d, close, attempt, err) => {
    if (fromWords) d.appendChild(el("p", "quiet", `Your model understood: ${schedText(s).replace(/^E/, "e")}. Change anything that isn't right, then save.`));
    const prompt = labelled(d, "What should it do?", inp("area", x.prompt, "e.g. Find new government job notifications for graduates and list the last dates")), name = labelled(d, "Name", inp("text", x.name, "Optional")); name.maxLength = 80;
    d.appendChild(el("label", null, "It may use")); const l = el("div", "line"), src = SRC.map(([k, label]) => { const c = check(label, x.sources.includes(k)); c.k = k; l.appendChild(c); return c; }); d.appendChild(l);
    d.appendChild(el("label", null, "When")); const extra = el("div"), kind = picker([{ value: "daily", label: "Every day" }, { value: "weekly", label: "On certain days" }, { value: "hours", label: "Every few hours" }, { value: "once", label: "Once" }], s.kind, () => paint()); d.append(kind, extra);
    const time = inp("time", s.time || "08:00"), every = inp("number", s.every || 6), at = inp("datetime-local", s.at || `${ymd(plus(new Date(), 1))}T09:00`), days = DAYS.map((n, i) => check(n, (s.days || [0]).includes(i))); every.min = 1; every.max = 168;
    const paint = () => { extra.replaceChildren(); if (kind.value === "weekly") { const w = el("div", "line"); w.style.marginTop = "10px"; w.append(...days); extra.appendChild(w); }
      if (kind.value === "hours") labelled(extra, "Hours between runs", every); else if (kind.value === "once") labelled(extra, "Date and time", at); else labelled(extra, "Time", time); }; paint();
    d.appendChild(el("label", null, "Model")); const ids = models.filter(m => /^(Chat|Fast|Think|Code)/.test(m.id)); const mp = picker([{ value: "", label: "Default (Qwen3 8B)" }, ...ids.map(m => ({ value: m.id, label: shortName(m.id), group: groupOf(m.id) }))], x.model || ""); d.appendChild(mp);
    const tryBox = el("div", "try"), tryIt = mbtn("Try it now", "", async () => {
      err.textContent = ""; if (/\[topic\]/.test(prompt.value)) { err.textContent = "Replace [topic] with what you want to follow."; return; } tryIt.disabled = true; const line = el("p", "quiet", "Starting…"); tryBox.replaceChildren(line, waitBar());
      try { const { id } = await P("tasks/try", { prompt: prompt.value, model: mp.value, sources: src.filter(c => c.box.checked).map(c => c.k) }); for (;;) { await new Promise(z => setTimeout(z, 1200)); if (!(d.isConnected && d.parentNode.classList.contains("open"))) return; const x = await P("tasks/tried", { id }); if (x.status === "running") { line.textContent = x.stage + "…"; continue; } if (x.status === "error") throw new Error(x.output); const m = el("div", "md res"); m.innerHTML = md(x.output); tryBox.replaceChildren(el("p", "quiet", "This is what you'd get. Nothing is saved yet."), m); break; } }
      catch (e) { tryBox.replaceChildren(); err.textContent = e.message; } tryIt.disabled = false; });
    const act = el("div", "actions"); if (t) { let armed = false; const b = mbtn("Delete", "danger", attempt(async () => { if (!armed) { armed = true; b.textContent = "Click again to delete"; return; } await P("tasks/delete", { id: t.id }); close(); draw(); })); act.appendChild(b); }
    act.append(tryIt, mbtn("Cancel", "", close), mbtn("Save", "primary", attempt(async () => {
      if (/\[topic\]/.test(prompt.value)) throw new Error("Replace [topic] with what you want to follow.");
      const k = kind.value, sc = k === "hours" ? { kind: k, every: +every.value } : k === "once" ? { kind: k, at: at.value } : k === "weekly" ? { kind: k, time: time.value, days: days.flatMap((c, i) => c.box.checked ? [i] : []) } : { kind: k, time: time.value };
      const r = await P("tasks/save", { ...(t ? { id: t.id } : {}), name: name.value, prompt: prompt.value, model: mp.value, schedule: sc, sources: src.filter(c => c.box.checked).map(c => c.k), enabled: t ? !!t.enabled || k === "once" : true });
      taskWords = ""; close(); draw(); toast(`Saved. ${r.task.next_run ? "Next run: " + nice(r.task.next_run) + "." : ""}`);
    }))); d.append(err, tryBox, act);
  });
}

/* ---------- inbox ---------- */
let mail = null, mailQ = "in:inbox", mailAcc = "", mailCat = "", sorting = "", openMail = null, mailText = {}, reply = null;
const VIEWS = [["in:inbox", "Inbox"], ["in:inbox is:unread", "Unread"], ["in:inbox newer_than:1d", "Last day"], ["is:starred", "Starred"]];
const sender = (m) => m.from.replace(/\s*<[^>]*>$/, "").replace(/^"|"$/g, "") || m.from;
async function drawInbox(h, body) {
  const c = await conns(), al = c.mail || [];
  if (!al.length) { mail = null; const m = el("div", "ws-empty"); m.append(el("h3", null, "Bring your mail here"), el("p", null, "Your own model sorts and summarises it and drafts replies. Nothing is ever sent from this page."), btn("Connect Gmail", "primary", gmailDialog), btn("Connect another mail server", "", mailDialog)); body.appendChild(m); return; }
  if (mailAcc && !al.some(a => a.address === mailAcc)) mailAcc = ""; if (!mail) { mail = await P("inbox/list", { query: mailQ, account: mailAcc || undefined }); mailCat = ""; if (openMail && !mail.messages.some(m => m.id === openMail)) openMail = null; }
  const reload = () => { mail = null; draw(); }, todo = mail.messages.filter(m => !m.sorted);
  if (al.length > 1) { const p = picker([{ value: "", label: "All accounts" }, ...al.map(a => ({ value: a.address, label: a.address }))], mailAcc, v => { mailAcc = v; reload(); }); p.style.minWidth = "150px"; h.append(p); }
  h.append(seg2("segs", VIEWS, mailQ, v => { mailQ = v; reload(); }, "View"), btn("Refresh", "", reload)); const so = btn(sorting || `Sort ${todo.length} with AI`, "primary", sortMail); so.disabled = !!sorting; if (sorting || todo.length) h.append(so);
  const g = el("div", "inbox" + (openMail ? " open" : "")), left = el("div", "mails"), right = el("div", "mail-read"); left.dataset.keep = "mails"; g.append(left, right); body.appendChild(g);
  for (const e of [mail.error, ...(mail.errors || [])].filter(Boolean)) left.appendChild(el("div", "ws-err", e)); if (!mail.messages.length) left.appendChild(el("p", "quiet", "No emails here."));
  const any = mail.messages.some(m => m.sorted);
  for (const cat of [...mail.categories, ""]) {
    const ms = mail.messages.filter(m => (m.sorted ? m.sorted.category : "") === cat); if (!ms.length) continue; if (any) left.appendChild(el("h3", null, cat || "Not sorted yet"));
    for (const m of ms) {
      const b = el("button", "mail" + (m.unread ? " unread" : "") + (m.id === openMail ? " on" : "")), d = new Date(m.date); b.append(el("span", "dot"), el("span", "who", sender(m)), el("time", null, isNaN(d) ? "" : ymd(d) === ymd(new Date()) ? clock(d) : fmt(d, { day: "numeric", month: "short" })), el("span", "sj", m.subject || "(no subject)"), el("span", "sn", m.sorted ? m.sorted.summary : m.snippet));
      b.onclick = () => { if (reply && reply.id !== m.id) reply = null; openMail = m.id; draw(); }; left.appendChild(b);
    }
  }
  const m = mail.messages.find(x => x.id === openMail); if (!m) { const e = el("p", "quiet", "Choose an email to read it."); e.style.margin = "auto"; right.appendChild(e); return; }
  const back = btn("Back to the list", "", () => { openMail = null; draw(); }); back.style.cssText = "align-self:start;margin-bottom:12px"; if (innerWidth <= 860) right.appendChild(back);
  const shut = icon(X, "Close (Esc)", () => { openMail = null; draw(); }); shut.classList.add("shut"); right.append(shut); const tx = el("div", "tx"), err = errBox(); right.append(el("h3", null, m.subject || "(no subject)"), el("div", "hd", `${m.from}${m.account && al.length > 1 ? `, to ${m.account}` : ""}${isNaN(new Date(m.date)) ? "" : `, ${fmt(new Date(m.date), { weekday: "short", day: "numeric", month: "short" })} ${clock(new Date(m.date))}`}`), tx);
  const put = (r) => { tx.replaceChildren(...linkify(r.body || "(no text)")); if (r.attachments.length) tx.append(`\n\nAttached: ${r.attachments.join(", ")}`); };
  if (mailText[m.id]) put(mailText[m.id]); else { tx.textContent = "Opening…"; post("/gmail/read", { id: m.id }).then(r => { mailText[m.id] = r; put(r); }).catch(e => { tx.textContent = ""; err.textContent = e.message; }); }
  const rp = el("div", "rp"), l = el("div", "l"), hint = inp("text", reply ? reply.hint : "", "What do you want to say? For example: yes, Tuesday works"), go = btn(reply && reply.body ? "Write it again" : "Write a reply", "", async () => {
    go.disabled = true; go.textContent = "Writing…"; err.textContent = ""; try { const r = await P("inbox/reply", { id: m.id, hint: hint.value }); reply = { id: m.id, hint: hint.value, ...r }; if (openMail === m.id && page === "inbox") return draw(); } catch (e) { err.textContent = e.message; } go.disabled = false; go.textContent = "Write a reply"; });
  hint.setAttribute("aria-label", "What do you want to say?"); hint.onkeydown = (e) => { if (e.key === "Enter") go.click(); }; l.append(hint, go); rp.append(l, err);
  if (reply && reply.id === m.id && reply.body) { const a = inp("area", reply.body); a.setAttribute("aria-label", "Your reply"); a.oninput = () => { reply.body = a.value; }; const msg = el("span", "quiet", `To ${reply.to}`), sv = btn("Save to drafts", "primary", async () => { sv.disabled = true; err.textContent = ""; try { await post("/gmail/draft", { to: reply.to, subject: reply.subject, in_reply_to: reply.in_reply_to, account: reply.account, body: a.value }); msg.textContent = "Saved in your drafts. Open your mail app to send it."; reply = null; } catch (e) { err.textContent = e.message; sv.disabled = false; } }), f = el("div", "l"); f.style.alignItems = "center"; f.append(sv, msg); rp.append(a, f); }
  right.appendChild(rp);
}
document.addEventListener("keydown", (e) => {
  if (page !== "inbox" || !mail || e.ctrlKey || e.metaKey || e.altKey || typing() || $("settings").classList.contains("open") || document.querySelector(".ws-dlg.open, .menu.open, #find:not([hidden])")) return;
  if (e.key === "Escape" && openMail) { if (reply && reply.body) return; openMail = null; return draw(); }
  const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key]; if (!step) return; const l = [...$("ws").querySelectorAll(".mail")]; if (!l.length) return; e.preventDefault(); const at = l.findIndex(x => x === document.activeElement || (document.activeElement === document.body && x.classList.contains("on"))), b = l[Math.max(0, Math.min(l.length - 1, at + step))]; b.focus(); b.scrollIntoView({ block: "nearest" }); if (openMail) b.click();
});
function linkify(text) { return text.split(/(https?:\/\/[^\s<>"')\]]+)/).map((x, i) => i % 2 ? (() => { const a = ext(x, x.length > 70 ? x.slice(0, 67) + "…" : x); a.title = x; return a; })() : x); }
async function sortMail() {
  const box = mail, todo = box.messages.filter(m => !m.sorted); delete box.error; const show = () => { if (page === "inbox" && !typing()) draw(); };
  try { for (let i = 0; i < todo.length; i += 5) { sorting = `Sorting ${Math.min(i + 5, todo.length)} of ${todo.length}…`; show(); const part = todo.slice(i, i + 5), r = await P("inbox/sort", { messages: part.map(({ id, account, from, subject, snippet }) => ({ id, account, from, subject, snippet })) }); part.forEach(m => { m.sorted = r.sorted[m.id]; }); } }
  catch (e) { box.error = "Sorting stopped: " + e.message; }
  sorting = ""; show();
}

/* ---------- compare, and models for this computer ---------- */
const cmp = { a: "", b: "", prompt: "", ctl: null, res: null, voted: "", err: "", tab: "mine", mode: "one", more: false, kind: "all", use: "", asking: false, topic: "Everyday", set: null, board: "" };
const QSETS = {
  "Everyday": ["Suggest a simple dinner for four people with rice, tomatoes, eggs and spinach, with short steps.", "Write a polite message to my landlord asking to fix a leaking tap this week.", "Explain what inflation is to a 12-year-old, with an example from an Indian market.", "I have 3 hours free on Sunday and want to start exercising. Give me a realistic plan.", "What should I check before buying a second-hand laptop?"],
  "Coding": ["Write a Python function that returns the longest word in a sentence. Handle punctuation and an empty string.", "This JavaScript logs undefined: const a = [1,2,3].forEach(x => x * 2); console.log(a). Explain why and fix it.", "Write an SQL query that finds the three customers with the highest total order value from tables customers(id, name) and orders(id, customer_id, amount).", "Explain the difference between a list and a set in Python and when to use each, with one short example.", "Write a bash one-liner that counts how many .py files are in the current folder and all its subfolders, and explain it."],
  "Hindi": ["हिंदी में समझाइए कि यूपीआई कैसे काम करता है, आसान भाषा में।", "दिवाली की छुट्टी के लिए अपने मैनेजर को हिंदी में एक छोटा और विनम्र ईमेल लिखिए।", "Translate into natural Hindi: “Please send me the documents by Friday evening, otherwise the application will be delayed.”", "“नाच न जाने आँगन टेढ़ा” का अर्थ बताइए और एक वाक्य में प्रयोग कीजिए।", "Hinglish mein batao: subah jaldi uthne ki aadat kaise banayein? 4 tips do."],
  "UPSC and exams": ["Explain the difference between Fundamental Rights and Directive Principles of State Policy in about 120 words.", "What is the role of the Finance Commission of India? Give the constitutional article and its main functions.", "Discuss two causes and two effects of the Green Revolution in India.", "Explain the doctrine of basic structure and name the case that established it.", "Give a balanced view: should India hold simultaneous elections? Two points on each side."],
  "Summarising": ["Summarise in 2 sentences: The city council voted 7 to 2 on Tuesday to replace diesel buses with 120 electric ones by 2028. The plan costs 340 crore rupees, half of it paid by the central government. Two members objected that charging stations aren't funded yet. The first 20 buses arrive in March.", "List only the decisions in this meeting note: We talked about the logo for a long time. Riya will send three versions by Monday. The launch moves from 5 to 12 May. Aman thinks the price is high but we keep 499 for now. Coffee machine is broken again.", "Give a one-line headline and 3 bullet points: Researchers followed 4,000 adults for six years and found that those who walked at least 7,000 steps a day had a 30% lower risk of heart disease. Walking faster made little difference. The study couldn't prove cause and effect.", "Rewrite in under 25 words: Due to the fact that the weather has been extremely bad over the course of the last few days, we have unfortunately had to take the decision to postpone the outdoor event until a later date which will be announced soon.", "What are the 2 most important numbers in this text and why? Sales rose 4% to 82 crore, but returns doubled from 3% to 6% after the new packaging, and the support team grew from 11 to 14 people."],
  "Reasoning": ["A train leaves at 14:35 and the journey takes 2 hours 50 minutes, with a 20-minute delay on the way. When does it arrive? Show the steps.", "Asha is older than Ravi. Ravi is older than Meena. Karan is younger than Meena. Who is second oldest? Explain briefly.", "A shirt costs 800 rupees after a 20% discount. What was the original price? Show the steps.", "If all roses are flowers and some flowers fade quickly, can we conclude that some roses fade quickly? Explain.", "You have a 3-litre jug and a 5-litre jug. How do you measure exactly 4 litres?"],
};
async function ask(model, prompt, r, paint, short) {
  const t0 = performance.now();
  const res = await fetch(API + "/v1/chat/completions", { method: "POST", signal: cmp.ctl.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, stream: true, max_tokens: 1500, messages: [{ role: "system", content: "You are a helpful assistant." + (short ? " Answer in under 180 words." : "") }, { role: "user", content: prompt }] }) });
  if (!res.ok) { let m = `Error ${res.status}`; try { m = (await res.json()).error.message || m; } catch {} throw new Error(m); }
  const rd = res.body.getReader(), dec = new TextDecoder(); let buf = "";
  for (;;) {
    const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true });
    let nl; while ((nl = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!l.startsWith("data:") || l.includes("[DONE]")) continue; try { const j = JSON.parse(l.slice(5)), c = j.choices && j.choices[0] && j.choices[0].delta; if (j.error) throw Object.assign(new Error(j.error.message || "The model stopped"), { real: 1 }); if (c && c.content) { if (r.first == null) r.first = (performance.now() - t0) / 1000; r.text += c.content; paint(); } if (j.timings) r.speed = j.timings.predicted_per_second; } catch (e) { if (e.real) throw e; } }
  }
  r.text = r.text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, "") || "(empty answer)"; r.secs = (performance.now() - t0) / 1000; r.words = (r.text.match(/\S+/g) || []).length; r.done = true;
}
const modelName = (id) => `${shortName(id)} (${groupOf(id)})`;
function chatWith(id) { newChat(); selectModel(id); $("stat").textContent = `Using ${shortName(id)}`; }
/* Facts side by side; the better value of each row is marked. rs: [{model, first, secs, speed, words}] */
function factsTable(rs) {
  const t = el("table", "score facts"), hd = el("tr"); hd.append(el("th"), ...rs.map(r => el("th", null, shortName(r.model)))); t.appendChild(hd);
  for (const [label, k, f, better] of [["Writing speed", "speed", v => `${v.toFixed(1)} tokens a second`, 1], ["First words after", "first", v => `${v.toFixed(1)} s`, -1], ["Whole answer in", "secs", v => `${v.toFixed(1)} s`, -1], ["Length", "words", v => `${Math.round(v)} words`, 0]]) {
    const v = rs.map(r => r[k]); if (v.some(x => x == null)) continue; const tr = el("tr"); tr.appendChild(el("td", null, label)); v.forEach((x, i) => { const best = better && Math.abs(v[0] - v[1]) > 0.08 * Math.max(...v) && (better > 0 ? x === Math.max(...v) : x === Math.min(...v)), c = el("td", best ? "best" : null, f(x)); tr.appendChild(c); }); t.appendChild(tr);
  } return t;
}
function winnerRow(ids) { const b = el("div", "cmp-vote"); ids.forEach((id, i) => b.append(btn(`Chat with ${shortName(id)}`, i ? "" : "primary", () => chatWith(id)))); return b; }
const cmpModels = () => { const ids = models.filter(m => !/^Translate/.test(m.id)); return [{ value: "", label: "Surprise me" }, ...ids.map(m => ({ value: m.id, label: shortName(m.id), group: groupOf(m.id) }))]; };
function pickTwo() {
  const pool = models.filter(m => /^(Chat|Fast|Think|Code|Reason)/.test(m.id)).map(m => m.id), any = (not) => { const p = pool.filter(x => !not.includes(x)); return p[Math.floor(Math.random() * p.length)]; }, a = cmp.a || any([cmp.b]), b = cmp.b || any([a]);
  if (controller) throw new Error("Wait for the chat reply to finish first."); if (!a || !b) throw new Error("The models aren't running. Close Locally AI and open it again"); if (a === b) throw new Error("Choose two different models."); return [a, b];
}
const MODEL_TABS = [["mine", "My models"], ["get", "Get more"], ["compare", "Compare"]];
async function drawCompare(h, body) {
  h.append(seg2("segs", MODEL_TABS, cmp.tab, v => { cmp.tab = v; draw(); }, "Page")); if (cmp.tab === "mine") return drawMine(h, body); if (cmp.tab === "get") return drawModels(h, body);
  return drawArena(h, body, await P("votes/list"));
}
function goModels(tab, mode) { cmp.tab = tab; if (mode) cmp.mode = mode; if (page === "compare") draw(); else open("compare"); }
const sayGroup = { Fast: "Quick answers", Chat: "Everyday chat and writing", Think: "Hard problems, step by step", Code: "Programming", Reason: "Long reasoning", Vision: "Reads images", Translate: "Translation" };
async function drawMine(h, body) {
  const [c, { models: files }] = await Promise.all([P("models/config"), P("models/installed")]), err = errBox(), uniq = new Map(files.map(f => [f.path, f.size])), def = LS("lai.defaultModel", ""), redo = () => { if (page === "compare" && cmp.tab === "mine" && !document.querySelector(".ws-dlg.open")) draw(); };
  subtitle(h, `${files.length} models, ${gb([...uniq.values()].reduce((a, b) => a + b, 0))}. ${gb(c.free)} free.`); body.append(err, jobsBox(redo)); pollInst(); let g = ""; const order = ["Chat", "Fast", "Think", "Reason", "Code", "Vision", "Translate"], pos = (x) => { const n = order.indexOf(groupOf(x.id)); return n < 0 ? 99 : n; };
  const HUE = { Chat: 24, Fast: 130, Think: 275, Reason: 300, Code: 215, Vision: 185, Translate: 340 }, kinds = {}, seen = new Set(); for (const f of files) if (f.exists && !seen.has(f.path)) { seen.add(f.path); const k = groupOf(f.id); kinds[k] = (kinds[k] || 0) + f.size; }
  if (files.length) { const all = Object.values(kinds).reduce((a, b) => a + b, 0) + c.free, bar = el("div", "disk"), say = el("div", "disk-say"); bar.setAttribute("aria-hidden", "true"); for (const k of [...order, ...Object.keys(kinds).filter(x => !order.includes(x))]) if (kinds[k]) { const i = el("i"), t = el("span", null, `${k} ${gb(kinds[k])}`); i.style.width = 100 * kinds[k] / all + "%"; for (const x of [i, t]) x.style.setProperty("--h", HUE[k] ?? 30); bar.append(i); say.append(t); } bar.append(el("i", "free")); say.append(el("span", "left", `Free ${gb(c.free)}`)); body.append(bar, say); }
  const grid = el("div", "tiles"); body.appendChild(grid); g = grid;
  for (const m of files.sort((a, b) => pos(a) - pos(b) || a.id.localeCompare(b.id))) {
    const on = models.find(x => x.id === m.id), ok = m.exists && on, d = el("article", "tile" + (ok ? "" : " off")), go = el("button", "main2"), hd = el("span", "kind", groupOf(m.id)); hd.style.setProperty("--h", HUE[groupOf(m.id)] ?? 30); go.append(hd, el("b", null, shortName(m.id)), el("span", "tx", m.exists ? sayGroup[groupOf(m.id)] || "" : "The file is missing. Is its drive connected?")); const ft = el("span", "ft"); ft.append(el("span", null, `${gb(m.size)}${m.shared.length ? ", shared file" : ""}`)); if (m.id === def) ft.append(el("i", null, "Default")); if (on && on.status === "loaded") ft.append(el("i", "ok", "Loaded")); go.append(ft); go.disabled = !ok; go.setAttribute("aria-label", "Chat with " + shortName(m.id)); go.onclick = () => chatWith(m.id);
    d.append(go, moreButton(() => [ok && ["Chat with it", () => chatWith(m.id)], [m.id === def ? "Stop using it for new chats" : "Use it for new chats", () => { SS("lai.defaultModel", m.id === def ? "" : m.id); draw(); }], ["Compare it with another", () => { cmp.a = m.id; cmp.b = ""; cmp.set = cmp.res = null; goModels("compare"); }], ["Copy the file's location", () => navigator.clipboard.writeText(m.path)], ["Remove…", () => removeDialog(m), "danger"]], "More for " + shortName(m.id))); grid.appendChild(d);
  }
  const more = el("div"); body.appendChild(more); foundFiles(more, err, redo); const f = el("header", "mg"); f.append(el("h3", null, "Folders"), el("span", "quiet", "Where models are kept and loaded from")); const fb = el("div", "conn"); fb.appendChild(f); body.appendChild(fb); folderRows(fb, c, err, redo);
}
function foundFiles(box, err, again) {
  P("models/scan").then(({ files: l }) => { if (!l.length || !box.isConnected && !box.parentNode) return; const x = el("header", "mg"); x.append(el("h3", null, "Not in your menu yet"), el("span", "quiet", "Model files found in your folders")); box.appendChild(x);
    for (const f of l) { const r = el("div", "mrow"), n = el("div"); n.append(el("b", null, f.title), el("small", f.supported ? null : "bad", f.supported ? `${gb(f.size)}, ${f.path}` : `Your llama.cpp doesn't support this kind (${f.arch || "unknown"})`)); r.append(n); if (f.supported) r.append(btn("Add", "", async (e) => { const b = e.currentTarget; b.disabled = true; try { await P("models/add", { path: f.path }); await pollInst(); again(); } catch (x) { err.textContent = x.message; b.disabled = false; } })); box.appendChild(r); } }).catch(e => { err.textContent = e.message; });
}
function folderRows(box, c, err, again) {
  const say = (e) => { err.textContent = e.message; };
  box.append(row("Save new models in", `${c.install_dir}${c.install_ok ? `, ${gb(c.free)} free` : ". This folder isn't there. Is its drive connected?"}`, ...(c.install_dir !== c.default_dir ? [btn("Use the usual folder", "", () => P("models/config_save", { install_dir: c.default_dir, create: true }).then(again, say))] : []), btn("Change", "", () => folderDialog("Save new models in", c.install_dir, "Use this folder", async (p) => { await P("models/config_save", { install_dir: p }); again(); }))));
  for (const x of c.extra_dirs) box.append(row(x.path, x.ok ? "Also searched for models" : "This folder isn't there right now", btn("Remove", "danger", () => P("models/config_save", { remove_dir: x.path }).then(again, say))));
  box.append(row("Load models from another folder", "For .gguf files you already have, for example from LM Studio or on another drive. They stay where they are.", btn("Add folder", "", () => folderDialog("Load models from", "~", "Add this folder", async (p) => { await P("models/config_save", { add_dir: p }); again(); }))));
}
/* Two models, one question (or five). Nothing says who wrote what until you have voted. */
async function drawArena(h, body, votes) {
  const s = cmp.set, res = s ? s.ans[s.votes.length] : cmp.res, err = errBox(); err.textContent = cmp.err; if (s && s.votes.length >= s.qs.length) return drawVerdict(h, body, votes); if (res) return drawDuel(h, body, res, err);
  body.parentNode.dataset.v = "start"; const start = el("section", "arena"), vs = el("div", "vs"), opts = cmpModels(), slot = (k, side) => { const d = el("div", "slot"), sub = el("span", "quiet"), say = () => { const v = cmp[k]; sub.textContent = v ? sayGroup[groupOf(v)] || groupOf(v) : "Picked at random, so you can't guess"; }; d.append(el("span", "side", side), picker(opts, cmp[k], x => { cmp[k] = x; say(); }), sub); say(); return d; };
  vs.append(slot("a", "First model"), el("span", "vsx", "vs"), slot("b", "Second model")); const f = el("form", "composer2 tall2"), q = inp("area", cmp.prompt, "Ask them both the same thing"), go = el("button", "go"); q.rows = 2; q.setAttribute("aria-label", "Question"); go.innerHTML = svg(ARROW); go.setAttribute("aria-label", "Compare"); const lit = () => { go.disabled = !q.value.trim() || !!cmp.ctl; }; q.oninput = () => { cmp.prompt = q.value; lit(); }; q.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (q.value.trim()) run(); } }; lit(); f.onsubmit = (e) => { e.preventDefault(); run(); }; f.append(q, go);
  const o = el("div", "sets"); for (const [k, l] of Object.entries(QSETS)) { const b = el("button", "setc"); b.append(el("b", null, k), el("span", null, l[0])); b.onclick = () => setDialog(k); o.appendChild(b); } start.append(vs, f, err, el("h3", "sec", "Or let them answer five questions"), el("p", "quiet", "A fairer picture than one question. Takes 5 to 10 minutes, and you can do other things meanwhile."), o); body.appendChild(start); board(body, votes);
}
function setDialog(k) { dialog(`${k}: five questions`, (d, close, attempt, err) => { const l = el("ol"); QSETS[k].forEach(q => l.appendChild(el("li", null, q))); const a = el("div", "actions"); a.append(mbtn("Cancel", "", close), mbtn("Start", "primary", attempt(async () => { pickTwo(); cmp.topic = k; close(); runSet(); }))); d.append(l, el("p", "quiet", `${cmp.a ? shortName(cmp.a) : "A random model"} against ${cmp.b ? shortName(cmp.b) : "a random model"}.`), err, a); }); }
function drawDuel(h, body, res, err) {
  const s = cmp.set, voted = s ? "" : cmp.voted, [A, B] = res, ready = A.done && B.done, at = s ? s.votes.length : 0; body.parentNode.dataset.v = "duel" + at; const leave = () => { if (cmp.ctl) cmp.ctl.abort(); cmp.set = null; cmp.res = null; cmp.voted = ""; cmp.err = ""; draw(); };
  const top = el("section", "duel-q"); if (s) { const p = el("div", "dots"); p.setAttribute("role", "img"); p.setAttribute("aria-label", `Question ${at + 1} of ${s.qs.length}`); s.qs.forEach((_, i) => p.appendChild(el("i", i < at ? "done" : i === at ? "now" : ""))); const all = s.ans.flat().filter(r => r.done).length; top.append(p, el("span", "quiet", `${s.topic}, question ${at + 1} of ${s.qs.length}${cmp.ctl ? `. ${all} of ${2 * s.qs.length} answers written` : ""}`)); } top.append(el("h3", "q2", s ? s.qs[at] : cmp.asked), err); body.appendChild(top);
  const g = el("div", "duel"); res.forEach((r, i) => { const d = el("article", "side2" + (voted ? voted === r.model ? " won" : " lost" : "")), hd = el("header"), m = el("div", "md"); if (voted) hd.append(el("b", null, shortName(r.model)), el("span", "quiet", groupOf(r.model)), voted === r.model ? el("em", null, "Your pick") : ""); else hd.append(el("b", null, i ? "Right" : "Left")); r.el = m; paintAns(r); d.append(hd); if (voted) d.append(stats(r, res[1 - i])); d.append(m); g.appendChild(d); }); body.appendChild(g);
  const vote = async (w) => { try { await P("votes/add", { a: A.model, b: B.model, winner: w, prompt: s ? s.qs[at] : cmp.asked, topic: s ? s.topic : "" }); if (s) s.votes.push(w); else cmp.voted = w; cmp.err = ""; } catch (e) { cmp.err = e.message; } draw(); }, key = (t, k) => { const b = el("span"); b.append(t, el("kbd", null, k)); return b; }, vb = (t, k, w, cls) => { const b = btn("", cls, () => vote(w)); b.append(key(t, k)); b.setAttribute("aria-label", t); return b; };
  if (ready && !voted) { const d = floatBar(body, vb("Left is better", "←", A.model, "side"), vb("Tie", "↓", "tie", ""), vb("Both are bad", "↑", "bad", ""), vb("Right is better", "→", B.model, "side")); d._vote = { ArrowLeft: A.model, ArrowRight: B.model, ArrowDown: "tie", ArrowUp: "bad" }; d._go = vote; }
  else if (voted) { const w = voted === B.model ? B.model : A.model; floatBar(body, btn(`Chat with ${shortName(w)}`, "primary", () => chatWith(w)), btn("Ask something else", "", leave)); } else if (cmp.ctl) floatBar(body, el("span", "quiet", s && !(A.started || B.started) ? "Waiting for its turn" : `${[A, B].filter(r => r.done).length ? "One answer is ready, the other is being written" : "Writing the answers"}`), btn("Stop", "", leave)); else floatBar(body, btn("Start again", "", leave)); if (ready && !voted) h.append(btn("Stop", "", leave));
}
document.addEventListener("keydown", (e) => { if (page !== "compare" || e.ctrlKey || e.metaKey || e.altKey || typing() || document.querySelector(".modalwrap.open, .menu.open")) return; const d = $("ws").querySelector(".dock"); if (d && d._vote && d._vote[e.key]) { e.preventDefault(); d._go(d._vote[e.key]); } });
/* A model's numbers under its name; the clearly better one is marked */
function stats(r, o) { const d = el("p", "stats"); for (const [k, f, up] of [["speed", v => `${v.toFixed(1)} tokens a second`, 1], ["secs", v => `${v.toFixed(v < 10 ? 1 : 0)} s in total`, -1], ["words", v => `${Math.round(v)} words`, 0]]) { if (r[k] == null) continue; d.append(el("span", up && o && o[k] != null && Math.abs(r[k] - o[k]) > 0.08 * Math.max(r[k], o[k]) && (up > 0 ? r[k] > o[k] : r[k] < o[k]) ? "best" : "", f(r[k]))); } return d; }
function drawVerdict(h, body, votes) {
  const s = cmp.set, n = s.qs.length, [a, b] = s.models, w = (m) => s.votes.filter(x => x === m).length, best = w(a) === w(b) ? null : w(a) > w(b) ? a : b, ord = best === b ? [b, a] : [a, b], avg = (m, k) => { const v = s.ans.map(p => p.find(r => r.model === m)[k]).filter(x => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; }; body.parentNode.dataset.v = "verdict";
  const v = el("section", "verdict"); v.append(el("span", "quiet", s.topic), el("h3", "q2", best ? `${shortName(best)} is the better fit` : "Too close to call")); const nums = ord.map(m => ({ model: m, speed: avg(m, "speed"), secs: avg(m, "secs"), words: avg(m, "words") }));
  ord.forEach((m, i) => { const r = el("div", "vrow" + (m === best ? " won" : "")), bar = el("div", "vbar"); bar.appendChild(el("i")).style.width = `${100 * w(m) / n}%`; const t = el("div"); t.append(el("b", null, shortName(m)), stats(nums[i], nums[1 - i])); r.append(t, bar, el("strong", null, w(m))); v.appendChild(r); }); const bad = n - w(a) - w(b); if (bad) v.appendChild(el("p", "quiet", `${bad} had no winner.`)); body.appendChild(v);
  const more = el("details", "revs"); more.appendChild(el("summary", null, "Read the answers again")); s.qs.forEach((q, i) => { more.append(el("h4", null, q)); const g = el("div", "duel"); s.ans[i].forEach(r => { const d = el("article", "side2" + (s.votes[i] === r.model ? " won" : "")), hd = el("header"), m = el("div", "md"); hd.append(el("b", null, shortName(r.model))); m.innerHTML = md(r.text); d.append(hd, m); g.appendChild(d); }); more.appendChild(g); }); body.appendChild(more); board(body, votes);
  floatBar(body, btn(`Chat with ${shortName(ord[0])}`, "primary", () => chatWith(ord[0])), btn("New comparison", "", () => { cmp.set = null; cmp.res = null; draw(); }));
}
function board(body, { scores, topics }) {
  if (!scores.length) return; const names = Object.keys(topics || {}); if (cmp.board && !names.includes(cmp.board)) cmp.board = ""; const d = el("section", "ranks"), hd = el("header", "mg"); hd.append(el("h3", null, "Your ranking"), el("span", "quiet", "From your votes"), moreButton(() => [["Clear all votes", async () => { await P("votes/clear").catch(() => {}); draw(); }, "danger"]], "More for the ranking")); d.appendChild(hd); if (names.length) { const t = el("div", "sub-tabs"); t.append(seg2("tabs", [["", "Everything"], ...names.map(n => [n, n])], cmp.board, x => { cmp.board = x; draw(); }, "Topic")); d.appendChild(t); }
  const sure = (s) => (s.wins + s.ties / 2 + 1.5) / (s.rounds + 3);      // one lucky win doesn't beat a longer record
  [...(cmp.board ? topics[cmp.board] : scores)].sort((x, y) => sure(y) - sure(x) || y.rounds - x.rounds).forEach((s, i) => { const r = el("div", "vrow" + (i ? "" : " won")), bar = el("div", "vbar"), t = el("div"); bar.appendChild(el("i")).style.width = Math.max(2, s.score) + "%"; t.append(el("b", null, shortName(s.model)), el("p", "stats", `${groupOf(s.model)}, ${s.wins} win${s.wins === 1 ? "" : "s"} in ${s.rounds}`)); r.append(el("span", "no", i + 1), t, bar, el("strong", null, s.score + "%")); if (models.some(m => m.id === s.model)) { const b = btn("Chat", "", () => chatWith(s.model)); b.setAttribute("aria-label", "Chat with " + shortName(s.model)); r.append(b); } d.appendChild(r); }); body.appendChild(d);
}
async function runSet() {
  cmp.err = ""; let two; try { two = pickTwo(); } catch (e) { cmp.err = e.message; return draw(); } if (Math.random() < .5) two.reverse(); const qs = QSETS[cmp.topic], s = cmp.set = { topic: cmp.topic, qs, models: two, votes: [], ans: qs.map(() => { const p = two.map(model => ({ model, text: "", done: false })); return Math.random() < .5 ? p : p.reverse(); }) }; cmp.ctl = new AbortController(); draw();
  const show = () => { if (page === "compare" && cmp.tab === "compare" && cmp.set === s) draw(); };
  try { for (const m of two) for (const [i, q] of qs.entries()) { const r = s.ans[i].find(x => x.model === m); let raf = 0; r.started = true; paintAns(r); await ask(m, q, r, () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintAns(r); }); }, true); paintAns(r); show(); } } catch (e) { cmp.err = e.name === "AbortError" ? "" : e.message; }
  cmp.ctl = null; show(); loadModels(); if (!cmp.err && !(page === "compare" && cmp.tab === "compare")) toast("The question set is ready for your votes.", "Vote", () => goModels("compare"));
}
function paintAns(r) { if (r.el) { if (r.text) r.el.innerHTML = md(r.text); else r.el.replaceChildren(el("p", "quiet", r.started ? "Loading and thinking…" : "Waiting for its turn…")); } }
async function run() {
  cmp.err = ""; const say = (m) => { cmp.err = m; draw(); }, text = cmp.prompt.trim(); if (!text) return say("Write a question first."); if (cmp.ctl) return; let two; try { two = pickTwo(); } catch (e) { return say(e.message); }
  cmp.asked = text; cmp.prompt = ""; cmp.voted = ""; cmp.set = null; cmp.ctl = new AbortController(); cmp.res = (Math.random() < .5 ? two : two.reverse()).map(model => ({ model, text: "", done: false })); await draw();
  try { for (const r of cmp.res) { let raf = 0; r.started = true; paintAns(r); await ask(r.model, text, r, () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintAns(r); }); }); paintAns(r); } } catch (e) { cmp.err = e.name === "AbortError" ? "" : e.message; }
  cmp.ctl = null; if (page === "compare") draw(); loadModels();
}

/* ---------- installing models ---------- */
const gb = (n) => n < 1e9 ? Math.round(n / 1e6) + " MB" : (n / 1e9).toFixed(n < 1e10 ? 1 : 0) + " GB";
const inst = { jobs: [], timer: 0, seen: new Set(), first: true }, instViews = new Set();
const instMini = el("button"); instMini.id = "instMini"; instMini.hidden = true; instMini.onclick = () => goModels(cmp.tab === "get" ? "get" : "mine"); $("wsNav").after(instMini);
const LIVE_JOB = /^(queued|downloading|checking|testing)$/, jobPct = (j) => j.status === "done" ? 100 : j.status === "testing" ? 100 : Math.floor(100 * j.got / (j.size || 1));
async function pollInst() {
  clearTimeout(inst.timer); let r; try { r = await P("models/jobs"); } catch { inst.timer = setTimeout(pollInst, 15000); return; } inst.jobs = r.jobs;
  for (const j of r.jobs) if (j.status === "done" && !inst.seen.has(j.id)) { inst.seen.add(j.id); if (!inst.first) { suggested = null; loadModels(); if (!(page === "compare" && cmp.tab !== "compare") && !$("settings").classList.contains("open")) toast(`${shortName(j.name)} is ready.`, "Chat with it", () => chatWith(j.name)); } } inst.first = false;
  const live = r.jobs.filter(j => LIVE_JOB.test(j.status)); instMini.hidden = !live.length; if (live.length) { const j = live.find(x => x.status !== "queued") || live[0], bar = el("i"); bar.style.width = jobPct(j) + "%"; const t = el("span", null, `${j.status === "downloading" ? "Installing" : j.status === "queued" ? "Waiting to install" : "Setting up"} ${shortName(j.name)}`); instMini.replaceChildren(t, el("b", null, jobPct(j) + "%"), bar); instMini.setAttribute("aria-label", `${t.textContent}, ${jobPct(j)}%`); }
  for (const f of [...instViews]) f(); if (live.length) inst.timer = setTimeout(pollInst, 1000);
}
function leftText(s) { return s == null || !isFinite(s) ? "" : s < 90 ? `${Math.max(1, Math.round(s))} seconds left` : s < 5400 ? `${Math.round(s / 60)} minutes left` : `${(s / 3600).toFixed(1)} hours left`; }
/* The list of installs with progress; keeps itself up to date while it is on the page. */
function jobsBox(after) {
  const box = el("div", "jobs"), rows = new Map(); let shape = "";
  const paint = () => {
    if (box._on && !box.isConnected) { instViews.delete(paint); return; } if (box.isConnected) box._on = true; const now = inst.jobs.map(j => j.id + j.status).join(); if (now !== shape) { if (shape && after && inst.jobs.some(j => /done|failed/.test(j.status))) after(); shape = now; rows.clear(); box.replaceChildren(...inst.jobs.map(make)); } for (const j of inst.jobs) { const r = rows.get(j.id); if (r) r(j); }
  };
  const make = (j) => {
    const d = el("div", "job " + j.status), line = el("p"), err = errBox(), b = el("div", "b"), g = el("div", "gauge"), bar = el("i"), id = { id: j.id }, does = (op) => async (e) => { const t = e.currentTarget; t.disabled = true; try { await P(op, id); await pollInst(); } catch (x) { err.textContent = x.message; t.disabled = false; } }; g.appendChild(bar); g.setAttribute("role", "progressbar"); g.setAttribute("aria-label", "Progress of " + shortName(j.name));
    const twice = (label, op) => { let armed = false; const t = btn(label, "danger", (e) => { if (!armed) { armed = true; t.textContent = "Click again"; setTimeout(() => { armed = false; t.textContent = label; }, 3000); return; } does(op)(e); }); return t; };
    d.append(el("h4", null, shortName(j.name)));
    if (j.status === "done") { line.textContent = j.reply ? `Ready in ${groupOf(j.name)}${j.measured ? `, ${j.measured} tokens a second here` : ""}. It said: “${j.reply.slice(0, 140)}”` : j.stage; b.append(btn("Chat with it", "primary", () => { closeSettings(); chatWith(j.name); }), btn("Compare it", "", () => { closeSettings(); cmp.a = j.name; cmp.b = (models.find(m => /^Chat · Qwen3 8B/.test(m.id) && m.id !== j.name) || { id: "" }).id; cmp.set = cmp.res = null; goModels("compare"); }), btn("Hide", "", does("models/clear"))); }
    else if (j.status === "failed") { err.textContent = j.error[0].toUpperCase() + j.error.slice(1) + "."; b.append(btn("Try again", "", does("models/resume")), twice("Remove", "models/cancel")); }
    else { d.append(g); if (/queued|downloading/.test(j.status)) b.append(btn("Pause", "", does("models/pause"))); if (j.status === "paused") b.append(btn("Continue", "primary", does("models/resume"))); if (!/checking|testing/.test(j.status)) b.append(twice("Cancel", "models/cancel")); }
    d.append(line, err, b); rows.set(j.id, (x) => { if (/done|failed/.test(x.status)) return; const p = jobPct(x); bar.style.width = p + "%"; g.classList.toggle("wait", /checking|testing/.test(x.status)); g.setAttribute("aria-valuenow", p); line.textContent = x.status === "downloading" ? [`${gb(x.got)} of ${gb(x.size)}`, x.stage !== "Downloading" ? x.stage : x.rate ? `${(x.rate / 1e6).toFixed(1)} MB a second` : "", x.stage === "Downloading" ? leftText(x.left) : ""].filter(Boolean).join(", ") : `${x.stage}${x.status === "paused" && x.got ? `. ${gb(x.got)} of ${gb(x.size)} is kept` : ""}`; }); return d;
  };
  instViews.add(paint); setTimeout(paint); return box;
}
function installDialog(repo, file) {
  dialog("Install a model", (d, close, attempt, err) => {
    const box = el("div"), act = el("div", "actions"); box.append(el("p", "quiet", "Looking it up on Hugging Face…"), waitBar()); act.append(mbtn("Cancel", "", close)); d.append(box, err, act);
    attempt(async () => {
      let p; try { p = await P("models/plan", { repo, file }); } catch (e) { box.replaceChildren(); throw e; } if (!(d.isConnected && d.parentNode.classList.contains("open"))) return; box.replaceChildren(); const fits = p.files.filter(f => f.fits), info = el("p", "quiet"); if (!fits.length) throw new Error("Every version of this model is too big for this computer's memory.");
      const name = labelled(box, "Name", inp("text", p.title)); name.maxLength = 60; const g2 = el("div", "two"), c1 = el("div"), c2 = el("div"); let f = fits.find(x => x.file === p.pick) || fits[0], grp = p.group;
      c1.append(el("label", null, "Version"), picker(fits.map(x => ({ value: x.file, label: `${x.quant || "File"}, ${gb(x.size)}`, hint: `${x.speed} tok/s` })), f.file, v => { f = fits.find(x => x.file === v); paint(); })); c2.append(el("label", null, "Group in the model menu"), picker(p.groups.map(x => ({ value: x, label: x })), grp, v => { grp = v; paint(); })); g2.append(c1, c2); box.append(g2);
      const facts = el("dl", "facts"), go = mbtn("Install", "primary", attempt(async () => { await P("models/install", { repo: p.repo, file: f.file, title: name.value, group: grp }); close(); closeSettings(); goModels(cmp.tab === "get" ? "get" : "mine"); pollInst(); }));
      const paint = () => {
        const extra = p.mmproj && grp === "Vision" ? p.mmproj.size : 0, size = f.size + extra, room = p.free - size - p.keep_free, rows = [["Download", gb(size) + (extra ? `, including ${gb(extra)} for reading images` : "")], ["On this computer", `${f.grade}: about ${f.speed} tokens a second, ${Math.round(100 * f.gpu_share)}% on the graphics card`], ["Saved in", p.dir], ["Free space after", `${gb(Math.max(0, p.free - size))} of ${gb(p.free)}`], ["Licence", p.licence || "not stated"]];
        facts.replaceChildren(...rows.flatMap(([k, v]) => [el("dt", null, k), el("dd", null, v)])); const bad = !p.supported ? `Your llama.cpp doesn't support this kind of model yet (${p.arch}). It needs an update first.` : !p.dir_ok ? `The folder ${p.dir} isn't there. Is its drive connected?` : room < 0 ? `There isn't enough space. ${gb(p.keep_free)} is always kept free.` : ""; info.textContent = bad || "The file is checked after the download, and the model is tried once before it's added to your menu."; info.className = bad ? "ws-err" : "quiet"; go.disabled = !!bad; };
      paint(); box.append(facts, link("Change the folder", () => folderDialog("Save new models in", p.dir, "Use this folder", async (x) => { await P("models/config_save", { install_dir: x }); close(); installDialog(repo, f.file); })), info); act.append(go);
    })();
  });
}
/* Choose a folder: your home folder and other drives */
function folderDialog(title, start, button, onPick) {
  dialog(title, (d, close, attempt, err) => {
    const where = el("p", "path"), list = el("div", "folders"), roots = el("div", "opts"), f = el("form", "addrow"), nm = inp("text", "", "New folder name"), act = el("div", "actions"), use = mbtn(button, "primary", attempt(async () => { await onPick(at.path); close(); })); let at = null; nm.setAttribute("aria-label", "New folder name");
    const go = async (path, make) => { at = await P("models/browse", { path, make }); where.textContent = at.path; where.appendChild(el("small", null, `${gb(at.free)} free${at.writable ? "" : ", read-only"}`)); roots.replaceChildren(...(at.roots.length > 1 ? at.roots.map(r => { const b = el("button", "opt", r === "~" ? "Home" : r); b.onclick = attempt(() => go(r)); return b; }) : [])); list.replaceChildren(); if (at.up) { const b = el("button", "up", "Up one folder"); b.onclick = attempt(() => go(at.up)); list.appendChild(b); } for (const n of at.dirs) { const b = el("button", null, n); b.onclick = attempt(() => go(`${at.path.replace(/\/$/, "")}/${n}`)); list.appendChild(b); } if (!at.dirs.length) list.appendChild(el("p", "quiet", "No folders inside.")); list.scrollTop = 0; };
    f.append(nm, el("button", "btn", "Make folder")); f.onsubmit = (e) => { e.preventDefault(); if (nm.value.trim()) attempt(async () => { await go(at.path, nm.value.trim()); nm.value = ""; })(); }; act.append(mbtn("Cancel", "", close), use); d.append(where, roots, list, f, err, act); attempt(async () => { try { await go(start || "~"); } catch { await go("~"); } })(); setTimeout(() => use.focus());
  });
}
function removeDialog(m) {
  dialog(`Remove ${shortName(m.id)}?`, (d, close, attempt, err) => {
    const del = check(`Delete the file and free ${gb(m.size)}`, !m.shared.length && m.exists), act = el("div", "actions"); if (m.shared.length) d.append(el("p", "quiet", `The file stays, because ${m.shared.map(shortName).join(" and ")} (${m.shared.map(groupOf).join(", ")}) uses it too.`)); else if (!m.exists) d.append(el("p", "quiet", "Its file is already gone.")); else d.append(el("p", "path", m.path), del, el("p", "quiet", "To use it again you'd have to download it again."));
    act.append(mbtn("Cancel", "", close), mbtn("Remove", "danger", attempt(async () => { const r = await P("models/remove", { id: m.id, delete: !m.shared.length && del.box.checked }); close(); suggested = null; await loadModels(); if (LS("lai.defaultModel", "") === m.id) SS("lai.defaultModel", ""); if ($("settings").classList.contains("open")) renderSettings(); if (page === "compare") draw(); toast(r.freed ? `Removed. ${gb(r.freed)} freed.` : "Removed from your list."); }))); d.append(err, act);
  });
}
/* Settings → Models */
window.wsModels = async (box) => { const err = errBox(), again = () => renderSettings(); box.append(err); try { const c = await P("models/config"); box.append(row("Your models", "Chat, compare, install and remove them on the Models page.", btn("Open Models", "", () => { closeSettings(); goModels("mine"); }))); folderRows(box, c, err, again); } catch (e) { err.textContent = e.message; } };
let suggested = null;
const nameOf = (m) => m.name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim(), HF_LINK = /huggingface\.co\/|hf\.co\/|^[\w.-]+\/[\w.-]+$/;
const verdict = (m) => ({ Fast: ["Fast", "Runs on your graphics card"], Good: ["Good", "Shared between graphics card and memory"], Slow: ["Slow", "Mostly in memory"] }[m.grade] || [m.grade, ""]);
async function drawModels(h, body) {
  if (!suggested) suggested = await P("models/suggest"); const s = suggested, hw = s.hardware, err = errBox(), act = doer(err), redo = () => { if (page === "compare" && cmp.tab === "get" && !typing() && !document.querySelector(".ws-dlg.open")) draw(); };
  subtitle(h, `Up to ${Math.round(hw.max_model / 1e9)} GB runs on this computer, ${gb(Math.max(0, hw.vram - 1.45e9))} or less runs fast`); body.append(err, jobsBox(redo)); pollInst();
  const f = el("form", "say"), u = inp("text", cmp.use || "", "What do you need it for? Or paste a Hugging Face link"), go = el("button", "sbtn", cmp.asking ? "Choosing…" : "Suggest"); u.setAttribute("aria-label", "What you need a model for, or a Hugging Face link"); go.disabled = cmp.asking; const lit = () => { go.classList.toggle("primary", !!u.value.trim()); if (!cmp.asking) go.textContent = HF_LINK.test(u.value.trim()) ? "Install" : "Suggest"; }; lit(); u.oninput = () => { cmp.use = u.value; lit(); }; f.append(u, go);
  f.onsubmit = async (e) => { e.preventDefault(); const v = u.value.trim(); if (!v) return u.focus(); if (HF_LINK.test(v)) return installDialog(v); cmp.asking = true; draw(); let bad = ""; try { suggested = await P("models/advise", { use: v }); } catch (x) { bad = /refused|urlopen/i.test(x.message) ? "The models aren't running. Close Locally AI and open it again" : x.message; } cmp.asking = false; if (page === "compare") { await draw(); if (bad) { const b = $("ws").querySelector(".ws-err"); if (b) b.textContent = bad; } } }; body.appendChild(f);
  const button = (m) => { const j = inst.jobs.find(x => x.repo === m.id && x.status !== "done"); if (m.installed) return el("span", "quiet", "Installed"); if (j) return el("span", "quiet", j.status === "failed" ? "Failed, see above" : j.status === "paused" ? "Paused" : "Installing"); const b = btn("Install", "", () => installDialog(m.id, m.file)); b.setAttribute("aria-label", "Install " + nameOf(m)); if (!m.supported) { b.disabled = true; b.title = "Needs a newer llama.cpp"; } return b; };
  if (cmp.asking) { const w = el("div", "asking"); w.append(el("p", "quiet", "Your model is comparing them. This takes up to a minute."), waitBar()); body.append(w); }
  else if (s.picks) { const x = el("header", "mg"); x.append(el("h3", null, "Suggested for you"), el("span", "quiet", s.picks.use)); const p = el("div", "picks"); for (const y of s.picks.picks) { const m = s.models.find(z => z.id === y.id); if (!m) continue; const d = el("div", "pick"), b = el("div", "b"); b.append(button(m), el("span", "quiet", `${verdict(m)[0]}, ${gb(m.size)}`)); d.append(ext(m.url, nameOf(m)), el("p", null, y.why), b); p.appendChild(d); } if (p.children.length) body.append(x, p); }
  const names = { all: "All", chat: "Chat", code: "Code", reasoning: "Reasoning", vision: "Reads images" }, kinds = Object.keys(names).filter(k => k === "all" || s.models.some(m => m.kind === k)); if (!kinds.includes(cmp.kind)) cmp.kind = "all"; const list = s.models.filter(x => cmp.kind === "all" || x.kind === cmp.kind), show = cmp.more ? list : list.slice(0, 10);
  const x = el("header", "mg"); x.append(el("h3", null, "Popular and fits this computer")); const bar = el("div", "sub-tabs"); bar.append(seg2("tabs", kinds.map(k => [k, names[k]]), cmp.kind, v => { cmp.kind = v; cmp.more = false; draw(); }, "Type")); body.append(x, bar);
  for (const m of show) { const r = el("div", "mrow get"), n = el("div"), v = el("div", "vd"), [w, why] = verdict(m); n.append(ext(m.url, nameOf(m)), el("small", m.supported ? null : "bad", m.supported ? `${names[m.kind] || "Chat"}, by ${m.by}` : "Needs a newer llama.cpp")); const t = el("span", "g " + m.grade.toLowerCase(), w); v.append(t); v.title = `${why}. About ${m.speed} tokens a second, estimated.`; r.append(n, v, el("div", "sz", gb(m.size)), button(m)); body.appendChild(r); }
  if (show.length < list.length) { const b = btn(`Show all ${list.length}`, "", () => { cmp.more = true; draw(); }); b.classList.add("all"); body.appendChild(b); }
  const foot = el("p", "quiet foot", `From Hugging Face, checked ${ago(s.at)}. `); foot.append(link("Check again", act(async () => { suggested = await P("models/suggest", { refresh: true }); }))); body.appendChild(foot);
}

/* Under a new chat: the day, what's due, and what's new since last time */
let homeNo = 0;
window.wsHome = async (box) => {
  const mine = ++homeNo, t0 = new Date(), today = ymd(t0), now = `${today}T${hm(t0)}`, err = errBox(), act = (fn) => async () => { try { await fn(); badges(); wsHome(box); } catch (e) { err.textContent = e.message; } };
  let r; try { r = await Promise.all([P("events/range", { from: today, to: ymd(plus(t0, 1)) }), P("todos/list"), P("runs/recent"), P("radar/get")]); } catch { return box.replaceChildren(); } if (mine !== homeNo) return;
  const [{ events }, { todos }, { runs }, radar] = r, parts = [], dayBox = el("div", "hday"), up = events.filter(e => e.all_day ? e.end > today : e.end > now).slice(0, 4), due = todos.filter(x => !x.done).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")).slice(0, 4);
  if (up.length) { const s = section("Next up", link("Calendar", () => open("calendar"))); up.forEach(e => s.append(agendaRow(e, day(e.start) > t0 ? "Tomorrow, " : ""))); dayBox.append(s); }
  if (due.length) { const s = section("To do", link("All", () => open("calendar"))); due.forEach(x => s.append(todoRow(x, act))); s.append(err); dayBox.append(s); }
  if (dayBox.children.length) parts.push(dayBox);
  const fresh = []; for (const x of runs.filter(x => !x.seen && x.status === "done").slice(0, 2)) { const b = el("button", "ncard"); b.append(el("span", "src", "Scheduled task"), el("b", null, x.name), el("p", null, x.summary)); b.onclick = () => { openRun = x.id; open("tasks"); }; fresh.push(b); }
  for (const i of radar.items.filter(i => i.pick && !(i.vote < 0)).slice(0, 4 - fresh.length)) { const a = ext(i.url, ""), from = (radar.sources || {})[i.kind] || i.source || ""; a.className = "ncard"; a.append(el("span", "src", from + (i.num ? `, ${i.num.toLocaleString("en-IN")} ${i.unit}` : "")), el("b", null, i.title), el("p", null, i.why)); fresh.push(a); }
  if (fresh.length) { const s = section("New for you", link("Overview", () => open("overview"))); const g = el("div", "ncards"); g.append(...fresh); s.append(g); parts.push(s); }
  box.replaceChildren(...parts);
};
/* For the finder in shell.js */
window.wsGo = { pages: PAGES, open, notes: async (q) => (await P("notes/list", { q })).notes, note: (id) => { flushNote(); note = { id }; noteTag = noteQ = ""; open("notes"); }, newNote: () => { flushNote(); note = { title: "", body: "", pinned: 0, tags: [] }; open("notes"); }, newEvent: () => { open("calendar"); eventDialog(null, ymd(new Date())); }, newTask: () => { open("tasks"); taskDialog(); }, models: goModels, chat: chatWith, dialog };
if (document.body.classList.contains("empty")) wsHome($("home"));
badges(); setInterval(badges, 30000); pollInst(); conns().then(c => { mainAccount = c.mail && c.mail[0] ? c.mail[0].address : ""; }).catch(() => {});
/* ---------- apps and skills ---------- */
const mk = { tab: "apps", q: "", pub: null, sq: "", found: null, repo: "", filter: "", view: "popular", shown: 30, pq: "", pcat: "", plug: "", have: "" };
const CHECK = '<path d="M5 12.500l4.500 4.500L19 7.500"/>', WARN = '<path d="M12 4l9 16H3zM12 10v4.500M12 17.500h.01"/>', LOOK = '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>';
/* Logos are asked for together; the helper fetches missing ones in the background, so slow sites never hold the page up. */
const logoWait = new Map(), logoReady = new Set(); let logoTimer = 0, logoTries = 0;
function wantLogo(k, img) { if (logoReady.has(k)) { img.src = `${TOOLS_API}/logo?k=${encodeURIComponent(k)}`; return; } if (!logoWait.has(k)) logoWait.set(k, []); logoWait.get(k).push(img); logoTries = 0; clearTimeout(logoTimer); logoTimer = setTimeout(getLogos, 30); }
async function getLogos() {
  const keys = [...logoWait.keys()]; if (!keys.length) return; let r; try { r = await P("market/logos", { keys }); } catch { return logoWait.clear(); }
  for (const k of r.ready) { logoReady.add(k); const l = logoWait.get(k) || []; logoWait.delete(k); l.forEach(i => { if (i.isConnected || !i.src) i.src = `${TOOLS_API}/logo?k=${encodeURIComponent(k)}`; }); } r.none.forEach(k => { (logoWait.get(k) || []).forEach(i => i.remove()); logoWait.delete(k); });
  clearTimeout(logoTimer); if (logoWait.size && ++logoTries < 30) logoTimer = setTimeout(getLogos, 600); else if (logoWait.size) logoWait.clear();
}
const markOf = (name, big, logo) => { const m = el("span", "mark" + (big ? " big" : ""), (name.replace(/^[^\p{L}\p{N}]+/u, "")[0] || "?").toUpperCase()); let h = 0; for (const c of name) h = (h * 33 + c.codePointAt(0)) % 360; m.style.setProperty("--h", h); m.setAttribute("aria-hidden", "true"); if (logo) { const g = el("img"); g.alt = ""; g.className = logo[0] === "d" ? "fav" : ""; g.onload = () => m.classList.add("pic"); g.onerror = () => g.remove(); m.append(g); wantLogo(logo, g); } return m; };
const goMarket = (tab, more = {}) => { Object.assign(mk, { tab, repo: "", plug: "" }, more); open("market"); };
window.wsMarket = (tab) => goMarket(tab); window.wsToast = toast;
for (const id of ["dlgSave", "dlgDelete"]) $(id).addEventListener("click", () => { if (page === "market" && mk.tab === "added") draw(); });
const tokens = (sv) => sv.tools.filter(t => t.on !== false).reduce((n, t) => n + (t.cost || 0), 0);
async function drawMarket(h, body) {
  const at = () => mk.tab + mk.repo + mk.plug, v = at(), box = body.parentNode, cur = $("ws").firstElementChild; box.dataset.v = v;
  if (cur && cur.dataset.p === "market" && (cur.dataset.v || "") !== v) setTimeout(() => { const b = cur.isConnected && page === "market" && at() === v && cur.querySelector(".ws-body"); if (b) { b.replaceChildren(waitBar()); b.scrollTop = 0; } }, 150);   // a new view that has to be fetched
  const [servers, col] = await Promise.all([loadMcp(), P("market/collections").catch(() => null), loadLaptopSkills()]); if (!col) throw new Error("The tools helper is still the old version. Close Locally AI and open it again");
  h.append(seg2("segs", [["apps", "Apps"], ["skills", "Skills"], ["plugins", "Plugins"], ["added", "Added", servers.length + laptopSkills.length + customSkills().length || null]], mk.tab, (v) => { mk.tab = v; mk.repo = mk.plug = ""; draw(); }, "Show"));
  await (mk.tab === "added" ? drawAdded(body, servers, col) : mk.tab === "plugins" ? (mk.plug ? drawPlugin(h, body) : drawPlugins(body)) : mk.tab === "skills" ? (mk.repo ? drawCollection(h, body) : drawSkills(body, col)) : drawApps(body));
}
function bigSearch(value, ph, label, onType, onGo) {
  const f = el("form", "composer2 seek"), i = inp("search", value, ph), b = el("button", "go"); i.setAttribute("aria-label", label); i.maxLength = 200; b.innerHTML = svg(LOOK); b.setAttribute("aria-label", label); f.append(i, b);
  i.oninput = () => onType && onType(i.value); f.onsubmit = (e) => { e.preventDefault(); onGo(i.value.trim()); }; f.box = i; f.busy = (on) => { b.disabled = on; b.classList.toggle("busy", on); b.innerHTML = on ? '<span class="spin2"></span>' : svg(LOOK); }; return f;
}
/* One app or skill in a shelf. The whole row opens it. */
const ghLogo = (repo) => "g:" + repo.split("/")[0], many = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1000 ? Math.round(n / 1000) + "k" : String(n);
function shelfRow(name, by, about, have, fn, logo, label = "View") {
  const b = el("button", "good"), t = el("span", "tx"), l = el("span", "l1"); l.append(el("b", null, name)); if (by && by.toLowerCase() !== name.toLowerCase()) l.append(el("small", null, by)); t.append(l, el("span", "ab", about || "")); b.append(markOf(name, false, logo), t); const s = el("span", have ? "have" : "see", have ? "Added" : label); if (have) s.prepend(iconEl(CHECK)); b.append(s); b.onclick = fn; return b;
}
function shelf(title, sub, rows) { const s = el("section", "shelf"), h = el("header"); h.append(el("h3", null, title)); if (sub) h.append(el("span", "quiet", sub)); const g = el("div", "goods"); g.append(...rows); s.append(h, g); return s; }
async function drawApps(body) {
  const list = el("div"), err = errBox(), res = await P("market/apps", {}), all = res.apps, row1 = (a) => shelfRow(a.name, a.by, a.about, a.have, () => appDialog(a.id), a.logo);
  const paint = () => {
    const w = mk.q.toLowerCase().split(/\s+/).filter(Boolean), hit = all.filter(a => w.every(x => `${a.name} ${a.by} ${a.about} ${a.cat}`.toLowerCase().includes(x))); list.replaceChildren();
    if (!w.length) return res.cats.forEach(c => list.append(shelf(c, "", all.filter(a => a.cat === c).map(row1))));
    if (hit.length) list.append(shelf("Recommended", "", hit.map(row1)));
    if (mk.pub && mk.pub.q === mk.q) { if (mk.pub.apps.length) list.append(shelf("From the public registry", "Anyone can publish here and nobody has checked these. Look at who made it before you connect.", mk.pub.apps.map(row1))); if (mk.pub.note || !mk.pub.apps.length) list.append(el("p", "quiet center", mk.pub.note || `Nothing in the public registry matches “${mk.q}”.`)); }
    else { const m = el("div", "more-row"); m.append(el("span", "quiet", hit.length ? "Looking for something else?" : `Nothing recommended matches “${mk.q}”.`), btn("Search the public registry", hit.length ? "" : "primary", go)); list.append(m); }
  };
  const go = async () => { const q = mk.q = f.box.value.trim(); if (q.length < 2) return; f.busy(true); err.textContent = ""; try { const r = await P("market/apps", { q, public: true }); mk.pub = { q, apps: r.public, note: r.note }; } catch (e) { err.textContent = e.message; } f.busy(false); if (mk.q === q) paint(); };
  const f = bigSearch(mk.q, "Notion, files, weather, databases…", "Search apps", (v) => { mk.q = v.trim(); paint(); }, go), hero = el("div", "seekbox"); hero.append(el("h3", "ask", "What should your AI be able to use?"), f, el("p", "quiet center", "Apps connect your AI to services and files. They're also called MCP servers."), err); const shop = el("div", "shop"), nav = el("nav", "aisles"), right = el("div"); nav.setAttribute("aria-label", "Kinds of apps"); right.append(hero, list); shop.append(nav, right); body.append(shop); paint();
  const mark = () => { const top = body.getBoundingClientRect().top + 90, l = [...list.querySelectorAll(".shelf")]; let at = l.findLastIndex(s => s.getBoundingClientRect().top < top); if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4) at = l.length - 1; [...nav.children].forEach((b, i) => i === Math.max(0, at) ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")); };
  res.cats.forEach((c, i) => { const b = el("button", null, c); b.onclick = () => { if (f.box.value) { f.box.value = mk.q = ""; paint(); } const s = list.children[i]; body.scrollTop += s.getBoundingClientRect().top - body.getBoundingClientRect().top - 16; }; nav.append(b); }); body.addEventListener("scroll", mark, { passive: true }); setTimeout(mark);
}
async function drawSkills(body, col) {
  const list = el("div"), err = errBox(), known = (l) => l.map(c => shelfRow(c.name, "", c.about, false, () => { mk.repo = c.repo; mk.filter = ""; draw(); }, ghLogo(c.repo)));
  const paint = () => {
    list.replaceChildren(); tabs.hidden = !!mk.found; if (!mk.found) return browse();
    const rows = (l) => l.map(s => shelfRow(s.name, "", s.from, s.have, () => skillDialog({ repo: s.repo, skill: s.skill }), ghLogo(s.repo))), a = mk.found.skills.filter(s => s.known), b = mk.found.skills.filter(s => !s.known);
    if (a.length) list.append(shelf("From the collections above", "", rows(a))); if (b.length) list.append(shelf("From anyone on GitHub", "Nobody has checked these. You read the whole text before adding one.", rows(b))); if (!a.length && !b.length) list.append(el("p", "quiet center", mk.found.note || `No skills found for “${mk.sq}”.`));
    list.querySelectorAll(".shelf h3").forEach(x => { if (x.textContent === "From the collections above") x.textContent = "From known collections"; }); const m = el("div", "more-row"); m.append(link("Back to browsing", () => { mk.found = null; mk.sq = f.box.value = ""; paint(); })); list.append(m);
  };
  const VIEWS = [["popular", "Popular"], ["growing", "Growing fast"], ["companies", "From companies"], ["collections", "Collections"], ...col.topics], tabs = el("div", "opts views");
  for (const [v, t] of VIEWS) { const b = el("button", "opt", t); b.setAttribute("aria-pressed", String(mk.view === v)); b.onclick = () => { mk.view = v; mk.shown = 30; tabs.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); browse(); }; tabs.append(b); }
  const browse = async () => {
    const v = mk.view; if (v === "collections") return list.replaceChildren(shelf("From companies you know", "", known(col.collections.filter(c => c.official))), shelf("Popular collections", "Made by well-known people in the community", known(col.collections.filter(c => !c.official))));
    let r; const w = waitBar(), t = setTimeout(() => { if (mk.view === v && !mk.found) list.replaceChildren(w); }, 200); try { r = await P("market/browse", { view: v }); } catch (e) { clearTimeout(t); if (mk.view === v && !mk.found) { const m = el("div", "more-row"); m.append(el("span", "quiet", e.message + "."), btn("Try again", "", browse)); list.replaceChildren(m); } return; } clearTimeout(t); if (mk.view !== v || mk.found) return;
    const say = (x) => [x.repo, v === "growing" ? `up ${x.grow}% this week` : x.installs ? `${many(x.installs)} installs` : ""].filter(Boolean).join(", "), s = shelf(VIEWS.find(x => x[0] === v)[1], "", r.skills.slice(0, mk.shown).map(x => shelfRow(x.name, x.official ? "Official" : "", say(x), x.have, () => skillDialog({ repo: x.repo, skill: x.skill }), ghLogo(x.repo)))), h = s.querySelector("header"), src = el("span", "quiet", "From "); src.append(ext("https://www.skills.sh", "skills.sh"), v === "companies" ? ", published by the companies themselves" : ". Anyone can publish there, so read a skill before you add it"); h.append(src);
    list.replaceChildren(s); if (r.skills.length > mk.shown) { const m = el("div", "more-row"); m.append(btn(`Show more (${r.skills.length - mk.shown} left)`, "", () => { mk.shown += 60; browse(); })); list.append(m); }
  };
  const go = async (q) => { if (/github\.com\//.test(q)) { mk.repo = q; mk.filter = ""; return draw(); } if (q.length < 2) return; mk.sq = q; f.busy(true); err.textContent = ""; try { mk.found = await P("market/skills", { q }); } catch (e) { err.textContent = e.message; } f.busy(false); paint(); };
  const f = bigSearch(mk.sq, "Search public skills, or paste a GitHub link", "Search skills", (v) => { if (!v && mk.found) { mk.found = null; mk.sq = ""; paint(); } }, go), hero = el("div", "seekbox"); hero.append(el("h3", "ask", "Teach your AI how to do something well"), f, el("p", "quiet center", "A skill is a page of written instructions that your model follows."), err); body.append(hero, tabs, list); paint();
}
async function drawCollection(h, body) {
  let c; const back = el("button", "back"); back.append(iconEl(BACK), "Skills"); back.onclick = () => { mk.repo = ""; draw(); }; h.querySelector(".ttl").replaceChildren(back);
  try { c = await P("market/collection", { repo: mk.repo }); } catch (e) { const m = el("div", "ws-empty"); m.append(el("h3", null, "This collection couldn't be opened"), el("p", null, e.message), btn("Back to skills", "primary", back.onclick)); body.append(m); return; }
  const top = el("div", "coltop"), t = el("div"), list = el("div", "goods"), q = inp("search", mk.filter, `Filter ${c.skills.length} skills`); q.setAttribute("aria-label", "Filter this collection"); t.append(el("h3", "ask", c.name), ext("https://github.com/" + c.repo, "github.com/" + c.repo)); top.append(markOf(c.name, true, ghLogo(c.repo)), t, q); body.append(top); if (!c.known) body.append(alertBox("Nobody has checked this collection. Read a skill before you add it."));
  const paint = () => { mk.filter = q.value; const w = q.value.toLowerCase(); const l = c.skills.filter(s => `${s.name} ${s.about}`.toLowerCase().includes(w)); list.replaceChildren(...l.map(s => shelfRow(s.name, "", s.about, s.have, () => skillDialog(s), ghLogo(s.repo)))); if (!l.length) list.append(el("p", "quiet", "Nothing here matches.")); }; q.oninput = paint; body.append(list); if (c.more) body.append(el("p", "quiet center", `${c.more} more on GitHub.`)); paint();
}
function alertBox(text, stop) { const a = el("div", "heed" + (stop ? " stop" : "")); a.append(iconEl(WARN), el("span", null, text)); return a; }
function skillDialog(s) {
  dialog("Skill", async (d, close, attempt, err) => {
    d.classList.add("wide", "goodd"); const w = waitBar(); d.append(w); let p; try { p = await P("market/skill", { repo: s.repo, path: s.path, skill: s.skill, ref: s.ref }); } catch (e) { w.remove(); err.textContent = e.message; const act = el("div", "actions"); act.append(mbtn("Close", "", close)); return d.append(err, act); }
    const top = el("div", "gtop"), t = el("div"), by = el("div", "quiet"); by.append(p.known ? `From ${p.known}. ` : "Not checked by anyone. ", ext(p.link, "See it on GitHub")); t.append(el("h3", null, p.name), by); top.append(markOf(p.name, true, ghLogo(p.repo)), t); d.replaceChildren(top); if (p.about) d.append(el("p", "lead2", p.about));
    const sec = el("div", "checks"); d.append(sec); P("market/audits", { repo: p.repo, skill: s.skill || (p.path.split("/").slice(-2, -1)[0] || p.name) }).then(r => {
      if (!r.checks.length) return; const say = { Pass: "passed", Warn: "has a warning", Fail: "found a problem" }; sec.append(el("span", "quiet", "Security scans on skills.sh:")); r.checks.forEach(([n, v]) => { const x = el("span", "chk " + v.toLowerCase()); x.append(iconEl(v === "Pass" ? CHECK : WARN), `${n} ${say[v]}`); sec.append(x); }); sec.append(ext(r.link, "Details"));
    }).catch(() => {});
    p.stop.forEach(x => d.append(alertBox(x + " It can't be added.", true))); p.know.forEach(x => d.append(el("p", "quiet", x))); const tx = el("pre", "skilltext", p.text); tx.tabIndex = 0; tx.setAttribute("aria-label", "The skill's full text"); d.append(el("h4", null, "What your model will read"), tx);
    const act = el("div", "actions"), add = mbtn(p.have ? "Add again" : "Add skill", "primary", attempt(async () => { const r = await P("market/add_skill", { repo: p.repo, path: p.path, ref: s.ref, hash: p.hash }); await loadLaptopSkills(); close(); if (page === "market") draw(); toast(`Added “${r.name}”.`, "Use it in a chat", () => useSkill(r.id, r.name)); })); act.append(mbtn("Close", "", close)); if (!p.stop.length) act.append(add); d.append(err, act);
  });
}
function useSkill(id, name) { const k = "l:" + id; newChat(); slashTake({ skill: { id: k, name }, cmd: slug(name) }); $("input").focus(); }
/* Everything you agree to, before connecting */
function appDialog(id) {
  dialog("App", async (d, close, attempt, err) => {
    d.classList.add("goodd"); const w = waitBar(); d.append(w); let a; const act = el("div", "actions"); try { a = await P("market/app", { id }); } catch (e) { w.remove(); err.textContent = e.message; act.append(mbtn("Close", "", close)); return d.append(err, act); }
    const top = el("div", "gtop"), t = el("div"), by = el("div", "quiet"); by.append(`By ${a.by}. `); if (a.site) by.append(ext(a.site, "Website")); t.append(el("h3", null, a.name), by); top.append(markOf(a.name, true, a.logo), t); d.replaceChildren(top, el("p", "lead2", a.about));
    if (!a.official) d.append(alertBox("This comes from the public registry, where anyone can publish. Nobody has checked it.")); a.warn.forEach(x => d.append(alertBox(x))); if (a.care) d.append(alertBox(a.care));
    const facts = el("dl", "facts"), local = a.kind !== "remote", folder = a.fields.some(f => f.type === "folder"), put = (k, v) => facts.append(el("dt", null, k), el("dd", null, v));
    put("Where it runs", local ? "On this computer, closed off from the rest of it" : `Online, at ${a.host}`); put("What it sees", local ? (folder ? "Only the folder you choose" : "None of your files") + (a.offline ? ", and it can't go online" : ". It can go online") : "What your model sends it when it uses a tool" + (a.auth === "oauth" ? ", and what you allow when you sign in" : "")); put("Before it acts", "It asks you each time, unless you change that"); if (a.version) put("Version", a.version + (a.downloads != null ? `, ${a.downloads.toLocaleString("en-IN")} downloads last week` : "")); d.append(facts);
    if (a.have) { act.append(mbtn("Close", "", close), mbtn("Manage", "primary", () => { close(); goMarket("added"); })); return d.append(el("p", "quiet", "You already have this app."), act); }
    if (a.blocked) { act.append(mbtn("Close", "", close)); return d.append(alertBox(a.blocked, true), act); }
    const got = {}, form = el("div", "fields"); for (const f of a.fields) {
      if (f.type === "folder") { const b = el("button", "pickf", "Choose a folder"); b.type = "button"; b.onclick = () => folderDialog("Folder for " + a.name, "~", "Use this folder", async (p) => { got[f.key] = p; b.textContent = p; }); const l = el("label", null, f.label); form.append(l, b); continue; }
      const i = f.choices && f.choices.length ? el("select") : inp(f.type === "secret" ? "password" : "text", f.default || ""); if (f.choices) for (const c of f.choices) i.append(new Option(c, c, c === f.default, c === f.default)); i.autocomplete = "off"; labelled(form, f.label + (f.required ? "" : " (optional)"), i); i.oninput = i.onchange = () => { got[f.key] = i.value; }; if (i.value) got[f.key] = i.value;
      if (f.help || f.link) { const p = el("p", "quiet"); if (f.link) p.append(ext(f.link, f.help)); else p.textContent = f.help; form.append(p); }
    } d.append(form);
    const live = el("div", "live"); live.setAttribute("role", "status"); const go = mbtn(a.auth === "oauth" ? "Continue to sign in" : "Connect", "primary", attempt(async () => { const { job } = await P("market/connect", { id, fields: got }); await followJob(job, a.name, d, live, close, go); })); act.append(mbtn("Cancel", "", close), go); d.append(live, err, act);
  });
}
/* Shows the progress of connecting until it's done; the sign-in opens in a new tab when you click. */
async function followJob(job, name, d, live, close, go) {
  let shown = ""; go.hidden = true;
  try {
    while (d.isConnected) {
      const j = await P("market/job", { job });
      if (j.status === "error") throw new Error(j.error); if (j.status === "done") { await loadMcp(); if (page === "market") draw(); return connected(j.id, name, d, close); }
      const key = j.status + j.stage; if (key !== shown) { shown = key; live.replaceChildren(); if (j.status === "browser") { const a = ext(j.url, `Sign in at ${new URL(j.url).hostname}`); a.className = "btn primary signin"; live.append(el("p", null, "Sign in and choose what to allow. This window updates by itself when you're done."), a); a.focus(); } else live.append(el("p", "quiet", j.stage + "…"), waitBar()); }
      await new Promise(r => setTimeout(r, 900));
    }
  } catch (e) { live.replaceChildren(); go.hidden = false; throw e; }
}
function connected(id, name, d, close) {
  const sv = mcpServers.find(x => x.id === id), n = sv ? sv.tools.filter(t => t.on !== false).length : 0, m = el("div", "donebox"), act = el("div", "actions"); m.append(iconEl(CHECK), el("h3", null, `${name} is connected`), el("p", "quiet", sv ? `${n} of its ${sv.tools.length} tool${sv.tools.length === 1 ? " is" : "s are"} ready to use in your chats. It asks you before each one.` : "It's ready to use in your chats."));
  act.append(...[sv && mbtn("Choose tools", "", () => { close(); toolsDialog(sv); }), mbtn("Done", "", close), mbtn("Start a chat", "primary", () => { close(); newChat(); $("input").focus(); })].filter(Boolean)); d.replaceChildren(m, act); act.lastChild.focus();
}
function toolsDialog(sv) {
  dialog(`${sv.name}: tools`, (d, close, attempt, err) => {
    d.classList.add("wide", "goodd"); const on = new Set(sv.tools.filter(t => t.on !== false).map(t => t.name)), sum = el("p", "quiet"), list = el("div", "toolrows"), paint = () => { const n = sv.tools.filter(t => on.has(t.name)).reduce((x, t) => x + t.cost, 0); sum.textContent = `${on.size} on. They take up about ${Math.max(1, Math.round(n / 81.92))}% of the room in a chat` + (n > 2500 ? ", which leaves little room for the chat itself." : "."); sum.classList.toggle("over", n > 2500); };
    for (const t of sv.tools) { const r = el("label", "toolrow"), c = el("input"), x = el("span"); c.type = "checkbox"; c.checked = on.has(t.name); c.onchange = () => { c.checked ? on.add(t.name) : on.delete(t.name); paint(); }; x.append(el("b", null, t.name.replace(/[_-]+/g, " ").trim()), el("small", null, (t.reads ? "Only looks. " : "") + t.description)); r.append(c, x); list.append(r); }
    const act = el("div", "actions"); act.append(mbtn("Cancel", "", close), mbtn("Save", "primary", attempt(async () => { await P("market/tools", { id: sv.id, off: sv.tools.filter(t => !on.has(t.name)).map(t => t.name) }); await loadMcp(); close(); if (page === "market") draw(); }))); paint(); d.append(sum, list, err, act);
  });
}
function ownDialog(name = "", url = "") {
  dialog("Add an app", (d, close, attempt, err) => {
    const nm = labelled(d, "Name", inp("text", name, "My app")), c = labelled(d, "Address or command", inp("text", url, "https://example.com/mcp")), note = el("p", "quiet"), key = inp("password", ""), kl = el("div"), env = inp("area", ""), el2 = el("div"), live = el("div", "live"), act = el("div", "actions"); labelled(kl, "Key (optional)", key); labelled(el2, "Settings, one per line (optional)", env); env.placeholder = "API_KEY=…"; key.autocomplete = "off";
    const web = () => !c.value.trim() || /^https?:/i.test(c.value.trim()), paint = () => { kl.hidden = !web(); el2.hidden = web(); note.textContent = web() ? "An https address of an MCP server, or a command that starts one." : "Commands run with full access to your files, not closed off like the apps in the list. Only add one you trust."; note.classList.toggle("over", !web()); }; c.oninput = paint; paint();
    const go = mbtn("Add", "primary", attempt(async () => { if (web()) { const { job } = await P("market/custom", { name: nm.value, command: c.value, token: key.value }); return followJob(job, nm.value, d, live, close, go); } const had = new Set(mcpServers.map(s => s.id)); await post("/mcp/add", { name: nm.value, command: c.value, env: env.value }); await loadMcp(); const s = mcpServers.find(x => !had.has(x.id)); if (page === "market") draw(); if (s && s.running) connected(s.id, s.name, d, close); else { close(); toast(`Added “${nm.value}”, but it didn't start.`); } }));
    act.append(mbtn("Cancel", "", close), go); d.append(note, kl, el2, live, err, act);
  });
}
/* ---- plugins ---- */
async function drawPlugins(body) {
  const list = el("div"), tabs = el("div", "opts views"), r = await P("market/plugins"), all = r.plugins; let shown = 30;
  const paint = () => {
    const w = mk.pq.toLowerCase().split(/\s+/).filter(Boolean), hit = all.filter(p => (w.length ? w.every(x => `${p.name} ${p.id} ${p.by} ${p.about} ${p.cat}`.toLowerCase().includes(x)) : mk.pcat === "all" || (mk.pcat ? p.cat === mk.pcat : p.own))); tabs.hidden = !!w.length; list.replaceChildren();
    if (!hit.length) return list.append(el("p", "quiet center", `No plugins match “${mk.pq}”.`)); list.append(shelf(w.length ? "Results" : mk.pcat === "all" ? "All plugins" : mk.pcat || "Made by Anthropic", mk.pcat || w.length ? "Listed by Anthropic, made by many companies" : "", hit.slice(0, shown).map(p => shelfRow(p.name, p.by, p.about, false, () => { mk.plug = p.id; draw(); }, p.logo))));
    if (hit.length > shown) { const m = el("div", "more-row"); m.append(btn(`Show more (${hit.length - shown} left)`, "", () => { shown += 60; paint(); })); list.append(m); }
  };
  for (const [v, t] of [["", "Made by Anthropic"], ...r.cats.map(c => [c, c]), ["all", `All ${all.length}`]]) { const b = el("button", "opt", t); b.setAttribute("aria-pressed", String(mk.pcat === v)); b.onclick = () => { mk.pcat = v; shown = 30; tabs.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); paint(); }; tabs.append(b); }
  const f = bigSearch(mk.pq, "Sales, legal, design, Stripe, databases…", "Search plugins", (v) => { mk.pq = v.trim(); shown = 30; paint(); }, () => {}), hero = el("div", "seekbox"); hero.append(el("h3", "ask", "What kind of work do you want help with?"), f, el("p", "quiet center", "A plugin is a bundle of skills and apps for one job.")); body.append(hero, tabs, list); paint();
}
async function drawPlugin(h, body) {
  const back = el("button", "back"); back.append(iconEl(BACK), "Plugins"); back.onclick = () => { mk.plug = ""; draw(); }; h.querySelector(".ttl").replaceChildren(back); let p;
  try { p = await P("market/plugin", { id: mk.plug }); } catch (e) { const m = el("div", "ws-empty"); m.append(el("h3", null, "This plugin couldn't be opened"), el("p", null, e.message + "."), btn("Back to plugins", "primary", back.onclick)); return body.append(m); }
  const top = el("div", "coltop"), t = el("div"), by = el("div", "quiet", `By ${p.by}. `), err = errBox(), left = p.skills.filter(s => !s.have); by.append(ext(p.link, "See it on GitHub")); t.append(el("h3", "ask", p.name), by); top.append(markOf(p.name, true, p.logo), t);
  if (left.length) { const b = btn(left.length === p.skills.length ? `Add ${left.length === 1 ? "its skill" : `all ${left.length} skills`}` : `Add the other ${left.length}`, "primary addall", async () => { b.disabled = true; b.textContent = "Reading and adding…"; err.textContent = ""; try { const r = await P("market/add_plugin", { id: p.id }); await loadLaptopSkills(); if (page === "market") await draw(); toast(`Added ${r.added.length} skill${r.added.length === 1 ? "" : "s"}. Type / in a chat to use one.` + (r.refused.length ? ` ${r.refused.length} refused: ${r.refused.map(x => x.name).join(", ")}.` : "")); } catch (e) { err.textContent = e.message; draw(); } }); top.append(b); }
  body.append(top, err, el("p", "lead2 plead", p.about));
  if (p.apps.length) body.append(shelf("Its apps", "Connect the ones you use", p.apps.map(a => shelfRow(a.name, "", a.key && !a.id ? "Needs a key from the service" : new URL(a.url).hostname, a.have, () => a.id ? appDialog(a.id) : ownDialog(a.name, a.url), a.logo, "Connect"))));
  if (p.skills.length) body.append(shelf("Its skills", "Open one to read what your model would follow", p.skills.map(s => shelfRow(s.name, s.cmd ? "Command" : "", s.about, s.have, () => skillDialog(s), p.logo))));
  const not = [p.local.length && `the app${p.local.length === 1 ? "" : "s"} it would install on this computer (${p.local.join(", ")})`, p.code && "its background scripts and helper agents"].filter(Boolean); if (not.length) body.append(el("p", "quiet notpart", `${p.apps.length || p.skills.length ? "Left out here: " : "This plugin only works in Claude Code. It's made of "}${not.join(" and ")}.`)); else if (!p.apps.length && !p.skills.length) body.append(el("p", "quiet notpart", "This plugin has nothing that can be used here. It's made for Claude Code."));
}
/* ---- add custom ---- */
function customDialog() {
  dialog("Add custom", (d, close) => {
    const l = el("div", "choices"), row1 = (t, sub, path, fn) => { const b = el("button", "choice"), x = el("span"); x.append(el("b", null, t), el("small", null, sub)); b.append(iconEl(path), x); b.onclick = () => { close(); fn(); }; l.append(b); };
    row1("App (MCP server)", "Connect one by its web address or a command", '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>', () => ownDialog()); row1("Skill you write", "Your own instructions for the model", '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', () => openSkillDialog(null)); row1("Skills from GitHub", "Paste a link to any public repository", '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>', () => { goMarket("skills"); setTimeout(() => { const i = $("ws").querySelector(".seek input"); if (i) i.focus(); }, 400); });
    const act = el("div", "actions"); act.append(mbtn("Cancel", "", close)); d.append(l, act);
  });
}
const FROM = { Imported: "Added here", "Claude Code": "From Claude Code", "Claude plugins": "From your Claude plugins", Codex: "From Codex", Agents: "From other agents" };
async function drawAdded(body, servers, col) {
  const err = errBox(), act = doer(err), upd = (sv, patch) => act(async () => { await post("/mcp/update", { id: sv.id, ...patch }); }); body.append(err);
  const s = section("Apps", btn("Add custom", "primary", customDialog)); s.className = "added"; if (!servers.length) { const q = el("p", "quiet", "No apps connected yet. "); q.append(link("Browse apps", () => goMarket("apps"))); s.append(q); }
  for (const sv of servers) {
    const r = el("article", "own"), t = el("div", "tx"), n = sv.tools.filter(x => x.on !== false).length, bad = sv.enabled && !sv.running, state = !sv.enabled ? "Off" : sv.running ? `${n} of ${sv.tools.length} tools on, using about ${Math.max(1, Math.round(tokens(sv) / 81.92))}% of the room in a chat` : sv.error || "Not running", where = sv.sandboxed ? (sv.folders.length ? `Can use ${sv.folders.join(", ")}` : "Runs on this computer, closed off") : sv.online ? "Online service" : "Your own command, with full access to your files";
    t.append(el("b", null, sv.name), el("span", bad ? "bad" : "ab", state), el("small", null, where)); const ask = check("Ask first", !sv.trust); ask.title = "Ask you before each use"; ask.box.onchange = () => sv.trust || ask.box.checked ? upd(sv, { trust: !ask.box.checked })() : trustDialog(sv, () => upd(sv, { trust: true })(), () => { ask.box.checked = true; });
    r.append(markOf(sv.name, false, sv.logo), t, ...[bad && (sv.app ? btn("Connect again", "primary", () => reconnect(sv)) : btn("Try again", "", upd(sv, { enabled: true }))), sv.running && btn("Tools", "", () => toolsDialog(sv)), ask, tgl(sv.enabled, (v) => upd(sv, { enabled: v })(), `${sv.name} on`), moreButton(() => [["Remove", () => removeApp(sv), "danger"]], `More for ${sv.name}`)].filter(Boolean)); s.append(r);
  }
  const logos = new Map(col.mine.map(x => [x.id, x.logo])), q = inp("search", mk.have, "Find a skill"), k = section("Skills", q), out = el("div"), open1 = new Set(); k.className = "added"; q.setAttribute("aria-label", "Find a skill you have");
  const del = (x) => act(async () => { await post("/skills/delete", { id: x.id }); if (prefs.skill === "l:" + x.id) { prefs.skill = ""; syncSkillLabel(); } await loadLaptopSkills(); });
  const groups = [...Object.entries(FROM).map(([src, t]) => [t, laptopSkills.filter(x => x.source === src).map(x => ({ name: x.name, about: x.description, logo: logos.get(x.id), use: () => useSkill(x.id, x.name), menu: src === "Imported" ? () => [["Remove", del(x), "danger"]] : null }))]), ["Written by you", customSkills().map(x => ({ name: x.name, about: x.text, use: () => { newChat(); slashTake({ skill: { id: x.id, name: x.name }, cmd: slug(x.name) }); $("input").focus(); }, menu: () => [["Edit", () => openSkillDialog(x)]] }))], ["Built in", BUILTIN_SKILLS.map(x => ({ name: x.name, about: x.desc, use: () => { newChat(); slashTake({ skill: { id: x.id, name: x.name }, cmd: slug(x.name) }); $("input").focus(); } }))]];
  groups.splice(1, 0, groups.splice(groups.length - 2, 1)[0]);
  const paint = () => {
    mk.have = q.value; const w = q.value.trim().toLowerCase(); out.replaceChildren(); let n = 0;
    for (const [t, l] of groups) {
      const hit = w ? l.filter(x => `${x.name} ${x.about || ""}`.toLowerCase().includes(w)) : l; if (!hit.length) continue; n += hit.length; const full = w || open1.has(t), g = shelf(t, String(hit.length), (full ? hit : hit.slice(0, 6)).map(x => { const b = shelfRow(x.name, "", (x.about || "").slice(0, 220), false, x.use, x.logo, "Use"); if (!x.menu) return b; const c = el("div", "withmenu"); c.append(b, moreButton(x.menu, `More for ${x.name}`)); return c; }));
      if (hit.length > 6 && !w) g.querySelector("header").append(link(full ? "Show fewer" : "Show all", () => { full ? open1.delete(t) : open1.add(t); paint(); })); out.append(g);
    }
    if (!n) out.append(el("p", "quiet", `You have no skill matching “${q.value}”.`));
  };
  q.oninput = paint; paint(); k.append(el("p", "quiet skillhint", "Your model can use any of these. Pick one here, or type / in a chat."), out); body.append(s, k);
}
const reconnect = (sv) => { appDialogAgain(sv); };
function appDialogAgain(sv) { dialog(`Connect ${sv.name} again`, (d, close, attempt, err) => { const act = el("div", "actions"); act.append(mbtn("Cancel", "", close), mbtn("Remove and connect again", "primary", attempt(async () => { await P("market/remove", { id: sv.id }); await loadMcp(); close(); if (page === "market") draw(); appDialog(sv.app); }))); d.append(el("p", "quiet", "This clears the old sign-in or setup, then starts fresh. Nothing in the app itself is deleted."), err, act); }); }
function removeApp(sv) { dialog(`Remove ${sv.name}?`, (d, close, attempt, err) => { const act = el("div", "actions"); act.append(mbtn("Cancel", "", close), mbtn("Remove", "danger", attempt(async () => { await P("market/remove", { id: sv.id }); await loadMcp(); close(); if (page === "market") draw(); }))); d.append(el("p", "quiet", sv.online ? "Its sign-in or key is deleted from this computer. Your account there stays as it is." : "The app and anything it saved for itself are deleted. Your own folders aren't touched."), err, act); }); }
function trustDialog(sv, yes, no) { let ok = false; dialog(`Let ${sv.name} act without asking?`, (d, close) => { const act = el("div", "actions"); new MutationObserver(() => { if (!d.parentNode.classList.contains("open") && !ok) no(); }).observe(d.parentNode, { attributes: true }); act.append(mbtn("Keep asking", "", close), mbtn("Stop asking", "primary", () => { ok = true; close(); yes(); })); d.append(el("p", "quiet", "Your model could then change or send things in this app by mistake, or because a web page or email tricked it. Keep asking unless it only looks things up."), act); }); }

{ const p = sessionStorage.getItem("lai.ws"); if (p && PAGES[p]) open(p); }
})();
