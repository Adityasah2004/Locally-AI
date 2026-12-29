/* Fewer made-up facts. For a factual question the app itself searches and reads before the model starts, then compares the numbers
   and names in the answer with what was read. Loaded before index.html's main script runs a chat; uses its helpers. */
const factsOn = () => LS("lai.facts", true);
const MATHY = (t) => { const n = (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).filter(x => !/^(1[5-9]|20)\d\d$/.test(x)); return n.length >= 2; };
const ASKS = /\b(who|whom|whose|when|where|which|what|how (many|much|old|tall|long|far|big|high|deep|fast)|name (the|a|an|one|two|three|four|five|\d+)|list (the|of|\d+)|tell me about|latest|current(ly)?|right now|today'?s|price|cost of|news|capital of|population|founded|invented|discovered|history of|facts?)\b|\b(kaun|kab|kahan|kitn[aei]|kya hai|kisne|kaunsa)\b|कौन|कब|कहाँ|कहां|कितन|क्या है|किसने/i;
const NOT_FACTS = /\b(my|mine|me|i|i'm|we|our|you|your|yourself)\b|\b(write|draft|rewrite|rephrase|poem|story|joke|caption|tweet|email|essay|letter|brainstorm|ideas?|suggest|roleplay|translate|summari[sz]e|proofread|fix|remember|remind)\b/i;
const POLITE = /^\s*(hey|hi|hello|ok|please|pls|can you|could you|tell me(?! about)|do you know|quickly|so)[,\s]+/i;
/* Is this a question about the world, rather than about the user, a sum, code or something to write? */
function asksFacts(text, m) {
  if (worksOut(text)) return false;                     // the answer can be calculated: nothing to look up
  let t = String(text || "").trim(); while (POLITE.test(t)) t = t.replace(POLITE, ""); if (t.length < 8 || t.length > 400) return false;
  if (m && ((m.images && m.images.length) || (m.docs && m.docs.length))) return false; if (/https?:|\bwww\./i.test(t) || RX.code.test(t) || RX.translate.test(t) || RX.make.test(t) || MATHY(t)) return false; return ASKS.test(t) && !NOT_FACTS.test(t.replace(/^tell me/i, ""));
}
const plain = (s) => String(s || "").toLowerCase().replace(/[’‘]/g, "'").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/(\d),(?=\d)/g, "$1");
const NAME_RX = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}'’.-]*[\p{L}](?:\s+(?:(?:of|the|de|and|bin|van)\s+)?\p{Lu}[\p{L}'’.-]*[\p{L}])+/gu;
const LEAD = new Set("the a an in on at it he she they this that these those what when where which who how why did does do is was are were name list his her their its after before during under by for from as and but however while although since if according also both".split(" "));
function names(text) {
  const out = []; for (const m of String(text).matchAll(NAME_RX)) { const w = m[0].replace(/['’]s\b/g, "").replace(/\s+/g, " ").split(" "); while (w.length && LEAD.has(w[0].toLowerCase())) w.shift(); if (w.filter(x => /^\p{Lu}/u.test(x)).length >= 2) out.push(w.join(" ")); } return [...new Set(out)];
}
/* The parts of each page that best match the question */
function bestParts(pages, question, budget) {
  const stop = new Set("the and for with that this what which from have about into their there does how why when where who are was were will name".split(" ")), q = [...new Set((plain(question).match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !stop.has(w)))], parts = [];
  pages.forEach((p, i) => { const t = p.text || ""; for (let k = 0; k * 650 < t.length; k++) parts.push({ i, k, text: t.slice(k * 650, k * 650 + 750) }); });
  const low = parts.map(p => plain(p.text)), df = {}; q.forEach(w => df[w] = low.filter(t => t.includes(w)).length || 1); parts.forEach((p, n) => p.score = q.reduce((s, w) => s + (low[n].includes(w) ? Math.log(1 + parts.length / df[w]) : 0), 0) - p.k * .02);
  let used = 0; const pick = new Set(); for (const p of [...parts].sort((a, b) => b.score - a.score)) { if (p.score <= 0 || used + p.text.length > budget) continue; pick.add(p); used += p.text.length; }
  return pages.map((_, i) => parts.filter(p => p.i === i && pick.has(p)).sort((a, b) => a.k - b.k).map(p => p.text.trim()).join(" … "));
}
/* What to search for: the question, plus the one before it when this one only says "it" or "they" */
function searchFor(list) { const u = list.filter(m => m.role === "user"), t = u[u.length - 1].content.trim(); let q = t; while (POLITE.test(q)) q = q.replace(POLITE, ""); if (u.length > 1 && (/\b(it|its|they|them|their|he|she|his|her|that|this|there)\b/i.test(q) || q.length < 25)) q = u[u.length - 2].content.slice(0, 120) + " " + q; return q.replace(/\s+/g, " ").slice(0, 220); }
async function lookUp(list, budget, step) {
  const query = searchFor(list), s1 = step("web_search", { query }), r = await runTool("web_search", { query, facts: true }); s1(r); const hits = (r.results || []).slice(0, 5); if (!hits.length) return { failed: true };
  const open = hits.filter(h => !walled(h.url) && !/\.(pdf|jpe?g|png)$|youtube\.com|reddit\.com/i.test(h.url)).slice(0, 3), got = await Promise.all(open.map(async h => { const done = step("open_url", { url: h.url }), t = await Promise.race([runTool("open_url", { url: h.url }), new Promise(ok => setTimeout(() => ok({ error: "This page took too long" }), 9000))]); done(t); return t; }));
  if (controller && controller.signal.aborted) { const e = new Error("stopped"); e.name = "AbortError"; throw e; }
  const pages = hits.map(h => { const k = open.indexOf(h); return { title: h.title, url: h.url, snippet: h.snippet, text: k >= 0 && got[k].text || "" }; }), parts = bestParts(pages, query, Math.max(1200, budget - hits.reduce((n, h) => n + Math.min(300, (h.snippet || "").length) + 120, 0)));
  const text = pages.map((p, i) => `[${i + 1}] ${p.title}\n${String(p.snippet || "").slice(0, 300)}${parts[i] ? "\n" + parts[i] : ""}`).join("\n\n"), all = plain(pages.map(p => `${p.title} ${p.snippet} ${p.text}`).join(" ")), missing = names(list[list.length - 1].content).filter(n => !all.includes(plain(n)) && plain(n).split(" ").some(w => w.length > 3 && !all.includes(w)));
  const note = `\n\nSources the app just looked up:\n\n${text}\n\n[Answer the question above using only these sources.${missing.length ? ` None of them mention ${missing.map(n => `"${n}"`).join(" or ")}, so it may not exist: say you found no record of it, and don't describe something similar as if it were the same.` : " If they don't contain the answer, or are about something else, say you couldn't find it."} Put the source number after each fact, like [1]. Don't add names, dates or numbers that aren't in the sources. If sources disagree, say so.]`;
  return { note, sources: pages.map(p => ({ title: p.title, url: p.url })), corpus: all };
}
/* Numbers and names in the answer that nothing read for it contains. A plain comparison, no model involved. */
function unsupported(answer, corpus) {
  const text = answer.replace(/```[\s\S]*?(```|$)/g, " ").replace(/\]\([^)]*\)/g, "]").replace(/https?:\S+/g, " ").replace(/\[\d+\]/g, " ").replace(/^\s*\d+[.)]\s/gm, " ").replace(/^#+ .*$/gm, " ").replace(/\*\*[^*\n]{1,60}:\*\*|\*\*[^*\n]{1,60}\*\*:/g, " ").replace(/[*_`]/g, ""), has = new Set((corpus.match(/\d+(?:\.\d+)?/g) || []).map(Number)), bad = []; let n = 0;
  for (const m of text.matchAll(/(?<![\p{L}\d])\d[\d,]*(?:\.\d+)?/gu)) { const raw = m[0].replace(/,$/, ""), v = Number(raw.replace(/,/g, "")); if (raw.length < 2) continue; n++; if (!has.has(v)) bad.push(raw); }
  for (const line of text.split(/\n|(?<=[.!?:;])\s+/)) for (const x of names(line)) { n++; if (plain(x).split(" ").some(w => w.length > 3 && !corpus.includes(w.replace(/[.'-]+$/, "")))) bad.push(x); }
  return { n, bad: [...new Set(bad)].slice(0, 12) };
}
/* Everything this answer could have drawn on. An earlier answer counts only if it passed its own check, so a made-up fact can't back itself up. */
function readFor(ai, list, extra) { const r = ai.steps.filter(s => s.result && !s.result.error && s.name !== "calculator"); return plain([extra || "", ...r.map(s => JSON.stringify(s.result)), ...list.filter(m => m !== ai && !m.error && (m.role === "user" || (m.check && m.check.looked && !m.check.bad.length))).map(m => m.content), ...list.flatMap(m => (m.docs || []).map(d => docText.get(d.id) || "")), new Date().toLocaleDateString("en-IN", { dateStyle: "full" })].join(" ")); }
function checkFacts(ai, list, extra, asked) {
  if (!factsOn() || !ai.content || ai.content === "*(stopped)*" || ai.gen) return; const looked = !!extra || ai.steps.some(s => /^(web_search|open_url|mcp_|browser_)/.test(s.name) && s.result && !s.result.error), q = asked ? asked.content : "";
  if (RX.code.test(q) || MATHY(q)) return; if (looked) { const r = unsupported(ai.content, readFor(ai, list, extra)); if (r.n) ai.check = { looked: true, ...r }; } else if (asksFacts(q, asked) || (asked && asked.lookup)) { const r = unsupported(ai.content, plain(q)); if (r.bad.length) ai.check = { looked: false, n: r.n, bad: [] }; }
}
/* Links for [1], marks on what wasn't found, and one line under the answer */
function paintFacts(d, m) {
  const body = d.querySelector(".md"), old = d.querySelector(".factline"); if (old) old.remove(); const bad = m.check && m.check.bad || [], src = m.sources || []; if (!m.check && !src.length) return;
  const esc1 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), rx = new RegExp([src.length ? "\\[(\\d+)\\]" : "", ...[...bad].sort((a, b) => b.length - a.length).map(b => /^\d/.test(b) ? `(?<![\\d.,])${esc1(b)}(?![\\d]|[.,]\\d)` : esc1(b))].filter(Boolean).join("|") || "$^", "g");
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest("pre, code, a, svg") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) {
    const t = n.data; let at = 0, f = null; for (const x of t.matchAll(rx)) { const s = x[1] && src[x[1] - 1]; if (x[1] && !s) continue; f = f || document.createDocumentFragment(); f.append(t.slice(at, x.index)); at = x.index + x[0].length; if (s) { const a = el("a", "cite", x[1]); a.href = s.url; a.target = "_blank"; a.rel = "noopener"; a.title = s.title; f.append(a); } else { const k = el("mark", "unsure", x[0]); k.title = "Not found in the pages that were read"; f.append(k); } } if (f) { f.append(t.slice(at)); n.replaceWith(f); }
  }
  if (!m.check) return; const l = el("div", "factline"), say = (cls, path, text) => { l.classList.add(cls); l.innerHTML = `<svg class="i" viewBox="0 0 24 24">${path}</svg>`; l.append(el("span", null, text)); };
  const WARN = '<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>'; if (!m.check.looked) { say("warn", WARN, "Written from the model's memory and not looked up, so it may be wrong."); const b = el("button", null, "Look it up"); b.onclick = () => { const i = current.messages.indexOf(m), u = current.messages[i - 1]; if (i < 1 || controller) return; u.lookup = true; retry(m); }; l.append(b); }
  else if (bad.length) say("warn", WARN, `Not found in the pages it read: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}. Check before using.`); else say("good", '<path d="M5 12l5 5L20 7"/>', "The names and numbers here appear in the pages it read.");
  d.querySelector(".md").after(l);
}
