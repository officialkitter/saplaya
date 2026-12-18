import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { budgetState, fillToBudget, parseHighlights } from '../src/lib/highlights';
import type { StorefrontProduct } from '../src/lib/storefront-contract';

const product = (id: string, retail_price: number, unit = 'kg', stock = 50): StorefrontProduct => ({
  id, name: id, category: 'Vegetables', unit, retail_price, wholesale_price: retail_price, wholesale_min_qty: 10,
  bulk_price: null, mega_bulk_price: null, stock, image_url: null, harvested_at: '2026-12-18T06:00:00Z',
});

test('fill my budget adds the smallest worthwhile amount of each basic that fits', () => {
  const items = [product('rice', 3000), product('salt', 500, 'packet'), product('oil', 5000, 'litre'), product('chives', 1000, 'bunch')];
  const result = fillToBudget(items, 3000, new Set(['salt']));
  // Rice 0.25 kg = TSh 750, oil 0.25 l = 1,250, chives 1 bunch = 1,000: exactly TSh 3,000. Salt is already in the basket.
  assert.deepEqual(result.lines.map((line) => [line.product.id, line.qty]), [['rice', 0.25], ['oil', 0.25], ['chives', 1]]);
  assert.equal(result.spent, 3000);
  assert.deepEqual(fillToBudget(items, 400, new Set()).lines, []);
});

test('a bigger budget tops up quantities instead of leaving money unused', () => {
  const items = [product('rice', 3000), product('chives', 1000, 'bunch', 3)];
  const result = fillToBudget(items, 20000, new Set());
  assert.ok(result.spent > 18000 && result.spent <= 20000, `spent ${result.spent}`);
  assert.equal(result.lines.find((line) => line.product.id === 'chives')?.qty, 3);
});

test('the budget bar is under, close or over', () => {
  assert.deepEqual(budgetState(5000, 10000), { percent: 50, tone: 'under', left: 5000 });
  assert.equal(budgetState(9500, 10000).tone, 'close');
  assert.deepEqual(budgetState(12000, 10000), { percent: 100, tone: 'over', left: -2000 });
  assert.equal(budgetState(100, 0).tone, 'none');
});

test('highlights keep only well-formed sections and combos', () => {
  const parsed = parseHighlights({
    sections: [{ id: 'recommended', title: 'Recommended', subtitle: 'x', items: [product('a', 1000), { id: 'broken' }] }, { id: 'nope', title: 'x', items: [] }],
    combos: [{ id: 'c', name: 'Pilau', total: 3000, lines: [{ qty: 1, total: 1000, product: product('a', 1000) }, { qty: 1, total: 2000, product: product('b', 2000) }] }, { id: 'd', name: 'One', total: 1, lines: [] }],
    drawers: { f: [product('a', 1000), { bad: true }] },
  });
  assert.equal(parsed?.sections.length, 1);
  assert.equal(parsed?.sections[0].items.length, 1);
  assert.deepEqual(parsed?.combos.map((combo) => combo.id), ['c']);
  assert.equal(parsed?.drawers.f.length, 1);
  assert.equal(parseHighlights(null), null);
});
