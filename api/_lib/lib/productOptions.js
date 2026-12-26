/**
 * Product variations: groups such as "Size" or "Lamination", each with choices.
 *
 * They are kept in the products.variations column as one flat list, one row per
 * choice, because stock, purchases and barcodes already find a choice there by id.
 * A row without `groupId` was saved before groups existed: those rows are one
 * required group whose prices replace the product's price.
 *
 * Group: { id, name, type, required, full, stock, choices: [{ id, name, price, ... }] }
 *   type   how it is chosen: select, list, buttons, color (one choice) or check (any number)
 *   full   the choice's price replaces the product's price; otherwise it is added to it
 *   stock  on-hand is counted for each choice
 *
 * priceChoices and defaultChoices also run in the website's browser script
 * (websiteCatalogSync.js), so they use only what is passed to them.
 * frontend/src/utils/productOptions.js holds the same sums; the test compares them.
 */
const { num } = require('./util');

const OPTION_TYPES = ['select', 'list', 'buttons', 'color', 'check'];
const OLD_GROUP_ID = 'main';
const MAX_GROUPS = 10;
const MAX_CHOICES = 60;
// Joins the product id and the chosen ids where only one id can be passed, as in the website's cart.
const SEPARATOR = '~';

const text = (value, max = 120) => String(value ?? '').trim().slice(0, max);
const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });
const rowsOf = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : []);
const isGrouped = (rows) => rowsOf(rows).some((row) => row.groupId);

function defaultChoices(groups) {
  return (groups || []).filter((group) => group.required && group.choices.length).map((group) => group.choices[0].id);
}

function priceChoices(base, groups, ids) {
  let price = Number(base) || 0;
  let extra = 0;
  (groups || []).forEach((group) => {
    group.choices.forEach((choice) => {
      if (ids.indexOf(choice.id) < 0) return;
      const amount = Number(choice.price) || 0;
      if (!group.full) extra += amount;
      else if (amount > 0) price = amount;
    });
  });
  return Math.round((price + extra) * 100) / 100;
}

function groupsFromRows(rows) {
  const groups = [];
  rowsOf(rows).forEach((row, index) => {
    const id = String(row.groupId || OLD_GROUP_ID);
    let group = groups.find((item) => item.id === id);
    if (!group) {
      const old = !row.groupId;
      const type = OPTION_TYPES.includes(row.groupType) ? row.groupType : 'select';
      group = {
        id,
        name: old ? 'Variation' : text(row.groupName),
        type,
        required: old || row.required === true,
        full: old || row.full === true,
        stock: old || row.stockGroup === true,
        choices: [],
      };
      groups.push(group);
    }
    group.choices.push({
      id: String(row.id || `var_${index + 1}`),
      name: text(row.name || [row.size, row.color, row.material].filter(Boolean).join(' / ') || row.sku),
      price: Math.max(0, num(row.price)),
      size: text(row.size),
      color: text(row.color),
      material: text(row.material),
      sku: text(row.sku),
      image: String(row.image || ''),
      stock: num(row.stock),
    });
  });
  return groups;
}

/** Checks what the product form sent and turns it into the rows that are saved. */
function rowsFromGroups(raw) {
  const groups = rowsOf(raw);
  if (groups.length > MAX_GROUPS) throw badRequest(`A product can have up to ${MAX_GROUPS} variations.`);
  const ids = new Set();
  const useId = (value) => {
    const id = String(value || '');
    if (!/^[a-z0-9_-]{1,60}$/i.test(id) || ids.has(id)) throw badRequest('A variation was saved wrongly. Remove it and add it again.');
    ids.add(id);
    return id;
  };
  const only = { full: '', stock: '' };
  return groups.flatMap((group) => {
    const name = text(group.name);
    if (!name) throw badRequest('Write a name for every variation, such as Size.');
    const groupType = OPTION_TYPES.includes(group.type) ? group.type : 'select';
    const single = groupType !== 'check';
    const required = group.required === true;
    const choices = rowsOf(group.choices);
    if (!choices.length) throw badRequest(`${name}: add at least one choice.`);
    if (choices.length > MAX_CHOICES) throw badRequest(`${name}: up to ${MAX_CHOICES} choices are allowed.`);
    const full = single && group.full === true;
    const stockGroup = single && required && group.stock === true;
    if (full && only.full) throw badRequest(`Only one variation can hold the full price: ${only.full} or ${name}.`);
    if (stockGroup && only.stock) throw badRequest(`Stock can be counted by one variation only: ${only.stock} or ${name}.`);
    if (full) only.full = name;
    if (stockGroup) only.stock = name;
    const groupId = useId(group.id);
    return choices.map((choice) => {
      const label = text(choice.name);
      if (!label) throw badRequest(`${name}: write a name for every choice.`);
      const price = choice.price === '' || choice.price == null ? 0 : Number(choice.price);
      if (!Number.isFinite(price) || price < 0 || price > 100000000) throw badRequest(`${name}: enter a valid price for ${label}.`);
      return {
        id: useId(choice.id),
        name: label,
        price,
        size: text(choice.size),
        color: text(choice.color),
        material: text(choice.material),
        sku: text(choice.sku),
        image: String(choice.image || '').trim().slice(0, 4096),
        stock: num(choice.stock),
        groupId,
        groupName: name,
        groupType,
        required,
        full,
        stockGroup,
      };
    });
  });
}

