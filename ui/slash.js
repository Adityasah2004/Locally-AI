/* "/" in the chat box: pick a skill, an app (MCP) or a built-in tool. Loaded after index.html's main script and uses its helpers.
   A skill stays on for the chat until its chip is removed; an app or tool is for the next message only. */
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
const SLASH_TOOLS = [
  ["web", "Search the web", "Looks things up online and reads the pages", ["web_search", "open_url"], "web_search"], ["calendar", "Calendar, to-dos and notes", "See or add plans, reminders and notes", ["planner_view", "planner_add", "notes_search"], "planner"],
  ["email", "Email", "Search, read and draft mail", () => groupTools("gmail"), "gmail"], ["browser", "Browser", "Opens and uses a website for you", () => groupTools("browser"), "browser"], ["image", "Make an image", "Draws a picture on this computer", ["generate_image"], "generate_image"],
  ["video", "Make a video", "A short clip on this computer, slow", ["generate_video"], "generate_video"], ["canvas", "Canvas", "Writes a document or sheet beside the chat", ["canvas"], "canvas"], ["calculator", "Calculator", "Exact arithmetic", ["calculator"], "calculator"], ["remember", "Remember", "Saves a fact about you", ["remember"], "remember"],
];
const slashMenu = el("div", "menu"); slashMenu.id = "slashMenu"; slashMenu.setAttribute("role", "listbox"); slashMenu.setAttribute("aria-label", "Skills, apps and tools"); document.body.appendChild(slashMenu);
const useRow = el("div", "use-row"); useRow.id = "useRow"; $("compLine").before(useRow);
let slashAt = -1, slashSel = 0, slashList = [], slashOff = "";

