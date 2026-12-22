import { pendingExpense, reconcileSpending, toCents } from "@/lib/reliability/finance12";
import { hasPlaidTransferLabel, isLoanMovement } from "@/lib/transfers";
import type { Account, Category, Transaction } from "@/lib/types/types";

// Pure budget and cash-flow math shared by the Dashboard and Budgets pages.
// Hidden transactions are left out of every total.

/** "YYYY-MM" for the current local month. */
export function getCurrentMonthKey(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
}

/** Shifts a "YYYY-MM" key by a number of months (negative goes back). */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** The `count` month keys ending at `endMonthKey`, oldest first. */
export function monthKeysEndingAt(endMonthKey: string, count: number): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) keys.push(shiftMonthKey(endMonthKey, -i));
  return keys;
}

/** True when a "YYYY-MM-DD" date falls in a "YYYY-MM" month. */
export function isInMonth(date: string, monthKey: string): boolean {
  return date.startsWith(monthKey);
}

type CategoryLookup = Map<string, Pick<Category, "kind" | "isArchived">>;

/**
 * Actuals per income or expense category for one month. Refunds net against
 * spending (and reversals against income), and each category is floored at 0.
 * Plaid amounts are positive for money out and negative for money in.
 */
export function categoryActuals(
  transactions: readonly Transaction[],
  categoriesById: CategoryLookup,
  monthKey: string
): Map<string, number> {
  const net = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.hidden || !tx.categoryId || !isInMonth(tx.date, monthKey)) continue;
    if (tx.categoryKind !== "income" && tx.categoryKind !== "expense") continue;
    if (!categoriesById.has(tx.categoryId)) continue;
    const signed = tx.categoryKind === "income" ? -tx.amount : tx.amount;
    net.set(tx.categoryId, (net.get(tx.categoryId) ?? 0) + signed);
  }
  const floored = new Map<string, number>();
  for (const [id, value] of net) floored.set(id, Math.max(0, value));
  return floored;
}

export type ArchivedActuals = {
  income: number;
  expense: number;
  total: number;
  transactionCount: number;
};

/** Money assigned this month to archived categories, which the budget lines don't show. */
export function archivedCategoryActuals(
  transactions: readonly Transaction[],
  categoriesById: CategoryLookup,
  actuals: Map<string, number>,
  monthKey: string
): ArchivedActuals {
  let income = 0;
  let expense = 0;
  for (const [id, value] of actuals) {
    const category = categoriesById.get(id);
    if (!category?.isArchived) continue;
    if (category.kind === "income") income += value;
    else expense += value;
  }
  let transactionCount = 0;
  for (const tx of transactions) {
    if (tx.hidden || !tx.categoryId || !isInMonth(tx.date, monthKey)) continue;
    if (tx.categoryKind !== "income" && tx.categoryKind !== "expense") continue;
    if (categoriesById.get(tx.categoryId)?.isArchived) transactionCount += 1;
  }
  return { income, expense, total: income + expense, transactionCount };
}

type TransferFields = Pick<
  Transaction,
  "categoryKind" | "plaidCategoryPrimary" | "plaidCategoryDetailed" | "transferPairId"
>;

/**
 * True for money moving between your own accounts: anything categorized as a
 * transfer, and uncategorized transactions that are paired with their other
 * leg or that Plaid labels a transfer or a card or loan payment.
 */
export function isTransfer(tx: TransferFields): boolean {
  if (tx.categoryKind === "transfer") return true;
  if (tx.categoryKind) return false;
  return Boolean(tx.transferPairId) || hasPlaidTransferLabel(tx);
}

/**
 * Waiting for you to categorize: uncategorized, not hidden, and not a paired
 * transfer or a card or loan payment (those are transfers already).
 */
export function needsReview(tx: TransferFields & Pick<Transaction, "hidden">): boolean {
  if (tx.categoryKind || tx.hidden || tx.transferPairId) return false;
  return !isLoanMovement(tx);
}

/**
 * Net money moved into each account by transfers in one month, counted once:
 * a linked account from its own transactions, and a manual account (which
 * has none) from the transfers categorized to it. Withdrawals count against
 * the account, and each total is floored at 0.
 */
export function transferActualsByAccount(
  transactions: readonly Transaction[],
  accounts: readonly Pick<Account, "id" | "isManual">[],
  monthKey: string
): Map<string, number> {
  const linked = new Set(accounts.filter((account) => !account.isManual).map((account) => account.id));
  const net = new Map<string, number>();
  const add = (accountId: string, value: number) => net.set(accountId, (net.get(accountId) ?? 0) + value);

  for (const tx of transactions) {
    if (tx.hidden || !isInMonth(tx.date, monthKey) || !isTransfer(tx)) continue;
    // Plaid amounts are positive for money out, so money in is -amount.
    if (linked.has(tx.originAccId)) add(tx.originAccId, -tx.amount);
    if (tx.categoryKind === "transfer" && tx.transferAccountId && !linked.has(tx.transferAccountId)) {
      add(tx.transferAccountId, tx.amount);
    }
  }

  const floored = new Map<string, number>();
  for (const [id, value] of net) floored.set(id, Math.max(0, value));
  return floored;
}

