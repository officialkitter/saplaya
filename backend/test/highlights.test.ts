import assert from 'node:assert/strict';
import test from 'node:test';
import { bestValue, budgetBasics, buildCombo, comboItems, fitQuantity, matchPick, rankByOrders, resolvePicks, topUp, type HighlightListing } from '../src/highlights.js';

const listing = (id: string, name: string, family: string | null, price: number, extra: Partial<HighlightListing> = {}): HighlightListing => ({
  id, name, familyId: family ? `f-${family}` : null, familyName: family, category: 'Vegetables', unit: 'kg', price, stock: 50, grade: null, tier: null, ...extra,
});

const peppers = [
  listing('p1', 'Bell pepper - Grade A', 'Bell pepper', 2500, { grade: 'A' }),
  listing('p2', 'Bell pepper - Grade B', 'Bell pepper', 2000, { grade: 'B' }),
  listing('p3', 'Bell pepper - Red', 'Bell pepper', 10000),
  listing('p4', 'Bell pepper - Premium', 'Bell pepper', 1500, { tier: 'premium' }),
];

test('a family pick shows its best-value option: Essential packaging, then Grade C, then price', () => {
  assert.equal(matchPick('Bell pepper', peppers)?.id, 'p2');
  assert.equal(bestValue([...peppers, listing('p5', 'Bell pepper - Grade C', 'Bell pepper', 2200, { grade: 'C' })])?.id, 'p5');
});

test('an exact listing name wins over the family, case and spaces ignored', () => {
  assert.equal(matchPick('  bell PEPPER -  red ', peppers)?.id, 'p3');
  assert.equal(matchPick('Maize flour', peppers), null);
  assert.equal(matchPick('Bell pepper - Red', [{ ...peppers[2], stock: 0 }]), null);
});

test('picks keep their order and show each listing once', () => {
  const tomato = listing('t1', 'Tomato', 'Tomato', 1000, { unit: 'pack' });
  assert.deepEqual(resolvePicks(['Tomato', 'Bell pepper', 'Bell pepper - Grade B', 'Missing'], [...peppers, tomato]).map((item) => item.id), ['t1', 'p2']);
});

test('combo amounts fit each unit and the TZS 500 minimum', () => {
  assert.equal(fitQuantity({ unit: 'head', price: 143, stock: 100 }, 0.25), 4);
  assert.equal(fitQuantity({ unit: 'kg', price: 7000, stock: 100 }, 0.3), 0.25);
  assert.equal(fitQuantity({ unit: 'kg', price: 1000, stock: 100 }, 0.25), 0.5);
  assert.equal(fitQuantity({ unit: 'head', price: 6000, stock: 100 }, 0.5), 1);
  assert.equal(fitQuantity({ unit: 'kg', price: 2000, stock: 1 }, 2), null);
});

test('combos are priced from what is in stock and need two lines', () => {
  const rice = listing('r1', 'Rice - Mbeya', 'Rice', 3000);
  const oil = listing('o1', 'Cooking oil', 'Cooking oil', 5000, { unit: 'litre' });
  const combo = buildCombo([{ match: 'Rice', qty: 2 }, { match: 'Cooking oil', qty: 1 }, { match: 'Maize flour', qty: 2 }], [rice, oil]);
  assert.equal(combo?.total, 11000);
  assert.equal(combo?.missing, 1);
  assert.equal(buildCombo([{ match: 'Rice', qty: 2 }, { match: 'Maize flour', qty: 1 }], [rice]), null);
  assert.equal(buildCombo([{ match: 'Maize flour', qty: 2 }, { match: 'Rice', qty: 2 }, { match: 'Cooking oil', qty: 1 }], [rice, oil]), null, 'no combo without its main item');
  assert.deepEqual(comboItems([{ match: 'Rice', qty: 2 }, { match: '', qty: 1 }, { match: 'Oil', qty: -1 }, 'x']), [{ match: 'Rice', qty: 2 }]);
});

test('trending ranks by how many orders included a family, then by amount', () => {
  const keyOf = (id: string) => ({ a: 'tomato', b: 'tomato', c: 'rice', d: 'onion' } as Record<string, string>)[id] ?? null;
  const ranked = rankByOrders([
    { order_id: '1', product_id: 'a', qty: 1 }, { order_id: '1', product_id: 'b', qty: 1 },
    { order_id: '2', product_id: 'c', qty: 9 }, { order_id: '3', product_id: 'c', qty: 1 },
    { order_id: '4', product_id: 'd', qty: 50 }, { order_id: '5', product_id: 'zzz', qty: 1 },
  ], keyOf);
  assert.deepEqual(ranked, ['rice', 'onion', 'tomato']);
});

test('budget basics list staples first at their best value, then the lowest prices', () => {
  const items = budgetBasics([...peppers, listing('x', 'Okra', 'Okra', 3000), listing('y', 'Chives', 'Chives', 1000)], ['Okra', 'Bell pepper']);
  assert.deepEqual(items.map((item) => item.id), ['x', 'p2', 'y']);
  assert.deepEqual(topUp([peppers[0]], [peppers[0], peppers[1], peppers[2]], 2).map((item) => item.id), ['p1', 'p2']);
});
