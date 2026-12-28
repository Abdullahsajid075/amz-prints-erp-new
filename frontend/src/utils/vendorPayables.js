import { purchaseBills, purchaseOutstanding, purchaseTotal } from './spending.js';

/** Shared vendor / purchase payable helpers */

/** Sum of all unpaid / partial purchase balances */
export function totalVendorPayables(purchases = []) {
  return (purchases || []).reduce((sum, p) => sum + purchaseOutstanding(p), 0);
}

/** Per-vendor aggregates from purchases list */
export function aggregateVendorPurchases(purchases = []) {
  const byVendor = {};
  purchaseBills(purchases || []).forEach((p) => {
    const key = String(p.vendorId || p.vendorName || '').trim();
    if (!key) return;
    if (!byVendor[key]) {
      byVendor[key] = { totalPurchases: 0, outstandingBalance: 0, count: 0 };
    }
    byVendor[key].totalPurchases += purchaseTotal(p);
    byVendor[key].outstandingBalance += purchaseOutstanding(p);
    byVendor[key].count += 1;
  });
  return byVendor;
}

/** Roles / modules allowed to manage vendors / see payables detail */
export function canAccessVendors(user) {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  if (['super admin', 'admin', 'administrator', 'owner'].includes(role)) {
    return true;
  }
  const perms = Array.isArray(user.permissions)
    ? user.permissions.map((p) => String(p || '').trim().toLowerCase())
    : [];
  if (perms.includes('vendors') || perms.includes('accounts')) return true;
  if (perms.some((p) => /vendor|payable/i.test(String(p)))) return true;
  // Legacy role fallback only when no module list is assigned yet
  if (!perms.length && ['accounts', 'account', 'accountant', 'manager', 'finance'].includes(role)) {
    return true;
  }
  return false;
}

export function canManageVendors(user) {
  if (!canAccessVendors(user)) return false;
  const role = String(user.role || '').trim().toLowerCase();
  return ['super admin', 'admin', 'administrator', 'owner', 'accounts', 'account', 'accountant', 'manager', 'finance'].includes(role);
}
