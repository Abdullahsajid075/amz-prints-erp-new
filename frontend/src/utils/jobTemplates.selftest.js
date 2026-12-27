import { emptyJob, jobForSave, jobFromSaved, jobTotals } from './jobCosting.js';
import { jobFromTemplate, matchRows, rowsBehind, scaleCosting, templateRows } from './jobTemplates.js';

const eq = (actual, expected, message) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

const job = {
  ...emptyJob(),
  name: 'Brochure, 8 pages',
  size: 'A5',
  quantity: '500',
  costing: {
    version: 2,
    discount: 100,
    finalPrice: null,
    materials: [
      { productId: 'paper', name: 'Paper', unit: 'own', stocked: true, sheetsPerPack: 1, sheetsPerPiece: '10', rate: 900, cost: 650 },
      { productId: 'print', name: 'Print', unit: 'own', stocked: false, sheetsPerPack: 1, sheetsPerPiece: 1000, rate: 12, cost: 0 },
      { productId: '', name: '' },
    ],
    services: [
      { name: 'Binding', basis: 'job', quantity: 500, rate: 8, outside: true, vendorId: 'v1', vendorName: 'Binder', vendorRate: 5 },
      { name: 'Designing', basis: 'job', quantity: 1, rate: 1500 },
      { name: 'Gone', basis: 'job', quantity: 500, rate: 1 },
    ],
  },
};
const rows = templateRows(job);
eq([rows.materials.map((r) => r.quantity), rows.services.map((r) => [r.quantity, r.fixed])], [[10, 1000], [[500, false], [1, true], [500, false]]], 'rows to save');

const template = { name: 'Brochure', note: job.name, size: 'A5', quantity: 500, ...rows };
const prices = {
  priceMaterial: (m) => ({ rate: m.productId === 'paper' ? 1000 : 0, cost: 0 }),
  priceService: (s) => (s.name === 'Gone' ? null : { rate: s.rate }),
};
const made = jobFromTemplate(template, { ...emptyJob(), quantity: '1000' }, prices);
const amounts = (costing) => [costing.materials.map((m) => m.sheetsPerPiece), costing.services.map((s) => s.quantity)];
eq(made.gone, ['Gone'], 'a deleted service is left out and named');
eq([made.job.name, made.job.size, made.job.quantity], ['Brochure, 8 pages', 'A5', '1000'], 'note and size filled in');
eq(amounts(made.job.costing), [[20, 2000], [1000, 1]], 'amounts for twice the quantity');
eq([made.job.costing.materials[0].rate, made.job.costing.materials[1].rate, made.job.costing.discount], [1000, 12, 0], 'today\'s rate, else the saved one, and no discount');
eq(jobTotals(made.job.costing, 1000).price, 20000 + 24000 + 8000 + 1500, 'price');

eq(amounts(scaleCosting(made.job.costing, 33)), [[0.66, 66], [33, 1]], 'part of a pack');
eq(amounts(scaleCosting(scaleCosting(made.job.costing, 33), '')), [[0.66, 66], [33, 1]], 'an empty quantity changes nothing');
eq(amounts(scaleCosting(scaleCosting(made.job.costing, 33), 500)), [[10, 1000], [500, 1]], 'no rounding builds up');
eq(jobFromTemplate(template, { ...emptyJob(), name: 'Mine' }, prices).job.name, 'Mine', 'a typed note stays');
eq(jobFromTemplate(template, emptyJob(), prices).job.quantity, 500, 'the saved quantity when none is typed');
const booked = jobFromSaved(jobForSave(made.job));
eq(rowsBehind({ ...booked, quantity: 500 }), false, 'a saved job follows by itself');
eq(amounts(scaleCosting(booked.costing, 500)), [[10, 1000], [500, 1]], 'also after it was booked and opened again');

const typed = jobFromSaved(jobForSave(job));
eq([rowsBehind(typed), rowsBehind({ ...typed, quantity: '' }), rowsBehind({ ...typed, quantity: 1000 })], [false, false, true], 'typed rows wait to be asked');
eq(amounts(matchRows({ ...typed, quantity: 1000 }).costing), [[20, 2000], [1000, 1, 1000]], 'and then match the new quantity');

console.log('jobTemplates selftest passed');
