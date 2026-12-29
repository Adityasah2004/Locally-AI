const $ = (id) => document.getElementById(id), page = $("page"), next = $("next"), back = $("back"), skip = $("skip"), note = $("note");
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null)); return n; };
const gb = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? Math.round(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
const ask = (r, d) => app.ask("/planner/" + r, d || {});
const button = (text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = async () => { say(); b.disabled = true; try { await fn(b); } catch (e) { say(e.message); } finally { b.disabled = false; } }; return b; };
const say = (t = "", ok) => { note.textContent = t; note.className = ok ? "ok" : ""; };
const head = (title, lead) => { const h = el("h1", "", title); h.tabIndex = -1; $("intro").replaceChildren(h, el("p", "", lead)); };
let info, step = 0, busy = false, onNext = null, turn = 0, onProgress = () => {};
const chosen = { found: null, models: null, topics: null, plan: null, daily: null, parts: null };

const STEPS = [
  ["Welcome", welcome], ["What gets installed", install], ["Your computer", computer], ["Choose models", models], ["News", news], ["Mail and calendar", connect], ["Terms", terms]];

async function go(n, keep) {
  step = n; const mine = ++turn; say(); busy = false; onNext = null; onProgress = () => {};
  $("steps").replaceChildren(...STEPS.map(([name], i) => { const li = el("li", i === n ? "now" : i < n ? "done" : "", el("span", "", name)); if (i === n) li.setAttribute("aria-current", "step"); return li; })); $("count").textContent = `Step ${n + 1} of ${STEPS.length}: ${STEPS[n][0]}`;
  back.hidden = n === 0; back.disabled = next.disabled = false; skip.hidden = true; skip.onclick = () => go(step + 1); next.textContent = "Continue"; page.replaceChildren(); $("intro").replaceChildren(); page.scrollTop = 0;
  if (n > 1 && !keep) ask("setup/state", { step: n }).catch(() => {});
  try { await STEPS[n][1](() => mine === turn); } catch (e) { if (mine === turn) { say(e.message); page.append(button("Try again", "", () => go(n))); } }
  if (mine === turn) $("intro").querySelector("h1")?.focus({ preventScroll: true });
}
next.onclick = async () => { if (busy) return; busy = true; next.disabled = true; say(); const mine = turn; try { if (!onNext || await onNext() !== false) { if (mine === turn && step + 1 < STEPS.length) await go(step + 1); } } catch (e) { say(e.message); } finally { if (mine === turn) { busy = false; next.disabled = false; } } };
back.onclick = () => go(Math.max(0, step - 1)); 
const working = (text) => { const p = el("p", "soft", text); p.setAttribute("role", "status"); page.append(p); return p; };

function welcome() {
  head("Your own AI, on your own computer", "Chat, notes, mail and more, run by AI models that live on this computer. Your chats aren't sent to an AI company.");
  page.append(el("div", "plan", ...[["Install the engine", "You see every file and its size first. Nothing is downloaded until you say yes."], ["Pick your AI models", "We look at your computer and suggest ones that run well on it."], ["Make it yours", "News topics, mail and other apps. You can skip these and do them later."]].map(([a, b]) => el("div", "", el("b", "", a), el("p", "", b)))));
  page.append(el("p", "small", "You can close this window at any time. Setup continues where you stopped."));
}

/* Where models are saved. Asked wherever something big can be downloaded. */
function folderRow(dir, usual, free, again) {
  const to = async (d) => { await app.folder(d); await again(); };
  const row = el("div", "item two place", el("div", "", el("b", "", tilde(dir)), el("p", "small", `${usual ? "The usual folder" : "Your folder"}, ${gb(free)} free`)), el("div", "row", usual ? null : button("Use the usual folder", "", () => to("")), button("Choose a folder", "", async () => { const { path } = await app.pickFolder(); if (path) await to(path); })));
  return el("section", "", el("h2", "", "Where to save models"), el("div", "list", row), el("p", "small", "Models are big files. Pick any folder or drive. If it already has models in it, they're found and used, not downloaded again."));
}
const tilde = (p) => p.replace(/^\/home\/[^/]+(?=\/|$)/, "~");

async function install(still) {
  info = await app.info(); if (!still()) return;
  const pick = chosen.parts ||= new Set(info.parts.filter(p => p.on && !p.unsupported).map(p => p.id));
  head("What gets installed", "The programs go in one folder of their own, need no password, and don't change your system. You choose where the big model files go.");
  const box = el("div", "list"), sum = el("div", "sum"), files = el("tbody"), rows = {};
  const count = () => {
    const todo = info.parts.filter(p => pick.has(p.id) && !p.installed), files_ = todo.flatMap(p => p.files), old = files_.filter(f => f.found).reduce((a, f) => a + f.size, 0), d = files_.reduce((a, f) => a + (f.found ? 0 : f.size), 0), u = todo.reduce((a, p) => a + p.disk, 0) - old, big = files_.reduce((a, f) => a + (f.model && !f.found ? f.size : 0), 0);
    sum.replaceChildren(el("span", "", todo.length ? `Download ${gb(d)}, uses ${gb(u)} on disk` + (old ? `. ${gb(old)} is already here and is used again` : "") : "Everything here is installed"), el("span", "soft", `${gb(info.free)} free`));
    files.replaceChildren(...info.parts.filter(p => pick.has(p.id)).flatMap(p => p.files.map((f, i) => el("tr", i ? "" : "first", el("td", "", i ? null : el("div", "part", p.name), el("b", "", f.why), el("div", "small", f.name), el("div", "small", f.found ? `Already on this computer: ${f.found}` : `From ${f.url}`)), el("td", "small", f.to), el("td", "", f.found ? "No download" : gb(f.disk))))));
    next.textContent = todo.length ? "Yes, install" : "Continue";
    if (todo.length && (info.oneDisk ? u + info.keepFree > info.free : u - big + info.keepFree > info.free || (big && big + info.keepFree > info.modelsFree))) { say("There isn't enough free space for this selection."); next.disabled = true; } else { say(); next.disabled = false; }
    return todo;
  };
  for (const p of info.parts) {
    const c = el("input"); c.type = "checkbox"; c.checked = pick.has(p.id) || p.installed; c.disabled = p.needed || p.installed || !!p.unsupported;
    c.onchange = () => { c.checked ? pick.add(p.id) : pick.delete(p.id); count(); };
    const size = el("span", "size", p.installed ? "Installed" : gb(p.disk));
    rows[p.id] = { c, size }; box.append(el("label", "item" + (p.unsupported ? " off" : ""), c, el("div", "", el("b", "", p.name), el("span", "tag", p.needed ? "Needed" : "Optional"), el("p", "", p.unsupported || p.about), el("p", "small", `${p.licence} licence, from ${p.from}`)), size));
  }
  const table = el("table", "", el("thead", "", el("tr", "", el("th", "", "File"), el("th", "", "Goes to"), el("th", "", "Size"))), files);
  page.append(folderRow(info.models, info.usual, info.modelsFree, () => go(1)), el("h2", "", "Programs and extras"), box, el("details", "", el("summary", "", "Show every file, what it's for and where it goes"), table), sum);
  count();
  onNext = async () => {
    const todo = count(); if (!todo.length) return true;
    const bar = el("i"), line = el("p", "soft", "Starting…"); line.setAttribute("role", "status");
    const stop = button("Stop", "", () => app.stop()); const prog = el("div", "prog", el("div", "bar", bar), line, stop);
    page.prepend(prog); page.querySelectorAll("section button").forEach(b => b.disabled = true); back.disabled = true; page.scrollTop = 0; Object.values(rows).forEach(r => r.c.disabled = true); next.textContent = "Installing…";
    onProgress = (p) => {
      bar.style.transform = `scaleX(${p.total ? p.got / p.total : 0})`;
      const left = p.rate ? (p.total - p.got) / p.rate : 0, name = info.parts.find(x => x.id === p.part).name;
      line.textContent = `${p.stage} ${name}: ${gb(p.got)} of ${gb(p.total)}` + (left > 5 && p.stage === "Downloading" ? `, about ${left > 90 ? Math.round(left / 60) + " minutes" : Math.round(left) + " seconds"} left` : "");
      rows[p.part].size.textContent = p.finished ? "Installed" : p.stage;
    };
    try { const r = await app.install([...pick]); if (r.stopped) { await go(1); say("Stopped. What was downloaded is kept, so it continues from there.", true); return false; } return true; }
    catch (e) { const m = e.message; await go(1); say(m); return false; }
  };
}

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const usable = (files) => files.filter(f => f.supported && f.app !== "Downloads");
const listed = (names) => names.length > 4 ? names.slice(0, 3).join(", ") + ` and ${names.length - 3} more` : names.join(", ");
/* One of several choices, with a round button. */
function choice(group, id, title, right, on, change, ...text) {
  const c = el("input"); c.type = "radio"; c.name = group; c.value = id; c.checked = on; c.onchange = () => change(id);
  return el("label", "item", c, el("div", "", el("b", "", title), ...text), el("span", "size", right));
}

async function computer(still) {
  head("Your computer", "What it has, and the AI models we suggest for it."); const w = working("Looking at your hardware and for models you already have…");
  const { computer: c } = await ask("setup/computer"), [o, { files }] = await Promise.all([ask("setup/offer"), ask("setup/found")]); if (!still()) return; w.remove();
  const dl = el("dl"), put = (a, b) => dl.append(el("div", "", el("dt", "", a), el("dd", "", b))), g = (n) => Math.round(n / 2 ** 30) + " GB", m = c.max_model / 1e9;
  put("Processor", c.cpu || "Unknown"); put("Memory", g(c.ram * 1.04)); put("Graphics card", c.gpu ? `${c.gpu}, ${g(c.vram)}` : c.shared_gpu ? `${c.shared_gpu} (shares the main memory)` : "None found"); put("Free space", gb(c.disk_free));
  page.append(dl, el("p", "lead", m < 1 ? "This computer has very little memory for AI. Only the smallest models have a chance." : `Models up to about ${Math.floor(m)} GB fit in memory. ` + (c.gpu ? "The graphics card makes small ones quick. Bigger ones use the main memory too and are slower." : "Without a separate graphics card, answers come from the processor. Small models are fine; big ones are slow.")));
  const set = o.models.filter(x => o.bundle.includes(x.id) && !x.installed), size = set.filter(x => !x.found).reduce((a, x) => a + x.size, 0), here = usable(files), already = o.models.filter(x => x.installed).length;
  const fits = size + o.keep_free <= o.free;
  let plan = chosen.plan || (set.length && fits ? "suggested" : here.length || already ? "mine" : "choose"); if (plan === "mine" && !here.length && !already) plan = "choose"; if (plan === "suggested" && !set.length) plan = "choose";
  const change = (id) => { chosen.plan = plan = id; next.textContent = id === "suggested" && size ? "Download and continue" : "Continue"; };
  const box = el("div", "list"); box.setAttribute("role", "radiogroup"); box.setAttribute("aria-label", "Which models to use");
  if (set.length) { const table = el("ul", "picks", ...set.map(x => el("li", "", el("b", "", x.name), el("span", "tag " + x.grade, x.grade + " here"), el("span", "soft", x.found ? "already here" : gb(x.size)), el("p", "small", x.about)))); box.append(choice("plan", "suggested", "Our suggestion for this computer", size ? gb(size) + " to download" : "No download", plan === "suggested", change, table)); }
  if (here.length || already) box.append(choice("plan", "mine", "Only use models I already have", "No download", plan === "mine", change, el("p", "", here.length ? `Found ${plural(here.length, "model")}: ${listed(here.map(f => f.title || f.name))}.` : `${plural(already, "model")} already in your list.`), here.length ? el("p", "small", "They're used where they are. Nothing is moved, changed or deleted.") : null));
  box.append(choice("plan", "choose", "Let me choose", "", plan === "choose", change, el("p", "", "See every model with its size and speed, and pick files from your own folders.")));
  page.append(el("h2", "", "Models for this computer"), box, el("p", "small", "Speeds are estimates. You can add or remove models at any time in the app."), folderRow(o.dir, o.usual, o.free, () => { chosen.plan = plan; return go(2); }));
  if (!fits && set.length) say(`Our suggestion needs ${gb(size)}, which is too much for the free space.`);
  change(plan); chosen.plan = null; skip.hidden = false; skip.onclick = () => go(4);
  onNext = async () => {
    chosen.plan = plan; if (plan === "choose") return true;
    if (plan === "suggested" && !fits) { say(`There isn't enough free space for this. Choose another option.`); return false; }
    if (plan === "suggested") { const r = await ask("setup/get", { ids: set.map(x => x.id) }); watch(); if (r.problems.length) { say(r.problems.map(p => `${p.name}: ${p.why}`).join(". ")); return false; } }
    else if (here.length) { await ask("setup/use", { paths: here.map(f => f.path) }); watch(); }
    await go(4); return false;
  };
}

async function models(still) {
  head("Choose your models", "Tick the ones you want. Each is good at something different, and only one runs at a time."); const w = working("Working out what fits…");
  const [o, { files }] = await Promise.all([ask("setup/offer"), ask("setup/found")]); if (!still()) return; w.remove(); skip.hidden = false;
  const own = chosen.found ||= new Set(usable(files).slice(0, 8).map(f => f.path));
  const pick = chosen.models ||= new Set(o.bundle.filter(id => !o.models.find(m => m.id === id).installed)), boxes = {}, mine = [], sum = el("div", "sum");
  const count = () => {
    const t = o.models.filter(m => pick.has(m.id)), size = t.reduce((a, m) => a + (m.found ? 0 : m.size), 0), over = size + o.keep_free > o.free && size > 0, n = files.filter(f => own.has(f.path)).length;
    sum.replaceChildren(el("span", "", [n ? `${n} from this computer` : "", t.length ? `${plural(t.length, "model")} to get, ${gb(size)}` : ""].filter(Boolean).join(", ") || "Nothing chosen"), el("span", "soft", `${gb(o.free)} free`));
    next.disabled = over; say(over ? `That's too much for the free space (${gb(o.keep_free)} is kept free).` : ""); next.textContent = size ? "Download and continue" : "Continue"; };
  const set = (ids) => { pick.clear(); ids.forEach(i => pick.add(i)); Object.entries(boxes).forEach(([i, c]) => c.checked = pick.has(i)); count(); };
  const add = button("Add a folder", "", async () => { const { path } = await app.pickFolder(); if (!path) return; await ask("models/config_save", { add_dir: path }); chosen.found = null; await go(3); });
  page.append(el("div", "row spread", el("h2", "", "Already on this computer"), add));
  if (files.length) page.append(el("div", "list", ...files.map(f => {
    const c = el("input"); c.type = "checkbox"; c.checked = own.has(f.path) && f.supported; c.disabled = !f.supported; c.onchange = () => { c.checked ? own.add(f.path) : own.delete(f.path); count(); }; mine.push(c);
    return el("label", "item" + (f.supported ? "" : " off"), c, el("div", "", el("b", "", f.name), el("span", "tag", f.supported ? f.app : "Can't be used here"), el("p", "small", f.path)), el("span", "size", gb(f.size)));
  })));
  else page.append(el("p", "soft", "None found in the folders of Ollama, LM Studio, Jan, GPT4All, Hugging Face or in Downloads. If you keep them somewhere else, add that folder."));
  page.append(el("div", "row spread", el("h2", "", "Get new ones"), el("div", "row", button("Our suggestion", "", () => set(o.bundle.filter(i => !boxes[i].disabled))), button("None", "", () => set([])))));
  for (const use of [...new Set(o.models.map(m => m.use))]) page.append(el("h3", "", use), el("div", "list", ...o.models.filter(m => m.use === use).map(m => {
    const c = boxes[m.id] = el("input"); c.type = "checkbox"; c.disabled = !m.fits || m.installed; c.checked = pick.has(m.id); c.onchange = () => { c.checked ? pick.add(m.id) : pick.delete(m.id); count(); };
    return el("label", "item" + (c.disabled ? " off" : ""), c, el("div", "", el("b", "", m.name), el("span", "tag " + (m.fits ? m.grade : "bad"), m.installed ? "In your list" : m.fits ? m.grade + " here" : "Too big for this computer"), o.bundle.includes(m.id) ? el("span", "tag ok", "Suggested") : null, el("p", "", m.about), el("p", "small", m.found ? `Already on this computer: ${m.found}` : `${m.licence}, from ${m.by} on Hugging Face`)), el("span", "size", m.found ? "No download" : gb(m.size)));
  })));
  page.append(folderRow(o.dir, o.usual, o.free, () => { chosen.found = null; return go(3); }));
  page.append(sum); count();
  onNext = async () => {
    const ids = [...pick], taken = o.models.filter(m => pick.has(m.id) && m.found).map(m => m.found), paths = files.filter(f => own.has(f.path) && !taken.includes(f.path)).map(f => f.path);
    if (paths.length) await ask("setup/use", { paths }); chosen.found = new Set();
    if (ids.length) { const r = await ask("setup/get", { ids }); chosen.models = new Set(); if (r.problems.length) { watch(); await go(3); say(r.problems.map(p => `${p.name}: ${p.why}`).join(". ")); return false; } }
    if (paths.length || ids.length) watch();
  };
}

const PACKS = [["AI and tools", "New models, agents and developer tools", ["AI agents", "Local LLMs", "Open-weight models", "AI coding assistants", "Developer tools"]],
  ["Business", "Startups, funding and online selling", ["Startups", "Startup funding", "SaaS", "E-commerce", "Product launches"]],
  ["Current affairs, India", "Policy, economy and exams", ["UPSC current affairs", "India economy", "Government schemes India", "Indian law", "World news"]],
  ["Science and world", "Space, climate, health and world news", ["Space", "Climate", "Health research", "Physics", "World news"]]];
async function news(still) {
  head("What do you want to follow?", "Overview, the app's front page, collects news on these topics. Your own model picks what matters and sums it up."); skip.hidden = false;
  const [c, now] = await Promise.all([ask("radar/catalogue"), ask("radar/get")]); if (!still()) return;
  const known = new Set(Object.values(c.topics).flat()), max = c.max_topics, on = chosen.topics ||= new Set(now.last?.at ? now.config.topics : []), t = el("p", "small"), chips = [], packs = [], ownBox = el("div", "chips");
  t.setAttribute("role", "status");
  const paint = () => { chips.forEach(([x, b]) => b.setAttribute("aria-pressed", on.has(x))); packs.forEach(([l, b]) => b.setAttribute("aria-pressed", l.every(x => on.has(x)))); ownBox.replaceChildren(...[...on].map(x => { const b = chip(x); b.setAttribute("aria-pressed", true); return b; })); t.textContent = `${on.size} chosen, up to ${max}`; };
  const flip = (x) => { if (on.has(x)) on.delete(x); else if (on.size >= max) return say(`Up to ${max} topics. Remove one first.`); else on.add(x); say(); paint(); };
  const chip = (x) => { const b = el("button", "", x); b.type = "button"; b.onclick = () => flip(x); return b; };
  page.append(el("h2", "", "Start with a set"), el("div", "packs", ...PACKS.map(([name, about, all]) => {
    const l = all.filter(x => known.has(x)), b = el("button", "pack", el("b", "", name), el("span", "", about)); b.type = "button"; packs.push([l, b]);
    b.onclick = () => { if (l.every(x => on.has(x))) l.forEach(x => on.delete(x)); else { if (new Set([...on, ...l]).size > max) return say(`Up to ${max} topics. Remove some first.`); l.forEach(x => on.add(x)); } say(); paint(); }; return b; })));
  const own = el("input"); own.type = "text"; own.maxLength = 60; own.placeholder = "For example, a sport, a company or your city"; own.setAttribute("aria-label", "Your own topic");
  const addOwn = () => { const v = own.value.trim().replace(/\s+/g, " "), same = [...known, ...on].find(x => x.toLowerCase() === v.toLowerCase()) || v; if (!v) return; if (!on.has(same)) flip(same); if (on.has(same)) own.value = ""; };
  own.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addOwn(); } };
  page.append(el("h2", "", "Add your own topic"), el("div", "row line", own, button("Add", "", addOwn)), ownBox, t);
  page.append(el("details", "", el("summary", "", "Show all topics"), ...Object.entries(c.topics).flatMap(([g, list]) => [el("h3", "", g), el("div", "chips", ...list.map(x => { const b = chip(x); chips.push([x, b]); return b; }))])));
  const daily = el("input"), at = el("input"); daily.type = "checkbox"; at.type = "time"; at.setAttribute("aria-label", "Time"); chosen.daily ??= now.config.auto || ""; daily.checked = !!chosen.daily; at.value = chosen.daily || "08:00"; at.disabled = !daily.checked;
  daily.onchange = at.onchange = () => { at.disabled = !daily.checked; chosen.daily = daily.checked ? at.value : ""; };
  page.append(el("h2", "", "When to update"), el("div", "row", el("label", "tick", daily, el("span", "", "Every day at")), at), el("p", "small", "Only while the app is open. You can also update it yourself at any time. Your topics are sent to the news and search sites to find stories."));
  paint(); onNext = async () => { if (own.value.trim()) addOwn(); await ask("radar/save", { topics: [...on], auto: daily.checked ? at.value : "" }); };
}