/**
 * The rows to save for a product. A browser still open on the older ERP sends only
 * the old flat list; that must not wipe groups made on the new form.
 */
function variationRowsFromBody(body, existingRows) {
  if (Array.isArray(body.optionGroups)) return rowsFromGroups(body.optionGroups);
  if (isGrouped(existingRows)) return rowsOf(existingRows);
  return rowsOf(body.variations);
}

/** What a product shows for its saved rows: the groups, the stock choices and the price it starts at. */
function optionView(rows, { rate, salePrice }) {
  const optionGroups = groupsFromRows(rows);
  const base = salePrice > 0 ? salePrice : rate;
  const defaults = defaultChoices(optionGroups);
  const stockGroup = optionGroups.find((group) => group.stock);
  const old = !isGrouped(rows);
  return {
    optionGroups,
    // Purchases, barcodes and price tags know only the choices that hold stock.
    variations: old ? rowsOf(rows) : (stockGroup ? stockGroup.choices : []).map((choice) => ({
      ...choice,
      price: priceChoices(base, optionGroups, [choice.id, ...defaults.filter((id) => !stockGroup.choices.some((c) => c.id === id))]),
    })),
    effectivePrice: priceChoices(base, optionGroups, defaults),
    regularPrice: priceChoices(rate, optionGroups, defaults),
  };
}

const joinSelection = (productId, ids) => [productId, ...ids].join(SEPARATOR);

function splitSelection(value) {
  const [productId, ...choiceIds] = String(value || '').split(SEPARATOR);
  return { productId, choiceIds: choiceIds.filter(Boolean) };
}

/**
 * The order line for a product with these choices, priced here and never by the browser.
 * With no choices at all (a quick "add to cart") the required groups take their first choice.
 */
function lineForSelection(product, choiceIds = []) {
  const groups = product.optionGroups || [];
  const wanted = choiceIds.length ? [...new Set(choiceIds)] : defaultChoices(groups);
  const options = [];
  groups.forEach((group) => {
    const picked = group.choices.filter((choice) => wanted.includes(choice.id));
    if (group.required && !picked.length) throw badRequest(`${product.name}: select ${group.name}.`);
    if (group.type !== 'check' && picked.length > 1) throw badRequest(`${product.name}: select one ${group.name}.`);
    picked.forEach((choice) => options.push({ id: choice.id, group: group.name, name: choice.name, stock: group.stock }));
  });
  if (options.length !== wanted.length) throw badRequest(`${product.name}: a selected option is no longer available. Select it again.`);
  const ids = options.map((option) => option.id);
  const variationName = options.map((option) => option.name).join(', ');
  return {
    name: variationName ? `${product.name} — ${variationName}` : product.name,
    variationId: options.find((option) => option.stock)?.id || '',
    variationName,
    options: options.map(({ id, group, name }) => ({ id, group, name })),
    rate: priceChoices(product.salePrice > 0 ? product.salePrice : product.rate, groups, ids),
  };
}

const COSTS_KEY = 'product_costs';

/** Purchase prices by product id, kept in settings and given to staff only. */
function productCosts(settings) {
  const saved = settings && settings[COSTS_KEY];
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

module.exports = {
  COSTS_KEY,
  OPTION_TYPES,
  defaultChoices,
  groupsFromRows,
  joinSelection,
  lineForSelection,
  optionView,
  priceChoices,
  productCosts,
  rowsFromGroups,
  splitSelection,
  variationRowsFromBody,
};
