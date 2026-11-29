import { NextResponse } from "next/server";
import { readJsonObject, requireString, withUser } from "@/lib/api/handler";
import { removeSubscription } from "@/lib/services/pushService";
import { RATE_LIMITS } from "@/lib/services/rateLimit";

// Forgets this device's push subscription.
export const POST = withUser({ name: "push-unsubscribe", rateLimit: RATE_LIMITS.push }, async ({ req, user }) => {
  const body = await readJsonObject(req);
  await removeSubscription(user.uid, requireString(body, "endpoint", 2048));
  return NextResponse.json({ success: true });
});
