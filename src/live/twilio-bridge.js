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
import { createCallHandoff } from "../handoff/index.js";
import { checkPromise } from "../handoff/promise-guard.js";

export async function handleTwilioStream(ws) {
  let streamSid = null;
  let callSid = null;
  let callerPhone = "";
  const transcript = [];
  let summarySaved = false;
  // 引き渡しの判定はこちらが持つ。モデルの transfer_to_human を待たない。
  const handoff = createCallHandoff();
  const handoffLog = [];
  let handedOver = false;
  // 直近の処理結果。AIが「予約が完了しました」と言ってよいかの根拠になる。
  let lastRecord = {};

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
      lastRecord = { ...lastRecord, ...response };
      session.sendToolResponse({ id: call.id, name: call.name, response, scheduling });
    },
    onTranscript: (speaker, text) => {
      transcript.push(`${speaker}: ${text}`);
      if (speaker === "caller") {
        void onCallerSaid(text);
        return;
      }
      // AIが約束を口にしたら、記録があるかを確かめる。無ければ言い直させる。
      const checked = checkPromise(text, lastRecord);
      if (!checked.ok) {
        handoffLog.push({ kind: "promise_blocked", claim: checked.kind, said: checked.blocked });
        session.sendText(`直前の発言は記録と合っていません。次の一文をそのまま言い直してください: ${checked.text}`);
      }
    },
    onClose: () => {
      // Live セッションが復旧できなかった場合、通話を終える前に要約を残す。
      void saveSummary();
      if (ws.readyState === ws.OPEN) ws.close();
    }
  });

  // 発信者の発話ごとに、渡すかどうかを決める。
  async function onCallerSaid(text) {
    const decision = handoff.consider(text);
    if (!decision.escalate || handedOver) return;
    handoffLog.push(decision);
    if (decision.action === "transfer") {
      handedOver = true;
      const transferNumber = business?.transferPhone || config.twilio.transferNumber;
      try {
        await transferCall({ callSid, transferNumber });
      } catch (error) {
        console.error("Transfer failed", error);
        handedOver = false;
        session.sendText("転送できませんでした。お名前とお電話番号を伺って、折り返し依頼として承ってください。");
      }
      return;
    }
    // 折り返し: AIには答えさせず、名前と番号を聞かせる。
    session.sendText(
      "この件はこちらでは判断できません。担当者から折り返す形にしたいので、お名前とお電話番号を伺って、create_callback_request を呼んでください。"
    );
  }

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
        phone: callerPhone,
        // なぜ人に渡したか（またはなぜ渡さなかったか）を通話記録に残す。
        handoff: JSON.stringify(handoffLog)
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
