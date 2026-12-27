import { dateKey } from './dashboardFromLists.js';
import { livePurchases, purchaseTotal, withoutBillPayments } from './spending.js';
import { todayKey } from './today.js';

export function financeDateRanges(now = new Date()) {
  const today = todayKey(now);
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  return {
    week: { from: weekStart, to: today },
    month: { from: `${today.slice(0, 7)}-01`, to: today },
    all: { from: '', to: '' },
  };
}

const cents = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};
const cancelled = (row) => /cancel|void|revers/i.test(String(row.status || ''));
const quotation = (row) => /^quotation$/i.test(String(row.docType || row.doc_type || ''));
const outstanding = (balance, total, paid) => Math.max(0, balance == null || balance === ''
  ? total - cents(paid)
  : cents(balance));
const party = (row) => row.customerName || row.vendorName || row.paidTo || '';

function invoiceOrderIds(invoice) {
  return [...new Set([...(Array.isArray(invoice.orderIds) ? invoice.orderIds : []), invoice.orderId].filter(Boolean).map(String))];
}

function occurrence(row, amount, reference, href, module, date = row.date) {
  return { id: row.id, date: dateKey(date), amount, reference, party: party(row), href, module };
}

export function buildFinanceSummary({ orders, invoices, expenses, purchases }, { from = '', to = '' } = {}) {
  const entries = { sale: [], expenses: [], receivable: [], payable: [] };
  const inRange = (entry) => (!from && !to)
    || Boolean(entry.date && (!from || entry.date >= from) && (!to || entry.date <= to));
  const include = (key, entry) => {
    if (entry.amount !== 0 && inRange(entry)) entries[key].push(entry);
  };
  const realOrders = orders.filter((order) => !quotation(order) && !cancelled(order));
  const lookup = new Map(realOrders.flatMap((order) => [order.id, order.orderId].filter(Boolean).map((id) => [String(id), order])));
  const fromOrder = (order, amount) => occurrence(order, amount, order.orderId || order.id,
    `/orders/${encodeURIComponent(order.id)}/edit`, 'orders');
  const billed = new Set();

  for (const invoice of invoices) {
    if (cancelled(invoice)) continue;
    const total = Math.max(0, cents(invoice.totalAmount ?? invoice.total));
    // Apply paid amounts to carried balances first, and include only the open part of the new invoice charges.
    const balance = Math.min(total, Math.max(0, total + cents(invoice.previousBalance) - cents(invoice.paidAmount ?? invoice.paid)));
    const refs = invoiceOrderIds(invoice);
    if (!refs.length) {
      const makeEntry = (amount) => occurrence(invoice, amount, invoice.invoiceNumber || invoice.invoiceNo || invoice.id,
        `/invoices/${encodeURIComponent(invoice.id)}`, 'invoices');
      include('sale', makeEntry(total));
      include('receivable', makeEntry(balance));
      continue;
    }

    // Allocate combined invoices across their linked orders by sale value, then use each order's date.
    // Cumulative rounding keeps the allocated amounts equal to the invoice balance.
    const linked = [...new Set(refs.map((ref) => lookup.get(ref)).filter(Boolean))];
    const weights = linked.map((order) => Math.max(0, cents(order.totalAmount ?? order.total)));
    const weightTotal = weights.reduce((sum, value) => sum + value, 0);
    let countedWeight = 0;
    let allocated = 0;
    linked.forEach((order, index) => {
      countedWeight += weightTotal ? weights[index] : 1;
      const throughOrder = Math.round(balance * countedWeight / (weightTotal || linked.length));
      if (!billed.has(order)) include('receivable', fromOrder(order, throughOrder - allocated));
      billed.add(order);
      allocated = throughOrder;
    });
  }

  for (const order of realOrders) {
    const total = cents(order.totalAmount ?? order.total);
    include('sale', fromOrder(order, total));
    if (!billed.has(order)) {
      include('receivable', fromOrder(order, outstanding(order.balanceAmount, total, order.advancePayment)));
    }
  }
  for (const expense of withoutBillPayments(expenses, purchases)) {
    if (/^(false|0|no|pending|rejected)$/i.test(String(expense.approved ?? expense.status ?? ''))) continue;
    include('expenses', occurrence(expense, cents(expense.amount), expense.category || expense.description || 'Expense',
      '/accounts/expenses', 'accounts'));
  }
  for (const purchase of livePurchases(purchases)) {
    include('expenses', occurrence(purchase, cents(purchaseTotal(purchase)),
      `Purchase ${purchase.poNumber || purchase.purchaseNo || purchase.id}`, '/purchases', 'purchases', purchase.date || purchase.purchaseDate));
  }
  for (const purchase of purchases) {
    if (cancelled(purchase) || /fully\s*paid|^paid$/i.test(String(purchase.status || ''))) continue;
    const total = cents(purchase.totalAmount ?? purchase.total);
    include('payable', occurrence(purchase, outstanding(null, total, purchase.paidAmount ?? purchase.paid),
      purchase.poNumber || purchase.purchaseNo || purchase.id, '/purchases/vendors', 'vendors', purchase.date || purchase.purchaseDate));
  }

  const totals = Object.fromEntries(Object.entries(entries).map(([key, rows]) => [
    key, rows.reduce((sum, row) => sum + row.amount, 0),
  ]));
  return { entries, totals: { ...totals, net: totals.sale - totals.expenses - totals.receivable } };
}
