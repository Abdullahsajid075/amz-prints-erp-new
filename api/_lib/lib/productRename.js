/**
 * Orders, quotations and invoices keep the name of each product on their own lines.
 * When a product gets a new name, this writes it there too. Prices and quantities stay.
 */
const { supabase } = require('../db');
const { asArray } = require('./helpers');
const { readAll } = require('./readAll');

const clean = (value) => String(value || '').trim();
const CHOICE = ' — ';

/** The line with the new name, or the same line. A chosen variation after the name stays: "Shirt — XL". */
function renamedLine(line, { id, before, after, onlyOne }) {
  if (!line || typeof line !== 'object') return line;
  const productId = clean(line.productId || line.product_id);
  const name = clean(line.name);
  let next = line;
  if (productId === id && (name === before || name.startsWith(before + CHOICE))) {
    next = { ...line, name: after + name.slice(before.length) };
  // Old lines carry no product id and are found by their name, so they would lose their product.
  } else if (!productId && onlyOne && name.toLowerCase() === before.toLowerCase()) {
    next = { ...line, name: after };
  }
  if (!line.costing) return next;
  const parts = {};
  ['materials', 'services'].forEach((key) => {
    const rows = asArray(line.costing[key]);
    const changed = rows.map((row) => (clean(row?.productId) ? renamedLine(row, { id, before, after }) : row));
    if (changed.some((row, index) => row !== rows[index])) parts[key] = changed;
  });
  return Object.keys(parts).length ? { ...next, costing: { ...line.costing, ...parts } } : next;
}

function renamedLines(lines, change) {
  const rows = asArray(lines);
  const next = rows.map((line) => renamedLine(line, change));
  return next.some((line, index) => line !== rows[index]) ? next : null;
}

async function renameIn(table, column, change) {
  const found = (await readAll(table, `id,${column}`)).filter((row) => renamedLines(row[column], change));
  for (const { id } of found) {
    // Read again just before saving, so a change made in the meantime is kept.
    const { data, error } = await supabase.from(table).select(`id,${column}`).eq('id', id).maybeSingle();
    if (error) throw error;
    const next = data && renamedLines(data[column], change);
    if (!next) continue;
    const { error: saveError } = await supabase.from(table).update({ [column]: next }).eq('id', id);
    if (saveError) throw saveError;
  }
  return found.length;
}

/** Returns how many orders (with quotations) and invoices got the new name. */
async function renameProductEverywhere(id, oldName, newName) {
  const [before, after] = [clean(oldName), clean(newName)];
  if (!before || !after || before === after) return { orders: 0, invoices: 0 };
  const products = await readAll('products', 'id,name');
  const onlyOne = !products.some((row) => row.id !== id && clean(row.name).toLowerCase() === before.toLowerCase());
  const change = { id: String(id), before, after, onlyOne };
  return { orders: await renameIn('orders', 'products', change), invoices: await renameIn('invoices', 'items', change) };
}

module.exports = { renameProductEverywhere };
