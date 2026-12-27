const num = (value) => Number(value) || 0;
const words = (value) => String(value || '').trim().toLowerCase();

export const purchaseTotal = (row) => num(row.totalAmount ?? row.total);

/** Purchase orders that still stand. A cancelled one was never bought. */
export const livePurchases = (purchases = []) => purchases.filter((row) => !/cancel|void|revers/i.test(String(row.status || '')));

/**
 * What a list of purchases costs. The bill is the expense, on its own date, whether or not it is paid yet:
 * paying it later is not a second expense, and selling the goods does not take the cost off again.
 * The API counts the same way in api/_lib/lib/spending.js.
 */
export const purchaseSpending = (purchases) => livePurchases(purchases).reduce((sum, row) => sum + purchaseTotal(row), 0);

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
