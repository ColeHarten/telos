import { describe, expect, it } from "vitest";
import {
  accountBalance,
  archivedCategoryActuals,
  expenseSnapshot,
  categoryActuals,
  isTransfer,
  monthCashFlow,
  monthKeysEndingAt,
  needsReview,
  netWorth,
  plannedAmount,
  shiftMonthKey,
  transferActualsByAccount,
  transferCategoryActuals,
  budgetsByDefault,
  categorySpending,
  monthProgress,
  isBudgetedTransfer,
  uncategorizedSpending,
} from "@/lib/budgetCalculations";
import type { Account, Category, Transaction } from "@/lib/types/types";

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "t",
    originAccId: "checking",
    originAccName: "Checking",
    displayName: "Merchant",
    amount: 0,
    date: "2026-03-05",
    pending: false,
    plaidCategoryPrimary: null,
    plaidCategoryDetailed: null,
    categoryKind: undefined,
    categoryId: undefined,
    transferAccountId: null,
    ...overrides,
  };
}

function account(overrides: Partial<Account>): Account {
  return {
    id: "a",
    name: "Account",
    accountType: "cash",
    normalBalance: "asset",
    isManual: true,
    isArchived: false,
    isContributionEligible: false,
    ...overrides,
  };
}

const categories = new Map<string, Pick<Category, "kind" | "isArchived">>([
  ["food", { kind: "expense", isArchived: false }],
  ["coffee", { kind: "expense", isArchived: false }],
  ["salary", { kind: "income", isArchived: false }],
  ["old", { kind: "expense", isArchived: true }],
]);

