import assert from 'node:assert/strict';
import test from 'node:test';
import { bearingDeg, compassWord, directionsUrl, distanceM, distanceText } from '../src/lib/geo.ts';

test('distance and direction between two Dodoma points', () => {
  const a = { lat: -6.1630, lng: 35.7516 };
  const north = { lat: -6.1530, lng: 35.7516 };
  assert.ok(Math.abs(distanceM(a, north) - 1112) < 5);
  assert.equal(compassWord(bearingDeg(a, north)), 'north');
  assert.equal(compassWord(bearingDeg(a, { lat: -6.1630, lng: 35.7616 })), 'east');
  assert.equal(compassWord(bearingDeg(north, a)), 'south');
});

test('friendly distances and a directions link', () => {
  assert.equal(distanceText(42), '40 m');
  assert.equal(distanceText(2345), '2.3 km');
  assert.equal(distanceText(23450), '23 km');
  assert.match(directionsUrl({ lat: -6.1, lng: 35.7 }, 'two-wheeler'), /destination=-6.1,35.7&travelmode=two-wheeler/);
});
