import assert from 'node:assert/strict';
import test from 'node:test';
import { claimTurn, proPrice, proUntil, settleProPayment, standardLimits } from '../src/pro.js';

test('Pro price and Standard limits come from settings, with safe defaults', () => {
  assert.equal(proPrice({}), 10000);
  assert.equal(proPrice({ ASSISTANT_PRO_PRICE_TZS: '15000' }), 15000);
  assert.equal(proPrice({ ASSISTANT_PRO_PRICE_TZS: 'abc' }), 10000);
  assert.equal(proPrice({ ASSISTANT_PRO_PRICE_TZS: '10' }), 10000);
  assert.deepEqual(standardLimits({}), { messages: 30, voice: 5, images: 5 });
  assert.deepEqual(standardLimits({ ASSISTANT_STANDARD_DAILY_MESSAGES: '50', ASSISTANT_STANDARD_DAILY_VOICE: '0', ASSISTANT_STANDARD_DAILY_PHOTOS: '9' }), { messages: 50, voice: 0, images: 9 });
});

/** A tiny stand-in for the Supabase client: one stored row per table and recorded RPC calls. */
function fakeDb(rows: Record<string, Record<string, unknown> | null>, rpcResult: (name: string, args: Record<string, unknown>) => unknown) {
  const rpcs: [string, Record<string, unknown>][] = [];
  const updates: [string, Record<string, unknown>][] = [];
  const chain = (table: string) => {
    const query: any = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      update: (values: Record<string, unknown>) => { updates.push([table, values]); if (rows[table]) Object.assign(rows[table]!, values); return query; },
      then: (resolve: (value: unknown) => void) => resolve({ error: null }),
    };
    return query;
  };
  const db = {
    from: chain,
    rpc: async (name: string, args: Record<string, unknown>) => { rpcs.push([name, args]); return { data: rpcResult(name, args), error: null }; },
  };
  return { db: db as any, rpcs, updates };
}

const payment = () => ({ transaction_ref: 'pro-11111111-2222-3333-4444-555555555555', user_id: 'u1', provider: 'pesapal', gateway_transaction_id: 'track-1', amount: 10000, currency: 'TZS', status: 'pending' });
const provider = (state: 'paid' | 'pending' | 'failed', reference = payment().transaction_ref) => ({ id: 'pesapal', verify: async () => ({ gatewayId: 'track-1', reference, state, amount: 10000, currency: 'TZS' }) }) as any;

test('a paid Pro payment activates the pass through the database, once', async () => {
  const row = payment();
  const { db, rpcs } = fakeDb({ subscription_payments: row }, (name) => { if (name === 'activate_pro_payment') row.status = 'paid'; return '2027-01-17T00:00:00Z'; });
  assert.equal(await settleProPayment(db, provider('paid'), row.transaction_ref), 'paid');
  assert.deepEqual(rpcs[0], ['activate_pro_payment', { p_ref: row.transaction_ref, p_gateway_id: 'track-1', p_amount: 10000, p_currency: 'TZS' }]);
  assert.equal(await settleProPayment(db, provider('paid'), row.transaction_ref), 'paid');
  assert.equal(rpcs.length, 1, 'an already paid pass is not extended again');
});

test('pending and failed payments do not activate Pro; another payment is refused', async () => {
  const pending = fakeDb({ subscription_payments: payment() }, () => null);
  assert.equal(await settleProPayment(pending.db, provider('pending'), payment().transaction_ref), 'pending');
  assert.equal(pending.rpcs.length, 0);
  const failed = fakeDb({ subscription_payments: payment() }, () => null);
  assert.equal(await settleProPayment(failed.db, provider('failed'), payment().transaction_ref), 'failed');
  assert.deepEqual(failed.updates[0], ['subscription_payments', { status: 'failed' }]);
  const other = fakeDb({ subscription_payments: payment() }, () => null);
  await assert.rejects(settleProPayment(other.db, provider('paid', 'pro-other'), payment().transaction_ref));
  assert.equal(other.rpcs.length, 0);
});

test('the pass counts only while it lasts, and Pro messages are never limited', async () => {
  const now = new Date('2026-12-20T10:00:00Z');
  assert.equal(await proUntil(fakeDb({ assistant_subscriptions: { current_period_end: '2027-01-01T00:00:00Z' } }, () => null).db, 'u1', now), '2027-01-01T00:00:00Z');
  assert.equal(await proUntil(fakeDb({ assistant_subscriptions: { current_period_end: '2026-12-01T00:00:00Z' } }, () => null).db, 'u1', now), null);
  const claims = fakeDb({}, () => ({ allowed: true, messages: 3, voice: 1 }));
  assert.deepEqual(await claimTurn(claims.db, 'u1', true, true, now, {}), { allowed: true, messages: 3, voice: 1 });
  await claimTurn(claims.db, 'u1', false, false, now, {});
  assert.equal(claims.rpcs[0][1].p_message_limit, null);
  assert.equal(claims.rpcs[1][1].p_message_limit, 30);
  assert.equal(claims.rpcs[1][1].p_day, '2026-12-20');
});
