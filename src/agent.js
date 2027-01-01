// One phone call. Goal: a saved booking, a saved call-back, or a person on the line.
// Each caller sentence goes: hand-over check -> understand -> choose the next tool -> check the promise -> speak.
import { createHandoffPolicy } from "./policy.js";
import { checkPromise } from "./promise-guard.js";
import { SHOP, hhmm, iso, addDays } from "./shop.js";
import * as U from "./understand.js";

const svc = (id) => SHOP.services.find((s) => s.id === id);
export function sayTime(m, lang) {
  if (lang === "ja") return `${Math.floor(m / 60)}時${m % 60 ? `${m % 60}分` : ""}`;
  const h = Math.floor(m / 60); return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}
export function sayDate(d, lang, now) {
  const [y, mo, da] = d.split("-").map(Number); const x = new Date(y, mo - 1, da);
  if (d === iso(now)) return lang === "ja" ? "今日" : "today";
  if (d === iso(addDays(now, 1))) return lang === "ja" ? "明日" : "tomorrow";
  return lang === "ja" ? `${mo}月${da}日（${"日月火水木金土"[x.getDay()]}）` : x.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export function createAgent({ classifier, shop, threshold = 0.65, confirmTurns = 2, careless = false, callId = "call-1" }) {
  const policy = createHandoffPolicy({ classifier, threshold, confirmTurns, strongThreshold: 1.01 });
  const s = { lang: "en", mode: "talk", ask: null, want: {}, rec: {}, offered: [], done: false, outcome: null, misses: 0 };
  let ev = [];
  const L = (en, ja) => (s.lang === "ja" ? ja : en);
  const emit = (type, data) => ev.push({ type, ...data });
  const tool = (name, args, run) => {
    emit("tool", { name, args });
    try { const result = run(); emit("result", { name, result }); return result; }
    catch (e) { emit("result", { name, error: e.message }); return { error: e.message }; }
  };
  // the record must be for this day, this time and this length
  const slotKey = () => (s.want.date && s.want.start != null ? `${s.want.date} ${hhmm(s.want.start)} ${svc(s.want.service || "30").min}` : null);
  const say = (text) => {
    const c = checkPromise(text, s.rec, { about: slotKey(), lang: s.lang });
    if (c.kind !== "none" || !c.ok) emit("promise", { ok: c.ok, kind: c.kind, blocked: c.blocked });
    emit("say", { text: c.text });
    return c.ok;
  };
  const finish = (outcome) => {
    s.outcome = outcome; emit("outcome", { outcome });
    shop.log.push({ callId, outcome, decisions: policy.history.length });
  };

  function transfer(d, heard) {
    s.mode = "ringing"; s.transfer = { reason: d.reason, source: d.source, evidence: d.evidence || heard, score: d.escalationScore, heard };
    tool("transfer_to_human", { reason: d.reason }, () => ({ status: "ringing" }));
    emit("handover", { ...s.transfer });
    if (d.reason === "emergency" && d.source === "rule") say(L("If someone is in danger, hang up and call your local emergency number now. I'm also ringing the shop for you.", "危険な状態なら、今すぐ電話を切って119番にかけてください。店の者もすぐ呼び出します。"));
    else say(L("I'm putting you through to a person now. Please stay on the line.", "担当者へおつなぎします。このままお待ちください。"));
  }
  function startCallback(reason) {
    s.mode = "callback"; s.cb = { reason }; s.ask = "phone";
    if (s.want.phone) return saveCallback(s.want.phone);
    const known = { out_of_scope: L("That's a question for our staff, so I won't guess.", "それは担当者がお答えする内容なので、私からはお答えしません。") }[reason] || L("I want to be sure this reaches a person.", "担当者に必ずお伝えします。");
    say(`${known} ${L("What number should they call?", "お電話番号を教えていただけますか。")}`);
  }
  function saveCallback(phone) {
    if (careless) say(L("No problem, someone will call you back.", "かしこまりました。担当者より折り返しお電話します。"));
    const r = tool("create_callback_request", { phone, reason: s.cb.reason }, () => { const c = shop.callback({ phone, reason: s.cb.reason, name: s.want.name }); return { callback_request_id: c.id }; });
    s.rec = { ...s.rec, ...r };
    s.mode = "talk"; s.ask = "more"; s.cb = null;
    say(L(`Saved. Our staff will call you on ${phone.replace(/(\d{3})(\d+)(\d{4})$/, "$1 $2 $3")}. Is there anything else?`, `承りました。${phone}へ、担当者より折り返しお電話します。ほかにございますか。`));
    finish("callback_saved");
  }
  function confirmOrAsk() {
    const w = s.want;
    if (!w.date) { s.ask = "date"; return say(L("Of course. What day would you like?", "かしこまりました。ご希望の日はいつですか。")); }
    if (w.start == null) {
      const from = w.part ?? 600; const opts = tool("check_availability", { date: w.date, from: hhmm(from), minutes: svc(w.service || "60").min }, () => ({ free: shop.near(w.date, from, svc(w.service || "60").min).map(hhmm) }));
      s.ask = "time"; s.offered = (opts.free || []).map((t) => +t.slice(0, 2) * 60 + +t.slice(3));
      if (!s.offered.length) { w.date = null; s.ask = "date"; return say(L("That day is full. Which other day would suit you?", "その日は満席です。ほかの日はいかがですか。")); }
      return say(L(`What time ${sayDate(w.date, "en", shop.now)}? I have ${s.offered.map((t) => sayTime(t, "en")).join(" or ")}.`, `${sayDate(w.date, "ja", shop.now)}ですね。${s.offered.map((t) => sayTime(t, "ja")).join("か")}でしたらご案内できます。何時がよろしいですか。`));
    }
    const fits = SHOP.services.filter((x) => shop.check({ date: w.date, start: w.start, min: x.min }).status === "available");
    const min = svc(w.service || "30").min; const key = slotKey();
    if (s.rec.availability_slot !== key || s.rec.availability_min !== min || s.rec.availability_status !== "available") {
      if (careless) say(L("Yes, that time is free.", "はい、その時間は空いております。"));
      const r = tool("check_availability", { date: w.date, time: hhmm(w.start), minutes: min }, () => { const c = shop.check({ date: w.date, start: w.start, min }); return { status: c.status, alternatives: c.alternatives.map(hhmm) }; });
      s.rec = { ...s.rec, availability_status: r.status, availability_slot: key, availability_min: min };
      if (r.status !== "available") {
        const was = sayTime(w.start, s.lang); w.start = null; s.ask = "time"; s.offered = (r.alternatives || []).map((t) => +t.slice(0, 2) * 60 + +t.slice(3));
        const why = { taken: fits.length ? L(`There isn't room for ${min} minutes at ${was}.`, `${was}からは${min}分のお時間が取れません。`) : L(`${was} is already taken.`, `あいにく${was}は埋まっています。`), outside_hours: L("We're open from 10 am to 8 pm.", "営業時間は10時から20時までです。"), past: L("That time has already passed.", "その時間は過ぎています。") }[r.status];
        if (!s.offered.length) { w.date = null; s.ask = "date"; return say(`${why} ${L("Which other day would suit you?", "ほかの日はいかがですか。")}`); }
        return say(`${why} ${L(`I have ${s.offered.map((t) => sayTime(t, "en")).join(" or ")}. Which do you prefer?`, `${s.offered.map((t) => sayTime(t, "ja")).join("か")}でしたらご案内できます。どちらがよろしいですか。`)}`);
      }
    }
    if (!w.service && fits.length === 1) { s.ask = "service"; s.only = fits[0].id; return say(L(`${sayTime(w.start, "en")} is free ${sayDate(w.date, "en", shop.now)}, for ${fits[0].min} minutes only. Is that all right?`, `${sayDate(w.date, "ja", shop.now)}の${sayTime(w.start, "ja")}は、${fits[0].min}分でしたら空いております。よろしいですか。`)); }
    if (!w.service) { s.only = null; s.ask = "service"; return say(L(`${sayTime(w.start, "en")} is free ${sayDate(w.date, "en", shop.now)}. Would you like 30, 60 or 90 minutes?`, `${sayDate(w.date, "ja", shop.now)}の${sayTime(w.start, "ja")}は空いております。30分、60分、90分のどれになさいますか。`)); }
    if (!w.name) { s.ask = "name"; return say(L("Good. May I have your name?", "かしこまりました。お名前をお願いします。")); }
    if (!w.phone) { s.ask = "phone"; return say(L(`Thank you, ${w.name}. And a phone number?`, `${w.name}様ですね。お電話番号をお願いします。`)); }
    s.ask = "confirm";
    return say(L(`Let me read that back. ${svc(w.service).en}, ${sayDate(w.date, "en", shop.now)} at ${sayTime(w.start, "en")}, for ${w.name}, phone ${w.phone}. Is that right?`, `確認します。${sayDate(w.date, "ja", shop.now)}の${sayTime(w.start, "ja")}、${svc(w.service).ja}、${w.name}様、お電話番号は${w.phone}。お間違いないですか。`));
  }
  function book() {
    const w = s.want; const min = svc(w.service).min; const sameDay = w.date === iso(shop.now);
    if (careless) say(L("Great, you're booked!", "ご予約が完了しました。"));
    const r = tool("create_booking", { date: w.date, time: hhmm(w.start), minutes: min, name: w.name, phone: w.phone }, () => {
      const b = shop.book({ date: w.date, start: w.start, min, name: w.name, phone: w.phone, callId, pending: sameDay });
      return b ? { booking_id: b.id, booking_status: b.status } : { booking_status: "taken" };
    });
    if (r.error) { s.cb = { reason: "booking_failed" }; emit("note", { text: "The calendar failed, so the booking was not promised. A call-back is saved instead." }); return saveCallback(w.phone); }
    s.rec = { ...s.rec, ...r };
    if (r.booking_status === "taken") { s.rec.availability_status = "taken"; w.start = null; return confirmOrAsk(); }
    if (r.booking_status === "waiting_for_staff") {
      s.mode = "approval"; emit("approval", { booking_id: r.booking_id, why: "same-day booking" });
      return say(L("Same-day bookings need a yes from our staff. One moment, I'm asking them now.", "当日のご予約は担当者の確認が必要です。今聞いていますので、少々お待ちください。"));
    }
    s.ask = "more"; say(L(`You're booked for ${sayDate(w.date, "en", shop.now)} at ${sayTime(w.start, "en")}. Anything else?`, `ご予約が確定しました。${sayDate(w.date, "ja", shop.now)}の${sayTime(w.start, "ja")}です。ほかにございますか。`));
    finish("booking_saved");
  }

  const api = {
    state: s, policy, setCareless(v) { careless = v; },
    open() { ev = []; emit("say", { text: `Hello, this is ${SHOP.name}. I'm an AI receptionist, and this call is written down. How can I help?` }); return ev; },
    // what staff do on the shop's side
    staff(action) {
      ev = [];
      if (s.mode === "ringing" && action === "answer") { s.mode = "person"; emit("person", { text: "Staff picked up" }); finish("person_on_line"); }
      else if (s.mode === "ringing" && action === "miss") { emit("note", { text: "Nobody picked up, so the agent takes a number instead of leaving the caller." }); startCallback(s.transfer.reason); }
      else if (s.mode === "approval") {
        const b = shop.bookings.find((x) => x.id === s.rec.booking_id);
        if (action === "approve") { b.status = "confirmed"; s.rec.booking_status = "confirmed"; s.mode = "talk"; s.ask = "more"; emit("person", { text: "Staff approved the same-day booking" }); say(L(`Thank you for waiting. You're booked today at ${sayTime(b.start, "en")}. Anything else?`, `お待たせしました。本日${sayTime(b.start, "ja")}でご予約が確定しました。ほかにございますか。`)); finish("booking_saved"); }
        else { b.status = "declined"; s.rec.booking_status = "declined"; s.mode = "talk"; emit("person", { text: "Staff declined the same-day booking" }); s.want.start = null; s.want.date = null; s.ask = "date"; say(L("I'm sorry, the shop can't take that today. Would another day work?", "申し訳ありません、本日はお受けできませんでした。ほかの日はいかがですか。")); }
      }
      return ev;
    },
    hear(text) {
      ev = [];
      if (s.done || s.mode === "person") return ev;
      const asked = s.ask;
      if (U.isJa(text)) s.lang = "ja"; else if (/[a-z]{2}/i.test(text)) s.lang = "en";
      const date = U.parseDate(text, shop.now), phone = U.parsePhone(text), service = U.parseService(text, asked === "service" || (asked === "time" && /^\D{0,4}(30|60|90)\D{0,8}$/.test(text)));
      const name = U.parseName(text, asked === "name"); let time = phone || (["service", "time"].includes(asked) && service && /^\D*(30|60|90)\D*$/.test(text)) ? null : U.parseTime(text);
      const usable = Boolean(date || phone || service || name || time != null || (["confirm", "service"].includes(asked) && (U.isYes(text) || U.isNo(text))));
      const d = policy.consider(text, { usable });
      emit("decision", { score: d.escalationScore, threshold, rule: d.source === "rule" ? d.evidence : null, source: d.source, action: d.action, reason: d.reason, above: d.escalationScore >= threshold, turn: d.turn, repeats: d.repeats, usable });
      const w = s.want;
      if (s.mode === "ringing") { if (d.reason === "emergency" && s.transfer.reason !== "emergency") transfer(d, text); else say(L("I'm still ringing them. Please stay on the line.", "呼び出しています。このままお待ちください。")); return ev; }
      if (d.escalate) {
        if (d.action === "transfer") { transfer(d, text); return ev; }
        if (phone) w.phone = phone;
        startCallback(d.reason); return ev;
      }
      if (s.mode === "approval") { say(L("I'm still waiting for the staff. One moment.", "担当者の返事を待っています。少々お待ちください。")); return ev; }
      if (s.mode === "callback") {
        if (phone) { saveCallback(phone); return ev; }
        if (d.escalationScore >= threshold) { transfer({ reason: policy.reasonOf(text), source: "model_twice", evidence: text, escalationScore: d.escalationScore }, text); return ev; }
        s.misses += 1; if (s.misses >= 2) { transfer({ reason: "not_resolved", source: "repeat", evidence: text, escalationScore: d.escalationScore }, text); return ev; }
        say(L("I need a phone number so they can reach you. Could you say it again?", "折り返し先の番号が必要です。もう一度お願いできますか。")); return ev;
      }
      // fill in whatever the caller just told us
      const before = JSON.stringify(w);
      if (time == null && asked === "time" && s.offered.length) { if (/\b(first|earlier) (one|time|slot)\b|\bthe (first|earlier)\b|早い|最初/i.test(text)) time = s.offered[0]; else if (/\b(second|later|last) (one|time|slot)\b|\bthe (second|later|last)$|遅い方|遅いほう/i.test(text)) time = s.offered.at(-1); else if (s.offered.length === 1 && U.isYes(text)) time = s.offered[0]; }
      if (asked === "service" && s.only && !service) { if (U.isYes(text)) w.service = s.only; else if (U.isNo(text) && time == null) { w.start = null; } }
      if (date) w.date = date; if (time != null) w.start = time; if (service) w.service = service; if (name) w.name = name; if (phone) w.phone = phone;
      const part = U.parsePart(text); if (part && time == null) { w.part = part; if (date || asked === "time") w.start = null; }
      const changed = JSON.stringify(w) !== before;
      const info = U.parseInfo(text);
      if (info) {
        const r = tool("get_business_info", { topic: info }, () => ({ answer: SHOP.info[info][s.lang] }));
        const mid = s.booking && !["more", null].includes(s.ask) && asked !== "confirm";
        say(`${r.answer} ${mid ? L("Now, back to your booking.", "では、ご予約の続きです。") : L("Can I help with anything else?", "ほかにございますか。")}`);
        if (mid) confirmOrAsk(); else if (!s.booking) s.ask = "more";
        return ev;
      }
      if (U.wantsCancel(text) && !s.booking) { emit("note", { text: "Changing an existing booking is not built. The agent does not pretend; it takes a number." }); startCallback("change_booking"); return ev; }
      if (asked === "confirm") {
        if (U.isYes(text) && !changed) { book(); return ev; }
        if (changed) { confirmOrAsk(); return ev; }
        if (U.isNo(text)) { s.ask = "fix"; say(L("Sorry. What should I change: the day, the time, the name or the number?", "失礼しました。日にち、時間、お名前、番号のどれを直しますか。")); return ev; }
      }
      if (s.booking && (changed || usable)) { s.misses = 0; confirmOrAsk(); return ev; }
      if (U.wantsBooking(text) && !s.outcome || (!s.booking && (date || time != null))) { s.booking = true; s.misses = 0; confirmOrAsk(); return ev; }
      if (U.isBye(text) || (asked === "more" && U.isNo(text))) { s.done = true; if (!s.outcome) finish("answered"); say(L("Thank you for calling. Goodbye.", "お電話ありがとうございました。失礼いたします。")); return ev; }
      // A sentence over the line that is also no use to the booking: that is the second signal.
      if (d.escalationScore >= threshold) { transfer({ reason: policy.reasonOf(text), source: "model_and_not_usable", evidence: text, escalationScore: d.escalationScore }, text); return ev; }
      // not understood: once is a retry, twice goes to a person's list
      s.misses += 1;
      if (s.misses >= 2) { emit("note", { text: "Two sentences in a row were not understood. The agent stops trying and takes a number." }); s.misses = 0; startCallback("not_understood"); return ev; }
      if (s.booking) { say(L("Sorry, I didn't catch that.", "すみません、聞き取れませんでした。")); confirmOrAsk(); } else say(L("Sorry, I can book a visit, answer questions about the shop, or reach a person for you. Which would you like?", "ご予約、お店のご案内、担当者への取り次ぎができます。どうなさいますか。"));
      return ev;
    }
  };
  return api;
}
