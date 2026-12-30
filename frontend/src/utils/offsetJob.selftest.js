import { emptyJob, jobForSave, jobFromSaved, jobProblem, jobTotals } from './jobCosting.js';
import { jobFromTemplate, rowsBehind, templateRows } from './jobTemplates.js';
import { offsetFormFor, putOffsetRate } from './offsetJob.js';
import { DEFAULT_COLOUR_PLATE_COSTS, DEFAULT_REAM_RATES, calculateFullCost } from './printingCostEngine.js';

const eq = (got, want, label) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${label}: ${JSON.stringify(got)} is not ${JSON.stringify(want)}`);
};
const rates = { rates: DEFAULT_REAM_RATES, plateCosts: DEFAULT_COLOUR_PLATE_COSTS, profitPct: 20 };

const empty = { ...emptyJob(), name: 'Flyer', quantity: 1000 };
const form = { ...offsetFormFor(empty, undefined, rates), sides: '2', miscCost: 500, printWidth: 4.25 };
const result = calculateFullCost(form);
const job = putOffsetRate(empty, -1, form, result);
eq(jobTotals(job.costing, 1000).price, result.customerRate, 'the customer rate is the price of the job');
eq(jobProblem(job), '', 'ready to save');

// Another quantity is not saved with the old rate, and is calculated again, not multiplied.
const more = { ...job, quantity: 2000 };
eq(/calculate it again/i.test(jobProblem(more)), true, 'old rate noticed');
const again = offsetFormFor(more, more.costing.services[0], rates);
eq([again.quantity, again.sides, again.miscCost], [2000, '2', 500], 'same job, new quantity');
const next = putOffsetRate(more, 0, again, calculateFullCost(again));
eq([next.costing.services.length, jobProblem(next)], [1, ''], 'the row is replaced');

// The saved row holds no cost or profit, and still opens as the same job.
const saved = jobForSave(job);
eq(Object.keys(saved.costing.services[0]).includes('offsetForm'), false, 'the calculation stays on the screen');
eq(/7600|3000/.test(JSON.stringify(saved.costing.services[0].offset)), false, 'no rates in the saved row');
const opened = jobFromSaved(saved);
const reopened = offsetFormFor(opened, opened.costing.services[0], rates);
eq(calculateFullCost({ ...reopened, miscCost: 500 }).customerRate, result.customerRate, 'the same rate after saving');
eq(rowsBehind({ ...opened, quantity: 5000 }), false, 'an offset row is not multiplied');

// A saved job for another quantity asks for a new calculation.
const template = { name: 'Flyer', quantity: 1000, ...templateRows(job) };
const used = jobFromTemplate(template, { ...emptyJob(), name: 'Flyer', quantity: 3000 }, { priceMaterial: () => null, priceService: (s) => ({ rate: s.rate }) }).job;
eq([used.costing.services[0].quantity, /calculate it again/i.test(jobProblem(used))], [1, true], 'saved job');

// Inside pages: 4 prints for each book stay 4 for each book.
const book = putOffsetRate({ ...empty, quantity: 50 }, -1, { ...form, quantity: 200 }, result);
eq(offsetFormFor({ ...book, quantity: 100 }, book.costing.services[0], rates).quantity, 400, 'prints follow the job');
console.log('offset job ok');
