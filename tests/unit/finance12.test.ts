import { describe, expect, it } from 'vitest';
import { cashPlan, editablePeriod, expandWindow, linkedLineIds, monthReadGate, parseBudgetDraft, pendingExpense, reconcileSpending } from '../../lib/reliability/finance12';

describe('Budget integrity', () => {
  it('allows a deliberate zero but rejects typos and incomplete drafts', () => {
    for (const s of ['', ' ', '$', '1,2', '-5', '1e5', '8.', '0.005', '3 0', '10$3', 'NaN', '1.2.3', '9999999999999999999999']) {
      expect(parseBudgetDraft(s).ok).toBe(false);
    }
    expect(parseBudgetDraft('0')).toEqual({ ok: true, cents: 0 });
    expect(parseBudgetDraft(' $2,040.80 ')).toEqual({ ok: true, cents: 204080 });
    expect(parseBudgetDraft('.5')).toEqual({ ok: true, cents: 50 });
  });
  it('only charges incremental savings and debt payments to take-home income', () => {
    const plan = cashPlan([
      { bucket: 'income', amountCents: 400000 }, { bucket: 'expense', amountCents: 250000 },
      { bucket: 'saving', amountCents: 65000, payrollCents: 50000 },
      { bucket: 'repayment', amountCents: 40000 },
    ]);
    expect(plan).toMatchObject({ withheld: 50000, allocated: 305000, unallocated: 95000 });
    expect(cashPlan([{ bucket: 'saving', amountCents: 50, payrollCents: 100 }]).allocated).toBe(0);
  });
  it('includes archived and unassigned spending exactly once, never internal transfers', () => {
    expect(pendingExpense(9900, true, true)).toBe(0);
    expect(pendingExpense(-9900, true, false)).toBe(0);
    expect(reconcileSpending(50000, 36000, 9000, pendingExpense(7000, true, false)))
      .toMatchObject({ actual: 52000, remaining: -2000 });
  });
  it('discards out-of-order month loads and disallows editing an old view', () => {
    const gate = monthReadGate();
    const a = gate.begin('x', '2026-11');
    const b = gate.begin('x', '2026-12');
    const c = gate.begin('x', '2026-11');
    expect([a(), b(), c()]).toEqual([false, false, true]);
    gate.reset();
    expect(c()).toBe(false);
    expect(editablePeriod('x', '2026-11', { owner: 'x', period: '2026-12', ready: true })).toBe(false);
    expect(editablePeriod('x', '2026-11', null)).toBe(false);
  });
  it('extends the visible window rather than a smaller stored page count', () => {
    expect(expandWindow(24, 65, 12)).toBe(77);
  });
  it('collects only the selected paycheck and its linked lines', () => {
    expect([...linkedLineIds('pay', [{ child: 'ir', parent: 'pay' }, { child: 'unrelated', parent: null }])]).toEqual(['pay', 'ir']);
  });
});
