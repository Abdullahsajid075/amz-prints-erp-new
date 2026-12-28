/**
 * Who may have a login. Admin logins are made by hand. Every other login belongs to one
 * employee in HR and uses the email saved there: the employee gets a request by email,
 * chooses a password on that page, and has the modules the admin ticked.
 *
 * A login whose request is not answered yet has the status "Invited" and no password.
 */
const { supabase } = require('../db');
const { isActiveUser, makeToken, sanitizeUser, clearSessionUserCache } = require('./auth');
const { hashStaffPassword } = require('./staffPassword');
const { issueToken, readToken, sealCode } = require('./signedToken');
const { isAdminRole, asArray } = require('./helpers');
const { sendMail, mailConfigured, mailErrorText } = require('./mailer');
const { clearCache } = require('./memoCache');
const { id } = require('./util');

const INVITED = 'Invited';
const LINK_DAYS = 7;
const MIN_PASSWORD = 6;
const ERP_URL = String(process.env.ERP_URL || 'https://erp.amzprints.com').replace(/\/+$/, '');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const plain = (value) => String(value ?? '').trim();
const key = (value) => plain(value).toLowerCase();
const isEmail = (value) => /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/.test(plain(value));
const isInvited = (user) => key(user.status) === key(INVITED);
/** Can sign in now, or can as soon as they answer the request. */
const isOn = (user) => isActiveUser(user) || isInvited(user);
const hasLeft = (employee) => /inactive|resign|terminat|left/i.test(plain(employee.status));

async function findOne(table, rowId) {
  if (!plain(rowId)) return null;
  const { data, error } = await supabase.from(table).select('*').eq('id', plain(rowId)).maybeSingle();
  if (error) throw error;
  return data;
}

async function save(query) {
  const { data, error } = await query;
  clearSessionUserCache();
  clearCache('lab:people');
  if (error?.code === '23505') fail('This username is already used.', 409);
  if (error) throw error;
  return data;
}

async function otherLogins(userId) {
  const { data, error } = await supabase.from('users').select('id,username,email,employee_id');
  if (error) throw error;
  return data.filter((user) => String(user.id) !== String(userId));
}

function needFreeEmail(others, email) {
  const same = others.find((user) => [user.email, user.username].some((value) => key(value) === key(email)));
  if (same) fail(`The email ${plain(email)} is already used by the login "${same.username}".`, 409);
}

/** The employee a login is for. Refuses when HR does not have what a login needs. */
async function employeeForLogin(employeeId, userId = '') {
  const employee = await findOne('employees', employeeId);
  if (!employee) fail('Access can only be given to an employee. Add the person in HR first.');
  if (hasLeft(employee)) fail(`${employee.name} is not an active employee in HR.`, 409);
  if (!isEmail(employee.email)) fail(`HR has no email for ${employee.name}. Add the email in HR first, then give access.`, 409);
  const others = await otherLogins(userId);
  if (others.some((user) => plain(user.employee_id) === String(employee.id))) fail(`${employee.name} already has a login.`, 409);
  needFreeEmail(others, employee.email);
  return employee;
}

/* ---------- the request by email ---------- */

// Changes with the password and the email, so a link works once and only for the address it went to.
const linkState = (user) => sealCode('staff-link', `${user.id}|${key(user.email)}|${user.password || ''}`, 24);

