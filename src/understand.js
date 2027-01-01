// Reads dates, times, names, numbers and simple intents out of one caller sentence (English or Japanese).
// On the phone this job belongs to the speech model. In the browser test it is plain code,
// so every judge gets the same result for the same words.
import { normalize } from "./features.js";
import { addDays, iso } from "./shop.js";
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const JD = "日月火水木金土";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const KN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
export const isJa = (t) => /[\u3040-\u30ff\u4e00-\u9faf]/.test(t);
const kanjiNum = (s) => s
  .replace(/([一二三四五六七八九])?十([一二三四五六七八九])?/g, (_, a, b) => String((a ? KN[a] : 1) * 10 + (b ? KN[b] : 0)))
  .replace(/([一二三四五六七八九])(?=[時分月日])/g, (_, a) => String(KN[a]));
const wordNum = (s) => s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) => String(NUM[w]));

export function parseDate(raw, now) {
  const s = kanjiNum(normalize(raw));
  let m;
  if (/day after tomorrow|明後日|あさって/.test(s)) return iso(addDays(now, 2));
  if (/tomorrow|明日|あした|あす/.test(s)) return iso(addDays(now, 1));
  if (/\btoday\b|tonight|this (morning|afternoon|evening)|今日|本日|今夜|今から/.test(s)) return iso(now);
  m = /(\d{1,2})月(\d{1,2})日/.exec(s) || null;
  let mo = m && +m[1] - 1, da = m && +m[2];
  if (!m) { m = new RegExp(`\\b(${MONTHS.join("|")})[a-z]* (\\d{1,2})`).exec(s); if (m) { mo = MONTHS.indexOf(m[1]); da = +m[2]; } }
  if (!m) { m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS.join("|")})`).exec(s); if (m) { mo = MONTHS.indexOf(m[2]); da = +m[1]; } }
  if (m) { let d = new Date(now.getFullYear(), mo, da); if (iso(d) < iso(now)) d = new Date(now.getFullYear() + 1, mo, da); return d.getMonth() === mo ? iso(d) : null; }
  let w = DAYS.findIndex((d) => s.includes(d));
  if (w < 0) { m = /([日月火水木金土])曜/.exec(s); if (m) w = JD.indexOf(m[1]); }
  if (w >= 0) {
    let n = (w - now.getDay() + 7) % 7 || 7;
    if (/来週/.test(s)) { const toMon = ((8 - now.getDay()) % 7) || 7; n = toMon + ((w + 6) % 7); }
    return iso(addDays(now, n));
  }
  return null;
}
export function parseTime(raw) {
  const s = wordNum(kanjiNum(normalize(raw))).replace(/^((oh|then|and|maybe|ok(ay)?|well|um+|uh|so|yes|no|hmm|じゃあ|では)[, ]+)+(?=\d)/, "").replace(/\b\d{1,3}[- ]?(minutes?|mins?|分)(コース)?/g, (x) => (/時/.test(raw) && /分/.test(x) ? x : " "));
  if (/\bnoon\b|正午/.test(s)) return 720;
  let m = /half past (\d{1,2})/.exec(s); if (m) return pm(+m[1], s) * 60 + 30;
  m = /(\d{1,2})時(半|(\d{1,2})分)?/.exec(s);
  if (m) { let h = +m[1]; if (/午後|夕方|夜/.test(s) && h < 12) h += 12; else if (!/午前|朝/.test(s) && h < 9) h += 12; return h * 60 + (m[2] === "半" ? 30 : +(m[3] || 0)); }
  m = /\b(\d{1,2}):(\d{2})\b/.exec(s) || /\b(\d{1,2}) (30|15|45|thirty|fifteen)\b/.exec(s);
  if (m) return pm(+m[1], s) * 60 + ({ thirty: 30, fifteen: 15 }[m[2]] ?? +m[2]);
  m = /\b(\d{1,2}) ?(a\.?m|p\.?m|o'?clock)\b/.exec(s) || /\b(?:at|around|about|for|say|make it|maybe) (\d{1,2})\b(?! ?(st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|people|of))/.exec(s) || /^(\d{1,2})(?: (?:works|is (?:fine|good|ok|okay|great|perfect)|would be (?:great|good|fine|perfect)|sounds good|please|then))?[.!]?$/.exec(s) || /\b(\d{1,2}) in the (?:morning|afternoon|evening)\b/.exec(s);
  if (m && +m[1] <= 24) return pm(+m[1], s) * 60;
  return null;
}
function pm(h, s) { if (/\bp\.?m\b|afternoon|evening|tonight/.test(s)) return h < 12 ? h + 12 : h; if (/\ba\.?m\b|morning/.test(s)) return h % 12; return h < 9 ? h + 12 : h; }
export function parsePart(raw) {
  const s = normalize(raw);
  if (/morning|午前|朝/.test(s)) return 600; if (/afternoon|午後|昼/.test(s)) return 840; if (/evening|tonight|after work|夕方|夜/.test(s)) return 1080;
  return null;
}
export function parsePhone(raw) {
  const s = normalize(raw).replace(/〇/g, "0").replace(/[一二三四五六七八九](?=[一二三四五六七八九〇の0-9]|$|です)/g, (c) => KN[c] ?? c).replace(/の/g, "-");
  const m = /\+?\d[\d\s-]{6,}\d/.exec(s); if (!m) return null;
  const d = m[0].replace(/\D/g, ""); return d.length >= 7 && d.length <= 15 ? d : null;
}
export function parseService(raw, asked = false) {
  const n = wordNum(normalize(raw)); if (/half an hour|half-hour|half hour|半時間/.test(n)) return "30"; if (/hour and a half|1\.5 hours|1時間半/.test(n)) return "90";
  if (asked) { const b = /\b(30|60|90)\b/.exec(kanjiNum(n.replace(/thirty/g, "30").replace(/sixty/g, "60").replace(/ninety/g, "90"))); if (b) return b[1]; }
  const m = /(30|60|90)[- ]?(min|分)/.exec(kanjiNum(wordNum(normalize(raw)).replace(/thirty/g, "30").replace(/sixty/g, "60").replace(/ninety/g, "90")).replace(/(\d)0十/g, "$1")); if (m) return m[1]; if (/one hour|an hour|1 hour|1時間/.test(wordNum(normalize(raw)))) return "60"; return null; }
export function parseName(raw, asked) {
  const t = String(raw).trim().replace(/[。.!！]+$/g, "");
  let m = /(?:(?:my |the )?name is|this is|name'?s|it'?s under|under the name(?: of)?|i'?m|i am)\s+([A-Z][\p{L}'-]+(?:\s[A-Z][\p{L}'-]+)?)/iu.exec(t);
  const STOP = /^(booking|calling|looking|sorry|not|fine|free|ok|okay|good|here|the|a|an|just|so|in|at|about|for|my|your|happy|trying|hoping|pregnant|interested|available|really|very)\b/i;
  if (m && !STOP.test(m[1])) return cap(m[1]);
  m = /(?:名前は)?([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー 　]{2,10}?)(?:と申します|と言います|といいます)/u.exec(t); if (m) return m[1].replace(/^名前は/, "").trim();
  // "Nora Jensen" on its own is a name, whenever it comes
  if (!asked && /^[A-Z][\p{L}'-]+ [A-Z][\p{L}'-]+$/u.test(t) && !/^(Yes|No|Ok|Okay|Hello|Good|Thank|Hi|January|February|March|Next|This|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(t)) return t;
  if (asked) {
    const u = t.replace(/^(yes|sure|ok|okay|it'?s|はい|えっと|あ)[,、\s]*/i, "").replace(/(です|でお願いします|といいます)$/, "").trim();
    if (/\d|\?|？/.test(u) || STOP.test(u)) return null;
    // an annoyed sentence is not a name
    if (/\b(you|are|is|this|that|my|me|it|get|stop|so|never|please|want|need|have|your|they|he|she|one|free|minutes?|hour)\b/i.test(u) || /^(もう|いい|うるさ|ふざけ|だから|早く|ちょっと|えっと|違)/.test(u)) return null;
    if (isJa(u) ? /^[\p{L}ー 　]{2,10}$/u.test(u) && !/(予約|時間|明日|今日|コース|ください|ですか|ない|ます)/.test(u) : /^[\p{L}'-]+(\s[\p{L}'-]+){0,2}$/u.test(u) && !/\b(what|when|where|how|why|can|do|is|no|yes|wait|cancel|hello|hi)\b/i.test(u)) return isJa(u) ? u : cap(u);
  }
  return null;
}
const cap = (s) => s.trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
export const isYes = (t) => /^\s*(yes|yeah|yep|sure|ok|okay|correct|right|that'?s (right|correct|fine|good|it)|perfect|please do|go ahead|sounds good|great)\b|^\s*(はい|ええ|うん|お願いします|それで|大丈夫|合って)/i.test(t);
export const isNo = (t) => /^\s*(no|nope|not|wrong|that'?s (not|wrong))\b|^\s*(いいえ|いや|違い|ちがい|やめ)/i.test(t);
export const isBye = (t) => /\b(bye|goodbye|that'?s all|that is all|nothing else|see you)\b|どうも$|^(no|great|ok|okay|perfect|lovely|good|alright)?,? ?thank(s| you)|失礼します|以上です|ありがとうございま(す|した)$/i.test(normalize(t));
export function parseInfo(raw) {
  const s = normalize(raw);
  if (/\b(how much|price|cost|rates?)\b|いくら|料金は|値段/.test(s)) return "price";
  if (/(opening|business) hours|what time do you (open|close)|\b(are you|you) open\b|when do you (open|close)|営業時間|何時(から|まで)/.test(s)) return "hours";
  if (/parking|park (my|the|a) car|駐車|停め/.test(s)) return "parking";
  if (/where are you|address|location|how do i get|場所|住所|どこに|どこです/.test(s)) return "place";
  if (/stairs|elevator|lift|wheelchair|エレベーター|階段|車椅子/.test(s)) return "elevator";
  if (/pay by|credit card|cash|カード(は|で|使)|現金/.test(s)) return "pay";
  return null;
}
export const wantsBooking = (t) => /\b(book|booking|appointment|reserve|reservation|session|slot|come in)\b|予約|空いて|空き|取りたい/i.test(t);
export const wantsCancel = (t) => /\b(cancel|reschedule|move my|change my|push my)\b|キャンセル|変更/i.test(t);
