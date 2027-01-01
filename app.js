import { HandoffClassifier } from "./src/classifier.js";
import { createShop, hhmm, iso, addDays } from "./src/shop.js";
import { createAgent, sayDate } from "./src/agent.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CALLS = [
  ["Book a visit", ["Hi, can I book for tomorrow at 2 pm?", "60 minutes, please", "Sarah Lee", "070 5550 0101", "Yes, that's right"]],
  ["Ask for a person", ["I'd like to come in tomorrow", "Actually, can I talk to a real person?"]],
  ["Ask a medical question", ["I had knee surgery two weeks ago. Can I still get a massage?", "080 5550 0140"]],
  ["Get angry, never ask", ["I'd like tomorrow at two", "This is ridiculous, I said two o'clock", "You people never listen"]],
  ["Come today", ["Could I come in today at 4 pm?", "30 minutes", "Ben Carter", "080 5550 0110", "Yes"]],
  ["The calendar breaks", ["I'd like to book tomorrow at 2 pm for 30 minutes", "Nina Costa", "080 5550 0189", "Yes"], { fail: true }],
  ["日本語で予約", ["予約をお願いしたいんですが", "明日の午後2時で", "60分でお願いします", "佐藤です", "080-5550-0122です", "はい"]]
];
const WHY = { emergency: "someone may be in danger", human_requested: "the caller asked for a person", anger: "the caller is upset", complaint: "a complaint", out_of_scope: "only staff may answer this", not_resolved: "the agent is not solving it", not_understood: "the agent did not understand", change_booking: "a booking to change", booking_failed: "the calendar failed" };
const TOOL = { check_availability: "Looked at the calendar", create_booking: "Saved a booking", create_callback_request: "Saved a call-back", transfer_to_human: "Rang the shop", get_business_info: "Read the shop's facts" };
const NUMS = [
  ["46 of 46", "test calls that needed a person or a call-back reached one. On their first run it was 45."],
  ["25 of 30", "new calls, written after the earlier fixes, ended the right way on their first run. In the other 5 the agent rang the shop or got stuck. After fixes, 30."],
  ["94", "scripted calls in total, each written before it was run. 76 ended the right way on their first run."],
  ["0", "false promises spoken in those calls, even when the writer was told to promise too early."]
];
$("nums").innerHTML = NUMS.map(([a, b]) => `<div><b>${a}</b><p>${b}</p></div>`).join("");

let clf, shop, agent, track, log, turn, playing = 0, calmDay;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;

function bubble(cls, text) { const p = document.createElement("p"); p.className = cls; p.textContent = text; $("talk").append(p); $("talk").scrollTop = 1e6; }
function step(html, cls = "") { const li = document.createElement("li"); li.className = cls; li.innerHTML = html; $("steps").append(li); $("sp").scrollTop = 1e6; }
const plain = (o) => Object.entries(o).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join(" · ");

