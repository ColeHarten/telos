import { NextResponse } from "next/server";
import { withUser } from "@/lib/api/handler";
import { RATE_LIMITS } from "@/lib/services/rateLimit";
import { checkBudgetAlerts } from "@/lib/services/budgetAlertService";

export const maxDuration = 60;
export const POST = withUser({ name: "check-alerts", rateLimit: RATE_LIMITS.alertCheck }, async ({ user }) => {
  const result = await checkBudgetAlerts(user.uid);
  return NextResponse.json(result);
});