const linkFor = (user) => `${ERP_URL}/invite#${issueToken('staff-link', {
  id: String(user.id), state: linkState(user), exp: Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000,
})}`;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function composeLinkEmail(user, companyName) {
  const invited = isInvited(user);
  const link = linkFor(user);
  const title = invited ? 'You have been given access to the ERP' : 'Choose a new ERP password';
  const button = invited ? 'Accept and choose a password' : 'Choose a new password';
  const message = invited
    ? `${companyName} has given you access to its ERP. Open the link below, choose a password, and your access is ready.`
    : 'An admin sent you this link so that you can choose a new password for the ERP.';
  const after = `You sign in with this email address: ${user.email}. The link works once and for ${LINK_DAYS} days. If you did not expect this email, you can ignore it.`;
  return {
    subject: `${title} | ${companyName}`.replace(/\s+/g, ' '),
    text: [`Dear ${user.name},`, '', message, '', `${button}: ${link}`, '', after, '', companyName].join('\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f6f3f0;font-family:Arial,Helvetica,sans-serif;color:#24211e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#c84208;color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold">${escapeHtml(companyName)}</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(title)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Dear ${escapeHtml(user.name)},</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6">${escapeHtml(message)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#c84208;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:8px">${escapeHtml(button)}</a></p>
<p style="margin:0;font-size:13px;line-height:1.6;color:#6b635c">${escapeHtml(after)}</p>
</td></tr></table></td></tr></table></body></html>`,
  };
}

const needMail = () => {
  if (!mailConfigured()) fail('Email is not set up on the server, so the request cannot be sent. Nothing was changed.', 409);
};

/** The login is saved already, so a failed email is reported and can be sent again. */
async function sendLink(user, companyName) {
  try {
    await sendMail({ to: user.email, fromName: companyName, ...composeLinkEmail(user, companyName) });
    return { emailSent: true };
  } catch (error) {
    console.error('staff access email', error.code || '', error.message);
    return { emailSent: false, emailError: mailErrorText(error) };
  }
}

/* ---------- what an admin does ---------- */

async function createLogin(body, companyName) {
  const role = plain(body.role) || 'Sales';
  if (isAdminRole({ role })) {
    const username = plain(body.username || body.email);
    const password = plain(body.password);
    if (!username) fail('Username is required.');
    if (password.length < MIN_PASSWORD) fail(`The password must have at least ${MIN_PASSWORD} characters.`);
    const row = {
      id: id('user'), username, password: await hashStaffPassword(password), name: plain(body.name) || username, role,
      status: isActiveUser({ status: body.status }) ? 'Active' : 'Inactive', permissions: [], email: plain(body.email) || username, employee_id: '',
    };
    await save(supabase.from('users').insert(row));
    return { user: row };
  }
  const employee = await employeeForLogin(body.employeeId);
  needMail();
  const email = plain(employee.email);
  const row = {
    id: id('user'), username: email, password: '', name: plain(employee.name), role,
    status: INVITED, permissions: asArray(body.permissions), email, employee_id: String(employee.id),
  };
  await save(supabase.from('users').insert(row));
  return { user: row, ...(await sendLink(row, companyName)) };
}

async function changeLogin(uid, body, admin, companyName) {
  const before = await findOne('users', uid);
  if (!before) fail('User not found', 404);
  const updates = {
    username: body.username, name: body.name, role: body.role, status: body.status, permissions: body.permissions,
    employee_id: body.employeeId,
  };
  Object.keys(updates).forEach((name) => updates[name] === undefined && delete updates[name]);
  const next = { ...before, ...updates };
  if (String(uid) === String(admin.id) && (!isAdminRole(next) || !isActiveUser(next))) {
    fail('You cannot remove your own administrator access.', 409);
  }
  const password = plain(body.password);
  let invite = false;

  if (isAdminRole(next)) {
    if (!isAdminRole(before) && isInvited(before)) fail('This person has not answered the request yet.', 409);
    if (password) {
      if (password.length < MIN_PASSWORD) fail(`The password must have at least ${MIN_PASSWORD} characters.`);
      updates.password = await hashStaffPassword(password);
    }
  } else {
    if (password) fail('Staff choose their own password. Send them the link by email.');
    const had = asArray(before.permissions).map(key);
    const gives = isOn(next) && (!isOn(before) || key(next.role) !== key(before.role)
      || plain(next.employee_id) !== plain(before.employee_id)
      || asArray(next.permissions).some((name) => !had.includes(key(name))));
    // Taking access away always works, also for an old login that has no employee.
    if (gives) {
      const employee = await employeeForLogin(next.employee_id, uid);
      updates.email = plain(employee.email);
      if (!before.password) updates.username = updates.email;
      if (!before.password && !isInvited(before)) { needMail(); invite = true; }
    }
    if (isOn(next)) updates.status = before.password ? 'Active' : INVITED;
    else if (updates.status !== undefined) updates.status = 'Inactive';
  }
  if (Object.keys(updates).length) await save(supabase.from('users').update(updates).eq('id', uid));
  const user = { ...before, ...updates };
  return { user, ...(invite ? await sendLink(user, companyName) : {}) };
}

/** The request once more, or a link for a new password when they already have one. */
async function sendLinkAgain(uid, companyName) {
  const user = await findOne('users', uid);
  if (!user) fail('User not found', 404);
  if (isAdminRole(user)) fail('Change the password of an admin login here instead.', 409);
  if (!isOn(user)) fail('This login is off. Turn it on first.', 409);
  const employee = await employeeForLogin(user.employee_id, uid);
  needMail();
  const email = plain(employee.email);
  if (user.email !== email) {
    const updates = { email, ...(user.password ? {} : { username: email }) };
    await save(supabase.from('users').update(updates).eq('id', uid));
    Object.assign(user, updates);
  }
  return { user, ...(await sendLink(user, companyName)) };
}

/* ---------- what HR does ---------- */

/** Called before an employee is changed or removed: a login must keep a working employee and email. */
async function checkEmployeeChange(employeeId, method, body) {
  const { data, error } = await supabase.from('users').select('id,username,email,role,status,password,employee_id').eq('employee_id', employeeId);
  if (error) throw error;
  const login = (data || []).find(isOn);
  if (!login) return null;
  if (method === 'DELETE' || hasLeft(body)) {
    fail(`This employee still has the login "${login.username}". Turn that login off first in Settings, Users.`, 409);
  }
  if (isAdminRole(login)) return null;
  const email = plain(body.email);
  const employee = await findOne('employees', employeeId);
  if (!isEmail(email)) {
    if (isEmail(employee?.email)) fail(`${employee.name} signs in with this email. Turn the login off in Settings, Users before you remove it.`, 409);
    return null;
  }
  if (key(email) === key(login.email)) return null;
  needFreeEmail(await otherLogins(login.id), email);
  // A login made by a request signs in with the email itself, so its username follows it.
  const follows = key(login.username) === key(login.email);
  return () => save(supabase.from('users').update({ email, ...(follows ? { username: email } : {}) }).eq('id', login.id));
}

/* ---------- what the employee does ---------- */

async function openLink(token) {
  const payload = readToken('staff-link', token);
  const user = payload && await findOne('users', payload.id);
  const employee = user && await findOne('employees', user.employee_id);
  if (!user || isAdminRole(user) || !isOn(user) || payload.state !== linkState(user)
    || !employee || hasLeft(employee) || key(employee.email) !== key(user.email)) {
    fail('This link does not work any more. Ask your admin to send a new one.', 410);
  }
  return user;
}

async function readLink(token) {
  const user = await openLink(token);
  return { name: user.name, email: user.email, isNew: isInvited(user) };
}

async function acceptLink(token, typed) {
  const user = await openLink(token);
  const password = plain(typed);
  if (password.length < MIN_PASSWORD) fail(`The password must have at least ${MIN_PASSWORD} characters.`);
  if (password.length > 256) fail('This password is too long.');
  const updates = { password: await hashStaffPassword(password), ...(isInvited(user) ? { status: 'Active' } : {}) };
  // Only while nothing changed since the link was checked, so the link cannot be used twice.
  const saved = await save(supabase.from('users').update(updates)
    .eq('id', user.id).eq('password', user.password || '').select('id'));
  if (!saved?.length) fail('This link does not work any more. Ask your admin to send a new one.', 410);
  const now = { ...user, ...updates };
  return { success: true, token: makeToken(now), user: sanitizeUser(now) };
}

module.exports = { createLogin, changeLogin, sendLinkAgain, checkEmployeeChange, readLink, acceptLink };
