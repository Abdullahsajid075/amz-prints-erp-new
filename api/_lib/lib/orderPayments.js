/**
 * One home for customer payments on orders and invoices.
 *
 * Every receipt is a row in `payments`. When it is used on an invoice, the
 * invoice's `payment_history` holds an entry with the same id that says how
 * much went on the bill (`applied`), how much went to the customer's credit
 * (`extra`) and which order it was for (`orderId`). The paid amount on orders
 * and invoices is derived from those entries and is never typed by hand.
 */
const { supabase } = require('../db');
const { id, today, nowTime, num } = require('./util');
const { asArray, collectOrderIds, invoiceStatusFromPaid, posReceiptRef, userLabel } = require('./helpers');
const { isCancelledStatus } = require('./ledger');
const { readAll } = require('./readAll');
const { billsOfPayment, returnToBills } = require('./purchasePayments');

const CENT = 0.009;
const WALK_IN = 'cust_walkin';
const ORDER_ADVANCE = 'Order Advance';
const PAYMENT_CANCELLED = 'Payment Cancelled';
const CUSTOMER_REFUND = 'Customer Refund';
const ORDER_RECEIPT_CATEGORIES = [ORDER_ADVANCE, 'Advance Applied', 'POS Sale'];
/** Rows the ERP keeps in step with orders, invoices or customer credit. */
const SYSTEM_CATEGORIES = [ORDER_ADVANCE, 'Advance Applied', 'Customer Credit', PAYMENT_CANCELLED, CUSTOMER_REFUND];

const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const round = (amount) => Number(num(amount).toFixed(2));
const historyOf = (invoice) => asArray(invoice?.payment_history);
const invoiceTotal = (invoice) => num(invoice.total != null ? invoice.total : invoice.total_amount);
const invoiceLimit = (invoice) => invoiceTotal(invoice) + num(invoice.previous_balance);
const orderKeys = (order) => [order?.order_id, order?.id].filter(Boolean).map(String);
const cancelIdFor = (paymentId) => `cancel_${paymentId}`;

function invoiceRemaining(invoice) {
  if (!invoice || isCancelledStatus(invoice.status)) return 0;
  return Math.max(0, invoiceLimit(invoice) - num(invoice.paid));
}

/** How much of the invoice's paid amount belongs to each linked order. */
function allocatePaidToOrders(invoice, orders) {
  let left = Math.max(0, num(invoice.paid));
  const history = historyOf(invoice);
  const shares = orders.map((order) => {
    const keys = orderKeys(order);
    const direct = history
      .filter((entry) => !entry.moved && keys.includes(String(entry.orderId || '')))
      .reduce((sum, entry) => sum + num(entry.applied != null ? entry.applied : entry.amount), 0);
    const share = Math.min(Math.max(0, direct), num(order.total_amount), left);
    left -= share;
    return share;
  });
  return shares.map((share, index) => {
    const add = Math.min(left, Math.max(0, num(orders[index].total_amount) - share));
    left -= add;
    return round(share + add);
  });
}

/** Net amount already moved from this invoice to the customer's credit. */
function movedToCredit(invoice) {
  return Math.max(0, -historyOf(invoice).filter((entry) => entry.moved)
    .reduce((sum, entry) => sum + num(entry.applied), 0));
}

/** Split an amount over receipts, oldest first. */
function splitOverReceipts(rows, amount) {
  let left = amount;
  const entries = rows.map((row) => {
    const applied = round(Math.min(num(row.amount), left));
    left = round(left - applied);
    return { row, applied, extra: round(num(row.amount) - applied) };
  });
  return { entries, left };
}

/** What cancelling a receipt does to an invoice, or why it cannot be done. */
function planInvoiceCancel(invoice, entry, credit) {
  const applied = num(entry.applied != null ? entry.applied : entry.amount);
  const unpaid = num(invoice.paid) - applied;
  const moved = movedToCredit(invoice);
  const mustRecall = Math.min(moved, Math.max(0, -unpaid));
  const required = num(entry.extra) + mustRecall;
  if (required > num(credit) + CENT) return { ok: false };
  const canRecall = Math.min(moved, Math.max(0, invoiceLimit(invoice) - unpaid), Math.max(0, num(credit) - num(entry.extra)));
  const recalled = round(Math.max(mustRecall, canRecall));
  return {
    ok: true,
    applied: round(applied),
    recalled,
    paid: round(Math.max(0, unpaid + recalled)),
    creditTaken: round(num(entry.extra) + recalled),
  };
}

/** Money in and out without internal entries: used credit is not cash, and a cancelled receipt never came in. */
function cashTotals(payments) {
  let cashIn = 0;
  let cashOut = 0;
  (payments || []).forEach((row) => {
    const type = String(row.type || 'inflow').toLowerCase();
    if (type === 'adjustment' || type === 'credit_applied') return;
    const out = /outflow|^out$/.test(type);
    if (row.category === PAYMENT_CANCELLED) {
      if (out) cashIn -= num(row.amount);
      else cashOut -= num(row.amount);
    } else if (out) cashOut += num(row.amount);
    else cashIn += num(row.amount);
  });
  return { cashIn, cashOut };
}

async function loadOrder(ref) {
  const key = String(ref || '').trim();
  if (!key) return null;
  const { data: byId, error } = await supabase.from('orders').select('*').eq('id', key).maybeSingle();
  if (error) throw error;
  if (byId) return byId;
  const { data: byCode } = await supabase.from('orders').select('*').eq('order_id', key).maybeSingle();
  return byCode || null;
}

