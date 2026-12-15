import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PaymentGateway, SettlementResult, StoredPayment } from '../src/payments/gateway.js';
import { reconcilePendingPayments } from '../src/payment-safety.js';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

function payment(ref: string, createdAgo: number, extra: Record<string, unknown> = {}) {
  return {
    transaction_ref: ref, provider: 'pesapal', gateway_transaction_id: `g-${ref}`, redirect_url: null,
    payment_amount: 1000, currency: 'TZS', status: 'pending', order_id: null, settlement_error: null,
    created_at: ago(createdAgo), last_checked_at: null, ...extra,
  };
}

/** Tiny stand-in for the checkout_payments table with the filters the safety net uses. */
function fakeDb(rows: any[]) {
  const from = () => {
    let update: any = null;
    const filters: ((row: any) => boolean)[] = [];
    const builder: any = {
      select: () => builder,
      update: (value: any) => { update = value; return builder; },
      eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return builder; },
      is: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return builder; },
      not: (column: string) => { filters.push((row) => row[column] !== null && row[column] !== undefined); return builder; },
      lt: (column: string, value: string) => { filters.push((row) => row[column] < value); return builder; },
      order: () => builder,
      limit: () => builder,
      then: (resolve: (value: unknown) => unknown) => {
        const match = rows.filter((row) => filters.every((filter) => filter(row)));
        if (update) match.forEach((row) => Object.assign(row, update));
        return resolve({ data: match, error: null });
      },
    };
    return builder;
  };
  return { from } as unknown as SupabaseClient;
}

function gatewayReporting(state: 'paid' | 'failed' | 'pending') {
  return { get: () => ({ verify: async (gatewayId: string) => ({ gatewayId, state }) }) } as unknown as PaymentGateway;
}

test('recent pending payments are settled; brand-new and already-checked ones wait', async () => {
  const rows = [
    payment('a', 10 * MIN),
    payment('b', 30 * 1000),
    payment('c', 20 * MIN, { last_checked_at: ago(1 * MIN) }),
    payment('d', 3 * HOUR, { settlement_error: 'flagged before' }),
  ];
  const settled: string[] = [];
  const settle = async (p: StoredPayment): Promise<SettlementResult> => { settled.push(p.transaction_ref); return { outcome: 'paid', orderId: 'o1' }; };
  const summary = await reconcilePendingPayments({ db: fakeDb(rows), gateway: gatewayReporting('paid'), settle, now: () => NOW, log: () => {} });
  assert.deepEqual(settled, ['a']);
  assert.equal(summary.paid, 1);
  assert.ok(rows[0].last_checked_at, 'checked time recorded');
});

test('a payment confirmed long after checkout is flagged for staff, never auto-ordered', async () => {
  const rows = [payment('old', 5 * 24 * HOUR)];
  let settleCalls = 0;
  const summary = await reconcilePendingPayments({
    db: fakeDb(rows), gateway: gatewayReporting('paid'), settle: async () => { settleCalls += 1; return { outcome: 'pending' }; }, now: () => NOW, log: () => {},
  });
  assert.equal(settleCalls, 0);
  assert.equal(summary.flagged, 1);
  assert.equal(rows[0].status, 'pending');
  assert.match(String(rows[0].settlement_error), /more than 48 hours/);
  assert.ok(rows[0].verified_paid_at);
});

test('old payments the provider reports as failed are closed', async () => {
  const rows = [payment('dead', 6 * 24 * HOUR)];
  await reconcilePendingPayments({ db: fakeDb(rows), gateway: gatewayReporting('failed'), settle: async () => ({ outcome: 'pending' }), now: () => NOW, log: () => {} });
  assert.equal(rows[0].status, 'failed');
});

test('an error on one payment does not stop the others', async () => {
  const rows = [payment('x', 10 * MIN), payment('y', 12 * MIN)];
  const settle = async (p: StoredPayment): Promise<SettlementResult> => {
    if (p.transaction_ref === 'x') throw new Error('stock ran out');
    return { outcome: 'paid', orderId: 'o2' };
  };
  const summary = await reconcilePendingPayments({ db: fakeDb(rows), gateway: gatewayReporting('paid'), settle, now: () => NOW, log: () => {} });
  assert.equal(summary.errors, 1);
  assert.equal(summary.paid, 1);
});
