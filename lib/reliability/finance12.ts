// All arithmetic here is in integer cents. No browser or database imports.
export type AmountDraft =
  | { ok: true; cents: number }
  | { ok: false; reason: 'blank' | 'invalid' | 'too-large' };

/** A draft may be incomplete. Never replace a saved value until the draft is valid. */
export function parseBudgetDraft(input: string): AmountDraft {
  const value = input.trim();
  if (!value) return { ok: false, reason: 'blank' };
  const match = /^\$?\s*((?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)?)(?:\.([0-9]{1,2}))?$/.exec(value);
  if (!match || (!match[1] && !match[2])) return { ok: false, reason: 'invalid' };
  const digits = match[1].replaceAll(',', '') + (match[2] ?? '').padEnd(2, '0');
  const cents = Number(digits);
  // Leave ample headroom for summing ordinary plan lines without losing cents.
  if (!Number.isSafeInteger(cents) || cents > 9999999999999) return { ok: false, reason: 'too-large' };
  return { ok: true, cents };
}

export type PlanAllocation = {
  amountCents: number;
  bucket: 'income' | 'expense' | 'saving' | 'repayment';
  // Positive only for a contribution already withheld before the paycheck deposit.
  payrollCents?: number;
};

function checkAmount(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected non-negative whole cents');
  return n;
}

/** Standalone plan calculation; not yet used by the Budgets UI. */
export function cashPlan(rows: readonly PlanAllocation[]) {
  const sums = { income: 0, expense: 0, saving: 0, repayment: 0, withheld: 0 };
  for (const row of rows) {
    const n = checkAmount(row.amountCents);
    sums[row.bucket] = checkAmount(sums[row.bucket] + n);
    if (row.bucket === 'saving' || row.bucket === 'repayment') {
      sums.withheld = checkAmount(sums.withheld + Math.min(n, checkAmount(row.payrollCents ?? 0)));
    }
  }
  const allocated = checkAmount(sums.expense + sums.saving + sums.repayment - sums.withheld);
  return { ...sums, allocated, unallocated: sums.income - allocated };
}

/** Convert dollars from the existing stored format at the display boundary. */
export function toCents(amount: number) {
  const value = Math.round(amount * 100);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** One spending basis for the dashboard snapshot and spending card. */
export function reconcileSpending(activePlan: number, activeSpend: number, retiredSpend: number, unassignedOutflow: number) {
  const actual = checkAmount(checkAmount(activeSpend) + checkAmount(retiredSpend) + checkAmount(unassignedOutflow));
  return { actual, remaining: checkAmount(activePlan) - actual, retiredSpend, unassignedOutflow };
}

/** Neither loan movements nor a bank-labelled transfer belong in uncategorized spending. */
export function pendingExpense(centsOut: number, awaitingClassification: boolean, internalMovement: boolean): number {
  if (!Number.isSafeInteger(centsOut)) throw new RangeError('Expected whole cents');
  return awaitingClassification && !internalMovement ? Math.max(0, centsOut) : 0;
}

/** Immutable ticket for budget reads. Returning to the original month must not revive an older read. */
export function monthReadGate() {
  let latest: { owner: string; period: string } | null = null;
  return {
    begin(owner: string, period: string) {
      const ticket = { owner, period };
      latest = ticket;
      return () => latest === ticket;
    },
    reset() { latest = null; },
  };
}

export function editablePeriod(owner: string, period: string, view: { owner: string; period: string; ready: boolean } | null) {
  return Boolean(owner && view?.ready && owner === view.owner && period === view.period);
}

export function expandWindow(paged: number, required: number, step: number): number {
  if (!Number.isSafeInteger(step) || step < 1) throw new RangeError('Expected a positive page size');
  return checkAmount(Math.max(checkAmount(paged), checkAmount(required)) + step);
}

/** Standalone dependency lookup; not yet used for category changes. */
export function linkedLineIds(root: string, links: readonly { child: string; parent: string | null }[]): Set<string> {
  const ids = new Set([root]);
  for (const edge of links) if (edge.parent === root) ids.add(edge.child);
  return ids;
}
