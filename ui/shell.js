/* The finder (Ctrl+K), the shortcut list and the keys that work everywhere. Loaded last. Opened by keyboard all day, so none of it animates. */
(() => {
const S = (p) => `<svg class="i" viewBox="0 0 24 24">${p}</svg>`, CHAT = '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>', PLUS = '<path d="M12 5v14M5 12h14"/>', GEAR = '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', BOX = '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500"/>', HALF = '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>';
const box = el("div"), card = el("div"), input = el("input"), list = el("div"); box.id = "find"; box.hidden = true; list.id = "findList"; list.setAttribute("role", "listbox");
input.type = "text"; input.placeholder = "Find a page, chat, note, model or action"; input.setAttribute("aria-label", "Find anything"); input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", "findList"); input.autocomplete = "off"; input.spellcheck = false;
card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", "Find anything"); card.append(input, list); box.append(card); document.body.append(box);
let hits = [], cur = 0, from = null, no = 0;
const PAGES_ = SETS.flatMap(([g, items]) => items);
const actions = () => [
  { g: "Do", i: PLUS, t: "New chat", k: "Ctrl Shift O", go: () => { closeSettings(); newChat(); } }, { g: "Do", i: PLUS, t: "New note", go: wsGo.newNote }, { g: "Do", i: PLUS, t: "New event", go: wsGo.newEvent }, { g: "Do", i: PLUS, t: "New scheduled task", go: wsGo.newTask }, { g: "Do", i: PLUS, t: "Get another model", s: "install download", go: () => wsGo.models("get") },
  { g: "Do", i: HALF, t: "Switch to light or dark", s: "theme appearance", go: () => setTheme(getComputedStyle(document.documentElement).colorScheme.trim() === "dark" || (getComputedStyle(document.documentElement).colorScheme.includes(" ") && matchMedia("(prefers-color-scheme: dark)").matches) ? "light" : "dark") }, { g: "Do", i: GEAR, t: "Keyboard shortcuts", k: "Ctrl /", go: shortcuts }];
const places = () => [{ g: "Go to", i: CHAT, t: "Chat", k: "Alt 1", go: () => { closeSettings(); placeComposer(); } }, ...Object.entries(wsGo.pages).map(([k, p], n) => ({ g: "Go to", i: p.icon, t: p.label, k: `Alt ${n + 2}`, go: () => wsGo.open(k) })), ...PAGES_.map(([k, t, s]) => ({ g: "Settings", i: GEAR, t, s, only: true, go: () => openSettings(k) }))];
const has = (words, ...text) => { const t = text.join(" ").toLowerCase(); return words.every(w => t.includes(w)); };
function paint() {
  list.replaceChildren(); let g = ""; hits.forEach((h, n) => { if (h.g !== g) list.append(el("h4", null, g = h.g)); const b = el("button", "hit"); b.type = "button"; b.id = "hit" + n; b.tabIndex = -1; b.setAttribute("role", "option"); b.innerHTML = S(h.i) + "<span></span>"; const s = b.querySelector("span"); s.textContent = h.t; if (h.d) s.append(el("small", null, h.d)); if (h.k) b.append(el("kbd", null, h.k)); b.onpointermove = () => { if (cur !== n) { cur = n; mark(); } }; b.onclick = () => take(n); list.append(b); });
  if (!hits.length) list.append(el("p", null, "Nothing matches. Try fewer words.")); mark(true);
}
function mark(first) { list.querySelectorAll(".hit").forEach((b, n) => b.setAttribute("aria-selected", String(n === cur))); const b = list.querySelector("#hit" + cur); if (b) { input.setAttribute("aria-activedescendant", b.id); if (first) list.scrollTop = 0; else b.scrollIntoView({ block: "nearest" }); } else input.removeAttribute("aria-activedescendant"); }
async function look() {
  const mine = ++no, w = input.value.toLowerCase().split(/\s+/).filter(Boolean), chatHit = (c) => ({ g: w.length ? "Chats" : "Recent chats", i: CHAT, t: c.title, go: () => { closeSettings(); openChat(c.id); } }); cur = 0;
  if (!w.length) { hits = [...chats.slice(0, 4).map(chatHit), ...places().filter(x => !x.only), ...actions()]; return paint(); }
  const near = (l) => l.sort((a, b) => b.t.toLowerCase().startsWith(w[0]) - a.t.toLowerCase().startsWith(w[0])), byName = chats.filter(c => has(w, c.title)), inside = chats.filter(c => !byName.includes(c) && has(w, c.title, ...c.messages.map(m => m.content || "")));
  hits = [...near(places().filter(x => !x.only && has(w, x.t))), ...near(actions().filter(x => has(w, x.t, x.s || ""))), ...byName.slice(0, 6).map(chatHit), ...inside.slice(0, 5).map(c => ({ ...chatHit(c), d: "mentioned inside" })),
    ...models.filter(m => has(w, m.id)).slice(0, 6).map(m => ({ g: "Chat with a model", i: BOX, t: shortName(m.id), d: groupOf(m.id), go: () => { closeSettings(); wsGo.chat(m.id); } })), ...places().filter(x => x.only && has(w, x.t, x.s, "settings"))]; paint();
  const notes = await wsGo.notes(input.value).catch(() => []); if (mine !== no || !notes.length) return; hits.push(...notes.slice(0, 6).map(n => ({ g: "Notes", i: wsGo.pages.notes.icon, t: n.title || n.preview.slice(0, 60) || "Untitled", d: (n.tags || [])[0] || "", go: () => { closeSettings(); wsGo.note(n.id); } }))); const keep = cur; paint(); cur = keep; mark();
}
function open() { if (!box.hidden) return close(); closeMenus(); from = document.activeElement; input.value = ""; box.hidden = false; look(); input.focus(); }
function close(back = true) { box.hidden = true; no++; if (back && from && from.isConnected) from.focus(); }
function take(n) { const h = hits[n]; if (!h) return; close(false); h.go(); }
function shortcuts() { if (document.querySelector(".ws-dlg.open")) return; wsGo.dialog("Keyboard shortcuts", (d, shut) => { d.style.width = "min(720px, 94vw)"; const a = el("div", "actions"), b = el("button", "btn primary", "Done"); b.onclick = shut; a.append(b); d.append(keyList(), a); setTimeout(() => b.focus()); }); }
input.oninput = look; box.onpointerdown = (e) => { if (e.target === box) { e.preventDefault(); close(); } }; $("openFind").onclick = open;
box.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); } if (e.key === "Tab") return e.preventDefault(); if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); return take(cur); }
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) { e.preventDefault(); cur = (cur + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark(); }
});
document.addEventListener("keydown", (e) => {
  const c = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey, k = e.key.toLowerCase(); if (c && k === "k") { e.preventDefault(); return open(); } if (!box.hidden || document.querySelector(".ws-dlg.open, #modal.open, #agentModal.open")) return;
  if (c && k === "/") { e.preventDefault(); shortcuts(); } else if (c && k === ",") { e.preventDefault(); $("settings").classList.contains("open") ? closeSettings() : openSettings(); }
  else if (c && k === "b" && !(document.activeElement && document.activeElement.isContentEditable) && !document.body.classList.contains("ws-open")) { e.preventDefault(); showChats(document.body.classList.contains("collapsed")); }
  else if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-8]$/.test(e.code)) { e.preventDefault(); const n = +e.code[5]; n === 1 ? $("chatNav").click() : wsGo.open(Object.keys(wsGo.pages)[n - 2]); }
}, true);
/* arrow keys in the chat list and the page bar */
for (const [root, sel] of [[$("rail"), "button:not([hidden])"], [$("chatList"), ".chat-item"]]) root.addEventListener("keydown", (e) => { if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; const l = [...root.querySelectorAll(sel)], n = l.indexOf(document.activeElement); if (n < 0) return; e.preventDefault(); l[(n + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length].focus(); });
})();
