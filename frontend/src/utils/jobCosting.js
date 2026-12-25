/**
 * Sums for a custom job on an order: the customer sees a note, staff see the materials
 * and services behind it. The server does the same sums in api/_lib/lib/jobCosting.js;
 * no imports here, so its test can load this file and compare the two.
 */

export const SERVICE_BASES = [
  { value: 'job', label: 'whole job' },
  { value: 'piece', label: 'per piece' },
  { value: 'sheet', label: 'per sheet' },
];

export const COMMON_SERVICES = ['Printing', 'Binding', 'Designing', 'Lamination', 'Cutting', 'Creasing', 'Delivery'];

const positive = (value) => Math.max(0, Number(value) || 0);
const money = (value) => Number((Number(value) || 0).toFixed(2));
let serial = 0;
const key = () => `r_${Date.now()}_${serial += 1}`;

export const emptyMaterial = () => ({
  _key: key(), productId: '', variationId: '', name: '', sheetsPerPack: '', sheetsPerPiece: '', extraSheets: '', rate: 0, cost: 0, taken: 0,
});

export const emptyService = (name = '') => ({
  _key: key(), name, basis: 'job', rate: 0, outside: false, vendorId: '', vendorName: '', vendorRate: 0,
});

export const emptyCosting = () => ({ materials: [emptyMaterial()], services: [emptyService()], finalPrice: null });

export const emptyJob = () => ({
  productId: `calc_${key()}`,
  productType: 'Product',
  name: '',
  quantity: 1,
  rate: 0,
  size: '',
  notes: '',
  costing: emptyCosting(),
});

export function isJobLine(line) {
  return !!line && !!line.costing && typeof line.costing === 'object';
}

export function sheetsFor(material, quantity) {
  return Math.ceil(positive(material?.sheetsPerPiece) * positive(quantity) + positive(material?.extraSheets) - 1e-6);
}

export function jobTotals(costing, quantity) {
  const materials = (costing?.materials || []).map((m) => {
    const sheets = m.productId ? sheetsFor(m, quantity) : 0;
    return { ...m, sheets, amount: money(sheets * positive(m.rate)), costAmount: money(sheets * positive(m.cost)) };
  });
  const sheets = materials.reduce((sum, m) => sum + m.sheets, 0);
  const services = (costing?.services || []).map((s) => {
    const count = s.basis === 'piece' ? positive(quantity) : s.basis === 'sheet' ? sheets : 1;
    return {
      ...s,
      amount: money(positive(s.rate) * count),
      vendorTotal: s.outside ? money(positive(s.vendorRate) * count) : 0,
    };
  });
  const sum = (rows, field) => money(rows.reduce((total, row) => total + row[field], 0));
  const materialAmount = sum(materials, 'amount');
  const serviceAmount = sum(services, 'amount');
  const calculated = money(materialAmount + serviceAmount);
  const hasFinal = costing?.finalPrice != null && costing.finalPrice !== '';
  const price = hasFinal ? money(positive(costing.finalPrice)) : calculated;
  const materialCost = sum(materials, 'costAmount');
  const vendorCost = sum(services, 'vendorTotal');
  return {
    materials,
    services,
    sheets,
    materialAmount,
    serviceAmount,
    calculated,
    hasFinal,
    price,
    materialCost,
    vendorCost,
    ownCost: money(materialCost + vendorCost),
    profit: money(price - materialCost - vendorCost),
    costMissing: materials.some((m) => m.sheets > 0 && !(positive(m.cost) > 0)),
  };
}

/** The job with its rate worked out again; call it after any change. */
export function priceJob(job) {
  const quantity = positive(job.quantity);
  const { price } = jobTotals(job.costing, quantity);
  return { ...job, rate: quantity > 0 ? price / quantity : 0 };
}

/** What stops a job from being saved, or ''. */
export function jobProblem(job) {
  if (!String(job?.name || '').trim()) return 'Write the note the customer will see on the custom job';
  if (!(Number(job.quantity) > 0)) return `${job.name}: enter the quantity`;
  for (const m of job.costing?.materials || []) {
    if (m.productId) {
      if (!(Number(m.sheetsPerPack) > 0)) return `${job.name}: enter how many sheets are in one pack of ${m.name}`;
      if (!(sheetsFor(m, job.quantity) > 0)) return `${job.name}: enter how many sheets of ${m.name} are used`;
    } else if (positive(m.sheetsPerPiece) || positive(m.extraSheets)) {
      return `${job.name}: select the paper or material`;
    }
  }
  for (const s of job.costing?.services || []) {
    const name = String(s.name || '').trim();
    if (!name && (positive(s.rate) || s.outside)) return `${job.name}: write the name of the service`;
    if (name && s.outside && !s.vendorId) return `${job.name}: select the vendor who does ${name}`;
  }
  if (!(jobTotals(job.costing, job.quantity).price > 0)) return `${job.name}: add material, services or a final price`;
  return '';
}

/** The order line sent to the server, without empty rows and screen-only fields. */
export function jobForSave(job) {
  const costing = job.costing || {};
  return {
    productId: job.productId,
    productType: 'Product',
    name: String(job.name || '').trim(),
    quantity: positive(job.quantity),
    rate: priceJob(job).rate,
    size: job.size || '',
    material: '',
    notes: job.notes || '',
    costing: {
      materials: (costing.materials || []).filter((m) => m.productId).map(({ _key, ...m }) => m),
      services: (costing.services || []).filter((s) => String(s.name || '').trim()).map(({ _key, ...s }) => s),
      finalPrice: costing.finalPrice === '' ? null : costing.finalPrice ?? null,
    },
  };
}

/** A saved order line made ready for editing. */
export function jobFromSaved(line) {
  const rows = (list) => (Array.isArray(list) ? list : []).map((row) => ({ ...row, _key: key() }));
  return {
    ...line,
    costing: {
      materials: rows(line.costing.materials),
      services: rows(line.costing.services),
      finalPrice: line.costing.finalPrice ?? null,
    },
  };
}

/** Material rows of an order's jobs that stock has not covered yet. */
export function openJobMaterials(order) {
  return (Array.isArray(order?.products) ? order.products : []).filter(isJobLine).flatMap((line) => (
    (line.costing.materials || []).map((m) => ({ ...m, missing: Math.max(0, (Number(m.sheets) || 0) - (Number(m.taken) || 0)) }))
  )).filter((m) => m.missing > 0);
}

/** Services on open orders that a vendor does for us. */
export function outsideServices(orders = [], isOpen = () => true) {
  return (Array.isArray(orders) ? orders : []).filter(isOpen).flatMap((order) => (
    (Array.isArray(order.products) ? order.products : []).filter(isJobLine).flatMap((line, i) => (
      (line.costing.services || []).filter((s) => s.outside).map((s, j) => ({
        key: `outside:${order.id}:${i}:${j}`,
        orderId: order.orderId || order.id,
        id: order.id,
        customerName: order.customerName || '',
        jobName: line.name || '',
        service: s.name,
        vendorId: s.vendorId || '',
        vendorName: s.vendorName || 'Vendor',
        vendorTotal: Number(s.vendorTotal) || 0,
        deliveryDate: order.deliveryDate || '',
      }))
    ))
  ));
}
