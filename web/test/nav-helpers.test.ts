import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { badgeCount, initialsFor } from '../src/lib/display';
import { marketHref, MARKET_LABEL, notificationHref } from '../src/lib/market-brand';

test('badge counts hide zero and cap at 9+', () => {
  assert.equal(badgeCount(0), '');
  assert.equal(badgeCount(-1), '');
  assert.equal(badgeCount(2), '2');
  assert.equal(badgeCount(9), '9');
  assert.equal(badgeCount(10), '9+');
  assert.equal(badgeCount(Number.NaN), '');
});

test('avatar initials use name first, then email or phone', () => {
  assert.equal(initialsFor({ full_name: 'Amina Juma Hassan' }), 'AH');
  assert.equal(initialsFor({ full_name: 'amina' }), 'A');
  assert.equal(initialsFor({ email: 'kj@example.com' }), 'KJ');
  assert.equal(initialsFor({ phone: '+255 700' }), '25');
  assert.equal(initialsFor(null), '?');
});

test('market links use the app origin when configured, else the /m prefix', () => {
  const previous = process.env.NEXT_PUBLIC_MARKET_ORIGIN;
  delete process.env.NEXT_PUBLIC_MARKET_ORIGIN;
  assert.equal(marketHref('/market', { q: 'tomato', category: '' }), '/m/market?q=tomato');
  assert.equal(marketHref('/'), '/m');
  process.env.NEXT_PUBLIC_MARKET_ORIGIN = 'https://app.saplaya.org/';
  assert.equal(marketHref('/orders'), 'https://app.saplaya.org/orders');
  assert.equal(marketHref('/'), 'https://app.saplaya.org');
  if (previous === undefined) delete process.env.NEXT_PUBLIC_MARKET_ORIGIN; else process.env.NEXT_PUBLIC_MARKET_ORIGIN = previous;
  assert.equal(MARKET_LABEL.en, 'Market');
  assert.equal('sw' in MARKET_LABEL, false);
});

import { authErrorMessage, toE164 } from '../src/lib/display';

test('phone numbers are combined into E.164', () => {
  assert.equal(toE164('+255', '0712 345 678'), '+255712345678');
  assert.equal(toE164('+255', '712345678'), '+255712345678');
  assert.equal(toE164('+255', '+254 700 000 000'), '+254700000000');
});

test('auth errors become friendly messages', () => {
  assert.match(authErrorMessage({ code: 'auth/invalid-verification-code' }), /code is not right/);
  assert.match(authErrorMessage({ code: 'auth/unknown' }), /continue as guest/);
  assert.equal(authErrorMessage(new Error('Plain message')), 'Plain message');
});

test('notification links open inside the Market and never leave the site', () => {
  const previous = process.env.NEXT_PUBLIC_MARKET_ORIGIN;
  delete process.env.NEXT_PUBLIC_MARKET_ORIGIN;
  assert.equal(notificationHref('/orders?tab=track&order=1'), '/m/orders?tab=track&order=1');
  assert.equal(notificationHref(null), '/m/notifications');
  assert.equal(notificationHref('//evil.example/x'), '/m/notifications');
  assert.equal(notificationHref('https://evil.example'), '/m/notifications');
  process.env.NEXT_PUBLIC_MARKET_ORIGIN = 'https://app.saplaya.org';
  assert.equal(notificationHref('/list?list=abc'), 'https://app.saplaya.org/list?list=abc');
  if (previous === undefined) delete process.env.NEXT_PUBLIC_MARKET_ORIGIN;
  else process.env.NEXT_PUBLIC_MARKET_ORIGIN = previous;
});
