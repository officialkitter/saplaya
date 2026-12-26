import assert from 'node:assert/strict';
import test from 'node:test';
import { builtInOccasion, currentOccasion } from '../src/lib/occasions.ts';

test('Christmas season runs until the New Year begins', () => {
  assert.equal(builtInOccasion('2026-12-19')?.theme, 'christmas');
  assert.equal(builtInOccasion('2026-12-26')?.theme, 'christmas');
  assert.equal(builtInOccasion('2026-12-30')?.theme, 'christmas');
  assert.equal(builtInOccasion('2026-12-31')?.theme, 'new_year');
  assert.equal(builtInOccasion('2026-11-30'), null);
});

test('Boxing Day keeps the festive look with its own greeting', () => {
  const day = builtInOccasion('2026-12-26');
  assert.equal(day?.title, 'Happy Boxing Day from Saplaya');
  assert.equal(day?.theme, 'christmas');
  assert.equal(day?.id, 'boxing-day-2026');
  assert.equal(builtInOccasion('2026-12-27')?.title, 'Merry Christmas from all of us at Saplaya');
});

test('a holiday inside the season wins over the season', () => {
  assert.equal(builtInOccasion('2026-12-09')?.title, 'Happy Independence Day, Tanzania');
});

test('the New Year spans the year end and names the new year', () => {
  assert.equal(builtInOccasion('2026-12-31')?.title, 'A warm welcome to 2027');
  assert.equal(builtInOccasion('2027-01-02')?.title, 'A warm welcome to 2027');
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

test('every holiday greets warmly, and the line takes turns by day', () => {
  const first = builtInOccasion('2026-12-19');
  assert.equal(first?.title, 'Merry Christmas from all of us at Saplaya');
  assert.ok(first && first.message.length > 20);
  const lines = new Set(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((day) => builtInOccasion(day)?.message));
  assert.equal(lines.size, 4);
  for (const day of ['2027-01-01', '2027-01-12', '2027-04-07', '2027-04-26', '2027-05-01', '2027-07-07', '2027-08-08', '2027-10-14', '2027-12-09']) {
    assert.ok((builtInOccasion(day)?.message ?? '').length > 20, day);
  }
});

test('a day staff announce without a message still gets a warm line', () => {
  const eid = { id: 'e', title: 'Eid Mubarak', message: '', theme: 'eid', starts_on: '2027-03-09', ends_on: '2027-03-11' };
  assert.match(currentOccasion('2027-03-10', [eid])?.message ?? '', /Eid/);
  assert.equal(currentOccasion('2027-03-10', [{ ...eid, message: 'Our own words.' }])?.message, 'Our own words.');
});