function slashItems() {
  const l = [], hidden = LS("lai.hiddenSources", []);
  for (const sv of mcpServers.filter(s => s.enabled)) {
    const on = sv.tools.filter(t => t.on !== false); l.push({ group: "Apps", cmd: slug(sv.name), name: sv.name, desc: sv.running ? `${on.length} tool${on.length === 1 ? "" : "s"}` : "Not running", logo: sv.logo, app: { name: sv.name, server: sv.id }, off: !sv.running });
    for (const t of on) if (sv.running) l.push({ group: "Apps", deep: true, cmd: `${slug(sv.name)}-${slug(t.name)}`, name: `${sv.name}: ${t.name.replace(/[_-]+/g, " ")}`, desc: t.description, logo: sv.logo, app: { name: `${sv.name}: ${t.name.replace(/[_-]+/g, " ")}`, server: sv.id, tool: t.name } });
  }
  for (const [cmd, name, desc, tools, ic] of SLASH_TOOLS) if ((typeof tools === "function" ? tools() : tools).every(usable)) l.push({ group: "Tools", cmd, name, desc, icon: STEP_ICON[ic] || (TOOL_GROUPS[ic] || {}).icon || "", app: { name, tools: typeof tools === "function" ? tools() : tools } });
  l.push({ group: "Tools", cmd: "think", name: "Think harder", desc: "Works it out step by step before answering, slower", icon: '<svg class="i" viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/></svg>', app: { name: "Think harder", think: true, tools: [] } });
  for (const s of customSkills()) l.push({ group: "Skills", cmd: slug(s.name), name: s.name, desc: s.text, src: "Yours", skill: { id: s.id, name: s.name } });
  for (const s of laptopSkills) l.push({ group: "Skills", cmd: slug(s.name), name: s.name, desc: s.description, src: s.source === "Imported" ? "Added" : s.source, skill: { id: "l:" + s.id, name: s.name }, deep: hidden.includes(s.source) });
  for (const s of BUILTIN_SKILLS) l.push({ group: "Skills", cmd: slug(s.name), name: s.name, desc: s.desc, src: "Built in", skill: { id: s.id, name: s.name } });
  return l;
}
/* The "/word" the cursor is in, at the start or after a space. A path like /home/me doesn't count. */
function slashWord() { const i = $("input"), before = i.value.slice(0, i.selectionStart), m = before.match(/(^|\s)\/([\p{L}\p{N}_:-]*)$/u); return m && i.selectionStart === i.selectionEnd ? { at: before.length - m[2].length - 1, q: m[2].toLowerCase() } : null; }
function slashFind(q) {
  const all = slashItems(), recent = LS("lai.slashUsed", []);
  if (!q) { const r = recent.map(c => all.find(x => x.cmd === c)).filter(Boolean).slice(0, 4).map(x => ({ ...x, group: "Recent" })), had = new Set(r.map(x => x.cmd)), rest = all.filter(x => !x.deep && !had.has(x.cmd)); return [...r, ...["Apps", "Tools"].flatMap(g => rest.filter(x => x.group === g)), ...rest.filter(x => x.group === "Skills").slice(0, 12)]; }
  const score = (x) => { const c = x.cmd, d = (x.desc || "").toLowerCase(); return c === q ? 0 : c.startsWith(q) ? 1 : c.split("-").some(w => w.startsWith(q)) ? 2 : c.includes(q) ? 3 : q.length > 2 && d.split(/\W+/).some(w => w.startsWith(q)) ? 4 : 9; };
  return all.map(x => [score(x), x]).filter(([s]) => s < 9).map(([s, x]) => [s + (x.deep ? .5 : 0) - (recent.includes(x.cmd) ? .2 : 0), x]).sort((a, b) => a[0] - b[0]).slice(0, 40).map(([, x]) => x);
}
function slashShow() {
  const w = create.mode === "chat" ? slashWord() : null; if (!w || slashOff === w.at + w.q) { if (!w) slashOff = ""; return slashHide(); } slashOff = "";
  slashList = slashFind(w.q); if (!slashList.length) return slashHide(); slashAt = w.at; slashSel = 0; if (!slashMenu.classList.contains("open")) closeMenus();
  slashMenu.replaceChildren(); let g = ""; const order = w.q ? slashList : slashList;
  order.forEach((x, n) => {
    if (!w.q && x.group !== g) slashMenu.append(el("div", "menu-group", g = x.group)); const b = el("button", "menu-item"), ic = el("span", "sl-ic"), t = el("span", "sl-t"); b.id = "sl" + n; b.type = "button"; b.tabIndex = -1; b.setAttribute("role", "option");
    if (x.logo) { const i = el("img"); i.alt = ""; i.src = `${TOOLS_API}/logo?k=${encodeURIComponent(x.logo)}`; i.onerror = () => { i.remove(); ic.innerHTML = STEP_ICON.mcp || ""; }; ic.append(i); } else ic.innerHTML = x.icon || (x.skill ? '<svg class="i" viewBox="0 0 24 24"><path d="M12 3l2.500 5.200 5.500.8-4 3.900 1 5.600L12 15.800 7 18.500l1-5.600-4-3.900 5.500-.8z"/></svg>' : STEP_ICON.mcp || "");
    t.append(el("b", null, "/" + x.cmd), el("small", null, x.desc || "")); b.append(ic, t, el("span", "src", x.skill ? x.src : w.q ? (x.group === "Apps" ? "App" : "Tool") : "")); b.onmousedown = (e) => e.preventDefault(); b.onclick = () => slashPick(x); b.onpointermove = () => { if (slashSel !== n) { slashSel = n; slashMark(false); } }; slashMenu.append(b);
  });
  if (!w.q && laptopSkills.length > 12) slashMenu.append(el("div", "menu-more", `Type to search all ${slashItems().filter(x => x.skill).length} skills`));
  const box = $("composer"); slashMenu.style.width = box.offsetWidth + "px"; placeMenu(slashMenu, box); slashMark(true); $("input").setAttribute("aria-controls", "slashMenu"); $("input").setAttribute("aria-expanded", "true");
}
function slashMark(scroll) { slashMenu.querySelectorAll(".menu-item").forEach((b, n) => { b.classList.toggle("cur", n === slashSel); b.setAttribute("aria-selected", String(n === slashSel)); if (n === slashSel && scroll) b.scrollIntoView({ block: "nearest" }); }); if (scroll && !slashSel) slashMenu.scrollTop = 0; $("input").setAttribute("aria-activedescendant", "sl" + slashSel); }
function slashHide() { slashMenu.classList.remove("open"); $("input").removeAttribute("aria-activedescendant"); $("input").setAttribute("aria-expanded", "false"); }
function slashPick(x) {
  const i = $("input"), end = i.selectionStart; slashHide(); if (x.off) { $("stat").textContent = `${x.name} isn't running. Check it in Apps and skills.`; return; }
  i.setRangeText("", slashAt, end, "end"); if (i.value[slashAt] === " " && (!slashAt || i.value[slashAt - 1] === " ")) i.setRangeText("", slashAt, slashAt + 1, "end"); slashTake(x); i.focus(); autosize();
}
function slashTake(x) {
  if (x.skill) use.skill = x.skill; else { use.app = x.app; if (x.app.server && !mcpOn(x.app.server)) { const t = prefs.tools; t[mcpKey(x.app.server)] = true; prefs.tools = t; syncToolsLabel(); } }
  if (x.skill && current) { current.useSkill = x.skill; if (chats.includes(current)) save(); } SS("lai.slashUsed", [x.cmd, ...LS("lai.slashUsed", []).filter(c => c !== x.cmd)].slice(0, 12)); syncUse();
}
/* The chips above the text */
window.wsUse = () => {
  useRow.replaceChildren(); const chip = (label, tip, off) => { const c = el("span", "use-chip"), b = el("button", null, "×"); b.type = "button"; b.setAttribute("aria-label", `Stop using ${label}`); b.onclick = () => { off(); syncUse(); $("input").focus(); }; c.title = tip; c.append(el("span", null, label), b); useRow.append(c); };
  if (use.skill) chip(use.skill.name, "This skill stays on for this chat", () => { use.skill = null; if (current) { delete current.useSkill; if (chats.includes(current)) save(); } }); if (use.app) chip(use.app.name, "Used for your next message", () => { use.app = null; });
};
if (current && current.useSkill) use.skill = current.useSkill;
syncUse();
$("input").addEventListener("input", () => {
  const i = $("input"), m = create.mode === "chat" && i.value.match(/^\/([\p{L}\p{N}_:-]+)\s/u);       // "/copywriting " typed or pasted in full
  if (m) { const x = slashItems().find(y => y.cmd === m[1].toLowerCase() && !y.off); if (x) { const at = i.selectionStart; i.value = i.value.slice(m[0].length); i.selectionStart = i.selectionEnd = Math.max(0, at - m[0].length); slashHide(); slashTake(x); autosize(); return; } }
  slashShow();
});
$("input").addEventListener("click", (e) => { e.stopPropagation(); closeMenus(); slashShow(); });
$("input").addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== $("input")) slashHide(); }, 120));
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Backspace" && !e.target.value && (use.app || use.skill)) { useRow.lastElementChild.querySelector("button").click(); return; }
  if (!slashMenu.classList.contains("open") || e.isComposing) return; const n = slashList.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { slashSel = (slashSel + (e.key === "ArrowDown" ? 1 : -1) + n) % n; slashMark(true); } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") slashPick(slashList[slashSel]); else if (e.key === "Escape") { const w = slashWord(); slashOff = w ? w.at + w.q : ""; slashHide(); } else return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
/* What the chosen app may call. Read when the message is answered, so the tool list is current. */
function useSchemas(want) { return want.server ? Object.values(mcpTools()).filter(m => m.server.id === want.server && (!want.tool || m.tool === want.tool)).map(m => m.schema) : want.tools.filter(k => TOOL_DEFS[k]).map(k => TOOL_DEFS[k].schema); }
