const num = (value) => Number(value) || 0;
const words = (value) => String(value || '').trim().toLowerCase();

export const purchaseTotal = (row) => num(row.totalAmount ?? row.total);

/** Purchase orders that still stand. A cancelled one was never bought. */
export const livePurchases = (purchases = []) => purchases.filter((row) => !/cancel|void|revers/i.test(String(row.status || '')));

/**
 * An order becomes a bill when its goods are received. Until then nothing is owed and nothing is spent.
 * Older rows kept a payment status, so their delivery date or stock mark says that they arrived.
 * The API decides the same way in api/_lib/lib/spending.js.
 */
export const isBill = (row = {}) => livePurchases([row]).length === 1
  && (/^received/i.test(String(row.status || '').trim()) || !!String(row.actualDeliveryDate || '').trim() || /\[STOCK_APPLIED\]/i.test(String(row.notes || '')));
export const purchaseBills = (purchases = []) => purchases.filter(isBill);
/** The day the goods came, which is the day the bill counts. */
export const billDate = (row) => row.actualDeliveryDate || row.date || row.purchaseDate || '';

/** What is still owed on one purchase. An order that has not arrived is no debt. */
export function purchaseOutstanding(row = {}) {
  if (!isBill(row) || /fully\s*paid|^paid$/i.test(String(row.status || ''))) return 0;
  return Math.max(0, purchaseTotal(row) - num(row.paidAmount ?? row.paid));
}

/**
 * What a list of purchases costs. The bill is the expense, on its own date, whether or not it is paid yet:
 * paying it later is not a second expense, and selling the goods does not take the cost off again.
 * The API counts the same way in api/_lib/lib/spending.js.
 */
export const purchaseSpending = (purchases) => purchaseBills(purchases).reduce((sum, row) => sum + purchaseTotal(row), 0);

/** Leaves out expense entries that only pay a purchase order, because that order is counted itself. */
export function withoutBillPayments(expenses = [], purchases = []) {
  const known = new Set(livePurchases(purchases)
    .flatMap((row) => [row.vendorName, row.poNumber || row.purchaseNo]).map(words).filter(Boolean));
  return expenses.filter((row) => {
    if (!/^(purchase|vendor) payment$/i.test(String(row.category || '').trim())) return true;
    // Written by Payments as "Payment Out · party · Ref number".
    return !String(row.description || '').split('·').map((part) => words(part).replace(/^ref\s+/, '')).some((part) => known.has(part));
  });
}
