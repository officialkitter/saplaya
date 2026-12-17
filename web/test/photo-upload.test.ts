import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fitWithin } from '../src/lib/photo-upload';

test('large phone photos are made smaller before upload, keeping their shape; small ones are never enlarged', () => {
  assert.deepEqual(fitWithin(4032, 3024), { width: 2000, height: 1500 });
  assert.deepEqual(fitWithin(3024, 4032), { width: 1500, height: 2000 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
});

test('the gallery button never forces the camera, so phones can pick from their photos', () => {
  const picker = readFileSync(new URL('../src/components/admin/PhotoPicker.tsx', import.meta.url), 'utf8');
  const inputs = picker.match(/<input[^>]*>/g) ?? [];
  assert.equal(inputs.length, 2);
  assert.equal(inputs.filter((input) => input.includes('capture=')).length, 1);
  for (const page of ['../src/app/admin/catalog/page.tsx', '../src/app/admin/products/page.tsx', '../src/app/admin/photos/page.tsx']) {
    assert.equal(readFileSync(new URL(page, import.meta.url), 'utf8').includes('capture='), false, page);
  }
});
