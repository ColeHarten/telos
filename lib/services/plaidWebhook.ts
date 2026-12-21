import "server-only";

import { checkBudgetAlerts } from "./budgetAlertService";
import { errorFields, logError, logInfo, logWarn } from "./logging";
import { getWebhookVerificationKey } from "./plaidService";
import { SYNC_BUDGET_MS, syncItemAndRecord, webhookItemsCollection } from "./syncService";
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

/**
 * Syncs the connection a webhook names, as its owner, then checks budget
 * alerts. A webhook names only the item, so the owner comes from
 * plaidWebhookItems, written when the connection registered its webhook.
 * Never throws.
 */
export async function syncFromWebhook(itemId: string): Promise<void> {
  try {
    const owner = await webhookItemsCollection().doc(itemId).get();
    const uid: unknown = owner.get("uid");
    if (typeof uid !== "string") {
      logWarn("webhook", "No owner recorded for this connection", { itemId });
      return;
    }
    const outcome = await syncItemAndRecord(uid, itemId, Date.now() + SYNC_BUDGET_MS);
    logInfo("webhook", "Synced from webhook", { itemId, status: outcome.status });
    if (outcome.status === "synced" && !outcome.more) {
      await checkBudgetAlerts(uid).catch((err: unknown) => logError("budget-alerts", err));
    }
  } catch (err) {
    logError("webhook", err, { itemId });
  }
}
