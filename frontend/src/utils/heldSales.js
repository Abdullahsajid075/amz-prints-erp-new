/** Sales put on hold at the till. Kept on this computer until resumed or removed. */
const KEY = 'amz_pos_held_sales';
const OLD_KEY = 'amz_pos_held_sale';

export function readHeldSales() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(KEY)) || [];
    // The till used to keep a single held sale in the tab.
    const old = JSON.parse(sessionStorage.getItem(OLD_KEY));
    if (old?.cart?.length) {
      list = [{ ...old, id: 'held_old', at: new Date().toISOString() }, ...list];
      writeHeldSales(list);
    }
    sessionStorage.removeItem(OLD_KEY);
  } catch { /* unreadable: start clean */ }
  return Array.isArray(list) ? list.filter((sale) => sale?.id && Array.isArray(sale.cart)) : [];
}

/** False when this browser could not store the list, so the cart must not be cleared. */
export function writeHeldSales(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
