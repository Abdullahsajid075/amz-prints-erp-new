/**
 * Sums for a custom job on an order: the customer sees a note, staff see the materials
 * and services behind it. The server does the same sums in api/_lib/lib/jobCosting.js;
 * no imports here, so its test can load this file and compare the two.
 */

const positive = (value) => Math.max(0, Number(value) || 0);
const money = (value) => Number((Number(value) || 0).toFixed(2));
let serial = 0;
const key = () => `r_${Date.now()}_${serial += 1}`;

export const emptyMaterial = () => ({
  _key: key(), productId: '', variationId: '', name: '', unit: 'own', unitLabel: '', stocked: true, sheetsPerPack: 1, sheetsPerPiece: 1, extraSheets: 0, rate: 0, cost: 0, taken: 0,
});

export const emptyService = () => ({
  _key: key(), productId: '', name: '', basis: 'job', quantity: 1, rate: 0, outside: false, vendorId: '', vendorName: '', vendorRate: 0,
});

/** version 2: rows hold the amounts for the whole job, not per piece of the line quantity. */
export const emptyCosting = () => ({ version: 2, materials: [emptyMaterial()], services: [], discount: 0, finalPrice: null });

export const emptyJob = () => ({
  productId: `calc_${key()}`,
  productType: 'Product',
  name: '',
  quantity: '',
  rate: 0,
  size: '',
  notes: '',
  costing: emptyCosting(),
});

export function isJobLine(line) {
  return !!line && !!line.costing && typeof line.costing === 'object';
}

/** True when an offset rate was calculated for another quantity of the job than it has now. */
export const offsetBehind = (service, job) => !!service.offset && positive(job.quantity) > 0 && positive(service.offset.per) !== positive(job.quantity);

export function sheetsFor(material, quantity) {
  const total = positive(material?.sheetsPerPiece) * positive(quantity) + positive(material?.extraSheets);
  return material?.unit === 'own' ? Number(total.toFixed(3)) : Math.ceil(total - 1e-6);
}

const countFor = (costing, lineQuantity) => (costing?.version === 2 ? 1 : lineQuantity);

export function jobTotals(costing, lineQuantity) {
  const quantity = countFor(costing, lineQuantity);
  const materials = (costing?.materials || []).map((m) => {
    const sheets = m.productId ? sheetsFor(m, quantity) : 0;
    return { ...m, sheets, amount: money(sheets * positive(m.rate)), costAmount: money(sheets * positive(m.cost)) };
  });
  const sheets = materials.reduce((sum, m) => sum + m.sheets, 0);
  const services = (costing?.services || []).map((s) => {
    const count = s.basis === 'piece' ? positive(quantity) : s.basis === 'sheet' ? sheets
      : s.quantity == null ? 1 : positive(s.quantity);
    return {
      ...s,
      count,
      amount: money(positive(s.rate) * count),
      vendorTotal: s.outside ? money(positive(s.vendorRate) * count) : 0,
    };
  });
  const sum = (rows, field) => money(rows.reduce((total, row) => total + row[field], 0));
  const materialAmount = sum(materials, 'amount');
  const serviceAmount = sum(services, 'amount');
  const calculated = money(materialAmount + serviceAmount);
  const hasFinal = costing?.finalPrice != null && costing.finalPrice !== '';
  const discount = hasFinal ? 0 : money(Math.min(positive(costing?.discount), calculated));
  const price = hasFinal ? money(positive(costing.finalPrice)) : money(calculated - discount);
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
    discount,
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
  if (!(Number(job.quantity) > 0)) return `${job.name}: enter the quantity of items`;
  const count = countFor(job.costing, job.quantity);
  for (const m of job.costing?.materials || []) {
    if (m.productId) {
      if (!(Number(m.sheetsPerPack) > 0)) return `${job.name}: enter how many sheets are in one pack of ${m.name}`;
      if (!(sheetsFor(m, count) > 0)) return `${job.name}: enter the quantity of ${m.name}`;
    }
  }
  for (const s of job.costing?.services || []) {
    const name = String(s.name || '').trim();
    if (!name && (positive(s.rate) || s.outside)) return `${job.name}: select the service`;
    if (name && s.basis === 'job' && s.quantity != null && !(positive(s.quantity) > 0)) return `${job.name}: enter the quantity of ${name}`;
    if (offsetBehind(s, job)) return `${job.name}: the offset rate is for ${s.offset.per}, not ${job.quantity}. Calculate it again or type the rate`;
    if (name && s.outside && !s.vendorId) return `${job.name}: select the vendor who does ${name}`;
  }
  const totals = jobTotals(job.costing, job.quantity);
  if (totals.discount > 0 && !(totals.price > 0)) return `${job.name}: the discount must be less than ${totals.calculated}`;
  if (!(totals.price > 0)) return `${job.name}: add a product or service with its price`;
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
      ...(costing.version === 2 ? { version: 2 } : {}),
      materials: (costing.materials || []).filter((m) => m.productId).map(({ _key, ...m }) => m),
      services: (costing.services || []).filter((s) => String(s.name || '').trim()).map(({ _key, offsetForm, ...s }) => s),
      discount: positive(costing.discount),
      finalPrice: costing.finalPrice === '' ? null : costing.finalPrice ?? null,
    },
  };
}

/** A saved order line made ready for editing. Older jobs get their rows as whole-job amounts and one note line. */
export function jobFromSaved(line) {
  const old = line.costing.version !== 2;
  const { materials, services, calculated, hasFinal, discount, price } = jobTotals(line.costing, line.quantity);
  // A lower total typed by hand, as the form once allowed, is a discount now.
  const lowered = hasFinal && price < calculated;
  return {
    ...line,
    savedQuantity: line.quantity,
    ...(old ? { name: [line.name, line.notes].filter(Boolean).join(', '), notes: '' } : {}),
    costing: {
      version: 2,
      materials: materials.map(({ amount, costAmount, ...m }) => ({
        ...m, _key: key(), ...(old ? { sheetsPerPiece: m.sheets, extraSheets: 0 } : {}),
      })),
      services: services.map(({ amount, count, ...s }) => ({ ...s, _key: key(), basis: 'job', quantity: count })),
      discount: lowered ? money(calculated - price) : discount,
      finalPrice: lowered ? null : line.costing.finalPrice ?? null,
    },
  };
}

/** An order's jobs, and those the customer has not approved yet. */
export function jobApprovals(order) {
  const jobs = (Array.isArray(order?.products) ? order.products : []).filter(isJobLine);
  return { jobs, waiting: jobs.filter((job) => !job.approval) };
}

/** Material rows of an order's jobs that stock has not covered yet. */
export function openJobMaterials(order) {
  return (Array.isArray(order?.products) ? order.products : []).filter(isJobLine).flatMap((line) => (
    (line.costing.materials || []).map((m) => ({ ...m, missing: Math.max(0, (Number(m.sheets) || 0) - (Number(m.taken) || 0)) }))
  )).filter((m) => m.missing > 0 && m.stocked !== false);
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
