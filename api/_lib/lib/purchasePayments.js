/**
 * Money paid on vendor bills.
 *
 * Every payment is a row in `payments`. A bill's paid amount changes only
 * together with such a row, so the bill and the payments list always agree.
 */
const { supabase } = require('../db');
const { today, num } = require('./util');
const { isCancelledStatus } = require('./ledger');
const { loadVendor, unpaidBills } = require('./vendorAccounts');

const NOT_INSTALLED = ['PGRST202', '42883', '42501'];
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const cents = (amount) => Math.round(num(amount) * 100);

async function readBill(purchaseId) {
  const { data, error } = await supabase.from('purchases').select('*').eq('id', purchaseId).maybeSingle();
  if (error) throw error;
  return data;
}

/** Changes the paid amount only if nobody else changed it since it was read. */
async function setPaid(bill, paidCents) {
  let query = supabase.from('purchases').update({ paid_amount: paidCents / 100 }).eq('id', bill.id);
  query = bill.paid_amount == null ? query.is('paid_amount', null) : query.eq('paid_amount', bill.paid_amount);
  const { data, error } = await query.select('*');
  if (error) throw error;
  if (!data?.length) throw fail('This bill was changed at the same moment. Refresh and try again.');
  return data[0];
}

async function payWithoutDatabaseFunction({ purchaseId, paymentId, amount, date, method, notes }) {
  const bill = await readBill(purchaseId);
  if (!bill) throw fail('Purchase not found', 404);
  const reference = bill.purchase_no || bill.id;
  const { data: saved } = await supabase.from('payments').select('*').eq('id', paymentId).maybeSingle();
  if (saved) return { purchase: bill, payment: saved };
  const due = cents(bill.total) - cents(bill.paid_amount);
  if (isCancelledStatus(bill.status) || /revers/i.test(String(bill.status || '')) || cents(amount) > due) {
    throw fail('The payment exceeds the current purchase balance.');
  }
  const { data: vendor } = bill.vendor_id
    ? await supabase.from('vendors').select('id,name,phone').eq('id', bill.vendor_id).maybeSingle()
    : { data: null };
  const purchase = await setPaid(bill, cents(bill.paid_amount) + cents(amount));
  const payment = {
    id: paymentId, date, type: 'outflow', category: 'Vendor Payment', ref_id: reference,
    customer_id: bill.vendor_id || '', customer_name: vendor?.name || bill.vendor_name || '', party_phone: vendor?.phone || '',
    amount: num(amount), method, notes: notes || `PO ${reference}`,
    balance_due: (due - cents(amount)) / 100, total_amount: num(bill.total),
  };
  const { error } = await supabase.from('payments').insert(payment);
  if (error) {
    await setPaid(purchase, cents(bill.paid_amount));
    throw error;
  }
  return { purchase, payment };
}

/** Records one payment on one bill. The same payment id twice is recorded once. */
async function payPurchase({ purchaseId, paymentId, amount, date, method, notes }) {
  const entry = {
    purchaseId, paymentId, amount: num(amount), date: date || today(), method: method || 'Cash',
    notes: String(notes || '').trim().slice(0, 2000),
  };
  const { data, error } = await supabase.rpc('erp_pay_purchase_bill', {
    p_purchase_id: entry.purchaseId, p_payment_id: entry.paymentId, p_amount: entry.amount,
    p_date: entry.date, p_method: entry.method, p_notes: entry.notes,
  });
  if (!error) return data;
  if (error.code === 'P0002') throw fail('Purchase not found', 404);
  if (error.code === 'PT409') throw fail(error.message);
  if (error.code === '22023') throw fail(error.message, 400);
  if (NOT_INSTALLED.includes(error.code)) return payWithoutDatabaseFunction(entry);
  throw error;
}

/** Same rule as allocateVendorPayment in the screens: a bill of exactly this amount first, then the oldest. */
function allocate(bills, amountCents) {
  const pending = [...bills];
  const parts = [];
  let left = amountCents;
  while (left > 0 && pending.length) {
    const exact = pending.findIndex((bill) => bill.dueCents === left);
    const [bill] = pending.splice(Math.max(0, exact), 1);
    const amount = Math.min(left, bill.dueCents);
    parts.push({ id: bill.id, number: bill.number, amountCents: amount, beforeCents: bill.dueCents });
    left -= amount;
  }
  return parts;
}

/**
 * One payment on a vendor's account, spread over bills of received goods only.
 * The database's own erp_record_vendor_payment also pays orders that have not arrived, so it is not used.
 */
