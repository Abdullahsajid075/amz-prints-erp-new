const { supabase } = require('../db');
const { mapOrder } = require('./mappers');
const { cachedRead, clearCache } = require('./memoCache');

let lastCursor;
let dashboardRevision;

async function loadOrderSync(cursor, revisionOnly) {
  const key = revisionOnly ? 'orders:revision' : 'orders:sync';
  if (!revisionOnly && cursor !== lastCursor) {
    clearCache(key);
    lastCursor = cursor;
  }
  const result = await cachedRead(key, async () => {
    const { data, error } = await supabase.rpc('erp_order_feed', {
      after_revision: cursor,
      revision_only: revisionOnly,
    });
    if (error) throw error;
    return data;
  }, 3000);

  if (result.revision !== dashboardRevision) {
    dashboardRevision = result.revision;
    clearCache('dashboard:orders');
  }
  if (revisionOnly) return { revision: result.revision };

  return {
    revision: result.revision,
    reset: result.reset === true,
    removed: result.removed || [],
    orders: (result.orders || []).map((row) => ({
      ...mapOrder(row),
      invoiceId: row.invoice_id || '',
      invoiceNumber: row.invoice_number || '',
    })),
  };
}

module.exports = { loadOrderSync };
