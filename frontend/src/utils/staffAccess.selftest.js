import assert from 'node:assert/strict';
import { ACCESS, accessLists } from './staffAccess.js';

const { staff, unlinked, admins } = accessLists([
  { id: 'u1', role: 'Super Admin', status: 'Active' },
  { id: 'u2', role: 'Sales', status: 'Invited', employeeId: 'e1' },
  { id: 'u3', role: 'Sales', status: 'Active' },
  { id: 'u4', role: 'Sales', status: 'Inactive', employeeId: 'gone' },
], [
  { id: 'e2', name: 'Bilal', email: '', status: 'Active' },
  { id: 'e1', name: 'Asad', email: 'asad@example.com', status: 'Active' },
  { id: 'e3', name: 'Left', email: 'left@example.com', status: 'Inactive' },
]);
assert.deepEqual(staff.map((row) => [row.employee.id, row.login?.id, row.state, row.hasEmail]), [
  ['e1', 'u2', ACCESS.WAITING, true], ['e2', undefined, null, false],
]);
assert.deepEqual(unlinked.map((row) => [row.login.id, row.state]), [['u3', ACCESS.STOPPED], ['u4', ACCESS.OFF]]);
assert.deepEqual(admins.map((row) => row.login.id), ['u1']);
console.log('staffAccess ok');
