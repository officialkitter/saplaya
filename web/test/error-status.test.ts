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
