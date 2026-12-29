/* Sealed frames for pages and widgets the model writes, a sealed place to run small programs, and sums without running text as code. */
const sealedNow = new Map();                                 // frame -> { html, box }
/* Runs inside the frame before the page's own scripts: reports height and problems, and gives it a storage that is forgotten. */
function sealedStart() {
  const say = (m) => parent.postMessage(m, "*"), seen = new Set(), bad = (t) => { t = String(t).slice(0, 300); if (seen.has(t) || seen.size > 5) return; seen.add(t); say({ sealed: "error", text: t }); };
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) { try { delete window[k]; } catch {} }
  const store = () => { const d = new Map(); return { getItem: (k) => d.has(String(k)) ? d.get(String(k)) : null, setItem: (k, v) => { d.set(String(k), String(v)); }, removeItem: (k) => { d.delete(String(k)); }, clear: () => d.clear(), key: (i) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };
  for (const k of ["localStorage", "sessionStorage"]) { const s = store(); try { Object.defineProperty(window, k, { get: () => s, configurable: true }); } catch {} }
  addEventListener("error", (e) => { if (e.message) bad(e.message + (e.lineno ? ` (line ${e.lineno})` : "")); });
  addEventListener("unhandledrejection", (e) => bad(e.reason && e.reason.message || e.reason));
  addEventListener("securitypolicyviolation", (e) => { if (/^https?:|^wss?:/.test(e.blockedURI)) say({ sealed: "blocked", text: e.blockedURI.slice(0, 200) }); });
  const size = () => { if (document.documentElement) say({ sealed: "size", h: Math.ceil(document.documentElement.scrollHeight) }); };
  addEventListener("DOMContentLoaded", () => { new ResizeObserver(size).observe(document.documentElement); size(); }); addEventListener("load", () => {
    size(); const r = document.querySelector("input[type=range]"); if (r) setTimeout(() => r.dispatchEvent(new Event("input", { bubbles: true })), 0);      // many widgets only work out their result once a slider moves
  });
}
let chartLib = null;
/* Models often add Chart.js from the internet. The app has its own copy, so use that. */
async function sealedHTML(html) {
  if (/<script[^>]+src=["'][^"']*chart(\.umd)?(\.min)?\.js|<script[^>]+src=["'][^"']*npm\/chart\.js/i.test(html)) {
    chartLib = chartLib || (await (await fetch("/vendor/chart.umd.min.js")).text()).replace(/<\/script/gi, "<\\/script"); let used = false;
    html = html.replace(/<script[^>]+src=["'][^"']*(?:chart(?:\.umd)?(?:\.min)?\.js|npm\/chart\.js)[^"']*["'][^>]*>\s*<\/script>/gi, () => used ? "" : (used = true, `<script>${chartLib}</script>`));
  }
  const start = `<script>(${sealedStart})()</script>`, m = html.match(/^\s*(<!doctype[^>]*>)?\s*(<html[^>]*>)?\s*(<head[^>]*>)?/i)[0];
  return (/doctype/i.test(m) ? m : "<!DOCTYPE html>" + m) + start + html.slice(m.length);
}
function sealedFrame(html, cls, box) {
  const f = document.createElement("iframe"); f.className = cls; f.setAttribute("sandbox", "allow-scripts allow-forms"); f.setAttribute("allow", ""); f.referrerPolicy = "no-referrer"; f.title = "Page made by the model"; f.src = "/frame.html"; sealedNow.set(f, { html, box }); return f;
}
addEventListener("message", async (e) => {
  if (!e.data || !e.data.sealed) return;
  for (const [f, x] of sealedNow) {
    if (f.contentWindow !== e.source) { if (!f.isConnected && !f.contentWindow && x.sent) sealedNow.delete(f); continue; }
    if (e.data.sealed === "ready") { x.sent = true; const html = await sealedHTML(x.html); if (f.contentWindow) f.contentWindow.postMessage({ html }, "*"); }      // the frame has no address of its own, so "*" is the only choice; it goes to this window only
    else if (e.data.sealed === "size" && f.classList.contains("viz-frame")) f.style.height = Math.min(900, Math.max(80, +e.data.h || 0)) + "px";
    else if (e.data.sealed === "error" || e.data.sealed === "blocked") sealedNote(f, x, e.data);
    return;
  }
});
/* One line under the frame when the page has a fault, with a button that asks the model to repair it. */
function sealedNote(f, x, d) {
  if (!x.box || x.box.querySelector(":scope > .sealed-note")) return; const net = d.sealed === "blocked", n = el("div", "sealed-note"); n.setAttribute("role", "status");
  n.append(el("span", null, net ? "This page tried to load something from the internet, which is blocked here, so part of it may be missing." : `This page has a fault: ${String(d.text || "").slice(0, 160)}`));
  n.append(btn("Ask for a fix", "", () => { if (controller) return; $("input").value = net ? `The page you made needs ${String(d.text).slice(0, 160)}, but it has no internet. Make it again with everything inside the page.` : `The page you made has this error: ${String(d.text).slice(0, 200)}. Please fix it.`; autosize(); send(); })); f.after(n);
}
/* A small JavaScript program, run in a sealed frame's worker and stopped after a few seconds. */
function runSealed(code, ms = 5000) {
  return new Promise((done) => {
    const id = Math.random().toString(36).slice(2), f = document.createElement("iframe"); f.hidden = true; f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("allow", ""); f.src = "/frame.html";
    const end = (r) => { clearTimeout(t); removeEventListener("message", got); f.remove(); done(r); }, t = setTimeout(() => end({ error: `Stopped: it ran longer than ${ms / 1000} seconds` }), ms + 1500);
    const worker = `const out=[];let n=0;const show=(v)=>typeof v==="string"?v:v===undefined?"undefined":(()=>{try{return JSON.stringify(v,(k,x)=>typeof x==="bigint"?String(x):x instanceof Map?[...x]:x instanceof Set?[...x]:x)}catch{return String(v)}})();const put=(...a)=>{const s=a.map(show).join(" ");n+=s.length;if(n<6000)out.push(s)};console.log=console.info=console.warn=console.error=console.table=put;onmessage=async(e)=>{let v;try{v=await(0,eval)(e.data);postMessage({out,value:v===undefined?undefined:show(v).slice(0,4000)})}catch(x){postMessage({out,error:x.name+": "+x.message})}}`;
    const page = `<script>const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:"text/javascript"})));const say=(r)=>parent.postMessage({ran:${JSON.stringify(id)},r},"*");const t=setTimeout(()=>{w.terminate();say({error:"Stopped: it ran longer than ${ms / 1000} seconds"})},${ms});w.onmessage=(e)=>{clearTimeout(t);w.terminate();say(e.data)};w.onerror=(e)=>{clearTimeout(t);say({error:e.message||"it couldn't start"})};w.postMessage(${JSON.stringify(String(code)).replace(/</g, "\\u003c")})</script>`;
    const got = (e) => { if (e.source !== f.contentWindow || !e.data) return; if (e.data.sealed === "ready") f.contentWindow.postMessage({ html: page.replace(/<(?=\/script>[^]*<\/script>$)/, "\\u003c") }, "*"); else if (e.data.ran === id) end(e.data.r || { error: "no result" }); };
    addEventListener("message", got); document.body.append(f);
  });
}
/* Works out a sum by reading it, never by running it. Numbers, + - * / ^ %, brackets, lists and the named functions given. */
const MATHS = { sqrt: Math.sqrt, cbrt: Math.cbrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, log: Math.log10, log10: Math.log10, log2: Math.log2, ln: Math.log, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, exp: Math.exp, pow: Math.pow,
  round: (x, d = 0) => { const k = 10 ** d; return Math.round((x + Number.EPSILON) * k) / k; }, min: (...a) => Math.min(...a.flat()), max: (...a) => Math.max(...a.flat()), sum: (...a) => a.flat().reduce((x, y) => x + y, 0), avg: (...a) => { a = a.flat(); return a.reduce((x, y) => x + y, 0) / a.length; }, mod: (a, b) => a % b };
function sums(text, fns, names = {}) {
  const s = String(text).replace(/\*\*/g, "^").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-"), t = s.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z_]+\d*|[-+*/^%(),[\]]/gi) || []; let i = 0;
  if (t.join("") !== s.replace(/\s+/g, "")) throw new Error("not a sum"); if (t.length > 4000) throw new Error("too long");
  const eat = (x) => { if (t[i] !== x) throw new Error(`expected ${x}`); i++; }, list = (end) => { const a = []; if (t[i] !== end) { a.push(add()); while (t[i] === ",") { i++; a.push(add()); } } eat(end); return a; };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const atom = () => { const x = t[i++]; if (x === undefined) throw new Error("it ends too early"); if (/^[\d.]/.test(x)) return parseFloat(x); if (x === "(") { const v = add(); eat(")"); return v; } if (x === "[") return list("]"); if (own(fns, x) && t[i] === "(") { i++; return fns[x](...list(")")); } if (own(names, x)) return names[x]; throw new Error(`don't know "${x}"`); };
  const starts = (x) => x !== undefined && /^[\d.a-z_([]/i.test(x);
  const post = () => { let v = atom(); while (t[i] === "%" && !starts(t[i + 1])) { i++; v = v / 100; } return v; };                    // 18% is 0.18; 17 % 5 is what's left over
  const pow = () => { const b = post(); if (t[i] !== "^") return b; i++; return b ** un(); }, un = () => t[i] === "-" ? (i++, -un()) : t[i] === "+" ? (i++, un()) : pow();
  const mul = () => { let v = un(); for (;;) { if (t[i] === "*") { i++; v *= un(); } else if (t[i] === "/") { i++; v /= un(); } else if (t[i] === "%") { i++; v %= un(); } else return v; } };
  function add() { let v = mul(); while (t[i] === "+" || t[i] === "-") v = t[i++] === "+" ? v + mul() : v - mul(); return v; }
  const v = add(); if (i < t.length) throw new Error(`didn't expect "${t[i]}"`); return v;
}
function calc(expr) {
  const x = String(expr).toLowerCase().replace(/math\./g, "").replace(/(\d),(?=\d{2,3}(?:\D|$))/g, (m, d, at, all) => /[a-z]\s*\([^)]*$/.test(all.slice(0, at)) ? m : d).replace(/[₹$€£]|\brs\.?/g, "").replace(/(\d+(?:\.\d+)?)\s*%\s*of\b/g, "($1/100)*").replace(/=\s*$/, "").trim();
  try { const v = sums(x, MATHS, { pi: Math.PI, e: Math.E }); return typeof v !== "number" ? "invalid expression" : Number.isFinite(v) ? +v.toPrecision(15) : String(v); } catch (e) { return "invalid expression: " + e.message; }
}

/* Small models leave tags open or write a bare "&" in drawings. The browser's forgiving HTML reader closes them; nothing in it runs or loads. */
function mendSVG(src) {
  const s = String(src), good = new DOMParser().parseFromString(s, "image/svg+xml"); if (!good.querySelector("parsererror") && /xmlns=/.test(s)) return s;
  const svg = new DOMParser().parseFromString(s, "text/html").querySelector("svg"); if (!svg) return s; svg.querySelectorAll("script, foreignObject").forEach(x => x.remove()); return new XMLSerializer().serializeToString(svg);
}
