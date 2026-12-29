// Locally AI, the installed app: starts the engine and the helper, shows the setup guide the first time, then the app.
const { app, BrowserWindow, ipcMain, shell, dialog, session, net, Menu, nativeTheme } = require("electron");
const fs = require("fs"), path = require("path"), socket = require("net"), { spawn } = require("child_process");
const parts = require("./parts");

const HOME = process.env.LAI_APP_HOME || path.join(process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share"), "locally-ai");
app.setPath("userData", path.join(HOME, "window"));
const CODE = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
const LEGAL = require(path.join(CODE, "ui/legal.js"));
const SETTINGS = path.join(HOME, "app.json"), ICON = path.join(__dirname, "setup/icon.png");
const read = () => { try { return JSON.parse(fs.readFileSync(SETTINGS, "utf8")); } catch { return {}; } };
const write = (o) => { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(SETTINGS, JSON.stringify({ ...read(), ...o }, null, 1)); };
const models = () => { const d = read().models; return d && path.isAbsolute(d) ? d : path.join(HOME, "models"); };      // the folder for models, chosen in the setup guide
const py = () => path.join(HOME, "engines/python/bin/python3.12");
const base = () => `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let win, port, running = {}, quitting = false, installing = null, starting = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

// ---------- the engine and the helper ----------
const free = (p) => new Promise(ok => { const s = socket.createServer(); s.once("error", () => ok(false)); s.listen(p, "127.0.0.1", () => s.close(() => ok(true))); });
async function choosePort() {                                // the page expects the helper at +10; speech and the browser use +11 to +15
  for (const p of [read().port, ...Array.from({ length: 30 }, (_, i) => 41080 + i * 20)].filter(Boolean))
    if ((await Promise.all([p, p + 10, p + 11, p + 12, p + 13, p + 14, p + 15].map(free))).every(Boolean)) return p;
  throw new Error("No free network port was found on this computer");
}
function launch(name, args) {
  const file = path.join(HOME, name + ".log"), log = fs.openSync(file, "w", 0o600);
  const child = spawn(py(), ["-I", "-B", path.join(CODE, "tools/launch.py"), ...args], { cwd: HOME, stdio: ["ignore", log, log], env: { ...process.env, LAI_HOME: HOME, LAI_PORT: String(port), LAI_VERSION: app.getVersion() } });
  fs.closeSync(log); running[name] = child;
  child.on("error", () => {});
  child.on("exit", () => {
    if (quitting || running[name] !== child) return;
    delete running[name];                                    // it stopped by itself: bring it back, but don't loop
    const t = (launch.at ||= {}), now = Date.now(); const soon = now - (t[name] || 0) < 20000; t[name] = now;
    if (!soon) launch(name, args);
  });
}
const alive = async (url) => { try { return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; } };
function start() { return starting ||= begin().catch(e => { starting = null; throw e; }); }
async function begin() {
  port = await choosePort(); write({ port });
  for (const d of ["models", "skills", "outputs", "docs"]) fs.mkdirSync(path.join(HOME, d), { recursive: true });
  const ini = path.join(HOME, "models.ini");
  if (!fs.existsSync(ini)) fs.writeFileSync(ini, "version = 1\n; The models in your list. Locally AI writes this file; you can edit it too.\n\n[*]\ndevice = none\nfit = on\nc = 8192\nflash-attn = auto\njinja = true\nparallel = 1\n");
  launch("helper", [py(), "-I", "-B", path.join(CODE, "tools/server.py")]);
  await startEngine();
  for (let i = 0; i < 120; i++) { if (await alive(`http://127.0.0.1:${port + 10}/health`) && await alive(base() + "/health")) return; await wait(250); }
  throw new Error(`The app's engine didn't start. Details are in ${HOME}/helper.log and engine.log`);
}
// Settings that make models about twice as fast on small graphics cards: less memory kept free, and a smaller working memory. Added once; your own values stay.
function tune(file) {
  try {
    const text = fs.readFileSync(file, "utf8"), at = text.search(/^\[\*\]\s*$/m); if (at < 0) return;
    const rest = text.slice(at + 3), next = rest.search(/^\[/m), part = next < 0 ? rest : rest.slice(0, next);
    const add = [["fit-target", "400"], ["cache-type-k", "q8_0"], ["cache-type-v", "q8_0"]].filter(([k]) => !new RegExp(`^${k}\\s*=`, "m").test(part)); if (!add.length) return;
    fs.writeFileSync(file + ".new", text.slice(0, at + 3) + "\n" + add.map(([k, v]) => `${k} = ${v}`).join("\n") + rest); fs.renameSync(file + ".new", file);
  } catch (e) { if (e.code !== "ENOENT") console.error("engine settings:", e.message); }
}
async function startEngine() {
  tune(path.join(HOME, "models.ini"));
  launch("engine", [path.join(HOME, "engines/llama/llama-server"), "--models-preset", path.join(HOME, "models.ini"), "--models-max", "1", "--host", "127.0.0.1", "--port", String(port), "--cors-origins", "localhost", "--no-slots", "--path", path.join(CODE, "ui")]);
}
// Everything the helper and the engine started, with each start time so that a reused number is never mistaken for one of ours
function family(root) {
  const kids = {}, out = [], todo = [root];
  try { for (const d of fs.readdirSync("/proc")) if (/^\d+$/.test(d)) try { const f = fs.readFileSync(`/proc/${d}/stat`, "utf8").replace(/^.*\) /s, "").split(" "); if (f[0] !== "Z") (kids[f[1]] ||= []).push([+d, f[19]]); } catch {} } catch {}
  while (todo.length) for (const k of kids[todo.pop()] || []) { out.push(k); todo.push(k[0]); }
  return out;
}
const same = ([pid, born]) => { try { const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" "); return f[19] === born && f[0] !== "Z"; } catch { return false; } };
async function haltAll() {
  const all = Object.values(running).filter(c => c.pid).flatMap(c => family(c.pid));
  await Promise.all(Object.keys(running).map(halt));
  for (const k of all) if (same(k)) try { process.kill(k[0], "SIGKILL"); } catch {}
}
async function halt(name) {
  const c = running[name]; if (!c) return; delete running[name];
  c.kill("SIGTERM");
  for (let i = 0; i < 60 && c.exitCode === null && c.signalCode === null; i++) await wait(100);
  if (c.exitCode === null && c.signalCode === null) c.kill("SIGKILL");
}
async function ask(route, data) {                            // the setup guide's questions to the helper
  const r = await fetch(`http://127.0.0.1:${port + 10}${route}`, route === "/connectors" ? {} : { method: "POST", headers: { "Content-Type": "application/json", Origin: base() }, body: JSON.stringify(data || {}) });
  const j = await r.json(); if (j.error) throw new Error(String(j.error).replace(/^\w+Error: /, "")); return j;
}

