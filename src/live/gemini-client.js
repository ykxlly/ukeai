// Gemini Live API（v1beta BidiGenerateContent）への WebSocket 接続。
// 1通話につき1セッション。切断時は session resumption ハンドルで再接続する。

import WebSocket from "ws";
import { config } from "../config.js";
import { functionDeclarations } from "./functions.js";

const LIVE_ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

export class GeminiLiveSession {
  constructor({ systemInstruction, onAudio, onInterrupted, onToolCall, onTranscript, onClose }) {
    this.systemInstruction = systemInstruction;
    this.onAudio = onAudio;
    this.onInterrupted = onInterrupted;
    this.onToolCall = onToolCall;
    this.onTranscript = onTranscript;
    this.onClose = onClose;
    this.ws = null;
    this.ready = false;
    this.resumptionHandle = null;
    this.closedByUs = false;
    this.reconnectAttempts = 0;
  }

  connect() {
    const apiKey = config.gemini.apiKey;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }
    // API キーはサーバー側のみで保持し、ログへ出さない。
    this.ws = new WebSocket(`${LIVE_ENDPOINT}?key=${encodeURIComponent(apiKey)}`);

    this.ws.on("open", () => {
      this.sendSetup();
    });
    this.ws.on("message", (data) => {
      this.handleMessage(data);
    });
    this.ws.on("close", () => {
      this.ready = false;
      if (!this.closedByUs && this.resumptionHandle && this.reconnectAttempts < 3) {
        this.reconnectAttempts += 1;
        setTimeout(() => this.connect(), 500 * this.reconnectAttempts);
        return;
      }
      this.onClose?.();
    });
    this.ws.on("error", (error) => {
      console.error("Gemini Live WebSocket error", error.message);
    });
  }

  sendSetup() {
    const setup = {
      model: `models/${config.gemini.model}`,
      generationConfig: {
        responseModalities: ["AUDIO"]
      },
      systemInstruction: {
        parts: [{ text: this.systemInstruction }]
      },
      tools: [{ functionDeclarations }],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      sessionResumption: this.resumptionHandle ? { handle: this.resumptionHandle } : {}
    };
    this.ws.send(JSON.stringify({ setup }));
  }

  handleMessage(data) {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (message.setupComplete) {
      this.ready = true;
      this.reconnectAttempts = 0;
      return;
    }
    if (message.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = message.sessionResumptionUpdate.newHandle;
      return;
    }
    if (message.goAway) {
      // セッション終了予告。再接続して継続する。
      this.ws.close();
      return;
    }
    if (message.toolCall?.functionCalls) {
      for (const call of message.toolCall.functionCalls) {
        this.onToolCall?.(call);
      }
      return;
    }
    const content = message.serverContent;
    if (content) {
      if (content.interrupted) {
        this.onInterrupted?.();
      }
      if (content.inputTranscription?.text) {
        this.onTranscript?.("caller", content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) {
        this.onTranscript?.("agent", content.outputTranscription.text);
      }
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          this.onAudio?.(part.inlineData.data);
        }
      }
    }
  }

  // PCM16 16kHz mono の base64 を送る。
  sendAudio(base64Pcm16k) {
    if (!this.ready || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: { data: base64Pcm16k, mimeType: "audio/pcm;rate=16000" }
        }
      })
    );
  }

  // モデルへの指示を1ターン送る（引き渡しや言い直しの指示に使う）。
  sendText(text) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: true
        }
      })
    );
  }

  sendToolResponse({ id, name, response, scheduling }) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const functionResponse = { id, name, response };
    if (scheduling) {
      functionResponse.scheduling = scheduling;
    }
    this.ws.send(
      JSON.stringify({
        toolResponse: { functionResponses: [functionResponse] }
      })
    );
  }

  close() {
    this.closedByUs = true;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}
