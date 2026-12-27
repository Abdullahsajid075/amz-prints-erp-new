/** The items of an order or a quotation: print jobs and direct sales. */
import { tracksInventory } from './inventoryTrack.js';
import { isJobLine, jobForSave, jobFromSaved, jobProblem, jobTotals } from './jobCosting.js';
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

export const lineAmount = (line) => (isJobLine(line)
  ? jobTotals(line.costing, line.quantity).price
  : Number(((Number(line.quantity) || 0) * (Number(line.rate) || 0)).toFixed(2)));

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
  return { ...line, quantity: 1, rate: lineAmount({ ...line, quantity }), size: '', material: '', notes: described, description: described };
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
    const line = {
      _key: key('p'),
      name: p.name || '',
      productId: p.productId || '',
      variationId: p.variationId || '',
      variationName: p.variationName || '',
      options: p.options || [],
      sku: p.sku || '',
      quantity: Number(p.quantity) || 1,
      rate: Number(p.rate) || 0,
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
  return sales.every((line) => catalogProductFor(line, catalog)) ? '' : 'Select the product on every direct sale item';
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
    rate: Number(sent.rate) || 0,
    size: sent.size || '',
    material: sent.material || '',
    sku: sent.sku || '',
    notes: service ? note : (sent.notes || ''),
    description: service ? note : '',
    productType: service ? 'Service' : 'Product',
    backorder: tracked ? (stock <= 0 ? quantity : Math.max(0, quantity - stock)) : 0,
  };
}
