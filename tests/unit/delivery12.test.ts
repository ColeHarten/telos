import { describe, expect, it, vi } from 'vitest';
import { makeCheckScheduler, reserveDelivery, settleDelivery, type DeliveryRecord } from '../../lib/reliability/delivery12';

const empty: DeliveryRecord = { covered: [], reservation: null, retryAfter: 0 };
const event = { now: 500, ticket: 'a', ttlMs: 90000, threshold: 80, warning: 80 };

describe('Delivery reservations', () => {
  it('excludes other senders while a send is in progress', () => {
    const first = reserveDelivery(empty, event)!;
    expect(reserveDelivery(first, { ...event, ticket: 'b' })).toBeNull();
    expect(reserveDelivery(first, { ...event, ticket: 'b', threshold: 100 })).toBeNull();
  });
  it('does not burn the threshold on total delivery failure', () => {
    const first = reserveDelivery(empty, event)!;
    const failed = settleDelivery(first, 'a', 0, 800)!;
    expect(failed.covered).toEqual([]);
    expect(reserveDelivery(failed, { ...event, ticket: 'b', now: 900 })).toBeNull();
    expect(reserveDelivery(failed, { ...event, ticket: 'b', now: 60800 })).not.toBeNull();
  });
  it('rejects stale acknowledgments after another sender takes over', () => {
    const first = reserveDelivery(empty, event)!;
    const replacement = reserveDelivery(first, { ...event, ticket: 'b', now: 90501 })!;
    expect(settleDelivery(replacement, 'a', 1, 90502)).toBeNull();
  });
  it('prevents lower alerts after full spend even if the threshold changes', () => {
    const first = reserveDelivery(empty, { ...event, threshold: 100 })!;
    const done = settleDelivery(first, 'a', 1, 800)!;
    expect(done.covered).toEqual([80, 100]);
    expect(reserveDelivery(done, { ...event, warning: 90, threshold: 90, now: 900 })).toBeNull();
  });
  it('groups quick edits without swallowing later edits', async () => {
    const check = vi.fn(async () => {});
    const worker = makeCheckScheduler(check, vi.fn());
    worker.request(); worker.request();
    const first = worker.flush();
    worker.request();
    await first;
    await worker.flush();
    worker.dispose();
    expect(check).toHaveBeenCalledTimes(2);
  });
});
