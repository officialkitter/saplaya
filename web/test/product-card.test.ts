import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { basketTarget, cardDescription, harvestedWithinDay, PRODUCT_GROUPS, productGroup, smallestWorthwhile } from '../src/lib/product-card';
import { addProductToList, convertListToBasket, emptyWishlist, normalizeLists } from '../src/lib/lists-model';

test('Holisticare is renamed Horticulture and grouping is unchanged', () => {
  assert.deepEqual(PRODUCT_GROUPS.map((group) => group.title), ['Horticulture', 'Grains & pulses', 'Cooking essentials']);
  assert.equal(productGroup('Vegetables'), 'horticulture');
  assert.equal(productGroup('Fruits'), 'horticulture');
  assert.equal(productGroup('Rice'), 'grains');
  assert.equal(productGroup('Cooking oil'), 'essentials');
  assert.equal(PRODUCT_GROUPS.some((group) => /holisticare/i.test(group.title + group.key)), false);
});

test('harvested today only counts horticulture within 24 hours', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  assert.equal(harvestedWithinDay({ category: 'Vegetables', harvested_at: '2026-12-03T06:00:00Z' }, now), true);
  assert.equal(harvestedWithinDay({ category: 'Vegetables', harvested_at: '2026-12-01T06:00:00Z' }, now), false);
  assert.equal(harvestedWithinDay({ category: 'Rice', harvested_at: '2026-12-03T06:00:00Z' }, now), false);
});

test('basket button respects wholesale minimums and stock', () => {
  const product = { stock: 50, wholesale_min_qty: 10, retail_price: 2000, unit: 'kg' };
  assert.equal(basketTarget(product, 0, 'retail'), 1);
  assert.equal(basketTarget(product, 3, 'retail'), 4);
  assert.equal(basketTarget(product, 0, 'wholesale'), 10);
  assert.equal(basketTarget(product, 10, 'wholesale'), 11);
  assert.equal(basketTarget({ stock: 5, wholesale_min_qty: 10, retail_price: 2000, unit: 'kg' }, 0, 'wholesale'), 5);
  assert.equal(basketTarget({ stock: 0, wholesale_min_qty: 1, retail_price: 2000, unit: 'kg' }, 0, 'retail'), 0);
});

test('the first tap adds an amount worth at least TZS 1,000', () => {
  // Bananas at TZS 200 a piece start at 5 pieces; rice at TZS 3,000 a kg starts at 1 kg.
  assert.equal(basketTarget({ stock: 100, wholesale_min_qty: 50, retail_price: 200, unit: 'piece' }, 0, 'retail'), 5);
  assert.equal(basketTarget({ stock: 100, wholesale_min_qty: 50, retail_price: 200, unit: 'piece' }, 5, 'retail'), 6);
  assert.equal(basketTarget({ stock: 100, wholesale_min_qty: 20, retail_price: 3000, unit: 'kg' }, 0, 'retail'), 1);
  assert.equal(smallestWorthwhile({ retail_price: 800, unit: 'kg' }), 1.5);
  assert.equal(smallestWorthwhile({ retail_price: 30000, unit: 'kg' }), 0.5);
});

test('card descriptions are short sentences from catalog data', () => {
  assert.equal(cardDescription({ name: 'Tomato', category: 'Vegetables', unit: 'kg', farm_distance_km: 3.24 }, true),
    'Vegetables sold per kg, harvested within the last 24 hours, from a farm 3.2 km away.');
});

test('lists keep one wishlist and merge repeated products', () => {
  const lists = normalizeLists([{ id: 'a', name: 'Week', kind: 'list', items: [], role: 'owner', updated_at: '' }]);
  assert.equal(lists[0].kind, 'wishlist');
  let wishlist = addProductToList(emptyWishlist(), { id: 'p1', name: 'Tomato', unit: 'kg' });
  wishlist = addProductToList(wishlist, { id: 'p1', name: 'Tomato', unit: 'kg' }, 2);
  assert.equal(wishlist.items.length, 1);
  assert.equal(wishlist.items[0].qty, 3);
});

test('converting a list to the basket flags unavailable, free-text and minimum problems', () => {
  const catalog = new Map([
    ['p1', { id: 'p1', stock: 5, wholesale_min_qty: 10, unit: 'kg' }],
    ['p2', { id: 'p2', stock: 0, wholesale_min_qty: 1, unit: 'kg' }],
  ]);
  const items = [
    { id: '1', product_id: 'p1', name: 'Tomato', qty: 8, unit: 'kg', note: '', checked: false },
    { id: '2', product_id: 'p2', name: 'Onion', qty: 1, unit: 'kg', note: '', checked: false },
    { id: '3', product_id: null, name: 'Bread', qty: 1, unit: 'loaf', note: '', checked: false },
    { id: '4', product_id: 'p1', name: 'Done', qty: 1, unit: 'kg', note: '', checked: true },
  ];
  const result = convertListToBasket(items, catalog, 'wholesale');
  assert.deepEqual(result.add.map((line) => [line.product.id, line.qty]), [['p1', 5]]);
  assert.deepEqual(result.problems.map((problem) => `${problem.name}:${problem.reason}`), ['Tomato:stock_limited', 'Tomato:below_minimum', 'Onion:unavailable', 'Bread:free_text']);
});

import { isUuid, listPayload, mergeLocalIntoAccount } from '../src/lib/lists-model';

test('list payloads drop non-UUID ids and clamp values for the API', () => {
  const payload = listPayload({ id: 'x', name: 'Week', kind: 'list', role: 'owner', updated_at: '', items: [
    { id: 'local-1', product_id: 'not-a-uuid', name: 'Bread', qty: 0, unit: 'loaf', note: '', checked: false },
  ] });
  assert.equal('id' in payload.items[0], false);
  assert.equal(payload.items[0].product_id, null);
  assert.equal(payload.items[0].qty, 0.01);
  assert.equal(isUuid('7d3f8b8e-4a5f-4c71-9a59-3a2b9c0e1f11'), true);
});

test('signing in uploads local lists and merges the local wishlist into the account', () => {
  const p1 = '11111111-1111-4111-8111-111111111111';
  const p2 = '22222222-2222-4222-8222-222222222222';
  const local = [
    { id: 'wishlist', name: 'Wishlist', kind: 'wishlist' as const, role: 'owner' as const, updated_at: '', items: [
      { id: 'a', product_id: p1, name: 'Mango', qty: 1, unit: 'kg', note: '', checked: false },
      { id: 'b', product_id: p2, name: 'Avocado', qty: 1, unit: 'pc', note: '', checked: false },
    ] },
    { id: 'l1', name: 'Week', kind: 'list' as const, role: 'owner' as const, updated_at: '', items: [{ id: 'c', product_id: null, name: 'Bread', qty: 1, unit: '', note: '', checked: false }] },
    { id: 'l2', name: 'Empty', kind: 'list' as const, role: 'owner' as const, updated_at: '', items: [] },
  ];
  const account = [{ id: 'w', name: 'Wishlist', kind: 'wishlist' as const, role: 'owner' as const, updated_at: '', synced: true, items: [
    { id: 'z', product_id: p1, name: 'Mango', qty: 3, unit: 'kg', note: '', checked: false },
  ] }];
  const uploads = mergeLocalIntoAccount(local, account);
  assert.deepEqual(uploads.map((list) => list.name), ['Wishlist', 'Week']);
  assert.deepEqual(uploads[0].items.map((item) => [item.name, item.qty]), [['Mango', 3], ['Avocado', 1]]);
});
