import { createDecipheriv, createECDH, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptPayload, vapidJwt } from "@/lib/services/webPush";

// The receiving side of RFC 8291, as a browser would decrypt the message.
function decrypt(body: Buffer, userAgent: ReturnType<typeof createECDH>, authSecret: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const serverKey = body.subarray(21, 21 + idLength);
  const data = body.subarray(21 + idLength);
  const shared = userAgent.computeSecret(serverKey);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), userAgent.getPublicKey(), serverKey]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
}

describe("encryptPayload", () => {
  it("produces an aes128gcm record the subscriber can decrypt", () => {
    const userAgent = createECDH("prime256v1");
    userAgent.generateKeys();
    const authSecret = randomBytes(16);
    const message = Buffer.from(JSON.stringify({ title: "Groceries is over budget" }));

    const body = encryptPayload(message, {
      p256dh: userAgent.getPublicKey().toString("base64url"),
      auth: authSecret.toString("base64url"),
    });

    expect(body.readUInt32BE(16)).toBe(4096);
    expect(body[20]).toBe(65);
    const plain = decrypt(body, userAgent, authSecret);
    expect(plain[plain.length - 1]).toBe(2);
    expect(plain.subarray(0, -1).toString()).toBe(message.toString());
  });
});

describe("vapidJwt", () => {
  it("is an ES256 token for the push service origin, signed by the VAPID key", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const pub = publicKey.export({ format: "jwk" });
    const raw = Buffer.concat([Buffer.from([4]), Buffer.from(String(pub.x), "base64url"), Buffer.from(String(pub.y), "base64url")]);
    const vapid = { publicKey: raw.toString("base64url"), privateKey: String(privateKey.export({ format: "jwk" }).d), subject: "https://example.com" };

    const token = vapidJwt("https://web.push.apple.com", vapid, Date.UTC(2026, 10, 28));
    const [header, claims, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
    const body = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(body.aud).toBe("https://web.push.apple.com");
    expect(body.sub).toBe("https://example.com");
    expect(body.exp).toBe(Date.UTC(2026, 10, 28) / 1000 + 12 * 3600);

    const ok = verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: createPublicKey({ key: pub, format: "jwk" }), dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")
    );
    expect(ok).toBe(true);
  });
});