function show(events) {
  for (const e of events) {
    log.push({ at: new Date().toISOString(), turn, ...e });
    if (e.type === "say") { bubble("ag", e.text); speak(e.text); }
    else if (e.type === "decision") {
      const mark = track.at(-1);
      if (e.rule) { mark.hot = true; mark.label = "rule"; step(`Fixed rule heard “${esc(e.rule)}”`, "hot"); }
      else {
        const over = e.above && !e.usable; mark.hot = over; mark.label = e.score.toFixed(2);
        step(`Needs a person? ${e.score.toFixed(2)}${e.usable && e.above ? ", but it answers the question, so it is not counted" : over ? (e.action === "none" ? (events.some((x) => x.type === "handover") ? ". Over the line, and no help to the booking" : ". One signal. Listening for a second") : ". Yes") : ". Keep going"}<span class="meter ${over ? "over" : ""}"><i style="width:${Math.round(e.score * 100)}%"></i><u></u></span>`, over ? "hot" : "");
      }
    }
    else if (e.type === "tool") e.name !== "transfer_to_human" && step(`${TOOL[e.name]}<code>${esc(e.name)} · ${esc(plain(e.args))}</code>`);
    else if (e.type === "result") { if (e.name !== "transfer_to_human") step(e.error ? `It failed: ${esc(e.error)}` : `<code>result · ${esc(plain(e.result))}</code>`, e.error ? "hot" : ""); }
    else if (e.type === "promise") step(e.ok ? "Promise check: the record is there, so it may say this" : `Stopped before speaking: “${esc(e.blocked)}” No record yet`, e.ok ? "" : "hot");
    else if (e.type === "handover") { step(`Ringing the shop: ${WHY[e.reason]}<code>heard: ${esc(e.evidence)}</code>`, "hot"); track.push({ lane: 1, label: "ringing", hot: true }); }
    else if (e.type === "approval") { step("Waiting for staff to say yes", "hot"); track.push({ lane: 1, label: "staff yes?", hot: true }); }
    else if (e.type === "person") { step(esc(e.text)); track.at(-1).label = agent.state.mode === "person" ? "person" : e.text.includes("declined") ? "declined" : "approved"; if (agent.state.mode === "person") bubble("pn", "Hello, this is the shop. I have your call notes here. How can I help?"); else track.push({ lane: 0, label: "" }); }
    else if (e.type === "note") step(esc(e.text));
    else if (e.type === "outcome") {
      if (e.outcome === "callback_saved") track.push({ lane: 1, label: "call-back saved", note: true });
      if (e.outcome === "booking_saved") track.at(-1).end = "booked";
      if (e.outcome === "answered") track.at(-1).end = "answered";
    }
  }
  draw();
}
function desk() {
  const s = agent.state; let h;
  if (s.mode === "ringing") h = `<div class="ring"><p><b>The phone is ringing</b><br>Why: ${WHY[s.transfer.reason]}. The caller said: “${esc(s.transfer.heard)}”</p><button data-act="answer">Answer</button><button data-act="miss">Nobody answers</button></div>`;
  else if (s.mode === "approval") { const b = shop.bookings.find((x) => x.id === s.rec.booking_id); h = `<div class="ring ask"><p><b>Same-day booking. OK?</b><br>${esc(b.name)}, today ${hhmm(b.start)}, ${b.min} minutes</p><button data-act="approve">Yes</button><button data-act="decline">No</button></div>`; }
  else if (s.mode === "person") h = `<div class="quiet">You are on the line with the caller. The agent is quiet.</div>`;
  else h = `<div class="quiet">The phone is quiet. Relay Desk has the call.</div>`;
  $("desk").innerHTML = h;
  const own = shop.bookings.filter((b) => !b.sample && b.status !== "declined").at(-1);
  const d = own?.date || s.want.date || calmDay; const open = 600, px = 228 / 600;
  $("dayname").textContent = `Calendar, ${sayDate(d, "en", shop.now)}`;
  $("day").innerHTML = [10, 12, 14, 16, 18].map((x) => `<span style="top:${(x * 60 - open) * px}px">${x}:00</span>`).join("") +
    shop.bookings.filter((b) => b.date === d && b.status !== "declined").map((b) => `<div class="${b.sample ? "" : b.status === "confirmed" ? "new" : "wait"}" style="top:${(b.start - open) * px + 1}px;height:${Math.max(b.min * px - 2, 17)}px">${hhmm(b.start)} ${b.sample ? "sample booking" : `${esc(b.name)}, ${b.min} min`}</div>`).join("");
  $("cbs").innerHTML = shop.callbacks.map((c) => `<li><b>${esc(c.phone)}</b>${c.name ? ` ${esc(c.name)}` : ""}<br>${WHY[c.reason] || ""}</li>`).join("") || "<li>Nobody yet</li>";
  $("count").textContent = turn ? `${turn} ${turn === 1 ? "sentence" : "sentences"} heard` : "";
  const off = s.mode === "person" || s.done; $("say").disabled = $("send").disabled = $("mic").disabled = off;
  $("say").placeholder = off ? "The call is over. Start a new one" : "Say something as the caller";
}
function draw() {
  const svg = $("track"), W = svg.clientWidth, H = svg.clientHeight, x0 = 96, a = 44, b = H - 42;
  const n = Math.max(track.length, 7), gap = (W - x0 - 60) / (n - 1), X = (i) => x0 + 8 + i * gap, Y = (t) => (t.lane ? b : a);
  const rail = (y) => `<line x1="${x0}" x2="${W}" y1="${y}" y2="${y}" stroke="#161412" stroke-opacity=".28" stroke-width="2"/>`;
  let d = "", path = "";
  const main = track.filter((t) => !t.note);
  main.forEach((t, i) => { const x = X(track.indexOf(t)), y = Y(t); if (!i) d = `M${x0} ${y}L${x} ${y}`; else { const p = main[i - 1], px = X(track.indexOf(p)), m = (px + x) / 2; d += p.lane === t.lane ? `L${x} ${y}` : `C${m} ${Y(p)} ${m} ${y} ${x} ${y}`; } });
  path = `<path d="${d}" fill="none" stroke="#161412" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`;
  const dots = track.map((t, i) => {
    const x = X(i), y = Y(t); if (!t.label && !t.end && i) return "";
    const drop = t.note ? `<path d="M${X(i - 1)} ${a}C${X(i - 1) + gap / 2} ${a} ${x - gap / 2} ${b} ${x} ${b}" fill="none" stroke="#161412" stroke-width="3" stroke-dasharray="3 8" stroke-linecap="round"/>` : "";
    const r = t.lane ? 13 : 9, lab = t.label || "", last = i === track.length - 1 && i > n - 2;
    return `${drop}<circle cx="${x}" cy="${y}" r="${r}" fill="${t.hot ? "#d9301a" : t.note ? "#fff" : "#fff"}" stroke="#161412" stroke-width="4"/><text x="${last ? x + 14 : x}" y="${t.lane ? y + 33 : y - 20}" text-anchor="${last ? "end" : "middle"}" ${t.hot ? 'style="fill:#a81f0d"' : ""}>${lab}</text>${t.end ? `<text x="${x}" y="${y + 30}" text-anchor="middle" style="font-weight:800">${t.end}</text>` : ""}`;
  }).join("");
  svg.innerHTML = `${rail(a)}${rail(b)}<text x="0" y="${a + 5}" style="font-weight:800">Relay Desk</text><text x="0" y="${b + 5}" style="font-weight:800">A person</text>${path}${dots}`;
}
function speak(t) { if (!$("voice").checked || !self.speechSynthesis) return; const u = new SpeechSynthesisUtterance(t); u.lang = /[\u3040-\u30ff\u4e00-\u9faf]/.test(t) ? "ja-JP" : "en-US"; speechSynthesis.speak(u); }

