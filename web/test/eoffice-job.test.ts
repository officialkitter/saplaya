import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeJob, dutiesFrom, orderTabs, reportText } from '../src/eoffice/job';

test('a rider description puts delivery first', () => {
  const profile = analyzeJob({ title: 'Delivery rider', description: 'Deliver orders to customers on time\nCollect cash on delivery', perms: ['eoffice.dispatch'] });
  assert.equal(profile.areas[0], 'dispatch');
  assert.deepEqual(profile.tabOrder.slice(0, 2), ['overview', 'dispatch']);
  assert.ok(profile.metrics.includes('delivered'));
});

test('a cashier is a store role, and short words do not match inside other words', () => {
  const cashier = analyzeJob({ title: 'Cashier', description: 'Run the POS till', perms: [] });
  assert.equal(cashier.areas[0], 'store');
  // "position" must not count as POS, nor "three" as HR.
  const other = analyzeJob({ title: 'Market buyer', description: 'Buy three crates in a good position', perms: [] });
  assert.ok(!other.areas.includes('store'));
  assert.ok(!other.areas.includes('admin'));
  assert.equal(other.areas[0], 'market');
});

test('with no title or description, permissions decide', () => {
  const profile = analyzeJob({ perms: ['eoffice.ledger'] });
  assert.equal(profile.fromDescription, false);
  assert.deepEqual(profile.areas, ['finance']);
});

test('duties split on lines, bullets and semicolons', () => {
  assert.deepEqual(dutiesFrom('- Take orders\n2) Send quotes; Follow up.'), ['Take orders', 'Send quotes', 'Follow up']);
  assert.deepEqual(dutiesFrom(''), []);
});

test('own tabs come first, the rest keep their order', () => {
  const profile = analyzeJob({ title: 'Accountant', perms: [] });
  const tabs = ['overview', 'week', 'intake', 'ledger', 'work'].map((id) => ({ id }));
  assert.deepEqual(orderTabs(tabs, profile).map((tab) => tab.id), ['overview', 'ledger', 'work', 'week', 'intake']);
});

test('the report groups notes and shows the role numbers', () => {
  const profile = analyzeJob({ title: 'Delivery rider', perms: [] });
  const text = reportText({
    day: '2026-12-22', name: 'Asha', title: 'Delivery rider', department: 'Operations', mall: 'Kariakoo', profile,
    metrics: { due: 9, delivered: 8, orders_value: 120000 },
    actions: [{ time: '09:10', text: 'Marked order AB12 delivered' }],
    notes: [
      { day: '2026-12-22', kind: 'issue', area: 'dispatch', body: 'Puncture on the way to Mbezi', created_at: '' },
      { day: '2026-12-22', kind: 'done', area: null, body: 'Eight deliveries', created_at: '' },
    ],
    offline: false,
  });
  assert.match(text, /DAILY REPORT · Tuesday, 22 December 2026/);
  assert.match(text, /Deliveries completed: 8/);
  assert.ok(text.indexOf('COMPLETED TODAY') < text.indexOf('ISSUES AND HELP NEEDED'));
  assert.match(text, /\[Packing and delivery\] Puncture/);
  assert.match(text, /09:10 Marked order AB12 delivered/);
});
