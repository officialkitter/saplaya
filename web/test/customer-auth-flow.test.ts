import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CUSTOMER_CALLBACK_PATH, customerCallbackUrl, safeReturnUrl } from '../src/lib/customer-auth-flow';
import { marketRewritePath } from '../src/lib/market-routing';

test('Google sign-in always returns via www on Saplaya hosts and remembers the page', () => {
  const fromApp = new URL(customerCallbackUrl('https://app.saplaya.org/orders?tab=planned'));
  assert.equal(fromApp.origin, 'https://www.saplaya.org');
  assert.equal(fromApp.pathname, CUSTOMER_CALLBACK_PATH);
  assert.equal(fromApp.searchParams.get('next'), 'https://app.saplaya.org/orders?tab=planned');
  assert.equal(new URL(customerCallbackUrl('https://saplaya.org/checkout')).origin, 'https://www.saplaya.org');
  // Local and preview hosts keep their own origin.
  assert.equal(new URL(customerCallbackUrl('http://localhost:3000/checkout')).origin, 'http://localhost:3000');
});

test('the return address only ever points at Saplaya', () => {
  const www = 'https://www.saplaya.org';
  assert.equal(safeReturnUrl('https://www.saplaya.org/checkout?x=1', www), '/checkout?x=1');
  assert.equal(safeReturnUrl('https://app.saplaya.org/lists', www), 'https://app.saplaya.org/lists');
  assert.equal(safeReturnUrl('https://evil.example/steal', www), '/');
  assert.equal(safeReturnUrl('//evil.example/steal', www), '/');
  assert.equal(safeReturnUrl('javascript:alert(1)', www), '/');
  assert.equal(safeReturnUrl('http://app.saplaya.org/lists', www), '/');
  assert.equal(safeReturnUrl(`https://www.saplaya.org${CUSTOMER_CALLBACK_PATH}?code=x`, www), '/');
  assert.equal(safeReturnUrl(null, www), '/');
});

test('the sign-in return page is served as-is on app.saplaya.org', () => {
  assert.equal(marketRewritePath(CUSTOMER_CALLBACK_PATH), null);
});
