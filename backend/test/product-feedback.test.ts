import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { containsLink, enquiryInput, publicAuthor, reviewInput, summarizeRatings } from '../src/product-feedback.js';
import { DEFAULT_PACKAGE_PERCENTAGES, packagePercentagesFrom, packageUnitPrice } from '../src/storefront.js';

test('rating summary averages valid stars and counts each level from 5 down to 1', () => {
  assert.deepEqual(summarizeRatings([5, 4, 4, 1, 9, 0, 3.5]), { average: 3.5, count: 4, breakdown: [1, 2, 0, 0, 1] });
  assert.deepEqual(summarizeRatings([]), { average: 0, count: 0, breakdown: [0, 0, 0, 0, 0] });
});

test('public author names never show a full surname', () => {
  assert.equal(publicAuthor('  Amina   Juma Mwinyi '), 'Amina M.');
  assert.equal(publicAuthor('Neema'), 'Neema');
  assert.equal(publicAuthor('   '), 'Customer');
});

test('links are rejected in reviews and questions', () => {
  assert.equal(containsLink('Visit https://spam.example'), true);
  assert.equal(containsLink('see www.cheap'), true);
  assert.equal(containsLink('buy at shop.com today'), true);
  assert.equal(containsLink('Very fresh tomatoes, 5 kg arrived on time.'), false);
});

test('review and question input is validated', () => {
  assert.equal(reviewInput.safeParse({ name: 'Ali', rating: 5, body: 'Fresh' }).success, true);
  assert.equal(reviewInput.safeParse({ name: 'Ali', rating: 6, body: 'Fresh' }).success, false);
  assert.equal(reviewInput.safeParse({ name: 'A', rating: 4, body: 'Fresh' }).success, false);
  assert.equal(enquiryInput.safeParse({ name: 'Ali', question: 'Sorted by size?' }).success, true);
  // The honeypot field must stay empty for a real person.
  assert.equal(enquiryInput.safeParse({ name: 'Ali', question: 'Sorted?', website: 'x' }).success, false);
});

test('packages: Essential is the base price, Classic and Premium add the staff percentage', () => {
  const pct = { classic: 5, premium: 12 };
  assert.equal(packageUnitPrice(2500, undefined, pct), 2500);
  assert.equal(packageUnitPrice(2500, 'essential', pct), 2500);
  assert.equal(packageUnitPrice(2500, 'classic', pct), 2625);
  assert.equal(packageUnitPrice(2500, 'premium', pct), 2800);
  // Half TZS rounds up, matching round() on numeric in Postgres.
  assert.equal(packageUnitPrice(1010, 'classic', pct), 1061);
  assert.equal(packageUnitPrice(1030, 'classic', pct), 1082);
});

test('package percentages fall back to defaults for missing or invalid settings', () => {
  assert.deepEqual(packagePercentagesFrom(null), DEFAULT_PACKAGE_PERCENTAGES);
  assert.deepEqual(packagePercentagesFrom({ classic: 8, premium: 20 }), { classic: 8, premium: 20 });
  assert.deepEqual(packagePercentagesFrom({ classic: -1, premium: 'x' }), DEFAULT_PACKAGE_PERCENTAGES);
  assert.deepEqual(packagePercentagesFrom({ classic: 7.5, premium: 1001 }), DEFAULT_PACKAGE_PERCENTAGES);
});