function fresh({ fail = false } = {}) {
  const now = new Date(); now.setHours(9, 0, 0, 0);
  shop = createShop(now); shop.failNext = fail; calmDay = iso(addDays(now, 1));
  agent = createAgent({ classifier: clf, shop, careless: $("careless").checked, callId: `call-${Date.now()}` });
  track = [{ lane: 0, label: "hello" }]; log = []; turn = 0; $("talk").innerHTML = ""; $("steps").innerHTML = ""; self.speechSynthesis?.cancel();
  $("clock").textContent = `shop time ${sayDate(iso(now), "en", new Date(0))}, 9:00`;
  show(agent.open()); step("Said it is an AI and that the call is written down"); desk();
}
function hear(text) {
  if (!text.trim() || agent.state.done || agent.state.mode === "person") return;
  turn += 1; bubble("me", text); log.push({ at: new Date().toISOString(), turn, type: "heard", text });
  step(`“${esc(text)}”`, "turn"); track.push({ lane: agent.state.mode === "ringing" ? 1 : 0, label: "" });
  show(agent.hear(text)); desk();
}
async function play(i) {
  const id = ++playing; document.querySelectorAll("#calls button").forEach((b, k) => b.setAttribute("aria-pressed", k === i));
  fresh(CALLS[i][2]); const f = $("say");
  for (const line of CALLS[i][1]) {
    await wait(quick ? 300 : 1100); if (id !== playing) return;
    if (agent.state.mode !== "talk" && agent.state.mode !== "callback") break;
    if (!quick) for (let k = 2; k <= line.length + 1; k += 2) { f.value = line.slice(0, k); await wait(28); if (id !== playing) { f.value = ""; return; } }
    f.value = ""; hear(line);
  }
}
const stop = () => { playing += 1; document.querySelectorAll("#calls button").forEach((b) => b.setAttribute("aria-pressed", false)); };

CALLS.forEach(([name], i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = name; b.disabled = true; b.setAttribute("aria-pressed", false); b.onclick = () => play(i); $("calls").append(b); });
$("f").onsubmit = (e) => { e.preventDefault(); if (!agent) return; stop(); const v = $("say").value; $("say").value = ""; hear(v); };
$("desk").onclick = (e) => { const act = e.target.dataset?.act; if (!act) return; show(agent.staff(act)); log.push({ at: new Date().toISOString(), turn, type: "staff", act }); desk(); };
$("again").onclick = () => { stop(); fresh(); $("say").focus(); };
$("careless").onchange = (e) => { agent?.setCareless(e.target.checked); step(e.target.checked ? "From now on the writer promises too early. Watch the check stop it" : "The writer is careful again"); };
$("copy").onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(log, null, 1)); $("copy").textContent = "Copied"; } catch { $("copy").textContent = "Copy was refused by the browser"; } setTimeout(() => { $("copy").textContent = "Copy the call log"; }, 1800); };
const SR = self.SpeechRecognition || self.webkitSpeechRecognition;
if (SR && !self.claude) { $("mic").hidden = false; $("mic").title = "Your browser turns speech into text. Some browsers send the sound to their maker for this."; $("mic").onclick = () => { stop(); const r = new SR(); r.lang = agent.state.lang === "ja" ? "ja-JP" : "en-US"; r.onresult = (e) => hear(e.results[0][0].transcript); r.onerror = () => step("The microphone did not work. Please type"); r.start(); }; }
const ro = new ResizeObserver(() => track && draw()); ro.observe($("track"));
try {
  const r = await fetch("data/model.json"); if (!r.ok) throw new Error(r.status);
  clf = HandoffClassifier.fromJSON(await r.text()); document.querySelectorAll("#calls button").forEach((b) => { b.disabled = false; }); fresh();
  const hash = location.hash.slice(1); if (/^call-\d$/.test(hash) && CALLS[hash.slice(5)]) play(+hash.slice(5));
} catch (e) { $("talk").innerHTML = '<p class="ag">The demo could not load its model. Please reload the page.</p>'; console.error(e); }
