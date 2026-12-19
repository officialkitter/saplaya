import assert from 'node:assert/strict';
import test from 'node:test';
import { builtInOccasion, currentOccasion } from '../src/lib/occasions.ts';

test('Christmas season runs through 26 December', () => {
  assert.equal(builtInOccasion('2026-12-19')?.theme, 'christmas');
  assert.equal(builtInOccasion('2026-12-26')?.theme, 'christmas');
  assert.equal(builtInOccasion('2026-12-27'), null);
  assert.equal(builtInOccasion('2026-11-30'), null);
});

test('a holiday inside the season wins over the season', () => {
  assert.equal(builtInOccasion('2026-12-09')?.title, 'Independence Day');
});

test('the New Year spans the year end and names the new year', () => {
  assert.equal(builtInOccasion('2026-12-31')?.title, 'Happy New Year 2027');
  assert.equal(builtInOccasion('2027-01-02')?.title, 'Happy New Year 2027');
  assert.equal(builtInOccasion('2027-01-02')?.starts_on, '2026-12-31');
});

test('Nane Nane week and an ordinary day', () => {
  assert.equal(builtInOccasion('2027-08-05')?.theme, 'national');
  assert.equal(builtInOccasion('2027-03-03'), null);
});

test('a day staff announced comes first, and bad data is ignored', () => {
  const eid = { id: 'x', title: 'Eid Mubarak', message: '', theme: 'eid', starts_on: '2027-03-09', ends_on: '2027-03-11' };
  assert.equal(currentOccasion('2027-03-10', [eid])?.title, 'Eid Mubarak');
  assert.equal(currentOccasion('2027-03-12', [eid]), null);
  assert.equal(currentOccasion('2026-12-19', [{ theme: 'nope' }, null])?.theme, 'christmas');
});
