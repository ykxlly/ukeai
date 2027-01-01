// Before the agent says something that sounds like a promise, look for the record behind it.
// This function decides whether the sentence may be said. The writer of the sentence does not.
const CLAIMS = [
  { kind: "booking_confirmed",
    patterns: [/予約(が|を)?(完了|確定|お取り|取れ|承り)/, /お待ちしております/, /(you'?re|you are) (all )?booked/i, /(booking|appointment) (is )?(confirmed|set|done)/i],
    requires: (r) => r?.booking_status === "confirmed",
    fallback: { en: "Your booking is not final yet. Let me save it first.", ja: "まだ予約は確定していません。先に保存しますね。" } },
  { kind: "callback_promised",
    patterns: [/折り返し(ご連絡|いたします|します|お電話)/, /担当者より(ご連絡|お電話)/, /(we'?ll|we will|someone will|staff will|a member of staff will) (call|ring|get back to) you/i],
    requires: (r) => Boolean(r?.callback_request_id),
    fallback: { en: "I can't promise a call back until your number is saved.", ja: "番号を保存するまで、折り返しはお約束できません。" } },
  { kind: "availability_stated",
    patterns: [/空(いてい|いており|いてます|きがあり|きがござい|いております)/, /ご予約(いただけ|可能)/, /(that time|the slot|it|[0-9: ]+(am|pm)) is (free|available|open)/i],
    // A check of 3 pm says nothing about 4 pm: the record must be for the slot being talked about.
    requires: (r, about) => r?.availability_status === "available" && (!about || r.availability_slot === about),
    fallback: { en: "Let me check that time first.", ja: "その時間が空いているか、先に確認します。" } }
];
// Every promise in the sentence needs its own record, not just the first one found.
export function checkPromise(utterance, record = {}, { about = null, lang = "en" } = {}) {
  const text = String(utterance ?? "");
  const found = CLAIMS.filter((c) => c.patterns.some((p) => p.test(text)));
  const broken = found.find((c) => !c.requires(record, about));
  if (broken) return { ok: false, kind: broken.kind, text: broken.fallback[lang], blocked: text };
  return { ok: true, kind: found.map((c) => c.kind).join("+") || "none", text };
}
