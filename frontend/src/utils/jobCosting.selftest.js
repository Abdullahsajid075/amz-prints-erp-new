import { emptyJob, jobForSave, jobFromSaved, jobProblem, jobTotals, openJobMaterials, outsideServices, priceJob } from './jobCosting.js';

const eq = (actual, expected, message) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

const job = {
  ...emptyJob(),
  name: 'Customized book printing',
  quantity: '5',
  costing: {
    materials: [{ _key: 'm', productId: 'p1', name: 'Photo paper', sheetsPerPack: '100', sheetsPerPiece: '20', extraSheets: '10', rate: '12', cost: 8 }],
    services: [
      { _key: 'a', name: 'Printing', basis: 'sheet', rate: 5 },
      { _key: 'b', name: 'Binding', basis: 'piece', rate: 100, outside: true, vendorId: 'v1', vendorName: 'Binder', vendorRate: 60 },
      { _key: 'c', name: 'Designing', basis: 'job', rate: 500 },
      { _key: 'd', name: '', basis: 'job', rate: 0 },
    ],
    finalPrice: null,
  },
};

const totals = jobTotals(job.costing, job.quantity);
eq([totals.sheets, totals.materialAmount, totals.serviceAmount, totals.price], [110, 1320, 1550, 2870], 'price');
eq([totals.ownCost, totals.profit], [1180, 1690], 'own cost and profit');
eq(priceJob(job).rate, 574, 'rate per piece');
eq(priceJob({ ...job, costing: { ...job.costing, finalPrice: '2500' } }).rate, 500, 'typed price');
eq(jobProblem(job), '', 'complete job');
eq(/sheets are in one pack/.test(jobProblem({ ...job, costing: { ...job.costing, materials: [{ ...job.costing.materials[0], sheetsPerPack: '' }] } })), true, 'pack size asked');
eq(/note/.test(jobProblem({ ...job, name: ' ' })), true, 'note asked');

const saved = jobForSave(job);
eq([saved.costing.services.length, saved.material, '_key' in saved.costing.materials[0]], [3, '', false], 'saved line');
const reopened = jobFromSaved({ ...saved, size: 'A4', notes: '20 pages' });
eq([reopened.name, reopened.size, reopened.notes], ['Customized book printing, 20 pages', 'A4', ''], 'one note line');
eq([jobTotals(reopened.costing, 5).price, priceJob(reopened).rate], [2870, 574], 'older job keeps its price');
eq(jobTotals(reopened.costing, 5).vendorCost, 300, 'older job keeps its vendor bill');

const own = {
  ...emptyJob(),
  name: 'Panaflex, 2 designs',
  quantity: '4',
  size: '3x5 ft',
  costing: {
    version: 2,
    materials: [{ _key: 'm', productId: 'flex', name: 'Panaflex', unit: 'own', unitLabel: 'sq ft', sheetsPerPack: 1, sheetsPerPiece: '12.5', rate: 60 }],
    services: [{ _key: 'a', productId: 's1', name: 'Designing', basis: 'job', quantity: '2', rate: 800, outside: true, vendorId: 'v1', vendorName: 'Studio', vendorRate: 300 }],
    finalPrice: null,
  },
};
const ownTotals = jobTotals(own.costing, own.quantity);
eq([ownTotals.materialAmount, ownTotals.serviceAmount, ownTotals.price, ownTotals.vendorCost], [750, 1600, 2350, 600], 'products and services at their own quantity');
eq(jobProblem(own), '', 'complete print job');
eq(/quantity of Panaflex/.test(jobProblem({ ...own, costing: { ...own.costing, materials: [{ ...own.costing.materials[0], sheetsPerPiece: '' }] } })), true, 'quantity asked');
const ownSaved = jobForSave(own);
eq([ownSaved.quantity, ownSaved.size, ownSaved.rate], [4, '3x5 ft', 587.5], 'items share the job total');
eq(jobForSave(jobFromSaved(ownSaved)).rate, 587.5, 'edit and save again');
const withDiscount = (discount, finalPrice = null) => ({ ...own, costing: { ...own.costing, discount, finalPrice } });
const discounted = jobForSave(withDiscount('350'));
eq([discounted.rate * discounted.quantity, discounted.costing.discount], [2000, 350], 'discount comes off the job total');
eq(jobTotals(jobFromSaved(discounted).costing, 4).price, 2000, 'discount is kept');
eq(/discount must be less/.test(jobProblem(withDiscount('2350'))), true, 'discount below the total');
const lower = jobFromSaved(jobForSave(withDiscount(0, '2000'))).costing;
eq([lower.discount, lower.finalPrice, jobTotals(lower, 4).price], [350, null, 2000], 'a lower typed total opens as a discount');
const higher = jobFromSaved(jobForSave(withDiscount(0, '3000'))).costing;
eq([higher.discount, jobTotals(higher, 4).price], [0, 3000], 'a higher typed total stays');
eq(/quantity of items/.test(jobProblem({ ...own, quantity: '' })), true, 'number of items asked');

const order = { id: 'o1', orderId: 'ORD-1', products: [{ ...saved, costing: { ...saved.costing, materials: [{ ...saved.costing.materials[0], sheets: 110, taken: 60 }] } }] };
eq(openJobMaterials(order).map((m) => m.missing), [50], 'sheets still needed');
eq(outsideServices([order]).map((s) => [s.service, s.vendorName, s.orderId]), [['Binding', 'Binder', 'ORD-1']], 'outside services');
console.log('job costing self-test passed');
