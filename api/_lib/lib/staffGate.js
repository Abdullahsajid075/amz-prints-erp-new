/**
 * Staff can only sign in while HR has them as an active employee with an email. Admins always can.
 * Nothing is changed on the login itself, so connecting it to its employee opens it again.
 */
const { supabase } = require('../db');
const { isAdminRole } = require('./helpers');
const { isEmail, hasLeft } = require('./staffMail');

/** The ids of the logins among `users` that are stopped by this rule. */
async function stoppedLogins(users) {
  const staff = users.filter((user) => !isAdminRole(user));
  const ids = [...new Set(staff.map((user) => String(user.employee_id || '').trim()).filter(Boolean))];
  let employees = [];
  if (ids.length) {
    const { data, error } = await supabase.from('employees').select('id,email,status').in('id', ids);
    // A failed read must not look like a stopped login.
    if (error) throw error;
    employees = data || [];
  }
  const usable = new Set(employees.filter((row) => isEmail(row.email) && !hasLeft(row)).map((row) => String(row.id)));
  return new Set(staff.filter((user) => !usable.has(String(user.employee_id || '').trim())).map((user) => String(user.id)));
}

module.exports = { stoppedLogins };
