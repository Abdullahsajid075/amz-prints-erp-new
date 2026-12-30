import assert from 'node:assert/strict';
import { buildDashboardFromLists } from './dashboardFromLists.js';
import { buildFinanceSummary } from './financeSummary.js';
import { priceProblem, sellingPrice, sellsWithoutProfit } from './productPrices.js';
import { purchaseBody, upcomingLines } from './purchaseOrder.js';
import { buildReport, periodOf } from './reportData.js';
import { statementBetween } from './vendorStatement.js';

// A frame bought for 200 and sold for 250, and nothing is counted twice.
const lists = {
  orders: [{ id: 'o1', date: '2026-12-04', totalAmount: 250, balanceAmount: 0, status: 'Delivered' }],
  invoices: [],
  purchases: [
    { id: 'po1', poNumber: 'PO-1', date: '2026-12-03', vendorName: 'Frame House', totalAmount: 200, paidAmount: 50, status: 'Received' },
    { id: 'po2', poNumber: 'PO-2', date: '2026-12-03', vendorName: 'Frame House', totalAmount: 999, status: 'Cancelled' },
    // Still to come: no bill, so no expense and nothing owed yet.
    { id: 'po3', poNumber: 'PO-3', date: '2026-12-03', vendorName: 'Frame House', totalAmount: 700, status: 'Submitted' },
  ],
  expenses: [
    { id: 'e1', date: '2026-12-05', category: 'Rent', amount: 10 },
    { id: 'e2', date: '2026-12-05', category: 'Purchase Payment', amount: 50, description: 'Payment Out · Walk in · Ref PO-1' },
    { id: 'e3', date: '2026-12-05', category: 'Purchase Payment', amount: 5, description: 'Payment Out · Tea shop · Ref ' },
  ],
};
const { totals, entries } = buildFinanceSummary(lists);
assert.deepEqual([totals.sale, totals.expenses, totals.payable, totals.net], [25000, 21500, 15000, 3500]);
assert.deepEqual(entries.expenses.map((row) => row.id), ['e1', 'e3', 'po1']);
assert.equal(buildDashboardFromLists(lists).stats.expenses, 215);
assert.equal(buildDashboardFromLists({ ...lists, from: '2026-12-04', to: '2026-12-31' }).stats.expenses, 15);

const report = buildReport(lists);
assert.deepEqual(report.profitLoss, { income: 250, expenses: 15, purchases: 200, profit: 35 });
assert.deepEqual(report.comparison, [{ period: '2026-12', income: 250, expenses: 15, purchases: 200, orders: 1, profit: 35 }]);
assert.deepEqual(report.expenses, [{ category: 'Rent', amount: 10 }, { category: 'Purchase Payment', amount: 5 }]);
// Another date range gives its own figures.
assert.deepEqual(buildReport(lists, { from: '2026-12-05', to: '2026-12-31' }).profitLoss, { income: 0, expenses: 15, purchases: 0, profit: -15 });
assert.deepEqual(['daily', 'weekly', 'monthly', 'quarterly', 'yearly'].map((p) => periodOf('2026-12-27', p)),
  ['2026-12-27', '2026-12-21', '2026-12', '2026 Q4', '2026']);

const frame = { name: 'Frame', basePrice: 250, costPrice: 250 };
assert.equal(sellsWithoutProfit(frame), true);
assert.equal(sellsWithoutProfit(frame, 300), false);
assert.equal(sellingPrice({ ...frame, salePrice: 240 }), 240);
assert.equal(priceProblem(frame), 'No profit at this sale price');
assert.equal(priceProblem({ ...frame, costPrice: 200 }), '');
assert.equal(priceProblem({ basePrice: 250, costPrice: null }), 'Purchase price is missing');
assert.equal(priceProblem({ basePrice: 250, costPrice: null, productType: 'Service' }), '');
assert.equal(priceProblem({ basePrice: 250 }), '', 'staff are not sent the purchase price, so nothing is said about it');

// A bill counts on the day the goods came.
const late = { ...lists, purchases: [{ ...lists.purchases[0], actualDeliveryDate: '2027-01-02' }] };
assert.equal(buildReport(late, { from: '2026-12-01', to: '2026-12-31' }).profitLoss.purchases, 0);
assert.equal(buildReport(late, { from: '2027-01-01', to: '2027-01-31' }).profitLoss.purchases, 200);

// A vendor's statement for some dates starts from the balance before them.
const statement = [
  { date: '2026-12-01', billed: 500, paid: 0, balance: 500 },
  { date: '2026-12-05', billed: 0, paid: 200, balance: 300 },
  { date: '2026-12-09', billed: 100, paid: 0, balance: 400 },
];
const { opening, billed, paid, closing } = statementBetween(statement, '2026-12-05', '2026-12-08');
assert.deepEqual([opening, billed, paid, closing], [500, 0, 200, 300]);
assert.equal(statementBetween(statement, '2026-12-20').closing, 400);
assert.equal(statementBetween(statement, '', '2026-11-30').closing, 0);

// An order still to come lists its items; saving a change keeps what was ordered.
const order = { id: 'po4', status: 'Submitted', items: [{ productId: 'p', name: 'Paper', quantity: 5, rate: 10 }, { productType: 'Service', name: 'Cutting', quantity: 1, rate: 30 }] };
assert.deepEqual(upcomingLines([order, ...lists.purchases.slice(0, 2)]).map((row) => row.item.name), ['Paper', 'Cutting']);
const received = purchaseBody(order, { status: 'Received', items: [{ ...order.items[0], quantity: 4, orderedQuantity: 5 }, order.items[1]] });
assert.deepEqual([received.total, received.items[0].orderedQuantity, received.items[1].productType], [70, 5, 'Service']);

console.log('spending ok');
