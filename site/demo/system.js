/* The status panel on the page bar, the settings menu, and the settings pages about the computer and the app itself. Loaded after workspace.js, before shell.js. */
(() => {
const svg = (p) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const helper = async (path, data) => { const r = await fetch(TOOLS_API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }); const j = await r.json(); if (j.error) throw new Error(String(j.error).replace(/^\w+Error: /, "")); return j; };
const gig = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? Math.round(n / 1e6) + " MB" : n > 0 ? Math.max(1, Math.round(n / 1e3)) + " KB" : "0 KB";
const mem = (n) => (n / 2 ** 30).toFixed(1);          // memory is counted in 1024s, as the system monitor does

/* ---------- speed or quality: which model Auto takes for ordinary questions ---------- */
const EFFORT = { quick: ["Quick", "Fast · Qwen3 4B", "Short waits, simpler answers."], balanced: ["Balanced", "Chat · Qwen3 8B", "Better answers, a little slower."], best: ["Best", "Think · Qwen3 8B", "Thinks before it answers. The slowest."] };
const LEVELS = Object.keys(EFFORT), effort = () => { const e = LS("lai.effort", "auto"); return EFFORT[e] ? e : "auto"; };
window.effortPick = () => { const e = effort(); if (e === "auto") return null; const m = findModel(EFFORT[e][1]); return m ? { id: m.id, why: "speed and quality: " + EFFORT[e][0].toLowerCase() } : null; };
function setEffort(e) { SS("lai.effort", e); selectModel(AUTO); }
function effortControl() {
  const box = el("div", "effort"), top = el("div", "eff-top"), name = el("b"), auto = el("button", "eff-auto", "Auto"), r = el("input"), ends = el("div", "eff-ends"), note = el("p");
  auto.type = "button"; auto.title = "Picks a model for each message"; r.type = "range"; r.min = 0; r.max = 2; r.step = 1; r.setAttribute("aria-label", "Speed or quality"); LEVELS.forEach(k => ends.append(el("span", null, EFFORT[k][0])));
  const paint = () => {
    const e = effort(), free = prefs.model === AUTO, on = free && e !== "auto", m = on && findModel(EFFORT[e][1]);
    auto.setAttribute("aria-pressed", String(free && e === "auto")); r.value = on ? LEVELS.indexOf(e) : 1; r.classList.toggle("idle", !on); r.setAttribute("aria-valuetext", on ? EFFORT[e][0] : free ? "Auto" : "Not used"); name.textContent = on ? EFFORT[e][0] : free ? "" : "Your choice";
    note.textContent = !models.length ? "Add a model first." : on ? `${EFFORT[e][2]} Uses ${m ? shortName(m.id) : "your model"}.` : free ? "Picks a model for each message: quick for simple questions, stronger for hard ones." : `You picked ${shortName(prefs.model)}. Move the slider or press Auto to let the app choose.`;
  };
  auto.onclick = () => { setEffort("auto"); paint(); }; r.oninput = () => { setEffort(LEVELS[r.value]); paint(); }; r.onclick = () => { if (r.classList.contains("idle")) { setEffort(LEVELS[r.value]); paint(); } };
  top.append(el("span", null, "Speed or quality"), name, auto); box.append(top, r, ends, note); paint(); box.paint = paint; return box;
}

/* ---------- live readings ---------- */
function meters() {
  const box = el("div", "meters"), rows = {};
  const put = (key, label, name, share, text) => {
    const r = rows[key] ||= (() => { const d = el("div", "meter"), bar = el("i"), track = el("span", "track"); track.append(bar); const o = { d, l: el("b"), n: el("span", "mn"), v: el("span", "mv"), bar }; d.append(o.l, o.n, o.v, track); box.append(d); return o; })();
    const s = Math.max(0, Math.min(1, share || 0)); r.l.textContent = label; r.n.textContent = name; r.n.title = name; r.v.textContent = text; r.bar.style.transform = `scaleX(${s})`; r.d.classList.toggle("high", s > .9);
  };
  box.show = (s) => {
    put("cpu", "CPU", s.cpu.name, s.cpu.use / 100, s.cpu.use + "%"); put("ram", "RAM", "Memory", s.ram.used / s.ram.total, `${mem(s.ram.used)} of ${mem(s.ram.total)} GB`);
    s.gpus.forEach((g, i) => put("gpu" + i, "GPU", g.name, g.total ? g.used / g.total : 0, `${g.use}%, ${mem(g.used)} of ${mem(g.total)} GB`)); if (!s.gpus.length) put("gpu", "GPU", "No reading from a graphics card", 0, "");
  };
  return box;
}

const WORD = { on: "On", ready: "Ready", off: "Not set up", basic: "Basic", starting: "Starting" };
function partList(s) {                                  // name, what's in use, state, the settings page about it
  const up = models.length && $("srvDot").classList.contains("ok"), chat = models.find(m => m.status === "loaded"), p = s.parts, talk = LS("lai.voiceQuality", "fast") === "accurate" ? "Whisper large-v3 turbo" : "Whisper small";
  return [["Chat", chat ? shortName(chat.id) : models.length ? "Loads when you ask something" : "No model yet", chat ? "on" : up ? "ready" : "off", "models"], ["Voice typing", talk, p.voice, "voice"], ["Reading aloud", p.speech === "off" ? "Can be added" : "Kokoro", p.speech, "voice"], ["Picture making", "Z-Image Turbo", p.pictures, "creations"],
    ["Web search", p.search === "basic" ? "DuckDuckGo" : "SearXNG", p.search, "extras"], ["Browser control", p.browser === "off" ? "Can be added" : "In its own window", p.browser, "extras"], ["Mail", p.mail ? `${p.mail} ${p.mail === 1 ? "account" : "accounts"}` : "No account", p.mail ? "on" : "off", "connectors"]];
}
const tone = (s) => s === "on" ? "ok" : s === "starting" ? "busy" : s === "off" ? "" : "ready";

/* ---------- the panel ---------- */
const panel = $("statusPanel"), chip = $("statusBtn"); let panelTimer = 0;
async function panelTick(m, list, eff) {
  clearTimeout(panelTimer); if (!panel.classList.contains("open")) return;
  try {
    const s = await helper("/system/now"); if (!m.isConnected) return; m.show(s); $("panelNote").textContent = "";
    const had = document.activeElement && list.contains(document.activeElement) ? [...list.children].indexOf(document.activeElement) : -1;
    list.replaceChildren(...partList(s).map(([n, d, st, tab]) => { const b = el("button", "part"); b.type = "button"; b.append(el("b", null, n), el("span", "pd", d), el("span", "ps", WORD[st]), el("span", "dot " + tone(st))); b.onclick = () => { closeMenus(); openSettings(tab); }; return b; })); if (had >= 0) list.children[had].focus();
  } catch { if (m.isConnected) $("panelNote").textContent = "The helper isn't answering. Close Locally AI and open it again."; }
  panelTimer = setTimeout(() => { loadModels().then(() => eff.paint()); panelTick(m, list, eff); }, 2500);
}
function togglePanel() {
  if (panel.classList.contains("open")) { closeMenus(); chip.setAttribute("aria-expanded", "false"); return; }
  closeMenus(); const m = meters(), list = el("div", "partlist"), eff = effortControl(); $("panelLive").replaceChildren(m); $("panelEffort").replaceChildren(eff); $("panelParts").replaceChildren(list);
  const r = chip.getBoundingClientRect(); panel.style.left = r.right + 10 + "px"; panel.style.bottom = Math.max(12, innerHeight - r.bottom - 60) + "px"; panel.classList.add("open"); chip.setAttribute("aria-expanded", "true"); panel.focus({ preventScroll: true }); panelTick(m, list, eff);
}
chip.onclick = (e) => { e.stopPropagation(); togglePanel(); };
panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeMenus(); chip.focus(); } });
new MutationObserver(() => { if (!panel.classList.contains("open")) { clearTimeout(panelTimer); chip.setAttribute("aria-expanded", "false"); } }).observe(panel, { attributes: true, attributeFilter: ["class"] });
const lamp = () => { const ok = $("srvDot").classList.contains("ok"); $("chipDot").className = "dot " + (ok ? "ok" : ""); chip.title = "Status: " + $("srvText").textContent; }; new MutationObserver(lamp).observe($("srvDot"), { attributes: true }); lamp();

