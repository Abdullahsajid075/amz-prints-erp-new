/**
 * Takes what things cost us out of an answer. The database cannot do this: the ERP reads it with
 * one server key, so it never knows who is asking. Every answer passes here (util.js, send) unless
 * the login is an admin, so a new screen or route is safe without thinking of it.
 */
const HIDDEN = new Set(['costPrice', 'packCost', 'product_costs', 'job_materials', 'calculator_rates']);

/** The same value without the hidden fields. Parts without any are not copied. */
function withoutCosts(value, parent = '') {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    let changed = false;
    const list = value.map((item) => {
      const next = withoutCosts(item, parent);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? list : value;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  let copy = null;
  Object.keys(value).forEach((key) => {
    // The products of a print job keep the price paid for each one in `cost`.
    if (HIDDEN.has(key) || (key === 'cost' && parent === 'materials')) {
      copy = copy || { ...value };
      delete copy[key];
      return;
    }
    const next = withoutCosts(value[key], key);
    if (next !== value[key]) {
      copy = copy || { ...value };
      copy[key] = next;
    }
  });
  return copy || value;
}

module.exports = { withoutCosts };
