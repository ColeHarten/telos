import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { dueBudgetAlerts, monthKeyInZone, readBudgetAlertSettings, toNotifications, type AlertCategory } from "@/lib/budgetAlerts";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { pushSubscriptionsCollection, sendToUser } from "@/lib/services/pushService";
import { toTransaction, type TransactionDocData } from "@/lib/transactionDocs";
import type { CategoryKind, Transaction } from "@/lib/types/types";

/**
 * Sends any budget alerts now due for the user's current month. Runs after
 * each completed sync. Costs one read when alerts are off; otherwise reads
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

  const alerts = dueBudgetAlerts({
    transactions,
    categories,
    lines: (budgetSnap.get("lines") ?? {}) as Record<string, { planned?: number }>,
    monthKey,
    nearPct: settings.nearPct,
    alreadySent,
  });
  if (alerts.length === 0) return { sent: 0 };

  const summary = await sendToUser(uid, toNotifications(alerts));
  if (!summary.configured) return { sent: 0 };

  // Logged even if a device missed it, so a failing device can't cause repeats.
  const marks: Record<string, boolean> = {};
  for (const alert of alerts) for (const key of alert.marks) marks[key] = true;
  await logRef.set({ sent: marks, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { sent: summary.sent };
}
