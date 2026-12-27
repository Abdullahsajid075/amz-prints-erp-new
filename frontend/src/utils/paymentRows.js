const PAYMENT_CANCELLED = 'Payment Cancelled';
const CANCELLABLE = ['Invoice Payment', 'Order Advance', 'Customer Credit', 'Customer Refund', 'Vendor Payment'];
const PAID_OUT = ['Customer Refund', 'Vendor Payment'];
const SYSTEM_ONLY = ['Order Advance', 'Advance Applied', 'Customer Credit', 'Customer Refund', PAYMENT_CANCELLED];

const isOut = (row) => /outflow|^out$/i.test(String(row?.type || ''));
const isCredit = (row) => /^(adjustment|credit_applied)$/i.test(String(row?.type || ''));

/** Money in and out. Used credit is not cash, and a cancelled payment never came in. */
export function cashTotals(payments = []) {
  let cashIn = 0;
  let cashOut = 0;
  payments.forEach((row) => {
    const amount = Number(row?.amount) || 0;
    if (isCredit(row)) return;
    if (row.category === PAYMENT_CANCELLED) {
      if (isOut(row)) cashIn -= amount;
      else cashOut -= amount;
    } else if (isOut(row)) cashOut += amount;
    else cashIn += amount;
  });
  return { cashIn, cashOut };
}

/** Money spent, for expense reports: returned customer money and cancellations are not expenses. */
export const isSpending = (row) => isOut(row) && row.category !== PAYMENT_CANCELLED && row.category !== 'Customer Refund';

/** What the Payments page may offer for a row: 'cancelled', 'cancel', 'edit' or 'none'. */
export function paymentAction(row, cancelledIds = new Set()) {
  if (row.category === PAYMENT_CANCELLED) return 'none';
  if (cancelledIds.has(String(row.id))) return 'cancelled';
  if (isCredit(row)) return 'none';
  // A vendor payment is tied to its bills, so it is cancelled and entered again.
  if (String(row.id).startsWith('vpay_')) return 'cancel';
  if (CANCELLABLE.includes(row.category) && (!isOut(row) || PAID_OUT.includes(row.category))) return 'cancel';
  return SYSTEM_ONLY.includes(row.category) ? 'none' : 'edit';
}

export function cancelledPaymentIds(payments = []) {
  return new Set(payments
    .filter((row) => row.category === PAYMENT_CANCELLED)
    .map((row) => String(row.id).replace(/^cancel_/, '')));
}
