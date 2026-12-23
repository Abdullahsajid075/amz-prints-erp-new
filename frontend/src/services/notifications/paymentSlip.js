/** 80mm payment receipt (cash in) or voucher (cash out). */
import { documentFileName } from '@/utils/printHelpers';
import { buildSlipQrs, verifyUrlForSlip } from '@/utils/slipQr';
import { formatDate } from '@/utils/helpers';
import { printThermalSlip, slipDue, slipRows, slipTotal } from '@/utils/thermalSlip';
import { slipMoney } from '@/utils/slipMoney';

export async function printPaymentSlip(payment = {}, company = {}) {
  const rawType = String(payment.type || payment.recordtype || '').toLowerCase();
  const isIn = rawType !== 'outflow' && rawType !== 'out';
  const time = payment.time || new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
  const txn = String(payment.reference || payment.refId || payment.id || `TXN-${Date.now().toString().slice(-8)}`);
  const party = payment.party || payment.customerName;
  const hasBalance = payment.balanceDue != null && payment.balanceDue !== '';
  const verifyUrl = verifyUrlForSlip({
    shareToken: payment.shareToken,
    invoiceUrl: payment.invoiceUrl,
    orderId: payment.orderId,
    trackingNumber: payment.trackingNumber,
    reference: txn,
    paymentId: payment.id,
    code: txn,
  });

  return printThermalSlip({
    company,
    title: documentFileName({
      docType: isIn ? 'Receipt' : 'Voucher',
      customerName: party,
      orderNumber: payment.orderId || payment.reference || txn,
    }),
    heading: isIn ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER',
    body: [
      slipRows([
        ['Receipt no.', txn],
        ['Date', `${formatDate(payment.date || new Date())}, ${time}`],
        [isIn ? 'Received from' : 'Paid to', party || '—'],
        ['Phone', payment.partyPhone],
        ['Method', payment.method || 'Cash'],
        ['Category', payment.category],
        ['Notes', payment.notes],
      ]),
      slipTotal(isIn ? 'RECEIVED' : 'PAID', payment.amount),
      slipRows([
        ['Bill total', Number(payment.totalAmount) > 0 ? `Rs ${slipMoney(payment.totalAmount)}` : ''],
        ['Balance', hasBalance && !(Number(payment.balanceDue) > 0.009) ? 'Nil' : ''],
      ]),
      hasBalance ? slipDue(payment.balanceDue) : '',
      isIn ? '' : '<div class="sign">Receiver signature</div>',
    ].join(''),
    qrs: await buildSlipQrs({ company, verifyUrl }),
    barcode: txn,
    thanks: isIn ? 'Thank you' : '',
    footer: 'Scan the QR to verify this slip',
  });
}