// ---------- windows ----------
function open(setup) {
  const old = win, size = read().size || [1280, 820];
  win = new BrowserWindow({ width: size[0], height: size[1], minWidth: setup ? 720 : 900, minHeight: 560, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? "#121317" : "#e6e8ec", title: "Locally AI", icon: ICON, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, setup ? "preload.js" : "page.js") } });
  const here = win, home = setup ? "file://" + path.join(__dirname, "setup/index.html") : base() + "/";
  here.once("ready-to-show", () => { here.show(); if (old && !old.isDestroyed()) old.destroy(); });
  here.on("close", () => { if (!here.isMaximized()) write({ size: here.getSize() }); });
  here.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(base() + "/") || url.startsWith("blob:") || url === "about:blank") return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } } };
    outside(url); return { action: "deny" };
  });
  here.webContents.on("will-navigate", (e, url) => { if (!(setup ? url === home : url.startsWith(base() + "/"))) { e.preventDefault(); outside(url); } });
  here.loadURL(encodeURI(home));
}
// The app's own addresses: the engine and page, the helper, live voice and private search
function ours(url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (["file:", "data:", "blob:", "devtools:", "about:", "chrome:"].includes(u.protocol)) return true;
  return ["http:", "ws:"].includes(u.protocol) && u.hostname === "127.0.0.1" && !!port && [0, 10, 13].includes(+u.port - port);
}
const outside = (url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };
const fail = (e) => { dialog.showErrorBox("Locally AI couldn't start", String(e.message || e)); app.quit(); };

