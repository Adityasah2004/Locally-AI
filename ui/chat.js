/* The chat screen's title bar, model menu, starters and memory meter. Loaded after slash.js; uses index.html's helpers. */
const icon = (p) => `<svg class="i" viewBox="0 0 24 24">${p}</svg>`, TICK = '<svg class="i check" viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>';
const item = (html, fn, cls = "") => { const b = el("button", "menu-item " + cls); b.type = "button"; b.innerHTML = html; b.onclick = fn; return b; };

/* ----- model menu ----- */
const GOOD_FOR = { Fast: "Quick everyday questions", Chat: "Longer, detailed answers", Think: "Hard problems, step by step", Code: "Writing and fixing code", Reason: "Maths and logic", Vision: "Looks at images", Translate: "Indian languages" };
const goodFor = (id) => GOOD_FOR[groupOf(id)] || "", pickModel = (id) => { selectModel(id); syncChat(); closeMenus(); $("input").focus(); };
const flyout = el("div", "menu"); flyout.id = "moreModels"; document.body.appendChild(flyout);
function buildModelMenu() {
  const menu = $("modelMenu"); menu.replaceChildren(); flyout.classList.remove("open");
  const row = (id, name, desc) => { const b = item(`<span><span class="nm"></span><span class="desc"></span></span>${TICK}`, () => pickModel(id), prefs.model === id ? "sel" : ""); b.querySelector(".nm").textContent = name; b.querySelector(".desc").textContent = desc; b.onpointerenter = () => flyHide(); menu.append(b); };
  row(AUTO, "Auto", "Picks the right model for each message"); if (prefs.model !== AUTO && models.some(m => m.id === prefs.model)) row(prefs.model, shortName(prefs.model), goodFor(prefs.model));
  menu.append(el("div", "menu-sep")); const cf = item('<span><span class="nm">Check facts</span><span class="desc">Searches the web for factual questions, then checks the answer</span></span><span class="switch"></span>', () => { const v = !factsOn(); SS("lai.facts", v); cf.classList.toggle("sel", v); cf.setAttribute("aria-checked", String(v)); }, factsOn() ? "sel" : ""); cf.setAttribute("role", "switch"); cf.setAttribute("aria-checked", String(factsOn())); cf.onpointerenter = () => flyHide(); menu.append(cf);
  const th = item('<span><span class="nm">Show thinking</span><span class="desc">See how the model reached its answer</span></span><span class="switch"></span>', () => { prefs.showThink = !prefs.showThink; th.classList.toggle("sel", prefs.showThink); th.setAttribute("aria-checked", String(prefs.showThink)); renderThread(); }, prefs.showThink ? "sel" : ""); th.setAttribute("role", "switch"); th.setAttribute("aria-checked", String(prefs.showThink)); th.onpointerenter = () => flyHide(); menu.append(th);
  menu.append(el("div", "menu-sep")); const more = item(`<span class="nm">More models</span><svg class="i go" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>`, () => flyShow(more)); more.id = "moreBtn"; more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false"); more.onpointerenter = (e) => { if (e.pointerType === "mouse") flyShow(more); }; menu.append(more);
  menu.append(el("div", "foot", "Models run on this computer. Web searches go online."));
}
function flyHide() { flyout.classList.remove("open"); const m = $("moreBtn"); if (m) m.setAttribute("aria-expanded", "false"); }
function flyShow(btn) {
  if (flyout.classList.contains("open")) return; flyout.replaceChildren();
  for (const m of models) { const b = item(`<span class="nm"></span><small></small>${m.status === "loaded" ? '<span class="ready">Ready</span>' : ""}${m.id === prefs.model ? TICK : ""}`, () => pickModel(m.id), m.id === prefs.model ? "sel" : ""); b.querySelector(".nm").textContent = shortName(m.id); b.querySelector("small").textContent = goodFor(m.id); flyout.append(b); }
  if (!models.length) flyout.append(el("div", "menu-more", "No models yet. Add one on the Models page"));
  flyout.classList.add("open"); btn.setAttribute("aria-expanded", "true"); const r = $("modelMenu").getBoundingClientRect(), w = Math.min(400, innerWidth - 16); flyout.style.width = w + "px"; flyout.style.maxHeight = innerHeight - 24 + "px";
  const right = r.right + 6 + w <= innerWidth - 8; flyout.style.left = (right ? r.right + 6 : Math.max(8, Math.min(r.left, innerWidth - w - 8))) + "px"; flyout.style.top = Math.max(12, (right ? r.bottom : r.bottom - 88) - flyout.offsetHeight) + "px";
}
/* Arrow keys in these menus. Right opens the list of models, Left goes back. */
document.addEventListener("keydown", (e) => {
  const m = e.target.closest && e.target.closest("#modelMenu, #moreModels, #chatMenu"); if (!m) return; const l = [...m.querySelectorAll("button")], n = l.indexOf(e.target);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") l[(n + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length].focus(); else if (e.key === "ArrowRight" && e.target.id === "moreBtn") { flyShow(e.target); flyout.querySelector("button").focus(); } else if (e.key === "ArrowLeft" && m === flyout) { flyHide(); $("moreBtn").focus(); } else if (e.key === "Escape") { (m.id === "chatMenu" ? $("chatMore") : $("modelChip")).focus(); return; } else return; e.preventDefault();
});
$("modelChip").addEventListener("click", (e) => { if (!e.detail && $("modelMenu").classList.contains("open")) $("modelMenu").querySelector("button").focus(); });

