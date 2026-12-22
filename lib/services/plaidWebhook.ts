import "server-only";

import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { nextJobStep } from "@/lib/reliability/syncJobs";
import { checkBudgetAlerts } from "./budgetAlertService";
import { errorFields, logError, logInfo, logWarn } from "./logging";
import { getWebhookVerificationKey } from "./plaidService";
import { plaidItemsCollection, SYNC_BUDGET_MS, syncItemAndRecord, webhookItemsCollection } from "./syncService";
import { readWebhookKeyId, verifyWebhookToken, type WebhookKey } from "./webhookVerify";

// Plaid rotates its signing keys rarely, so each server instance keeps the ones it has used.
const keyCache = new Map<string, WebhookKey>();
const MAX_CACHED_KEYS = 20;

/** True when the Plaid-Verification header proves Plaid sent this exact body. */
export async function verifyPlaidWebhook(token: string | null, body: string): Promise<boolean> {
  if (!token) return false;
  const keyId = readWebhookKeyId(token);
  if (!keyId) return false;

  let key = keyCache.get(keyId);
  if (!key) {
    try {
      key = await getWebhookVerificationKey(keyId);
    } catch (err) {
      logWarn("webhook", "Could not fetch the verification key", errorFields(err));
      return false;
    }
    if (keyCache.size >= MAX_CACHED_KEYS) keyCache.clear();
    keyCache.set(keyId, key);
  }
  return verifyWebhookToken(token, body, key);
}

/** Store the request before replying to Plaid. Do not recreate a removed connection. */
export async function queueBank(itemId: string, knownOwner?: string): Promise<boolean> {
  const ref = webhookItemsCollection().doc(itemId);
  const revision = randomUUID();
  return getAdminDb().runTransaction(async (tx) => {
    const mapping = await tx.get(ref);
    const owner: unknown = knownOwner ?? mapping.get("uid");
    if (typeof owner !== "string" || !owner) return false;
    if (knownOwner && !(await tx.get(plaidItemsCollection(knownOwner).doc(itemId))).exists) return false;
    if (mapping.exists && mapping.get("uid") !== owner) return false;
    tx.set(ref, { uid: owner, job: revision, dueAt: Date.now() }, { merge: true });
    return true;
  });
}

/** Only the bank sync lease can write transaction pages. The durable marker survives a crash. */
export async function syncFromWebhook(itemId: string, until = Date.now() + SYNC_BUDGET_MS): Promise<void> {
  try {
    const ref = webhookItemsCollection().doc(itemId);
    let waits = 0;
    for (let pass = 0; pass < 16 && Date.now() < until - 1500; pass++) {
      const record = await ref.get();
      const uid: unknown = record.get("uid");
      const revision: unknown = record.get("job");
      if (typeof uid !== "string" || typeof revision !== "string") return;
      const result = await syncItemAndRecord(uid, itemId, Math.min(until, Date.now() + SYNC_BUDGET_MS));
      const more = result.status === "synced" && result.more;
      logInfo("webhook", "Background sync outcome", { itemId, status: result.status, more });
      const step = await getAdminDb().runTransaction(async (tx) => {
        const live = await tx.get(ref);
        const active: unknown = live.get("job");
        if (!live.exists || live.get("uid") !== uid || typeof active !== "string") return "stop";
        const action = nextJobStep(result, revision, active);
        if (action === "finish") {
          tx.update(ref, { job: FieldValue.delete(), dueAt: FieldValue.delete() });
        } else if (action !== "newer" && action !== "stop") {
          // Keep unfinished work, but yield to older jobs on the next scheduled pass.
          tx.update(ref, { dueAt: Date.now() + (action === "defer" ? 60000 : 3000) });
        }
        return action;
      });
      if (step === "finish" && result.status === "synced") {
        await checkBudgetAlerts(uid).catch((error: unknown) => logError("budget-alerts", error));
      }
      if (step === "wait") {
        const ms = Math.min(5000, 500 * 2 ** Math.min(waits++, 4));
        if (Date.now() + ms + 1500 >= until) return;
        await new Promise<void>((resolve) => setTimeout(resolve, ms));
      } else if (step !== "continue" && step !== "newer") return;
    }
  } catch (error) {
    // The revision remains queued if the work could not be committed.
    logError("webhook", error, { itemId });
  }
}

export async function retryBankJobs(until: number) {
  const due = await webhookItemsCollection().where("dueAt", "<=", Date.now()).orderBy("dueAt").limit(25).get();
  let attempted = 0;
  for (const job of due.docs) {
    if (Date.now() >= until - 2500) break;
    attempted++;
    await syncFromWebhook(job.id, Math.min(Date.now() + 15000, until));
  }
  return attempted;
}
