// AIが「予約が完了しました」「折り返します」と言う前に、記録を確かめる。
// 言ってよいかどうかを決めるのはこの関数で、モデルではない。
// 言えないときは、代わりに言う文をこちらが渡す。

const CLAIMS = [
  {
    kind: "booking_confirmed",
    patterns: [
      /予約(が|を)?(完了|確定|お取り|取れ|承り)/,
      /お待ちしております/,
      /(you'?re|you are) (all )?booked/i,
      /(booking|appointment) (is )?(confirmed|set|done)/i
    ],
    requires: (record) => record?.booking_status === "confirmed",
    fallback:
      "まだ予約は確定していません。確認してから改めてお伝えしますので、少々お待ちください。"
  },
  {
    kind: "callback_promised",
    patterns: [
      /折り返し(ご連絡|いたします|します)/,
      /担当者より(ご連絡|お電話)/,
      /(we'?ll|we will|someone will) (call|get back to) you/i
    ],
    requires: (record) => Boolean(record?.callback_request_id),
    fallback:
      "折り返しのお約束はまだできていません。お名前とお電話番号をお伺いしてもよろしいですか。"
  },
  {
    kind: "availability_stated",
    patterns: [
      /空(いてい|いており|きがあり|きがござい|いております)/,
      /ご予約(いただけ|可能)/,
      /(that time|the slot) is (free|available)/i
    ],
    requires: (record) => record?.availability_status === "available",
    fallback: "空き状況はこれから確認いたします。少々お待ちください。"
  }
];

// record は webhook ハンドラが返した parameters（予約IDや状態が入る）。
export function checkPromise(utterance, record = {}) {
  const text = String(utterance ?? "");
  for (const claim of CLAIMS) {
    if (claim.patterns.some((p) => p.test(text))) {
      if (claim.requires(record)) {
        return { ok: true, kind: claim.kind, text };
      }
      return { ok: false, kind: claim.kind, text: claim.fallback, blocked: text };
    }
  }
  return { ok: true, kind: "none", text };
}
