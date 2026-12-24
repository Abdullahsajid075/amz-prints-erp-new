const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
const PREFIX = 'scrypt$';

const isHashed = (stored) => String(stored || '').startsWith(PREFIX);

async function hashStaffPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(String(password).trim(), salt, 32);
  return `${PREFIX}${salt}$${key.toString('hex')}`;
}

/** Also accepts passwords saved before hashing; login replaces those with a hash. */
async function checkStaffPassword(stored, password) {
  const saved = String(stored || '').trim();
  const typed = String(password || '').trim();
  if (!saved || !typed) return false;
  if (!isHashed(saved)) {
    const digest = (value) => createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(saved), digest(typed));
  }
  const [, salt, hex] = saved.split('$');
  const right = Buffer.from(hex || '', 'hex');
  const given = await derive(typed, salt || '', 32);
  return right.length === given.length && timingSafeEqual(right, given);
}

module.exports = { checkStaffPassword, hashStaffPassword, isHashed };
