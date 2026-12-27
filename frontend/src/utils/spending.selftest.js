import assert from 'node:assert/strict';
import { buildDashboardFromLists } from './dashboardFromLists.js';
import { buildFinanceSummary } from './financeSummary.js';
import { priceProblem, sellingPrice, sellsWithoutProfit } from './productPrices.js';
import { buildReport, periodOf } from './reportData.js';

// A frame bought for 200 and sold for 250, and nothing is counted twice.
const lists = {
  orders: [{ id: 'o1', date: '2026-12-04', totalAmount: 250, balanceAmount: 0, status: 'Delivered' }],
  invoices: [],
  purchases: [
    { id: 'po1', poNumber: 'PO-1', date: '2026-12-03', vendorName: 'Frame House', totalAmount: 200, paidAmount: 50, status: 'Received' },
    { id: 'po2', poNumber: 'PO-2', date: '2026-12-03', vendorName: 'Frame House', totalAmount: 999, status: 'Cancelled' },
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
assert.equal(priceProblem({ basePrice: 250 }), 'Purchase price is missing');
assert.equal(priceProblem({ basePrice: 250, productType: 'Service' }), '');

console.log('spending ok');
