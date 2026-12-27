import assert from 'node:assert/strict';
import { cancelledPaymentIds, cashTotals, isSpending, paymentAction } from './paymentRows.js';

const rows = [
  { id: 'pay_1', type: 'inflow', category: 'Order Advance', amount: 3000 },
  { id: 'cancel_pay_1', type: 'outflow', category: 'Payment Cancelled', amount: 3000 },
  { id: 'pay_2', type: 'inflow', category: 'Invoice Payment', amount: 2000 },
  { id: 'pay_3', type: 'adjustment', category: 'Advance Applied', amount: 700 },
  { id: 'pay_4', type: 'outflow', category: 'Customer Refund', amount: 100 },
  { id: 'pay_5', type: 'outflow', category: 'Expense Payment', amount: 50 },
  { id: 'vpay_6', type: 'outflow', category: 'Purchase Payment', amount: 25 },
];

assert.deepEqual(cashTotals(rows), { cashIn: 2000, cashOut: 175 });
assert.deepEqual(rows.filter(isSpending).map((row) => row.id), ['pay_5', 'vpay_6']);
const cancelled = cancelledPaymentIds(rows);
assert.deepEqual(rows.map((row) => paymentAction(row, cancelled)), ['cancelled', 'none', 'cancel', 'none', 'cancel', 'edit', 'cancel']);

assert.equal(paymentAction({ id: 'pay_po_7', type: 'outflow', category: 'Vendor Payment' }), 'cancel');

console.log('paymentRows ok');
