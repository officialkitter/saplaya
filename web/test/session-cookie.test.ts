import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DEV_SESSION_COOKIE, SESSION_COOKIE, sessionCookieDomain, sessionCookieName } from '../src/lib/session-cookie';

test('the shared session cookie is scoped to .saplaya.org only on real hosts', () => {
  assert.equal(sessionCookieDomain('www.saplaya.org'), '.saplaya.org');
  assert.equal(sessionCookieDomain('app.saplaya.org:443'), '.saplaya.org');
  assert.equal(sessionCookieDomain('saplaya.org'), '.saplaya.org');
  assert.equal(sessionCookieDomain('APP.SAPLAYA.ORG, proxy.internal'), '.saplaya.org');
  assert.equal(sessionCookieDomain('localhost:3001'), undefined);
  assert.equal(sessionCookieDomain('saplaya-web.vercel.app'), undefined);
  assert.equal(sessionCookieDomain('evilsaplaya.org'), undefined);
  assert.equal(sessionCookieDomain(null), undefined);
});

test('secure requests use the __Secure- cookie name', () => {
  assert.equal(sessionCookieName(true), SESSION_COOKIE);
  assert.equal(sessionCookieName(false), DEV_SESSION_COOKIE);
  assert.ok(SESSION_COOKIE.startsWith('__Secure-'));
});
