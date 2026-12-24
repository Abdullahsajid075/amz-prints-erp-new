import assert from 'node:assert/strict';
import { buildDashboardFromLists } from './dashboardFromLists.js';
import { financeDateRanges } from './financeSummary.js';

// 31 December 20:30 UTC is already 1 January in Pakistan, so the new month has started.
assert.deepEqual(financeDateRanges(new Date('2026-12-31T20:30:00Z')).month, { from: '2027-01-01', to: '2027-01-01' });
assert.deepEqual(financeDateRanges(new Date('2026-12-31T10:00:00Z')).month, { from: '2026-12-01', to: '2026-12-31' });

const order = (id, date, more = {}) => ({ id, date, customerId: 'c1', totalAmount: 100, balanceAmount: 0, status: 'Delivered', ...more });
const lists = {
  orders: [
    order('old', '2026-11-30', { balanceAmount: 100, status: 'Printing' }),
    order('first', '2026-12-01'),
    order('today', '2026-12-24', { balanceAmount: 50, status: 'Printing' }),
    order('gone', '2026-12-10', { status: 'Cancelled' }),
    order('quote', '2026-12-10', { docType: 'quotation' }),
  ],
  customers: [{ id: 'c1' }, { id: 'c2' }],
};

const month = buildDashboardFromLists({ ...lists, from: '2026-12-01', to: '2026-12-24' });
assert.equal(month.stats.totalOrders, 2);
assert.equal(month.stats.totalQuotations, 1);
assert.equal(month.stats.printingOrders, 1);
assert.equal(month.stats.activeCustomers, 1);
assert.deepEqual(month.attention.map((o) => o.id), ['today']);
assert.equal(month.charts.dailySales.length, 24);
assert.equal(month.charts.dailySales[0].sales, 100);
assert.equal(month.charts.dailySales[23].sales, 100);
assert.equal(month.charts.dailySales.reduce((sum, d) => sum + d.orders, 0), 2);

const all = buildDashboardFromLists(lists);
assert.equal(all.stats.totalOrders, 3);
assert.equal(all.stats.activeCustomers, 2);
assert.equal(all.attention.length, 2);

console.log('dashboardMonth ok');
