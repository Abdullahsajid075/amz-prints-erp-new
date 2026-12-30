/**
 * Cost rates that every calculated product shares: material, printing and finishing.
 * A rate is checked and saved as the text that was typed, so it never becomes a rounded float.
 */
const { supabase } = require('../db');
const { readAll } = require('./readAll');
const { isMissingTable } = require('./purchasePrices');
const { id, truthy } = require('./util');
const { isServiceProduct } = require('./helpers');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };

function words(value, what, max = 80) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!text) fail(`Write the ${what}.`);
  if (text.length > max) fail(`The ${what} can have up to ${max} letters.`);
  return text;
}

/** "12 X 18" and "12x18" are one size, and so are "a4" and "A4". */
function sheetSize(value) {
  return words(value, 'sheet size', 40)
    .replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1x')
    .replace(/^[abc]\d{1,2}$/i, (size) => size.toUpperCase());
}

function amount(value, what, { zero = false, decimals = 4 } = {}) {
  const text = String(value ?? '').trim();
  if (!text) {
    if (zero) return '0';
    fail(`Enter the ${what}.`);
  }
  if (!/^\d{1,9}(\.\d+)?$/.test(text)) fail(`Enter a valid ${what}.`);
  if ((text.split('.')[1] || '').replace(/0+$/, '').length > decimals) fail(`The ${what} can have up to ${decimals} digits after the point.`);
  if (!zero && !/[1-9]/.test(text)) fail(`The ${what} must be more than 0.`);
  return text;
}

const KINDS = {
  materials: {
    table: 'cost_materials',
    same: 'This material is already saved with the same thickness and sheet size.',
    async read(body) {
      const stockProductId = String(body.stockProductId || '').trim();
      if (stockProductId) {
        const { data, error } = await supabase.from('products').select('id,product_type').eq('id', stockProductId).maybeSingle();
        if (error) throw error;
        if (!data || isServiceProduct(data)) fail('Select the stock product again.');
      }
      return {
        name: words(body.name, 'material name'),
        gsm: String(body.gsm ?? '').trim() ? amount(body.gsm, 'thickness', { decimals: 2 }) : null,
        sheet_size: sheetSize(body.sheetSize),
        sheet_price: amount(body.sheetPrice, 'price per sheet'),
        stock_product_id: stockProductId,
      };
    },
    show: (row) => ({
      name: row.name, gsm: row.gsm ?? '', sheetSize: row.sheet_size, sheetPrice: row.sheet_price, stockProductId: row.stock_product_id || '',
    }),
  },
  printing: {
    table: 'cost_printing_rates',
    same: 'This machine is already saved with the same sheet size and color.',
    read: (body) => ({
      machine: words(body.machine, 'machine or type'),
      sheet_size: sheetSize(body.sheetSize),
      color_mode: words(body.colorMode, 'color', 40),
      rate_per_side: amount(body.ratePerSide, 'rate per sheet side'),
      setup_charge: amount(body.setupCharge, 'setup charge', { zero: true }),
    }),
    show: (row) => ({
      machine: row.machine, sheetSize: row.sheet_size, colorMode: row.color_mode, ratePerSide: row.rate_per_side, setupCharge: row.setup_charge,
    }),
  },
  finishing: {
    table: 'cost_finishing_rates',
    same: 'This finishing is already saved with the same way of charging.',
    read: (body) => ({
      name: words(body.name, 'finishing name'),
      charged_per: ['order', 'sheet', 'piece'].includes(body.chargedPer) ? body.chargedPer : fail('Select what the finishing is charged per.'),
      rate: amount(body.rate, 'rate'),
    }),
    show: (row) => ({ name: row.name, chargedPer: row.charged_per, rate: row.rate }),
  },
};

const mapRate = (kind, row) => ({
  id: row.id, ...KINDS[kind].show(row), active: row.active !== false, updatedBy: row.updated_by || '', updatedAt: row.updated_at || '',
});

/** ready is false until the migration has run. */
async function listRates() {
  try {
    const kinds = Object.keys(KINDS);
    const lists = await Promise.all(kinds.map((kind) => readAll(KINDS[kind].table)));
    return { ready: true, ...Object.fromEntries(kinds.map((kind, i) => [kind, lists[i].map((row) => mapRate(kind, row))])) };
  } catch (error) {
    if (isMissingTable(error)) return { ready: false, materials: [], printing: [], finishing: [] };
    throw error;
  }
}

async function saveRate(kind, rateId, body, by) {
  const type = Object.hasOwn(KINDS, kind) ? KINDS[kind] : fail('Not found', 404);
  const row = { ...(await type.read(body)), active: truthy(body.active, true), updated_by: by, updated_at: new Date().toISOString() };
  const table = supabase.from(type.table);
  const { data, error } = await (rateId
    ? table.update(row).eq('id', rateId)
    : table.insert({ id: id('rate'), ...row })).select('*');
  if (error?.code === '23505') fail(type.same, 409);
  if (isMissingTable(error)) fail('Run the database migration first. Then the rates can be saved.', 409);
  if (error) throw error;
  if (!data.length) fail('This rate is not there any more. Reload the page.', 404);
  return mapRate(kind, data[0]);
}

module.exports = { listRates, saveRate };
