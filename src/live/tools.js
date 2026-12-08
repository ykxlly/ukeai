// Gemini Live の関数呼び出しを、既存 Dialogflow Webhook ハンドラへ委譲する。
// 業務ロジックの正は既存ハンドラ側に置き、ここでは引数と結果の写像だけを行う。

import { webhookHandlers } from "../routes/dialogflow.js";
import { FUNCTION_SCHEDULING } from "./functions.js";

// sessionId は通話ごとに安定した値（Twilio CallSid）。
// create_booking の冪等キーはセッションIDを含むため、同一通話内の再送で二重登録しない。
export async function executeFunctionCall({ name, args = {}, sessionId, callerPhone = "" }) {
  const handler = webhookHandlers[name];
  if (!handler) {
    return {
      response: { error: `Unknown function: ${name}` },
      scheduling: "WHEN_IDLE"
    };
  }

  const parameters = { ...args };
  if (!parameters.phone && callerPhone) {
    parameters.phone = callerPhone;
  }
  const body = { sessionInfo: { session: sessionId, parameters } };

  try {
    const result = await handler(parameters, body);
    return {
      response: {
        message: result.message,
        ...(result.parameters ?? {})
      },
      scheduling: FUNCTION_SCHEDULING[name]
    };
  } catch (error) {
    console.error(`Function call failed: ${name}`, error);
    return {
      response: {
        error: "確認できませんでした。担当者からの折り返しを提案してください。"
      },
      scheduling: "WHEN_IDLE"
    };
  }
}