async function loadLinkedOrders(invoice) {
  const found = await Promise.all(collectOrderIds({}, invoice).filter(Boolean).map(loadOrder));
  const seen = new Map();
  found.forEach((order) => {
    if (!order) return;
    if (invoice.customer_id && order.customer_id && String(invoice.customer_id) !== String(order.customer_id)) return;
    seen.set(String(order.id), order);
  });
  return [...seen.values()];
}

/** Match a column's earlier value, also when an old row holds nothing there. */
const sameAs = (query, column, value) => (value == null ? query.is(column, null) : query.eq(column, value));

/** Update an invoice only if nobody else changed its money in the meantime. */
async function updateLinkedInvoice(invoice, changes) {
  let query = supabase.from('invoices').update(changes).eq('id', invoice.id);
  ['paid', 'total', 'status'].forEach((column) => { query = sameAs(query, column, invoice[column]); });
  const { data, error } = await query.select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw fail('The linked invoice changed. Reload and try again.');
  return data;
}

async function readCredit(customerId) {
  if (!customerId) return 0;
  const { data, error } = await supabase.from('customers').select('id,credit_balance').eq('id', customerId).maybeSingle();
  if (error) throw error;
  return num(data?.credit_balance);
}

async function adjustCredit(customerId, delta) {
  if (!customerId || Math.abs(delta) <= CENT) return;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data: customer, error } = await supabase.from('customers').select('id,credit_balance').eq('id', customerId).maybeSingle();
    if (error) throw error;
    if (!customer) return;
    const next = round(num(customer.credit_balance) + delta);
    if (next < -CENT && delta < 0) throw fail('This customer credit has already been used.');
    const query = supabase.from('customers').update({ credit_balance: next }).eq('id', customerId);
    const { data: saved, error: saveError } = await sameAs(query, 'credit_balance', customer.credit_balance).select('id').maybeSingle();
    if (saveError) throw saveError;
    if (saved) return;
  }
  throw fail('The customer credit changed. Try again.');
}

/** Save an invoice's money together with the customer credit it moves. */
async function saveInvoiceMoney(invoice, { paid, history, creditDelta = 0 }) {
  const saved = await updateLinkedInvoice(invoice, {
    paid: round(paid),
    payment_history: history,
    ...(isCancelledStatus(invoice.status) ? {} : { status: invoiceStatusFromPaid(invoiceLimit(invoice), paid) }),
  });
  try {
    await adjustCredit(invoice.customer_id, creditDelta);
  } catch (err) {
    await updateLinkedInvoice(saved, { paid: invoice.paid, payment_history: historyOf(invoice), status: invoice.status });
    throw err;
  }
  return saved;
}

/**
 * Write the paid amount and balance of every order on an invoice. Pass the
 * invoice as it was before the change so that an old difference is carried
 * along unchanged until an administrator corrects it. `oldTotals` holds the
 * earlier total of an order whose price just changed.
 */
async function syncLinkedOrderBalances(invoice, before = null, oldTotals = {}) {
  if (!invoice) return null;
  const orders = await loadLinkedOrders(invoice);
  if (!orders.length) return null;
  const due = invoiceRemaining(invoice);
  const next = allocatePaidToOrders(invoice, orders);
  // Also an order that has just left the invoice had its share of the money.
  const earlier = before ? await loadLinkedOrders(before) : [];
  const earlierShares = new Map();
  if (earlier.length) {
    const priced = earlier.map((order) => ({ ...order, total_amount: oldTotals[order.id] ?? order.total_amount }));
    allocatePaidToOrders(before, priced).forEach((share, index) => earlierShares.set(earlier[index].id, share));
  }
  for (const [index, order] of orders.entries()) {
    const total = num(order.total_amount);
    const gap = earlierShares.has(order.id) ? num(order.advance_payment) - earlierShares.get(order.id) : 0;
    const paid = round(Math.min(total, Math.max(0, next[index] + (Math.abs(gap) > CENT ? gap : 0))));
    const patch = {
      advance_payment: paid,
      balance_amount: due > CENT ? round(Math.min(due, Math.max(0, total - paid))) : 0,
    };
    const { error } = await supabase.from('orders').update(patch).eq('id', order.id);
    if (error) throw error;
    Object.assign(order, patch);
  }
  return orders[0];
}

const creditMove = (amount, notes) => ({
  id: id('move'),
  date: today(),
  amount: round(amount),
  applied: round(amount),
  extra: 0,
  method: 'Customer credit',
  notes,
  moved: true,
  locked: true,
});

/**
 * After a price change: money above the new bill goes to the customer's credit;
 * if the bill goes up again, that same money comes back while it is unspent.
 */
async function settleInvoice(invoice) {
  if (!invoice || isCancelledStatus(invoice.status) || !invoice.customer_id || invoice.customer_id === WALK_IN) return invoice;
  const gap = invoiceLimit(invoice) - num(invoice.paid);
  if (gap < -CENT) {
    return saveInvoiceMoney(invoice, {
      paid: num(invoice.paid) + gap,
      history: [...historyOf(invoice), creditMove(gap, 'Bill reduced: extra payment moved to customer credit')],
      creditDelta: -gap,
    });
  }
  const moved = movedToCredit(invoice);
  if (gap > CENT && moved > CENT) {
    const back = Math.min(gap, moved, await readCredit(invoice.customer_id));
    if (back > CENT) {
      return saveInvoiceMoney(invoice, {
        paid: num(invoice.paid) + back,
        history: [...historyOf(invoice), creditMove(back, 'Bill increased: payment brought back from customer credit')],
        creditDelta: -back,
      });
    }
  }
  return invoice;
}

