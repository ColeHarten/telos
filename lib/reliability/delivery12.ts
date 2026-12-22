// A pure per-category state machine. Persist each transition in one atomic transaction.
// One category per month per user, with a shared lock across all its thresholds.
export type DeliveryRecord = {
  covered: number[];
  reservation: { ticket: string; expires: number; covers: number[] } | null;
  retryAfter: number;
};
export type Reservation = { ticket: string; now: number; ttlMs: number; threshold: number; warning: number };

export function reserveDelivery(prior: DeliveryRecord, request: Reservation): DeliveryRecord | null {
  const { now, ticket, ttlMs, threshold, warning } = request;
  if (!ticket || ttlMs <= 0 || !Number.isFinite(now + ttlMs)) throw new Error('Invalid delivery reservation');
  if (warning <= 0 || warning >= 100 || !Number.isFinite(warning) || (threshold !== warning && threshold !== 100)) {
    throw new Error('Invalid delivery threshold');
  }
  if (prior.covered.includes(100) || prior.covered.includes(threshold)) return null;
  if (prior.reservation && prior.reservation.expires > now) return null;
  if (prior.retryAfter > now) return null;
  return {
    ...prior,
    reservation: { ticket, expires: now + ttlMs, covers: threshold === 100 ? [warning, 100] : [warning] },
  };
}

/** Only accepted pushes count. Expired workers cannot finalize another worker's send. */
export function settleDelivery(prior: DeliveryRecord, ticket: string, accepted: number, now: number): DeliveryRecord | null {
  const active = prior.reservation;
  if (!active || active.ticket !== ticket) return null;
  const success = accepted > 0 && Number.isInteger(accepted);
  return {
    covered: success ? Array.from(new Set([...prior.covered, ...active.covers])) : prior.covered,
    reservation: null,
    retryAfter: success ? 0 : now + 60000,
  };
}

/** Collapse rapid, confirmed edits. An edit made during a check always gets another pass. */
export function makeCheckScheduler(check: () => Promise<void>, onFailure: (error: unknown) => void, waitMs = 1200) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let working = false;
  let pending = false;
  let stopped = false;
  async function flush() {
    if (stopped || working || !pending) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = false;
    working = true;
    try { await check(); } catch (error) { onFailure(error); }
    finally {
      working = false;
      if (pending && !stopped) request();
    }
  }
  function request() {
    if (stopped) return;
    pending = true;
    if (working) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => { void flush(); }, waitMs);
  }
  function dispose() {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    pending = false;
  }
  return { request, flush, dispose };
}
