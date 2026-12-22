import "server-only";

import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from "node:crypto";
import { logWarn } from "@/lib/services/logging";

// Web Push with no package: VAPID (RFC 8292) signed with ES256, and the
// payload encrypted with aes128gcm (RFC 8291, RFC 8188), all on node:crypto.

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

function toB64u(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromB64u(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

/** The VAPID keys from the environment, or null when alerts aren't set up. */
export function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const subject = process.env.VAPID_SUBJECT?.trim() || (host ? `https://${host}` : "https://localhost");
  return { publicKey, privateKey, subject };
}

/** A signed VAPID token for one push service origin, valid for 12 hours. */
export function vapidJwt(audience: string, vapid: VapidConfig, now: number = Date.now()): string {
  const publicKey = fromB64u(vapid.publicKey);
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error("NEXT_PUBLIC_VAPID_PUBLIC_KEY is not a P-256 public key");
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: vapid.privateKey, x: toB64u(publicKey.subarray(1, 33)), y: toB64u(publicKey.subarray(33, 65)) },
    format: "jwk",
  });
  const header = toB64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toB64u(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject })));
  const input = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${toB64u(signature)}`;
}

/**
 * Encrypts a payload for one subscription (a single aes128gcm record).
 * `salt` and `ecdh` are only passed by tests.
 */
export function encryptPayload(payload: Uint8Array, target: Pick<PushTarget, "p256dh" | "auth">, options: { salt?: Buffer; ecdh?: ECDH } = {}): Buffer {
  const salt = options.salt ?? randomBytes(16);
  const ecdh = options.ecdh ?? createECDH("prime256v1");
  if (!options.ecdh) ecdh.generateKeys();

  const userAgentKey = fromB64u(target.p256dh);
  const authSecret = fromB64u(target.auth);
  const serverKey = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(userAgentKey);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), userAgentKey, serverKey]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const contentKey = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  // 0x02 marks the last (and only) record; no extra padding.
  const plaintext = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);
  const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  return Buffer.concat([salt, recordSize, Buffer.from([serverKey.length]), serverKey, encrypted]);
}

export type PushResult = "sent" | "gone" | "failed";

/** Sends one message. "gone" means the subscription has ended and should be deleted. */
export async function sendPush(target: PushTarget, message: unknown, vapid: VapidConfig): Promise<PushResult> {
  try {
    const audience = new URL(target.endpoint).origin;
    const body = encryptPayload(Buffer.from(JSON.stringify(message)), target);
    const response = await fetch(target.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(6000),
      headers: {
        TTL: String(24 * 3600),
        Urgency: "normal",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        Authorization: `vapid t=${vapidJwt(audience, vapid)}, k=${vapid.publicKey}`,
      },
      body: new Uint8Array(body),
    });
    if (response.status === 404 || response.status === 410) return "gone";
    if (!response.ok) {
      logWarn("web-push", "Push service refused the message", { status: response.status, host: new URL(target.endpoint).hostname });
      return "failed";
    }
    return "sent";
  } catch (err) {
    logWarn("web-push", "Push send failed", { reason: err instanceof Error ? err.message : "unknown" });
    return "failed";
  }
}