/* ---------- the settings menu ---------- */
const PIC = { general: '<path d="M4 6h16M4 12h10M4 18h7"/>', appearance: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 7h6M12 12h9M12 17h6"/>', usage: '<path d="M5 20V11M12 20V4M19 20v-6"/>', privacy: '<path d="M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z"/>', about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>', network: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', extras: '<path d="M12 4v16M4 12h16"/><rect x="3" y="3" width="18" height="18" rx="4"/>', performance: '<path d="M4 18a9 9 0 1 1 16 0M12 14l4-5"/>', permissions: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', storage: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>', api: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>', logs: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7"/>', check: '<path d="M3 12h4l3-7 4 14 3-7h4"/>', help: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 17v.01"/>', back: '<path d="M15 6l-6 6 6 6"/>', tools: '<path d="M14 7a4 4 0 0 1 5-4l-2.500 2.500 2 2L21 5a4 4 0 0 1-5 5l-8 8a2 2 0 0 1-3-3l8-8z"/>' };
const oldPic = {}; document.querySelectorAll("#setNav button[data-tab]").forEach(b => { oldPic[b.dataset.tab] = b.querySelector("svg").innerHTML; });
window.SETS = [
  ["", [["general", "General", "default model thinking shortcuts keyboard skill"], ["appearance", "Appearance", "theme dark light colours chat list"], ["agents", "Agents", "ready-made setup"], ["skills", "Skills", "instructions import"], ["memory", "Memory", "remember facts about me"], ["voice", "Voice", "microphone speech read aloud language"], ["creations", "Creations", "images videos pictures"], ["usage", "Usage", "statistics messages words speed"], ["privacy", "Privacy", "what goes online data facts google terms"], ["about", "About", "version updates terms licence"]]],
  ["System", [["models", "Models", "folders install download"], ["connectors", "Connectors", "mail gmail calendar apps accounts passwords credentials"], ["tools", "Tools", "web search plugins calculator"], ["extras", "Add-ons", "search engine searxng reading aloud voices browser control install set up"], ["permissions", "Permissions", "microphone notifications approve ask"], ["performance", "Performance", "cpu ram gpu memory speed quality"], ["network", "Network", "internet search address ports online"], ["storage", "Storage", "disk space backup export import delete chats files"], ["api", "API", "other programs openai address"]]],
  ["Diagnostics", [["check", "Health check", "diagnostics problems test report"], ["logs", "Logs", "errors engine helper"]]],
  ["-", [["help", "Support", "help problem setup guide again"]]]];
