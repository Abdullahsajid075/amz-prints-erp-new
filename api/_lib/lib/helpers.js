const crypto = require('crypto');
const { num, truthy } = require('./util');
const { issueToken, readToken } = require('./signedToken');

function isAdminRole(user) {
  const role = String(user && user.role || '').trim().toLowerCase();
  return role === 'super admin' || role === 'admin' || role === 'administrator' || role === 'owner';
}

function userLabel(user) {
  return String((user && (user.name || user.username)) || 'staff');
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v == null || v === '') return [];
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return [];
    if (t.startsWith('[') || t.startsWith('{')) {
      try {
        const parsed = JSON.parse(t);
        if (Array.isArray(parsed)) return parsed;
      } catch { /* fall through */ }
    }
    return t.split(/[,|]/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function uniqueStrings(list) {
  const out = [];
  (list || []).forEach((v) => {
    const s = String(v || '').trim();
    if (s && !out.includes(s)) out.push(s);
  });
  return out;
}

const DP_START = '[[AMZ_DP]]';
const DP_END = '[[/AMZ_DP]]';

function stripPhotoFromNotes(notes) {
  return String(notes || '').replace(/\[\[AMZ_DP\]\][\s\S]*?\[\[\/AMZ_DP\]\]/g, '').trim();
}

function extractPhotoFromNotes(notes) {
  const m = String(notes || '').match(/\[\[AMZ_DP\]\]([\s\S]*?)\[\[\/AMZ_DP\]\]/);
  return m ? String(m[1] || '').trim() : '';
}

function embedPhotoInNotes(notes, photo) {
  const clean = stripPhotoFromNotes(notes);
  const src = String(photo || '').trim();
  if (!src) return clean;
  return `${clean}${clean ? '\n' : ''}${DP_START}${src}${DP_END}`;
}

function customerPhoto(row) {
  if (!row) return '';
  return String(row.photo || row.image || extractPhotoFromNotes(row.notes) || '').trim();
}

function withCustomerPhoto(row, photo) {
  const src = photo == null ? customerPhoto(row) : String(photo || '').trim();
  const next = { ...row, notes: embedPhotoInNotes(row.notes, src) };
  if (src) {
    next.photo = src;
    next.image = src;
  } else {
    next.photo = '';
    next.image = '';
  }
  return next;
}

function collectOrderIds(body = {}, existing = {}) {
  const ids = uniqueStrings([
    ...asArray(body.orderIds != null ? body.orderIds : body.orderids),
    ...asArray(existing.order_ids),
    body.orderId || body.order_id || '',
    existing.order_id || '',
  ]);
  return ids;
}

function parseImages(images, fallback = '') {
  const list = uniqueStrings([
    ...asArray(images),
    fallback,
  ]);
  return list.slice(0, 8);
}

/** Real website photo: data-URL or http(s), not a letter placeholder. */
function isRealProductPhoto(src) {
  const s = String(src || '').trim();
  if (s.length < 12) return false;
  return /^data:image\//i.test(s) || /^https?:\/\//i.test(s);
}

/** Website catalog: at least one real photo and a real description. */
function isWebsiteCatalogReady(p) {
  if (!p) return false;
  const images = parseImages(p.images || p.gallery, p.image || p.photo || '');
  const hasPhoto = images.some(isRealProductPhoto);
  const desc = String(p.description || p.fullDescription || p.full_description || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return hasPhoto && desc.length >= 3;
}

/** Public website: ready + active + user did not turn Show on website Off. */
function isListedOnWebsite(p) {
  if (!p) return false;
  if (p.active === false) return false;
  if (String(p.status || '').toLowerCase() === 'inactive') return false;
  if (!isWebsiteCatalogReady(p)) return false;
  if (p.showOnWebsite === false || p.show_on_website === false) return false;
  return true;
}

function invoiceStatusFromPaid(total, paid) {
  const t = num(total);
  const p = num(paid);
  if (t <= 0) return p > 0 ? 'Paid' : 'Unpaid';
  if (p <= 0) return 'Unpaid';
  if (p + 0.009 >= t) return 'Paid';
  return 'Partial';
}

function hashPortalPassword(password, salt) {
  return crypto.createHash('sha256')
    .update(`${String(salt || '')}|${String(password || '')}`, 'utf8')
    .digest('hex');
}

function makePortalPassword(password) {
  const salt = crypto.randomUUID();
  return `${salt}:${hashPortalPassword(password, salt)}`;
}

function checkPortalPassword(stored, password) {
  const raw = String(stored || '');
  const plain = String(password || '');
  if (!raw || !plain) return false;
  // Anything not in "uuid:sha256" form is a password saved before hashing.
  if (!/^[0-9a-f-]{36}:[0-9a-f]{64}$/i.test(raw)) return raw === plain;
  const idx = raw.indexOf(':');
  const salt = raw.slice(0, idx);
  const hash = raw.slice(idx + 1);
  return hashPortalPassword(password, salt) === hash;
}

function portalPasswordFromRow(row) {
  if (row?.portal_password) return String(row.portal_password);
  const m = String(row?.notes || '').match(/<!--portal:([^>]+)-->/);
  return m ? m[1] : '';
}

function issueCustomerToken(customer) {
  return issueToken('customer', {
    typ: 'customer',
    id: String(customer.id || ''),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
}

/**
 * For someone who typed a phone number that is already a customer's. It can place orders for that
 * customer for a day and opens nothing of theirs. `typed` is what the person entered.
 */
function issueOrderOnlyToken(customer, typed) {
  return issueToken('customer', {
    typ: 'customer',
    id: String(customer.id || ''),
    orderOnly: true,
    typed,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  });
}

function parseCustomerToken(token) {
  return readToken('customer', token);
}

function sanitizePortalCustomer(c) {
  if (!c) return null;
  return {
    id: c.id,
    customerCode: c.customer_code || c.id || '',
    name: c.name || '',
    phone: c.phone || '',
    email: c.email || '',
    address: c.address || '',
    city: c.city || '',
    photo: customerPhoto(c),
    outstanding: num(c.outstanding),
    creditBalance: num(c.creditBalance != null ? c.creditBalance : c.credit_balance),
  };
}

function isBlocked(row) {
  if (!row) return false;
  if (row.blocked === true || row.blocked === 1) return true;
  const s = String(row.blocked || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'blocked';
}

function isServiceProduct(p) {
  if (!p) return false;
  const type = String(p.productType || p.product_type || '').toLowerCase();
  if (type === 'service') return true;
  if (type === 'product') return false;
  return /service/i.test(String(p.category || ''));
}

/** Services never track. Products default ON unless trackInventory is explicitly off. */
function productTracksInventory(p) {
  if (!p || isServiceProduct(p)) return false;
  if (p.trackInventory === false || p.track_inventory === false) return false;
  if (p.trackInventory === true || p.track_inventory === true) return true;
  const raw = p.trackInventory != null ? p.trackInventory : p.track_inventory;
  return truthy(raw, true);
}

function productFromBody(b = {}, rid) {
  const productType = b.productType || b.product_type || 'Product';
  const isService = String(productType).toLowerCase() === 'service';
  const trackInventory = isService
    ? false
    : (b.trackInventory != null
      ? truthy(b.trackInventory, true)
      : (b.track_inventory != null ? truthy(b.track_inventory, true) : true));
  let images = parseImages(b.images || b.gallery, b.image || b.photo || '');
  // Live products table often has no `image` column — cover lives in `images` jsonb.
  // Cap payload so Vercel/PostgREST does not time out on huge data-URLs, and so
  // this product doesn't keep adding outsized weight to every future
  // /products read (fetched from 13+ pages, every page load).
  while (images.length > 1 && JSON.stringify(images).length > 220000) {
    images = images.slice(0, -1);
  }
  // The loop above only trims *extra* gallery photos — a single oversized
  // image (e.g. an un-resized phone camera photo used as the only photo)
  // would otherwise slip through uncapped. ~500KB of base64 text is already
  // generously larger than every real product photo in production today, so
  // this only ever catches a genuine accidental huge upload, not a normal one.
  const MAX_SINGLE_IMAGE_CHARS = 500000;
  images = images.filter((img) => typeof img !== 'string' || img.length <= MAX_SINGLE_IMAGE_CHARS);
  const catalogReady = isWebsiteCatalogReady({
    images,
    description: b.description || '',
    fullDescription: b.fullDescription || b.full_description || '',
  });
  const explicitHide = b.showOnWebsite === false || b.show_on_website === false;
  const showOnWebsite = catalogReady && !explicitHide;
  return {
    id: rid || b.id || '',
    name: b.name || '',
    category: isService ? (b.category || 'Services') : (b.category || ''),
    rate: num(b.rate != null ? b.rate : b.basePrice),
    unit: isService ? 'service' : (b.unit || ''),
    description: b.description || '',
    full_description: b.fullDescription || b.full_description || '',
    status: b.active === false ? 'Inactive' : (b.status || 'Active'),
    product_type: productType,
    designer: isService ? '' : (b.designer || ''),
    stock: isService ? 0 : num(b.stock),
    track_inventory: trackInventory,
    material: isService ? '' : (b.material || ''),
    size: isService ? '' : (b.size || ''),
    min_quantity: isService ? 1 : num(b.minQuantity),
    images,
    sale_price: num(b.salePrice != null ? b.salePrice : b.sale_price),
    show_on_top: showOnWebsite && !!(b.showOnTop || b.show_on_top),
    show_on_website: showOnWebsite,
    variations: Array.isArray(b.variations) ? b.variations : asArray(b.variations),
  };
}

function posReceiptRef(orderId) {
  const raw = String(orderId || '').trim();
  const core = raw.replace(/^POSR[-_]?/i, '').trim();
  return core ? `POSR-${core}` : 'POSR';
}

module.exports = {
  isAdminRole,
  userLabel,
  asArray,
  uniqueStrings,
  collectOrderIds,
  parseImages,
  isRealProductPhoto,
  isWebsiteCatalogReady,
  isListedOnWebsite,
  isServiceProduct,
  productTracksInventory,
  invoiceStatusFromPaid,
  hashPortalPassword,
  makePortalPassword,
  checkPortalPassword,
  portalPasswordFromRow,
  issueCustomerToken,
  issueOrderOnlyToken,
  parseCustomerToken,
  sanitizePortalCustomer,
  isBlocked,
  productFromBody,
  stripPhotoFromNotes,
  extractPhotoFromNotes,
  embedPhotoInNotes,
  customerPhoto,
  withCustomerPhoto,
  posReceiptRef,
};