// ---------- the setup guide ----------
const ROUTES = /^\/(planner\/(setup\/(computer|found|use|offer|get|state)|models\/(config|config_save|jobs)|radar\/(catalogue|get|save)|cals\/(add|caldav))|connectors(\/(gmail|mail|mail\/guess))?)$/;
const handle = (name, f) => ipcMain.handle("setup:" + name, async (e, ...a) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith("file://")) return { error: "not allowed" };
  try { return (await f(...a)) ?? {}; } catch (x) { return { error: x.message || String(x) }; }
});
handle("info", async () => {
  const ready = !parts.missing(HOME).length; let state = { step: 0, done: false };
  if (ready) { await start(); state = await ask("/planner/setup/state"); }
  return { ...parts.describe(HOME, models()), ready, state, legal: LEGAL, version: app.getVersion() };
});
handle("install", async (ids) => {
  if (installing) throw new Error("It's already installing");
  installing = new AbortController(); fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  try {
    await parts.install(HOME, Array.isArray(ids) ? ids.map(String) : [], { models: models(), get: (u, o) => net.fetch(u, o), signal: installing.signal, progress: p => win && !win.isDestroyed() && win.webContents.send("progress", p) });
  } catch (e) { if (e instanceof parts.Stopped) return { stopped: true }; throw e; } finally { installing = null; }
  await start(); return { ok: true };
});
handle("stop", () => { installing?.abort(); });
handle("ask", async (route, data) => {
  if (!ROUTES.test(route)) throw new Error("not allowed");
  const r = await ask(route, data);
  if (route.endsWith("setup/computer")) { await halt("engine"); await startEngine(); for (let i = 0; i < 60 && !await alive(base() + "/health"); i++) await wait(200); }   // it reads the chosen graphics card when it starts
  return r;
});
handle("pickFolder", async () => { const r = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], title: "Choose a folder" }); return { path: r.canceled ? "" : r.filePaths[0] }; });
handle("folder", async (dir) => {                             // "" is the usual folder
  if (installing) throw new Error("Wait until the installation is finished");
  const usual = path.join(HOME, "models"), d = dir ? path.resolve(String(dir)) : usual, own = d + "/";
  if (d === usual) fs.mkdirSync(d, { recursive: true });
  if (d === "/" || d === app.getPath("home")) throw new Error("Choose a folder just for models, not everything");
  if (d !== usual && own.startsWith(HOME + "/") && !own.startsWith(usual + "/")) throw new Error("That folder belongs to the app itself. Choose another one");
  try { if (!fs.statSync(d).isDirectory()) throw 0; const t = fs.mkdtempSync(path.join(d, ".lai-")); fs.rmdirSync(t); } catch { throw new Error(`Files can't be saved in ${d}`); }
  write({ models: d === usual ? undefined : d });
  if (running.helper) await ask("/planner/models/config_save", { install_dir: d });
  return { path: d };
});
handle("open", (url) => outside(String(url)));
handle("finish", async () => { await ask("/planner/setup/state", { done: true }); open(false); });

