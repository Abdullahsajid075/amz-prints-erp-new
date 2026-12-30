/**
 * Sets the stock of every product and of every choice to 0, once, for a fresh count.
 * The quantities from before are kept in `settings` under KEY. Purchases, vendor
 * balances and upcoming orders are not touched: receiving an order adds to the 0.
 */
const { num } = require('./util');
const { readAll } = require('./readAll');

const KEY = 'stock:reset-2026-12-30';

const rowsOf = (value) => (Array.isArray(value) ? value : []);
const hasStock = (row) => num(row.stock) !== 0 || rowsOf(row.variations).some((choice) => num(choice?.stock) !== 0);

async function resetStock(supabase, read) {
  const { data: saved, error: readError } = await supabase.from('settings').select('value').eq('key', KEY).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (saved?.value?.done) return null;

  // After an interrupted run only what was in stock back then is cleared, never goods that arrived since.
  let copy = saved?.value;
  if (!copy) {
    const products = (await read('products', 'id,name,stock,variations')).filter(hasStock);
    copy = {
      at: new Date().toISOString(),
      products: products.map(({ id, name, stock, variations }) => ({
        id, name, stock, choices: rowsOf(variations).filter((choice) => num(choice?.stock) !== 0).map((choice) => ({ id: choice.id, name: choice.name, stock: choice.stock })),
      })),
    };
    // Plain insert: when two copies of the server start together, the second one fails here.
    const { error } = await supabase.from('settings').insert({ key: KEY, value: copy, updated_at: copy.at });
    if (error) throw new Error(error.message);
  }

  const changed = [];
  for (const { id, name, stock } of copy.products) {
    const { data: row, error } = await supabase.from('products').select('variations').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) continue;
    const update = { stock: 0 };
    if (rowsOf(row.variations).length) {
      update.variations = row.variations.map((choice) => (choice?.stock == null ? choice : { ...choice, stock: 0 }));
    }
    const query = supabase.from('products').update(update).eq('id', id);
    // Only while the quantity is still the copied one, so a sale or a delivery meanwhile is not lost.
    const { data, error: saveError } = await (stock == null ? query.is('stock', null) : query.eq('stock', stock)).select('id');
    if (saveError) throw new Error(saveError.message);
    if (!data.length) changed.push(name || id);
  }

  const { error: doneError } = await supabase.from('settings')
    .update({ value: { ...copy, done: true, changed }, updated_at: new Date().toISOString() }).eq('key', KEY);
  if (doneError) throw new Error(doneError.message);
  const left = (await read('products', 'id,name,stock,variations')).filter(hasStock).length;
  return { cleared: copy.products.length - changed.length, left };
}

/** The database can refuse the first requests after a restart, so try a few times. */
async function resetStockAtStart(supabase, { tries = 5, waitMs = 15000, read = readAll } = {}) {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const result = await resetStock(supabase, read);
      if (result) console.log(`Stock set to 0: ${result.cleared} products, ${result.left} still have stock`);
      return result;
    } catch (err) {
      console.error(`Stock not set to 0 (try ${attempt} of ${tries})`, err.message);
      if (attempt < tries) await new Promise((resolve) => { setTimeout(resolve, waitMs); });
    }
  }
  return null;
}

module.exports = { KEY, resetStockAtStart };
