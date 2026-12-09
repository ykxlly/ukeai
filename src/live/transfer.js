// 人間への転送。Twilio の通話更新 API で、進行中の通話を <Dial> へ差し替える。
// 「人と話したい」と言われたら説得せず即転送するのが受付の品質を決める。


export function buildTransferTwiml(transferNumber) {
  const number = String(transferNumber ?? "").replace(/[^\d+]/g, "");
  if (!number) throw new Error("transfer number is not configured");
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="ja-JP">担当者へお繋ぎいたします。少々お待ちください。</Say><Dial>${number}</Dial></Response>`;
}

export async function transferCall({ callSid, transferNumber, fetchImpl = fetch }) {
  const { config } = await import("../config.js");
  const accountSid = config.twilio.accountSid;
  const authToken = config.twilio.authToken;
  if (!callSid) throw new Error("callSid is required");
  if (!accountSid || !authToken) throw new Error("Twilio credentials are not configured");
  const twiml = buildTransferTwiml(transferNumber);
  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls/${callSid}.json`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ Twiml: twiml })
  });
  if (!response.ok) {
    throw new Error(`Twilio transfer failed: HTTP ${response.status}`);
  }
  return { transferred: true, callSid };
}