// ---------- what the app's page may ask ----------
const pageHandle = (name, f) => ipcMain.handle("page:" + name, async (e, ...a) => {
  if (!win || e.sender !== win.webContents || e.senderFrame !== e.sender.mainFrame || !e.senderFrame.url.startsWith(base() + "/")) return { error: "not allowed" };
  try { return (await f(...a)) ?? {}; } catch (x) { return { error: x.message || String(x) }; }
});
pageHandle("guide", async () => { await ask("/planner/setup/state", { again: true }); open(true); });
pageHandle("pdf", async (html) => {                          // a hidden page without scripts or internet
  if (typeof html !== "string" || html.length > 5e6) throw new Error("the document is too long");
  const file = path.join(HOME, `print-${process.pid}.html`), ses = session.fromPartition("print"), url = "file://" + encodeURI(file);
  ses.webRequest.onBeforeRequest((d, ok) => ok({ cancel: d.url !== url && !d.url.startsWith("data:") }));
  const w = new BrowserWindow({ show: false, webPreferences: { session: ses, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try { fs.writeFileSync(file, html, { mode: 0o600 }); await w.loadURL(url); return { data: await w.webContents.printToPDF({ pageSize: "A4", printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 } }) }; }
  finally { w.destroy(); fs.rmSync(file, { force: true }); }
});

// ---------- the apps menu ----------
// An AppImage is one loose file, so nothing tells the desktop its name and icon. Add them for this user; a moved file is corrected at the next start.
function addToMenu() {
  const file = process.env.APPIMAGE; if (!file || process.env.LAI_NO_MENU || /["`$\\%\n]/.test(file)) return;
  try {
    const data = process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share"), entry = path.join(data, "applications/locally-ai.desktop");
    const icon = path.join(data, "icons/hicolor/256x256/apps/locally-ai.png"), theme = path.join(data, "icons/hicolor");
    const text = `[Desktop Entry]\nType=Application\nName=Locally AI\nComment=Private AI that runs on your own computer\nExec="${file}" %U\nTryExec=${file}\nIcon=locally-ai\nTerminal=false\nCategories=Utility;\nKeywords=AI;chat;assistant;local;private;\nStartupWMClass=locally-ai\n`;
    if (fs.existsSync(icon) && fs.existsSync(entry) && fs.readFileSync(entry, "utf8") === text) return;
    fs.mkdirSync(path.dirname(icon), { recursive: true }); fs.writeFileSync(icon, fs.readFileSync(ICON));
    fs.mkdirSync(path.dirname(entry), { recursive: true }); fs.writeFileSync(entry, text);
    const quiet = (c, a) => spawn(c, a, { stdio: "ignore" }).on("error", () => {});
    fs.utimesSync(theme, new Date(), new Date()); if (fs.existsSync(path.join(theme, "icon-theme.cache"))) quiet("gtk-update-icon-cache", ["-qtf", theme]);
    quiet("update-desktop-database", ["-q", path.dirname(entry)]);
  } catch (e) { console.error("apps menu:", e.message); }
}

// ---------- start and stop ----------
app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }]));
  const mine = (wc, origin) => !!port && (origin || wc?.getURL() || "").startsWith(base());
  session.defaultSession.setPermissionRequestHandler((wc, what, ok, d) => ok(d.isMainFrame !== false && mine(wc, d.requestingUrl) && ["media", "notifications", "clipboard-sanitized-write", "clipboard-read", "fullscreen"].includes(what)));
  session.defaultSession.setPermissionCheckHandler((wc, _what, origin, d) => (!d || d.isMainFrame !== false) && mine(wc, origin));
  // The window only ever talks to the app's own parts on this computer. Anything else it tries to load, from a page the model wrote for example, stops here.
  session.defaultSession.webRequest.onBeforeRequest((d, ok) => ok({ cancel: !ours(d.url) }));
  app.on("web-contents-created", (_e, wc) => { wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp"); wc.on("will-attach-webview", (e) => e.preventDefault()); });
  addToMenu();
  try {
    if (parts.missing(HOME).length) return open(true);
    await start(); const s = await ask("/planner/setup/state"); open(!s.done || (s.terms || {}).version !== LEGAL.version);   // new terms are shown once
  } catch (e) { fail(e); }
});
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (e) => {
  if (quitting) return; e.preventDefault(); quitting = true; installing?.abort();
  haltAll().finally(() => app.exit(0));
});
for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => app.quit());
