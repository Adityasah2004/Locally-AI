// Downloads the programs the app needs: resumes, checks every file against its pinned SHA-256, unpacks, and only then puts it in place.
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto"), { spawn } = require("child_process");
const LIST = require("./parts.json");
const KEEP_FREE = 2e9;
const glibc = () => parseFloat(process.report.getReport().header.glibcVersionRuntime || "0");
class Stopped extends Error {}

// Programs go in the app's own folder. Model files ("models/…") go in the folder the person chose; one saved in the usual folder before that still counts.
const place = (home, models, f) => f.to.startsWith("models/") ? path.join(models, f.to.slice(7)) : path.join(home, f.to);
const right = (file, f) => { try { return fs.statSync(file).size === f.size; } catch { return false; } };
const has = (home, p, models = path.join(home, "models")) => fs.existsSync(path.join(home, p.check)) && p.files.every(f => f.unpack || right(place(home, models, f), f) || right(path.join(home, f.to), f));
const missing = (home) => LIST.filter(p => p.needed && !has(home, p)).map(p => p.id);
const freeSpace = (dir) => { while (!fs.existsSync(dir)) dir = path.dirname(dir); const s = fs.statfsSync(dir); return s.bavail * s.bsize; };
// A model file another copy or app already downloaded: same name and exact size. Its SHA-256 is checked before it's used.
const elsewhere = (home, f, models = path.join(home, "models")) => {
  const h = os.homedir(), names = [path.basename(f.to), decodeURIComponent(path.basename(f.url))], end = place(home, models, f);
  for (const root of [models, path.join(home, "models"), ...["AI/models", "models", "Models", "Downloads", ".lmstudio/models", ".cache/huggingface/hub"].map(d => path.join(h, d))]) {
    const look = (dir, deep) => {
      let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return ""; }
      for (const e of list.slice(0, 400)) {
        const p = path.join(dir, e.name);
        if (names.includes(e.name) && p !== end) { try { const s = fs.statSync(p); if (s.isFile() && s.size === f.size) return p; } catch {} }
        else if (deep && e.isDirectory()) { const r = look(p, deep - 1); if (r) return r; }
      }
      return "";
    };
    const r = look(root, root.endsWith("hub") ? 3 : 2); if (r) return r;
  }
  return "";
};
// The same bytes under a second name when the disk allows it (no extra space), a copy otherwise.
const bring = async (from, to) => { fs.rmSync(to, { force: true }); const real = fs.realpathSync(from); try { fs.linkSync(real, to); } catch { await fs.promises.copyFile(real, to, fs.constants.COPYFILE_FICLONE); } };
const device = (dir) => { while (!fs.existsSync(dir)) dir = path.dirname(dir); return fs.statSync(dir).dev; };
const describe = (home, models = path.join(home, "models")) => ({
  home, free: freeSpace(home), keepFree: KEEP_FREE, models, modelsFree: freeSpace(models), oneDisk: device(home) === device(models), usual: models === path.join(home, "models"),
  parts: LIST.map(p => ({ id: p.id, name: p.name, about: p.about, needed: p.needed, on: p.needed || !!p.on, licence: p.licence, from: p.from, installed: has(home, p, models),
    unsupported: p.glibc && glibc() < p.glibc ? "Needs a newer Linux (Ubuntu 24.04, Debian 13, Fedora 39 or later)" : "",
    download: p.files.reduce((a, f) => a + f.size, 0), disk: p.files.reduce((a, f) => a + (f.unpacked || f.size), 0),
    files: p.files.map(f => ({ name: decodeURIComponent(path.basename(f.url)), url: f.url, why: f.why, found: f.unpack ? "" : right(place(home, models, f), f) ? place(home, models, f) : elsewhere(home, f, models), model: f.to.startsWith("models/"), to: place(home, models, f), size: f.size, disk: f.unpacked || f.size })) })) });

const run = (cmd, args) => new Promise((ok, no) => {
  const c = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); let out = "";
  c.stdout.on("data", d => out += d); c.stderr.on("data", d => out += d);
  c.on("error", no); c.on("close", code => code ? no(new Error(out.trim().slice(-300) || `${path.basename(cmd)} failed`)) : ok(out));
});
const hash = (file) => new Promise((ok, no) => { const h = crypto.createHash("sha256"); fs.createReadStream(file).on("data", d => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });

async function download(f, file, get, signal, tick) {
  let tries = 0;
  for (;;) {
    let have = fs.existsSync(file) ? fs.statSync(file).size : 0;
    if (have > f.size) { fs.rmSync(file); have = 0; }
    if (have === f.size) return;
    try {
      const r = await get(f.url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal });
      if (!r.ok) throw Object.assign(new Error(`the server answered ${r.status}`), { fatal: r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 });
      if (r.status !== 206) have = 0;                       // the server started over
      const out = fs.openSync(file, have ? "a" : "w");
      try {
        for await (const b of r.body) {
          have += b.length; if (have > f.size) throw Object.assign(new Error("the file is bigger than it should be"), { fatal: true });
          fs.writeSync(out, b); tries = 0; tick(have);
        }
      } finally { fs.closeSync(out); }
      if (have === f.size) return;
      throw new Error("the connection was cut");
    } catch (e) {
      if (signal.aborted) throw new Stopped("stopped");
      if (e.fatal || e.code === "ENOSPC") throw new Error(e.code === "ENOSPC" ? "The disk is full" : `${path.basename(f.to)}: ${e.message}`);
      if (++tries > 6) throw new Error("The connection was lost. Check your internet and try again; it continues where it stopped");
      await new Promise(ok => { const t = setTimeout(ok, 1000 * 2 ** (tries - 1)); signal.addEventListener("abort", () => { clearTimeout(t); ok(); }, { once: true }); });
      if (signal.aborted) throw new Stopped("stopped");
    }
  }
}

