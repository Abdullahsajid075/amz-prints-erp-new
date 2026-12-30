/** Saved print jobs: turning a job into a saved one, and back into a job for any quantity. */
import { emptyMaterial, emptyService, jobTotals, priceJob } from './jobCosting.js';

const positive = (value) => Math.max(0, Number(value) || 0);

/**
 * One charge for a job of many pieces, such as designing, is normally the same for every quantity.
 * An offset rate is calculated again for another quantity, never multiplied.
 */
export const usuallyFixed = (service, job) => !!service.offset || positive(service.count) === 1 && positive(job.quantity) > 1;

/** The rows of a job as amounts for the whole job, without empty rows. */
export function templateRows(job) {
  const totals = jobTotals(job.costing, job.quantity);
  return {
    materials: totals.materials.filter((m) => m.productId).map((m) => ({ ...m, quantity: m.sheets, fixed: false })),
    services: totals.services.filter((s) => String(s.name || '').trim()).map((s) => ({ ...s, quantity: s.count, fixed: usuallyFixed(s, job) })),
  };
}

/** What a row needs for another quantity. Packs of stock can be part used; prints and services are counted whole. */
export function scaledAmount({ amount, per, whole }, quantity) {
  const exact = (positive(amount) * positive(quantity)) / per;
  return whole && Number.isInteger(Number(amount)) ? Math.ceil(exact - 1e-6) : Number(exact.toFixed(3));
}

/** The rows for a new job quantity. Rows typed by hand carry no `scale` and stay as they are. */
export function scaleCosting(costing, quantity) {
  if (!(positive(quantity) > 0)) return costing;
  return {
    ...costing,
    materials: costing.materials.map((m) => (m.scale ? { ...m, sheetsPerPiece: scaledAmount(m.scale, quantity) } : m)),
    services: costing.services.map((s) => (s.scale ? { ...s, quantity: scaledAmount(s.scale, quantity) } : s)),
  };
}

/** True when a booked job got another quantity and its rows, typed by hand, still belong to the old one. */
export function rowsBehind(job) {
  const { materials, services } = job.costing;
  const follows = materials.some((m) => m.productId)
    || services.some((s) => !usuallyFixed({ ...s, count: s.quantity }, { quantity: job.savedQuantity }));
  return positive(job.savedQuantity) > 0 && positive(job.quantity) > 0 && positive(job.quantity) !== positive(job.savedQuantity)
    && follows && ![...materials, ...services].some((row) => row.scale);
}

/** The change that gives such a job its rows for the new quantity; from then on they follow it. */
export function matchRows(job) {
  const per = positive(job.savedQuantity);
  const costing = scaleCosting({
    ...job.costing,
    materials: job.costing.materials.map((m) => (m.productId
      ? { ...m, scale: { amount: positive(m.sheetsPerPiece), per, whole: m.unit !== 'own' || m.stocked === false } } : m)),
    services: job.costing.services.map((s) => (usuallyFixed({ ...s, count: s.quantity }, { quantity: per })
      ? s : { ...s, scale: { amount: positive(s.quantity), per, whole: true } })),
  }, job.quantity);
  return { costing };
}

/**
 * The job made from a saved one. A note, size and quantity already typed are kept.
 * `priceMaterial` and `priceService` give today's rates for a row, or null when its product is gone.
 * Returns { job, gone }: the names in `gone` are left out.
 */
export function jobFromTemplate(template, job, { priceMaterial, priceService }) {
  const gone = [];
  const rows = (list, price, make) => list.flatMap((row) => {
    const today = price(row);
    if (!today) {
      gone.push(row.name);
      return [];
    }
    return [make(row, today)];
  });
  const scale = (row, whole) => (row.fixed || row.offset ? {} : { scale: { amount: row.quantity, per: template.quantity, whole } });
  const materials = rows(template.materials, priceMaterial, ({ quantity, fixed, ...m }, today) => ({
    ...emptyMaterial(),
    ...m,
    rate: today.rate || m.rate,
    cost: today.cost || m.cost,
    sheetsPerPiece: quantity,
    ...scale({ quantity, fixed }, m.unit !== 'own' || !m.stocked),
  }));
  const services = rows(template.services, priceService, ({ quantity, fixed, ...s }, today) => ({
    ...emptyService(), ...s, rate: today.rate || s.rate, quantity, ...scale({ quantity, fixed, offset: s.offset }, true),
  }));
  const quantity = positive(job.quantity) > 0 ? job.quantity : template.quantity;
  const costing = scaleCosting({ version: 2, materials, services, discount: 0, finalPrice: null }, quantity);
  return {
    gone,
    job: priceJob({ ...job, name: String(job.name || '').trim() ? job.name : template.note, size: job.size || template.size, quantity, costing }),
  };
}
