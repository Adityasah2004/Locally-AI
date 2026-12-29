/* Add-ons: parts the app can set up by itself (private search, reading aloud, more voices, browser control), and the two that come with the setup guide
   (voice typing, pictures). Every place that needs one shows the same row, so nothing is only described: it works, or there's a button to make it work. */
const EXTRAS = {
  search: { name: "Private web search", desc: "SearXNG, a search engine that runs on this computer and asks several others for you, without an account or your name. More reliable than asking DuckDuckGo directly.", from: "github.com/searxng and pypi.org, AGPL licence" },
  speech: { name: "Reading aloud", desc: "Reads answers in natural English and Hindi voices (Kokoro and Piper).", from: "github.com and pypi.org; Kokoro is Apache 2.0, Piper is GPL" },
  voices: { name: "More Indian languages", desc: "Voices for Tamil, Telugu, Bengali, Malayalam, Gujarati, Kannada, Marathi, Nepali and Urdu, and two more for Hindi.", from: "huggingface.co/rhasspy/piper-voices" },
  browser: { name: "Browser control", desc: "Opens websites for you in a separate browser window, and asks before it clicks or types.", from: "pypi.org (Playwright, Apache 2.0)" },
  voice: { name: "Voice typing", desc: "Speak instead of typing.", guide: true },
  image: { name: "Picture making", desc: "Makes pictures from a description.", guide: true },
};
const able = (k) => (toolStatus.can || {})[k] !== false;             // unknown (the helper is still starting) counts as yes
const TOOL_NEEDS = (k) => k === "generate_image" ? "image" : k === "generate_video" ? "video" : { browser: "browser", gmail: "mail" }[(TOOL_DEFS[k] || {}).group];
const usable = (k) => !TOOL_NEEDS(k) || able(TOOL_NEEDS(k));
const gigs = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(n / 1e6)) + " MB";
const extraAsk = async (route, data) => { const r = await fetch(TOOLS_API + "/extras/" + route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }), j = await r.json(); if (j.error) throw new Error(String(j.error).replace(/^\w+Error: /, "")); return j; };
async function openGuide() { if (window.desktop) await desktop.guide(); else throw new Error("The setup guide is part of the desktop app"); }

/* One add-on: what it is, its size, and Set up, Stop or Remove. It follows the work until it's done. */
function extraRow(id, changed) {
  const x = EXTRAS[id], box = el("div", "extra"); let was = null, timer = 0;
  const tag = (t, c) => el("span", "tag " + (c || ""), t), say = (t) => { const p = el("p", "extra-note", t); p.setAttribute("role", "status"); return p; };
  const act = (label, cls, f) => { const b = btn(label, cls, async () => { b.disabled = true; try { await f(); await look(); } catch (e) { b.disabled = false; box.append(say(e.message)); } }); return b; };
  const look = async () => {
    clearTimeout(timer);
    if (x.guide) { box.replaceChildren(row(x.name, x.desc, able(id) ? tag("Ready", "ok") : act("Open the setup guide", "", openGuide))); return; }
    let all; try { all = await extraAsk("status"); } catch { box.replaceChildren(row(x.name, x.desc, tag("Not answering"))); return; }
    const s = all[id], sig = JSON.stringify([s, all.speech.installed]);
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig; const keep = box.contains(document.activeElement); let r;
      if (s.busy) r = row(x.name, s.stage + (s.share ? `, ${Math.round(s.share * 100)}%` : "") + ". You can keep using the app.", btn("Stop", "", () => extraAsk("cancel", { id })));
      else if (id === "search" && s.running && !s.own) r = row(x.name, "Uses the SearXNG you already run on this computer.", tag("Running", "ok"));
      else if (s.installed) r = row(x.name, id === "browser" && !s.program ? "Installed, but there's no Chrome, Chromium, Brave or Edge on this computer. Install one of them to use it." : x.desc, tag(id === "search" ? s.running ? "Running" : "Starting" : id === "browser" && !s.program ? "Needs a browser" : "Ready", id === "search" && !s.running || id === "browser" && !s.program ? "" : "ok"), id === "voices" ? null : act("Remove", "", () => extraAsk("remove", { id })));
      else r = row(x.name, s.get ? `${x.desc} About ${gigs(s.get)} to download, ${gigs(s.disk)} on disk. From ${x.from}.` : `${x.desc} The files are already on this computer.`, id === "voices" && !all.speech.installed ? tag("Needs reading aloud") : act("Set up", "", () => extraAsk("install", { id })));
      box.replaceChildren(r); if (s.busy) { const t = el("span", "track"), i = el("i"); i.style.transform = `scaleX(${s.share || 0})`; t.append(i); if (s.share) box.append(t); }
      if (s.error) box.append(say(s.error)); if (keep) (r.querySelector("button") || box).focus();
    }
    if (was && (was.busy || was.installed !== s.installed) && !s.busy) { await checkTools(); if (changed) changed(); }
    was = s; if (box.isConnected || !box.dataset.shown) { box.dataset.shown = "1"; if (s.busy || id === "search" && s.installed && !s.running || id === "voices") timer = setTimeout(look, 900); }
  };
  box.append(row(x.name, x.desc)); look(); return box;
}
function setExtras(body) {
  head(body, "Add-ons", "Extra parts the app can set up for you. Nothing is downloaded until you press Set up, every file is checked, and all of it stays in the app's own folder.");
  for (const id of ["search", "speech", "voices", "browser", "voice", "image"]) body.append(extraRow(id));
}

/* Pictures and clips are only offered when their models are here. */
function needExtra(id) { if (able(id)) return false; openSettings({ speech: "voice", voice: "voice", image: "creations", video: "creations" }[id] || "extras"); return true; }

/* PDF: the desktop app prints the page itself; the developer copy asks the helper (LibreOffice). */
async function savePDF(from, content, name) {
  if (!window.desktop) return convertDownload(from, "pdf", content, name);
  $("stat").textContent = `Making ${name}…`;
  try {
    const page = from === "html" ? content : `<!DOCTYPE html><meta charset="utf-8"><style>body{font:10pt Calibri,Arial,sans-serif}table{border-collapse:collapse;width:100%}td{border:1px solid #999;padding:4px 7px}tr:first-child td{font-weight:600;background:#f2f2f2}</style><table>${parseCSV(content).map(r => `<tr>${r.map(c => `<td>${esc(String(c))}</td>`).join("")}</tr>`).join("")}</table>`;
    saveBlob(new Blob([await desktop.pdf(page)], { type: "application/pdf" }), name); $("stat").textContent = "";
  } catch (e) { $("stat").textContent = "The PDF couldn't be made: " + e.message; }
}
