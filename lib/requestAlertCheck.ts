"use client";

import { auth } from "@/lib/firebaseClient";
import { authenticatedFetch } from "@/lib/authenticatedFetch";
import { makeCheckScheduler } from "@/lib/reliability/delivery12";

let active: { uid: string; scheduler: ReturnType<typeof makeCheckScheduler> } | undefined;

/** Share one debounce window across budget, category, and transaction edits in this tab. */
export function requestAlertCheck(uid: string) {
  if (!uid || auth.currentUser?.uid !== uid) return;
  if (!active || active.uid !== uid) {
    active?.scheduler.dispose();
    const scheduler = makeCheckScheduler(async () => {
      if (auth.currentUser?.uid !== uid) return;
      const response = await authenticatedFetch("/api/push/check", { method: "POST", keepalive: true });
      if (!response.ok) throw new Error("Alert check deferred");
    }, () => console.warn("Budget alert check deferred until the next sync."));
    active = { uid, scheduler };
  }
  active.scheduler.request();
}
