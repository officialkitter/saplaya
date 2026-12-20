import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePin, validPin } from '../src/geo.ts';

test('pins are read from pasted coordinates and map links', () => {
  assert.deepEqual(parsePin('-6.163012, 35.751604'), { lat: -6.163012, lng: 35.751604 });
  assert.deepEqual(parsePin('https://www.google.com/maps/@-6.1630,35.7516,17z'), { lat: -6.163, lng: 35.7516 });
  assert.deepEqual(parsePin('https://maps.google.com/?q=-6.8,39.28'), { lat: -6.8, lng: 39.28 });
  assert.deepEqual(parsePin('https://www.google.com/maps/place/X/data=!3d-6.1!4d35.7'), { lat: -6.1, lng: 35.7 });
  assert.deepEqual(parsePin('https://www.openstreetmap.org/?mlat=-6.2&mlon=35.8#map=17/-6.2/35.8'), { lat: -6.2, lng: 35.8 });
  assert.deepEqual(parsePin('geo:-6.5,36.1'), { lat: -6.5, lng: 36.1 });
});

test('nonsense, short links and the empty (0, 0) pin are refused', () => {
  assert.equal(parsePin('https://maps.app.goo.gl/abc123'), null);
  assert.equal(parsePin('near the big mango tree'), null);
  assert.equal(parsePin('120, 35'), null);
  assert.equal(validPin(0, 0), null);
  assert.equal(validPin('x', 1), null);
});
