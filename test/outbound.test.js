import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  estimateCallCost,
  isWithinCallingWindow,
  prepareCallList,
  retryDecision,
  summarizeCampaign
} from "../src/outbound/campaign.js";
import { advancePathway, classifyUtterance, openingLine } from "../src/outbound/pathway.js";
import { createOutboundService } from "../src/outbound/service.js";
import { createOutboundStore } from "../src/outbound/store.js";

test("代表電話への冒頭は代表者への取り次ぎを頼む", () => {
  const line = openingLine({ companyName: "RENOVA", callerName: "横山" });
  assert.match(line, /代表者様/);
  assert.match(line, /AIアシスタント/);
});

test("部門指定では部門の担当者へ取り次ぎを頼む", () => {
  const line = openingLine({ companyName: "RENOVA", department: "営業部" });
  assert.match(line, /営業部のご担当者様/);
});

test("受付に用件を聞かれたら一文で答えて取り次ぎを頼む", () => {
  const step = advancePathway({
    stage: "gatekeeper",
    utterance: "どのようなご用件でしょうか",
    context: { reason: "電話受付の自動化", context: "電話受付の自動化" }
  });
  assert.equal(step.stage, "gatekeeper");
  assert.match(step.say, /お繋ぎいただけますでしょうか/);
});

test("取り次ぎ表現で担当者段階へ移る", () => {
  const step = advancePathway({ stage: "gatekeeper", utterance: "少々お待ちください、お繋ぎします" });
  assert.equal(step.stage, "decision_maker");
});

test("留守電は営業トークをせず終了する", () => {
  const step = advancePathway({ stage: "gatekeeper", answeredBy: "machine_start" });
  assert.equal(step.outcome, "voicemail");
  assert.equal(step.say, "");
});

test("拒否は拒否リスト対象として終了する", () => {
  const step = advancePathway({ stage: "decision_maker", utterance: "二度と電話してこないでください" });
  assert.equal(step.outcome, "do_not_call");
  assert.equal(step.addToDoNotCall, true);
});

test("発話分類は拒否を興味より優先する", () => {
  assert.equal(classifyUtterance("結構です、二度と電話しないでください"), "do_not_call");
});

test("架電リストは重複と拒否リストと理由なしを除く", () => {
  const { accepted, rejected } = prepareCallList(
    [
      { companyName: "A社", phone: "06-1234-5678", reason: "提案" },
      { companyName: "A社", phone: "0612345678", reason: "提案" },
      { companyName: "B社", phone: "090-1111-2222", reason: "提案" },
      { companyName: "C社", phone: "03-1234-5678" }
    ],
    { doNotCall: new Set(["09011112222"]) }
  );
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 3);
});

test("架電時間帯は平日日中のみで昼休みを避ける", () => {
  assert.equal(isWithinCallingWindow(new Date("2026-12-09T10:00:00+09:00")), true);
  assert.equal(isWithinCallingWindow(new Date("2026-12-09T12:30:00+09:00")), false);
  assert.equal(isWithinCallingWindow(new Date("2026-12-12T10:00:00+09:00")), false);
});

test("再架電は拒否と確定では行わず、不在は上限まで", () => {
  assert.equal(retryDecision({ outcome: "refused", attempts: 1 }).retry, false);
  assert.equal(retryDecision({ outcome: "absent", attempts: 1 }).retry, true);
  assert.equal(retryDecision({ outcome: "absent", attempts: 3 }).retry, false);
});

test("費用は段階ごとに積む", () => {
  const cost = estimateCallCost({ phone: "06-1234-5678", gatekeeperMinutes: 0.5, decisionMakerMinutes: 3 });
  assert.equal(cost.yen, 91);
});

async function makeService() {
  const dir = await mkdtemp(join(tmpdir(), "ukeai-outbound-"));
  const store = createOutboundStore({ filePath: join(dir, "outbound.json") });
  return createOutboundService({
    store,
    checkAvailability: async () => ({ available: true }),
    createEvent: async () => ({ id: "event-1", htmlLink: "https://example.com/event-1" }),
    sendConfirmation: async () => ({ sent: true }),
    now: () => new Date("2026-12-09T10:00:00+09:00")
  });
}

test("代表電話から受付突破してアポ確定まで通る", async () => {
  const service = await makeService();
  const { campaign } = await service.createCampaign({
    name: "test",
    targets: [{ companyName: "A社", phone: "06-1234-5678", reason: "電話受付の自動化" }]
  });
  const { record, booking } = await service.simulateCall({
    campaignId: campaign.id,
    target: campaign.targets[0],
    utterances: [
      "はい、A社です。どのようなご用件でしょうか",
      "少々お待ちください、お繋ぎします",
      "はい、私です",
      "いいですよ、詳しく聞きましょう",
      "その時間で大丈夫です"
    ],
    slot: { date: "2026-12-15", time: "10:00" },
    context: { companyName: "RENOVA", callerName: "横山", offer: "電話受付をAIで自動化するご提案です。" }
  });
  assert.equal(record.outcome, "appointment_booked");
  assert.equal(booking.ok, true);
  assert.match(record.transcript[0].text, /代表者様/);
});

test("カレンダーが埋まっていれば確定と言わない", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ukeai-outbound-"));
  const service = createOutboundService({
    store: createOutboundStore({ filePath: join(dir, "outbound.json") }),
    checkAvailability: async () => ({ available: false, reason: "busy" }),
    createEvent: async () => ({ id: "should-not-be-used" }),
    now: () => new Date("2026-12-09T10:00:00+09:00")
  });
  const result = await service.bookAppointment({
    target: { companyName: "A社", phone: "0612345678" },
    slot: { date: "2026-12-15", time: "10:00" }
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "busy");
});

test("集計は受付突破率と1アポあたり費用を出す", () => {
  const summary = summarizeCampaign([
    { outcome: "appointment_booked", costYen: 100 },
    { outcome: "refused", costYen: 50 },
    { outcome: "gatekeeper_blocked", costYen: 10 },
    { outcome: "voicemail", costYen: 10 }
  ]);
  assert.equal(summary.gatekeeperPassRate, 0.5);
  assert.equal(summary.costPerBookingYen, 170);
});

import { buildOutboundInstruction } from "../src/outbound/live-prompt.js";

test("Gemini Live向け指示は代表者への取り次ぎとAI開示を含む", () => {
  const instruction = buildOutboundInstruction({
    companyName: "RENOVA",
    callerName: "横山",
    context: "電話受付の自動化",
    offer: "電話受付をAIで自動化するご提案です。",
    slotOptions: ["12月15日午前10時", "12月16日午後2時"]
  });
  assert.match(instruction, /代表者様/);
  assert.match(instruction, /AIアシスタント/);
  assert.match(instruction, /check_availability/);
  assert.match(instruction, /12月15日午前10時/);
});

import { buildTransferTwiml } from "../src/live/transfer.js";
import { buildSystemInstruction } from "../src/live/prompt.js";

test("転送TwiMLは担当者番号へDialする", () => {
  const twiml = buildTransferTwiml("+81 90-1234-5678");
  assert.match(twiml, /<Dial>\+819012345678<\/Dial>/);
  assert.throws(() => buildTransferTwiml(""));
});

test("受付指示は人間希望で即転送し、返答を短くする", () => {
  const instruction = buildSystemInstruction({ name: "テスト商店" });
  assert.match(instruction, /transfer_to_human を即座に/);
  assert.match(instruction, /返答は1文/);
});
