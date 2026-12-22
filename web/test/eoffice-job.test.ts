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

import { periodFor, periodTitle } from '../src/eoffice/job';
import { checklist, paperText, PAPERS, papersFor } from '../src/eoffice/tutor';
import { dueReminder } from '../src/eoffice/reminders';

test('weeks run Monday to Sunday and months to the last day, never past today', () => {
  assert.deepEqual(periodFor('week', '2026-12-16', '2026-12-31'), { kind: 'week', from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(periodFor('week', '2026-12-22', '2026-12-22'), { kind: 'week', from: '2026-12-21', to: '2026-12-22' });
  assert.deepEqual(periodFor('month', '2026-02-10', '2026-12-22'), { kind: 'month', from: '2026-02-01', to: '2026-02-28' });
  assert.equal(periodTitle({ kind: 'month', from: '2026-11-01', to: '2026-11-30' }), 'MONTHLY REPORT · November 2026');
});

test('weekly reports give a day-by-day table and count actions', () => {
  const profile = analyzeJob({ title: 'Cashier', perms: [] });
  const text = reportText({
    day: '2026-12-14', name: 'Neema', title: 'Cashier', department: null, mall: 'Kariakoo', profile,
    period: { kind: 'week', from: '2026-12-14', to: '2026-12-20' },
    metrics: { store_sales: 500000, cash_in: 20000 },
    byDay: [{ day: '2026-12-14', metrics: { store_sales: 70000, cash_in: 0 } }],
    actions: [{ time: '09:00', text: 'Recorded a store sale of TZS 5,000' }, { time: '10:00', text: 'Recorded a store sale of TZS 7,000' }],
    notes: [{ day: '2026-12-15', kind: 'issue', area: null, body: 'Till short', created_at: '' }], offline: false,
  });
  assert.match(text, /^WEEKLY REPORT/);
  assert.match(text, /DAY BY DAY\n- Mon 14 Dec: store sales TZS 70,000/);
  assert.match(text, /Recorded a store sale of \(2\)/);
  assert.match(text, /- Tue 15 Dec: Till short/);
});

test('the guide puts the person\'s own duties in the day checklist', () => {
  const profile = analyzeJob({ title: 'Delivery rider', description: 'Deliver to Mbezi every morning', perms: [] });
  const during = checklist(profile, 'during');
  assert.equal(during[0].text, 'Deliver to Mbezi every morning');
  assert.ok(checklist(profile, 'start').some((item) => /vehicle/.test(item.text)));
});

test('paperwork fits the job and a cash count works out the difference', () => {
  const rider = analyzeJob({ title: 'Delivery rider', perms: [] });
  const ids = papersFor(rider).map((paper) => paper.id);
  assert.ok(ids.includes('delivery') && ids.includes('handover') && !ids.includes('minutes'));
  const cash = PAPERS.find((paper) => paper.id === 'cash')!;
  const text = paperText(cash, { expected: '50000', counted: '48000' }, { name: 'Asha', title: 'Rider', mall: 'Kariakoo', date: 'Tuesday, 22 December 2026' });
  assert.match(text, /Difference: short by TZS 2,000/);
});

test('reminders fire once, in time, and skip a report already prepared', () => {
  const profile = analyzeJob({ title: 'Cashier', perms: [] });
  // 17:30 in Tanzania is 14:30 UTC.
  const evening = new Date('2026-12-22T14:30:00Z');
  assert.equal(dueReminder(evening, profile, [], null)?.id, '2026-12-22:report');
  assert.equal(dueReminder(evening, profile, ['2026-12-22:report'], null), null);
  assert.equal(dueReminder(evening, profile, [], '2026-12-22'), null);
  // Late at night nothing fires.
  assert.equal(dueReminder(new Date('2026-12-22T20:00:00Z'), profile, [], null), null);
  // Saturday afternoon asks for the weekly report.
  assert.equal(dueReminder(new Date('2026-12-26T13:10:00Z'), profile, [], null)?.id, '2026-12-26:weekly');
});
