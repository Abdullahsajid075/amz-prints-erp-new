const assert = require('node:assert/strict');
const { KEY, resetStockAtStart } = require('./stockReset');

const copyOf = (value) => JSON.parse(JSON.stringify(value));
let tables;
let failUpdatesAfter = Infinity;
let beforeUpdate = () => {};

/** A small stand-in for the database: select, insert and update with eq / is filters. */
function from(table) {
  const filters = [];
  let action = { type: 'select' };
  const matching = () => tables[table].filter((row) => filters.every(([column, value]) => row[column] === value));
  const run = () => {
    if (action.type === 'insert') {
      if (tables[table].some((row) => row.key === action.values.key)) return { error: { message: 'duplicate key' } };
      tables[table].push(copyOf(action.values));
      return { error: null };
    }
    if (action.type === 'update') {
      if (table === 'products') {
        failUpdatesAfter -= 1;
        if (failUpdatesAfter < 0) return { data: null, error: { message: 'connection lost' } };
        beforeUpdate();
      }
      const rows = matching();
      rows.forEach((row) => Object.assign(row, copyOf(action.values)));
      return { data: rows, error: null };
    }
    return { data: matching(), error: null };
  };
  const query = {
    select: () => query,
    eq: (column, value) => { filters.push([column, value]); return query; },
    is: (column, value) => { filters.push([column, value]); return query; },
    insert: (values) => { action = { type: 'insert', values }; return query; },
    update: (values) => { action = { type: 'update', values }; return query; },
    maybeSingle: async () => ({ data: copyOf(run().data[0] || null), error: null }),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return query;
}
const supabase = { from };
const options = { waitMs: 0, tries: 1, read: async (table) => copyOf(tables[table]) };
const start = () => {
  tables = {
    settings: [],
    products: [
      { id: 'a', name: 'Paper', rate: 50, stock: 12.5, variations: [] },
      { id: 'b', name: 'Card', stock: 7, variations: [{ id: 'x', name: 'Red', price: 9, stock: 7 }, { id: 'y', name: 'Blue', price: 9, stock: 0 }] },
      { id: 'c', name: 'Minus', stock: -3, variations: null },
      { id: 'd', name: 'No quantity', stock: null, variations: [{ id: 'z', stock: 2 }] },
      { id: 'e', name: 'Empty', stock: 0, variations: [] },
    ],
  };
  failUpdatesAfter = Infinity;
  beforeUpdate = () => {};
};
const stocks = () => tables.products.map((row) => row.stock);

(async () => {
  start();
  assert.deepEqual(await resetStockAtStart(supabase, options), { cleared: 4, left: 0 });
  assert.deepEqual(stocks(), [0, 0, 0, 0, 0]);
  assert.deepEqual(tables.products[1].variations, [{ id: 'x', name: 'Red', price: 9, stock: 0 }, { id: 'y', name: 'Blue', price: 9, stock: 0 }]);
  assert.equal(tables.products[0].rate, 50);
  const copy = tables.settings[0];
  assert.equal(copy.key, KEY);
  assert.deepEqual(copy.value.products.map((row) => row.stock), [12.5, 7, -3, null]);
  assert.deepEqual(copy.value.products[1].choices, [{ id: 'x', name: 'Red', stock: 7 }]);

  // Goods received or counted later stay when the server restarts.
  tables.products[0].stock = 40;
  assert.equal(await resetStockAtStart(supabase, options), null);
  assert.equal(tables.products[0].stock, 40);

  // Stopped halfway: the next start finishes, and leaves goods that arrived in between.
  start();
  failUpdatesAfter = 1;
  assert.equal(await resetStockAtStart(supabase, options), null);
  assert.deepEqual(stocks(), [0, 7, -3, null, 0]);
  tables.products[0].stock = 5;
  failUpdatesAfter = Infinity;
  await resetStockAtStart(supabase, options);
  assert.deepEqual(stocks(), [5, 0, 0, 0, 0]);
  assert.deepEqual(tables.settings[0].value.products.map((row) => row.stock), [12.5, 7, -3, null]);

  // A sale at the same moment is not overwritten; it is written down instead.
  start();
  beforeUpdate = () => { tables.products[1].stock = 6; beforeUpdate = () => {}; };
  assert.deepEqual(await resetStockAtStart(supabase, options), { cleared: 3, left: 1 });
  assert.deepEqual(tables.settings[0].value.changed, ['Card']);
  console.log('stock reset: ok');
})().catch((err) => { console.error(err); process.exit(1); });
