import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { chunkValue, decodeCookieValue, encodeCookieValue, parseBasketMirror } from '../src/lib/shared-cookies';

test('cookie values round-trip through cookie-safe base64url', () => {
  const value = JSON.stringify({ token: 'a.b.c', name: 'Amína; "quoted", ok' });
  const encoded = encodeCookieValue(value);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.equal(decodeCookieValue(encoded), value);
});

test('large values are split into cookie-sized chunks', () => {
  const chunks = chunkValue('x'.repeat(7001));
  assert.deepEqual(chunks.map((chunk) => chunk.length), [3000, 3000, 1001]);
});

test('basket mirror parsing rejects bad data and clamps lines', () => {
  assert.equal(parseBasketMirror(null), null);
  assert.equal(parseBasketMirror('nope'), null);
  assert.equal(parseBasketMirror(JSON.stringify({ v: 2, at: 1, lines: [] })), null);
  const parsed = parseBasketMirror(JSON.stringify({ v: 1, at: 5, mode: 'wholesale', lines: [['p1', 2], ['p2', -1], ['p3', 'x'], [4, 1]] }));
  assert.deepEqual(parsed, { v: 1, at: 5, mode: 'wholesale', lines: [['p1', 2]] });
});
