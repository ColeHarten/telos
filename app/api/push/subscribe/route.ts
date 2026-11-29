import { NextResponse } from "next/server";
import { badRequest, readJsonObject, requireString, withUser } from "@/lib/api/handler";
import { isAllowedPushEndpoint } from "@/lib/budgetAlerts";
import { saveSubscription } from "@/lib/services/pushService";
import { RATE_LIMITS } from "@/lib/services/rateLimit";

// Saves this device's push subscription so budget alerts can reach it.
export const POST = withUser({ name: "push-subscribe", rateLimit: RATE_LIMITS.push }, async ({ req, user }) => {
  const body = await readJsonObject(req);
  const endpoint = requireString(body, "endpoint", 2048);
  if (!isAllowedPushEndpoint(endpoint)) throw badRequest("That isn't a supported push service.");
  const keys = body.keys;
  if (typeof keys !== "object" || keys === null || Array.isArray(keys)) throw badRequest('"keys" must be an object.');
  const p256dh = requireString(keys as Record<string, unknown>, "p256dh", 256);
  const auth = requireString(keys as Record<string, unknown>, "auth", 64);
  await saveSubscription(user.uid, { endpoint, p256dh, auth });
  return NextResponse.json({ success: true });
});
