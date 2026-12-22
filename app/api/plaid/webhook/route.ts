import { after, NextResponse } from "next/server";
import { logInfo, logWarn } from "@/lib/services/logging";
import { currentPlaidEnv } from "@/lib/services/plaidService";
import { queueBank, syncFromWebhook, verifyPlaidWebhook } from "@/lib/services/plaidWebhook";
import { webhookStartsSync } from "@/lib/services/webhookVerify";

// Plaid calls this when a bank has new transactions or a login problem. No
// user is signed in, so Plaid's signature is the only proof of who sent it.
// It acknowledges durable work and syncs afterwards, within the same 60 seconds.
export const maxDuration = 60;

const MAX_BODY_LENGTH = 64 * 1024;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export async function POST(req: Request): Promise<Response> {
  const until = Date.now() + 42000;
  const body = await req.text();
  if (body.length > MAX_BODY_LENGTH) return NextResponse.json({ error: "too_large" }, { status: 413 });

  if (!(await verifyPlaidWebhook(req.headers.get("plaid-verification"), body))) {
    logWarn("webhook", "Rejected a webhook that failed verification");
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let event: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("Not an object");
    event = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const type = text(event.webhook_type);
  const code = text(event.webhook_code);
  const itemId = text(event.item_id);
  const environment = text(event.environment);
  logInfo("webhook", "Received", { type, code });

  // A webhook for the other Plaid environment belongs to another deployment.
  const otherEnv = environment !== "" && environment !== currentPlaidEnv();
  if (itemId && !otherEnv && webhookStartsSync(type, code)) {
    try {
      if (!(await queueBank(itemId))) {
        // Link can deliver the first update before its owner mapping is committed.
        return NextResponse.json({ received: false }, { status: 503 });
      }
    } catch {
      logWarn("webhook", "Could not persist the update; requesting a retry");
      return NextResponse.json({ received: false }, { status: 503 });
    }
    after(() => syncFromWebhook(itemId, until));
  }
  return NextResponse.json({ received: true });
}
