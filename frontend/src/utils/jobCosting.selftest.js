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
eq(jobForSave(jobFromSaved(saved)), saved, 'edit and save again');

const order = { id: 'o1', orderId: 'ORD-1', products: [{ ...saved, costing: { ...saved.costing, materials: [{ ...saved.costing.materials[0], sheets: 110, taken: 60 }] } }] };
eq(openJobMaterials(order).map((m) => m.missing), [50], 'sheets still needed');
eq(outsideServices([order]).map((s) => [s.service, s.vendorName, s.orderId]), [['Binding', 'Binder', 'ORD-1']], 'outside services');
console.log('job costing self-test passed');