// Plaid cash subtypes that hold savings rather than spending money.
const SAVINGS_SUBTYPES = ["savings", "money market", "cd", "hsa"];

/**
 * Whether a transfer into this account belongs on the budget when the
 * category doesn't say: yes for savings, investment, retirement, and loan
 * accounts; no for checking (where budget money starts) and credit cards
 * (their purchases are already budgeted as expenses).
 */
export function budgetsByDefault(
  account: Pick<Account, "accountType" | "name" | "plaidSubtype"> | undefined
): boolean {
  if (!account) return false;
  if (account.accountType === "credit_card") return false;
  if (account.accountType === "cash") {
    const subtype = account.plaidSubtype?.toLowerCase();
    if (subtype) return SAVINGS_SUBTYPES.includes(subtype);
    return /sav/i.test(account.name);
  }
  return true;
}

/** True when a transfer category gets a Budgets line: its own switch, or its account's default. */
export function isBudgetedTransfer(
  category: Pick<Category, "kind" | "includeInBudget" | "transferAccountId">,
  accountsById: ReadonlyMap<string, Pick<Account, "accountType" | "name" | "plaidSubtype">>
): boolean {
  if (category.kind !== "transfer") return false;
  if (typeof category.includeInBudget === "boolean") return category.includeInBudget;
  return budgetsByDefault(category.transferAccountId ? accountsById.get(category.transferAccountId) : undefined);
}

/**
 * Actuals per budgeted transfer category for one month: money moved into its
 * destination account, net of money taken back out, floored at 0. Each move
 * counts once:
 * - A transaction in the category counts from the sending side, or from the
 *   receiving side when its paired sending leg isn't also in the category.
 * - When a category is the only budgeted one for its account, uncategorized
 *   transfers seen on that account count too (a linked 401(k) or loan
 *   receiving money Telos never categorized).
 */
export function transferCategoryActuals(
  transactions: readonly Transaction[],
  categories: readonly Pick<Category, "id" | "transferAccountId">[],
  monthKey: string
): Map<string, number> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const perAccount = new Map<string, string[]>();
  for (const category of categories) {
    if (!category.transferAccountId) continue;
    perAccount.set(category.transferAccountId, [...(perAccount.get(category.transferAccountId) ?? []), category.id]);
  }
  const txById = new Map(transactions.map((tx) => [tx.id, tx]));
  const pairedInto = (tx: Transaction, categoryId: string) => {
    const partner = tx.transferPairId ? txById.get(tx.transferPairId) : undefined;
    return Boolean(partner && !partner.hidden && partner.categoryId === categoryId);
  };

  const net = new Map<string, number>();
  const add = (id: string, value: number) => net.set(id, (net.get(id) ?? 0) + value);

  for (const tx of transactions) {
    if (tx.hidden || !isInMonth(tx.date, monthKey)) continue;
    const category = tx.categoryKind === "transfer" && tx.categoryId ? byId.get(tx.categoryId) : undefined;
    if (category) {
      // Plaid amounts are positive for money out, so the sending leg adds its amount.
      if (tx.originAccId !== category.transferAccountId) add(category.id, tx.amount);
      else if (!pairedInto(tx, category.id)) add(category.id, -tx.amount);
      continue;
    }
    if (tx.categoryKind || !isTransfer(tx)) continue;
    const owners = perAccount.get(tx.originAccId);
    if (owners?.length !== 1) continue;
    if (!pairedInto(tx, owners[0])) add(owners[0], -tx.amount);
  }

  const floored = new Map<string, number>();
  for (const [id, value] of net) floored.set(id, Math.round(Math.max(0, value) * 100) / 100);
  return floored;
}

/**
 * How far through a "YYYY-MM" month `today` is, from 0 to 1: 1 for past
 * months, 0 for future ones, and the share of days elapsed (today counted)
 * for the current month.
 */
export function monthProgress(monthKey: string, today: Date = new Date()): number {
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  if (monthKey < current) return 1;
  if (monthKey > current) return 0;
  const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  return today.getDate() / days;
}

export type SpendStatus = "over" | "ahead" | "ok";

