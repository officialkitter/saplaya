import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DEFAULT_ONLINE_PRICING, channelPrice, onlinePricingFrom, onlinePricingSchema, onlineUnitPrice, priceBeforeOffer, publicOffer,
  type OnlinePricing,
} from '../src/pricing.js';
import { orderDeliveryDetails, roughArea } from '../src/order-delivery.js';
import { withDiscounts } from '../src/eoffice/logic.js';

const base = DEFAULT_ONLINE_PRICING;

test('online prices match the database: 10% markup, rounded up to the next 100', () => {
  // Same figures public.online_unit_price returned in the production dry run.
  const expected: [number, number][] = [[1000, 1100], [1034, 1200], [100, 200], [2500, 2800], [75000, 82500], [1818, 2000], [1819, 2100], [2200, 2500]];
  for (const [store, online] of expected) assert.equal(onlineUnitPrice(store, base), online, `store ${store}`);
});

test('every online price ends in 00, whatever the store price', () => {
  for (let store = 1; store < 20_000; store += 37) {
    const online = onlineUnitPrice(store, base);
    assert.equal(online % 100, 0);
    assert.ok(online >= store * 1.1 - 1e-9, `store ${store} gave ${online}`);
  }
});

test('season adjustments per category and offers combine like the database', () => {
  const pricing: OnlinePricing = {
    ...base,
    season: { enabled: true, percent: 5, categories: { Fruits: -10 }, note: '' },
    offer: { enabled: true, percent: 7.5, label: '', categories: ['Fruits'], starts_at: null, ends_at: null },
  };
  assert.equal(onlineUnitPrice(1000, pricing, 'Vegetables'), 1200);
  assert.equal(onlineUnitPrice(1000, pricing, 'Fruits'), 1000);
  assert.equal(priceBeforeOffer(1000, pricing, 'Fruits'), 1100);
  assert.equal(priceBeforeOffer(1000, pricing, 'Vegetables'), null);
});

test('the store and the office never pay the markup', () => {
  assert.equal(channelPrice(1034, 'office', base), 1034);
  assert.equal(channelPrice(1034, 'online', base), 1200);
});

test('switches: markup off, rounding off, other rounding steps', () => {
  const off = { ...base, markup: { enabled: false, percent: 10 } };
  assert.equal(onlineUnitPrice(1000, off), 1000);
  assert.equal(onlineUnitPrice(1001, off), 1100);
  assert.equal(onlineUnitPrice(1034, { ...base, round: { enabled: false, to: 100 } }), 1137);
  assert.equal(onlineUnitPrice(1034, { ...base, round: { enabled: true, to: 50 } }), 1150);
  assert.equal(onlineUnitPrice(1034, { ...base, round: { enabled: true, to: 500 } }), 1500);
});

test('an offer only runs inside its dates', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const offer = (starts_at: string | null, ends_at: string | null): OnlinePricing => ({
    ...base, offer: { enabled: true, percent: 10, label: 'Season sale', categories: [], starts_at, ends_at },
  });
  assert.equal(onlineUnitPrice(1000, offer(null, '2026-12-31T00:00:00Z'), null, now), 1000);
  assert.equal(onlineUnitPrice(1000, offer('2026-12-25T00:00:00Z', null), null, now), 1100);
  assert.equal(onlineUnitPrice(1000, offer(null, '2026-12-20T00:00:00Z'), null, now), 1100);
  assert.equal(publicOffer(offer(null, null), now)?.label, 'Season sale');
  assert.equal(publicOffer(base, now), null);
});

test('stored settings are read safely and the admin form is validated', () => {
  assert.deepEqual(onlinePricingFrom(null).markup, { enabled: false, percent: 10 });
  assert.equal(onlinePricingFrom({ round: { to: 7 } }).round.to, 100);
  assert.ok(onlinePricingSchema.safeParse(base).success);
  assert.equal(onlinePricingSchema.safeParse({ ...base, markup: { enabled: true, percent: 10.25 } }).success, false);
  assert.equal(onlinePricingSchema.safeParse({ ...base, offer: { ...base.offer, percent: 95 } }).success, false);
});

test('farms see a first name and an area, never how to reach the door', () => {
  const order = { contact_name: 'Asha Juma', contact_phone: '+255700000000', recipient_name: 'Neema Ally', recipient_phone: '+255711111111', delivery_address: 'Plot 12, Mikocheni B, Dar es Salaam', dest_lat: -6.76, dest_lng: 39.24 };
  const hidden = orderDeliveryDetails(order, {}, {}, { mayViewBuyerContact: false, supplierScoped: true, deliveryAccess: false });
  assert.deepEqual(hidden, { customer_name: 'Neema', customer_phone: '', recipient: null, delivery_address: null, destination: null, area: 'Mikocheni B, Dar es Salaam' });
  const driver = orderDeliveryDetails(order, {}, {}, { mayViewBuyerContact: false, supplierScoped: true, deliveryAccess: true });
  assert.equal(driver.customer_phone, '+255711111111');
  assert.deepEqual(driver.destination, { lat: -6.76, lng: 39.24 });
  assert.equal(roughArea('House 4'), null);
});

test('a promo discount comes off the slip and the cash the driver collects', () => {
  const split = {
    slips: [{ id: 'a', code: 'A', customer_name: 'A', customer_phone: '1', delivery_area: 'X', delivery_address: null, delivery_window: 'morning', delivery_fee: 2000, items: [], subtotal: 5000, total: 7000 }],
    dispatch: [{ delivery_area: 'X', delivery_window: 'morning', quote_ids: ['a'], stops: 1, cash_to_collect: 7000 }],
  };
  const out = withDiscounts(split, new Map([['a', 500]]));
  assert.equal(out.slips[0].total, 6500);
  assert.equal(out.dispatch[0].cash_to_collect, 6500);
});

test('the migration checks online prices, promos and locations inside the database', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261231090000_online_pricing_promos_locations.sql', import.meta.url), 'utf8');
  for (const needle of ['online_unit_price', "v_item->>'price_channel' = 'online'", 'promo_evaluate', 'redeem_promo', 'place_cash_order_v2', 'save_shopper_pin', "coalesce(v_payment.discount, 0) <> v_payment.amount", 'eoffice_quotes add column if not exists discount']) {
    assert.ok(sql.includes(needle), needle);
  }
});
