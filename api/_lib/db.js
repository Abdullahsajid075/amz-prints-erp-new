/**
 * Supabase client — Hostinger / Supabase project.
 * Prefers service-role key so ERP server can read/write all tables.
 */
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { clearCache } = require('./lib/memoCache');
const { noteWrite } = require('./lib/photoCache');

const url = process.env.SUPABASE_URL;
const key =
  process.env.SUPABASE_API_KEY
  || process.env.SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SECRET_KEY
  || process.env.sb_secret;

if (!url || !key) {
  console.warn('[db] Missing SUPABASE_URL or SUPABASE_API_KEY — set them in api/.env');
}

/** Lists kept in memory, by the table they come from. Any write to the table drops them. */
const CACHED_LISTS = {
  products: ['products:raw', 'products:inventory'],
  settings: ['settings:all', 'purchase:prices'],
  product_purchase_prices: ['purchase:prices'],
  // The customer list shows each balance, which comes from these four tables.
  customers: ['customers:list'],
  orders: ['customers:list'],
  invoices: ['customers:list'],
  payments: ['customers:list'],
};

async function trackedFetch(input, init = {}) {
  const method = String(init.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return fetch(input, init);
  try {
    return await fetch(input, init);
  } finally {
    // Also after an error: a write that timed out may still have been saved.
    const address = new URL(String(input));
    const table = address.pathname.match(/^\/rest\/v1\/([^/]+)$/)?.[1];
    (CACHED_LISTS[table] || []).forEach((key) => clearCache(key));
    noteWrite(table, method, address, init.body);
  }
}

const supabase = createClient(url || 'https://placeholder.supabase.co', key || 'placeholder', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: trackedFetch },
});

module.exports = { supabase };
