import { moduleForPath, canAccessModule, canAccessPath } from './permissions.js';

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`permissions.selftest: ${label} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// The launcher (/dashboard) and the Overview KPI page (/overview) are both
// gated on the always-on 'dashboard' module — neither should ever bounce a
// signed-in user who otherwise has no special permissions assigned.
assertEqual(moduleForPath('/dashboard'), 'dashboard', 'dashboard path maps to the dashboard module');
assertEqual(moduleForPath('/overview'), 'dashboard', 'overview path maps to the dashboard module');

const staffNoPerms = { role: 'Staff', permissions: [] };
assertEqual(canAccessModule(staffNoPerms, 'dashboard'), true, 'dashboard module is always accessible');
assertEqual(canAccessPath(staffNoPerms, '/dashboard'), true, 'a permission-less staff user can open the launcher');
assertEqual(canAccessPath(staffNoPerms, '/overview'), true, 'a permission-less staff user can open Overview');

// Fine-grained module gating still applies to whatever Overview shows.
assertEqual(canAccessModule(staffNoPerms, 'accounts'), false, 'accounts stays gated without the permission');
const staffWithAccounts = { role: 'Staff', permissions: ['accounts'] };
assertEqual(canAccessModule(staffWithAccounts, 'accounts'), true, 'accounts opens up once granted');

// The assistant costs money for every question, so staff get it only when an admin allows it.
assertEqual(canAccessModule(staffNoPerms, 'assistant'), false, 'the assistant is closed without the permission');
assertEqual(canAccessModule({ role: 'Staff', permissions: ['assistant'] }, 'assistant'), true, 'the assistant opens once granted');
assertEqual(canAccessModule({ role: 'Staff', permissions: ['all'] }, 'assistant'), false, 'access to every module does not include the assistant');

// Everyone has the Printing Lab; the board with everyone's tasks is for admins.
assertEqual(canAccessPath(staffNoPerms, '/lab/jobs'), true, 'staff can open the Printing Lab');
assertEqual(canAccessModule(staffWithAccounts, 'tasks'), false, 'staff do not get the board of all tasks');
assertEqual(canAccessModule({ role: 'Admin' }, 'tasks'), true, 'admins keep the board of all tasks');

// What things cost us is for admins, also when a login has every module.
assertEqual(canAccessPath({ role: 'Staff', permissions: ['all', 'calculator'] }, '/calculator/rates'), false, 'staff never open the cost rates');
assertEqual(canAccessPath({ role: 'Staff', permissions: ['calculator'] }, '/calculator'), true, 'the calculator itself stays open');
assertEqual(canAccessPath({ role: 'Admin' }, '/calculator/rates'), true, 'admins open the cost rates');

// What the company owns is for admins, as on the server.
assertEqual(canAccessPath({ role: 'Staff', permissions: ['all', 'purchases', 'accounts'] }, '/company/worth'), false, 'staff never open the company worth');
assertEqual(canAccessPath({ role: 'Staff', permissions: ['purchases'] }, '/purchases/assets'), false, 'staff never open the company assets');
assertEqual(canAccessPath({ role: 'Staff', permissions: ['purchases'] }, '/purchases'), true, 'purchases stay open');
assertEqual(canAccessPath({ role: 'Admin' }, '/company/worth'), true, 'admins open the company worth');

console.log('permissions.selftest passed');
