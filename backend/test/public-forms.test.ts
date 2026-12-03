import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clientIp, contactInput, createPublicFormsRouter, createRateLimiter, hashIp } from '../src/public-forms.js';

test('the client IP is the entry our proxy appended', () => {
  const req = { headers: { 'x-forwarded-for': '1.1.1.1, 9.9.9.9' }, socket: { remoteAddress: '10.0.0.1' } };
  assert.equal(clientIp(req as never), '9.9.9.9');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '10.0.0.1' } } as never), '10.0.0.1');
  assert.notEqual(hashIp('9.9.9.9', 'a'), hashIp('9.9.9.9', 'b'));
});

test('the rate limiter caps each sender and the total, and resets after the window', () => {
  let now = 0;
  const limit = createRateLimiter({ windowMs: 1000, perKey: 2, global: 3, now: () => now });
  assert.equal(limit('a').allowed, true);
  assert.equal(limit('a').allowed, true);
  assert.equal(limit('a').allowed, false);
  assert.equal(limit('b').allowed, true);
  assert.equal(limit('c').allowed, false, 'global ceiling');
  now = 1000;
  assert.equal(limit('a').allowed, true);
});

test('contact input needs a way to reply and a real message', () => {
  const base = { name: 'Asha', topic: 'order', message: 'Where is my order today?' };
  assert.equal(contactInput.safeParse(base).success, false);
  assert.equal(contactInput.safeParse({ ...base, email: 'asha@example.com' }).success, true);
  assert.equal(contactInput.safeParse({ ...base, phone: '+255712345678' }).success, true);
  assert.equal(contactInput.safeParse({ ...base, phone: '0712345678' }).success, false);
  assert.equal(contactInput.safeParse({ ...base, email: 'a@b.co', message: 'short' }).success, false);
  assert.equal(contactInput.safeParse({ ...base, email: 'a@b.co', topic: 'spam' }).success, false);
});

async function withServer(db: SupabaseClient, run: (url: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use(createPublicFormsRouter({ db, limiter: createRateLimiter({ windowMs: 60_000, perKey: 2, global: 100 }) }));
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

test('POST /contact saves the message, ignores bots and rate-limits', async () => {
  const inserted: Record<string, unknown>[] = [];
  const db = { from: () => ({ insert: async (row: Record<string, unknown>) => { inserted.push(row); return { error: null }; } }) } as unknown as SupabaseClient;
  await withServer(db, async (url) => {
    const post = (body: unknown) => fetch(`${url}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const ok = await post({ name: 'Asha', email: 'asha@example.com', topic: 'delivery', message: 'Do you deliver to Area D?', source: 'app' });
    assert.equal(ok.status, 201);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].source, 'app');
    assert.equal(inserted[0].phone, null);
    assert.equal('website' in inserted[0], false);
    assert.equal(typeof inserted[0].ip_hash, 'string');

    const bot = await post({ name: 'Bot', email: 'b@b.co', topic: 'other', message: 'Buy cheap things now', website: 'http://spam' });
    assert.equal(bot.status, 201);
    assert.equal(inserted.length, 1, 'honeypot submissions are not stored');

    const limited = await post({ name: 'Asha', email: 'asha@example.com', topic: 'delivery', message: 'Another question here' });
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));
  });
});

test('POST /newsletter stores a lowercased email and never reveals duplicates', async () => {
  const rows: Record<string, unknown>[] = [];
  const db = {
    from: () => ({
      upsert: async (row: Record<string, unknown>, options: { onConflict: string }) => {
        assert.equal(options.onConflict, 'email');
        rows.push(row);
        return { error: null };
      },
    }),
  } as unknown as SupabaseClient;
  const app = express();
  app.use(express.json());
  app.use(createPublicFormsRouter({ db, newsletterLimit: createRateLimiter({ windowMs: 60_000, perKey: 3, global: 100 }) }));
  const server = app.listen(0);
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/newsletter`;
    const post = (body: unknown) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post({ email: ' Asha@Example.COM ', source: 'app' })).status, 201);
    assert.equal((await post({ email: 'asha@example.com' })).status, 201);
    assert.equal(rows[0].email, 'asha@example.com');
    assert.equal(rows[0].status, 'subscribed');
    assert.equal((await post({ email: 'not-an-email' })).status, 400);
    assert.equal((await post({ email: 'x@y.co' })).status, 429);
  } finally {
    server.close();
  }
});
