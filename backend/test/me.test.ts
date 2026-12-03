import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import express, { type NextFunction, type Response } from 'express';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createMeRouter, needsRegistration, secretMatches, type MeRequest, type WebSessionAuth } from '../src/me.js';

type Calls = { rpc: unknown[]; upserts: unknown[] };

function fakeDb(options: { profile?: unknown; guestUser?: { id: string; is_anonymous: boolean } | null; rpcError?: string }, calls: Calls) {
  const query = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      update: () => chain,
      insert: async () => ({ error: null }),
      upsert: async (row: unknown) => { calls.upserts.push({ table, row }); return { error: null }; },
      maybeSingle: async () => ({ data: table === 'customer_profiles' ? options.profile ?? null : null, error: null }),
      then: (resolve: (value: { error: null }) => void) => resolve({ error: null }),
    };
    return chain;
  };
  return {
    from: query,
    auth: { getUser: async () => (options.guestUser ? { data: { user: options.guestUser }, error: null } : { data: { user: null }, error: new Error('bad') }) },
    rpc: async (name: string, args: unknown) => {
      calls.rpc.push({ name, args });
      return options.rpcError ? { data: null, error: { message: options.rpcError } } : { data: { orders: 2 }, error: null };
    },
  } as unknown as SupabaseClient;
}

const fakeUser = (userId: string | null, anonymous = false) => (req: MeRequest, res: Response, next: NextFunction) => {
  if (!userId) return res.status(401).json({ error: 'Missing token' });
  req.userId = userId;
  req.isAnonymous = anonymous;
  return next();
};

const fakeAuth: WebSessionAuth = {
  verifyIdToken: async (token) => {
    if (token.startsWith('old')) return { uid: 'u1', auth_time: Date.now() / 1000 - 3600, role: 'authenticated' };
    if (token.startsWith('noclaim')) return { uid: 'u1', auth_time: Date.now() / 1000 };
    return { uid: 'u1', auth_time: Date.now() / 1000, role: 'authenticated' };
  },
  createSessionCookie: async () => 'session-cookie-value',
  verifySessionCookie: async (cookie) => {
    if (cookie !== 'session-cookie-value-long-enough') throw new Error('bad');
    return { uid: 'u1' };
  },
  createCustomToken: async (uid) => `custom-${uid}`,
  revokeRefreshTokens: async () => {},
};

async function serve(router: express.Router, run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('registration is required until a name and phone exist', () => {
  assert.equal(needsRegistration(null), true);
  assert.equal(needsRegistration({ full_name: 'A', phone: '+255700000000', avatar_url: null }), true);
  assert.equal(needsRegistration({ full_name: 'Amina', phone: '', avatar_url: null }), true);
  assert.equal(needsRegistration({ full_name: 'Amina', phone: '+255700000000', avatar_url: null }), false);
});

test('shared secret comparison rejects missing or different values', () => {
  assert.equal(secretMatches(undefined, 'x'), false);
  assert.equal(secretMatches('abc', undefined), false);
  assert.equal(secretMatches('abc', 'abd'), false);
  assert.equal(secretMatches('abc', 'abcd'), false);
  assert.equal(secretMatches('abc', 'abc'), true);
});

test('profile: guests are refused, new accounts are told to register, valid input is saved', async () => {
  const calls: Calls = { rpc: [], upserts: [] };
  await serve(createMeRouter({ db: fakeDb({}, calls), requireUser: fakeUser('anon', true), firebaseAuth: () => fakeAuth, webSessionSecret: 's' }), async (base) => {
    assert.equal((await fetch(`${base}/me/profile`)).status, 403);
  });
  await serve(createMeRouter({ db: fakeDb({}, calls), requireUser: fakeUser('c1'), firebaseAuth: () => fakeAuth, webSessionSecret: 's' }), async (base) => {
    const profile = await (await fetch(`${base}/me/profile`)).json();
    assert.equal(profile.needs_registration, true);
    const bad = await fetch(`${base}/me/profile`, { ...json({ full_name: 'Amina', phone: '0700' }), method: 'PUT' });
    assert.equal(bad.status, 400);
    const ok = await fetch(`${base}/me/profile`, { ...json({ full_name: 'Amina Juma', phone: '+255700000000' }), method: 'PUT' });
    assert.equal(ok.status, 200);
    assert.deepEqual((calls.upserts[0] as { row: { customer_id: string } }).row.customer_id, 'c1');
  });
});

test('guest merge only accepts anonymous guest tokens and calls the merge function', async () => {
  const calls: Calls = { rpc: [], upserts: [] };
  const token = 'g'.repeat(40);
  await serve(createMeRouter({ db: fakeDb({ guestUser: { id: 'guest', is_anonymous: false } }, calls), requireUser: fakeUser('c1'), firebaseAuth: () => fakeAuth, webSessionSecret: 's' }), async (base) => {
    assert.equal((await fetch(`${base}/me/merge-guest`, json({ guest_token: token }))).status, 400);
  });
  await serve(createMeRouter({ db: fakeDb({ guestUser: { id: 'guest', is_anonymous: true } }, calls), requireUser: fakeUser('c1'), firebaseAuth: () => fakeAuth, webSessionSecret: 's' }), async (base) => {
    const response = await fetch(`${base}/me/merge-guest`, json({ guest_token: token }));
    assert.equal(response.status, 200);
    assert.deepEqual(calls.rpc[0], { name: 'merge_guest_customer', args: { p_guest: 'guest', p_customer: 'c1' } });
  });
  await serve(createMeRouter({ db: fakeDb({ guestUser: { id: 'guest', is_anonymous: true }, rpcError: 'already merged into another account' }, calls), requireUser: fakeUser('c1'), firebaseAuth: () => fakeAuth, webSessionSecret: 's' }), async (base) => {
    assert.equal((await fetch(`${base}/me/merge-guest`, json({ guest_token: token }))).status, 409);
  });
});

test('web session endpoints require the server secret, a fresh sign-in and the account claim', async () => {
  const calls: Calls = { rpc: [], upserts: [] };
  const router = createMeRouter({ db: fakeDb({}, calls), requireUser: fakeUser(null), firebaseAuth: () => fakeAuth, webSessionSecret: 'top-secret' });
  await serve(router, async (base) => {
    const idToken = 'fresh-token-value-long-enough';
    assert.equal((await fetch(`${base}/auth/web-session`, json({ id_token: idToken }))).status, 403);
    assert.equal((await fetch(`${base}/auth/web-session`, json({ id_token: idToken }, { 'x-saplaya-web-secret': 'wrong' }))).status, 403);
    const secret = { 'x-saplaya-web-secret': 'top-secret' };
    assert.equal((await fetch(`${base}/auth/web-session`, json({ id_token: 'old-token-value-long-enough' }, secret))).status, 401);
    assert.equal((await fetch(`${base}/auth/web-session`, json({ id_token: 'noclaim-token-value-long' }, secret))).status, 401);
    const created = await (await fetch(`${base}/auth/web-session`, json({ id_token: idToken }, secret))).json();
    assert.equal(created.session_cookie, 'session-cookie-value');
    const handoff = await fetch(`${base}/auth/web-session/handoff`, json({ session_cookie: 'session-cookie-value-long-enough' }, secret));
    assert.deepEqual(await handoff.json(), { custom_token: 'custom-u1' });
    assert.equal((await fetch(`${base}/auth/web-session/handoff`, json({ session_cookie: 'tampered-cookie-value-xx' }, secret))).status, 401);
  });
});
