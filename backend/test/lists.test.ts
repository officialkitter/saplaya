import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import express, { type NextFunction, type Response } from 'express';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createListsRouter, hashShareToken, listInput, presentList, type ListEvent } from '../src/lists.js';
import type { MeRequest } from '../src/me.js';

const user = (id: string, anonymous = false) => (req: MeRequest, _res: Response, next: NextFunction) => { req.userId = id; req.isAnonymous = anonymous; next(); };

async function serve(router: express.Router, run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = app.listen(0);
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.close(); }
}

test('list input is validated and capped', () => {
  assert.equal(listInput.safeParse({ name: 'Week', items: [] }).success, true);
  assert.equal(listInput.safeParse({ name: '', items: [] }).success, false);
  assert.equal(listInput.safeParse({ name: 'x', items: [{ product_id: null, name: 'Bread', qty: 0 }] }).success, false);
  assert.equal(listInput.safeParse({ name: 'x', items: Array.from({ length: 301 }, () => ({ product_id: null, name: 'a', qty: 1 })) }).success, false);
});

test('lists are presented in saved order with numeric quantities', () => {
  const list = presentList({
    id: 'l1', owner_id: 'o', name: 'Week', kind: 'list', updated_at: 't', share_role: 'editor',
    shopping_list_items: [
      { id: 'b', product_id: null, name: 'B', qty: '2' as unknown as number, unit: 'kg', note: '', checked: false, position: 1 },
      { id: 'a', product_id: null, name: 'A', qty: 1, unit: 'kg', note: '', checked: true, position: 0 },
    ],
  }, 'owner');
  assert.deepEqual(list.items.map((item) => [item.id, item.qty]), [['a', 1], ['b', 2]]);
  assert.equal(list.shared, true);
});

test('share tokens are stored only as hashes', () => {
  assert.equal(hashShareToken('abc').length, 64);
  assert.notEqual(hashShareToken('abc'), 'abc');
});

test('guests cannot save lists; viewers are refused; editors trigger shared-list notifications', async () => {
  const events: ListEvent[] = [];
  const listId = '7d3f8b8e-4a5f-4c71-9a59-3a2b9c0e1f11';
  let rpcError: string | null = null;
  const chain = (rows: Record<string, unknown>) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: rows.single ?? null, error: null }), then: (r: (v: unknown) => void) => r({ data: rows.many ?? [], error: null }) };
    return q;
  };
  const db = {
    rpc: async () => (rpcError ? { data: null, error: { message: rpcError } } : { data: listId, error: null }),
    from: (table: string) => table === 'shopping_lists' ? chain({ single: { owner_id: 'owner', name: 'Family' } }) : chain({ many: [{ customer_id: 'editor' }, { customer_id: 'aunt' }] }),
  } as unknown as SupabaseClient;
  const body = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Family', items: [{ product_id: null, name: 'Milk', qty: 2 }] }) };

  await serve(createListsRouter({ db, requireUser: user('guest', true) }), async (base) => {
    assert.equal((await fetch(`${base}/me/lists/${listId}`, body)).status, 403);
  });
  rpcError = 'not allowed';
  await serve(createListsRouter({ db, requireUser: user('viewer') }), async (base) => {
    assert.equal((await fetch(`${base}/me/lists/${listId}`, body)).status, 403);
  });
  rpcError = null;
  await serve(createListsRouter({ db, requireUser: user('editor'), onSharedListEdited: (event) => { events.push(event); } }), async (base) => {
    assert.equal((await fetch(`${base}/me/lists/${listId}`, body)).status, 200);
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events[0]?.recipients.sort(), ['aunt', 'owner']);
  assert.equal(events[0]?.listName, 'Family');
});
