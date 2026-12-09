// 架電リストの検証、架電時間帯、再架電の制御、費用見積もり。
// Bland の campaign / do-not-call / calling window に相当する部分。

export function normalizePhone(value = "") {
  const digits = String(value).replace(/[^\d+]/g, "");
  if (digits.startsWith("+81")) return `0${digits.slice(3)}`;
  if (digits.startsWith("81") && digits.length >= 11) return `0${digits.slice(2)}`;
  return digits.replace(/^\+/, "");
}

export function isValidJapanesePhone(value = "") {
  const phone = normalizePhone(value);
  return /^0\d{9,10}$/.test(phone);
}

export function isMobilePhone(value = "") {
  return /^0[789]0\d{8}$/.test(normalizePhone(value));
}

// 架電先1件の検証。代表電話への架電でも、用件の理由が書かれていない相手は対象外にする。
export function validateTarget(target = {}) {
  const errors = [];
  if (!target.companyName) errors.push("companyName is required");
  if (!isValidJapanesePhone(target.phone)) errors.push("phone is invalid");
  if (!target.context && !target.reason) errors.push("context or reason is required");
  return { ok: errors.length === 0, errors };
}

// リスト全体を整える。重複と拒否リストを除き、理由を残す。
export function prepareCallList(targets = [], { doNotCall = new Set() } = {}) {
  const seen = new Set();
  const accepted = [];
  const rejected = [];

  for (const target of targets) {
    const phone = normalizePhone(target.phone);
    const validation = validateTarget(target);
    if (!validation.ok) {
      rejected.push({ target, reason: validation.errors.join(", ") });
      continue;
    }
    if (doNotCall.has(phone)) {
      rejected.push({ target, reason: "do_not_call" });
      continue;
    }
    if (seen.has(phone)) {
      rejected.push({ target, reason: "duplicate" });
      continue;
    }
    seen.add(phone);
    accepted.push({ ...target, phone });
  }

  return { accepted, rejected };
}

// 架電時間帯。相手の営業時間内を基本とし、昼休みを避ける。
export function isWithinCallingWindow(date = new Date(), { startHour = 9, endHour = 18 } = {}) {
  const jst = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  const day = jst.getDay();
  if (day === 0 || day === 6) return false;
  const hour = jst.getHours();
  if (hour === 12) return false;
  return hour >= startHour && hour < endHour;
}

// 再架電の可否。拒否と確定は二度とかけない。不在と留守電は間隔を空けて上限まで。
export function retryDecision({ outcome, attempts = 0, lastAttemptAt = null, now = new Date() } = {}) {
  const neverRetry = ["do_not_call", "wrong_number", "appointment_booked", "refused", "gatekeeper_blocked"];
  if (neverRetry.includes(outcome)) return { retry: false, reason: outcome };
  if (attempts >= 3) return { retry: false, reason: "max_attempts" };
  if (lastAttemptAt) {
    const elapsedHours = (now - new Date(lastAttemptAt)) / 3_600_000;
    if (elapsedHours < 24) return { retry: false, reason: "too_soon" };
  }
  return { retry: true, reason: "eligible" };
}

// 費用見積もり。単価は設計書の2026-12-08時点の試算で、実測ではない。
export const RATES_YEN_PER_MINUTE = {
  gatekeeperFixed: 14,
  gatekeeperMobile: 31,
  decisionMakerFixed: 28,
  decisionMakerMobile: 45
};

export function estimateCallCost({ phone, gatekeeperMinutes = 0, decisionMakerMinutes = 0 } = {}) {
  const mobile = isMobilePhone(phone);
  const gatekeeperRate = mobile ? RATES_YEN_PER_MINUTE.gatekeeperMobile : RATES_YEN_PER_MINUTE.gatekeeperFixed;
  const decisionRate = mobile
    ? RATES_YEN_PER_MINUTE.decisionMakerMobile
    : RATES_YEN_PER_MINUTE.decisionMakerFixed;
  const total = gatekeeperMinutes * gatekeeperRate + decisionMakerMinutes * decisionRate;
  return {
    yen: Math.round(total),
    breakdown: {
      gatekeeper: Math.round(gatekeeperMinutes * gatekeeperRate),
      decisionMaker: Math.round(decisionMakerMinutes * decisionRate)
    },
    mobile
  };
}

export function summarizeCampaign(calls = []) {
  const total = calls.length;
  const reached = calls.filter((call) =>
    ["appointment_booked", "refused", "callback_requested", "transferred_to_human"].includes(call.outcome)
  ).length;
  const booked = calls.filter((call) => call.outcome === "appointment_booked").length;
  const refused = calls.filter((call) => ["refused", "do_not_call", "gatekeeper_blocked"].includes(call.outcome)).length;
  const costYen = calls.reduce((sum, call) => sum + (call.costYen ?? 0), 0);

  return {
    total,
    reachedDecisionMaker: reached,
    booked,
    refused,
    gatekeeperPassRate: total ? reached / total : 0,
    bookingRate: reached ? booked / reached : 0,
    costYen,
    costPerBookingYen: booked ? Math.round(costYen / booked) : null
  };
}
