import { authenticatedFetch } from "@/lib/authenticatedFetch";

// Browser side of budget alerts: the service worker and this device's push subscription.

export type PushSupport = "supported" | "needs-home-screen" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  // iOS only offers push to apps opened from the Home Screen (iOS 16.4 and later).
  if (isIos && !standalone) return "needs-home-screen";
  const hasApis = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return hasApis ? "supported" : "unsupported";
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => ({}))) as { message?: unknown };
  return typeof data.message === "string" ? data.message : fallback;
}

/** The device's current subscription, if alerts are on here. */
async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function hasPushOnThisDevice(): Promise<boolean> {
  if (pushSupport() !== "supported") return false;
  return (await currentSubscription()) !== null && Notification.permission === "granted";
}

/**
 * Asks for permission and signs this device up. Call it straight from a tap:
 * iOS only shows the permission prompt in response to one.
 */
export async function enablePushOnThisDevice(): Promise<void> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) throw new Error("Alerts aren't set up on the server yet. Add the VAPID keys in Vercel and redeploy.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications are off for Telos. Turn them on in iPhone Settings > Notifications > Telos.");
  }

  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));

  const json = subscription.toJSON();
  const response = await authenticatedFetch("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Could not turn on alerts for this device."));
}

export async function disablePushOnThisDevice(): Promise<void> {
  if (pushSupport() !== "supported") return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  await authenticatedFetch("/api/push/unsubscribe", {
    method: "POST",
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
}

export async function sendTestPush(): Promise<void> {
  const response = await authenticatedFetch("/api/push/test", { method: "POST" });
  if (!response.ok) throw new Error(await errorMessage(response, "Could not send a test alert."));
}

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
