import { NextResponse } from "next/server";
import { retryBankJobs } from "@/lib/services/plaidWebhook";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Server-only daily catch-up. The normal webhook flow does not need the scheduler.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const until = Date.now() + 41000;
  const attempted = await retryBankJobs(until);
  return NextResponse.json({ attempted }, { headers: { "Cache-Control": "no-store" } });
}
