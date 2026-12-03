import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { safeHttpErrorMessage, serverErrorMessage, UserFacingError, userFacingMessage } from '../src/lib/user-facing-error';

test('only explicitly trusted user-facing errors are displayed', () => {
  const fallback = 'We could not complete your request. Please try again.';
  assert.equal(userFacingMessage(new Error('relation private.customer_data does not exist'), fallback), fallback);
  assert.equal(userFacingMessage(new Error('<script>window.location = "/admin"</script>'), fallback), fallback);
  assert.equal(userFacingMessage(new UserFacingError('Check the email address and try again.'), fallback), 'Check the email address and try again.');
});

test('server error status messages stay generic and actionable', () => {
  assert.equal(safeHttpErrorMessage(401), 'Please sign in again to continue.');
  assert.equal(safeHttpErrorMessage(403), 'You do not have permission to complete this action.');
  assert.equal(safeHttpErrorMessage(500), 'We could not complete your request. Please try again.');
});

test('storefront API sentences are shown; anything else falls back to the status message', () => {
  assert.equal(serverErrorMessage({ error: 'No farm currently has enough stock for Avocado.' }, 409), 'No farm currently has enough stock for Avocado.');
  assert.equal(serverErrorMessage({ error: { fieldErrors: { phone: ['Invalid'] } } }, 400), 'Please check the information and try again.');
  assert.equal(serverErrorMessage({ error: '<html>Bad gateway</html>' }, 502), 'We could not complete your request. Please try again.');
  assert.equal(serverErrorMessage({ error: 'TypeError: x is undefined at /app/dist/index.js:12' }, 500), 'We could not complete your request. Please try again.');
  assert.equal(serverErrorMessage(null, 503), 'We could not complete your request. Please try again.');
});
