const { num } = require('./util');
const { collectOrderIds } = require('./helpers');
const { isBill } = require('./spending');

function isQuotation(row) {
  return String(row?.doc_type || row?.docType || '').toLowerCase() === 'quotation';
}

function isCancelledStatus(status) {
  return /cancel|void|voided/i.test(String(status || ''));
}

function phoneKey(value) {
  const raw = String(value || '').trim();
  if (!raw || /error/i.test(raw)) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return '';
}

function invoiceTotalDue(inv) {
  if (isCancelledStatus(inv?.status)) return 0;
  return num(inv.total != null ? inv.total : inv.total_amount) + num(inv.previous_balance);
}

function belongsToCustomer(row, customer) {
  if (!row || !customer) return false;
  const cid = String(customer.id || '');
  if (cid && String(row.customer_id || '') === cid) return true;
  const custPhone = phoneKey(customer.phone);
  const rowPhone = phoneKey(row.customer_phone || row.party_phone || row.customerPhone);
  if (custPhone && rowPhone && custPhone === rowPhone) return true;
  return false;
}

function invoiceOrderRefs(inv) {
  return collectOrderIds({}, inv);
}

function groupBy(rows, keysOf) {
  const map = new Map();
  rows.forEach((row, position) => {
    new Set(keysOf(row)).forEach((key) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(position);
    });
  });
  return map;
}

const customerKeyOf = (row) => [String(row.customer_id || '')];
const phoneKeyOf = (row) => [phoneKey(row.customer_phone || row.party_phone || row.customerPhone)].filter(Boolean);

/**
 * Lookup tables shared by every customer's ledger. Without them each customer
 * rescanned all orders for each invoice, which blocked the whole API for
 * seconds once there were a few hundred orders.
 */
function buildLedgerIndex(orders, invoices, payments) {
  const liveOrders = (orders || []).filter((row) => row && !isQuotation(row));
  const liveInvoices = (invoices || []).filter((row) => row && !isCancelledStatus(row.status));
  const allPayments = (payments || []).filter(Boolean);
  const refs = liveInvoices.map((inv) => invoiceOrderRefs(inv).map(String));
  const table = (rows) => ({ rows, byCustomer: groupBy(rows, customerKeyOf), byPhone: groupBy(rows, phoneKeyOf) });
  return {
    orders: {
      ...table(liveOrders),
      byRef: groupBy(liveOrders, (o) => [o.order_id, o.id].filter(Boolean).map(String)),
    },
    invoices: { ...table(liveInvoices), refs, byRef: groupBy(liveInvoices.map((_, i) => refs[i]), (list) => list) },
    payments: table(allPayments),
  };
}

function customerPositions(table, customer) {
  const cid = String(customer.id || '');
  const phone = phoneKey(customer.phone);
  return new Set([
    ...((cid && table.byCustomer.get(cid)) || []),
    ...((phone && table.byPhone.get(phone)) || []),
  ]);
}

const rowsAt = (table, positions) => [...positions].sort((a, b) => a - b).map((i) => table.rows[i]);

