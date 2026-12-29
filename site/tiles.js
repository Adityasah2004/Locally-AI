// The tiles you can use. Everything here is written in advance: no AI runs on this page.
(() => {
  const $ = (id) => document.getElementById(id), still = matchMedia("(prefers-reduced-motion: reduce)"), wait = (ms) => new Promise((r) => setTimeout(r, still.matches ? 0 : ms));
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const fill = (input) => input.style.setProperty("--p", (input.value - input.min) / (input.max - input.min) * 100 + "%");

  /* ----- a job, the model that takes it, and what it does ----- */
  const NAME = { fast: "Qwen3.5 4B", think: "gpt-oss 20B", code: "Qwen2.5 Coder 7B", vision: "Gemma 4 E4B" };
  const JOBS = {
    mail: ["fast", "for a quick everyday request", ["Searched your mail for Meera", 'Read "Lunch tomorrow?"', "Wrote a reply"], () => {
      const box = [el("p", "", el("b", "", "To Meera")), el("p", "", "One o'clock works for me. Please bring the photos.")], row = el("p", "row");
      for (const [label, cls, done] of [["Send", "button dark", "Sent to Meera."], ["Don't send", "button quiet", "Not sent."]]) { const b = el("button", cls, label); b.type = "button"; b.onclick = () => row.replaceChildren(el("b", "", done)); row.append(b); }
      return [...box, row];
    }],
    code: ["code", "because it looks like code", ["Read your script", "Found the line that fails"], () => [el("pre", "", el("code", "", el("del", "", "for i in range(1, len(rows)):"), "\n", el("ins", "", "for i in range(len(rows)):"))), el("p", "", "The loop started at 1, so it skipped the first row.")]],
    photo: ["vision", "because there is a picture attached", ["Looked at the photo"], () => [el("p", "", "Green Leaf Stores, 27 December"), el("p", "big", "₹1,240"), el("p", "", "Rice 620, oil 410, tea 210.")]],
    puzzle: ["think", "because it needs step-by-step reasoning", ["Thought it through"], () => [el("p", "", el("b", "", "Three switches downstairs, one bulb upstairs. You may go up once.")), el("p", "", "Turn on the first for ten minutes, then turn it off and turn on the second. Go up. If the bulb is lit it's the second, if it's warm it's the first, and if it's cold it's the third.")]],
    brief: ["fast", "for a quick everyday request", ["Made a scheduled job"], () => [el("p", "", el("b", "", "Morning briefing")), el("p", "big", "Every day, 8:00"), el("p", "", "Today's events, what is due, and news on your topics.")]],
  };
  const chips = [...document.querySelectorAll("[data-job]")], dock = [...document.querySelectorAll(".dock li")]; let turn = 0;
  async function run(id) {
    const mine = ++turn, [model, why, steps, result] = JOBS[id], on = () => mine === turn;
    chips.forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.job === id)));
    $("trace").replaceChildren(); $("result").replaceChildren(); $("why").textContent = ""; dock.forEach((d) => d.classList.remove("on"));
    await wait(250); if (!on()) return;
    dock.find((d) => d.dataset.m === model).classList.add("on"); $("why").textContent = `Auto picked ${NAME[model]} ${why}.`;
    for (const s of steps) { await wait(600); if (!on()) return; $("trace").append(el("li", "", s)); }
    await wait(500); if (on()) $("result").replaceChildren(...result());
  }
  chips.forEach((c) => c.addEventListener("click", () => run(c.dataset.job))); run("mail");

  /* ----- models from four apps move into one list ----- */
  const piles = $("piles"), find = $("find"), items = [...piles.querySelectorAll("li")], home = items.map((i) => i.parentNode), one = el("ul", "one"); let joined = false;
  items.forEach((i, n) => i.append(el("em", "", home[n].parentNode.dataset.from)));
  find.hidden = false; find.addEventListener("click", () => {
    const from = items.map((i) => i.getBoundingClientRect()); joined = !joined;
    if (joined) { one.append(...items); piles.append(one); } else { items.forEach((i, n) => home[n].append(i)); one.remove(); }
    piles.classList.toggle("joined", joined); find.textContent = joined ? "Put them back" : "Find my models"; $("found").textContent = joined ? "6 models, 32 GB, no second copies." : "";
    if (!still.matches) items.forEach((i, n) => { const r = i.getBoundingClientRect(); i.animate([{ transform: `translate(${from[n].left - r.left}px, ${from[n].top - r.top}px)` }, { transform: "none" }], { duration: 520, delay: n * 35, easing: "cubic-bezier(.77, 0, .175, 1)", fill: "backwards" }); });
  });

  /* ----- the setup guide's own estimate: tools/advisor.py, fit() ----- */
  const GB = 1e9, GIB = 2 ** 30, CARD = [0, 4, 6, 8, 12, 16, 24], KEEP = 1.45 * GB;
  const MODELS = [["Qwen3.5 0.8B", "Quick tasks", 532517120, 1], ["Qwen3.5 2B", "Quick tasks", 1280835840, 1], ["Qwen3.5 4B", "Everyday chat", 2740937888, 1], ["Qwen3.5 9B", "Everyday chat", 5680522464, 1], ["Qwen3.8 27B", "Everyday chat", 16564000000, 1], ["gpt-oss 20B", "Hard questions", 12109566624, .2], ["Qwen3-VL 4B", "Pictures", 3333281312, 1], ["Gemma 4 E4B", "Pictures", 5967000000, 1], ["Qwen2.5 Coder 7B", "Coding", 4683073536, 1], ["Qwen3 Coder 30B", "Coding", 18556686912, .11]];
  function grade(size, active, vram, ram) {
    const most = Math.max(0, vram - KEEP) + Math.max(0, ram - Math.min(7 * GB, Math.max(3.5 * GB, .48 * ram))); if (size > most) return "Too big";
    const card = Math.min(size, Math.max(0, vram - KEEP)), share = active < 1 ? Math.min(1, active * 1.4) : 1, quick = vram ? Math.min(1, 4.3 * GIB / vram) : 1;
    const speed = 1 / ((card * .0203 * quick + (size - card) * .041) / GB * share); return speed >= 13 ? "Fast" : speed >= 5.5 ? "Good" : "Slow";
  }
  window.fitGrade = grade;
  const vram = $("vram"), rows = MODELS.map(([name, use]) => { const g = el("em"); const li = el("li", "", el("b", "", name), el("span", "", use), g); $("fits").append(li); return [li, g]; });
  function fit() {
    const v = CARD[vram.value], r = +document.querySelector("[name=ram]:checked").value; fill(vram);
    $("vramOut").textContent = v ? v + " GB" : "No card"; vram.setAttribute("aria-valuetext", v ? v + " GB" : "No graphics card");
    MODELS.forEach(([, , size, active], n) => { const g = grade(size, active, v * GIB, r * GIB); rows[n][1].textContent = g; rows[n][0].dataset.g = g; });
  }
  vram.addEventListener("input", fit); document.querySelectorAll("[name=ram]").forEach((x) => x.addEventListener("change", fit)); fit();

  /* ----- the blind vote ----- */
  const both = [...document.querySelectorAll("[data-pick]")], REAL = ["Qwen3.5 9B", "Qwen3.5 4B"];
  both.forEach((b, n) => b.addEventListener("click", () => {
    both.forEach((x, i) => { x.querySelector(".who").textContent = REAL[i]; x.classList.toggle("won", i === n); });
    $("vote").textContent = `You chose ${REAL[n]}. In the app, that vote moves it up your ranking.`;
  }));

  /* ----- a day ----- */
  const hour = $("hour"), events = [...$("events").children];
  const day = () => { const t = +hour.value, s = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; fill(hour); $("clock").textContent = s; hour.setAttribute("aria-valuetext", s); const past = events.filter((e) => +e.dataset.t <= t); events.forEach((e) => { e.classList.toggle("past", past.includes(e)); e.classList.toggle("now", e === past.at(-1)); }); };
  hour.addEventListener("input", day); day();

  /* ----- the same question with and without a program: both answers are in make/benchmark/results.json ----- */
  $("tool").addEventListener("change", (e) => { const y = e.target.checked; $("answer").replaceChildren(el("b", "", y ? "106" : "77"), el("span", "", y ? "Right, in 5 seconds" : "Wrong, in 15 seconds")); $("answer").classList.toggle("wrong", !y); });

  /* ----- what you need, and which app has it ----- */
  const table = document.querySelector("#versus table"), lines = [...table.tBodies[0].rows], apps = [...table.tHead.rows[0].cells].slice(1), title = apps.map((a) => a.textContent), NEED = ["Blind comparison", "Picks the model", "Calendar", "Mail", "Notes", "Scheduled jobs", "Asks first", "Windows or Mac", "Shared server"], want = new Set();
  const count = apps.map((a) => a.appendChild(el("span", "count"))), start = $("verdict").textContent, list = (a) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
  NEED.forEach((n, i) => { const b = el("button", "", n); b.type = "button"; b.setAttribute("aria-pressed", "false"); b.onclick = () => { want.has(i) ? want.delete(i) : want.add(i); b.setAttribute("aria-pressed", String(want.has(i))); choose(); }; $("needs").append(b); });
  $("needs").hidden = false;
  function choose() {
    const n = want.size, got = apps.map((_, a) => [...want].filter((i) => lines[i].cells[a + 1].dataset.h === "y").length), top = Math.max(...got), best = title.filter((_, a) => got[a] === top);
    lines.forEach((l, i) => { l.hidden = n > 0 && !want.has(i); }); count.forEach((c, a) => { c.textContent = n ? `${got[a]} of ${n}` : ""; }); apps.forEach((a, i) => a.classList.toggle("top", n > 0 && top > 0 && got[i] === top));
    $("verdict").textContent = !n ? start : !top ? "We didn't find that in any of them." : top === n ? `${list(best)} ${best.length > 1 ? "have" : "has"} ${n === 1 ? "this" : `all ${n}`}.` : `None of them has all ${n}. ${list(best)} ${best.length > 1 ? "have" : "has"} ${top}.`;
  }

  /* ----- what leaves the computer ----- */
  const sw = [...document.querySelectorAll("#leaves [data-to]")];
  sw.forEach((s) => s.addEventListener("change", () => { const on = sw.filter((x) => x.checked); $("sent").replaceChildren(...(on.length ? on.map((x) => el("li", "", el("b", "", x.dataset.to), el("span", "", x.dataset.what))) : [el("li", "none", el("b", "", "Nothing"), el("span", "", "Your models answer without a connection."))])); }));

  /* ----- the setup screens ----- */
  const strip = $("steps"), by = (d) => strip.scrollBy({ left: d * (strip.firstElementChild.offsetWidth + 16) * 2, behavior: still.matches ? "auto" : "smooth" }), edge = () => { $("prev").disabled = strip.scrollLeft < 8; $("next").disabled = strip.scrollLeft + strip.clientWidth > strip.scrollWidth - 8; };
  $("prev").addEventListener("click", () => by(-1)); $("next").addEventListener("click", () => by(1)); strip.addEventListener("scroll", edge, { passive: true }); addEventListener("resize", edge); edge();

  /* ----- the same request, made in the app and in a plain chat ----- */
  const made = JSON.parse($("made-data").textContent), now = { b: "dogs", s: "4b" };
  const showMade = () => {
    $("request").textContent = made.q[now.b];
    for (const [how, words] of [["app", "The page made in Locally AI"], ["plain", "The page made in a plain chat"]]) { const id = `${now.b}-${now.s}-${how}`, a = $("m-" + how); a.href = `pages/${id}.html`; a.firstElementChild.src = `img/pages/${id}.webp`; a.firstElementChild.alt = words; $("t-" + how).textContent = made.t[id] + " seconds"; }
    for (const x of document.querySelectorAll("#subjects button, #sizes button")) x.setAttribute("aria-pressed", String(x.dataset.b === now.b || x.dataset.s === now.s));
  };
  $("made").addEventListener("click", (e) => { const x = e.target.closest(".chips button"); if (!x) return; if (x.dataset.b) now.b = x.dataset.b; else now.s = x.dataset.s; showMade(); });

  /* ----- pictures, voice and memory: all made by the app, see make/senses ----- */
  const real = JSON.parse($("senses-data").textContent), press = (sel, key, on) => document.querySelectorAll(sel).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[key] === on)));
  const ALT = { boat: "A paper boat on a wet street, with its reflection in a puddle", tea: "A watercolour of a hill town above tea gardens", poster: "A poster of a loaf of bread with the words Open Sunday", fox: "A clay fox reading a small book under a lamp" };
  $("draw").addEventListener("click", (e) => { const k = e.target.dataset.pic; if (!k) return; $("drawn").src = `img/made/${k}.webp`; $("drawn").alt = ALT[k]; $("prompt").textContent = real.pictures[k].prompt; press("[data-pic]", "pic", k); });

  const clip = $("clip"), listen = $("listen"); let lang = "en", bars = [], frame = 0;
  const mark = () => { const p = clip.duration ? clip.currentTime / clip.duration : 0; bars.forEach((b, i) => b.classList.toggle("past", i / bars.length < p)); if (!clip.paused) frame = requestAnimationFrame(mark); };
  const state = () => { const on = !clip.paused && !clip.ended; listen.classList.toggle("playing", on); listen.setAttribute("aria-label", on ? "Pause" : "Play"); cancelAnimationFrame(frame); mark(); };
  const speak = (l) => { lang = l; clip.pause(); clip.src = `sound/${l}.mp3`; const v = real.voice[l]; for (const [id, text] of [["spoken", v.text], ["heard", v.heard]]) { $(id).textContent = text; $(id).lang = l; } bars = v.peaks.map((h) => { const i = el("i"); i.style.setProperty("--h", h); return i; }); $("wave").replaceChildren(...bars); press("[data-lang]", "lang", l); };
  for (const ev of ["play", "pause", "ended"]) clip.addEventListener(ev, state);
  const play = () => clip.play().catch(() => {});
  listen.addEventListener("click", () => (clip.paused ? play() : clip.pause()));
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.lang !== lang) speak(b.dataset.lang); play(); })); speak("en");

  const facts = [...document.querySelectorAll("[data-fact]")], recall = () => { const r = $("reply"); r.textContent = real.answers[facts.map((f) => +f.checked).join("")]; r.classList.remove("new"); void r.offsetWidth; r.classList.add("new"); };
  facts.forEach((f) => f.addEventListener("change", recall)); if (facts.some((f, i) => f.checked !== (i === 0))) recall();

  /* ----- the sheet and the document ----- */
  const cells = [...document.querySelectorAll(".cells td[data-n]")], total = $("total"), number = (s) => parseFloat(s.replace(/[₹$,\s]/g, "")) || 0;
  const add = () => { total.textContent = cells.reduce((s, c) => s + number(c.firstChild.value), 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
  cells.forEach((c) => { const i = document.createElement("input"); i.value = c.textContent; i.inputMode = "decimal"; i.setAttribute("aria-label", c.parentNode.children[1].textContent + ", amount"); i.addEventListener("input", add); i.addEventListener("focus", () => i.select()); c.replaceChildren(i); });
  $("sheet-hint").prepend("Change an amount and the total follows. ");
  document.querySelectorAll("[data-file]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.file; document.querySelectorAll("[data-file]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("file-sheet").hidden = k !== "sheet"; $("file-doc").hidden = k !== "doc"; $("file-ask").textContent = $("file-ask").dataset[k]; $("file-note").textContent = $("file-note").dataset[k];
  }));

  /* ----- copy a command ----- */
  if (navigator.clipboard) document.querySelectorAll(".cmd").forEach((c) => { const b = el("button", "", "Copy"); b.type = "button"; b.onclick = async () => { try { await navigator.clipboard.writeText(c.querySelector("code").textContent); b.textContent = "Copied"; } catch { b.textContent = "Select it instead"; } setTimeout(() => { b.textContent = "Copy"; }, 1800); }; c.append(b); });
})();
