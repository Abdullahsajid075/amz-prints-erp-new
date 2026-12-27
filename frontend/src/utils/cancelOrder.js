import { formatCurrency } from './helpers.js';
import { isJobLine } from './jobCosting.js';

/** What cancelling does to the rest of the ERP, as the API carries it out. */
export function cancelOrderEffects(order) {
  const status = String(order.status || '').trim();
  const delivered = /^(delivered|closed|complete)/i.test(status);
  const paid = Number(order.advancePayment) || 0;
  const walkIn = !order.customerId || order.customerId === 'cust_walkin';
  const effects = ['It leaves the open orders, and nothing more is due on it.'];
  if (order.invoiceNumber || order.invoiceId) {
    effects.push(`${order.invoiceNumber ? `Invoice ${order.invoiceNumber}` : 'Its invoice'} is cancelled too. If it holds other items, only this order comes off it.`);
  }
  if (paid > 0.009) {
    effects.push(walkIn
      ? `${formatCurrency(paid)} was paid. If you give it back, add it as Money Out in Payments.`
      : `${formatCurrency(paid)} was paid. It becomes the customer's credit, after anything still due on the same invoice.`);
  }
  if (delivered) effects.push('Its delivered items go back in stock.');
  if ((order.products || []).some(isJobLine)) {
    effects.push(delivered || /^(printing|ready)/i.test(status)
      ? 'Printing has started, so its job materials and vendor bills stay as they are.'
      : 'Its job materials go back in stock, and its unpaid vendor bills are cancelled.');
  }
  return effects;
}