describe("month helpers", () => {
  it("shifts across year boundaries", () => {
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
    expect(shiftMonthKey("2025-12", 1)).toBe("2026-01");
  });

  it("lists month keys oldest first", () => {
    expect(monthKeysEndingAt("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
});

describe("categoryActuals", () => {
  const transactions = [
    tx({ categoryKind: "expense", categoryId: "food", amount: 50 }),
    tx({ categoryKind: "expense", categoryId: "food", amount: -20 }),
    tx({ categoryKind: "expense", categoryId: "coffee", amount: -10 }),
    tx({ categoryKind: "income", categoryId: "salary", amount: -3000 }),
    tx({ categoryKind: "expense", categoryId: "food", amount: 100, date: "2026-02-28" }),
    tx({ categoryKind: "transfer", categoryId: "savings", amount: 400 }),
  ];
  const actuals = categoryActuals(transactions, categories, "2026-03");

  it("nets refunds against spending", () => {
    expect(actuals.get("food")).toBe(30);
  });

  it("floors a category at zero", () => {
    expect(actuals.get("coffee")).toBe(0);
  });

  it("counts income as a positive actual", () => {
    expect(actuals.get("salary")).toBe(3000);
  });

  it("ignores other months and transfers", () => {
    expect(actuals.has("savings")).toBe(false);
  });
});

describe("archivedCategoryActuals", () => {
  it("totals money on archived categories", () => {
    const transactions = [
      tx({ categoryKind: "expense", categoryId: "old", amount: 40 }),
      tx({ categoryKind: "expense", categoryId: "old", amount: 15 }),
      tx({ categoryKind: "expense", categoryId: "food", amount: 99 }),
    ];
    const actuals = categoryActuals(transactions, categories, "2026-03");
    expect(archivedCategoryActuals(transactions, categories, actuals, "2026-03")).toEqual({
      income: 0,
      expense: 55,
      total: 55,
      transactionCount: 2,
    });
  });
});

describe("transfers and cash flow", () => {
  it("treats uncategorized Plaid transfers and card payments as transfers", () => {
    expect(isTransfer(tx({ plaidCategoryPrimary: "TRANSFER_IN" }))).toBe(true);
    expect(isTransfer(tx({ plaidCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }))).toBe(true);
    expect(isTransfer(tx({ categoryKind: "transfer" }))).toBe(true);
  });

  it("respects the user's category over Plaid's label", () => {
    expect(isTransfer(tx({ categoryKind: "expense", plaidCategoryPrimary: "TRANSFER_OUT" }))).toBe(false);
  });

  it("excludes transfers from cash flow", () => {
    const transactions = [
      tx({ categoryKind: "income", categoryId: "salary", amount: -3000 }),
      tx({ categoryKind: "expense", categoryId: "food", amount: 50 }),
      tx({ categoryKind: "expense", categoryId: "food", amount: -20 }),
      tx({ amount: 500, plaidCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
      tx({ amount: 200, categoryKind: "transfer", transferAccountId: "savings" }),
      tx({ amount: -100, plaidCategoryPrimary: "TRANSFER_IN" }),
      tx({ amount: 75, date: "2026-04-01" }),
    ];
    expect(monthCashFlow(transactions, "2026-03")).toEqual({ inflow: 3020, outflow: 50, net: 2970 });
  });

  it("treats paired legs and card and loan payments as transfers", () => {
    expect(isTransfer(tx({ transferPairId: "other" }))).toBe(true);
    expect(isTransfer(tx({ plaidCategoryPrimary: "LOAN_PAYMENTS" }))).toBe(true);
    expect(isTransfer(tx({ plaidCategoryDetailed: "LOAN_DISBURSEMENTS_AUTO" }))).toBe(true);
    expect(isTransfer(tx({ categoryKind: "expense", transferPairId: "other" }))).toBe(false);
  });

  it("counts a manual account's transfers from the sending side, net of withdrawals", () => {
    const accounts = [account({ id: "checking" }), account({ id: "savings" })];
    const transactions = [
      tx({ categoryKind: "transfer", transferAccountId: "savings", amount: 200 }),
      tx({ categoryKind: "transfer", transferAccountId: "savings", amount: -50 }),
    ];
    expect(transferActualsByAccount(transactions, accounts, "2026-03").get("savings")).toBe(150);
  });

  it("counts a linked account from its own transactions, once", () => {
    const accounts = [
      account({ id: "checking", isManual: false }),
      account({ id: "savings", isManual: false }),
      account({ id: "card", isManual: false, normalBalance: "liability" }),
    ];
    const transactions = [
      // Checking to savings: the sending leg is categorized, the receiving leg is paired.
      tx({ id: "a", categoryKind: "transfer", transferAccountId: "savings", amount: 300 }),
      tx({ id: "b", originAccId: "savings", amount: -300, transferPairId: "a" }),
      // A withdrawal from savings counts against it.
      tx({ id: "c", originAccId: "savings", amount: 100, plaidCategoryPrimary: "TRANSFER_OUT" }),
      // A card payment, seen on the card.
      tx({ id: "d", originAccId: "card", amount: -500, plaidCategoryPrimary: "LOAN_PAYMENTS" }),
      // Interest is income, and hidden transactions never count.
      tx({ id: "e", originAccId: "savings", amount: -5, categoryKind: "income", categoryId: "salary" }),
      tx({ id: "f", originAccId: "savings", amount: -1000, plaidCategoryPrimary: "TRANSFER_IN", hidden: true }),
    ];
    const actuals = transferActualsByAccount(transactions, accounts, "2026-03");
    expect(actuals.get("savings")).toBe(200);
    expect(actuals.get("card")).toBe(500);
    expect(actuals.get("checking")).toBe(0);
  });

  it("leaves hidden transactions out of totals", () => {
    const transactions = [
      tx({ categoryKind: "expense", categoryId: "food", amount: 50 }),
      tx({ categoryKind: "expense", categoryId: "food", amount: 70, hidden: true }),
      tx({ amount: 30, hidden: true }),
    ];
    expect(categoryActuals(transactions, categories, "2026-03").get("food")).toBe(50);
    expect(monthCashFlow(transactions, "2026-03").outflow).toBe(50);
  });

  it("puts only uncategorized, visible, unpaired, non-loan transactions in Needs Review", () => {
    expect(needsReview(tx({}))).toBe(true);
    expect(needsReview(tx({ categoryKind: "expense", categoryId: "food" }))).toBe(false);
    expect(needsReview(tx({ hidden: true }))).toBe(false);
    expect(needsReview(tx({ transferPairId: "other" }))).toBe(false);
    expect(needsReview(tx({ plaidCategoryPrimary: "LOAN_PAYMENTS" }))).toBe(false);
    expect(needsReview(tx({ plaidCategoryPrimary: "TRANSFER_OUT" }))).toBe(true);
  });
});

describe("uncategorizedSpending", () => {
  it("adds up money out waiting in Needs Review this month", () => {
    const txs = [
      tx({ id: "a", amount: 20 }),
      tx({ id: "b", amount: 5.25 }),
      tx({ id: "c", amount: -100 }),
      tx({ id: "d", amount: 30, categoryKind: "expense", categoryId: "food" }),
      tx({ id: "e", amount: 40, hidden: true }),
      tx({ id: "f", amount: 50, transferPairId: "g" }),
      tx({ id: "h", amount: 60, plaidCategoryPrimary: "LOAN_PAYMENTS" }),
      tx({ id: "unpaired", amount: 90, plaidCategoryPrimary: "TRANSFER_OUT" }),
      tx({ id: "i", amount: 70, date: "2026-04-01" }),
    ];
    expect(uncategorizedSpending(txs, "2026-03")).toEqual({ total: 25.25, count: 2 });
  });
});

describe("net worth", () => {
  it("falls back to starting balance", () => {
    expect(accountBalance({ startingBalance: 500 })).toBe(500);
    expect(accountBalance({ currentBalance: 0, startingBalance: 500 })).toBe(0);
  });

  it("subtracts liabilities and skips archived accounts", () => {
    const accounts = [
      account({ id: "checking", currentBalance: 1000 }),
      account({ id: "brokerage", accountType: "investment", startingBalance: 500 }),
      account({ id: "card", accountType: "credit_card", normalBalance: "liability", currentBalance: 200 }),
      account({ id: "closed", currentBalance: 999, isArchived: true }),
    ];
    expect(netWorth(accounts)).toEqual({ total: 1300, cash: 1000, investments: 500, debt: 200, assets: 1500 });
  });
});

describe("plannedAmount", () => {
  const groceries = { id: "food", estimatedMonthly: 400 };

  it("uses the saved line", () => {
    expect(plannedAmount(groceries, { category_food: { planned: 350 } })).toBe(350);
  });

  it("falls back to the category estimate when the line was never set", () => {
    expect(plannedAmount(groceries, {})).toBe(400);
  });

  it("keeps a saved zero", () => {
    expect(plannedAmount(groceries, { category_food: { planned: 0 } })).toBe(0);
  });
});

describe("budgeted transfers", () => {
  it("defaults on for savings, investments, and loans, off for checking and cards", () => {
    expect(budgetsByDefault(account({ accountType: "cash", plaidSubtype: "savings" }))).toBe(true);
    expect(budgetsByDefault(account({ accountType: "cash", plaidSubtype: "checking", name: "Savings-ish" }))).toBe(false);
    expect(budgetsByDefault(account({ accountType: "cash", name: "Emergency Savings" }))).toBe(true);
    expect(budgetsByDefault(account({ accountType: "cash", name: "Checking" }))).toBe(false);
    expect(budgetsByDefault(account({ accountType: "credit_card", normalBalance: "liability" }))).toBe(false);
    expect(budgetsByDefault(account({ accountType: "retirement" }))).toBe(true);
    expect(budgetsByDefault(account({ accountType: "loan", normalBalance: "liability" }))).toBe(true);
    expect(budgetsByDefault(undefined)).toBe(false);
  });

  it("lets the category's switch override the default", () => {
    const accounts = new Map([["card", account({ id: "card", accountType: "credit_card" })]]);
    expect(isBudgetedTransfer({ kind: "transfer", transferAccountId: "card", includeInBudget: null }, accounts)).toBe(false);
    expect(isBudgetedTransfer({ kind: "transfer", transferAccountId: "card", includeInBudget: true }, accounts)).toBe(true);
    expect(isBudgetedTransfer({ kind: "expense", transferAccountId: null, includeInBudget: true }, accounts)).toBe(false);
  });

  it("counts each move once and nets withdrawals", () => {
    const categories = [{ id: "save", transferAccountId: "savings" }];
    const transactions = [
      // Sending leg in the category, receiving leg paired and also categorized: counted once.
      tx({ id: "a", categoryKind: "transfer", categoryId: "save", transferAccountId: "savings", amount: 300 }),
      tx({ id: "b", originAccId: "savings", categoryKind: "transfer", categoryId: "save", transferAccountId: "savings", amount: -300, transferPairId: "a" }),
      // An uncategorized withdrawal seen on the savings account counts against it.
      tx({ id: "c", originAccId: "savings", amount: 100, plaidCategoryPrimary: "TRANSFER_OUT" }),
      // Hidden never counts.
      tx({ id: "d", categoryKind: "transfer", categoryId: "save", transferAccountId: "savings", amount: 999, hidden: true }),
    ];
    expect(transferCategoryActuals(transactions, categories, "2026-03").get("save")).toBe(200);
  });

  it("counts a lone receiving leg, and skips uncategorized moves when two categories share an account", () => {
    const categories = [
      { id: "roth", transferAccountId: "brokerage" },
      { id: "house", transferAccountId: "brokerage" },
    ];
    const transactions = [
      tx({ id: "a", originAccId: "brokerage", categoryKind: "transfer", categoryId: "roth", transferAccountId: "brokerage", amount: -500 }),
      tx({ id: "b", originAccId: "brokerage", amount: -250, plaidCategoryPrimary: "TRANSFER_IN" }),
    ];
    const actuals = transferCategoryActuals(transactions, categories, "2026-03");
    expect(actuals.get("roth")).toBe(500);
    expect(actuals.get("house")).toBeUndefined();
  });
});

describe("left to spend", () => {
  it("measures how far through the month today is", () => {
    const today = new Date(2026, 3, 15); // April 15, 30 days
    expect(monthProgress("2026-04", today)).toBeCloseTo(0.5);
    expect(monthProgress("2026-03", today)).toBe(1);
    expect(monthProgress("2026-05", today)).toBe(0);
  });

  it("ranks over budget, then ahead of pace, then on track", () => {
    const cats = [
      { id: "food", name: "Food", kind: "expense" as const, isArchived: false },
      { id: "fun", name: "Fun", kind: "expense" as const, isArchived: false },
      { id: "gas", name: "Gas", kind: "expense" as const, isArchived: false },
      { id: "idle", name: "Idle", kind: "expense" as const, isArchived: false },
      { id: "pay", name: "Pay", kind: "income" as const, isArchived: false },
    ];
    const planned = new Map([["food", 500], ["fun", 100], ["gas", 200], ["pay", 5000]]);
    const actual = new Map([["food", 200], ["fun", 130], ["gas", 150], ["pay", 2500]]);
    const rows = categorySpending(cats, planned, actual, 0.5);
    expect(rows.map((row) => [row.id, row.status])).toEqual([
      ["fun", "over"],
      ["gas", "ahead"],
      ["food", "ok"],
    ]);
    expect(rows[0].left).toBe(-30);
  });
});


describe("dashboard totals", () => {
  it("includes net archived and unassigned costs once and preserves the planned amount", () => {
    expect(expenseSnapshot([{ planned: 20, actual: 12.1 }, { planned: 3, actual: 0.2 }], 2.5, 9.45))
      .toEqual({ planned: 23, actual: 24.25, left: -1.25, pct: 1 });
  });
  it("handles no active lines with expenses", () => {
    expect(expenseSnapshot([], 0, 7)).toEqual({ planned: 0, actual: 7, left: -7, pct: 1 });
  });
});
