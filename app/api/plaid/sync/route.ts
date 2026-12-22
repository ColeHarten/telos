import { NextResponse } from "next/server";
import { readOptionalJsonObject, requireId, withUser } from "@/lib/api/handler";
import { checkBudgetAlerts } from "@/lib/services/budgetAlertService";
import { logError } from "@/lib/services/logging";
import { RATE_LIMITS } from "@/lib/services/rateLimit";
import { syncAllPlaidItems, SYNC_BUDGET_MS } from "@/lib/services/syncService";

// Each call pages through Plaid for up to SYNC_BUDGET_MS, then returns
// `more: true` if there's more to import; the browser calls again.
export const maxDuration = 60;

export const POST = withUser({ name: "sync", rateLimit: RATE_LIMITS.sync }, async ({ req, user }) => {
  const body = await readOptionalJsonObject(req);
  const itemId = body.itemId === undefined ? undefined : requireId(body, "itemId");
  const result = await syncAllPlaidItems(user.uid, { itemId, deadline: Date.now() + SYNC_BUDGET_MS });
  // Once the import is complete, see whether any category reached an alert level.
  // Alerts never fail the sync. With alerts off this is one read.
  if (!result.more && !result.itemsInProgress.length) {
    await checkBudgetAlerts(user.uid).catch((err) => logError("budget-alerts", err));
  }
  return NextResponse.json({ success: true, ...result });
});
