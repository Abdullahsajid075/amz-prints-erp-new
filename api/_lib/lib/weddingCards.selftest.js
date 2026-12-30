const assert = require('node:assert/strict');
const { WEDDING_CARDS, addWeddingCardsAtStart } = require('./weddingCards');
const { mapProduct } = require('./mappers');
const { isListedOnWebsite } = require('./helpers');

const priceOf = (name) => WEDDING_CARDS.find((card) => card.name === name)?.rate;
const count = (pattern) => WEDDING_CARDS.filter((card) => pattern.test(card.name)).length;

(async () => {
  // Totals counted on the printed lists.
  assert.deepEqual([/^\d+ YY.*\(.*Inner\)$/, /^\d+ Online.*\(.*Inner\)$/, /^\d+ LH.*\(.*Inner\)$/].map((pattern) => (
    WEDDING_CARDS.filter((card) => pattern.test(card.name) && !card.name.includes('Extra Inner')).length)), [151, 151, 115]);
  assert.deepEqual([count(/Extra Inner/), count(/ Motive$/), WEDDING_CARDS.length], [424, 18, 859]);
  ['id', 'name'].forEach((key) => assert.equal(new Set(WEDDING_CARDS.map((card) => card[key])).size, 859));

  assert.deepEqual({
    '476 Online (1 Inner)': 10,
    '476 Online Extra Inner': 5.4,
    '524 Online (Without Inner)': 20,
    '518 Online With Dori (1 Inner)': 18,
    '615 Online White (1 Inner)': 45,
    '615 Online Black Extra Inner': 12,
    '880 Online Extra Inner (Plastic)': 30,
    '984 Online Acrylic Extra Inner (Acrylic)': 102,
    '1085 YY (1 Inner)': 18.5,
    '602 YY Extra Inner (Valima)': 9.6,
    '2105 YY (3 Inner)': 185,
    '2105 YY Extra Inner (Pasting)': 24,
    '2105 YY Motive': 20,
    '01 LH (2 Inner)': 28,
    '22 LH (Pasting + 1 Inner)': 35,
    '1055 LH (Without Inner)': 16,
  }, Object.fromEntries(['476 Online (1 Inner)', '476 Online Extra Inner', '524 Online (Without Inner)', '518 Online With Dori (1 Inner)',
    '615 Online White (1 Inner)', '615 Online Black Extra Inner', '880 Online Extra Inner (Plastic)', '984 Online Acrylic Extra Inner (Acrylic)',
    '1085 YY (1 Inner)', '602 YY Extra Inner (Valima)', '2105 YY (3 Inner)', '2105 YY Extra Inner (Pasting)', '2105 YY Motive',
    '01 LH (2 Inner)', '22 LH (Pasting + 1 Inner)', '1055 LH (Without Inner)'].map((name) => [name, priceOf(name)])));

  WEDDING_CARDS.forEach((card) => {
    assert.ok(card.rate > 0 && !card.track_inventory && card.category === 'Wedding Cards', card.name);
    assert.ok(!isListedOnWebsite(mapProduct(card)), card.name);
  });

  const saved = { products: [], settings: [] };
  const supabase = {
    from: (table) => ({
      select: () => ({ eq: (column, value) => ({ maybeSingle: async () => ({ data: saved[table].find((row) => row[column] === value) || null, error: null }) }) }),
      upsert: async (rows) => { saved[table].push(...[].concat(rows)); return { error: null }; },
    }),
  };
  assert.equal(await addWeddingCardsAtStart(supabase, { waitMs: 0 }), 859);
  saved.products.shift();
  assert.equal(await addWeddingCardsAtStart(supabase, { waitMs: 0 }), 0);
  assert.equal(saved.products.length, 858);
  console.log('wedding cards: ok');
})().catch((err) => { console.error(err); process.exit(1); });
