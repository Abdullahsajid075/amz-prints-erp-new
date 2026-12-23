import { formatCurrency } from '@/utils/helpers';
import { POS_MAJOR_SERVICES, documentFileName } from '@/utils/printHelpers';
import { buildSlipQrs, verifyUrlForSlip } from '@/utils/slipQr';
import { mergePosSettings } from '@/utils/moduleSettings';
import { parsePosCashier, parsePosAdjustments } from '@/utils/posSale';
import { paymentQrBlockHtml } from '@/utils/paymentQr';
import { printThermalSlip, slipDateTime, slipDue, slipItems, slipRows, slipTotal } from '@/utils/thermalSlip';
import { slipMoney } from '@/utils/slipMoney';
import jazzCashLogo from '@/assets/jazzcash.png?inline';

export function saleFromPosOrder(order = {}) {
  const remarks = String(order.remarks || order.notes || '');
  const methodFromRemarks = remarks.split('·')[1] ? String(remarks.split('·')[1]).trim() : '';
  const recvMatch = remarks.match(/Recv\s+([\d.]+)/i);
  const changeMatch = remarks.match(/Change\s+([\d.]+)/i);
  const products = Array.isArray(order.products) ? order.products : [];
  const total = Number(order.totalAmount || order.total || 0)
    || products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.rate) || 0), 0);
  return {
    ...order,
    products,
    totalAmount: total,
    ...parsePosAdjustments(order),
    receivedAmount: order.receivedAmount != null
      ? Number(order.receivedAmount)
      : (recvMatch ? Number(recvMatch[1]) : Number(order.advancePayment || order.paidAmount || total)),
    changeBack: order.changeBack != null
      ? Number(order.changeBack)
      : (changeMatch ? Number(changeMatch[1]) : 0),
    paymentMethod: order.paymentMethod || methodFromRemarks || 'Cash',
    cashier: order.cashier || order.soldBy || '',
    soldBy: order.soldBy || order.cashier || '',
    customerName: order.customerName || 'Walk-in',
    customerPhone: order.customerPhone || '',
    date: order.date || '',
    orderId: order.orderId || order.id || '',
  };
}

export function buildPosWhatsAppReceipt(sale, company = {}) {
  const companyName = company?.name || 'Amazon Printing Services';
  const lines = (sale.products || [])
    .map((p) => `• ${p.name} × ${p.quantity} = ${formatCurrency((Number(p.quantity) || 0) * (Number(p.rate) || 0))}`)
    .join('\n');
  return (
    `*${companyName} — POS Receipt*\n`
    + `Sale: *${sale.orderId || sale.id}*\n`
    + `Customer: ${sale.customerName || 'Walk-in'}\n`
    + (lines ? `${lines}\n` : '')
    + (Number(sale.discount) > 0 ? `Discount: -${formatCurrency(sale.discount)}\n` : '')
    + `Total: *${formatCurrency(sale.totalAmount)}*\n`
    + `Received: ${formatCurrency(sale.receivedAmount != null ? sale.receivedAmount : sale.totalAmount)}\n`
    + (Number(sale.changeBack) > 0 ? `Change: ${formatCurrency(sale.changeBack)}\n` : '')
    + (Number(sale.balanceAmount) > 0 ? `Balance due: *${formatCurrency(sale.balanceAmount)}*\n` : '')
    + `Pay: ${sale.paymentMethod || 'Cash'}\n`
    + `\nThank you!`
  );
}

