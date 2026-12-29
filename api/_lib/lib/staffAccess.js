/**
 * Who may have a login. Admin logins are made by hand. Every other login belongs to one
 * employee in HR and uses the email saved there: the employee gets a request by email,
 * chooses a password on that page, and has the modules the admin ticked.
 *
 * The employee signs the agreement letter first (staffAgreement.js). An admin may choose the
 * access before that: the request then goes out by itself as soon as the letter is signed.
 *
 * A login whose request is not answered yet has the status "Invited" and no password.
 */
const { supabase } = require('../db');
const { isActiveUser, makeToken, sanitizeUser, clearSessionUserCache } = require('./auth');
const { hashStaffPassword } = require('./staffPassword');
const { issueToken, readToken, sealCode } = require('./signedToken');
const { isAdminRole, asArray } = require('./helpers');
const { sendMail, mailConfigured, mailErrorText } = require('./mailer');
const { ERP_URL, isEmail, hasLeft, letterEmail } = require('./staffMail');
const { agreementState, isSigned, sendAgreement } = require('./staffAgreement');
const { clearCache } = require('./memoCache');
const { id } = require('./util');

const INVITED = 'Invited';
const LINK_DAYS = 7;
const FORGOT_MINUTES = 60;
const FORGOT_WAIT = 2 * 60 * 1000;
const MIN_PASSWORD = 6;

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const plain = (value) => String(value ?? '').trim();
const key = (value) => plain(value).toLowerCase();
const isInvited = (user) => key(user.status) === key(INVITED);
/** Can sign in now, or can as soon as they answer the request. */
const isOn = (user) => isActiveUser(user) || isInvited(user);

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

const linkFor = (user, minutes) => `${ERP_URL}/invite#${issueToken('staff-link', {
  id: String(user.id), state: linkState(user), exp: Date.now() + minutes * 60 * 1000,
})}`;

function composeLinkEmail(user, companyName, forgot) {
  const invited = isInvited(user);
  const short = forgot && !invited;
  return letterEmail({
    name: user.name,
    companyName,
    title: invited ? 'You have been given access to the ERP' : 'Choose a new ERP password',
    message: invited
      ? `${companyName} has given you access to its ERP. Open the link below, choose a password, and your access is ready.`
      : short ? 'Someone asked for a new ERP password for you on the sign-in page. If it was you, open the link below and choose one. If not, ignore this email: your password stays the same.'
        : 'An admin sent you this link so that you can choose a new password for the ERP.',
    button: invited ? 'Accept and choose a password' : 'Choose a new password',
    link: linkFor(user, short ? FORGOT_MINUTES : LINK_DAYS * 24 * 60),
    after: `You sign in with this email address: ${user.email}. The link works once and for ${short ? `${FORGOT_MINUTES} minutes` : `${LINK_DAYS} days`}.${short ? '' : ' If you did not expect this email, you can ignore it.'}`,
  });
}

const needMail = () => {
  if (!mailConfigured()) fail('Email is not set up on the server, so the request cannot be sent. Nothing was changed.', 409);
};

/** The login is saved already, so a failed email is reported and can be sent again. */
async function sendLink(user, company, forgot = false) {
  try {
    await sendMail({ to: user.email, fromName: company.name, ...composeLinkEmail(user, company.name, forgot) });
    return { emailSent: true };
  } catch (error) {
    console.error('staff access email', error.code || '', error.message);
    return { emailSent: false, emailError: mailErrorText(error) };
  }
}

/** The next email this person needs: the agreement letter until it is signed, then the request. */
async function sendNextStep(user, employee, company) {
  if (!isInvited(user) || await isSigned(employee.id)) return sendLink(user, company);
  // Adding the employee sent the letter already, so it does not go twice.
  const { sentAt, email } = await agreementState(employee.id);
  if (sentAt && key(email) === key(employee.email)) return { waitsForAgreement: true };
  return { ...(await sendAgreement(employee, company)), waitsForAgreement: true };
}

/** Called when the letter is signed. False when no admin has prepared the access yet. */
async function requestAfterSigning(employee, company) {
  const { data, error } = await supabase.from('users').select('*').eq('employee_id', String(employee.id));
  if (error) throw error;
  const user = (data || []).find((row) => !isAdminRole(row) && isInvited(row));
  return user ? sendLink(user, company) : false;
}

/* ---------- what an admin does ---------- */

async function createLogin(body, company) {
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
  return { user: row, ...(await sendNextStep(row, employee, company)) };
}

async function changeLogin(uid, body, admin, company) {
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
  let invited = null;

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
      if (!before.password && !isInvited(before)) { needMail(); invited = employee; }
    }
    if (isOn(next)) updates.status = before.password ? 'Active' : INVITED;
    else if (updates.status !== undefined) updates.status = 'Inactive';
  }
  if (Object.keys(updates).length) await save(supabase.from('users').update(updates).eq('id', uid));
  const user = { ...before, ...updates };
  return { user, ...(invited ? await sendNextStep(user, invited, company) : {}) };
}

/** A login keeps the email HR has now. */
async function useCurrentEmail(user, employee) {
  const email = plain(employee.email);
  if (user.email === email) return;
  const updates = { email, ...(user.password ? {} : { username: email }) };
  await save(supabase.from('users').update(updates).eq('id', user.id));
  Object.assign(user, updates);
}

