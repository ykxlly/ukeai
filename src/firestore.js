import { Firestore } from "@google-cloud/firestore";
import { config } from "./config.js";

let cachedDb;

export function getDb() {
  if (!cachedDb) {
    cachedDb = new Firestore({
      projectId: config.googleCloudProject || undefined,
      databaseId: config.firestoreDatabaseId
    });
  }

  return cachedDb;
}

export function businessRef(businessId = "default") {
  return getDb().collection("businesses").doc(businessId);
}

export async function getBusiness(businessId = "default") {
  const snapshot = await businessRef(businessId).get();
  return snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function setBusiness(data, businessId = "default") {
  const now = new Date().toISOString();
  await businessRef(businessId).set(
    {
      ...data,
      updatedAt: now,
      createdAt: data.createdAt ?? now
    },
    { merge: true }
  );
}

export async function listCollection(collectionName, limit = 25) {
  const snapshot = await businessRef().collection(collectionName).orderBy("createdAt", "desc").limit(limit).get();
  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data()
  }));
}

export async function getCollectionDoc(collectionName, docId) {
  const snapshot = await businessRef().collection(collectionName).doc(docId).get();
  return snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function createCollectionDoc(collectionName, data) {
  const now = new Date().toISOString();
  const ref = await businessRef().collection(collectionName).add({
    ...data,
    createdAt: now,
    updatedAt: now
  });

  return { id: ref.id };
}

export async function updateCollectionDoc(collectionName, docId, data) {
  const now = new Date().toISOString();
  await businessRef().collection(collectionName).doc(docId).set(
    {
      ...data,
      updatedAt: now
    },
    { merge: true }
  );
}

export async function createOpsLog({ event, level = "info", message = "", tag = "", bookingId = "", callbackId = "", metadata = {} }) {
  return createCollectionDoc("opsLogs", {
    event,
    level,
    message,
    tag,
    bookingId,
    callbackId,
    metadata
  });
}

// startMinute / endMinute は同日内の [開始, 終了) 区間。
// key は呼び出し側で生成した SHA-256 の16進文字列。
// 日付ごとに1ドキュメントをロック台帳とし、同日の予約区間を
// トランザクション内で比較するため、開始時刻が異なる重なりも防げる。
export async function reserveBooking({ key, date, startMinute, endMinute, booking }) {
  const db = getDb();
  const base = businessRef();
  const keyRef = base.collection("idempotencyKeys").doc(key);
  const dayRef = base.collection("slotLocks").doc(date);
  const bookingRef = base.collection("bookings").doc(key);

  return db.runTransaction(async (tx) => {
    // Firestore のトランザクションでは、すべての読み取りを先に行う。
    const [keySnap, daySnap] = await Promise.all([tx.get(keyRef), tx.get(dayRef)]);

    if (keySnap.exists) {
      const saved = keySnap.data();
      if (saved.result) return { state: "completed", result: saved.result };
      return { state: "pending" };
    }

    const locks = daySnap.exists ? (daySnap.data().locks ?? {}) : {};
    const overlaps = Object.values(locks).some(
      (lock) => startMinute < lock.endMinute && endMinute > lock.startMinute
    );
    if (overlaps) return { state: "busy" };

    const now = new Date().toISOString();
    tx.set(dayRef, {
      locks: {
        ...locks,
        [key]: { startMinute, endMinute }
      },
      updatedAt: now
    });
    tx.create(keyRef, {
      state: "pending",
      bookingId: bookingRef.id,
      date,
      createdAt: now,
      updatedAt: now
    });
    tx.create(bookingRef, {
      ...booking,
      status: "pending",
      calendarStatus: "pending",
      calendarEventId: "",
      calendarEventUrl: "",
      createdAt: now,
      updatedAt: now
    });
    return { state: "reserved", bookingId: bookingRef.id };
  });
}

// Calendarの結果、予約、冪等応答を同一トランザクションで保存する。
// Calendar失敗時は折り返し記録も同時に作成し、枠は調査まで保持する。
export async function finishBooking({ key, calendarEvent, result }) {
  const db = getDb();
  const base = businessRef();
  const keyRef = base.collection("idempotencyKeys").doc(key);
  const bookingRef = base.collection("bookings").doc(key);
  const callbackRef = base.collection("callbackRequests").doc(key);

  return db.runTransaction(async (tx) => {
    const [keySnap, bookingSnap] = await Promise.all([tx.get(keyRef), tx.get(bookingRef)]);
    if (!keySnap.exists || !bookingSnap.exists) {
      throw new Error("Reserved booking is missing");
    }
    if (keySnap.data().result) return keySnap.data().result;

    const booking = bookingSnap.data();
    const now = new Date().toISOString();
    if (calendarEvent.skipped) {
      tx.set(callbackRef, {
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        preferredTime: `${booking.date} ${booking.startTime}`,
        serviceType: booking.serviceType,
        reason: calendarEvent.reason ?? "calendar_create_failed",
        failureDetail: calendarEvent.errorMessage ?? "",
        status: "open",
        bookingId: bookingRef.id,
        createdAt: now,
        updatedAt: now
      });
      tx.update(bookingRef, {
        status: "calendar_failed",
        calendarStatus: "failed",
        updatedAt: now
      });
    } else {
      tx.update(bookingRef, {
        status: "confirmed",
        calendarStatus: "created",
        calendarEventId: calendarEvent.id ?? "",
        calendarEventUrl: calendarEvent.htmlLink ?? "",
        updatedAt: now
      });
    }
    tx.update(keyRef, { state: "completed", result, updatedAt: now });
    return result;
  });
}

// 空き確認で busy / 確認不能だった場合の確定処理。
// 仮枠を解放し、確認不能の場合は折り返し記録を作成する。
export async function finishUnavailableReservation({ key, reason, result }) {
  const db = getDb();
  const base = businessRef();
  const keyRef = base.collection("idempotencyKeys").doc(key);
  const bookingRef = base.collection("bookings").doc(key);
  const callbackRef = base.collection("callbackRequests").doc(key);

  return db.runTransaction(async (tx) => {
    const [keySnap, bookingSnap] = await Promise.all([tx.get(keyRef), tx.get(bookingRef)]);
    if (!keySnap.exists || !bookingSnap.exists) {
      throw new Error("Reserved booking is missing");
    }
    if (keySnap.data().result) return keySnap.data().result;

    const booking = bookingSnap.data();
    const dayRef = base.collection("slotLocks").doc(booking.date);
    const daySnap = await tx.get(dayRef);
    const locks = daySnap.exists ? { ...(daySnap.data().locks ?? {}) } : {};
    delete locks[key];
    const now = new Date().toISOString();

    tx.set(dayRef, { locks, updatedAt: now });
    tx.update(bookingRef, {
      status: reason === "busy" ? "busy" : "availability_unknown",
      calendarStatus: reason === "busy" ? "busy" : "unknown",
      updatedAt: now
    });
    if (reason !== "busy") {
      tx.set(callbackRef, {
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        preferredTime: `${booking.date} ${booking.startTime}`,
        serviceType: booking.serviceType,
        reason,
        status: "open",
        bookingId: bookingRef.id,
        createdAt: now,
        updatedAt: now
      });
    }
    tx.update(keyRef, { state: "completed", result, updatedAt: now });
    return result;
  });
}