/** 80mm POS receipt. `copy` marks a reprint, so one sale cannot pass as two. */
export async function printPosSlip(sale, { company = {}, posCfg, copy = false } = {}) {
  const cfg = posCfg || mergePosSettings({});
  const code = sale.orderId || sale.id || `POS-${Date.now().toString().slice(-6)}`;
  const verifyUrl = verifyUrlForSlip({
    shareToken: sale.shareToken,
    invoiceUrl: sale.invoiceUrl,
    orderId: code,
    trackingNumber: sale.trackingNumber,
    reference: sale.reference,
    code,
  });
  const total = Number(sale.totalAmount || 0);
  const received = Number(sale.receivedAmount ?? total);
  const change = Number(sale.changeBack || 0);
  const discount = Number(sale.discount || 0);
  const tax = Number(sale.tax || 0);
  const balance = Number(sale.balanceAmount ?? Math.max(0, total - received));
  // Money received after the sale (udhaar paid later) shows on a reprint too.
  const paidLater = Math.max(0, total - balance - (received - change));
  const money = (amount) => `Rs ${slipMoney(amount)}`;

  return printThermalSlip({
    company,
    title: documentFileName({ docType: 'POS', customerName: sale.customerName, orderNumber: code }),
    heading: 'SALE RECEIPT',
    copy: copy ? 'DUPLICATE COPY' : '',
    body: [
      slipRows([
        ['Sale no.', code],
        ['Date', slipDateTime(sale.createdAt || sale.date || new Date())],
        ['Customer', sale.customerName || 'Walk-in'],
        ['Phone', sale.customerPhone],
        ['Cashier', parsePosCashier(sale) || sale.cashier || sale.soldBy],
        ['Tracking', sale.trackingNumber],
      ]),
      slipItems(sale.products || []),
      discount > 0 || tax > 0 ? slipRows([
        ['Subtotal', money(total + discount - tax)],
        ['Discount', discount > 0 ? `- ${money(discount)}` : ''],
        ['Tax', tax > 0 ? money(tax) : ''],
      ]) : '',
      slipTotal('TOTAL', total),
      slipRows([
        [`Received (${sale.paymentMethod || 'Cash'})`, money(received)],
        ['Change', change > 0 ? money(change) : ''],
        ['Paid later', paidLater > 0.009 ? money(paidLater) : ''],
      ]),
      slipDue(balance),
      paymentQrBlockHtml(company, balance, { jazzCashLogo }),
    ].join(''),
    qrs: await buildSlipQrs({ company, verifyUrl }),
    barcode: code,
    thanks: 'Thank you for your business',
    services: cfg.slipServices || POS_MAJOR_SERVICES,
    footer: cfg.poweredBy,
  });
}

/** Closing (Z) slip for the drawer: what was sold, what should be in cash, what was counted. */
export function printRegisterSlip(closed = {}, { company = {} } = {}) {
  const totals = closed.totals || {};
  const cash = closed.cashMovements || {};
  const variance = Number(closed.variance || 0);
  const money = (amount) => `Rs ${slipMoney(amount)}`;
  return printThermalSlip({
    company,
    title: documentFileName({ docType: 'Register-Closing', customerName: closed.closedBy, orderNumber: closed.id }),
    heading: 'REGISTER CLOSING',
    body: [
      slipRows([
        ['Opened', slipDateTime(closed.openedAt)],
        ['Opened by', closed.openedBy],
        ['Closed', slipDateTime(closed.closedAt)],
        ['Closed by', closed.closedBy],
      ]),
      slipTotal(`${totals.count || 0} SALES`, totals.sales),
      slipRows([
        ...Object.entries(totals.byMethod || {}).map(([method, amount]) => [`${method} received`, money(amount)]),
        ['On account (due)', Number(totals.due) > 0 ? money(totals.due) : ''],
      ]),
      '<div class="items">',
      slipRows([
        ['Opening cash', money(closed.openingFloat)],
        ['+ Cash sales', money(totals.cashSales)],
        ['+ Cash in', money(cash.cashIn)],
        ['- Cash out', money(cash.cashOut)],
      ]),
      '</div>',
      slipTotal('EXPECTED', closed.expectedCash),
      slipRows([
        ['Counted cash', money(closed.countedCash)],
        [variance > 0 ? 'Extra' : 'Short', variance ? money(Math.abs(variance)) : ''],
        ['Difference', variance ? '' : 'Nil'],
        ['Note', closed.closeNote],
      ]),
      '<div class="sign">Cashier signature</div>',
    ].join(''),
  });
}
