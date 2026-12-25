import { balanceMessage, ledgerMessage, welcomeMessage } from '@/utils/whatsappMessages';
import { openWhatsAppChat, openBlankWhatsAppTab } from '@/services/notifications/whatsappChannel';
import { canAccessModule } from '@/utils/permissions';

export function isCustomerBlocked(customer) {
  if (!customer) return false;
  const v = customer.blocked ?? customer.isBlocked;
  if (v === true || v === 1) return true;
  const s = String(v || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'blocked';
}

export function getBlockMessage(customer) {
  const reason = String(customer?.blockReason || customer?.blockreason || '').trim();
  const code = customer?.customerCode || customer?.customercode || customer?.id || '';
  const base = 'This customer is blocked and cannot receive office services.';
  const admin = ' Contact Admin to unblock.';
  const parts = [base];
  if (reason) parts.push(`Reason: ${reason}`);
  if (code) parts.push(`Customer ID: ${code}`);
  parts.push(admin);
  return parts.join(' ');
}

export function isAdminUser(user) {
  const role = String(user?.role || '').trim().toLowerCase();
  return ['super admin', 'admin', 'administrator', 'owner'].includes(role);
}

/** Unblock is Settings-admin only. */
export function canUnblockCustomer(user) {
  return canAccessModule(user, 'settings');
}

export function customerDisplayCode(customer) {
  return customer?.customerCode || customer?.customercode || customer?.id || '—';
}

/** Physical customer card is only for balances still due — not for advance-paid / settled customers. */
export function customerHasPendingPayment(customer) {
  return Number(customer?.outstanding) > 0.009;
}

export function openUrduBalanceWhatsApp(customer, { outstanding, orderId, invoiceNumber, pendingWindow } = {}) {
  const phone = customer?.phone || customer?.customerPhone;
  if (!phone) return { ok: false, reason: 'no_phone' };
  const text = balanceMessage({
    name: customer?.name || customer?.customerName,
    code: customerDisplayCode(customer),
    outstanding,
    reference: orderId || invoiceNumber,
  });
  return openWhatsAppChat(phone, text, { pendingWindow });
}

function buildLedgerWhatsAppMessage(customer, ledger) {
  return ledgerMessage({
    name: customer?.name || ledger?.customer?.name,
    code: customerDisplayCode(customer || ledger?.customer),
    billed: ledger?.totalBilled,
    paid: ledger?.totalPaid,
    credit: ledger?.creditBalance || ledger?.customer?.creditBalance,
    outstanding: ledger?.outstanding,
    statement: Array.isArray(ledger?.statement) ? ledger.statement : [],
  });
}

export function openLedgerWhatsApp(customer, ledger, opts = {}) {
  const phone = customer?.phone || customer?.customerPhone || ledger?.customer?.phone;
  if (!phone) return { ok: false, reason: 'no_phone' };
  const pendingWindow = opts.pendingWindow !== undefined ? opts.pendingWindow : openBlankWhatsAppTab();
  return openWhatsAppChat(phone, buildLedgerWhatsAppMessage(customer, ledger), { pendingWindow });
}

export function openCustomerWelcomeWhatsApp(customer) {
  const phone = customer?.phone;
  if (!phone) return { ok: false, reason: 'no_phone' };
  return openWhatsAppChat(phone, welcomeMessage({ name: customer.name, code: customerDisplayCode(customer) }));
}

export function orderIsDeliveredWithBalance(order) {
  if (!order) return false;
  const status = String(order.status || '').toLowerCase();
  const delivered = status.includes('delivered') || status.includes('completed') || status.includes('complete');
  const total = Number(order.totalAmount || order.total || 0);
  const paid = Number(order.advancePayment || order.paidAmount || 0);
  const balance = Number(order.balanceAmount ?? Math.max(0, total - paid));
  return delivered && balance > 0;
}
