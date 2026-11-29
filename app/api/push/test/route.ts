import { NextResponse } from "next/server";
import { ApiError, withUser } from "@/lib/api/handler";
import { sendToUser } from "@/lib/services/pushService";
import { RATE_LIMITS } from "@/lib/services/rateLimit";

// Sends a test notification to each of the user's devices.
export const POST = withUser({ name: "push-test", rateLimit: RATE_LIMITS.push }, async ({ user }) => {
  const summary = await sendToUser(user.uid, [
    {
      title: "Budget alerts are on",
      body: "Telos will notify you here when a category nears or passes its budget.",
      tag: "budget-test",
      url: "/settings",
    },
  ]);
  if (!summary.configured) {
    throw new ApiError(503, "push_not_configured", "Alerts aren't set up on the server yet. Add the VAPID keys in Vercel and redeploy.");
  }
  if (summary.devices === 0) {
    throw new ApiError(400, "no_devices", "No device is signed up for alerts. Turn alerts off and on again.");
  }
  if (summary.sent === 0) {
    throw new ApiError(502, "push_failed", "The notification service didn't accept the test. Turn alerts off and on again.");
  }
  return NextResponse.json({ success: true, sent: summary.sent });
});