const field = (label, type, holder) => { const i = el("input"); i.type = type; i.autocomplete = "off"; i.placeholder = holder || ""; return [i, el("label", "", label, i)]; };
async function connect(still) {
  head("Connect your mail and calendar", "The assistant can then sort and search your mail, draft replies and see your day. It asks before it sends anything."); skip.hidden = false;
  const c = await app.ask("/connectors"); if (!still()) return;
  const have = [...c.mail.map(a => [a.address, a.id === "gmail" ? "Gmail" : a.name]), ...c.caldav.map(a => [a.name, a.user])];
  if (have.length) page.append(el("h2", "", "Connected"), el("div", "list", ...have.map(([a, b]) => el("div", "item two", el("div", "", el("b", "", a), el("p", "small", b)), el("span", "tag ok", "Connected")))));
  const forms = {}, box = el("div", "tabs"), area = el("div", "area"); let openForm = null, dirty = () => false;
  const show = (id) => { say(); openForm = id; [...box.children].forEach(b => b.setAttribute("aria-pressed", b.dataset.id === id)); const f = forms[id](); dirty = f.dirty || (() => false); area.replaceChildren(...f.body); area.querySelector("input,button")?.focus({ preventScroll: true }); };
  const again = async (text) => { const mine = turn; await go(5); if (turn === mine + 1) say(text, true); };
  forms.gmail = () => {
    const [a, la] = field("Gmail address", "email", "you@gmail.com"), [p, lp] = field("App password (16 letters)", "password"), body = [];
    const go_ = button("Connect Gmail", "go", async () => { const pw = p.value.replace(/\s/g, ""); if (!/@/.test(a.value)) { a.focus(); return say("Enter your Gmail address."); } if (pw.length !== 16) { p.focus(); return say("Google's app password has 16 letters. Your normal password won't work here."); } await app.ask("/connectors/gmail", { address: a.value.trim(), app_password: pw }); await again(`${a.value.trim()} is connected.`); });
    p.onkeydown = (e) => { if (e.key === "Enter") go_.click(); };
    body.push(el("ol", "do", el("li", "", el("b", "", "Make an app password at Google"), el("p", "", "Google opens in your browser. Name it Locally AI. If the page says it isn't available, turn on 2-Step Verification first."), el("div", "row", button("Open Google's page", "", () => app.open("https://myaccount.google.com/apppasswords")), button("Turn on 2-Step Verification", "link", () => app.open("https://myaccount.google.com/signinoptions/twosv")))),
      el("li", "", el("b", "", "Paste it here"), el("div", "form", la, lp, el("div", "row", go_)))), el("p", "small", "It's saved on this computer only. Delete it at Google at any time to cut access."));
    return { body, dirty: () => p.value };
  };
  forms.mail = () => {
    const [a, la] = field("Mail address", "email", "you@example.com"), [p, lp] = field("Password or app password", "password"), hint = el("p", "small", "Outlook.com can't be connected: Microsoft no longer allows this kind of sign-in."), more = el("details", "", el("summary", "", "Server settings")), inputs = {}; let g = null, asked = "";
    const grid = el("div", "form servers"); more.append(grid); more.hidden = true;
    for (const [k, l] of [["user", "User name"], ["imap_host", "Incoming server (IMAP)"], ["imap_port", "Port"], ["smtp_host", "Outgoing server (SMTP)"], ["smtp_port", "Port"]]) { const [i, li] = field(l, "text"); inputs[k] = i; grid.append(li); }
    const look = async () => { const v = a.value.trim(); if (!/.@.+\../.test(v) || asked === v) return; g = await app.ask("/connectors/mail/guess", { address: v }); asked = v; if (g.gmail) { show("gmail"); return; } for (const k in inputs) inputs[k].value = g[k] ?? ""; more.hidden = false; hint.textContent = g.hint || "Many providers want an app password from their security settings."; };
    a.onblur = () => look().catch(e => say(e.message));
    const go_ = button("Connect", "go", async () => { await look(); if (openForm !== "mail") return; if (!g || !p.value) return say("Fill in the address and the password."); await app.ask("/connectors/mail", { ...g, ...Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])), address: a.value.trim(), password: p.value }); await again(`${a.value.trim()} is connected.`); });
    p.onkeydown = (e) => { if (e.key === "Enter") go_.click(); };
    return { body: [el("p", "soft", "Yahoo, iCloud, Zoho, Fastmail, your company or your own domain."), el("div", "form", la, lp, hint, more, el("div", "row", go_))], dirty: () => p.value };
  };
  forms.cal = () => {
    const [n, ln] = field("Name", "text", "For example, Work"), [u, lu] = field("Private calendar link", "password", "https://…/basic.ics");
    const go_ = button("Add calendar", "go", async () => { if (!u.value.trim()) return say("Paste the calendar's private link."); await ask("cals/add", { name: n.value.trim(), url: u.value.trim() }); u.value = n.value = ""; say("The calendar was added.", true); });
    return { body: [el("p", "soft", "A private link shows the calendar's events next to your own, read-only. In Google Calendar it's in the calendar's settings, under “Secret address in iCal format”."), el("div", "form", ln, lu, el("div", "row", go_, button("Open Google Calendar's settings", "link", () => app.open("https://calendar.google.com/calendar/r/settings")))), el("p", "small", "To add and change events too, connect iCloud, Nextcloud or another CalDAV calendar in the app, under Settings, Connectors.")], dirty: () => u.value };
  };
  for (const [id, a, b] of [["gmail", "Gmail", "With an app password"], ["mail", "Other mail", "Yahoo, iCloud, Zoho, your own domain"], ["cal", "Calendar", "Show events from a private link"]]) { const x = el("button", "pack", el("b", "", a), el("span", "", b)); x.type = "button"; x.dataset.id = id; x.setAttribute("aria-pressed", false); x.onclick = () => show(id); box.append(x); }
  page.append(el("h2", "", have.length ? "Add another" : "What do you want to connect?"), box, area, el("p", "small", "Notion, GitHub, your files and many other apps can be added later, under Apps and skills."));
  if (!c.mail.length) show("gmail"); onNext = async () => { if (dirty()) { say("You've typed a password but haven't connected yet. Connect first, or skip this step."); return false; } };
}

