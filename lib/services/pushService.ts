import "server-only";

import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { PushNotification } from "@/lib/budgetAlerts";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { logWarn } from "@/lib/services/logging";
import { sendPush, vapidConfig, type PushTarget } from "@/lib/services/webPush";

// One doc per device that turned alerts on. Admin SDK only: the Firestore
// rules don't list this collection, so browsers can't read or write it.
export function pushSubscriptionsCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("pushSubscriptions");
}

function subscriptionId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 40);
}

export async function saveSubscription(uid: string, target: PushTarget): Promise<void> {
  await pushSubscriptionsCollection(uid)
    .doc(subscriptionId(target.endpoint))
    .set({ ...target, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

export async function removeSubscription(uid: string, endpoint: string): Promise<void> {
  await pushSubscriptionsCollection(uid).doc(subscriptionId(endpoint)).delete();
}

export type SendSummary = { configured: boolean; devices: number; sent: number; failed: number };

/** Sends each notification to every device of the user, deleting subscriptions that have ended. */
export async function sendToUser(uid: string, notifications: readonly PushNotification[]): Promise<SendSummary> {
  const vapid = vapidConfig();
  if (!vapid) {
    logWarn("push", "VAPID keys are not set, so no alerts were sent");
    return { configured: false, devices: 0, sent: 0, failed: 0 };
  }
  const snap = await pushSubscriptionsCollection(uid).get();
  const summary: SendSummary = { configured: true, devices: snap.size, sent: 0, failed: 0 };

  for (const doc of snap.docs) {
    const data = doc.data();
    if (typeof data.endpoint !== "string" || typeof data.p256dh !== "string" || typeof data.auth !== "string") {
      await doc.ref.delete();
      continue;
    }
    const target: PushTarget = { endpoint: data.endpoint, p256dh: data.p256dh, auth: data.auth };
    for (const notification of notifications) {
      const result = await sendPush(target, notification, vapid);
      if (result === "gone") {
        await doc.ref.delete();
        break;
      }
      if (result === "sent") summary.sent += 1;
      else summary.failed += 1;
    }
  }
  return summary;
}
