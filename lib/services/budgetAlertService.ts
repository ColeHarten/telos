import "server-only";

import { randomUUID } from "node:crypto";
import { reserveDelivery, settleDelivery, type DeliveryRecord } from "@/lib/reliability/delivery12";
import { FieldValue } from "firebase-admin/firestore";
import { alertKey, type BudgetAlert, dueBudgetAlerts, monthKeyInZone, readBudgetAlertSettings, toNotifications, type AlertCategory } from "@/lib/budgetAlerts";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { pushSubscriptionsCollection, sendToUser } from "@/lib/services/pushService";
import { toTransaction, type TransactionDocData } from "@/lib/transactionDocs";
import type { CategoryKind, Transaction } from "@/lib/types/types";

/**
 * Sends any budget alerts now due for the user's current month. Runs after
 * each completed sync and after committed budget or transaction changes. Costs one read when alerts are off; otherwise reads
 * the month's budget, categories, and transactions. Each category and level
 * is logged in users/{uid}/budgetAlertLog/{YYYY-MM}, so it alerts once a month.
 */
export async function checkBudgetAlerts(uid: string, now: Date = new Date()): Promise<{ sent: number }> {
  const user = getAdminDb().collection("users").doc(uid);
  const settingsSnap = await user.collection("settings").doc("app").get();
  const settings = readBudgetAlertSettings(settingsSnap.get("budgetAlerts"));
  if (!settings.enabled) return { sent: 0 };

  const devices = await pushSubscriptionsCollection(uid).limit(1).get();
  if (devices.empty) return { sent: 0 };

  const monthKey = monthKeyInZone(now, settings.timeZone);
  const logRef = user.collection("budgetAlertLog").doc(monthKey);
  const [budgetSnap, categorySnap, transactionSnap, logSnap] = await Promise.all([
    user.collection("budgets").doc(monthKey).get(),
    user.collection("categories").where("kind", "==", "expense").get(),
    user.collection("transactions").where("date", ">=", `${monthKey}-01`).where("date", "<=", `${monthKey}-31`).get(),
    logRef.get(),
  ]);

  const categories: AlertCategory[] = categorySnap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      name: typeof data.name === "string" ? data.name : "A category",
      kind: data.kind as CategoryKind,
      isArchived: data.isArchived === true,
      estimatedMonthly: Number(data.estimatedMonthly ?? 0),
    };
  });
  const transactions: Transaction[] = transactionSnap.docs.flatMap((doc) => {
    const data = doc.data() as TransactionDocData;
    if (data.removedByPlaid) return [];
    return [{ ...toTransaction(doc.id, data), originAccName: "" }];
  });
  const sentMap = (logSnap.get("sent") ?? {}) as Record<string, unknown>;
  const alreadySent = new Set(Object.keys(sentMap).filter((key) => sentMap[key] === true));
  for (const category of categories) {
    if (alreadySent.has(alertKey(category.id, 100))) alreadySent.add(alertKey(category.id, settings.nearPct));
  }

  const alerts = dueBudgetAlerts({
    transactions,
    categories,
    lines: (budgetSnap.get("lines") ?? {}) as Record<string, { planned?: number }>,
    monthKey,
    nearPct: settings.nearPct,
    alreadySent,
  });
  if (alerts.length === 0) return { sent: 0 };

  return deliverReserved(uid, monthKey, settings.nearPct, alerts);
}

/** Reserve before I/O. A Firestore transaction can be replayed, so no push belongs inside it. */
async function deliverReserved(uid: string, period: string, near: number, alerts: BudgetAlert[]) {
  const db = getAdminDb();
  const ref = db.collection("users").doc(uid).collection("budgetAlertLog").doc(period);
  const ticket = randomUUID();
  const claimed = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const history = (snapshot.get("sent") ?? {}) as Record<string, boolean>;
    const records = (snapshot.get("delivery") ?? {}) as Record<string, DeliveryRecord>;
    const patch: Record<string, DeliveryRecord> = {};
    const selected: BudgetAlert[] = [];
    for (const alert of alerts) {
      const id = alert.categoryId;
      if (history[alertKey(id, 100)] || history[alertKey(id, alert.level)]) continue;
      const key = `category_${id}`;
      const prior = records[key] ?? { covered: [], reservation: null, retryAfter: 0 };
      const claim = reserveDelivery(prior, { ticket, now: Date.now(), ttlMs: 120000, threshold: alert.level, warning: near });
      if (!claim) continue;
      patch[key] = claim;
      selected.push(alert);
    }
    if (selected.length) tx.set(ref, { delivery: patch }, { merge: true });
    return selected;
  });
  if (!claimed.length) return { sent: 0 };

  // With a summary, one acceptance covers the entire group. Individual notifications
  // are settled separately, even when several are due in the same minute.
  const messages = toNotifications(claimed);
  const receipts = await Promise.allSettled(messages.map((message) => sendToUser(uid, [message])));
  const accepted = receipts.map((r) => r.status === "fulfilled" ? r.value.sent : 0);
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const latest = (snapshot.get("delivery") ?? {}) as Record<string, DeliveryRecord>;
    const delivery: Record<string, DeliveryRecord> = {};
    const sent: Record<string, boolean> = {};
    claimed.forEach((alert, i) => {
      const key = `category_${alert.categoryId}`;
      if (!latest[key]) return;
      const n = accepted[messages.length === 1 ? 0 : i] ?? 0;
      const final = settleDelivery(latest[key], ticket, n, Date.now());
      if (!final) return;
      delivery[key] = final;
      if (n > 0) for (const mark of alert.marks) sent[mark] = true;
    });
    if (Object.keys(delivery).length) {
      // Never merge an empty map into sent: it would clear other categories' history.
      tx.set(ref, { delivery, ...(Object.keys(sent).length ? { sent } : {}), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
  });
  return { sent: accepted.reduce((sum, n) => sum + n, 0) };
}