const block = (list) => list.flatMap(([a, b]) => [el("h3", "", a), el("p", "", b)]);
function terms() {
  const L = info.legal, again = info.state.done; head(again ? "The terms have changed" : "Before you start", again ? "Please read them again. Everything you've set up stays as it is." : "Four things to know, then the full text.");
  const c = el("input"); c.type = "checkbox"; c.onchange = () => next.disabled = !c.checked;
  const online = el("table", "", el("thead", "", el("tr", "", el("th", "", "When you use"), el("th", "", "It contacts"), el("th", "", "And sends"))), el("tbody", "", ...L.online.map(r => el("tr", "", ...r.map(x => el("td", "", x))))));
  const doc = (title, ...kids) => el("details", "doc", el("summary", "", title), el("div", "terms", ...kids));
  page.append(el("div", "four", ...L.short.map(([a, b]) => el("div", "", el("b", "", a), el("p", "", b)))),
    doc("Terms of use", ...block(L.terms)), doc("Privacy notice", ...block(L.privacy)), doc("What goes online, and when", online), el("p", "small", `Version ${L.version}, ${L.date}. You can read this again in Settings, under Privacy and About.`),
    el("label", "agree", c, el("span", "", "I've read the terms of use and the privacy notice, and I agree to the terms.")));
  next.textContent = "Open Locally AI"; next.disabled = true;
  onNext = async () => { if (!c.checked) return false; await ask("setup/state", { terms: L.version }); await app.finish(); return false; };
}

