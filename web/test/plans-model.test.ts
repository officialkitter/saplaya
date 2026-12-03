import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { addDaysIso, budgetStatus, monthGrid, occurrencesInRange, weekDays } from '../src/lib/plans-model';

test('plan occurrences repeat on their cadence within the calendar range', () => {
  assert.deepEqual(occurrencesInRange({ next_run_on: '2026-12-08', cadence: 'weekly', status: 'active' }, '2026-12-01', '2026-12-31'), ['2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  assert.deepEqual(occurrencesInRange({ next_run_on: '2026-12-08', cadence: 'biweekly', status: 'active' }, '2026-12-10', '2027-01-10'), ['2026-12-22', '2027-01-05']);
  assert.deepEqual(occurrencesInRange({ next_run_on: '2026-12-08', cadence: 'once', status: 'active' }, '2026-12-01', '2026-12-31'), ['2026-12-08']);
  assert.deepEqual(occurrencesInRange({ next_run_on: '2026-12-08', cadence: 'weekly', status: 'paused' }, '2026-12-01', '2026-12-31'), []);
});

test('calendar grids start on Monday', () => {
  assert.deepEqual(weekDays('2026-12-03'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  const grid = monthGrid('2026-12-15');
  assert.equal(grid[0][0], '2026-11-30');
  assert.ok(grid.flat().includes('2026-12-31'));
  assert.equal(addDaysIso('2026-12-31', 1), '2027-01-01');
});

test('budget status reports over and remaining amounts', () => {
  assert.equal(budgetStatus(5000, null), null);
  assert.deepEqual(budgetStatus(12000, 10000), { over: true, remaining: -2000, percent: 120 });
  assert.deepEqual(budgetStatus(5000, 10000), { over: false, remaining: 5000, percent: 50 });
});
