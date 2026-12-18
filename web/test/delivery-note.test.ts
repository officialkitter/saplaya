import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildDeliveryNote, DELIVERY_NOTE_MAX } from '../src/lib/delivery-note';
import { emergencyDeliveryDays } from '../src/lib/delivery-time';

test('the rider note joins tapped notes and the shopper text, within the limit', () => {
  assert.equal(buildDeliveryNote([], '  '), '');
  assert.equal(buildDeliveryNote(['Call me when you arrive'], ' Blue   gate '), 'Call me when you arrive. Blue gate');
  assert.equal(buildDeliveryNote([], 'x'.repeat(400)).length, DELIVERY_NOTE_MAX);
});

test('emergency times cover the whole day, from an hour ahead', () => {
  const now = new Date('2026-12-18T19:10:00Z'); // 22:10 in Dar es Salaam
  const [today, tomorrow] = emergencyDeliveryDays(now);
  assert.equal(today.label, 'Today');
  assert.deepEqual(today.slots.map((slot) => slot.label), ['23:30']);
  assert.equal(tomorrow.slots[0].label, '00:00');
  assert.equal(tomorrow.slots.length, 48);
});
