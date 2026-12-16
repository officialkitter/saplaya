import assert from 'node:assert/strict';
import test from 'node:test';
import {
  familyMatchesQuery, minimumProblem, parsePackOptions, publicVariant, tierMinimumsFrom, variantLabel, variantUpdateSchema,
} from '../src/catalog-variants.js';

const row = {
  id: '00000000-0000-4000-8000-000000000001',
  family_id: 'f1',
  variety: 'Red',
  tier: 'premium',
  grade: 'A',
  origin: null,
  size_class: null,
  cultivation: null,
  condition: 'fresh',
  min_order_qty: '2',
  pack_options: [
    { label: 'Fungu of 5', qty: 5, kind: 'bundle' },
    { label: '1 apple', qty: 1, kind: 'piece' },
    { label: 'bad', qty: -1, kind: 'piece' },
    { label: 'Duplicate', qty: 5, kind: 'bundle' },
  ],
};

test('apples, apple and tufaha all find the Apple cabinet', () => {
  const apple = { name: 'Apple', local_name: 'Tufaha' };
  for (const query of ['apples', 'Apple', 'APPLE', 'tufaha', 'appl']) assert.equal(familyMatchesQuery(apple, query), true, query);
  for (const query of ['a', 'banana', 'pineapples']) assert.equal(familyMatchesQuery(apple, query), false, query);
  assert.equal(familyMatchesQuery({ name: 'Berry', local_name: null }, 'berries'), true);
});

test('pack options are cleaned, deduplicated and sorted by size', () => {
  assert.deepEqual(parsePackOptions(row.pack_options), [
    { label: '1 apple', qty: 1, kind: 'piece' },
    { label: 'Fungu of 5', qty: 5, kind: 'bundle' },
  ]);
  assert.deepEqual(parsePackOptions('nonsense'), []);
});

test('the public variant carries the cabinet, attributes, packs and minimum', () => {
  const variant = publicVariant(row, { id: 'f1', name: 'Apple', local_name: 'Tufaha' });
  assert.equal(variant?.family?.name, 'Apple');
  assert.equal(variant?.grade, 'A');
  assert.equal(variant?.min_order_qty, 2);
  assert.equal(variant?.packs.length, 2);
  const empty = { ...row, family_id: null, variety: null, tier: null, grade: null, condition: null, min_order_qty: null, pack_options: null };
  assert.equal(publicVariant(empty, null), null);
});

test('minimum order quantity and tier minimum value are enforced', () => {
  const line = { name: 'Apple - Premium', unit: 'kg', qty: 1, unitPrice: 15000, minOrderQty: 2, tier: 'premium' };
  assert.match(minimumProblem(line, {}) ?? '', /minimum order for Apple - Premium is 2 kg/);
  assert.equal(minimumProblem({ ...line, qty: 2 }, {}), null);
  assert.match(minimumProblem({ ...line, qty: 2 }, { premium: 50000 }) ?? '', /Premium items .* TZS 50,000/);
  assert.equal(minimumProblem({ ...line, qty: 4 }, { premium: 50000 }), null);
  assert.equal(minimumProblem({ ...line, minOrderQty: null, tier: null, qty: 0.25 }, { premium: 50000 }), null);
});

test('tier minimums ignore unknown tiers and non-positive values', () => {
  assert.deepEqual(tierMinimumsFrom({ premium: 20000, classic: 0, gold: 5, essential: 'x' }), { premium: 20000 });
  assert.deepEqual(tierMinimumsFrom(null), {});
});

test('drawer settings reject repeated pack sizes and unknown grades', () => {
  assert.equal(variantUpdateSchema.safeParse({ grade: 'D' }).success, false);
  assert.equal(variantUpdateSchema.safeParse({ pack_options: [{ label: '5', qty: 5, kind: 'bundle' }, { label: 'five', qty: 5, kind: 'bundle' }] }).success, false);
  assert.equal(variantUpdateSchema.safeParse({ grade: 'A', min_order_qty: 10, pack_options: [{ label: 'Fungu of 10', qty: 10, kind: 'bundle' }] }).success, true);
});

