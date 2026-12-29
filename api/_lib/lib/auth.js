const { supabase } = require('../db');
const { cachedRead, clearCache } = require('./memoCache');
const { startTry } = require('./loginGuard');
const { issueToken, readToken } = require('./signedToken');
const staffGate = require('./staffGate');
const { checkStaffPassword, hashStaffPassword, isHashed } = require('./staffPassword');

function normalizePermissions(raw) {
  if (Array.isArray(raw)) {
    return raw.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean);
      }
    } catch {
      return raw.split(/[,|]/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    }
  }
  return [];
}

function sanitizeUser(user) {
  if (!user) return null;
  const username = String(user.username || user.email || user.id || '').trim();
  return {
    id: String(user.id || username || ''),
    username,
    name: String(user.name || '').trim(),
    email: String(user.email || username || '').trim(),
    role: String(user.role || 'Admin').trim(),
    permissions: normalizePermissions(user.permissions),
  };
}

function isActiveUser(user) {
  const status = String(user.status || 'active').trim().toLowerCase();
  return !status || ['active', 'enabled', '1', 'true'].includes(status);
}

function makeToken(user) {
  return issueToken('staff', {
    id: String(user.id || user.username || user.email),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
}

async function loadSessionUsers() {
  const columns = 'id,username,email,name,role,status,permissions';
  let { data, error } = await supabase.from('users').select(`${columns},employee_id`);
  // A database without this column must still let the admins in.
  if (error?.code === '42703') ({ data, error } = await supabase.from('users').select(columns));
  if (error) throw error;
  const stopped = await staffGate.stoppedLogins(data || []);
  return (data || []).filter((user) => !stopped.has(String(user.id)));
}

function clearSessionUserCache() {
  clearCache('auth:session-users');
}

async function validateToken(token) {
  const payload = readToken('staff', token);
  if (!payload) return null;
  const payloadId = String(payload.id || '').toLowerCase();

  // Every request checks the session, so share one short read of the users table.
  // A failed read throws: it must not look like an expired session and log staff out.
  const users = await cachedRead('auth:session-users', loadSessionUsers, 15000);
  return users.find((u) => {
    if (!isActiveUser(u)) return false;
    const ids = [u.id, u.username, u.email]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter(Boolean);
    return ids.includes(payloadId);
  }) || null;
}

const loginNames = (user) => [user.email, user.username, user.name, user.id]
  .map((v) => String(v || '').trim().toLowerCase())
  .filter(Boolean);

const FIRST_PASSWORD = 'admin123';

/**
 * First start of an empty system creates the admin account. After that the
 * account's own password is the only one, unless the owner sets
 * DEFAULT_ADMIN_PASSWORD on the server to get back in.
 */
async function defaultAdminLogin(users, name, password) {
  const adminName = String(process.env.DEFAULT_ADMIN_USER || 'admin');
  const configured = String(process.env.DEFAULT_ADMIN_PASSWORD || '').trim();
  const recovery = configured === FIRST_PASSWORD ? '' : configured;
  if (name !== adminName.toLowerCase()) return null;
  const admin = users.find((u) => [u.username, u.email]
    .map((v) => String(v || '').trim().toLowerCase())
    .some((v) => v === 'admin' || v === adminName.toLowerCase()));
  if (admin) {
    const allowed = isActiveUser(admin) && await checkStaffPassword(recovery, password);
    return allowed ? admin : null;
  }
  if (users.length || !await checkStaffPassword(recovery || FIRST_PASSWORD, password)) return null;
  const row = {
    id: 'user_admin',
    username: adminName,
    password: await hashStaffPassword(password),
    name: 'Admin',
    role: 'Super Admin',
    status: 'Active',
    email: adminName,
  };
  const { error } = await supabase.from('users').insert(row);
  if (error) throw error;
  clearSessionUserCache();
  return row;
}

async function handleLogin(body = {}, address = '') {
  const name = String(body.email || body.username || '').trim().toLowerCase();
  const password = String(body.password || '').trim();
  if (!name || !password || password.length > 256) return { error: 'Invalid credentials.' };
  const { data, error } = await supabase.from('users').select('*');
  if (error) return { error: error.message };
  const users = data || [];

  // An account answers to its email, username, name and id: all of them share one count.
  const named = users.find((candidate) => isActiveUser(candidate) && loginNames(candidate).includes(name));
  const attempt = startTry(named ? `id:${named.id}` : `name:${name}`, address);
  if (attempt.minutes) {
    return { error: `Too many wrong passwords. Try again in ${attempt.minutes} minute${attempt.minutes === 1 ? '' : 's'}.`, status: 429 };
  }
  try {
    const result = await checkLogin(users, name, password);
    if (result.success) attempt.passed();
    return result;
  } catch (err) {
    attempt.cancel();
    throw err;
  }
}

async function checkLogin(users, name, password) {
  let user = null;
  for (const candidate of users) {
    if (isActiveUser(candidate) && loginNames(candidate).includes(name)
      && await checkStaffPassword(candidate.password, password)) {
      user = candidate;
      break;
    }
  }
  if (user && (await staffGate.stoppedLogins([user])).has(String(user.id))) {
    return { error: 'This login is stopped. Ask your admin: you need to be an active employee in HR, with your email and this login connected.' };
  }
  if (user && !isHashed(user.password)) {
    // Login still works if this write fails; the next login tries again.
    const { error: saveError } = await supabase.from('users')
      .update({ password: await hashStaffPassword(password) }).eq('id', user.id);
    if (saveError) console.error('password upgrade', saveError.message);
  }
  if (!user) user = await defaultAdminLogin(users, name, password);
  if (!user) return { error: 'Invalid credentials.' };

  return {
    success: true,
    token: makeToken(user),
    user: sanitizeUser(user),
  };
}

module.exports = { sanitizeUser, isActiveUser, makeToken, validateToken, handleLogin, clearSessionUserCache };
