import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { errorPageStatus } from '../src/lib/error-status';

test('error pages map to their HTTP status; other pages are untouched', () => {
  assert.equal(errorPageStatus('/401'), 401);
  assert.equal(errorPageStatus('/403/'), 403);
  assert.equal(errorPageStatus('/server-error'), 500);
  assert.equal(errorPageStatus('/'), null);
  assert.equal(errorPageStatus('/checkout'), null);
  assert.equal(errorPageStatus('/4010'), null);
});

test('every status page answers with its own code', () => {
  for (const code of [400, 402, 408, 429, 500, 502, 503, 504]) assert.equal(errorPageStatus(`/${code}`), code);
});
