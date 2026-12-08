// Twilio 着信 Webhook。TwiML で Media Streams の接続先を指示する。
// 本番前に X-Twilio-Signature の署名検証を有効化すること（設計書参照）。

import express from "express";
import { config } from "../config.js";

export const voiceRouter = express.Router();

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

voiceRouter.post("/incoming", (req, res) => {
  if (!config.gemini.apiKey) {
    res.type("text/xml").send(
      `<?xml version="1.0" encoding="UTF-8"?>
<Response><Say language="ja-JP">申し訳ありません。ただいま受付できません。担当者より折り返しご連絡いたします。</Say></Response>`
    );
    return;
  }

  const host = req.headers["x-forwarded-host"] ?? req.headers.host;
  const streamUrl = `wss://${host}/voice/stream`;
  const from = escapeXml(req.body?.From ?? "");

  res.type("text/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${escapeXml(streamUrl)}">
      <Parameter name="from" value="${from}"/>
    </Stream>
  </Connect>
</Response>`
  );
});
