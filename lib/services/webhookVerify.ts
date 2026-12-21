import "server-only";

import { createHash, createPublicKey, timingSafeEqual, verify } from "node:crypto";

/**
 * Checks Plaid's webhook signature. The Plaid-Verification header is an ES256
 * JWT whose claims carry the SHA-256 of the body and when it was sent. Pure,
 * so it can be unit tested; plaidWebhook.ts fetches the key from Plaid.
 */

/** How old a webhook may be, in seconds. Plaid's guidance is five minutes. */
export const MAX_WEBHOOK_AGE_S = 5 * 60;

/** The public key Plaid signs with, as /webhook_verification_key/get returns it. */
export type WebhookKey = { kty: string; crv: string; x: string; y: string; expired_at: number | null };

function decodePart(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The key id from an ES256 token's header, or null if the token isn't one. */
export function readWebhookKeyId(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const header = decodePart(parts[0]);
  if (!header || header.alg !== "ES256") return null;
  const kid = header.kid;
  return typeof kid === "string" && kid.length > 0 && kid.length <= 128 ? kid : null;
}

/** True when `token` signs exactly `body` with `key`, and was sent within the last five minutes. */
export function verifyWebhookToken(token: string, body: string, key: WebhookKey, nowMs: number = Date.now()): boolean {
  try {
    if (!readWebhookKeyId(token) || key.expired_at !== null) return false;
    const [header, claims, signature] = token.split(".");
    const publicKey = createPublicKey({ key: { kty: key.kty, crv: key.crv, x: key.x, y: key.y }, format: "jwk" });
    const signed = verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")
    );
    if (!signed) return false;

    const payload = decodePart(claims);
    if (!payload || typeof payload.iat !== "number" || typeof payload.request_body_sha256 !== "string") return false;
    const age = nowMs / 1000 - payload.iat;
    if (age > MAX_WEBHOOK_AGE_S || age < -MAX_WEBHOOK_AGE_S) return false;

    const claimed = Buffer.from(payload.request_body_sha256);
    const actual = Buffer.from(createHash("sha256").update(body, "utf8").digest("hex"));
    return claimed.length === actual.length && timingSafeEqual(claimed, actual);
  } catch {
    return false;
  }
}

/**
 * Webhooks that start a sync of the connection they name. A sync imports new
 * transactions, and records a login that needs fixing (or was fixed). Anything
 * else is acknowledged and ignored.
 */
const SYNC_TRIGGERS: Partial<Record<string, ReadonlySet<string>>> = {
  TRANSACTIONS: new Set(["SYNC_UPDATES_AVAILABLE", "INITIAL_UPDATE", "HISTORICAL_UPDATE", "DEFAULT_UPDATE", "TRANSACTIONS_REMOVED"]),
  ITEM: new Set(["ERROR", "LOGIN_REPAIRED", "USER_PERMISSION_REVOKED"]),
};

export function webhookStartsSync(type: string, code: string): boolean {
  return Boolean(SYNC_TRIGGERS[type]?.has(code));
}