test('shoppers see only the family name, with options in a short label', async () => {
  const { displayName } = await import('../src/catalog-variants.js');
  const variant = publicVariant({ ...row, variety: null, color: 'red', tier: 'premium', grade: 'A', origin: 'Bukoba' }, { id: 'f1', name: 'Apple', local_name: 'Tufaha' });
  assert.equal(displayName('Apple, Red - Grade A', variant), 'Apple');
  assert.equal(variant?.label, 'Red · Premium · Grade A · From Bukoba');
  assert.equal(displayName('Basil', null), 'Basil');
  assert.equal(variantLabel({ color: 'mixed', variety: 'Ripe', tier: null, grade: null, size_class: 'large', origin: null }), 'Mixed · Ripe · Large');
});

test('custom delivery slots run 07:00 to 19:00 Tanzania time, two hours to seven days ahead', async () => {
  const { customSlotProblem } = await import('../src/delivery-time.js');
  const now = new Date('2026-12-17T06:00:00Z'); // 09:00 in Dar es Salaam
  assert.equal(customSlotProblem('2026-12-17T09:00:00Z', now), null); // 12:00 local
  assert.match(customSlotProblem('2026-12-17T07:00:00Z', now) ?? '', /two hours/); // 10:00, too soon
  assert.match(customSlotProblem('2026-12-17T17:00:00Z', now) ?? '', /07:00 to 19:00/); // 20:00 local
  assert.match(customSlotProblem('2026-12-17T09:15:00Z', now) ?? '', /half hour/);
  assert.match(customSlotProblem('2026-12-30T09:00:00Z', now) ?? '', /seven days/);
  assert.match(customSlotProblem(undefined, now) ?? '', /Choose the time/);
});

test('ripeness is part of the option label', () => {
  assert.equal(variantLabel({ color: null, variety: 'Malindi', tier: null, grade: 'A', size_class: null, origin: null, ripeness: 'ripe' }), 'Malindi · Ripe · Grade A');
});

test('admin-defined options are cleaned, ordered and shown in the label', async () => {
  const { parseCustomOptions, customOptionsSchema, publicVariant } = await import('../src/catalog-variants.js');
  assert.deepEqual(parseCustomOptions({ Size: 'Family pack', Cut: ' Sliced ', Empty: '', Bad: 3 }), [
    { name: 'Cut', value: 'Sliced' },
    { name: 'Size', value: 'Family pack' },
  ]);
  assert.deepEqual(parseCustomOptions(['x']), []);
  assert.equal(customOptionsSchema.safeParse({ a: '1', b: '2', c: '3', d: '4', e: '5', f: '6', g: '7' }).success, false);
  assert.equal(customOptionsSchema.safeParse({ Cut: 'Whole', cut: 'Sliced' }).success, false);
  assert.equal(customOptionsSchema.safeParse({ Cut: 'Sliced' }).success, true);
  const variant = publicVariant({ id: 'x', family_id: null, variety: null, tier: 'premium', grade: null, origin: null, size_class: null, cultivation: null, condition: null, custom_options: { Cut: 'Sliced' }, min_order_qty: null, pack_options: null }, null);
  assert.equal(variant?.label, 'Premium · Sliced');
  assert.deepEqual(variant?.custom, [{ name: 'Cut', value: 'Sliced' }]);
});

test('packaging percentages may go up to 1000% for care and logistics', async () => {
  const { packagePercentagesFrom, packageUnitPrice } = await import('../src/storefront.js');
  const rates = packagePercentagesFrom({ classic: 150, premium: 1000 });
  assert.deepEqual(rates, { classic: 150, premium: 1000 });
  assert.equal(packageUnitPrice(1000, 'premium', rates), 11000);
  assert.equal(packagePercentagesFrom({ classic: 1001, premium: -1 }).classic, 5);
});

test('a product can carry its own Classic and Premium percentages on top of the platform ones', async () => {
  const { packageOverridesFrom, withPackageOverrides, packageUnitPrice } = await import('../src/storefront.js');
  assert.deepEqual(packageOverridesFrom({ premium: 33 }), { premium: 33 });
  assert.deepEqual(packageOverridesFrom({ classic: -1, premium: 1001 }), {});
  assert.deepEqual(packageOverridesFrom(null), {});
  const rates = withPackageOverrides({ classic: 5, premium: 12 }, packageOverridesFrom({ premium: 33 }));
  assert.deepEqual(rates, { classic: 5, premium: 33 });
  assert.equal(packageUnitPrice(3000, 'premium', rates), 3990);
  assert.equal(packageUnitPrice(3000, 'classic', rates), 3150);
});
