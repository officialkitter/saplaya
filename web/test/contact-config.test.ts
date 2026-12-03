import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CONTACT, CONTACT_TOPICS, telHref, whatsappHref } from '../src/lib/contact-config';

test('contact links only appear for real numbers', () => {
  assert.equal(whatsappHref(''), null);
  assert.equal(whatsappHref('+255 712 345 678'), 'https://wa.me/255712345678');
  assert.equal(telHref(''), null);
  assert.equal(telHref('+255 712-345-678'), 'tel:+255712345678');
  assert.equal(telHref('0712 345 678'), null);
});

test('contact config never ships template sample details', () => {
  const values = Object.values(CONTACT).join(' ');
  assert.doesNotMatch(values, /757 ?123456|saplaya\.co\.tz/);
  assert.deepEqual(CONTACT_TOPICS.map((topic) => topic.value), ['order', 'delivery', 'wholesale', 'farmer', 'account', 'other']);
});
