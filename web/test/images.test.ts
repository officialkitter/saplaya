import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as images from '../src/lib/images';
import { prefersLowData } from '../src/lib/low-data';

test('products never fall back to a stock photo that could show a different product', () => {
  assert.equal('productPhotoUrl' in images, false);
});

test('missing images have a guaranteed white-background generated fallback', () => {
  const generated = images.generatedProductPhotoUrl('Mango', 800);
  assert.match(generated, /^data:image\/svg\+xml/);
  assert.match(decodeURIComponent(generated), /fill="#ffffff"/);
  assert.match(decodeURIComponent(generated), /Mango/);
});

test('photos get lighter when the browser saves data or the connection is slow', () => {
  assert.equal(prefersLowData(undefined), false);
  assert.equal(prefersLowData({ saveData: true }), true);
  assert.equal(prefersLowData({ effectiveType: '3g' }), true);
  assert.equal(prefersLowData({ effectiveType: '4g' }), false);
});
