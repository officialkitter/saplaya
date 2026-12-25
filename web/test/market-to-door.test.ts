import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memberMatchesDoor, wrongDoorMessage, DOOR_LOGIN } from '../src/lib/team-door';
import { sellerLine } from '../src/lib/storefront-contract';
import { NAV_ICONS } from '../src/lib/nav-icon-paths';
import { marketRewritePath } from '../src/lib/market-routing';

test('the vendor door admits market vendors only', () => {
  assert.equal(memberMatchesDoor({ supplierId: 'v1', supplierChannel: 'market' }, 'vendor'), true);
  assert.equal(memberMatchesDoor({ supplierId: 'f1', supplierChannel: 'farm' }, 'vendor'), false);
  assert.equal(memberMatchesDoor({ supplierId: null, supplierChannel: null }, 'vendor'), false);
  assert.equal(memberMatchesDoor({ supplierId: 'v1', supplierChannel: 'market' }, 'farm'), false);
  // Sellers from before channels existed are farms.
  assert.equal(memberMatchesDoor({ supplierId: 'f1' }, 'farm'), true);
  assert.equal(DOOR_LOGIN.vendor, '/vendors/login');
  assert.match(wrongDoorMessage('vendor'), /Vendor portal/);
});

test('shoppers see who sells market goods, never farms', () => {
  assert.equal(sellerLine({ channel: 'market', name: 'Mama Neema', market: 'Kariakoo', stall: '14' }), 'Sold by Mama Neema, Kariakoo, Stall 14');
  assert.equal(sellerLine({ channel: 'market', name: 'Mama Neema', market: null, stall: null }), 'Sold by Mama Neema');
  assert.equal(sellerLine({ channel: 'farm', name: null, market: null, stall: null }), null);
  assert.equal(sellerLine(undefined), null);
});

test('every navigation icon draws something on the 24px grid', () => {
  for (const [name, shape] of Object.entries(NAV_ICONS)) {
    assert.ok(shape.paths.length + (shape.fills?.length ?? 0) + (shape.circles?.length ?? 0) > 0, `${name} is empty`);
    for (const d of [...shape.paths, ...(shape.fills ?? [])]) assert.match(d, /^[Mm]/, `${name} path must start with a move`);
  }
  assert.ok(NAV_ICONS.highlights.fills?.length, 'Highlights carries its star');
});

test('the vendor portal is served as-is on the market domain', () => {
  assert.equal(marketRewritePath('/vendors/login'), null);
});