let timer; async function watch() {
  clearTimeout(timer);
  try {
    const { jobs } = await ask("models/jobs"), live = jobs.filter(j => ["queued", "downloading", "checking", "testing"].includes(j.status)), bad = jobs.filter(j => j.status === "failed"), j = live.find(x => x.status !== "queued") || live[0];
    $("bg").textContent = (j ? `${j.name.split(" · ").pop()}: ${j.status === "downloading" ? Math.floor(j.got / j.size * 100) + "%" : j.stage.toLowerCase()}. ${live.length > 1 ? live.length - 1 + " more waiting. " : ""}You can carry on.` : jobs.length && !bad.length ? "Your models are ready." : "") + (bad.length ? ` ${bad.length} couldn't be added; see Settings, Models.` : "");
    if (live.length) timer = setTimeout(watch, 1500);
  } catch { timer = setTimeout(watch, 5000); }
}
app.onProgress(p => onProgress(p));
addEventListener("pointermove", e => { const r = $("pal").getBoundingClientRect(), x = e.clientX - r.x - r.width / 2, y = e.clientY - r.y - r.height / 2, d = Math.hypot(x, y) || 1, k = Math.min(9, d / 30); $("eyes").setAttribute("transform", `translate(${x / d * k} ${y / d * k})`); });
(async () => { try { info = await app.info(); } catch (e) { say(e.message); } const s = !info?.ready ? 0 : info.state.done ? STEPS.length - 1 : Math.min(STEPS.length - 1, info.state.step); await go(s, true); if (info?.ready) watch(); })();
