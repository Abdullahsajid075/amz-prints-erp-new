/**
 * A vendor's account, kept like a bank statement: a bill for received goods adds
 * to what is owed, a payment takes it off. Orders still on their way are not bills.
 */
const { supabase } = require('../db');
const { num, dateKey } = require('./util');
const { purchaseOutstanding, purchasesOfVendor } = require('./ledger');
const { billDate, isBill, livePurchases, purchaseBills } = require('./spending');
const { readAll } = require('./readAll');

const cents = (amount) => Math.round(num(amount) * 100);
const numberOf = (purchase) => purchase.purchase_no || purchase.id;
const PURCHASE_FIELDS = 'id,purchase_no,date,vendor_id,vendor_name,vendor_invoice_number,actual_delivery_date,total,paid_amount,status,notes,created_at';
const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });

/** An older bill can say "Fully Paid" without the amount. */
const paidCents = (purchase) => (/fully\s*paid|^paid$/i.test(String(purchase.status || ''))
  ? Math.max(cents(purchase.total), cents(purchase.paid_amount)) : cents(purchase.paid_amount));

async function loadVendor(vendorId) {
  const vendors = await readAll('vendors', '*');
  const vendor = vendors.find((row) => String(row.id) === String(vendorId));
  if (!vendor) throw fail('Vendor not found', 404);
  return { vendor, purchases: purchasesOfVendor(vendor, await readAll('purchases', PURCHASE_FIELDS), vendors) };
}

/** Bills with something left to pay, oldest first. */
function unpaidBills(purchases) {
  const order = (row) => `${billDate(row) || '9999-12-31'} ${row.created_at || ''} ${row.id}`;
  return purchases.filter((row) => cents(purchaseOutstanding(row)) > 0)
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((row) => ({ id: row.id, number: numberOf(row), date: billDate(row), dueCents: cents(purchaseOutstanding(row)) }));
}

/** Money sent for these purchases, without cancelled entries. */
async function paymentsFor(vendor, purchases) {
  const refs = purchases.flatMap((row) => [row.purchase_no, row.id]).filter(Boolean).map(String);
  const found = new Map();
  const collect = async (column, values) => {
    for (let i = 0; i < values.length; i += 150) {
      const rows = await readAll('payments', '*', (query) => query.in(column, values.slice(i, i + 150)));
      rows.forEach((row) => found.set(row.id, row));
    }
  };
  await collect('customer_id', [vendor.id]);
  await collect('ref_id', refs);
  const sent = [...found.values()].filter((row) => /outflow|^out$/i.test(String(row.type || '')) && /^(vendor|purchase) payment$/i.test(String(row.category || '')));
  const cancelled = new Set();
  for (let i = 0; i < sent.length; i += 150) {
    const rows = await readAll('payments', 'id', (query) => query.in('id', sent.slice(i, i + 150).map((row) => `cancel_${row.id}`)));
    rows.forEach((row) => cancelled.add(row.id));
  }
  return sent.filter((row) => !cancelled.has(`cancel_${row.id}`));
}

/** Lines of the account, oldest first, ending on what the bills themselves say is owed. */
function buildVendorStatement(purchases, payments) {
  const standing = livePurchases(purchases);
  const byId = new Map(standing.map((row) => [String(row.id), row]));
  const byNumber = new Map(standing.filter((row) => row.purchase_no).map((row) => [String(row.purchase_no), row]));
  const entered = new Map();
  const lines = purchaseBills(standing).map((row) => ({
    kind: 'bill',
    date: billDate(row),
    particular: `Bill ${numberOf(row)}`,
    reference: row.vendor_invoice_number || '',
    purchaseId: row.id,
    billed: cents(row.total),
    paid: 0,
  }));
  payments.forEach((payment) => {
    const single = byNumber.get(String(payment.ref_id)) || byId.get(String(payment.ref_id));
    const parts = (Array.isArray(payment.vendor_allocations)
      ? payment.vendor_allocations.map((part) => ({ purchase: byId.get(String(part.id)), amount: Number(part.amountCents) || 0 }))
      : [{ purchase: single, amount: cents(payment.amount) }]).filter((part) => part.purchase);
    if (!parts.length) return;
    parts.forEach(({ purchase, amount }) => entered.set(purchase.id, (entered.get(purchase.id) || 0) + amount));
    const numbers = parts.map((part) => numberOf(part.purchase)).join(', ');
    lines.push({
      kind: 'payment',
      date: dateKey(payment.date),
      particular: `${parts.every((part) => !isBill(part.purchase)) ? 'Advance' : 'Payment'} for ${numbers}`,
      reference: payment.method || '',
      purchaseId: parts.length === 1 ? parts[0].purchase.id : '',
      paymentId: payment.id,
      billed: 0,
      paid: parts.reduce((sum, part) => sum + part.amount, 0),
    });
  });
  // Older bills carry a paid amount that was typed in, with no payment entry behind it.
  standing.forEach((row) => {
    const gap = paidCents(row) - (entered.get(row.id) || 0);
    if (!gap) return;
    lines.push({
      kind: 'payment',
      date: billDate(row),
      particular: `${gap > 0 ? 'Paid earlier' : 'Correction'} on ${numberOf(row)}`,
      reference: 'No payment entry',
      purchaseId: row.id,
      billed: Math.max(0, -gap),
      paid: Math.max(0, gap),
    });
  });
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  let balance = 0;
  const statement = lines.map((line) => {
    balance += line.billed - line.paid;
    return { ...line, billed: line.billed / 100, paid: line.paid / 100, balance: balance / 100 };
  });
  const sum = (key) => lines.reduce((total, line) => total + line[key], 0) / 100;
  const upcoming = standing.filter((row) => !isBill(row));
  return {
    statement,
    billed: sum('billed'),
    paid: sum('paid'),
    balance: balance / 100,
    payable: purchases.reduce((total, row) => total + cents(purchaseOutstanding(row)), 0) / 100,
    advance: upcoming.reduce((total, row) => total + paidCents(row), 0) / 100,
    upcomingOrders: upcoming.length,
    upcomingValue: upcoming.reduce((total, row) => total + cents(row.total), 0) / 100,
  };
}

async function vendorStatement(vendorId) {
  const { vendor, purchases } = await loadVendor(vendorId);
  return { vendor, ...buildVendorStatement(purchases, await paymentsFor(vendor, purchases)) };
}

async function vendorBills(vendorId) {
  return unpaidBills((await loadVendor(vendorId)).purchases);
}

/** One payment can clear several bills only where its row can name them all. */
async function accountPaymentsReady() {
  const { error } = await supabase.from('payments').select('vendor_allocations').limit(1);
  return !error;
}

module.exports = { accountPaymentsReady, buildVendorStatement, loadVendor, unpaidBills, vendorBills, vendorStatement };
