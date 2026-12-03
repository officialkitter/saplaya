import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { marketRedirectPath, marketRewritePath } from '../src/lib/market-routing';

test('app host pages map onto the internal /m folder', () => {
  assert.equal(marketRewritePath('/'), '/m');
  assert.equal(marketRewritePath('/market'), '/m/market');
  assert.equal(marketRewritePath('/orders'), '/m/orders');
  assert.equal(marketRewritePath('/list/abc'), '/m/list/abc');
  assert.equal(marketRewritePath('/marketplace'), '/m/marketplace');
});

test('checkout, product pages, APIs, assets and team doors are shared, not rewritten', () => {
  for (const path of ['/checkout', '/checkout/pay', '/products/p1', '/api/session', '/_next/static/x.js', '/auth/callback', '/farmers/login', '/staff/login', '/admin', '/robots.txt', '/saplaya-icon.png', '/firebase-messaging-sw.js', '/__/auth/handler', '/m/market']) {
    assert.equal(marketRewritePath(path), null, path);
  }
  assert.equal(marketRewritePath('/checkouts'), '/m/checkouts', 'only whole segments are shared');
});

test('www /m paths redirect to the same page on the app host', () => {
  assert.equal(marketRedirectPath('/m'), '/');
  assert.equal(marketRedirectPath('/m/market'), '/market');
  assert.equal(marketRedirectPath('/market'), null);
  assert.equal(marketRedirectPath('/mango'), null);
});
