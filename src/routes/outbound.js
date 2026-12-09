// 発信型AIアポ調整の管理API。実回線は未接続で、
// キャンペーン作成、シミュレーション、集計、拒否リストを扱う。

import express from "express";
import { config } from "../config.js";
import { createOutboundService } from "../outbound/service.js";
import { createOutboundStore } from "../outbound/store.js";

export const outboundRouter = express.Router();

const service = createOutboundService({ store: createOutboundStore() });

function requireBasicAuth(req, res, next) {
  if (!config.admin.password) {
    return res.status(503).json({ error: "Admin password is not configured", requiredEnv: "ADMIN_PASSWORD" });
  }
  const [scheme, encoded] = (req.headers.authorization ?? "").split(" ");
  if (scheme !== "Basic" || !encoded) {
    res.setHeader("WWW-Authenticate", "Basic realm=\"admin\"");
    return res.status(401).send("Authentication required");
  }
  const [username, password] = Buffer.from(encoded, "base64").toString("utf8").split(":");
  if (username !== config.admin.username || password !== config.admin.password) {
    return res.status(403).send("Forbidden");
  }
  return next();
}

outboundRouter.use(requireBasicAuth);

outboundRouter.post("/campaigns", async (req, res, next) => {
  try {
    const { name, targets } = req.body ?? {};
    const result = await service.createCampaign({ name, targets: targets ?? [] });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

outboundRouter.post("/simulate", async (req, res, next) => {
  try {
    const { campaignId, target, utterances, answeredBy, slot, context } = req.body ?? {};
    if (!target) return res.status(400).json({ error: "target is required" });
    const result = await service.simulateCall({
      campaignId,
      target,
      utterances: utterances ?? [],
      answeredBy: answeredBy ?? "",
      slot: slot ?? null,
      context: context ?? {}
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
});

outboundRouter.get("/campaigns/:id/summary", async (req, res, next) => {
  try {
    res.json(await service.campaignSummary(req.params.id));
  } catch (error) {
    next(error);
  }
});

outboundRouter.post("/do-not-call", async (req, res, next) => {
  try {
    const { phone } = req.body ?? {};
    if (!phone) return res.status(400).json({ error: "phone is required" });
    const store = createOutboundStore();
    return res.json({ phone: await store.addDoNotCall(phone) });
  } catch (error) {
    return next(error);
  }
});
