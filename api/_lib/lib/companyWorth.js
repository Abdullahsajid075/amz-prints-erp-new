/** What the company owns: its assets at their purchase cost, and the stock on hand at purchase prices. */
const { num } = require('./util');
const { isServiceProduct, productTracksInventory } = require('./helpers');
const { readAll } = require('./readAll');
const { loadPurchasePrices } = require('./purchasePrices');

const cents = (amount) => Math.round(amount * 100) / 100;

/** The total, and how it splits by category with the largest first. */
function summed(rows) {
  const groups = new Map();
  rows.forEach(({ category, value }) => {
    const name = String(category || '').trim() || 'Other';
    const group = groups.get(name) || { name, value: 0, count: 0 };
    groups.set(name, { name, value: group.value + value, count: group.count + 1 });
  });
  return {
    value: cents(rows.reduce((sum, row) => sum + row.value, 0)),
    count: rows.length,
    groups: [...groups.values()].map((group) => ({ ...group, value: cents(group.value) }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
  };
}

async function companyWorth() {
  const [assets, products, prices] = await Promise.all([
    readAll('company_assets', 'id,category,purchase_cost'),
    readAll('products', 'id,name,category,product_type,track_inventory,stock'),
    loadPurchasePrices(),
  ]);
  const inStock = products.filter((row) => productTracksInventory(row) && !isServiceProduct(row) && num(row.stock) > 0);
  const priced = inStock.filter((row) => num(prices[row.id]) > 0);
  const owned = summed(assets.map((row) => ({ category: row.category, value: num(row.purchase_cost) })));
  const inventory = {
    ...summed(priced.map((row) => ({ category: row.category, value: num(row.stock) * num(prices[row.id]) }))),
    // In stock, but nobody wrote what they cost, so they are not in the value.
    unpriced: inStock.filter((row) => !priced.includes(row)).map((row) => row.name || row.id).sort((a, b) => a.localeCompare(b)),
  };
  return { total: cents(owned.value + inventory.value), assets: owned, inventory };
}

module.exports = { companyWorth };
