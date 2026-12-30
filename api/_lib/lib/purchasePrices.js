/**
 * What each product was bought for, by product id. Only an admin's answer carries it (costPrivacy.js).
 *
 * The prices used to be one list in the settings table, under product_costs. That list stays as it
 * was. Until the migration has run it is still used, and a price that was saved in it after the
 * migration copied it is brought over here.
 */
const { supabase } = require('../db');
const { cachedRead, clearCache } = require('./memoCache');
const { readAll } = require('./readAll');
const { COSTS_KEY, productCosts } = require('./productOptions');
const { num } = require('./util');

const TABLE = 'product_purchase_prices';
const CACHE = 'purchase:prices';

const isMissingTable = (error) => ['42P01', 'PGRST205'].includes(error?.code);
const rounded = (price) => Number(num(price).toFixed(4));

async function oldList() {
  const { data, error } = await supabase.from('settings').select('value,updated_at').eq('key', COSTS_KEY).maybeSingle();
  if (error) throw error;
  return { prices: productCosts({ [COSTS_KEY]: data?.value }), at: Date.parse(data?.updated_at) || 0 };
}

async function writeRows(prices, by, at) {
  const rows = Object.entries(prices).map(([id, price]) => ({
    id, price: price == null ? null : rounded(price), updated_by: by, updated_at: at,
  }));
  const { error } = await supabase.from(TABLE).upsert(rows);
  if (error) throw error;
}

/** { productId: price }. A product without a saved price is not in it. */
function loadPurchasePrices() {
  return cachedRead(CACHE, async () => {
    const old = await oldList();
    let rows;
    try {
      rows = await readAll(TABLE, 'id,price,updated_at');
    } catch (error) {
      if (isMissingTable(error)) return old.prices;
      throw error;
    }
    const saved = new Map(rows.map((row) => [row.id, row]));
    const late = Object.fromEntries(Object.entries(old.prices).filter(([id, price]) => {
      const row = saved.get(id);
      return num(price) > 0 && (!row || (Date.parse(row.updated_at) < old.at && num(row.price) !== rounded(price)));
    }));
    if (Object.keys(late).length) await writeRows(late, 'copied from settings', new Date(old.at || Date.now()).toISOString());
    return Object.fromEntries([
      ...rows.filter((row) => row.price != null).map((row) => [row.id, num(row.price)]),
      ...Object.entries(late).map(([id, price]) => [id, rounded(price)]),
    ]);
  }, 300000);
}

/** Saves these prices and leaves the others. null removes one. */
async function savePurchasePrices(prices, by = '') {
  if (!Object.keys(prices).length) return;
  const at = new Date().toISOString();
  try {
    await writeRows(prices, by, at);
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    const value = Object.fromEntries(Object.entries({ ...(await oldList()).prices, ...prices }).filter(([, price]) => price != null));
    const saved = await supabase.from('settings').upsert({ key: COSTS_KEY, value, updated_at: at });
    if (saved.error) throw saved.error;
  } finally {
    clearCache(CACHE);
  }
}

module.exports = { isMissingTable, loadPurchasePrices, savePurchasePrices };
