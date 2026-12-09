// 発信キャンペーンの実行層。
// 実回線（Twilio 発信）は未接続で、ここでは pathway を回すシミュレーションと、
// アポ確定の条件判定までを実装する。回線を繋ぐときは dial を差し替える。

// calendar.js は googleapis に依存するため、実際に予約するときだけ読み込む。
async function defaultCheckAvailability(args) {
  const { checkCalendarAvailability } = await import("../calendar.js");
  return checkCalendarAvailability(args);
}

async function defaultCreateEvent(args) {
  const { createCalendarEvent } = await import("../calendar.js");
  return createCalendarEvent(args);
}
import { estimateCallCost, isWithinCallingWindow, prepareCallList, retryDecision, summarizeCampaign } from "./campaign.js";
import { advancePathway, openingLine } from "./pathway.js";

export function createOutboundService({
  store,
  checkAvailability = defaultCheckAvailability,
  createEvent = defaultCreateEvent,
  sendConfirmation = null,
  now = () => new Date()
} = {}) {
  if (!store) throw new Error("store is required");

  return {
    async createCampaign({ name, targets = [] }) {
      const doNotCall = await store.doNotCallSet();
      const { accepted, rejected } = prepareCallList(targets, { doNotCall });
      const campaign = await store.createCampaign({ name, targets: accepted });
      return { campaign, rejected };
    },

    // 相手の発話列を与えて pathway を最後まで回す。実通話の代わりに使う検証用。
    async simulateCall({ campaignId, target, utterances = [], answeredBy = "", slot = null, context = {} }) {
      if (!isWithinCallingWindow(now()) && !context.ignoreCallingWindow) {
        return { skipped: true, reason: "outside_calling_window" };
      }

      const callContext = {
        companyName: context.companyName ?? "",
        callerName: context.callerName ?? "",
        contactName: target.contactName ?? "",
        department: target.department ?? "",
        targetType: target.targetType ?? (target.department ? "department" : "representative"),
        context: target.context ?? target.reason ?? "",
        offer: context.offer ?? "",
        slotOptions: context.slotOptions ?? []
      };

      const transcript = [{ speaker: "ai", stage: "gatekeeper", text: openingLine(callContext) }];
      let stage = "gatekeeper";
      let outcome = "no_answer";
      let stageMinutes = { gatekeeper: 0, decisionMaker: 0 };
      let booking = null;

      const inputs = answeredBy ? [{ answeredBy }] : utterances.map((text) => ({ utterance: text }));

      for (const input of inputs) {
        transcript.push({ speaker: "callee", stage, text: input.utterance ?? `(${input.answeredBy})` });
        const step = advancePathway({ stage, ...input, context: callContext });
        if (stage === "gatekeeper") stageMinutes.gatekeeper += 0.5;
        else stageMinutes.decisionMaker += 1;

        if (step.say) transcript.push({ speaker: "ai", stage: step.stage, text: step.say });
        stage = step.stage;

        if (step.action === "book") {
          booking = await this.bookAppointment({ target, slot, context: callContext });
          outcome = booking.ok ? "appointment_booked" : "callback_requested";
          transcript.push({
            speaker: "ai",
            stage: "done",
            text: booking.ok
              ? `${slot.date} ${slot.time} で確定しました。確認をお送りします。`
              : "日時の確定ができませんでした。担当者より改めてご連絡いたします。"
          });
          break;
        }
        if (step.action === "transfer") {
          outcome = "transferred_to_human";
          break;
        }
        if (stage === "done") {
          outcome = step.outcome;
          break;
        }
      }

      const cost = estimateCallCost({
        phone: target.phone,
        gatekeeperMinutes: stageMinutes.gatekeeper,
        decisionMakerMinutes: stageMinutes.decisionMaker
      });

      const record = await store.recordCall({
        campaignId,
        phone: target.phone,
        companyName: target.companyName,
        contactName: target.contactName ?? "",
        context: target.context ?? "",
        outcome,
        reachedStage: stage,
        transcript,
        booking: booking?.ok ? booking : null,
        costYen: cost.yen,
        costBreakdown: cost.breakdown,
        addToDoNotCall: outcome === "do_not_call" || outcome === "wrong_number"
      });

      return { record, booking };
    },

    // アポ確定の条件4つ（設計書）を満たしたときだけ ok を返す。
    async bookAppointment({ target, slot, context = {} }) {
      if (!slot?.date || !slot?.time) return { ok: false, reason: "slot_required" };

      const availability = await checkAvailability({
        date: slot.date,
        time: slot.time,
        durationMinutes: slot.durationMinutes ?? 30
      });
      if (!availability.available) return { ok: false, reason: availability.reason ?? "busy" };

      const event = await createEvent({
        customerName: target.contactName || target.companyName,
        customerPhone: target.phone,
        date: slot.date,
        time: slot.time,
        serviceType: context.offer ? "面談" : "面談",
        memo: target.context ?? "",
        durationMinutes: slot.durationMinutes ?? 30
      });
      if (!event?.id) return { ok: false, reason: event?.reason ?? "calendar_create_failed" };

      let confirmation = { sent: false, reason: "not_configured" };
      if (sendConfirmation) {
        confirmation = await sendConfirmation({ target, slot, event });
      }

      return {
        ok: true,
        date: slot.date,
        time: slot.time,
        eventId: event.id,
        eventLink: event.htmlLink ?? null,
        confirmation
      };
    },

    async campaignSummary(campaignId) {
      const calls = await store.listCalls(campaignId);
      return summarizeCampaign(calls);
    },

    retryDecision
  };
}
