import { categoryActuals, plannedAmount } from "@/lib/budgetCalculations";
import type { BudgetAlertSettings, Category, Transaction } from "@/lib/types/types";
import { formatCurrency } from "@/lib/utils";

// Pure logic for budget push alerts: which categories crossed a level this
// month, and the notifications to send. The server sends them
// (lib/services/budgetAlertService.ts) at most once per category, level, and month.

export const NEAR_LIMIT_CHOICES = [50, 75, 80, 90] as const;
export const DEFAULT_NEAR_LIMIT = 80;
const DEFAULT_TIME_ZONE = "America/Los_Angeles";

function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Settings as stored, with defaults for anything missing or invalid. Off unless turned on. */
export function readBudgetAlertSettings(raw: unknown): BudgetAlertSettings {
  const data = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const nearPct = (NEAR_LIMIT_CHOICES as readonly number[]).includes(Number(data.nearPct)) ? Number(data.nearPct) : DEFAULT_NEAR_LIMIT;
  return {
    enabled: data.enabled === true,
    nearPct,
    timeZone: isTimeZone(data.timeZone) ? data.timeZone : DEFAULT_TIME_ZONE,
  };
}

/** "YYYY-MM" for `now` in a time zone. */
export function monthKeyInZone(now: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(now);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // Fall through to UTC.
  }
  return now.toISOString().slice(0, 7);
}

function monthName(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
}

/** The id an alert is logged under: one per category and level. */
export function alertKey(categoryId: string, level: number): string {
  return `${categoryId}_${level}`;
}

export type AlertCategory = Pick<Category, "id" | "name" | "kind" | "isArchived" | "estimatedMonthly">;

export type BudgetAlert = {
  categoryId: string;
  categoryName: string;
  level: number;
  percent: number;
  title: string;
  body: string;
  /** Log keys to record once sent. An over-budget alert also covers the near-limit one. */
  marks: string[];
};

/**
 * Expense categories with a budget that crossed a level this month and haven't
 * been alerted for it. Only the highest level crossed is returned per category.
 */
export function dueBudgetAlerts(input: {
  transactions: readonly Transaction[];
  categories: readonly AlertCategory[];
  lines: Readonly<Record<string, { planned?: number }>>;
  monthKey: string;
  nearPct: number;
  alreadySent: ReadonlySet<string>;
}): BudgetAlert[] {
  const lookup = new Map(input.categories.map((c) => [c.id, { kind: c.kind, isArchived: c.isArchived }]));
  const actuals = categoryActuals(input.transactions, lookup, input.monthKey);
  const month = monthName(input.monthKey);
  const alerts: BudgetAlert[] = [];

  for (const category of input.categories) {
    if (category.kind !== "expense" || category.isArchived) continue;
    const planned = plannedAmount(category, input.lines);
    if (planned <= 0) continue;
    const actual = actuals.get(category.id) ?? 0;
    const percent = (actual / planned) * 100;
    const fullKey = alertKey(category.id, 100);
    const nearKey = alertKey(category.id, input.nearPct);

    if (actual >= planned) {
      if (input.alreadySent.has(fullKey)) continue;
      const over = actual - planned;
      alerts.push({
        categoryId: category.id,
        categoryName: category.name,
        level: 100,
        percent,
        title: over > 0.005 ? `${category.name} is over budget` : `${category.name} has reached its budget`,
        body:
          over > 0.005
            ? `${formatCurrency(actual)} spent of ${formatCurrency(planned)} in ${month}, ${formatCurrency(over)} over.`
            : `${formatCurrency(actual)} spent of ${formatCurrency(planned)} in ${month}.`,
        marks: [fullKey, nearKey],
      });
    } else if (percent >= input.nearPct) {
      if (input.alreadySent.has(nearKey)) continue;
      alerts.push({
        categoryId: category.id,
        categoryName: category.name,
        level: input.nearPct,
        percent,
        title: `${category.name} is at ${Math.floor(percent)}% of its budget`,
        body: `${formatCurrency(actual)} spent of ${formatCurrency(planned)}, ${formatCurrency(planned - actual)} left for ${month}.`,
        marks: [nearKey],
      });
    }
  }

  return alerts.sort((a, b) => b.level - a.level || b.percent - a.percent);
}

export type PushNotification = { title: string; body: string; tag: string; url: string };

const MAX_SEPARATE = 3;

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/** One notification per alert, or a single summary when more than three are due at once. */
export function toNotifications(alerts: readonly BudgetAlert[]): PushNotification[] {
  if (alerts.length <= MAX_SEPARATE) {
    return alerts.map((alert) => ({
      title: alert.title,
      body: alert.body,
      tag: `budget-${alertKey(alert.categoryId, alert.level)}`,
      url: "/budgets",
    }));
  }
  const over = alerts.filter((alert) => alert.level === 100).length;
  const shown = alerts.slice(0, MAX_SEPARATE).map((alert) => alert.categoryName);
  const rest = alerts.length - shown.length;
  return [
    {
      title: `${alerts.length} budget alerts`,
      body: `${listNames([...shown, `${rest} more`])}. ${over} at or over budget.`,
      tag: "budget-summary",
      url: "/budgets",
    },
  ];
}

const PUSH_HOSTS = new Set(["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com"]);

/** Only real browser push services, so the server never posts to an address a client made up. */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  return PUSH_HOSTS.has(url.hostname) || url.hostname.endsWith(".notify.windows.com");
}
