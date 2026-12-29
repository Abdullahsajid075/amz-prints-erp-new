/**
 * Slows down password guessing on the staff login.
 *
 * Wrong passwords are counted per account from one address, and per account
 * from everywhere. The second limit is wide, and does not apply to an address
 * that has signed in to that account before, so guessing from outside cannot
 * keep the real person out. Kept in memory: this is one long-running server.
 */
const { isIP } = require('node:net');

const MINUTE = 60 * 1000;
const NEAR = { most: 8, window: 15 * MINUTE };
const FAR = { most: 100, window: 60 * MINUTE };
const MAX_KEYS = 5000;

const counts = new Map(); // key -> { n, until }
const trusted = new Set();

/** The caller's address, or '' when the hosting does not tell us. */
function addressOf(req) {
  const given = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const address = (isIP(given) ? given : String(req?.socket?.remoteAddress || '')).replace(/^::ffff:/i, '');
  // The hosting's own address says nothing about who is calling.
  return !isIP(address) || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i.test(address) ? '' : address;
}

function current(key, now) {
  const entry = counts.get(key);
  if (entry && entry.until > now) return entry;
  counts.delete(key);
  return null;
}

function add(key, { window }, now) {
  const entry = current(key, now);
  if (entry) { entry.n += 1; return; }
  if (counts.size >= MAX_KEYS) counts.delete(counts.keys().next().value);
  counts.set(key, { n: 1, until: now + window });
}

function takeBack(key) {
  const entry = counts.get(key);
  if (entry && entry.n > 0) entry.n -= 1;
}

/**
 * Counts one try before the password is checked, so many tries sent at once are all counted.
 * `account` is the login's own id, or the typed name when there is no such login.
 */
function startTry(account, address, now = Date.now()) {
  const far = `all|${account}`;
  const near = `${address}|${account}`;
  const limits = [
    ...(address ? [[near, NEAR]] : []),
    ...(trusted.has(near) ? [] : [[far, FAR]]),
  ];
  const waits = limits.map(([key, limit]) => {
    const entry = current(key, now);
    return entry && entry.n >= limit.most ? entry.until - now : 0;
  });
  const wait = Math.max(0, ...waits);
  if (wait) return { minutes: Math.ceil(wait / MINUTE) };
  limits.forEach(([key, limit]) => add(key, limit, now));
  return {
    minutes: 0,
    /** The password was right. */
    passed() {
      counts.delete(near);
      if (limits.some(([key]) => key === far)) takeBack(far);
      if (!address) return;
      if (trusted.size >= MAX_KEYS) trusted.delete(trusted.values().next().value);
      trusted.add(near);
    },
    /** The password was never judged, for example because the database did not answer. */
    cancel() { limits.forEach(([key]) => takeBack(key)); },
  };
}

function resetGuard() { counts.clear(); trusted.clear(); }

module.exports = { addressOf, startTry, resetGuard };
