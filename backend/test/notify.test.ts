import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  absoluteLink,
  createNotifier,
  diffProducts,
  eventForType,
  firebasePushSender,
  stringData,
  withDefaults,
  type PushSender,
} from '../src/notify.js';

type Call = { table: string; op: string; values?: unknown; filters: Array<[string, string, unknown]> };

/** Minimal chainable Supabase fake: every terminal await resolves through `respond`. */
function fakeDb(respond: (call: Call) => { data?: unknown; error?: { code?: string; message: string } | null }) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      const chain = (name: string) => (...args: unknown[]) => {
        if (name === 'insert' || name === 'update' || name === 'upsert' || name === 'delete') {
          call.op = name;
          call.values = args[0];
        } else if (name !== 'select' && name !== 'order' && name !== 'limit' && name !== 'maybeSingle' && name !== 'single') {
          call.filters.push([name, String(args[0]), args[1]]);
        }
        return builder;
      };
      for (const name of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'lt', 'not', 'order', 'limit', 'maybeSingle', 'single']) {
        builder[name] = chain(name);
      }
      builder.then = (resolve: (value: unknown) => void) => resolve({ data: null, error: null, ...respond(call) });
      return builder;
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

test('notification types map to preference groups', () => {
  assert.equal(eventForType('order_paid'), 'order_updates');
  assert.equal(eventForType('plan_due'), 'planned_orders');
  assert.equal(eventForType('list_edited'), 'list_activity');
  assert.equal(eventForType('back_in_stock'), 'wishlist_alerts');
  assert.equal(eventForType('harvested_today'), 'harvest_today');
  assert.equal(eventForType('order_something_new'), 'order_updates');
});

test('push links become absolute Market URLs and data values strings', () => {
  assert.equal(absoluteLink('/orders?tab=track', 'https://app.saplaya.org/'), 'https://app.saplaya.org/orders?tab=track');
  assert.equal(absoluteLink('https://www.saplaya.org/x', 'https://app.saplaya.org'), 'https://www.saplaya.org/x');
  assert.equal(absoluteLink('javascript:alert(1)', 'https://app.saplaya.org'), undefined);
  assert.deepEqual(stringData({ a: 1, b: 'x', c: null, d: { e: true } }), { a: '1', b: 'x', d: '{"e":true}' });
});

test('preferences fill in defaults for every event', () => {
  const rows = withDefaults([{ event: 'promotions', in_app: false, push: false }]);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.find((row) => row.event === 'promotions'), { event: 'promotions', in_app: false, push: false, email: false, sms: false });
  assert.deepEqual(rows.find((row) => row.event === 'order_updates'), { event: 'order_updates', in_app: true, push: true, email: false, sms: false });
});

test('the notifier saves the inbox row, pushes to devices and removes dead tokens', async () => {
  const pushes: Parameters<PushSender>[] = [];
  const { db, calls } = fakeDb((call) => {
    if (call.table === 'notifications' && call.op === 'insert') return { data: { id: 'n1' } };
    if (call.table === 'customer_push_tokens' && call.op === 'select') return { data: [{ id: 't1', token: 'good' }, { id: 't2', token: 'dead' }] };
    return {};
  });
  const notify = createNotifier({
    db,
    sendPush: async (...args) => { pushes.push(args); return { invalidTokens: ['dead'], failureCount: 1 }; },
  });
  await notify('c1', { type: 'order_paid', subject: 'Payment received', body: 'Thanks', link: '/orders', data: { order_id: 'o1' }, dedupeKey: 'order:o1:paid' });

  const insert = calls.find((call) => call.table === 'notifications' && call.op === 'insert');
  assert.deepEqual(
    { audience: (insert?.values as Record<string, unknown>).audience, category: (insert?.values as Record<string, unknown>).category, dedupe: (insert?.values as Record<string, unknown>).dedupe_key },
    { audience: 'customer', category: 'order_updates', dedupe: 'order:o1:paid' },
  );
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0][0], ['good', 'dead']);
  assert.equal(pushes[0][1].link, 'https://app.saplaya.org/orders');
  assert.equal(pushes[0][1].data.notification_id, 'n1');
  const removed = calls.find((call) => call.table === 'customer_push_tokens' && call.op === 'delete');
  assert.deepEqual(removed?.filters, [['in', 'token', ['dead']]]);
  const marked = calls.find((call) => call.table === 'notifications' && call.op === 'update');
  assert.equal((marked?.values as Record<string, unknown>).push_sent, true);
});

