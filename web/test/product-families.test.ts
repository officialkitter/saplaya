import assert from 'node:assert/strict';
import test from 'node:test';
import { basketTarget } from '../src/lib/product-card';
import { COLOR_SWATCH, drawerDimensions, drawerFor, labeledName, lineCounts, packagedPrice, drawerTitle, drawersComplete, groupProductFamilies, minimumQty, packChoices, choiceLabel, NOT_SET } from '../src/lib/product-variants';
import type { ProductVariant, StorefrontProduct } from '../src/lib/storefront-contract';

const family = { id: 'f-apple', name: 'Apple', local_name: 'Tufaha' };
function drawer(id: string, name: string, price: number, variant: Partial<ProductVariant>): StorefrontProduct {
  return {
    id, name, category: 'Fruit', unit: 'Head', retail_price: price, wholesale_price: price - 100, wholesale_min_qty: 10,
    bulk_price: null, mega_bulk_price: null, stock: 100, image_url: null, harvested_at: '2026-12-01T00:00:00Z',
    variant: { family, variety: null, tier: null, grade: null, origin: null, size_class: null, cultivation: null, condition: null, min_order_qty: null, packs: [], ...variant },
  };
}
const redA = drawer('1', 'Apple, Red - Grade A', 2000, { variety: 'Red', grade: 'A' });
const redB = drawer('2', 'Apple, Red - Grade B', 1500, { variety: 'Red', grade: 'B' });
const greenB = drawer('3', 'Apple, Green - Grade B', 1500, { variety: 'Green', grade: 'B', packs: [{ label: 'Fungu of 5', qty: 5, kind: 'bundle' }, { label: '1 apple', qty: 1, kind: 'piece' }] });

test('drawers of one family share one market card, best grade first', () => {
  const groups = groupProductFamilies([redB, greenB, redA]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].lead.id, '1');
});

test('switching one option keeps the others where possible', () => {
  const drawers = [redA, redB, greenB];
  assert.deepEqual(drawerDimensions(drawers).map((dimension) => dimension.key), ['variety', 'grade']);
  assert.equal(drawerFor(drawers, redA, 'variety', 'Green')?.id, '3');
  assert.equal(drawerFor(drawers, greenB, 'variety', 'Red')?.id, '2');
  assert.equal(drawersComplete(drawers), true);
  assert.equal(drawerTitle(greenB, drawers), 'Green · Grade B');
});

test('drawers with partly filled options still offer every option, unset values reading Standard', () => {
  const essential = drawer('4', 'Apple - Essential', 8000, { tier: 'essential' });
  const family = [greenB, essential];
  assert.equal(drawersComplete(family), true);
  const tier = drawerDimensions(family).find((dimension) => dimension.key === 'tier');
  assert.ok(tier);
  assert.deepEqual(tier.values.map((value) => choiceLabel('tier', value)), ['Essential', 'Standard']);
  assert.equal(drawerFor(family, greenB, 'tier', 'essential')?.id, '4');
  assert.equal(choiceLabel('grade', 'B'), 'B');
  assert.equal(choiceLabel('color', NOT_SET), 'Assorted');
});

test('configured packs replace the default sizes and minimums lift the first add', () => {
  assert.deepEqual(packChoices(greenB).map((pack) => pack.label), ['Fungu of 5', '1 apple']);
  assert.equal(packChoices(redA).length, 5);
  const premium = drawer('5', 'Apple - Premium', 15000, { tier: 'premium', min_order_qty: 2 });
  assert.equal(minimumQty(premium), 2);
  assert.equal(basketTarget(premium, 0, 'retail'), 2);
  assert.equal(basketTarget(premium, 2, 'retail'), 3);
  assert.equal(basketTarget({ ...premium, stock: 1 }, 0, 'retail'), 0);
});

test('colour is its own option and shoppers see the clean name with a short label', () => {
  const red = { ...drawer('6', 'Apple', 2000, { color: 'red', grade: 'A', label: 'Red · Grade A' }) };
  const mixed = { ...drawer('7', 'Apple', 1800, { color: 'mixed', grade: 'A', label: 'Mixed · Grade A' }) };
  assert.deepEqual(drawerDimensions([red, mixed]).map((dimension) => dimension.key), ['color']);
  assert.equal(drawerFor([red, mixed], red, 'color', 'mixed')?.id, '7');
  assert.equal(drawerTitle(mixed, [red, mixed]), 'Mixed colours');
  assert.equal(labeledName(red), 'Apple (Red · Grade A)');
  assert.equal(labeledName({ name: 'Salt', variant: undefined }), 'Salt');
  assert.ok(COLOR_SWATCH.mixed.includes('gradient'));
});

test('package prices come from the product, never from a public percentage', () => {
  const product = { ...redA, package_prices: { classic: { retail: 2100, wholesale: 1900 }, premium: { retail: 2240, wholesale: 2016 } } };
  assert.equal(packagedPrice(product, 2000, 'essential'), 2000);
  assert.equal(packagedPrice(product, 2000, 'premium'), 2240);
  assert.equal(packagedPrice(product, 1900, 'classic'), 1900);
  assert.equal(packagedPrice(product, 1000, 'premium'), 1120);
  assert.equal(packagedPrice({ ...redA }, 2000, 'premium'), 2000);
  assert.equal(lineCounts(999), false);
  assert.equal(lineCounts(1000), true);
});

test('options admin adds become their own choice rows, with words not repeated', () => {
  const whole = drawer('8', 'Pumpkin', 3000, { custom: [{ name: 'Cut', value: 'Whole' }] });
  const sliced = drawer('9', 'Pumpkin', 3600, { custom: [{ name: 'Cut', value: 'Sliced' }] });
  const family = [whole, sliced];
  const dimensions = drawerDimensions(family);
  assert.deepEqual(dimensions.map((dimension) => dimension.label), ['Cut']);
  assert.deepEqual(dimensions[0].values.map((value) => choiceLabel(dimensions[0].key, value)), ['Sliced', 'Whole']);
  assert.equal(drawerFor(family, whole, dimensions[0].key, 'Sliced')?.id, '9');
  assert.equal(drawerTitle(sliced, family), 'Sliced');
});
