// The sample shop and its tools. Everything here is made up and lives in memory.
export const SHOP = {
  name: "Midori Bodywork", nameJa: "みどり整体院",
  open: 10 * 60, close: 20 * 60,
  services: [
    { id: "30", min: 30, price: 4000, en: "30-minute session", ja: "30分コース" },
    { id: "60", min: 60, price: 7000, en: "60-minute session", ja: "60分コース" },
    { id: "90", min: 90, price: 10000, en: "90-minute session", ja: "90分コース" }
  ],
  info: {
    hours: { en: "We're open every day from 10 am to 8 pm.", ja: "営業時間は毎日10時から20時までです。" },
    price: { en: "30 minutes is 4,000 yen, 60 minutes is 7,000, and 90 minutes is 10,000.", ja: "30分4,000円、60分7,000円、90分10,000円です。" },
    place: { en: "We're a five-minute walk from the station, next to the post office.", ja: "駅から歩いて5分、郵便局のとなりです。" },
    parking: { en: "There are two parking spaces in front of the shop.", ja: "店の前に2台分の駐車場があります。" },
    elevator: { en: "We're on the ground floor, so there are no stairs.", ja: "1階なので階段はありません。" },
    pay: { en: "You can pay by cash or card.", ja: "お支払いは現金かカードです。" }
  }
};
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function createShop(now = new Date()) {
  const bookings = [];
  let id = 100;
  for (let i = 0; i < 14; i += 1) {
    const date = iso(addDays(now, i));
    for (const [t, d] of [[660, 60], [900, 60], [1020, 60], ...(i % 3 === 0 ? [[1140, 60]] : []), ...(i % 2 ? [[780, 30]] : [])]) {
      bookings.push({ id: `S${id += 1}`, date, start: t, min: d, name: "(sample)", sample: true, status: "confirmed" });
    }
  }
  const callbacks = [], log = [];
  const clash = (date, start, min) => bookings.some((b) => b.date === date && b.status !== "declined" && start < b.start + b.min && b.start < start + min);
  const inHours = (start, min) => start >= SHOP.open && start + min <= SHOP.close;
  return {
    now, bookings, callbacks, log, failNext: false,
    check({ date, start, min }) {
      const past = date === iso(now) && start <= now.getHours() * 60 + now.getMinutes();
      if (!inHours(start, min)) return { status: "outside_hours", alternatives: this.near(date, Math.min(Math.max(start, SHOP.open), SHOP.close - min), min) };
      if (past || clash(date, start, min)) return { status: past ? "past" : "taken", alternatives: this.near(date, start, min) };
      return { status: "available", alternatives: [] };
    },
    near(date, start, min, limit = 2) {
      const out = [];
      for (let gap = 0; gap <= 600 && out.length < limit; gap += 30) {
        for (const t of gap ? [start + gap, start - gap] : [start]) {
          if (out.length >= limit || !inHours(t, min) || clash(date, t, min)) continue;
          if (date === iso(now) && t <= now.getHours() * 60 + now.getMinutes()) continue;
          if (out.every((o) => Math.abs(o - t) >= 30)) out.push(t);
        }
      }
      return out.sort((a, b) => a - b);
    },
    book({ date, start, min, name, phone, callId, pending }) {
      if (this.failNext) { this.failNext = false; throw new Error("calendar did not answer"); }
      const same = bookings.find((b) => b.callId === callId && b.date === date && b.start === start);
      if (same) return same; // the same call never books the same slot twice
      if (clash(date, start, min)) return null;
      const b = { id: `B${id += 1}`, date, start, min, name, phone, callId, status: pending ? "waiting_for_staff" : "confirmed" };
      bookings.push(b); return b;
    },
    callback({ phone, reason, name }) { const c = { id: `C${id += 1}`, phone, reason, name: name || "" }; callbacks.push(c); return c; }
  };
}