async function payVendor({ vendorId, requestId, amountCents, date, method, notes, allocations }) {
  const paymentId = `vpay_${requestId}`;
  const { data: saved, error } = await supabase.from('payments').select('*').eq('id', paymentId).maybeSingle();
  if (error) throw error;
  if (saved) {
    if (String(saved.customer_id) === String(vendorId) && cents(saved.amount) === amountCents) return saved;
    throw fail('That payment reference was already used.');
  }
  const { vendor, purchases } = await loadVendor(vendorId);
  const bills = unpaidBills(purchases);
  const due = bills.reduce((sum, bill) => sum + bill.dueCents, 0);
  if (amountCents > due) throw fail('The payment is more than the bills of this vendor. Review the bills.');
  const plan = allocate(bills, amountCents);
  const key = (parts) => JSON.stringify(parts.map((part) => [String(part?.id), part?.amountCents]));
  if (key(plan) !== key(allocations)) throw fail('The bills of this vendor have changed. Review them again.');

  const done = [];
  const undo = async () => { for (const { after, before } of done.reverse()) await setPaid(after, before); };
  try {
    for (const part of plan) {
      const bill = await readBill(part.id);
      if (!bill || cents(bill.total) - cents(bill.paid_amount) !== part.beforeCents) throw fail('The bills of this vendor have changed. Review them again.');
      done.push({ after: await setPaid(bill, cents(bill.paid_amount) + part.amountCents), before: cents(bill.paid_amount) });
    }
    const payment = {
      id: paymentId, date, type: 'outflow', category: 'Vendor Payment', ref_id: paymentId,
      customer_id: vendor.id, customer_name: vendor.name || '', party_phone: vendor.phone || '',
      amount: amountCents / 100, method, notes: notes || '',
      balance_due: (due - amountCents) / 100, total_amount: due / 100, vendor_allocations: plan,
    };
    const { error: insertError } = await supabase.from('payments').insert(payment);
    if (insertError) throw insertError;
    return payment;
  } catch (err) {
    await undo();
    throw err;
  }
}

/**
 * The bills a vendor payment was used on, as [{ bill, cents }]. An entry typed by
 * hand on the Payments page never changed a bill, so it has none.
 */
async function billsOfPayment(payment) {
  if (!/outflow|^out$/i.test(String(payment.type || ''))) return [];
  if (Array.isArray(payment.vendor_allocations)) {
    const parts = await Promise.all(payment.vendor_allocations.map(async (part) => ({ bill: await readBill(part.id), cents: Number(part.amountCents) || 0 })));
    return parts.filter((part) => part.bill);
  }
  const fromBill = payment.category === 'Vendor Payment' || (payment.category === 'Purchase Payment' && payment.customer_id);
  if (!fromBill || !payment.ref_id) return [];
  const { data, error } = await supabase.from('purchases').select('*').eq('purchase_no', payment.ref_id);
  if (error) throw error;
  const bill = (data || []).find((row) => !payment.customer_id || String(row.vendor_id) === String(payment.customer_id))
    || await readBill(payment.ref_id);
  return bill ? [{ bill, cents: cents(payment.amount) }] : [];
}

/** Takes a cancelled payment off its bills. Puts everything back if one of them cannot be saved. */
async function returnToBills(parts) {
  const done = [];
  try {
    for (const { bill, cents: amount } of parts) {
      done.push({ saved: await setPaid(bill, Math.max(0, cents(bill.paid_amount) - amount)), before: cents(bill.paid_amount) });
    }
  } catch (error) {
    for (const { saved, before } of done) await setPaid(saved, before);
    throw error;
  }
}

/** A paid bill cannot shrink below what was paid, be cancelled or disappear: the money would be lost from view. */
function assertPaidStays(bill, next) {
  const paid = cents(bill.paid_amount);
  if (paid <= 0) return;
  const amount = `Rs ${(paid / 100).toLocaleString('en-PK')}`;
  const cancelFirst = 'Cancel that payment on the Payments page first.';
  if (!next) throw fail(`${amount} was already paid on this bill, so it cannot be deleted. ${cancelFirst}`);
  const closes = (row) => isCancelledStatus(row.status) || /revers/i.test(String(row.status || ''));
  if (closes(next) && !closes(bill)) throw fail(`${amount} was already paid on this bill. ${cancelFirst}`);
  if (cents(next.total) < paid && cents(next.total) < cents(bill.total)) {
    throw fail(`${amount} was already paid on this bill, so its total cannot be lower than that. ${cancelFirst}`);
  }
}

module.exports = { assertPaidStays, billsOfPayment, payPurchase, payVendor, returnToBills };