/* ----- title bar ----- */
const chatMenu = el("div", "menu"); chatMenu.id = "chatMenu"; document.body.appendChild(chatMenu);
function buildChatMenu() {
  const c = current, add = (p, t, fn, cls) => chatMenu.append(item(`${icon(p)}<span>${t}</span>`, () => { closeMenus(); fn(); }, cls)); chatMenu.replaceChildren();
  add('<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', "Rename", renameChat); add('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6"/>', c.pinned ? "Unpin" : "Pin", () => { if (c.pinned) delete c.pinned; else c.pinned = true; save(); });
  add('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', "Copy chat", async () => { await navigator.clipboard.writeText(c.messages.filter(m => m.content).map(m => `${m.role === "user" ? "You" : "Assistant"}:\n${m.content}`).join("\n\n")); if (window.wsToast) wsToast("Chat copied."); });
  chatMenu.append(el("div", "menu-sep")); add('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', "Delete", () => deleteChat(c.id), "danger");
}
function renameChat() {
  const t = $("chatTitle"), i = el("input"), c = current; i.id = "chatRename"; i.value = c.title; i.maxLength = 80; i.setAttribute("aria-label", "Chat name"); t.hidden = true; t.before(i); i.focus(); i.select(); let done = false;
  const end = (keep) => { if (done) return; done = true; const v = i.value.trim(); i.remove(); t.hidden = false; if (keep && v && v !== c.title) { c.title = v; save(); } }; i.onblur = () => end(true); i.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(e.key === "Enter"); $("input").focus(); } };
}
$("chatTitle").onclick = renameChat; $("chatMore").onclick = (e) => { toggle(chatMenu, buildChatMenu, $("chatMore")); if (!e.detail && chatMenu.classList.contains("open")) chatMenu.querySelector("button").focus(); };

/* ----- how full the model's memory is ----- */
function syncChat() {
  const c = current, has = !!(c && c.messages.length); $("chatTitle").textContent = c ? c.title : ""; $("room").hidden = !has; if (!has) return;
  const last = [...c.messages].reverse().find(m => m.role === "assistant" && m.model && !m.gen), id = prefs.model === AUTO ? (last ? last.model : "") : prefs.model, sum = c.summary, tools = modelSupportsTools(id) && (enabledTools().length || Object.keys(mcpTools()).length);
  // instructions and tools always take the same space, so the meter counts only this chat, out of what's left for it
  const fixed = estTokens(systemPrompt(!!tools, null, "")) + (tools ? estTokens(JSON.stringify(toolSchemas())) : 0), used = (sum && sum.text ? estTokens(sum.text) : 0) + msgsTokens(historyFor(sum ? c.messages.slice(sum.upto) : c.messages)), f = Math.min(1, used / Math.max(1000, ctxOf(id) - fixed));
  $("room").style.setProperty("--full", f.toFixed(3)); $("roomText").textContent = `Memory ${Math.round(f * 100)}%`; $("room").title = "How much of the model's memory this chat has used. When it fills up, older messages are summarised.";
}

/* ----- new chat ----- */
const STARTERS = [["Look something up", "web", '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.500-4.500"/>'], ["Plan my day", "calendar", '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', "What do I have today, and what should I do first?"], ["Draft an email", "email", '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>'],
  ["Read a file", () => $("fileInput").click(), '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>'], ["Make an image", () => { create.mode = "image"; saveCreate(); syncCreate(); $("input").focus(); }, '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>']];
for (const [t, what, p, text] of STARTERS) { const b = el("button"); b.type = "button"; b.innerHTML = icon(p); b.append(t); b.onclick = () => { if (typeof what === "function") return what(); const x = slashItems().find(y => y.cmd === what); if (x) slashTake(x); if (text && !$("input").value) $("input").value = text; autosize(); $("input").focus(); }; $("starters").append(b); }

/* ----- back to the newest message ----- */
const nearEnd = () => { const s = $("scroller"); $("toEnd").classList.toggle("show", s.scrollHeight - s.scrollTop - s.clientHeight > 240); };
$("scroller").addEventListener("scroll", nearEnd, { passive: true }); $("toEnd").onclick = () => { const s = $("scroller"); s.scrollTo({ top: s.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); $("input").focus(); };
window.syncChat = syncChat; renderList();
