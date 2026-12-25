const assert = require('node:assert/strict');
const { VISITING_CARDS, addVisitingCardsAtStart } = require('./visitingCards');
const { mapProduct } = require('./mappers');
const { isListedOnWebsite } = require('./helpers');

const tables = { products: [], settings: [] };
let failures = 1;
const supabase = {
  from: (table) => ({
    select: () => ({
      eq: (column, value) => ({
        maybeSingle: async () => (failures-- > 0
          ? { data: null, error: { message: 'schema cache' } }
          : { data: tables[table].find((row) => row[column] === value) || null, error: null }),
      }),
    }),
    upsert: async (rows) => {
      const key = table === 'products' ? 'id' : 'key';
      [].concat(rows).forEach((row) => {
        if (!tables[table].some((old) => old[key] === row[key])) tables[table].push({ ...row });
      });
      return { error: null };
    },
  }),
};

(async () => {
  assert.deepEqual(VISITING_CARDS.map((card) => [card.name, card.rate]), [
    ['Lamination Visiting Card | Single Side', 1850],
    ['Lamination Visiting Card | Double Side', 2200],
    ['Matte Lamination Visiting Card | Single Side', 2000],
    ['Matte Lamination Visiting Card | Double Side', 2450],
    ['UV Visiting Card | Single Side', 2550],
    ['UV Visiting Card | Double Side', 3500],
    ['UV Pasting Visiting Card | Double Side', 6500],
  ]);
  VISITING_CARDS.forEach((card) => {
    assert.ok(isListedOnWebsite(mapProduct(card)), card.name);
    assert.match(card.description, /1000 cards.*7 days.*Offset/);
  });

  assert.equal(await addVisitingCardsAtStart(supabase, { waitMs: 0 }), 7);
  assert.equal(tables.products.length, 7);

  // Deleted or edited in the ERP: a restart leaves that alone.
  tables.products.shift();
  tables.products[0].rate = 9;
  assert.equal(await addVisitingCardsAtStart(supabase, { waitMs: 0 }), 0);
  assert.equal(tables.products.length, 6);
  assert.equal(tables.products[0].rate, 9);
  console.log('visiting cards: ok');
})().catch((err) => { console.error(err); process.exit(1); });
