/* Loaded after the app: the prompts under the message box, and the strip that says what this is. */
(() => {
  const ASK = [["Make a website", "Make a website for my pottery class, Clay Tuesdays. Tuesdays at 6 pm in Fort Kochi, ₹800 per session. Clay and tools are included."], ["Reply to Meera", "Reply to Meera’s email: one o’clock works, and please bring the photos."], ["Chart my steps", "Here are my steps: Mon 8123, Tue 10450, Wed 6789, Thu 12034, Fri 9120. Chart them and give me the average."], ["Search my notes", "What did I write down about the garden?"], ["Set a reminder", "Remind me on Friday at 10 am to call the electrician."]];
  const send1 = (t) => { if (controller) return; $("input").value = t; autosize(); send(); };
  $("starters").replaceChildren(...ASK.map(([t, x]) => { const b = el("button"); b.type = "button"; b.textContent = t; b.title = x; b.onclick = () => send1(x); return b; }));
  if (typeof setGroup === "function") setGroup("gmail", true);
  window.checkForUpdate = () => {}; loadLaptopSkills = async () => { laptopSkills = []; };
  const pages = { chat: () => $("chatNav").click(), overview: () => wsGo.open("overview"), calendar: () => wsGo.open("calendar"), inbox: () => wsGo.open("inbox"), notes: () => wsGo.open("notes"), scheduled: () => wsGo.open("tasks"), models: () => wsGo.models("mine"), compare: () => { wsGo.models("compare"); setTimeout(fillAsk, 250); }, apps: () => wsGo.open("market") };
  const fillAsk = () => { const q = document.querySelector('#ws textarea[aria-label="Question"]'); if (q && !q.value) { q.value = "Explain what inflation is to a 12-year-old, with an example from an Indian market."; q.dispatchEvent(new Event("input", { bubbles: true })); } };
  new MutationObserver(fillAsk).observe($("ws"), { childList: true, subtree: true });
  window.demoGo = (p) => { if (pages[p]) pages[p](); };
  addEventListener("message", (e) => { if (e.source === parent && e.data && typeof e.data.demo === "string") demoGo(e.data.demo); });
  const askIt = (n) => { if (!ASK[n] || controller) return; demoGo("chat"); newChat(); send1(ASK[n][1]); };
  addEventListener("message", (e) => { if (e.source === parent && e.data && Number.isInteger(e.data.ask)) askIt(e.data.ask); });
  if (parent !== window) { document.documentElement.classList.add("framed"); parent.postMessage({ demo: "ready" }, "*"); }
  else { const h = location.hash.slice(1); if (/^ask\d$/.test(h)) askIt(+h[3]); else if (h) demoGo(h); }
  document.querySelector("#demoAgain").onclick = () => location.reload();
})();
