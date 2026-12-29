// Walks through the app's pages: the pointer goes to the next item in the sidebar, clicks it, and the page changes.
// Plays only while it can be seen. Choosing a page yourself stops it. "Use the app" puts the real interface in its place, with made-up data.
(() => {
  const tour = document.getElementById("tour"), screen = tour.querySelector(".screen"), hand = tour.querySelector(".hand"), say = document.getElementById("say"), play = document.getElementById("play");
  const shots = [...screen.querySelectorAll("img")], tabs = [...tour.querySelectorAll(".tab")];
  const W = 1440, icon = (i) => [46, 96 + i * 58];                                    // the sidebar, measured in the app at 1440 x 900
  const look = [[820, 250], [620, 330], [560, 690], [900, 560], [330, 230], [1050, 420], [520, 330], [900, 470]];   // where the pointer rests on each page
  let at = 0, on = !matchMedia("(prefers-reduced-motion: reduce)").matches, seen = false, run = 0;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const point = ([x, y]) => { hand.style.setProperty("--x", x / W * 100); hand.style.setProperty("--y", y / W * 100); };

  async function show(i) {
    const next = shots[i]; next.loading = "eager"; await next.decode().catch(() => {});
    if (i !== at) { shots.forEach((s) => s.classList.remove("was")); shots[at].classList.replace("on", "was"); next.classList.add("on"); }
    shots.forEach((s, n) => n === i ? s.removeAttribute("aria-hidden") : s.setAttribute("aria-hidden", "true"));
    tabs.forEach((t, n) => t.setAttribute("aria-pressed", String(n === i))); say.textContent = tabs[i].dataset.say; at = i;
  }
  async function loop() {
    const mine = ++run, live = () => mine === run; tour.classList.toggle("touring", on);
    if (!on || !seen || document.hidden) return;
    shots.forEach((s) => { s.loading = "eager"; });
    point(look[at]); await wait(2200);
    while (live()) {
      const next = (at + 1) % shots.length;
      point(icon(next)); await wait(850); if (!live()) return;
      hand.classList.add("press"); await wait(130); hand.classList.remove("press"); if (!live()) return;
      await show(next); await wait(350); if (!live()) return;
      point(look[next]); await wait(2900);
    }
  }
  const names = ["chat", "overview", "calendar", "inbox", "notes", "scheduled", "models", "apps"], begin = document.getElementById("begin"), small = matchMedia("(max-width: 52rem)");
  let frame = null, ready = false, ask = null;
  const go = (i) => { if (ready) frame.contentWindow.postMessage({ demo: names[i] }, "*"); };
  function start(i) {
    set(false); at = i; frame = document.createElement("iframe"); frame.title = "Locally AI with made-up data"; frame.src = "demo/index.html"; ready = false;
    screen.classList.add("live"); screen.append(frame); play.lastElementChild.textContent = "Back to the tour"; mark(i); say.textContent = "Try the buttons under the message box, or look around.";
  }
  function stop() { frame.remove(); frame = null; ready = false; screen.classList.remove("live"); set(true); }
  const mark = (i) => tabs.forEach((t, n) => t.setAttribute("aria-pressed", String(n === i)));
  addEventListener("message", (e) => { if (frame && e.source === frame.contentWindow && e.data && e.data.demo === "ready") { ready = true; if (ask !== null) { frame.contentWindow.postMessage({ ask }, "*"); ask = null; } else if (at) go(at); } });
  begin.addEventListener("click", (e) => { if (!small.matches) { e.preventDefault(); start(at); frame.focus(); } });
  // a request from the page: open the demo and send it there
  document.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", () => {
    const n = +b.dataset.ask; if (small.matches) { location.href = "demo/index.html#ask" + n; return; }
    if (frame && ready) { at = 0; mark(0); frame.contentWindow.postMessage({ ask: n }, "*"); } else { ask = n; if (!frame) start(0); }
    screen.scrollIntoView({ block: "center" });
  }));
  const set = (v) => { on = v; play.classList.toggle("off", !v); play.lastElementChild.textContent = v ? "Pause" : "Play"; loop(); };
  const choose = (i) => { if (frame) { at = i; mark(i); say.textContent = tabs[i].dataset.say; go(i); } else { set(false); show(i); } };

  tabs.forEach((t, i) => {
    t.addEventListener("click", () => choose(i));
    const s = document.createElement("button"); s.type = "button"; s.className = "spot"; s.tabIndex = -1; s.setAttribute("aria-hidden", "true"); s.style.top = (72 + i * 58) / 9 + "%"; s.addEventListener("click", () => choose(i)); screen.append(s);
  });
  play.addEventListener("click", () => frame ? stop() : set(!on));
  document.addEventListener("visibilitychange", loop);
  new IntersectionObserver(([e]) => { if (e.isIntersecting !== seen) { seen = e.isIntersecting; loop(); } }, { threshold: .35 }).observe(screen);
  play.parentNode.hidden = false; set(on);
})();
