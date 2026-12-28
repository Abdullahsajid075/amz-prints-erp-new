const { num, dateKey } = require('./util');

const words = (value) => String(value || '').trim().toLowerCase();

/** Purchase orders that still stand. A cancelled one was never bought. */
const livePurchases = (purchases = []) => purchases.filter((row) => !/cancel|void|revers/i.test(String(row.status || '')));

/**
 * An order becomes a bill when its goods are received. Until then nothing is owed and nothing is spent.
 * Older rows kept a payment status, so their delivery date or stock mark says that they arrived.
 * The screens decide the same way in frontend/src/utils/spending.js.
 */
const isBill = (row) => livePurchases([row]).length === 1
  && (/^received/i.test(String(row.status || '').trim()) || !!String(row.actual_delivery_date || '').trim() || /\[STOCK_APPLIED\]/i.test(String(row.notes || '')));
const purchaseBills = (purchases = []) => purchases.filter(isBill);
/** The day the goods came, which is the day the bill counts. */
const billDate = (row) => dateKey(row.actual_delivery_date) || dateKey(row.date);

/**
 * What a list of purchases costs. The bill is the expense, on its own date, whether or not it is paid yet:
 * paying it later is not a second expense, and selling the goods does not take the cost off again.
 */
const purchaseSpending = (purchases) => purchaseBills(purchases).reduce((sum, row) => sum + num(row.total), 0);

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

module.exports = { billDate, isBill, livePurchases, purchaseBills, purchaseSpending, withoutBillPayments };