/** Receipts saved against an order that have not been cancelled. */
async function loadOrderReceipts(order) {
  const refs = [...new Set([...orderKeys(order), posReceiptRef(order.order_id || order.id)])];
  const { data, error } = await supabase.from('payments').select('*').in('ref_id', refs);
  if (error) throw error;
  const ids = new Set((data || []).map((row) => String(row.id)));
  return (data || [])
    .filter((row) => ORDER_RECEIPT_CATEGORIES.includes(row.category)
      && !/outflow|^out$/i.test(String(row.type || ''))
      && !ids.has(cancelIdFor(row.id)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
}

/** Receipts left behind on this order's cancelled invoice, when the order was reopened. */
async function loadReceiptsFromCancelledInvoice(order, skipIds) {
  if (!order.customer_id) return [];
  const { data, error } = await supabase.from('invoices').select('*').eq('customer_id', order.customer_id);
  if (error) throw error;
  const keys = orderKeys(order);
  const ids = (data || [])
    .filter((invoice) => isCancelledStatus(invoice.status))
    .flatMap(historyOf)
    .filter((entry) => !entry.moved && !entry.reversal && !entry.cancelled && num(entry.applied) > CENT
      && keys.includes(String(entry.orderId || '')) && !skipIds.has(String(entry.id)))
    .map((entry) => String(entry.id));
  if (!ids.length) return [];
  const { data: rows, error: rowError } = await supabase.from('payments').select('*').in('id', [...new Set(ids)]);
  if (rowError) throw rowError;
  return rows || [];
}

function orderReceiptRow(order, { amount, method, notes, date, user, balanceDue }) {
  return {
    id: id('pay'),
    date: date || today(),
    type: 'inflow',
    category: ORDER_ADVANCE,
    ref_id: order.order_id || order.id,
    customer_name: order.customer_name || '',
    customer_id: order.customer_id || '',
    party_phone: order.customer_phone || '',
    amount: round(amount),
    method: method || 'Cash',
    notes: notes || `Payment on order ${order.order_id || order.id}${user ? ` · by ${userLabel(user)}` : ''}`,
    balance_due: round(balanceDue != null ? balanceDue : Math.max(0, num(order.total_amount) - num(order.advance_payment))),
    total_amount: num(order.total_amount),
  };
}

async function insertPayment(row) {
  const { error } = await supabase.from('payments').insert(row);
  if (error) throw error;
  return row;
}

async function removePayment(paymentId) {
  const { error } = await supabase.from('payments').delete().eq('id', paymentId);
  if (error) console.error('payment rollback', paymentId, error.message);
}

/** Bring what was already paid on an order onto the invoice it has just joined. */
async function attachOrderPayments(invoice, order) {
  const advance = num(order.advance_payment);
  if (!(advance > CENT)) return invoice;
  const history = historyOf(invoice);
  const used = new Set(history.map((entry) => String(entry.id)));
  const receipts = (await loadOrderReceipts(order)).filter((row) => !used.has(String(row.id)));
  receipts.forEach((row) => used.add(String(row.id)));
  const covered = receipts.reduce((sum, row) => sum + num(row.amount), 0);
  if (covered + CENT < advance) receipts.push(...await loadReceiptsFromCancelledInvoice(order, used));

  const { entries, left } = splitOverReceipts(receipts, advance);
  let created = null;
  if (left > CENT) {
    // Orders booked before advances were kept in Payments have no receipt yet.
    created = await insertPayment(orderReceiptRow(order, {
      amount: left,
      method: order.payment_method,
      notes: `Advance received on order ${order.order_id || order.id}`,
    }));
    entries.push({ row: created, applied: left, extra: 0 });
  }
  const added = entries.filter((entry) => entry.applied > CENT || entry.extra > CENT);
  try {
    return await saveInvoiceMoney(invoice, {
      paid: num(invoice.paid) + added.reduce((sum, entry) => sum + entry.applied, 0),
      history: [...history, ...added.map(({ row, applied, extra }) => ({
        id: row.id,
        date: row.date || today(),
        amount: num(row.amount),
        applied,
        extra,
        method: row.method || 'Cash',
        notes: row.notes || '',
        orderId: order.order_id || order.id,
        locked: true,
      }))],
    });
  } catch (err) {
    if (created) await removePayment(created.id);
    throw err;
  }
}

/** Receive money on an order that has no invoice yet. */
async function recordOrderPayment(order, body, user) {
  const amount = round(body.amount);
  if (!(amount > 0)) throw fail('Enter a valid payment amount', 400);
  if (isCancelledStatus(order.status)) throw fail('A cancelled order cannot receive payment.');
  const total = num(order.total_amount);
  const paidBefore = num(order.advance_payment);
  const applied = round(Math.min(amount, Math.max(0, total - paidBefore)));
  const extra = round(amount - applied);
  if (extra > CENT && (!order.customer_id || order.customer_id === WALK_IN)) {
    throw fail('The amount is more than the balance of this order.', 400);
  }
  const paid = round(paidBefore + applied);
  const row = await insertPayment(orderReceiptRow(order, { ...body, amount, user, balanceDue: total - paid }));
  let saved;
  try {
    saved = await updateOrderMoney(order, paid);
    await adjustCredit(order.customer_id, extra);
  } catch (err) {
    if (saved) await updateOrderMoney(saved, paidBefore);
    await removePayment(row.id);
    throw err;
  }
  return { order: saved, payment: row, applied, extra };
}

async function updateOrderMoney(order, paid) {
  const query = supabase.from('orders').update({
    advance_payment: round(paid),
    balance_amount: isCancelledStatus(order.status) ? 0 : round(Math.max(0, num(order.total_amount) - paid)),
  }).eq('id', order.id);
  const { data, error } = await sameAs(query, 'advance_payment', order.advance_payment).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw fail('The order changed. Reload it and try again.');
  return data;
}

const keepsCredit = (customerId) => !!customerId && customerId !== WALK_IN;

/** An invoice was cancelled: what was paid on it becomes the customer's credit. Returns that amount. */
async function creditCancelledInvoice(invoice, order = null) {
  const paid = num(invoice.paid);
  if (!(paid > CENT) || !keepsCredit(invoice.customer_id)) return 0;
  const orderId = order ? order.order_id || order.id : '';
  await saveInvoiceMoney(invoice, {
    paid: 0,
    // The receipts keep their order, so they are found again if it is opened again.
    history: [
      ...historyOf(invoice).map((entry) => (orderId && !entry.moved && !entry.orderId ? { ...entry, orderId } : entry)),
      creditMove(-paid, 'Invoice cancelled: payment moved to customer credit'),
    ],
    creditDelta: paid,
  });
  return paid;
}

/**
 * An order was cancelled. `onInvoice` is the part of its payment that its invoice
 * already dealt with; the rest becomes the customer's credit.
 */
async function creditCancelledOrder(order, onInvoice = 0) {
  const advance = num(order.advance_payment);
  if (!(advance > CENT) || !keepsCredit(order.customer_id)) return { order, credited: 0 };
  let credited = Math.max(0, advance - onInvoice);
  if (/^pos$/i.test(String(order.doc_type || ''))) {
    // A counter sale whose payment entry was deleted has no money to give back.
    const received = (await loadOrderReceipts(order)).reduce((sum, row) => sum + num(row.amount), 0);
    credited = Math.min(credited, received);
  }
  const saved = await updateOrderMoney(order, 0);
  try {
    await adjustCredit(order.customer_id, credited);
  } catch (err) {
    await updateOrderMoney(saved, advance);
    throw err;
  }
  return { order: saved, credited: round(credited) };
}

/** What was received for an order and is not in use on another invoice. */
async function receivedForOrder(order) {
  const receipts = await loadOrderReceipts(order);
  const ids = new Set(receipts.map((row) => String(row.id)));
  receipts.push(...await loadReceiptsFromCancelledInvoice(order, ids));
  receipts.forEach((row) => ids.add(String(row.id)));
  const total = receipts.reduce((sum, row) => sum + num(row.amount), 0);
  if (!ids.size) return 0;
  const { data, error } = await supabase.from('invoices').select('*').eq('customer_id', order.customer_id);
  if (error) throw error;
  const used = (data || []).filter((invoice) => !isCancelledStatus(invoice.status)).flatMap(historyOf)
    .filter((entry) => ids.has(String(entry.id)))
    .reduce((sum, entry) => sum + num(entry.applied != null ? entry.applied : entry.amount), 0);
  return Math.max(0, total - used);
}

/** Same rule as settleInvoice, for an order that has no invoice yet. */
async function settleOrder(order) {
  if (isCancelledStatus(order.status) || !order.customer_id || order.customer_id === WALK_IN) return order;
  const total = num(order.total_amount);
  const paid = num(order.advance_payment);
  if (paid > total + CENT) {
    const saved = await updateOrderMoney(order, total);
    await adjustCredit(order.customer_id, paid - total);
    return saved;
  }
  if (paid + CENT < total) {
    const received = await receivedForOrder(order);
    const back = Math.min(total - paid, Math.max(0, received - paid));
    const use = back > CENT ? Math.min(back, await readCredit(order.customer_id)) : 0;
    if (use > CENT) {
      await adjustCredit(order.customer_id, -use);
      return updateOrderMoney(order, paid + use);
    }
  }
  return order;
}

async function findInvoiceWithPayment(payment) {
  const find = (rows) => {
    const holders = (rows || []).filter((invoice) => historyOf(invoice)
      .some((entry) => String(entry.id) === String(payment.id)));
    return holders.find((invoice) => !isCancelledStatus(invoice.status)) || holders[0] || null;
  };
  if (payment.customer_id) {
    const { data, error } = await supabase.from('invoices').select('*').eq('customer_id', payment.customer_id);
    if (error) throw error;
    const holder = find(data);
    if (holder) return holder;
  }
  const { data, error } = await supabase.from('invoices').select('*').eq('invoice_no', payment.ref_id || '-');
  if (error) throw error;
  return find(data);
}

/** A customer receipt that sat as credit and was later spent on invoices. */
const wasUsedAsCredit = (payment) => /· applied to invoice/.test(String(payment.notes || ''));

/** Linked receipts must be cancelled, not edited or deleted, or the paid amounts drift apart. */
async function isLinkedPayment(payment) {
  if (SYSTEM_CATEGORIES.includes(payment.category) || wasUsedAsCredit(payment)) return true;
  if (/outflow|^out$/i.test(String(payment.type || ''))) return (await billsOfPayment(payment)).length > 0;
  return !!(await findInvoiceWithPayment(payment));
}

const CREDIT_USED = 'Part of this payment is in customer credit that has already been used, so it cannot be cancelled.';

/** Undo a wrong receipt. The original row stays; a matching reversal is added beside it. */
async function cancelPayment(paymentId, reason, user) {
  const why = String(reason || '').trim().slice(0, 300);
  if (why.length < 3) throw fail('Write the reason for cancelling this payment.', 400);
  const { data: payment, error } = await supabase.from('payments').select('*').eq('id', paymentId).maybeSingle();
  if (error) throw error;
  if (!payment) throw fail('Payment not found', 404);
  const outflow = /outflow|^out$/i.test(String(payment.type || ''));
  if (payment.category === PAYMENT_CANCELLED) throw fail('This entry is itself a cancellation.');
  if (payment.type === 'adjustment') throw fail('This entry used customer credit. No cash was received, so there is nothing to cancel.');
  const bills = outflow ? await billsOfPayment(payment) : [];
  if (outflow && payment.category !== CUSTOMER_REFUND && !bills.length) throw fail('This entry is not linked to a bill. Edit or delete it instead.');

  const amount = num(payment.amount);
  let invoice = outflow ? null : await findInvoiceWithPayment(payment);
  let order = null;
  if (payment.category === ORDER_ADVANCE || (invoice && isCancelledStatus(invoice.status))) {
    const entry = invoice && historyOf(invoice).find((item) => String(item.id) === String(payment.id));
    order = await loadOrder(entry?.orderId || payment.ref_id);
    // The order was opened again after its invoice was cancelled, and its payment came back to it.
    if (invoice && isCancelledStatus(invoice.status) && order && !isCancelledStatus(order.status)
      && num(order.advance_payment) > CENT) invoice = null;
  }
  const stamp = `Cancelled ${today()} ${nowTime()} by ${userLabel(user)}: ${why}`;
  let apply;

  if (bills.length) {
    apply = () => returnToBills(bills);
  } else if (outflow) {
    apply = () => adjustCredit(payment.customer_id, amount);
  } else if (invoice) {
    const history = historyOf(invoice);
    const entry = history.find((item) => String(item.id) === String(payment.id));
    const plan = planInvoiceCancel(invoice, entry, await readCredit(invoice.customer_id));
    if (!plan.ok) throw fail(CREDIT_USED);
    apply = async () => {
      const saved = await saveInvoiceMoney(invoice, {
        paid: plan.paid,
        creditDelta: -plan.creditTaken,
        history: [
          ...history.map((item) => (item === entry ? { ...item, cancelled: true, cancelNote: stamp } : item)),
          {
            id: cancelIdFor(payment.id),
            date: today(),
            amount: -amount,
            applied: -plan.applied,
            extra: -num(entry.extra),
            method: payment.method || '',
            notes: stamp,
            orderId: entry.orderId || '',
            reversal: true,
            locked: true,
          },
          ...(plan.recalled > CENT ? [creditMove(plan.recalled, 'Payment cancelled: money brought back from customer credit')] : []),
        ],
      });
      if (!isCancelledStatus(saved.status)) await syncLinkedOrderBalances(saved, invoice);
    };
  } else if (order || payment.category === ORDER_ADVANCE) {
    apply = async () => {
      if (!order) return;
      const received = (await loadOrderReceipts(order))
        .filter((row) => String(row.id) !== String(payment.id))
        .reduce((sum, row) => sum + num(row.amount), 0);
      const paid = num(order.advance_payment);
      const withoutReceipt = Math.max(0, paid - received - amount);
      const nextPaid = round(Math.min(num(order.total_amount), withoutReceipt + received));
      const saved = await updateOrderMoney(order, nextPaid);
      try {
        await adjustCredit(order.customer_id, -(amount - (paid - nextPaid)));
      } catch {
        await updateOrderMoney(saved, paid);
        throw fail(CREDIT_USED);
      }
    };
  } else if (payment.category === 'Customer Credit') {
    if (num(payment.balance_due) + CENT < amount) throw fail(CREDIT_USED);
    apply = async () => {
      await adjustCredit(payment.customer_id, -amount);
      const { error: emptyError } = await supabase.from('payments').update({ balance_due: 0 }).eq('id', payment.id);
      if (emptyError) throw emptyError;
    };
  } else if (wasUsedAsCredit(payment)) {
    throw fail(CREDIT_USED);
  } else if (payment.category === 'POS Sale') {
    throw fail('Correct a POS payment from its sale.');
  } else {
    // A receipt that was never linked to an order or invoice: only the cash entry is reversed.
    apply = async () => {};
  }

  // The fixed id lets only one cancellation of a payment through.
  const reversal = {
    ...payment,
    id: cancelIdFor(payment.id),
    type: outflow ? 'inflow' : 'outflow',
    category: PAYMENT_CANCELLED,
    notes: stamp,
    balance_due: 0,
  };
  delete reversal.created_at;
  // Only the payment itself lists the bills it was used on.
  delete reversal.vendor_allocations;
  delete reversal.vendor_whatsapp;
  const { error: reversalError } = await supabase.from('payments').insert(reversal);
  if (reversalError) {
    if (/duplicate|unique|already exists/i.test(`${reversalError.message} ${reversalError.code}`) || reversalError.code === '23505') {
      throw fail('This payment is already cancelled.');
    }
    throw reversalError;
  }
  try {
    await apply();
  } catch (err) {
    await removePayment(reversal.id);
    throw err;
  }
  await supabase.from('payments').update({ notes: `${payment.notes || ''} · ${stamp}`.replace(/^ · /, '') }).eq('id', payment.id);
  return { payment: { ...payment, notes: stamp }, reversal };
}

/** Give a customer's credit back in cash. */
async function refundCredit(customer, body, user) {
  const amount = round(body.amount);
  if (!(amount > 0)) throw fail('Enter a valid refund amount', 400);
  if (amount > num(customer.credit_balance) + CENT) throw fail('The refund is more than this customer credit.', 400);
  await adjustCredit(customer.id, -amount);
  const row = {
    id: id('pay'),
    date: body.date || today(),
    type: 'outflow',
    category: CUSTOMER_REFUND,
    ref_id: customer.id,
    customer_name: customer.name || '',
    customer_id: customer.id,
    party_phone: customer.phone || '',
    amount,
    method: body.method || 'Cash',
    notes: `${body.notes ? `${body.notes} · ` : ''}Credit returned by ${userLabel(user)}`,
    balance_due: 0,
    total_amount: amount,
  };
  try {
    await insertPayment(row);
  } catch (err) {
    await adjustCredit(customer.id, amount);
    throw err;
  }
  // Receipts that were still waiting as credit are now partly or fully returned.
  let left = amount;
  const { data: waiting } = await supabase.from('payments').select('*').eq('customer_id', customer.id).eq('category', 'Customer Credit');
  for (const receipt of waiting || []) {
    const use = Math.min(left, num(receipt.balance_due));
    if (use > CENT) {
      left -= use;
      await supabase.from('payments').update({ balance_due: round(num(receipt.balance_due) - use) }).eq('id', receipt.id);
    }
  }
  return row;
}

/** An invoice whose orders show a different paid amount, or null when they agree. */
function invoiceMismatch(invoice, orders) {
  if (isCancelledStatus(invoice.status) || !orders.length) return null;
  const due = invoiceRemaining(invoice);
  const shares = allocatePaidToOrders(invoice, orders);
  const lines = orders.map((order, index) => ({
    id: order.id,
    orderId: order.order_id || order.id,
    total: num(order.total_amount),
    paid: num(order.advance_payment),
    invoiceShare: shares[index],
  }));
  const differs = lines.some((line) => {
    if (Math.abs(line.paid - line.invoiceShare) <= 1) return false;
    // A discount or tax makes the amounts differ although the same balance is due.
    return !(lines.length === 1 && Math.abs(line.total - line.paid - due) <= 1);
  });
  if (!differs) return null;
  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_no || invoice.id,
    date: invoice.date || '',
    customerName: invoice.customer_name || '',
    invoiceTotal: invoiceLimit(invoice),
    invoicePaid: num(invoice.paid),
    ordersPaid: round(lines.reduce((sum, line) => sum + line.paid, 0)),
    orders: lines,
  };
}

/**
 * Older versions copied a customer's open balance onto each new invoice while
 * the old bill stayed open. Find what is still due in both places.
 */
function doubledBalances(orders, invoices) {
  const live = invoices.filter((invoice) => !isCancelledStatus(invoice.status));
  const billed = new Set(live.flatMap((invoice) => collectOrderIds({}, invoice).map(String)));
  const bills = [
    ...live.map((row) => ({ row, name: row.invoice_no || row.id, due: invoiceRemaining(row) })),
    ...orders.filter((order) => !isCancelledStatus(order.status) && !/quotation/i.test(order.doc_type || '')
      && !orderKeys(order).some((key) => billed.has(key)))
      .map((row) => ({ row, name: row.order_id || row.id, due: num(row.balance_amount) })),
  ].filter((bill) => bill.due > CENT);
  const madeAt = (row) => String(row.created_at || row.date || '');
  return live.filter((invoice) => invoice.customer_id && num(invoice.previous_balance) > CENT && invoiceRemaining(invoice) > CENT)
    .map((invoice) => {
      const older = bills.filter(({ row }) => row !== invoice
        && String(row.customer_id || '') === String(invoice.customer_id) && madeAt(row) < madeAt(invoice));
      const counted = round(Math.min(num(invoice.previous_balance), older.reduce((sum, bill) => sum + bill.due, 0)));
      return counted > CENT && {
        kind: 'previous',
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_no || invoice.id,
        date: invoice.date || '',
        madeAt: madeAt(invoice),
        customerName: invoice.customer_name || '',
        previousBalance: num(invoice.previous_balance),
        counted,
        otherBills: older.map((bill) => bill.name),
        orders: [],
      };
    }).filter(Boolean)
    // Newest first: each correction lowers what the older ones are compared with.
    .sort((a, b) => b.madeAt.localeCompare(a.madeAt));
}

/** The orders an invoice bills, as they are written on it. */
const billedRefs = (invoice) => collectOrderIds({}, invoice).filter(Boolean).map(String);
const sameCustomer = (a, b) => String(a.customer_id || '') === String(b.customer_id || '');

/** Another live invoice that bills one of the same orders, or null. */
async function findDuplicateInvoice(invoice) {
  const refs = billedRefs(invoice);
  if (!invoice.customer_id || !refs.length) return null;
  const { data, error } = await supabase.from('invoices').select('id,invoice_no,customer_id,order_id,order_ids,status')
    .eq('customer_id', invoice.customer_id);
  if (error) throw error;
  return (data || []).find((other) => other.id !== invoice.id && !isCancelledStatus(other.status)
    && billedRefs(other).some((ref) => refs.includes(ref))) || null;
}

/** Entries on an invoice that stand for money received or credit used, and still count. */
const standingEntries = (invoice) => historyOf(invoice)
  .filter((entry) => !entry.moved && !entry.reversal && !entry.cancelled && !entry.correction);
const isCreditEntry = (entry) => entry.method === 'Advance';
const isTwin = (a, b) => a.id !== b.id && num(a.amount) === num(b.amount)
  && String(a.date) === String(b.date) && String(a.notes || '') === String(b.notes || '');

/** What has to be undone when one of two invoices for the same order goes. */
function planDuplicate(keep, drop, payments) {
  const byId = new Map(payments.map((row) => [String(row.id), row]));
  const live = (row) => row && !byId.has(cancelIdFor(row.id)) && !/outflow|^out$/i.test(String(row.type || ''));
  const entries = standingEntries(drop);
  const credit = round(entries.filter(isCreditEntry).reduce((sum, entry) => sum + num(entry.applied), 0));
  const receipts = entries.filter((entry) => !isCreditEntry(entry)).map((entry) => byId.get(String(entry.id))).filter(live);
  // An older fault saved one advance as two receipts, with only one of them on the invoice.
  const onBills = new Set([keep, drop].flatMap(historyOf).map((entry) => String(entry.id)));
  const listed = payments.filter((row) => onBills.has(String(row.id)));
  const strays = payments.filter((row) => live(row) && row.category === 'Invoice Payment' && !onBills.has(String(row.id))
    && !wasUsedAsCredit(row) && [keep, drop].some((invoice) => String(row.ref_id) === String(invoice.invoice_no))
    && listed.some((other) => String(other.ref_id) === String(row.ref_id) && isTwin(row, other)));
  return { receipts: [...receipts, ...strays], credit };
}

/** Why `drop` cannot simply go in favour of `keep`, or '' when it can. */
function duplicateProblem(keep, drop) {
  if (isCancelledStatus(keep.status) || isCancelledStatus(drop.status)) return 'One of these invoices is already cancelled. Reload the page.';
  const kept = billedRefs(keep);
  const dropped = billedRefs(drop);
  if (!sameCustomer(keep, drop) || !dropped.length || !dropped.every((ref) => kept.includes(ref))) {
    return 'These two invoices are not for the same order.';
  }
  if (num(drop.previous_balance) > CENT) return `${drop.invoice_no} also carries an older balance. Correct that first.`;
  if (invoiceRemaining(keep) > CENT && num(drop.paid) > CENT) {
    return `${keep.invoice_no} is not fully paid, but money was received on ${drop.invoice_no}. Keep the paid invoice instead.`;
  }
  return '';
}

/** Orders billed on two live invoices, with the invoice that looks right first. */
function listDuplicateInvoices(orders, invoices, payments) {
  const totals = new Map(orders.flatMap((order) => orderKeys(order).map((key) => [key, num(order.total_amount)])));
  const live = invoices.filter((invoice) => !isCancelledStatus(invoice.status) && invoice.customer_id);
  const receiptIds = new Set(payments.map((row) => String(row.id)));
  const byRef = new Map();
  live.forEach((invoice) => billedRefs(invoice).forEach((ref) => byRef.set(ref, [...(byRef.get(ref) || []), invoice])));
  const rank = (invoice) => [
    Math.abs(billedRefs(invoice).reduce((sum, ref) => sum + (totals.get(ref) || 0), 0) - invoiceTotal(invoice)) <= 1,
    invoiceRemaining(invoice) <= CENT,
    standingEntries(invoice).some((entry) => receiptIds.has(String(entry.id))),
  ].reduce((score, good) => score * 2 + (good ? 1 : 0), 0);
  const facts = (invoice) => ({
    id: invoice.id,
    invoiceNumber: invoice.invoice_no || invoice.id,
    total: invoiceTotal(invoice),
    paid: num(invoice.paid),
    due: invoiceRemaining(invoice),
  });
  const seen = new Set();
  const rows = [];
  byRef.forEach((group) => {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const pair = [group[i], group[j]];
        const key = pair.map((invoice) => invoice.id).sort().join('|');
        if (seen.has(key) || !sameCustomer(...pair)) continue;
        seen.add(key);
        pair.sort((a, b) => rank(b) - rank(a) || String(a.created_at || a.date).localeCompare(String(b.created_at || b.date)));
        const choices = [pair, [pair[1], pair[0]]].map(([keep, drop]) => {
          const plan = planDuplicate(keep, drop, payments);
          return {
            keep: facts(keep),
            cancel: facts(drop),
            problem: duplicateProblem(keep, drop),
            cancelledPayments: plan.receipts.map((row) => ({ id: row.id, date: row.date, amount: num(row.amount) })),
            creditBack: plan.credit,
          };
        });
        rows.push({
          kind: 'duplicate',
          invoiceId: pair[0].id,
          invoiceNumber: pair[0].invoice_no || pair[0].id,
          date: pair[0].date || '',
          customerName: pair[0].customer_name || '',
          orderIds: billedRefs(pair[1]).filter((ref) => billedRefs(pair[0]).includes(ref)),
          choices,
          orders: [],
        });
      }
    }
  });
  // First the customers who are asked for money they do not owe.
  const wrongDue = (row) => row.choices[0].cancel.due;
  return rows.sort((a, b) => wrongDue(b) - wrongDue(a) || String(b.date).localeCompare(String(a.date)));
}

