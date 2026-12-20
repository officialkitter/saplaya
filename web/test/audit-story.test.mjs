import assert from 'node:assert/strict';
import test from 'node:test';
import { channelOf, filterTrail, groupTrail, sentence } from '../src/eoffice/audit-story.ts';

const entry = (id, at, action, detail = {}, extra = {}) => ({ id, at, actor_name: 'Asha', action, entity: 'quote', entity_id: 'q1', detail, hash: 'x'.repeat(64), ...extra });

test('entries are grouped by Tanzania day, then by story', () => {
  const days = groupTrail([
    entry(1, '2026-12-19T20:30:00Z', 'online.placed', { code: 'ARU-1', order: 'AB12CD34', total: 12000, payment: 'cash_on_delivery' }),
    entry(2, '2026-12-19T22:10:00Z', 'quote.packed', { code: 'ARU-1' }), // 01:10 on the 20th in Tanzania
    entry(3, '2026-12-20T07:00:00Z', 'pos.sale', { total: 4000, items: 2, payment: 'cash' }, { entity_id: 's1' }),
    entry(4, '2026-12-20T07:05:00Z', 'pos.sale', { total: 1500, items: 1, payment: 'mobile_money' }, { entity_id: 's2' }),
    entry(5, '2026-12-20T08:00:00Z', 'activity.expense', { amount: 2000, note: 'Transport' }, { entity: 'activity', entity_id: 'a1' }),
  ], '2026-12-20');
  assert.deepEqual(days.map((day) => day.date), ['2026-12-20', '2026-12-19']);
  const today = days[0];
  assert.equal(today.label.startsWith('Today'), true);
  assert.deepEqual(today.stories.map((story) => story.kind), ['floor', 'sale', 'order']);
  assert.equal(today.stories[1].steps.length, 2, 'both sales sit in one point-of-sale story');
  assert.equal(today.sales, 5500);
  assert.equal(days[1].stories[0].title, 'ARU-1 · online AB12CD34');
});

test('sentences read like people talk, and channels and search filter the trail', () => {
  assert.equal(sentence({ action: 'online.status', detail: { from: 'accepted', to: 'packed' } }), 'Packed in the admin panel (was accepted)');
  assert.equal(sentence({ action: 'pos.sale', detail: { items: 1, total: 2500, payment: 'mobile_money' } }), 'Sold 1 item · TZS 2,500 · Mobile money');
  assert.equal(sentence({ action: 'price.set', detail: { changes: [{ item: 'Tomatoes' }, { item: 'Onions' }, { item: 'Rice' }, { item: 'Beans' }] } }), 'Prices entered: Tomatoes, Onions, Rice and 1 more');
  assert.equal(channelOf({ action: 'item.procured', detail: {} }), 'market');
  assert.equal(channelOf({ action: 'quote.cancelled', detail: { channel: 'office' } }), 'office');
  const all = [entry(1, '2026-12-20T07:00:00Z', 'pos.sale', { total: 1 }), entry(2, '2026-12-20T07:00:00Z', 'quote.delivered', { code: 'ARU-9' })];
  assert.equal(filterTrail(all, 'store', '').length, 1);
  assert.equal(filterTrail(all, 'all', 'aru-9').length, 1);
  assert.equal(filterTrail(all, 'all', 'asha delivered').length, 1);
});
