import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DOOR_LOGIN, memberMatchesDoor, wrongDoorMessage } from '../src/lib/team-door';

test('farm accounts cannot use the employee door and staff cannot use the farmer door', () => {
  assert.equal(memberMatchesDoor({ supplierId: null }, 'admin'), true);
  assert.equal(memberMatchesDoor({ supplierId: null }, 'farm'), false);
  assert.equal(memberMatchesDoor({ supplierId: 'farm-1' }, 'farm'), true);
  assert.equal(memberMatchesDoor({ supplierId: 'farm-1' }, 'admin'), false);
  assert.equal(DOOR_LOGIN.farm, '/farmers/login');
  assert.equal(DOOR_LOGIN.admin, '/staff/login');
  assert.match(wrongDoorMessage('farm'), /Employee login/);
});