/**
 * An administrator says that `dropId` repeats `keepId`: its receipts were entered
 * twice, so they are cancelled, and it no longer counts in the customer's account.
 * If a step fails the invoice stays open and the same call can be made again.
 */
async function clearDuplicateInvoice(keepId, dropId, user) {
  const load = async (invoiceId) => {
    const { data, error } = await supabase.from('invoices').select('*').eq('id', invoiceId || '-').maybeSingle();
    if (error) throw error;
    if (!data) throw fail('Invoice not found', 404);
    return data;
  };
  const [keep, drop] = await Promise.all([load(keepId), load(dropId)]);
  if (keep.id === drop.id) throw fail('Choose two different invoices.', 400);
  const problem = duplicateProblem(keep, drop);
  if (problem) throw fail(problem);
  const { data: payments, error } = await supabase.from('payments').select('*').eq('customer_id', keep.customer_id);
  if (error) throw error;
  const plan = planDuplicate(keep, drop, payments || []);
  const why = `Entered twice, ${drop.invoice_no} repeats ${keep.invoice_no}`;
  for (const receipt of plan.receipts) await cancelPayment(receipt.id, why, user);

  const current = await load(drop.id);
  const note = `Cancelled ${today()} ${nowTime()} by ${userLabel(user)}: ${why}`;
  const cancelled = await saveInvoiceMoney(current, {
    paid: 0,
    // Marked as cancelled, so no later step takes them for money of this order.
    history: historyOf(current).map((entry) => (entry.reversal || entry.cancelled ? entry : { ...entry, cancelled: true, cancelNote: note })),
    creditDelta: plan.credit,
  });
  await updateLinkedInvoice(cancelled, { status: 'Cancelled', notes: [current.notes, note].filter(Boolean).join(' | ') });
  await syncLinkedOrderBalances(await load(keep.id));
  return { keep: await load(keep.id), dropped: await load(drop.id), cancelledPayments: plan.receipts.length };
}