/** The request once more, or a link for a new password when they already have one. */
async function sendLinkAgain(uid, company) {
  const user = await findOne('users', uid);
  if (!user) fail('User not found', 404);
  if (isAdminRole(user)) fail('Change the password of an admin login here instead.', 409);
  if (!isOn(user)) fail('This login is off. Turn it on first.', 409);
  const employee = await employeeForLogin(user.employee_id, uid);
  needMail();
  await useCurrentEmail(user, employee);
  return { user, ...(await sendNextStep(user, employee, company)) };
}

/* ---------- what HR does ---------- */

/** Called before an employee is changed or removed: a login must keep a working employee and email. */
async function checkEmployeeChange(employeeId, method, body, by) {
  const { data, error } = await supabase.from('users').select('id,username,email,role,status,password,employee_id').eq('employee_id', employeeId);
  if (error) throw error;
  const login = (data || []).find(isOn);
  if (!login) return null;
  if (method === 'DELETE') {
    fail(`This employee still has the login "${login.username}". Deactivate that user first in HR, ERP access.`, 409);
  }
  if (isAdminRole(login)) {
    if (hasLeft(body)) fail(`This employee has the admin login "${login.username}". Turn that login off first in Settings, Users.`, 409);
    return null;
  }
  const email = plain(body.email);
  const employee = await findOne('employees', employeeId);
  // This also stops the login or lets it in again (staffGate.js), which is for admins to decide.
  if (employee && hasLeft(employee) !== hasLeft(body) && !isAdminRole(by)) {
    fail(`Only an admin can activate or deactivate ${employee.name}, because they have an ERP login.`, 403);
  }
  if (!isEmail(email)) {
    if (isEmail(employee?.email)) fail(`${employee.name} signs in with this email. Deactivate the user in HR, ERP access before you remove it.`, 409);
    return null;
  }
  if (key(email) === key(login.email)) return null;
  needFreeEmail(await otherLogins(login.id), email);
  // A login made by a request signs in with the email itself, so its username follows it.
  const follows = key(login.username) === key(login.email);
  return () => save(supabase.from('users').update({ email, ...(follows ? { username: email } : {}) }).eq('id', login.id));
}

/** Turns an employee on or off. The login is not changed: staffGate.js stops it while they are inactive. */
async function setEmployeeActive(employeeId, active, by) {
  if (!isAdminRole(by)) fail('Only an admin can activate or deactivate an employee.', 403);
  const employee = await findOne('employees', employeeId);
  if (!employee) fail('Not found', 404);
  const status = active ? 'Active' : 'Inactive';
  await checkEmployeeChange(String(employee.id), 'PUT', { email: employee.email, status }, by);
  await save(supabase.from('employees').update({ status }).eq('id', employee.id));
  return { ...employee, status };
}

/* ---------- what the employee does ---------- */

const lastForgot = new Map();

async function sendForgotLink(name, company) {
  const { data, error } = await supabase.from('users').select('*');
  if (error) throw error;
  const staff = data.filter((user) => !isAdminRole(user) && isOn(user));
  let user = staff.find((row) => [row.email, row.username].some((value) => key(value) === name));
  if (!user) {
    // An older login may still have another address than HR.
    const { data: employees, error: failed } = await supabase.from('employees').select('id,email');
    if (failed) throw failed;
    const ids = employees.filter((row) => key(row.email) === name).map((row) => String(row.id));
    user = staff.find((row) => ids.includes(plain(row.employee_id)));
  }
  if (!user || Date.now() - (lastForgot.get(user.id) || 0) < FORGOT_WAIT) return;
  const employee = await employeeForLogin(user.employee_id, user.id);
  if (isInvited(user) && !await isSigned(employee.id)) return;
  lastForgot.set(user.id, Date.now());
  await useCurrentEmail(user, employee);
  const { emailSent } = await sendLink(user, company, true);
  if (!emailSent) lastForgot.delete(user.id);
}

/** Answers the same for every address and does not wait, so nobody can find out who has a login. */
function forgotPassword(typed, company) {
  const name = key(typed);
  if (!name || name.length > 254) fail('Write the email you sign in with.');
  if (!mailConfigured()) fail('Email is not set up on the server. Ask your admin for help.', 409);
  sendForgotLink(name, company).catch((error) => console.error('forgot password', error.message));
  return { success: true };
}

async function openLink(token) {
  const payload = readToken('staff-link', token);
  const user = payload && await findOne('users', payload.id);
  const employee = user && await findOne('employees', user.employee_id);
  if (!user || isAdminRole(user) || !isOn(user) || payload.state !== linkState(user)
    || !employee || hasLeft(employee) || key(employee.email) !== key(user.email)) {
    fail('This link does not work any more. Use "Forgot password" on the sign-in page, or ask your admin for a new one.', 410);
  }
  if (isInvited(user) && !await isSigned(employee.id)) fail('Please sign your agreement letter first. The link is in the other email.', 409);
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
  if (!saved?.length) fail('This link does not work any more. Use "Forgot password" on the sign-in page, or ask your admin for a new one.', 410);
  const now = { ...user, ...updates };
  return { success: true, token: makeToken(now), user: sanitizeUser(now) };
}

module.exports = { requestAfterSigning, createLogin, changeLogin, sendLinkAgain, checkEmployeeChange, setEmployeeActive, forgotPassword, readLink, acceptLink };
