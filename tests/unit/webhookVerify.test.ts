import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readWebhookKeyId, verifyWebhookToken, webhookStartsSync, type WebhookKey } from "@/lib/services/webhookVerify";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const BODY = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item-1" });

function keyPair(): { privateKey: KeyObject; key: WebhookKey } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  return { privateKey, key: { kty: String(jwk.kty), crv: String(jwk.crv), x: String(jwk.x), y: String(jwk.y), expired_at: null } };
}

const signer = keyPair();

function part(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function token(body: string, options: { iat?: number; alg?: string; privateKey?: KeyObject } = {}): string {
  const header = part({ alg: options.alg ?? "ES256", kid: "key-1", typ: "JWT" });
  const claims = part({
    iat: options.iat ?? Math.floor(NOW / 1000),
    request_body_sha256: createHash("sha256").update(body).digest("hex"),
  });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), {
    key: options.privateKey ?? signer.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${claims}.${signature.toString("base64url")}`;
}

describe("verifyWebhookToken", () => {
  it("accepts a token that signs the body", () => {
    expect(verifyWebhookToken(token(BODY), BODY, signer.key, NOW)).toBe(true);
  });

  it("rejects a body that was changed", () => {
    expect(verifyWebhookToken(token(BODY), BODY.replace("item-1", "item-2"), signer.key, NOW)).toBe(false);
  });

  it("rejects a token more than five minutes old", () => {
    expect(verifyWebhookToken(token(BODY, { iat: Math.floor(NOW / 1000) - 301 }), BODY, signer.key, NOW)).toBe(false);
  });

  it("rejects a token signed with another key", () => {
    expect(verifyWebhookToken(token(BODY, { privateKey: keyPair().privateKey }), BODY, signer.key, NOW)).toBe(false);
  });

  it("rejects an expired key", () => {
    expect(verifyWebhookToken(token(BODY), BODY, { ...signer.key, expired_at: 1 }, NOW)).toBe(false);
  });

  it("rejects any algorithm but ES256, and malformed tokens", () => {
    expect(verifyWebhookToken(token(BODY, { alg: "HS256" }), BODY, signer.key, NOW)).toBe(false);
    expect(verifyWebhookToken("", BODY, signer.key, NOW)).toBe(false);
    expect(verifyWebhookToken("a.b.c", BODY, signer.key, NOW)).toBe(false);
  });
});

describe("readWebhookKeyId", () => {
  it("reads the key id from the header", () => {
    expect(readWebhookKeyId(token(BODY))).toBe("key-1");
    expect(readWebhookKeyId("not-a-token")).toBeNull();
  });
});

describe("webhookStartsSync", () => {
  it("syncs on new transactions and login changes only", () => {
    expect(webhookStartsSync("TRANSACTIONS", "SYNC_UPDATES_AVAILABLE")).toBe(true);
    expect(webhookStartsSync("ITEM", "ERROR")).toBe(true);
    expect(webhookStartsSync("ITEM", "LOGIN_REPAIRED")).toBe(true);
    expect(webhookStartsSync("ITEM", "WEBHOOK_UPDATE_ACKNOWLEDGED")).toBe(false);
    expect(webhookStartsSync("HOLDINGS", "DEFAULT_UPDATE")).toBe(false);
  });
});