async function listMismatches() {
  const [orders, invoices, payments] = await Promise.all([
    readAll('orders', 'id,order_id,date,created_at,doc_type,customer_id,total_amount,advance_payment,balance_amount,status'),
    readAll('invoices', 'id,invoice_no,date,created_at,customer_id,customer_name,order_id,order_ids,total,previous_balance,paid,status,payment_history'),
    readAll('payments', 'id,date,type,category,ref_id,customer_id,amount,notes'),
  ]);
  const byKey = new Map(orders.flatMap((order) => orderKeys(order).map((key) => [key, order])));
  const differing = invoices.map((invoice) => {
    const linked = [...new Set(collectOrderIds({}, invoice).map((key) => byKey.get(String(key))).filter(Boolean))]
      .filter((order) => !isCancelledStatus(order.status)
        && (!invoice.customer_id || !order.customer_id || String(order.customer_id) === String(invoice.customer_id)));
    return invoiceMismatch(invoice, linked);
  }).filter(Boolean).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const duplicates = listDuplicateInvoices(orders, invoices, payments);
  // The payments of these are put right together with the invoice.
  const repeated = new Set(duplicates.flatMap((row) => row.choices.map((choice) => choice.keep.id)));
  return [...duplicates, ...doubledBalances(orders, invoices), ...differing.filter((row) => !repeated.has(row.invoiceId))];
}

