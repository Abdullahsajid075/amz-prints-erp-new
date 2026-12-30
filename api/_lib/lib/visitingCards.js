/**
 * Adds the offset visiting cards to the product list, once.
 * After that they are ordinary products: a price, photo or description changed
 * in the ERP stays changed, and a deleted card is not added again.
 */
const { productFromBody } = require('./helpers');

const DONE_KEY = 'catalog:visiting-cards-2026-12';
const PHOTOS = 'https://amzprints.com/wp-content/uploads/2026/12/';

const FINISHES = [
  {
    id: 'lamination', name: 'Lamination Visiting Card', photo: '30-visiting-card-01.jpg', prices: { single: 1850, double: 2200 },
    about: 'Visiting cards with a lamination finish that protects the print.',
  },
  {
    id: 'matte', name: 'Matte Lamination Visiting Card', photo: 'visiting-card-matte-sample.jpg', prices: { single: 2000, double: 2450 },
    about: 'Visiting cards with a smooth, non-shiny matte lamination finish.',
  },
  {
    id: 'uv', name: 'UV Visiting Card', photo: 'visiting-card-uv-sample.jpg', prices: { single: 2550, double: 3500 },
    about: 'Visiting cards with a UV finish.',
  },
  {
    id: 'uv_pasting', name: 'UV Pasting Visiting Card', photo: 'visiting-card-uv-pasting-sample-2.jpg', prices: { double: 6500 },
    about: 'UV pasting visiting cards, available in double side only.',
  },
];
const SIDES = { single: 'Single Side', double: 'Double Side' };

const VISITING_CARDS = FINISHES.flatMap(({ id, name, photo, prices, about }) => (
  Object.entries(prices).map(([side, rate]) => productFromBody({
    id: `prod_vcard_${id}_${side}`,
    name: `${name} | ${SIDES[side]}`,
    category: 'Business Cards',
    rate,
    // One unit is a pack of 1000, so a quantity of 1 is the 1000-card minimum.
    unit: 'per 1000',
    minQuantity: 1,
    trackInventory: false,
    description: `${SIDES[side]}. Rs. ${rate.toLocaleString('en-US')} for 1000 cards. Minimum quantity: 1000 cards. Required time: 7 days. Offset print.`,
    fullDescription: [
      about,
      `Printing: ${SIDES[side]}`,
      `Price: Rs. ${rate.toLocaleString('en-US')} for 1000 cards`,
      'Minimum quantity: 1000 cards (quantity 1 = 1000 cards)',
      'Required time: 7 days',
      'Print type: Offset print (not digital print)',
    ].join('\n'),
    images: [PHOTOS + photo],
    showOnWebsite: true,
  }))
));

async function addRows(supabase, { key, rows }) {
  const { data: done, error: readError } = await supabase.from('settings').select('key').eq('key', key).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (done) return 0;
  const { error } = await supabase.from('products').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  const { error: doneError } = await supabase.from('settings')
    .upsert({ key, value: { done: true }, updated_at: new Date().toISOString() });
  if (doneError) throw new Error(doneError.message);
  return rows.length;
}

/** Adds a list of products once. The database can refuse the first requests after a restart, so try a few times. */
async function addOnce(supabase, list, { tries = 5, waitMs = 15000 } = {}) {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const added = await addRows(supabase, list);
      if (added) console.log(`${list.label} added: ${added}`);
      return added;
    } catch (err) {
      console.error(`${list.label} not added (try ${attempt} of ${tries})`, err.message);
      if (attempt < tries) await new Promise((resolve) => { setTimeout(resolve, waitMs); });
    }
  }
  return 0;
}

const addVisitingCardsAtStart = (supabase, options) => addOnce(supabase, { key: DONE_KEY, label: 'Visiting cards', rows: VISITING_CARDS }, options);

module.exports = { VISITING_CARDS, addOnce, addVisitingCardsAtStart };
