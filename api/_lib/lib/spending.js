const num = (value) => Number(value) || 0;
const words = (value) => String(value || '').trim().toLowerCase();

/** Purchase orders that still stand. A cancelled one was never bought. */
const livePurchases = (purchases = []) => purchases.filter((row) => !/cancel|void|revers/i.test(String(row.status || '')));

/**
 * What a list of purchases costs. The bill is the expense, on its own date, whether or not it is paid yet:
 * paying it later is not a second expense, and selling the goods does not take the cost off again.
 */
const purchaseSpending = (purchases) => livePurchases(purchases).reduce((sum, row) => sum + num(row.total), 0);

/** Leaves out expense entries that only pay a purchase order, because that order is counted itself. */
function withoutBillPayments(expenses = [], purchases = []) {
  const known = new Set(livePurchases(purchases)
    .flatMap((row) => [row.vendor_name, row.purchase_no]).map(words).filter(Boolean));
  return expenses.filter((row) => {
    if (!/^(purchase|vendor) payment$/i.test(String(row.category || '').trim())) return true;
    // Written by Payments as "Payment Out · party · Ref number".
    return !String(row.description || '').split('·').map((part) => words(part).replace(/^ref\s+/, '')).some((part) => known.has(part));
  });
}

module.exports = { livePurchases, purchaseSpending, withoutBillPayments };
