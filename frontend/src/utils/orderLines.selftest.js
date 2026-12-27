import { emptyJob } from './jobCosting.js';
import { lineAmount, lineForSave, linesFromSaved, linesProblem, linesTotal } from './orderLines.js';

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

console.log('orderLines selftest passed');