const navBox = $("setNav"), seek = el("input"); seek.type = "search"; seek.id = "setSeek"; seek.placeholder = "Search settings"; seek.setAttribute("aria-label", "Search settings"); seek.autocomplete = "off";
(() => {
  const top = el("div", "set-find"); top.innerHTML = svg('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'); top.append(seek); const list = el("div", "set-list"), foot = el("div", "set-foot"); navBox.replaceChildren(el("h3", null, "Settings"), top, list, foot);
  for (const [g, items] of SETS) { const at = g === "-" ? foot : list; if (g && g !== "-") at.append(el("h6", null, g)); for (const [k, label, words] of items) { const b = el("button"); b.type = "button"; b.dataset.tab = k; b.dataset.words = (label + " " + g + " " + words).toLowerCase(); b.innerHTML = svg(PIC[k] || oldPic[k] || ""); b.append(label); at.append(b); } }
  const back = el("button"); back.type = "button"; back.id = "setBack"; back.innerHTML = svg(PIC.back); back.append("Back"); back.onclick = (e) => { e.stopPropagation(); closeSettings(); }; foot.append(back);
  const none = el("p", "set-none", "Nothing matches."); none.hidden = true; list.append(none);
  const all = () => [...navBox.querySelectorAll("button[data-tab]")];
  seek.oninput = () => { const w = seek.value.toLowerCase().split(/\s+/).filter(Boolean); let n = 0; all().forEach(b => { b.hidden = !w.every(x => b.dataset.words.includes(x)); n += !b.hidden; }); list.querySelectorAll("h6").forEach(h => { let x = h.nextElementSibling, any = false; while (x && x.tagName === "BUTTON") { any ||= !x.hidden; x = x.nextElementSibling; } h.hidden = !any; }); none.hidden = n > 0; };
  seek.onkeydown = (e) => { const first = all().find(b => !b.hidden); if (e.key === "Enter" && first) first.click(); if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); } if (e.key === "Escape" && seek.value) { e.stopPropagation(); seek.value = ""; seek.oninput(); } };
  navBox.addEventListener("keydown", (e) => { if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.target === seek) return; const l = [...navBox.querySelectorAll("button:not([hidden])")], n = l.indexOf(document.activeElement); if (n < 0) return; e.preventDefault(); if (n === 0 && e.key === "ArrowUp") seek.focus(); else (l[n + (e.key === "ArrowDown" ? 1 : -1)] || l[n]).focus(); });
})();

