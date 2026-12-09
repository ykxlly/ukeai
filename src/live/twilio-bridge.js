// Twilio Media Streams と Gemini Live セッションの中継。
// 上り: μ-law 8kHz → PCM16 16kHz、下り: PCM16 24kHz → μ-law 8kHz。
// 割り込み時は Twilio へ clear を送り、再生中の音声を止める。

import { liveOutputToTwilioPayload, twilioPayloadToLiveInput } from "./audio.js";
import { GeminiLiveSession } from "./gemini-client.js";
import { buildSystemInstruction } from "./prompt.js";
import { executeFunctionCall } from "./tools.js";
import { getBusiness } from "../firestore.js";
import { transferCall } from "./transfer.js";
import { config } from "../config.js";

export async function handleTwilioStream(ws) {
  let streamSid = null;
  let callSid = null;
  let callerPhone = "";
  const transcript = [];
  let summarySaved = false;

  const business = await getBusiness().catch(() => null);

  const session = new GeminiLiveSession({
    systemInstruction: buildSystemInstruction(business),
    onAudio: (base64Pcm24k) => {
      if (!streamSid || ws.readyState !== ws.OPEN) return;
      ws.send(
        JSON.stringify({
          event: "media",
          streamSid,
          media: { payload: liveOutputToTwilioPayload(base64Pcm24k) }
        })
      );
    },
    onInterrupted: () => {
      if (!streamSid || ws.readyState !== ws.OPEN) return;
      ws.send(JSON.stringify({ event: "clear", streamSid }));
    },
    onToolCall: async (call) => {
      if (call.name === "transfer_to_human") {
        const transferNumber = business?.transferPhone || config.twilio.transferNumber;
        try {
          await transferCall({ callSid, transferNumber });
          session.sendToolResponse({
            id: call.id,
            name: call.name,
            response: { transferred: true }
          });
        } catch (error) {
          console.error("Transfer failed", error);
          session.sendToolResponse({
            id: call.id,
            name: call.name,
            response: {
              error: "転送できませんでした。名前と電話番号を聞き取り、折り返し依頼を保存してください。"
            }
          });
        }
        return;
      }
      const { response, scheduling } = await executeFunctionCall({
        name: call.name,
        args: call.args ?? {},
        sessionId: callSid ?? "unknown-call",
        callerPhone
      });
      session.sendToolResponse({ id: call.id, name: call.name, response, scheduling });
    },
    onTranscript: (speaker, text) => {
      transcript.push(`${speaker}: ${text}`);
    },
    onClose: () => {
      // Live セッションが復旧できなかった場合、通話を終える前に要約を残す。
      void saveSummary();
      if (ws.readyState === ws.OPEN) ws.close();
    }
  });

  async function saveSummary() {
    if (summarySaved || transcript.length === 0) return;
    summarySaved = true;
    await executeFunctionCall({
      name: "save_call_summary",
      args: {
        intent: "phone",
        result: "handled",
        summary: transcript.join("\n").slice(0, 4000),
        transcript: transcript.join("\n"),
        phone: callerPhone
      },
      sessionId: callSid ?? "unknown-call",
      callerPhone
    }).catch((error) => console.error("Failed to save call summary", error));
  }

  ws.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }

    switch (message.event) {
      case "start":
        streamSid = message.start?.streamSid ?? null;
        callSid = message.start?.callSid ?? null;
        callerPhone = message.start?.customParameters?.from ?? "";
        session.connect();
        break;
      case "media":
        if (message.media?.payload) {
          session.sendAudio(twilioPayloadToLiveInput(message.media.payload));
        }
        break;
      case "stop":
        void saveSummary().finally(() => session.close());
        break;
      default:
        break;
    }
  });

  ws.on("close", () => {
    void saveSummary().finally(() => session.close());
  });
  ws.on("error", (error) => {
    console.error("Twilio stream WebSocket error", error.message);
  });
}