/** Administrator states the right paid amount for an invoice on the mismatch list. */
async function correctMismatch(invoice, { amount, reason }, user) {
  const right = round(amount);
  const why = String(reason || '').trim().slice(0, 300);
  if (amount === '' || amount == null || !Number.isFinite(Number(amount)) || right < 0) throw fail('Enter the correct paid amount.', 400);
  if (why.length < 3) throw fail('Write the reason for this correction.', 400);
  if (right > invoiceLimit(invoice) + CENT) throw fail('The paid amount cannot be more than the invoice total.', 400);
  const orders = await loadLinkedOrders(invoice);
  if (!invoiceMismatch(invoice, orders)) {
    throw fail('This invoice and its orders already agree. Use Receive Payment or cancel the wrong payment.');
  }
  const difference = round(right - num(invoice.paid));
  // Money missing from the invoice goes to the orders that already show it.
  const shares = allocatePaidToOrders(invoice, orders);
  const parts = [];
  let left = difference;
  orders.forEach((order, index) => {
    const part = round(Math.min(left, num(order.advance_payment) - shares[index]));
    if (part > CENT) {
      parts.push({ orderId: order.order_id || order.id, part });
      left = round(left - part);
    }
  });
  if (!parts.length || Math.abs(left) > CENT) parts.push({ orderId: '', part: left });
  const saved = await saveInvoiceMoney(invoice, {
    paid: right,
    history: [...historyOf(invoice), ...parts.map(({ orderId, part }) => ({
      id: id('fix'),
      date: today(),
      amount: part,
      applied: part,
      extra: 0,
      orderId,
      method: 'Correction',
      notes: `Paid amount confirmed as ${right} (was ${num(invoice.paid)}) ${today()} ${nowTime()} by ${userLabel(user)}: ${why}`,
      correction: true,
      locked: true,
    }))],
  });
  await syncLinkedOrderBalances(saved);
  return saved;
}

module.exports = {
  CENT,
  ORDER_ADVANCE,
  PAYMENT_CANCELLED,
  adjustCredit,
  allocatePaidToOrders,
  attachOrderPayments,
  cancelPayment,
  cashTotals,
  clearDuplicateInvoice,
  correctMismatch,
  findDuplicateInvoice,
  historyOf,
  insertPayment,
  invoiceLimit,
  invoiceMismatch,
  invoiceRemaining,
  isLinkedPayment,
  listMismatches,
  loadOrder,
  loadOrderReceipts,
  orderReceiptRow,
  planInvoiceCancel,
  recordOrderPayment,
  refundCredit,
  removePayment,
  saveInvoiceMoney,
  settleInvoice,
  settleOrder,
  creditCancelledInvoice,
  creditCancelledOrder,
  syncLinkedOrderBalances,
  updateLinkedInvoice,
};
