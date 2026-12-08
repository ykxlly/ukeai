import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import { checkCalendarAvailability, createCalendarEvent, normalizeDate, normalizeTime } from "../calendar.js";
import { config } from "../config.js";
import {
  createCollectionDoc,
  createOpsLog,
  finishBooking,
  finishUnavailableReservation,
  getBusiness,
  reserveBooking
} from "../firestore.js";

export const dialogflowRouter = express.Router();

function secretMatches(candidate, expected) {
  if (typeof candidate !== "string") return false;
  // 固定長のダイジェスト同士を比較し、入力長による例外を避ける。
  const actualHash = createHash("sha256").update(candidate).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

async function logSafely(entry) {
  try {
    await createOpsLog(entry);
  } catch (logError) {
    console.error("Failed to write ops log", logError);
  }
}

async function finishUnavailableBooking(key, availability) {
  const busy = availability.reason === "busy";
  const result = busy
    ? {
        message: "申し訳ありません。その時間はすでに予約が入っています。別の時間をご希望ください。",
        parameters: { booking_status: "busy", availability_status: "busy" }
      }
    : {
        message: "空き状況を確認できませんでした。担当者から折り返し確認いたします。",
        parameters: {
          booking_status: "unknown",
          availability_status: "unknown",
          callback_request_id: key,
          callback_status: "open"
        }
      };
  return finishUnavailableReservation({
    key,
    reason: availability.reason ?? "calendar_check_failed",
    result
  });
}

dialogflowRouter.post("/", async (req, res) => {
  try {
    const expected = config.dialogflow.webhookSecret;
    if (!expected) {
      return res.status(503).json({ error: "Webhook unavailable" });
    }
    const headerMatches = secretMatches(req.headers["x-webhook-secret"], expected);
    const queryMatches = secretMatches(req.query.token, expected);
    if (!headerMatches && !queryMatches) {
      await logSafely({
        event: "webhook_unauthorized",
        level: "warn",
        message: "Dialogflow webhook request rejected due to invalid secret"
      });
      return res.status(401).json({ error: "Unauthorized" });
    }

    const tag = req.body?.fulfillmentInfo?.tag ?? "default";
    const parameters = req.body?.sessionInfo?.parameters ?? {};

    const handler = webhookHandlers[tag] ?? webhookHandlers.default;
    const result = await handler(parameters, req.body);

    res.json({
      fulfillment_response: {
        messages: [
          {
            text: {
              text: [result.message]
            }
          }
        ]
      },
      sessionInfo: {
        parameters: result.parameters ?? {}
      }
    });
  } catch (error) {
    console.error("Dialogflow webhook failed", error);
    await logSafely({
      event: "webhook_failed",
      level: "error",
      message: error.message,
      tag: req.body?.fulfillmentInfo?.tag ?? "unknown"
    });
    return res.json({
      fulfillment_response: {
        messages: [
          {
            text: {
              text: ["申し訳ありません。ただいま確認できません。担当者から折り返しご連絡いたします。"]
            }
          }
        ]
      },
      sessionInfo: {
        parameters: { webhook_status: "failed" }
      }
    });
  }
});

// Gemini Live の関数実行（src/live/tools.js）からも流用するため公開する。
export const webhookHandlers = {
  async check_availability(parameters) {
    const date = normalizeDate(parameters.date);
    const time = normalizeTime(parameters.time);
    const availability = await checkCalendarAvailability({
      date,
      time,
      durationMinutes: Number(parameters.duration_minutes ?? 60)
    });

    const status = availability.available
      ? "available"
      : availability.reason === "busy"
        ? "busy"
        : "unknown";
    const message =
      status === "available"
        ? "空き状況を確認しました。現時点ではご希望時間で受付可能です。"
        : status === "busy"
          ? "申し訳ありません。その時間はすでに予約が入っています。別の時間をご希望ください。"
          : "空き状況を確認できませんでした。担当者から折り返し確認いたします。";

    return {
      message,
      parameters: {
        ...parameters,
        date,
        time,
        availability_status: status
      }
    };
  },

  async create_booking(parameters, body) {
    const date = normalizeDate(parameters.date);
    const time = normalizeTime(parameters.time);
    const durationMinutes = Number(parameters.duration_minutes ?? 60);
    const session = body?.sessionInfo?.session;
    const phone = String(parameters.phone ?? "").trim();
    const service = String(parameters.service_type ?? "").trim();

    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
    const parsedDate = dateMatch ? new Date(`${date}T00:00:00.000Z`) : null;
    const validDate =
      parsedDate && !Number.isNaN(parsedDate.valueOf()) && parsedDate.toISOString().slice(0, 10) === date;
    const hour = timeMatch ? Number(timeMatch[1]) : -1;
    const minute = timeMatch ? Number(timeMatch[2]) : -1;
    const startMinute = hour * 60 + minute;
    const endMinute = startMinute + durationMinutes;
    if (
      typeof session !== "string" ||
      !session.trim() ||
      !phone ||
      !validDate ||
      !timeMatch ||
      hour > 23 ||
      minute > 59 ||
      !Number.isInteger(durationMinutes) ||
      durationMinutes <= 0 ||
      endMinute > 1440
    ) {
      return {
        message: "予約内容を確認できませんでした。日時とお電話番号をもう一度お伝えください。",
        parameters: { booking_status: "invalid" }
      };
    }

    const key = createHash("sha256")
      .update(JSON.stringify([session, date, time, phone, service]))
      .digest("hex");
    const booking = {
      customerName: parameters.name ?? "",
      customerPhone: phone,
      date,
      startTime: time,
      serviceType: service,
      peopleCount: parameters.people_count ?? 1,
      durationMinutes,
      memo: parameters.memo ?? ""
    };

    // 先に冪等キーと枠を確保する。同一キーの再送はCalendarを再実行しない。
    const reservation = await reserveBooking({ key, date, startMinute, endMinute, booking });
    if (reservation.state === "completed") return reservation.result;
    if (reservation.state === "pending") {
      return {
        message: "予約を確認中です。担当者から折り返しご連絡いたします。",
        parameters: { booking_status: "pending" }
      };
    }
    if (reservation.state === "busy") {
      return {
        message: "申し訳ありません。その時間はすでに予約が入っています。別の時間をご希望ください。",
        parameters: { booking_status: "busy", availability_status: "busy" }
      };
    }

    const availability = await checkCalendarAvailability({ date, time, durationMinutes });
    if (!availability.available) {
      return finishUnavailableBooking(key, availability);
    }

    const calendarEvent = await createCalendarEvent({
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      date,
      time,
      serviceType: service,
      memo: booking.memo,
      durationMinutes
    });
    const result = calendarEvent.skipped
      ? {
          message: "予約カレンダーへの登録を確認できませんでした。担当者から折り返し確認いたします。",
          parameters: {
            booking_id: reservation.bookingId,
            booking_status: "calendar_failed",
            calendar_status: "failed",
            callback_request_id: key,
            callback_status: "open"
          }
        }
      : {
          message: "予約が完了しました。ご来店をお待ちしております。",
          parameters: {
            booking_id: reservation.bookingId,
            booking_status: "confirmed",
            calendar_event_id: calendarEvent.id ?? "",
            booking_date: date,
            booking_time: time
          }
        };

    const savedResult = await finishBooking({ key, calendarEvent, result });
    await logSafely({
      event: calendarEvent.skipped ? "calendar_failed" : "booking_created",
      level: calendarEvent.skipped ? "error" : "info",
      message: calendarEvent.skipped
        ? (calendarEvent.errorMessage ?? calendarEvent.reason ?? "Calendar event creation failed")
        : "Booking created from Dialogflow webhook",
      tag: "create_booking",
      bookingId: reservation.bookingId,
      metadata: {
        customerName: booking.customerName,
        date: booking.date,
        startTime: booking.startTime,
        calendarEventId: calendarEvent.id ?? ""
      }
    });
    if (calendarEvent.id) {
      await logSafely({
        event: "calendar_created",
        level: "info",
        message: "Calendar event created for booking",
        tag: "create_booking",
        bookingId: reservation.bookingId,
        metadata: { calendarEventId: calendarEvent.id }
      });
    }
    return savedResult;
  },

  async get_business_info(parameters) {
    const business = await getBusiness();
    const hours = business?.businessHoursText ?? "営業時間は平日10時から20時、土日祝日は10時から18時です。定休日は水曜日です。";

    return {
      message: hours,
      parameters
    };
  },

  async create_callback_request(parameters) {
    const created = await createCollectionDoc("callbackRequests", {
      customerName: parameters.name ?? "",
      customerPhone: parameters.phone ?? "",
      reason: parameters.reason ?? parameters.memo ?? "",
      preferredTime: parameters.preferred_time ?? "",
      status: "open"
    });
    await createOpsLog({
      event: "callback_created",
      level: "info",
      message: "Callback request created from Dialogflow webhook",
      tag: "create_callback_request",
      callbackId: created.id
    });

    return {
      message: "承知しました。担当者より折り返しご連絡いたします。",
      parameters: {
        callback_request_id: created.id,
        callback_status: "open"
      }
    };
  },

  async save_call_summary(parameters, body) {
    const created = await createCollectionDoc("calls", {
      callerPhone: parameters.phone ?? "",
      intent: parameters.intent ?? "",
      result: parameters.result ?? "handled",
      summary: parameters.summary ?? "",
      transcript: parameters.transcript ?? "",
      rawSession: body?.sessionInfo?.session ?? ""
    });

    return {
      message: "通話内容を保存しました。",
      parameters: {
        call_id: created.id
      }
    };
  },

  async default(parameters) {
    await createOpsLog({
      event: "unknown_webhook_tag",
      level: "warn",
      message: "Unknown or missing Dialogflow webhook tag",
      tag: "default"
    });

    return {
      message: "Webhookは正常に応答しています。",
      parameters
    };
  }
};
