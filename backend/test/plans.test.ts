import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, estimatePlan, localDate, planInput, rollForward, runPlanCron, validPlanDate, type NotifyFn } from '../src/plans.js';

test('dates use the Tanzania calendar day', () => {
  assert.equal(localDate(new Date('2026-12-03T22:30:00Z')), '2026-12-04');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('repeating plans roll forward on their cadence; past one-off plans end', () => {
  assert.equal(rollForward('2026-12-01', 'weekly', '2026-12-03'), '2026-12-08');
  assert.equal(rollForward('2026-11-01', 'biweekly', '2026-12-03'), '2026-12-13');
  assert.equal(rollForward('2026-12-05', 'weekly', '2026-12-03'), '2026-12-05');
  assert.equal(rollForward('2026-12-01', 'once', '2026-12-03'), null);
});

test('planned days must be from tomorrow up to six months', () => {
  assert.equal(validPlanDate('2026-12-03', '2026-12-03'), false);
  assert.equal(validPlanDate('2026-12-04', '2026-12-03'), true);
  assert.equal(validPlanDate('2027-07-01', '2026-12-03'), false);
  assert.equal(validPlanDate('2026-13-40', '2026-12-03'), false);
  assert.equal(planInput.safeParse({ name: 'x', cadence: 'daily', next_run_on: '2026-12-04', delivery_window: 'morning', items: [{ product_id: null, name: 'a', qty: 1 }] }).success, false);
});

const tomato = { id: 'p1', name: 'Tomato', unit: 'kg', stock: 30, retail_price: 3000, wholesale_price: 2500, wholesale_min_qty: 10, bulk_price: 2200, mega_bulk_price: 2000 };

test('estimates use today’s tier prices and flag stock and catalog problems', () => {
  const estimate = estimatePlan([
    { product_id: 'p1', name: 'Tomato', qty: 12, unit: 'kg' },
    { product_id: 'p1', name: 'Tomato', qty: 2, unit: 'kg' },
    { product_id: 'gone', name: 'Old', qty: 1, unit: 'kg' },
    { product_id: null, name: 'Bread', qty: 1, unit: '' },
  ], [tomato], 'wholesale');
  // Each line is priced at its own tier (as at checkout): 12 kg reaches wholesale, 2 kg stays retail.
  assert.equal(estimate.total, 12 * 2500 + 2 * 3000);
  assert.deepEqual(estimate.lines.map((line) => line.status), ['ok', 'below_minimum', 'not_in_catalog', 'not_in_catalog']);
  assert.equal(estimate.issues, 3);
  assert.equal(estimatePlan([{ product_id: 'p1', name: 'Tomato', qty: 50, unit: 'kg' }], [tomato], 'retail').lines[0].status, 'limited_stock');
});

test('the cron rolls overdue plans and reminds each due plan once, without charging', async () => {
  const updates: { id: string; values: Record<string, unknown> }[] = [];
  const reminders: Parameters<NotifyFn>[] = [];
  const overdue = [{ id: 'old-weekly', cadence: 'weekly', next_run_on: '2026-11-30' }, { id: 'old-once', cadence: 'once', next_run_on: '2026-12-01' }];
  const due = [
    { id: 'due', customer_id: 'c1', name: 'Weekly veg', cadence: 'weekly', next_run_on: '2026-12-04', mode: 'retail', status: 'active', reminded_for: null, delivery_window: 'morning', order_plan_items: [{ product_id: 'p1', name: 'Tomato', qty: 2, unit: 'kg', position: 0 }] },
    { id: 'done', customer_id: 'c2', name: 'Already', cadence: 'weekly', next_run_on: '2026-12-04', mode: 'retail', status: 'active', reminded_for: '2026-12-04', delivery_window: 'morning', order_plan_items: [] },
  ];
  const db = {
    from(table: string) {
      let pendingUpdate: Record<string, unknown> | null = null;
      let mode: 'overdue' | 'due' = 'overdue';
      const q = {
        select: (fields: string) => { mode = fields.includes('order_plan_items') ? 'due' : 'overdue'; return q; },
        update: (values: Record<string, unknown>) => { pendingUpdate = values; return q; },
        eq: (field: string, value: string) => { if (pendingUpdate && field === 'id') { updates.push({ id: value, values: pendingUpdate }); return Promise.resolve({ error: null }); } return q; },
        lt: () => q, lte: () => q, in: () => Promise.resolve({ data: [tomato], error: null }),
        limit: () => Promise.resolve({ data: table === 'order_plans' ? (mode === 'due' ? due : overdue) : [], error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
  const result = await runPlanCron(db, async (...args) => { reminders.push(args); }, new Date('2026-12-03T09:00:00Z'));
  assert.deepEqual(result, { rolled: 1, completed: 1, reminded: 1 });
  assert.equal(updates.find((u) => u.id === 'old-weekly')?.values.next_run_on, '2026-12-07');
  assert.equal(updates.find((u) => u.id === 'old-once')?.values.status, 'completed');
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0][0], 'c1');
  assert.match(reminders[0][1].subject, /tomorrow/);
  assert.equal(reminders[0][1].dedupeKey, 'plan:due:2026-12-04');
  assert.equal((updates.find((u) => u.id === 'due')?.values.last_quote as { total: number }).total, 6000);
});
