/**
 * An offset job on an order or a quotation. The Cost Calculator's customer rate becomes one service
 * row of the print job. The row remembers what was calculated, without any cost or profit, so a
 * changed quantity is noticed and the job can be calculated again.
 */
import { applyColourPlateCost, applyPaperSelection, defaultFullForm } from './printingCostEngine.js';
import { emptyService, priceJob } from './jobCosting.js';

const count = (value) => Math.max(0, Number(value) || 0);

const specsOf = (form, per) => ({
  per: count(per),
  quantity: count(form.quantity),
  width: count(form.finishedWidth),
  height: count(form.finishedHeight),
  cutWidth: count(form.printWidth),
  cutHeight: count(form.printHeight),
  unit: form.unit,
  category: form.paperCategory,
  sheet: form.paperSizeId,
  gsm: String(form.paperGsm),
  quality: form.paperQuality,
  colour: String(form.colour),
  sides: String(form.sides),
  wastage: count(form.wastagePct),
  margin: count(form.margin),
});

export const offsetTitle = (form) => [
  `Offset printing: ${form.paperType || 'Paper'} ${form.paperSizeId}`,
  /^\d+$/.test(form.paperGsm) ? `${form.paperGsm} gsm` : '',
  `${form.colour} colour`,
  String(form.sides) === '2' ? 'both sides' : 'one side',
].filter(Boolean).join(', ');

/** The calculator filled in for a job: again for a row that has a rate, or new. Paper and plates get today's rates. */
export function offsetFormFor(job, row, { rates, plateCosts, profitPct }) {
  const blank = defaultFullForm(rates, plateCosts, profitPct);
  const jobQuantity = count(job.quantity);
  const specs = row?.offset;
  if (!specs) return { ...blank, quantity: jobQuantity || blank.quantity };
  // Two inside pages for each book stay two for each book.
  const quantity = specs.per > 0 && jobQuantity > 0 ? Math.ceil((specs.quantity * jobQuantity) / specs.per - 1e-6) : specs.quantity;
  if (row.offsetForm) return { ...row.offsetForm, quantity };
  const form = applyPaperSelection({ ...blank, colour: specs.colour, sides: specs.sides }, rates, {
    paperCategory: specs.category, paperSizeId: specs.sheet, paperGsm: specs.gsm, paperQuality: specs.quality,
  });
  return {
    ...applyColourPlateCost(form, plateCosts, specs.colour),
    quantity,
    unit: specs.unit,
    finishedWidth: specs.width,
    finishedHeight: specs.height,
    printWidth: specs.cutWidth || specs.width,
    printHeight: specs.cutHeight || specs.height,
    wastagePct: specs.wastage,
    margin: specs.margin,
  };
}

/** The job with the calculated rate, in the row at `index` or in a new one. */
export function putOffsetRate(job, index, form, result) {
  const quantity = count(job.quantity) || count(form.quantity);
  const old = job.costing.services[index];
  const row = {
    ...(old || emptyService()),
    name: offsetTitle(form),
    basis: 'job',
    quantity: 1,
    rate: result.customerRate,
    offset: specsOf(form, quantity),
    offsetForm: form,
  };
  const services = old
    ? job.costing.services.map((s, i) => (i === index ? row : s))
    : [...job.costing.services.filter((s) => String(s.name || '').trim()), row];
  return priceJob({
    ...job,
    quantity,
    name: String(job.name || '').trim() ? job.name : [form.productName, form.jobName].filter(Boolean).join(', '),
    size: job.size || `${form.finishedWidth} x ${form.finishedHeight} ${form.unit}`,
    costing: { ...job.costing, materials: job.costing.materials.filter((m) => m.productId), services },
  });
}
