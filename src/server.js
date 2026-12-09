import { createServer } from "node:http";
import express from "express";
import helmet from "helmet";
import { WebSocketServer } from "ws";
import { config, getMissingRequiredConfig } from "./config.js";
import { handleTwilioStream } from "./live/twilio-bridge.js";
import { adminRouter } from "./routes/admin.js";
import { dialogflowRouter } from "./routes/dialogflow.js";
import { outboundRouter } from "./routes/outbound.js";
import { voiceRouter } from "./routes/voice.js";

const missingConfig = getMissingRequiredConfig();
if (missingConfig.length > 0) {
  const message = `Missing required configuration: ${missingConfig.join(", ")}`;
  if (config.nodeEnv === "production") {
    throw new Error(message);
  }
  console.warn(message);
}

const app = express();

app.use(helmet());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

app.get("/", (_req, res) => {
  res.json({
    service: "next-gen-phone-ai-dialogue",
    status: "ok",
    admin: "/admin",
    dialogflowWebhook: "/webhook/dialogflow"
  });
});

app.get("/healthz", (_req, res) => {
  res.json({
    ok: true,
    missingConfig: getMissingRequiredConfig()
  });
});

app.use("/admin", adminRouter);
app.use("/webhook/dialogflow", dialogflowRouter);
app.use("/voice", voiceRouter);
app.use("/outbound", outboundRouter);

app.use((req, res) => {
  res.status(404).json({
    error: "Not found",
    path: req.path
  });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({
    error: "Internal server error",
    message: config.nodeEnv === "production" ? undefined : error.message
  });
});

const server = createServer(app);

// Twilio Media Streams の WebSocket 接続先。
const streamServer = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname !== "/voice/stream") {
    socket.destroy();
    return;
  }
  streamServer.handleUpgrade(req, socket, head, (ws) => {
    void handleTwilioStream(ws);
  });
});

server.listen(config.port, () => {
  console.log(`Server listening on port ${config.port}`);
});
