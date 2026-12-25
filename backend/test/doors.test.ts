import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { doorRewrite, membershipsForDoor, wrongDoorMessage, type DoorRequest } from '../src/doors.js';

test('door prefixes map onto the existing /admin handlers and record the door', async () => {
  const app = express();
  app.use(doorRewrite);
  app.get('/admin/orders', (req: DoorRequest, res) => res.json({ door: req.door ?? null, query: req.query }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.deepEqual(await (await fetch(`${base}/api/admin/orders?status=pending`)).json(), { door: 'admin', query: { status: 'pending' } });
    assert.deepEqual(await (await fetch(`${base}/api/farm/orders`)).json(), { door: 'farm', query: {} });
    assert.deepEqual(await (await fetch(`${base}/admin/orders`)).json(), { door: null, query: {} }, 'legacy alias keeps working');
    assert.equal((await fetch(`${base}/api/administrator/orders`)).status, 404, 'only exact prefixes are rewritten');
  } finally {
    server.close();
  }
});

test('each door only sees its own kind of membership', () => {
  const memberships = [
    { id: 'staff', supplier_id: null },
    { id: 'farm', supplier_id: 'f1' },
  ];
  assert.deepEqual(membershipsForDoor(memberships, 'admin').map((m) => m.id), ['staff']);
  assert.deepEqual(membershipsForDoor(memberships, 'farm').map((m) => m.id), ['farm']);
  assert.deepEqual(membershipsForDoor(memberships, undefined).map((m) => m.id), ['staff', 'farm']);
  assert.deepEqual(membershipsForDoor([{ id: 'farm', supplier_id: 'f1' }], 'admin'), []);
  assert.match(wrongDoorMessage('admin'), /Farmer portal/);
  assert.match(wrongDoorMessage('farm'), /Employee login/);
});

test('vendor door only admits market sellers, farm door only farms', () => {
  const memberships = [
    { id: 'staff', supplier_id: null },
    { id: 'farm', supplier_id: 'f1' },
    { id: 'stall', supplier_id: 'v1' },
  ];
  const channelOf = (id: string) => (id === 'v1' ? 'market' as const : 'farm' as const);
  assert.deepEqual(membershipsForDoor(memberships, 'vendor', channelOf).map((m) => m.id), ['stall']);
  assert.deepEqual(membershipsForDoor(memberships, 'farm', channelOf).map((m) => m.id), ['farm']);
  assert.deepEqual(membershipsForDoor(memberships, 'admin', channelOf).map((m) => m.id), ['staff']);
  assert.match(wrongDoorMessage('vendor'), /Vendor portal/);
});

test('/api/vendor maps onto the admin handlers', () => {
  const req = { url: '/api/vendor/me' } as DoorRequest;
  doorRewrite(req, {} as never, () => {});
  assert.equal(req.door, 'vendor');
  assert.equal(req.url, '/admin/me');
});