function computeCustomerLedger(customer, orders, invoices, payments, opts = {}) {
  const index = (opts && opts.index) || buildLedgerIndex(orders, invoices, payments);
  const realOrders = rowsAt(index.orders, customerPositions(index.orders, customer))
    .filter((o) => !isCancelledStatus(o.status));
  const orderKeys = new Set();
  realOrders.forEach((o) => {
    if (o.order_id) orderKeys.add(String(o.order_id));
    if (o.id) orderKeys.add(String(o.id));
  });
  const ownedPositions = new Set();
  orderKeys.forEach((key) => (index.invoices.byRef.get(key) || []).forEach((i) => ownedPositions.add(i)));
  customerPositions(index.invoices, customer).forEach((i) => {
    // An invoice linked to someone else's order belongs to that customer.
    const otherOwner = index.invoices.refs[i].some((ref) => (index.orders.byRef.get(ref) || [])
      .some((position) => !belongsToCustomer(index.orders.rows[position], customer)));
    if (!otherOwner) ownedPositions.add(i);
  });
  const invs = rowsAt(index.invoices, ownedPositions);
  const payPositions = customerPositions(index.payments, customer);
  if (!customer.id) (index.payments.byCustomer.get('') || []).forEach((i) => payPositions.add(i));
  const pays = rowsAt(index.payments, payPositions);

  const invoiced = {};
  invs.forEach((inv) => {
    invoiceOrderRefs(inv).forEach((ref) => { if (ref) invoiced[String(ref)] = true; });
  });
  const orphanOrders = realOrders.filter((o) =>
    !invoiced[String(o.order_id || '')] && !invoiced[String(o.id || '')]
  );

  const invoiceBilled = invs.reduce((s, inv) => s + invoiceTotalDue(inv), 0);
  const orphanBilled = orphanOrders.reduce((s, o) => s + num(o.total_amount), 0);
  const invoiceOutstanding = invs.reduce((s, inv) => s + Math.max(0, invoiceTotalDue(inv) - num(inv.paid)), 0);
  const orphanOutstanding = orphanOrders.reduce((s, o) => s + num(o.balance_amount != null ? o.balance_amount : Math.max(0, num(o.total_amount) - num(o.advance_payment))), 0);
  const paymentPaid = pays.reduce((s, p) => {
    const t = String(p.type || 'inflow').toLowerCase();
    const cat = String(p.category || '').toLowerCase();
    if (t === 'adjustment' || t === 'credit_applied' || cat.includes('advance applied') || cat.includes('credit applied')) {
      return s;
    }
    if (t === 'outflow' || t === 'out') return s - num(p.amount);
    return s + num(p.amount);
  }, 0);
  const credit = num(customer.credit_balance);
  // Invoice remaining + uninvoiced order balances, minus unallocated credit.
  // Invoiced orders must not keep a stale order.balance_amount in AR.
  const outstanding = Math.max(0, invoiceOutstanding + orphanOutstanding - credit);

  if (opts && opts.statement === false) {
    return {
      totalBilled: invoiceBilled + orphanBilled,
      totalPaid: Math.max(0, paymentPaid),
      orderOutstanding: orphanOutstanding,
      invoiceOutstanding,
      outstanding,
      creditBalance: credit,
      payable: outstanding,
      statement: [],
    };
  }

  const statement = [];
  invs.forEach((inv) => {
    const due = invoiceTotalDue(inv);
    if (!(due > 0)) return;
    statement.push({
      date: inv.date || '',
      type: 'debit',
      particular: `Invoice ${inv.invoice_no || inv.id || ''}`,
      reference: inv.invoice_no || '',
      invoiceNumber: inv.invoice_no || '',
      orderId: inv.order_id || '',
      debit: due,
      credit: 0,
      method: '',
      notes: inv.notes || '',
    });
  });
  orphanOrders.forEach((o) => {
    const amt = num(o.total_amount);
    if (!(amt > 0)) return;
    statement.push({
      date: o.date || '',
      type: 'debit',
      particular: `Order ${o.order_id || o.id || ''} (no invoice)`,
      reference: o.order_id || '',
      invoiceNumber: '',
      orderId: o.order_id || '',
      debit: amt,
      credit: 0,
      method: '',
      notes: '',
    });
  });
  // A payment that was cancelled never came in: it and its reversal are left out together.
  const payIds = new Set(pays.map((p) => String(p.id)));
  const undone = (p) => payIds.has(`cancel_${p.id}`) || (String(p.id).startsWith('cancel_') && payIds.has(String(p.id).slice(7)));
  pays.forEach((p) => {
    if (undone(p)) return;
    const amt = num(p.amount);
    if (!(amt > 0)) return;
    const t = String(p.type || 'inflow').toLowerCase();
    const outflow = t === 'outflow' || t === 'out';
    // Using saved credit is not new money: it was counted when it was received.
    if (/adjustment|credit_applied/.test(t) || /advance applied|credit applied/i.test(String(p.category || ''))) return;
    statement.push({
      date: p.date || '',
      type: outflow ? 'debit' : 'credit',
      particular: p.notes || p.category || (outflow ? 'Payment out' : 'Payment received'),
      reference: p.ref_id || p.id || '',
      invoiceNumber: '',
      orderId: '',
      debit: outflow ? amt : 0,
      credit: outflow ? 0 : amt,
      method: p.method || '',
      notes: p.notes || '',
    });
  });
  statement.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let running = 0;
  statement.forEach((line) => {
    running += num(line.debit) - num(line.credit);
    line.balance = running;
  });
  // Older records can lack a payment entry (or have one that is on no bill).
  // Say so in a line, so the statement ends on the same balance as every other screen.
  const gap = Number((running - (invoiceOutstanding + orphanOutstanding - credit)).toFixed(2));
  if (Math.abs(gap) > 0.009) {
    statement.push({
      date: statement.length ? statement[statement.length - 1].date : '',
      type: gap > 0 ? 'credit' : 'debit',
      particular: gap > 0 ? 'Paid earlier (no payment entry found)' : 'Payment entries not on any bill',
      reference: '',
      invoiceNumber: '',
      orderId: '',
      debit: gap > 0 ? 0 : -gap,
      credit: gap > 0 ? gap : 0,
      method: '',
      notes: '',
      balance: running - gap,
    });
  }

  return {
    totalBilled: invoiceBilled + orphanBilled,
    totalPaid: Math.max(0, paymentPaid),
    orderOutstanding: orphanOutstanding,
    invoiceOutstanding,
    outstanding,
    creditBalance: credit,
    payable: outstanding,
    statement,
  };
}

function computeCompanyReceivables(orders, invoices, customers, payments) {
  const index = buildLedgerIndex(orders, invoices, payments);
  return (customers || []).reduce(
    (sum, c) => sum + computeCustomerLedger(c, orders, invoices, payments, { statement: false, index }).outstanding,
    0
  );
}

function purchaseOutstanding(p) {
  if (!p || !isBill(p)) return 0;
  const status = String(p.status || '').toLowerCase();
  if (status.includes('fully paid') || status === 'paid') return 0;
  const total = num(p.total != null ? p.total : p.total_amount);
  const paid = num(p.paid_amount != null ? p.paid_amount : p.paid);
  return Math.max(0, total - paid);
}

/** Tells whether a purchase belongs to a vendor. Older purchases carry only the vendor's name. */
function purchasesOfVendor(vendor, purchases, vendors = [vendor]) {
  const name = String(vendor.name || '').trim().toLowerCase();
  const uniqueName = name && !vendors.some((other) =>
    other.id !== vendor.id && String(other.name || '').trim().toLowerCase() === name);
  return (purchases || []).filter((p) => {
    const id = String(p.vendor_id || '').trim();
    return id ? id === String(vendor.id)
      : uniqueName && String(p.vendor_name || '').trim().toLowerCase() === name;
  });
}

function computeVendorOutstanding(vendor, purchases, vendors = [vendor]) {
  return purchasesOfVendor(vendor, purchases, vendors).reduce((sum, p) => sum + purchaseOutstanding(p), 0);
}

module.exports = {
  isQuotation,
  isCancelledStatus,
  invoiceTotalDue,
  belongsToCustomer,
  buildLedgerIndex,
  computeCustomerLedger,
  computeCompanyReceivables,
  purchaseOutstanding,
  purchasesOfVendor,
  computeVendorOutstanding,
};
