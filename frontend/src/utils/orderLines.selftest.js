import { emptyJob } from './jobCosting.js';
import { lineAmount, lineForSave, linesDiscount, linesFromSaved, linesProblem, linesTotal, shareDiscount } from './orderLines.js';

const eq = (actual, expected, message) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

const catalog = [
  { id: 'card', name: 'Visiting card', productType: 'Product', stock: 30 },
  { id: 'lam', name: 'Lamination', productType: 'Service' },
];
const service = { productId: 'lam', name: 'Lamination', productType: 'Service', quantity: 500, rate: 2, description: 'Matte' };
const offered = { countServices: true };

const quoted = lineForSave(linesFromSaved([service], offered)[0], catalog, offered);
eq([quoted.quantity, quoted.rate, quoted.description], [500, 2, 'Matte'], 'a quotation keeps the quantity of a service');
const ordered = lineForSave(linesFromSaved([quoted], offered)[0], catalog);
eq([ordered.quantity, ordered.rate, ordered.description], [1, 1000, 'Quantity 500, Matte'], 'an order takes it as one charge of the same total');
eq(lineForSave(linesFromSaved([ordered])[0], catalog), ordered, 'opening and saving the order again changes nothing');

const { productType, ...untyped } = service;
eq(lineAmount(lineForSave(linesFromSaved([untyped])[0], catalog)), 1000, 'a service saved without its type keeps its total');

const card = lineForSave({ productId: 'card', name: 'Visiting card', quantity: 50, rate: 3 }, catalog);
eq([card.backorder, card.productType, linesTotal([card, ordered])], [20, 'Product', 1150], 'product line');

eq(linesProblem([{ ask: true }], catalog), 'Choose Print job or Direct sale for the item', 'type asked');
eq(linesProblem([{ name: 'Gone' }], catalog), 'Select the product on every direct sale item', 'product asked');
eq(/note/.test(linesProblem([emptyJob()], [])), true, 'a print job needs no catalog product but needs its note');
eq(linesProblem([card, service], catalog), '', 'complete lines');
eq(linesFromSaved([]).length, 1, 'an empty document starts with one line');

// A discount on a direct sale: the saved rate is what the customer pays.
const cut = { productId: 'card', name: 'Visiting card', quantity: 3, rate: 1000, lineDiscount: 500 };
const cutSaved = lineForSave(cut, catalog);
eq([lineAmount(cut), cutSaved.discount, linesTotal([cutSaved])], [2500, 500, 2500], 'discount comes off once');
const [cutAgain] = linesFromSaved([cutSaved]);
eq([cutAgain.rate, cutAgain.lineDiscount, lineAmount(cutAgain)], [1000, 500, 2500], 'opened again with its full rate');
eq(lineForSave(cutAgain, catalog), cutSaved, 'and saved again unchanged');
eq(/more than the price/.test(linesProblem([{ ...cut, lineDiscount: 3001 }], catalog)), true, 'discount above the price');
const cutService = lineForSave(linesFromSaved([lineForSave({ ...service, lineDiscount: 100 }, catalog, offered)], offered)[0], catalog);
eq([cutService.quantity, cutService.rate, cutService.discount], [1, 900, 100], 'a discounted service becomes one charge of the same total');

// One discount for the whole order is shared by price.
const job = { ...emptyJob(), name: 'Books', quantity: 7, costing: { version: 2, discount: 0, finalPrice: null, materials: [], services: [{ name: 'Binding', basis: 'job', quantity: 1, rate: 1000 }] } };
const shared = shareDiscount([{ ...cut, lineDiscount: 0 }, job, { ...cut, quantity: 1, rate: 333.33 }], 100);
eq([linesDiscount(shared), linesTotal(shared)], [100, 4233.33], 'the shares add up to the discount');
eq(shared.map(({ lineDiscount: d, costing }) => d ?? costing.discount).every(Number.isInteger), true, 'in whole rupees');
eq(linesDiscount(shareDiscount(shared, 99.55)), 99.55, 'or to the last paisa');
eq(linesTotal(shareDiscount(shared, 4333)), 0.33, 'nearly everything off still adds up');
eq(linesTotal(shared.map((line) => lineForSave(line, catalog))), 4233.33, 'the saved lines add up to the same total');
eq(linesDiscount(shareDiscount(shared, '')), 0, 'emptied again');
eq(linesTotal(shareDiscount(shared, 99999)), 0, 'never below zero');

console.log('orderLines selftest passed');