/* ---------- the pages ---------- */
const here_ = (body) => body.isConnected && body.dataset.page === setTab;             // still the page that asked?
const copyBtn = (text, label = "Copy") => { const b = btn(label, "", async () => { try { await navigator.clipboard.writeText(typeof text === "function" ? text() : text); b.textContent = "Copied"; } catch { b.textContent = "Couldn't copy"; } setTimeout(() => { b.textContent = label; }, 1500); }); return b; };
const failed = (body, e) => { if (body.isConnected) body.append(el("div", "card", /fetch/i.test(e.message) ? "The helper isn't answering. Close Locally AI and open it again." : e.message)); };
const code = (t) => el("code", "addr", t);
const grid3 = (heads, rows) => { const t = el("table", "plain"), h = el("tr"), b = el("tbody"), hh = el("thead"); heads.forEach(x => h.append(el("th", null, x))); hh.append(h); rows.forEach(r => { const tr = el("tr"); r.forEach(x => { const td = el("td"); td.append(x instanceof Node ? x : String(x)); tr.append(td); }); b.append(tr); }); t.append(hh, b); return t; };
const fold = (title, ...kids) => { const d = el("details", "fold"); d.append(el("summary", null, title), ...kids); return d; };
const clauses = (list) => { const d = el("div", "clauses"); list.forEach(([a, b]) => d.append(el("h5", null, a), el("p", null, b))); return d; };
const go = (tab) => () => openSettings(tab);

