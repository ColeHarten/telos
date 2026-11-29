import { describe, expect, it } from "vitest";
import {
  alertKey,
  dueBudgetAlerts,
  isAllowedPushEndpoint,
  monthKeyInZone,
  readBudgetAlertSettings,
  toNotifications,
  type AlertCategory,
} from "@/lib/budgetAlerts";
import type { Transaction } from "@/lib/types/types";

function spend(categoryId: string, amount: number, date = "2026-11-10"): Transaction {
  return {
    id: `${categoryId}-${amount}-${date}`,
    originAccId: "checking",
    originAccName: "Checking",
    displayName: "Store",
    amount,
    date,
    pending: false,
    plaidCategoryPrimary: null,
    plaidCategoryDetailed: null,
    categoryKind: "expense",
    categoryId,
  } as Transaction;
}

const groceries: AlertCategory = { id: "groc", name: "Groceries", kind: "expense", isArchived: false, estimatedMonthly: 0 };
const dining: AlertCategory = { id: "dine", name: "Dining", kind: "expense", isArchived: false, estimatedMonthly: 0 };
const lines = { category_groc: { planned: 400 }, category_dine: { planned: 200 } };

function run(transactions: Transaction[], alreadySent: string[] = [], nearPct = 80) {
  return dueBudgetAlerts({
    transactions,
    categories: [groceries, dining],
    lines,
    monthKey: "2026-11",
    nearPct,
    alreadySent: new Set(alreadySent),
  });
}

describe("dueBudgetAlerts", () => {
  it("stays quiet under the near-limit level", () => {
    expect(run([spend("groc", 300)])).toEqual([]);
  });

  it("alerts once a category reaches the near-limit level", () => {
    const [alert] = run([spend("groc", 330)]);
    expect(alert.level).toBe(80);
    expect(alert.title).toBe("Groceries is at 82% of its budget");
    expect(alert.marks).toEqual([alertKey("groc", 80)]);
  });

  it("sends only the over-budget alert when both levels are crossed, and marks both", () => {
    const alerts = run([spend("groc", 450)]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toBe("Groceries is over budget");
    expect(alerts[0].marks).toEqual([alertKey("groc", 100), alertKey("groc", 80)]);
  });

  it("does not repeat an alert already sent this month", () => {
    expect(run([spend("groc", 330)], [alertKey("groc", 80)])).toEqual([]);
    expect(run([spend("groc", 450)], [alertKey("groc", 100)])).toEqual([]);
  });

  it("still sends the over-budget alert after the near-limit one", () => {
    const alerts = run([spend("groc", 450)], [alertKey("groc", 80)]);
    expect(alerts.map((a) => a.level)).toEqual([100]);
  });

  it("nets refunds, ignores other months, hidden spending, and categories with no budget", () => {
    const noBudget: AlertCategory = { id: "misc", name: "Misc", kind: "expense", isArchived: false, estimatedMonthly: 0 };
    const hidden = { ...spend("groc", 500), hidden: true };
    const alerts = dueBudgetAlerts({
      transactions: [spend("groc", 350), spend("groc", -100), spend("groc", 500, "2026-10-31"), hidden, spend("misc", 999)],
      categories: [groceries, noBudget],
      lines,
      monthKey: "2026-11",
      nearPct: 80,
      alreadySent: new Set(),
    });
    expect(alerts).toEqual([]);
  });

  it("uses the estimated monthly amount when the month has no budget line", () => {
    const gas: AlertCategory = { id: "gas", name: "Gas", kind: "expense", isArchived: false, estimatedMonthly: 100 };
    const alerts = dueBudgetAlerts({
      transactions: [spend("gas", 100)],
      categories: [gas],
      lines: {},
      monthKey: "2026-11",
      nearPct: 80,
      alreadySent: new Set(),
    });
    expect(alerts[0].title).toBe("Gas has reached its budget");
  });
});

describe("toNotifications", () => {
  it("sends up to three separately and summarizes more", () => {
    const few = run([spend("groc", 450), spend("dine", 170)]);
    expect(toNotifications(few)).toHaveLength(2);

    const many = Array.from({ length: 5 }, (_, i) => ({ ...few[0], categoryId: `c${i}`, categoryName: `Cat ${i}` }));
    const [summary] = toNotifications(many);
    expect(summary.title).toBe("5 budget alerts");
    expect(summary.body).toBe("Cat 0, Cat 1, Cat 2, and 2 more. 5 at or over budget.");
  });
});

describe("settings and helpers", () => {
  it("defaults to off at 80%", () => {
    expect(readBudgetAlertSettings(undefined)).toEqual({ enabled: false, nearPct: 80, timeZone: "America/Los_Angeles" });
    expect(readBudgetAlertSettings({ enabled: true, nearPct: 33, timeZone: "Not/AZone" }).nearPct).toBe(80);
  });

  it("finds the month in the user's time zone", () => {
    const instant = new Date("2026-12-01T05:00:00Z");
    expect(monthKeyInZone(instant, "America/Los_Angeles")).toBe("2026-11");
    expect(monthKeyInZone(instant, "UTC")).toBe("2026-12");
  });

  it("accepts only real push services", () => {
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedPushEndpoint("http://web.push.apple.com/abc")).toBe(false);
    expect(isAllowedPushEndpoint("https://evil.example.com/abc")).toBe(false);
    expect(isAllowedPushEndpoint("not a url")).toBe(false);
  });
});