test('a duplicate event (same dedupe key) is neither saved twice nor pushed', async () => {
  let pushed = 0;
  const { db } = fakeDb((call) => (call.table === 'notifications' && call.op === 'insert'
    ? { error: { code: '23505', message: 'duplicate' } }
    : {}));
  const notify = createNotifier({ db, sendPush: async () => { pushed += 1; return { invalidTokens: [], failureCount: 0 }; } });
  await notify('c1', { type: 'order_paid', subject: 's', body: 'b', dedupeKey: 'order:o1:paid' });
  assert.equal(pushed, 0);
});

test('turned-off channels are respected', async () => {
  let pushed = 0;
  const { db, calls } = fakeDb((call) => (call.table === 'notification_preferences' ? { data: { in_app: false, push: true } } : { data: [{ id: 't', token: 'x' }] }));
  const notify = createNotifier({ db, sendPush: async () => { pushed += 1; return { invalidTokens: [], failureCount: 0 }; } });
  await notify('c1', { type: 'harvested_today', subject: 's', body: 'b', dedupeKey: 'k' });
  await notify('c1', { type: 'harvested_today', subject: 's', body: 'b', dedupeKey: 'k' });
  assert.equal(calls.some((call) => call.table === 'notifications'), false);
  assert.equal(pushed, 1, 'push-only mode still deduplicates');

  const off = fakeDb((call) => (call.table === 'notification_preferences' ? { data: { in_app: false, push: false } } : {}));
  await createNotifier({ db: off.db, sendPush: async () => { pushed += 1; return { invalidTokens: [], failureCount: 0 }; } })('c1', { type: 'promo', subject: 's', body: 'b' });
  assert.deepEqual(off.calls.map((call) => call.table), ['notification_preferences']);
});

test('the FCM sender adds a web click link and reports invalid tokens', async () => {
  let sent: Record<string, unknown> | null = null;
  const sender = firebasePushSender(() => ({
    async sendEachForMulticast(message) {
      sent = message as unknown as Record<string, unknown>;
      return { failureCount: 1, responses: [{ success: true }, { success: false, error: { code: 'messaging/registration-token-not-registered' } }] };
    },
  }));
  const result = await sender(['a', 'b'], { title: 't', body: 'b', link: 'https://app.saplaya.org/orders', data: {} });
  assert.deepEqual(result, { invalidTokens: ['b'], failureCount: 1 });
  assert.deepEqual((sent!.webpush as { fcmOptions: { link: string } }).fcmOptions.link, 'https://app.saplaya.org/orders');
});

test('product watch reports restocks, price changes and today’s harvest, but not new products', () => {
  const now = new Date('2026-12-03T09:00:00Z');
  const changes = diffProducts([
    { id: 'a', name: 'Tomato', stock: 5, retail_price: 3000, harvested_at: null, active: true },
    { id: 'b', name: 'Onion', stock: 5, retail_price: 1800, harvested_at: null, active: true },
    { id: 'c', name: 'Kale', stock: 5, retail_price: 500, harvested_at: '2026-12-03T05:00:00Z', active: true },
    { id: 'd', name: 'New', stock: 5, retail_price: 100, harvested_at: '2026-12-03T05:00:00Z', active: true },
    { id: 'e', name: 'Hidden', stock: 5, retail_price: 100, harvested_at: null, active: false },
  ], [
    { product_id: 'a', in_stock: false, retail_price: 3000, harvested_at: null },
    { product_id: 'b', in_stock: true, retail_price: 2000, harvested_at: null },
    { product_id: 'c', in_stock: true, retail_price: 500, harvested_at: '2026-12-01T05:00:00Z' },
    { product_id: 'e', in_stock: false, retail_price: 100, harvested_at: null },
  ], now);
  assert.deepEqual(changes.map((change) => `${change.productId}:${change.kind}`), ['a:back_in_stock', 'b:price_changed', 'c:harvested_today']);
  assert.match(changes[1].detail, /dropped to TSh 1,800/);
});
