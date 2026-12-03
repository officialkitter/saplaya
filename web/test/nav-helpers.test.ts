import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { badgeCount, initialsFor } from '../src/lib/display';
import { marketHref, MARKET_LABEL } from '../src/lib/market-brand';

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
  assert.equal(MARKET_LABEL.sw, 'Sokoni');
});
