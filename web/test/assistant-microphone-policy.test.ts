import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';

test('storefront hosts allow same-origin microphone access while retaining other restrictions', () => {
  for (const host of ['www.saplaya.org', 'app.saplaya.org']) {
    const response = middleware(new NextRequest(`https://${host}/`));
    assert.equal(
      response.headers.get('Permissions-Policy'),
      'camera=(), microphone=(self), geolocation=(self), payment=(self)',
    );
  }
});
