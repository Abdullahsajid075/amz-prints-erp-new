import { ordersAPI } from '@/services/api';
import { applyServerNotificationHint, notifyOrderEvent } from '@/services/notifications';
import { lineForSave, linesFromSaved, linesProblem, linesTotal } from '@/utils/orderLines';

/**
 * Makes the order from a saved quotation, with the same jobs, prices and costing.
 * The server gives back the first order if one was already made. Returns { order, already }.
 */
export async function makeOrderFromQuotation(quotation, catalog = []) {
  const lines = linesFromSaved(quotation.products, { countServices: true });
  const problem = linesProblem(lines, catalog);
  if (problem) throw new Error(problem);
  const products = lines.map((line) => lineForSave(line, catalog));
  const totalAmount = linesTotal(products);
  const from = `From quotation ${quotation.orderId || quotation.id}`;
  const payload = {
    customerId: quotation.customerId,
    customerName: quotation.customerName,
    customerPhone: quotation.customerPhone,
    customerEmail: quotation.customerEmail,
    customerAddress: quotation.customerAddress,
    products,
    totalAmount,
    balanceAmount: totalAmount,
    advancePayment: 0,
    remarks: quotation.remarks ? `${quotation.remarks}\n(${from})` : from,
    status: 'Order Received',
    docType: 'Order',
    quotationId: quotation.id,
  };
  const { data } = await ordersAPI.create(payload);
  const order = { ...payload, ...data };
  if (data?.alreadyMade) return { order, already: true };
  if (!applyServerNotificationHint(order)) {
    try {
      await notifyOrderEvent({ event: 'created', order, sendEmail: false });
    } catch (err) {
      console.warn('Order WhatsApp failed', err);
    }
  }
  return { order, already: false };
}