export type CategorySpend = {
  id: string;
  name: string;
  planned: number;
  actual: number;
  /** Planned minus actual; negative when over. */
  left: number;
  /** Actual as a share of planned (1 when nothing is planned but money was spent). */
  used: number;
  status: SpendStatus;
};

// Spending more than this far ahead of the month's pace counts as "ahead".
const PACE_SLACK = 0.1;

/**
 * Each expense category's spending against its plan for one month, most at
 * risk first: over budget (largest overage first), then ahead of the month's
 * pace, then on track (most used first). Categories with nothing planned and
 * nothing spent are left out.
 */
export function categorySpending(
  categories: readonly Pick<Category, "id" | "name" | "kind" | "isArchived">[],
  plannedById: ReadonlyMap<string, number>,
  actualById: ReadonlyMap<string, number>,
  progress: number
): CategorySpend[] {
  const rows: CategorySpend[] = [];
  for (const category of categories) {
    if (category.kind !== "expense" || category.isArchived) continue;
    const planned = plannedById.get(category.id) ?? 0;
    const actual = actualById.get(category.id) ?? 0;
    if (planned <= 0 && actual <= 0) continue;
    const used = planned > 0 ? actual / planned : 1;
    const status: SpendStatus =
      actual > planned ? "over" : planned > 0 && used > progress + PACE_SLACK ? "ahead" : "ok";
    rows.push({ id: category.id, name: category.name, planned, actual, left: planned - actual, used, status });
  }
  const rank: Record<SpendStatus, number> = { over: 0, ahead: 1, ok: 2 };
  return rows.sort((a, b) =>
    rank[a.status] - rank[b.status] || (a.status === "over" ? a.left - b.left : b.used - a.used)
  );
}

export type CashFlow = { inflow: number; outflow: number; net: number };

/**
 * A category's planned amount for a month: its saved budget line, or the
 * category's monthly estimate if the line was never set. The Budgets page
 * lines show the same value.
 */
export function plannedAmount(
  category: Pick<Category, "id" | "estimatedMonthly">,
  lines: Readonly<Record<string, { planned?: number }>>
): number {
  const line = lines[`category_${category.id}`];
  const value = Number(line ? line.planned ?? 0 : category.estimatedMonthly ?? 0);
  return toCents(value) / 100;
}

/**
 * Money out in one month that has no category yet (Needs review). Budgets
 * show it as its own line, so their actuals add up to cash flow.
 */
export function uncategorizedSpending(
  transactions: readonly Transaction[],
  monthKey: string
): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const tx of transactions) {
    if (!isInMonth(tx.date, monthKey)) continue;
    const value = pendingExpense(toCents(tx.amount), needsReview(tx), isTransfer(tx));
    if (!value) continue;
    total += value;
    count += 1;
  }
  return { total: total / 100, count };
}

/** Both dashboard cards include archived expenses and uncategorized spending. */
export function expenseSnapshot(
  lines: readonly { planned: number; actual: number }[], archived: number, uncategorized: number
) {
  const budget = lines.reduce((n, line) => n + toCents(line.planned), 0);
  const spent = lines.reduce((n, line) => n + toCents(line.actual), 0);
  const totals = reconcileSpending(budget, spent, toCents(archived), toCents(uncategorized));
  return {
    planned: budget / 100, actual: totals.actual / 100, left: totals.remaining / 100,
    pct: budget ? Math.min(1, totals.actual / budget) : totals.actual ? 1 : 0,
  };
}

/** Inflow and outflow for one month, excluding transfers and hidden transactions. */
export function monthCashFlow(transactions: readonly Transaction[], monthKey: string): CashFlow {
  let inflow = 0;
  let outflow = 0;
  for (const tx of transactions) {
    if (tx.hidden || !isInMonth(tx.date, monthKey) || isTransfer(tx)) continue;
    if (tx.amount < 0) inflow += -tx.amount;
    else outflow += tx.amount;
  }
  return { inflow, outflow, net: inflow - outflow };
}

/** An account's balance, falling back to its starting balance. */
export function accountBalance(account: Pick<Account, "currentBalance" | "startingBalance">): number {
  return account.currentBalance ?? account.startingBalance ?? 0;
}

export type NetWorth = { total: number; cash: number; investments: number; debt: number; assets: number };

/** Net worth across active accounts. */
export function netWorth(accounts: readonly Account[]): NetWorth {
  let cash = 0;
  let investments = 0;
  let debt = 0;
  for (const account of accounts) {
    if (account.isArchived) continue;
    const balance = accountBalance(account);
    if (account.normalBalance === "liability") debt += balance;
    else if (account.accountType === "cash") cash += balance;
    else investments += balance;
  }
  return { total: cash + investments - debt, cash, investments, debt, assets: cash + investments };
}