window.setPages = {
  extras(body) { setExtras(body); },
  appearance(body) {
    head(body, "Appearance", "How the app looks."); const now = LS("lai.theme", ""), box = el("div", "themes"); box.setAttribute("role", "radiogroup"); box.setAttribute("aria-label", "Theme");
    for (const [v, t] of [["", "Like the system"], ["light", "Light"], ["dark", "Dark"]]) { const b = el("button", "theme"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(v === now)); const p = el("span", "tp " + (v || "both")); p.append(el("i"), el("i"), el("i")); b.append(p, el("span", null, t)); b.onclick = () => { setTheme(v); renderSettings(); $("setBody").querySelector('[aria-checked="true"]').focus(); }; box.append(b); }
    body.append(box, row("Show the chat list", "The list of your chats next to the page bar. Ctrl+B does the same.", tgl(!document.body.classList.contains("collapsed"), v => showChats(v), "Show the chat list")));
  },
  usage(body) {
    head(body, "Usage", "Counted from the chats on this computer. It isn't sent anywhere."); const by = {}, days = {}, DAY = 864e5; let asked = 0, words = 0, replies = 0;
    for (const c of chats) { const at = parseInt(c.id, 36), k = at > 1.5e12 && at < Date.now() + DAY ? new Date(at).toDateString() : ""; for (const m of c.messages) { if (m.role === "user") { asked++; if (k) days[k] = (days[k] || 0) + 1; } else if (m.role === "assistant" && m.content) { replies++; words += m.content.split(/\s+/).length; const x = by[m.model || "Unknown"] ||= { n: 0, s: [] }; x.n++; const s = parseFloat(m.speed); if (s) x.s.push(s); } } }
    if (!asked) return body.append(el("div", "lead", "Nothing yet. Your first chat will show up here."));
    const tiles = el("div", "nums"); for (const [n, t] of [[chats.length, "chats"], [asked, "questions"], [words, "words written for you"]]) { const d = el("div"); d.append(el("b", null, n.toLocaleString()), el("span", null, t)); tiles.append(d); } body.append(tiles);
    const last = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * DAY)), vals = last.map(d => days[d.toDateString()] || 0), top = Math.max(...vals);
    if (top) { const ch = el("div", "days"); ch.setAttribute("role", "img"); ch.setAttribute("aria-label", `Questions in the last 30 days: ${vals.reduce((a, b) => a + b, 0)}, at most ${top} from one day's chats`); vals.forEach((v, i) => { const b = el("i"); b.style.setProperty("--h", v / top); b.title = `${last[i].toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${v}`; if (!v) b.className = "zero"; ch.append(b); }); const ax = el("div", "axis"); ax.append(el("span", null, last[0].toLocaleDateString(undefined, { day: "numeric", month: "short" })), el("span", null, "Today")); body.append(el("h5", null, "Questions in the last 30 days, by the day the chat began"), ch, ax); }
    body.append(el("h5", null, "By model"), grid3(["Model", "Replies", "Average speed"], Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([m, x]) => [shortName(m), x.n.toLocaleString(), x.s.length ? (x.s.reduce((a, b) => a + b, 0) / x.s.length).toFixed(1) + " tokens a second" : "Not measured"])), el("p", "quiet", "A token is about three quarters of an English word."));
  },
  privacy(body) {
    head(body, "Privacy", LEGAL.privacy[0][1]);
    body.append(row("Check facts on the web", "For factual questions, the app searches the web by itself and compares the answer. Your question's key words go to a search engine.", tgl(factsOn(), v => SS("lai.facts", v), "Check facts on the web")), row("Use memory in chats", "Shares what the assistant remembers about you with the model you chat with.", tgl(LS("lai.memoryOn", true), v => SS("lai.memoryOn", v), "Use memory in chats"), btn("See it", "", go("memory"))), row("Connected accounts", "Mail, calendars and apps the assistant can use.", btn("Manage", "", go("connectors"))));
    body.append(el("h5", null, "What goes online, and when"), grid3(["When you use", "It contacts", "And sends"], LEGAL.online), el("h5", null, "Read in full"), fold("Privacy notice", clauses(LEGAL.privacy)), fold("Terms of use", clauses(LEGAL.terms)), el("p", "quiet", `Version ${LEGAL.version}, ${LEGAL.date}.`));
  },
  about(body) {
    head(body, "Locally AI", "Private AI that runs on your own computer."); body.append(row("Version", toolStatus.version ? toolStatus.version : "Developer copy"), row("Updates", "This version doesn't look for updates by itself. To update, download the new file and open it; your data stays."), row("Your data", here("Kept in ~/AI")), row("Terms and privacy", `Version ${LEGAL.version}, ${LEGAL.date}`, btn("Read", "", go("privacy"))));
    body.append(el("h5", null, "Made with"), grid3(["Part", "What it does", "Licence"], [["llama.cpp", "Runs the AI models", "MIT"], ["whisper.cpp", "Voice typing", "MIT"], ["stable-diffusion.cpp", "Makes pictures", "MIT"], ["Python", "Runs the helper", "PSF"], ["Electron", "The app window", "MIT"], ["Figtree", "The typeface", "OFL 1.1"]]), el("p", "quiet", "Each AI model has its own licence, shown on the Models page."));
  },
  performance(body) {
    head(body, "Performance", "What the computer is doing now, and how the app uses it."); const m = meters(), eff = effortControl(), loaded = el("div"); body.append(m, el("h5", null, "Answers"), eff, el("h5", null, "In memory now"), loaded);
    const tick = async () => {
      if (!here_(body) || !m.isConnected) return; try { const s = await helper("/system/now"); if (!m.isConnected) return; m.show(s); await loadModels(); if (!m.isConnected) return; const on = models.filter(x => x.status === "loaded"), key = on.map(x => x.id).join();
        if (loaded.dataset.k !== key) { loaded.dataset.k = key; loaded.replaceChildren(on.length ? row(shortName(on[0].id), "Stays ready for your next question. Free the memory if another program needs it; it loads again when you ask something.", btn("Free memory", "", async (e) => { e.target.disabled = true; try { await fetch(location.origin + "/models/unload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: on[0].id }) }); } catch { e.target.disabled = false; } })) : el("p", "quiet", "No model is loaded. One loads when you ask something.")); } } catch { }
      setTimeout(tick, 2500); }; tick();
  },
  network(body) {
    head(body, "Network", "The app talks to itself inside this computer. Other devices can't reach it."); const s = el("div"); body.append(s);
    body.append(el("h5", null, "Addresses inside this computer"), grid3(["Part", "Address"], [["The app and its AI engine", code(location.origin)], ["The helper", code(TOOLS_API)]]), el("h5", null, "What goes online, and when"), grid3(["When you use", "It contacts", "And sends"], LEGAL.online));
    Promise.resolve().then(() => { if (s.isConnected) s.append(extraRow("search")); }).catch(e => failed(body, e));
  },
  permissions(body) {
    head(body, "Permissions", "What the app may use, and what it always asks you first."); const list = el("div"); body.append(list);
    const show = async () => { const rows = []; for (const [n, t, d] of [["microphone", "Microphone", "Only while you record. The sound is turned into text on this computer."], ["notifications", "Notifications", "For event reminders and finished tasks."]]) { let st = "prompt"; try { st = (await navigator.permissions.query({ name: n })).state; } catch { } rows.push(row(t, d, st === "prompt" ? btn("Allow", "", async () => { try { if (n === "notifications") await Notification.requestPermission(); else (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(x => x.stop()); } catch { } show(); }) : el("span", "tag", st === "granted" ? "Allowed" : "Blocked"))); } if (list.isConnected) list.replaceChildren(...rows); }; show();
    body.append(el("h5", null, "Always asks you first"), el("ul", "plainlist")); for (const x of ["Sending or drafting mail for you", "Adding, changing or deleting calendar events from a chat", "Clicking and typing in the controlled browser", "Actions in connected apps, unless you've chosen to trust that app"]) body.lastChild.append(el("li", null, x));
    body.append(row("Tools the assistant can use", enabledTools().map(k => TOOL_DEFS[k].label).join(", ") || "None", btn("Change", "", go("tools"))), row("Trusted apps", "Choose which apps may act without asking.", btn("Manage apps", "", () => { closeSettings(); wsMarket("added"); })));
  },
  storage(body) {
    head(body, "Storage", "What the app keeps on this computer, and your copies of it."); const box = el("div", "store"); box.append(el("p", "quiet", "Adding it up…")); body.append(box);
    helper("/system/storage").then(s => { if (!box.isConnected) return; const most = Math.max(...s.items.map(i => i.size), 1); box.replaceChildren(...s.items.map(i => { const d = el("div", "meter wide"), t = el("span", "track"), b = el("i"); b.style.transform = `scaleX(${i.size / most})`; t.append(b); d.append(el("b", null, i.name), el("span", "mn", i.path), el("span", "mv", gig(i.size)), t); return d; }), el("p", "quiet", `${gig(s.free)} of ${gig(s.total)} is free on this disk.`)); }).catch(e => { box.replaceChildren(); failed(body, e); });
    setData(body);
  },
  api(body) {
    head(body, "API", "Other programs on this computer can use your models. It works like OpenAI's API, so many tools only need this address."); const url = location.origin + "/v1", m = (models[0] || { id: "model name" }).id, ex = `curl ${url}/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({ model: m, messages: [{ role: "user", content: "Hello" }] })}'`;
    body.append(row("Address", "Works while Locally AI is open.", code(url), copyBtn(url)), row("API key", "None is needed. If a program insists on one, type anything."));
    const list = models; if (list.length) body.append(el("h5", null, "Model names to use"), grid3(["Name", ""], list.map(x => [code(x.id), copyBtn(x.id)])));
    const pre = el("pre", "log short", ex); body.append(el("h5", null, "Try it in a terminal"), pre, copyBtn(ex), el("p", "quiet", "Any program running on this computer can use this address, but other devices on your network can't."));
  },
  logs(body) {
    head(body, "Logs", "What the app wrote down since it last started. Useful when something doesn't work."); const bar = el("div", "set-tools"), pre = el("pre", "log"), about = el("p", "quiet"); pre.tabIndex = 0; let name = "helper";
    const load = async () => { try { const l = await helper("/system/log", { name }); if (!pre.isConnected) return; about.textContent = `${l.about}. File: ${l.path}`; pre.textContent = l.text || "Empty."; pre.scrollTop = pre.scrollHeight; } catch (e) { pre.textContent = e.message; } };
    bar.append(picker([{ value: "helper", label: "Helper" }, { value: "engine", label: "AI engine" }, { value: "search", label: "Search engine" }], name, v => { name = v; load(); }), btn("Refresh", "", load), copyBtn(() => pre.textContent)); body.append(bar, about, pre, el("p", "quiet", "Read it before you share it: it can hold file names and web addresses.")); load();
  },
  check(body) {
    head(body, "Health check", "Looks at every part and says what to do if something is wrong."); const list = el("div", "health"), bar = el("div", "set-tools"); let report = ""; bar.append(btn("Check again", "primary", () => run()), copyBtn(() => report, "Copy report")); body.append(bar, list, el("p", "quiet", "The report has your hardware and the state of each part. It has no names, mail addresses, chats or files."));
    const run = async () => {
      list.replaceChildren(el("p", "quiet", "Checking…")); await loadModels(); const out = [], add = (ok, name, text, label, tab) => out.push([ok, name, text, label, tab]); let s = null, st = null;
      try { [s, st] = await Promise.all([helper("/system/now"), helper("/system/storage")]); } catch { }
      let eng = false; try { eng = (await fetch(location.origin + "/health")).ok; } catch { }
      add(eng ? "ok" : "bad", "AI engine", eng ? "Running" : "Not answering. Close Locally AI and open it again.", eng ? "" : "Logs", "logs"); add(s ? "ok" : "bad", "Helper", s ? "Running" : "Not answering. Close Locally AI and open it again.");
      const n = models.length; add(n ? "ok" : "bad", "Models", n ? `${n} in your list` : "None yet. Add one to start chatting.", n ? "" : "Add a model", "models");
      if (s) { const p = s.parts; add(st && st.free < 5e9 ? "warn" : "ok", "Free space", st ? gig(st.free) + " free" + (st.free < 5e9 ? ". That's little; new models may not fit." : "") : "Unknown", st && st.free < 5e9 ? "See storage" : "", "storage"); const left = s.ram.total - s.ram.used; add(left < 1.5 * 2 ** 30 ? "warn" : "ok", "Memory", `${mem(left)} GB free` + (left < 1.5 * 2 ** 30 ? ". Close other programs, or free the loaded model." : ""), left < 1.5 * 2 ** 30 ? "Performance" : "", "performance"); add(s.gpus.length ? "ok" : "info", "Graphics card", s.gpus.length ? s.gpus.map(g => g.name).join(", ") : "No reading. Models run on the processor, which is slower.");
        add(p.voice === "off" ? "info" : "ok", "Voice typing", p.voice === "off" ? "Not installed" : "Ready", p.voice === "off" ? "Set up" : "", "extras"); add(p.pictures === "off" ? "info" : "ok", "Picture making", p.pictures === "off" ? "Not installed" : "Ready", p.pictures === "off" ? "Set up" : "", "extras"); add(p.search === "basic" ? "info" : "ok", "Web search", p.search === "basic" ? "Uses DuckDuckGo, which can refuse at busy times. Private search is more reliable." : p.search === "on" ? "Private search is running" : "Private search is starting", p.search === "basic" ? "Set up" : "", "extras"); add(p.speech === "off" ? "info" : "ok", "Reading aloud", p.speech === "off" ? "Not set up" : "Ready", p.speech === "off" ? "Set up" : "", "extras"); add(p.browser === "off" ? "info" : "ok", "Browser control", p.browser === "off" ? "Not set up" : "Ready", p.browser === "off" ? "Set up" : "", "extras"); }
      if (!list.isConnected) return; const word = { ok: "Fine", warn: "Look at this", bad: "Problem", info: "Optional" };
      list.replaceChildren(...out.map(([k, name, text, label, tab]) => { const r = row(name, text, el("span", "tag " + k, word[k]), label ? btn(label, "", go(tab)) : null); return r; }));
      report = [`Locally AI ${toolStatus.version || "developer copy"}`, s ? `CPU: ${s.cpu.name}, ${s.cpu.threads} threads\nMemory: ${mem(s.ram.total)} GB\nGraphics: ${s.gpus.map(g => `${g.name}, ${mem(g.total)} GB`).join("; ") || "no reading"}` : "", ...out.map(([k, name, text]) => `[${word[k]}] ${name}: ${text}`)].filter(Boolean).join("\n");
    }; run();
  },
  help(body) {
    head(body, "Support", "Fixes for common problems."); body.append(row("Something doesn't work", "The health check looks at every part.", btn("Run health check", "primary", go("check"))));
    if (toolStatus.packaged) { const r = row("Setup guide", "Go through setup again to add voice typing, pictures, models or accounts. Your chats and settings stay.", btn("Open", "", async (e) => { const b = e.target; b.disabled = true; try { await openGuide(); } catch (x) { b.disabled = false; failed(body, x); } })); body.append(r); }
    body.append(row("Keyboard shortcuts", null, btn("Show", "", go("general")))); body.append(el("h5", null, "Common questions"));
    for (const [q, a] of [["Answers are slow", "Bigger models are slower. In Performance, move the slider to Quick, and close other heavy programs. The first answer after a break takes longer because the model has to load."], ["It says a model couldn't be loaded", "There may not be enough free memory, or the file is damaged. Free some memory, try a smaller model, or remove and install that model again."], ["Web search finds nothing", "DuckDuckGo sometimes refuses many searches in a row. Set up private web search in Settings, Add-ons; it asks several search engines instead."], ["Gmail refuses the password", "Use a 16-letter app password from your Google account, not your normal password. It needs 2-Step Verification. Work and school accounts may not allow it."], ["Moving to another computer", "Close the app and copy its folder to the same place there. The folder is shown in Storage."]]) body.append(fold(q, el("p", null, a)));
  },
};

})();
