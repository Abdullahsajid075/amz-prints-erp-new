import { hasFullAccess } from './permissions.js';

export const ACCESS = { ON: 'on', WAITING: 'waiting', OFF: 'off' };

const plain = (value) => String(value ?? '').trim();

export function accessState(login) {
  const status = plain(login.status || 'Active').toLowerCase();
  if (status === 'invited') return ACCESS.WAITING;
  return ['active', 'enabled', '1', 'true'].includes(status) ? ACCESS.ON : ACCESS.OFF;
}

const hasEmail = (employee) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(plain(employee.email));
const hasLeft = (employee) => /inactive|resign|terminat|left/i.test(plain(employee.status));

/** Sorts logins into those of employees, those of admins, and old ones that belong to no usable employee. */
export function accessLists(users, employees, agreements = {}) {
  const rows = users.map((login) => ({ login, state: accessState(login), isAdmin: hasFullAccess(login) }));
  const byEmployee = new Map(rows.filter((row) => plain(row.login.employeeId)).map((row) => [plain(row.login.employeeId), row]));
  const staff = employees
    .map((employee) => ({ employee, agreement: agreements[employee.id] || {}, hasEmail: hasEmail(employee), ...(byEmployee.get(plain(employee.id)) || { login: null, state: null, isAdmin: false }) }))
    .filter((row) => row.login || !hasLeft(row.employee))
    .sort((a, b) => plain(a.employee.name).localeCompare(plain(b.employee.name)));
  const shown = new Set(staff.filter((row) => row.login).map((row) => row.login.id));
  return {
    staff,
    unlinked: rows.filter((row) => !row.isAdmin && !shown.has(row.login.id)),
    admins: rows.filter((row) => row.isAdmin),
  };
}
