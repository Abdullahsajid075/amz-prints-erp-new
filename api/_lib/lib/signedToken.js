const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

// Set SESSION_SECRET to choose the key. Without it the key comes from the database
// key, so sessions survive a restart and end when that key is changed.
const base = process.env.SESSION_SECRET
  || process.env.SUPABASE_API_KEY
  || process.env.SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SECRET_KEY
  || process.env.sb_secret
  || randomBytes(32).toString('hex');
const secret = createHmac('sha256', base).update('erp-session-v1').digest();

const sign = (kind, text) => createHmac('sha256', secret).update(`${kind}.${text}`).digest('base64url');

/** `kind` keeps a customer session from being accepted as a staff session. */
function issueToken(kind, payload) {
  const text = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${text}.${sign(kind, text)}`;
}

function readToken(kind, token) {
  const [text, signature, extra] = String(token || '').split('.');
  if (!text || !signature || extra !== undefined) return null;
  const given = Buffer.from(signature);
  const right = Buffer.from(sign(kind, text));
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
  try {
    const payload = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    return payload && Number(payload.exp) > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

/** A short code that only this server can make for `text`, safe to put in a link. */
const sealCode = (kind, text, length) => createHmac('sha256', secret).update(`${kind}.${text}`).digest('hex').slice(0, length);

module.exports = { issueToken, readToken, sealCode };
