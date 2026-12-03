import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { cleanSocialUrl, socialLinks } from '../src/lib/social-links';

test('only configured https social links are shown, in a fixed order', () => {
  assert.equal(cleanSocialUrl(''), null);
  assert.equal(cleanSocialUrl('javascript:alert(1)'), null);
  assert.equal(cleanSocialUrl('http://instagram.com/saplaya'), null);
  assert.equal(cleanSocialUrl(' https://instagram.com/saplaya '), 'https://instagram.com/saplaya');
  const links = socialLinks({ x: 'https://x.com/saplaya', instagram: 'https://instagram.com/saplaya', facebook: '' });
  assert.deepEqual(links.map((link) => link.network), ['instagram', 'x']);
});
