/** The items of an order or a quotation: print jobs and direct sales. */
import { tracksInventory } from './inventoryTrack.js';
import { isJobLine, jobForSave, jobFromSaved, jobProblem, jobTotals, priceJob } from './jobCosting.js';
import { productStock } from './purchaseNeeds.js';

let serial = 0;
const key = (kind) => `${kind}_${Date.now()}_${serial += 1}`;

export const emptyProduct = () => ({
  _key: key('p'),
  productId: '',
  variationId: '',
  variationName: '',
  name: '',
  quantity: 1,
  rate: 0,
  size: '',
  material: '',
  notes: '',
  description: '',
  productType: 'Product',
});

const money = (value) => Number((Number(value) || 0).toFixed(2));

/** What the line costs before its discount. */
export const lineBefore = (line) => {
  if (!isJobLine(line)) return money((Number(line.quantity) || 0) * (Number(line.rate) || 0));
  const totals = jobTotals(line.costing, line.quantity);
  return totals.hasFinal ? totals.price : totals.calculated;
};

/**
 * The rupees taken off a line. A direct sale on the form keeps them in `lineDiscount`, next to the
 * full rate. Once saved, `rate` is what the customer pays and `discount` only tells staff about it.
 */
export const lineDiscount = (line) => (isJobLine(line)
  ? jobTotals(line.costing, line.quantity).discount
  : money(Math.min(Math.max(0, Number(line.lineDiscount) || 0), lineBefore(line))));

export const lineAmount = (line) => money(lineBefore(line) - lineDiscount(line));

/** The rate after the discount, as invoices and slips show it. */
export const lineRate = (line) => {
  const quantity = Number(line.quantity) || 0;
  return !isJobLine(line) && lineDiscount(line) > 0 && quantity > 0 ? lineAmount(line) / quantity : Number(line.rate) || 0;
};

export const linesDiscount = (lines) => money(lines.reduce((total, line) => total + lineDiscount(line), 0));

/** Shares one discount over all the lines by their price, so each line and its invoice row stay right. */
export function shareDiscount(lines, value) {
  const open = (line) => !line.ask && !(isJobLine(line) && jobTotals(line.costing, line.quantity).hasFinal);
  let price = money(lines.filter(open).reduce((total, line) => total + lineBefore(line), 0));
  let left = Math.min(Math.max(0, money(value)), price);
  // Whole rupees when the discount is one. Rounded up, so the last line never has to take more than its price.
  const parts = Number.isInteger(left) ? 1 : 100;
  return lines.map((line) => {
    if (!open(line)) return line;
    const before = lineBefore(line);
    const share = price > 0 ? Math.min(before, left, Math.ceil(((left * before) / price) * parts - 1e-6) / parts) : 0;
    left = money(left - share);
    price = money(price - before);
    return isJobLine(line)
      ? priceJob({ ...line, costing: { ...line.costing, discount: share } })
      : { ...line, lineDiscount: share, amountInput: undefined };
  });
}

export const linesTotal = (lines) => Number(lines.reduce((total, line) => total + lineAmount(line), 0).toFixed(2));

export const itemTitle = (line) => (line.ask ? 'Not chosen yet' : line.name || (isJobLine(line) ? 'Print job' : 'Direct sale'));

/** The catalog product of a line; lines saved without an id are found by name. */
export function catalogProductFor(line, catalog = []) {
  const byId = line.productId && catalog.find((p) => String(p.id) === String(line.productId));
  return byId || catalog.find((p) => String(p.name).toLowerCase() === String(line.name || '').toLowerCase());
}

export function isServiceLine(line, catalog = []) {
  if (String(line?.productType || '').toLowerCase() === 'service') return true;
  const p = catalog.find((x) => String(x.id) === String(line?.productId || ''));
  return String(p?.productType || '').toLowerCase() === 'service';
}

/** A service as one charge. Its quantity, if it had one, moves to the description so the total stays the same. */
function oneCharge(line) {
  const quantity = Number(line.quantity) || 1;
  const note = line.description || line.notes || '';
  const described = quantity === 1 ? note : [`Quantity ${quantity}`, note].filter(Boolean).join(', ');
  return { ...line, quantity: 1, rate: lineBefore({ ...line, quantity }), size: '', material: '', notes: described, description: described };
}

/**
 * Saved lines made ready for editing. An order takes a service as one charge;
 * a quotation (countServices) keeps its quantity and rate as they were offered.
 */
export function linesFromSaved(products, { countServices = false } = {}) {
  if (!Array.isArray(products) || !products.length) return [emptyProduct()];
  return products.map((p) => {
    if (isJobLine(p)) return { ...jobFromSaved(p), _key: key('job') };
    const service = String(p.productType || (String(p.name || '').toLowerCase().includes('service') ? 'Service' : 'Product')).toLowerCase() === 'service';
    const discount = Math.max(0, Number(p.discount) || 0);
    const rate = (Number(p.rate) || 0) + discount / (Number(p.quantity) || 1);
    const line = {
      _key: key('p'),
      name: p.name || '',
      productId: p.productId || '',
      variationId: p.variationId || '',
      variationName: p.variationName || '',
      options: p.options || [],
      sku: p.sku || '',
      quantity: Number(p.quantity) || 1,
      rate: discount ? Number(rate.toFixed(6)) : rate,
      lineDiscount: discount,
      size: p.size || '',
      material: p.material || '',
      notes: p.notes || '',
      description: p.description || (service ? (p.notes || '') : ''),
      productType: service ? 'Service' : 'Product',
    };
    return service && !countServices ? oneCharge(line) : line;
  });
}

/** What stops the lines from being saved, or ''. */
export function linesProblem(lines, catalog = []) {
  if (lines.some((p) => p.ask)) return 'Choose Print job or Direct sale for the item';
  const sales = lines.filter((p) => !isJobLine(p));
  if (sales.length && !catalog.length) return 'Add a product to the catalog first';
  const problem = lines.filter(isJobLine).map(jobProblem).find(Boolean);
  if (problem) return problem;
  if (!sales.every((line) => catalogProductFor(line, catalog))) return 'Select the product on every direct sale item';
  const over = sales.find((line) => Number(line.lineDiscount) > lineBefore(line));
  return over ? `${over.name}: the discount is more than the price` : '';
}

/** The line sent to the server, without screen-only fields. */
export function lineForSave(line, catalog = [], { countServices = false } = {}) {
  if (isJobLine(line)) return jobForSave(line);
  const service = isServiceLine(line, catalog);
  const sent = service && !countServices ? oneCharge(line) : line;
  const product = catalog.find((x) => String(x.id) === String(line.productId || ''));
  const quantity = Number(sent.quantity) || 0;
  const stock = product ? productStock(product, line.variationId) : 0;
  const tracked = product && !service && tracksInventory(product);
  const note = sent.description || sent.notes || '';
  return {
    productId: sent.productId || '',
    variationId: sent.variationId || '',
    variationName: sent.variationName || '',
    options: sent.options || [],
    name: sent.name || '',
    quantity,
    rate: lineRate(sent),
    ...(lineDiscount(sent) > 0 ? { discount: lineDiscount(sent) } : {}),
    size: sent.size || '',
    material: sent.material || '',
    sku: sent.sku || '',
    notes: service ? note : (sent.notes || ''),
    description: service ? note : '',
    productType: service ? 'Service' : 'Product',
    backorder: tracked ? (stock <= 0 ? quantity : Math.max(0, quantity - stock)) : 0,
  };
}
