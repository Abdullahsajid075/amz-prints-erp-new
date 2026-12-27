import assert from 'node:assert/strict';
import { cancelOrderEffects } from './cancelOrder.js';

const text = (order) => cancelOrderEffects(order).join('\n');
const job = [{ name: 'Book', costing: {} }];

assert.equal(cancelOrderEffects({ status: 'Designing', customerId: 'c1', products: [] }).length, 1, 'an order without invoice, money or jobs only leaves the open list');
assert.match(text({ status: 'Designing', invoiceNumber: 'INV-7' }), /Invoice INV-7 is cancelled/);
assert.match(text({ status: 'Designing', customerId: 'c1', advancePayment: 500 }), /customer's credit/);
assert.match(text({ status: 'Designing', customerId: 'cust_walkin', advancePayment: 500 }), /Money Out/);
assert.match(text({ status: 'Designing', products: job }), /materials go back/);
assert.match(text({ status: 'Printing', products: job }), /stay as they are/);
assert.match(text({ status: 'Ready for Delivery', products: job }), /stay as they are/);
assert.match(text({ status: 'Delivered', products: [] }), /delivered items go back/);
console.log('cancelOrder.selftest.js passed');