async function unpack(f, file, home) {
  const to = path.join(home, f.to), fresh = to + ".new";
  fs.rmSync(fresh, { recursive: true, force: true }); fs.mkdirSync(fresh, { recursive: true });
  if (f.unpack === "tar") await run("tar", ["-xzf", file, "-C", fresh, `--strip-components=${f.strip || 0}`, "--no-same-owner"]);
  else {
    const py = "import sys,zipfile,os\nz=zipfile.ZipFile(sys.argv[1]);z.extractall(sys.argv[2])\n[os.chmod(os.path.join(sys.argv[2],i.filename),0o755) for i in z.infolist() if not i.is_dir()]";
    await run(path.join(home, "engines/python/bin/python3.12"), ["-I", "-c", py, file, fresh]);
  }
  fs.rmSync(to, { recursive: true, force: true }); fs.renameSync(fresh, to);
}

// Problems a computer can have with the engine, in words that help.
async function tryEngine(home) {
  try { await run(path.join(home, "engines/llama/llama-server"), ["--version"]); }
  catch (e) {
    const lib = (e.message.match(/(lib[\w+.-]+\.so[\d.]*)/) || [])[1];
    const pkg = { "libgomp.so.1": "libgomp1", "libssl.so.3": "libssl3", "libcrypto.so.3": "libssl3" }[lib];
    throw new Error(/GLIBC|GLIBCXX/.test(e.message) ? "This Linux is too old for the AI engine. It needs Ubuntu 22.04, Debian 12, Fedora 36 or later" : lib ? `Your system is missing ${lib}. Install the package ${pkg || "that has it"} and try again` : `The AI engine couldn't start: ${e.message}`);
  }
}

async function install(home, ids, { get, signal, progress, models = path.join(home, "models") }) {
  const want = LIST.filter(p => (p.needed || ids.includes(p.id)) && !has(home, p, models));
  const total = want.reduce((a, p) => a + p.files.reduce((b, f) => b + f.size, 0), 0);
  if (want.some(p => p.files.some(f => f.to.startsWith("models/"))) && models !== path.join(home, "models") && !fs.existsSync(models)) throw new Error(`The folder for models isn't there: ${models}. Is its drive connected?`);
  // Downloads wait in the app's folder until they're checked, so a second disk needs its own room for the finished file.
  const one = device(home) === device(models), need = { home: 0, models: 0 };
  for (const p of want) for (const f of p.files) { const m = f.to.startsWith("models/"), n = (f.unpacked || f.size) + (f.unpack ? f.size : 0); if (m && right(place(home, models, f), f)) continue; if (m && !one) { need.models += n; need.home = Math.max(need.home, f.size); } else need.home += n; }
  for (const [k, dir] of [["home", home], ["models", models]]) if (need[k] && need[k] + KEEP_FREE > freeSpace(dir)) throw new Error(`Not enough space in ${dir}: this needs ${(need[k] / 1e9).toFixed(1)} GB plus a 2 GB reserve, and ${(freeSpace(dir) / 1e9).toFixed(1)} GB is free`);
  const tmp = path.join(home, "downloads"); fs.mkdirSync(tmp, { recursive: true });
  let before = 0, mark = Date.now(), seen = 0, rate = 0;
  for (const p of want) {
    for (const f of p.files) {
      const say = (stage, got) => progress({ part: p.id, stage, got: before + got, total, rate });
      const end = place(home, models, f), file = path.join(tmp, f.sha256.slice(0, 16) + ".part");
      if (!f.unpack && fs.existsSync(end)) {
        if (!right(end, f)) throw new Error(`There's already another file called ${path.basename(end)} in ${path.dirname(end)}. Move it away or choose another folder`);
        before += f.size; continue;
      }
      const mine = f.unpack ? "" : elsewhere(home, f, models);
      if (mine) {
        say("Checking", 0);
        if (await hash(mine) === f.sha256) { if (signal.aborted) throw new Stopped("stopped"); fs.mkdirSync(path.dirname(end), { recursive: true }); await bring(mine, end); before += f.size; seen = 0; continue; }
      }
      let last = 0; say("Downloading", 0);
      await download(f, file, get, signal, got => {
        const now = Date.now(); if (now - last < 250) return; last = now;
        if (now - mark > 1000) { const r = (before + got - seen) / (now - mark) * 1000; rate = seen && r > 0 ? rate * .6 + r * .4 : rate; seen = before + got; mark = now; }
        say("Downloading", got);
      });
      say("Checking", f.size);
      if (await hash(file) !== f.sha256) { fs.rmSync(file); throw new Error(`${p.name}: the download was damaged or isn't the expected file, so it was deleted. Try again`); }
      if (signal.aborted) throw new Stopped("stopped");
      say("Unpacking", f.size);
      if (f.unpack) { await unpack(f, file, home); fs.rmSync(file); }
      else { fs.mkdirSync(path.dirname(end), { recursive: true }); try { fs.renameSync(file, end); } catch (e) { if (e.code !== "EXDEV") throw e; await fs.promises.copyFile(file, end + ".new"); fs.renameSync(end + ".new", end); fs.rmSync(file); } }
      before += f.size;
    }
    if (p.id === "llama") await tryEngine(home);
    progress({ part: p.id, stage: "Installed", got: before, total, rate, finished: true });
  }
}
module.exports = { elsewhere, LIST, describe, missing, install, Stopped, has };
