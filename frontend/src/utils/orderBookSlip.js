import { documentFileName } from '@/utils/printHelpers';
import { buildSlipQrs, verifyUrlForSlip } from '@/utils/slipQr';
import { paymentQrBlockHtml } from '@/utils/paymentQr';
import { formatDate } from '@/utils/helpers';
import { printThermalSlip, slipDue, slipItems, slipRows, slipTotal } from '@/utils/thermalSlip';
import { slipMoney } from '@/utils/slipMoney';
import jazzCashLogo from '@/assets/jazzcash.png?inline';

/**
 * 80mm thermal slip for a booked order, with optional advance payment details.
 */
export async function printOrderBookSlip(order = {}, { company = {}, includePayment = false } = {}) {
  const code = order.orderId || order.id || '';
  const tracking = order.trackingNumber || code;
  const products = Array.isArray(order.products) ? order.products : [];
  const total = products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.rate) || 0), 0)
    || Number(order.totalAmount || 0);
  const advance = Number(order.advancePayment || 0);
  const balance = Math.max(0, Number(order.balanceAmount != null ? order.balanceAmount : (total - advance)));
  const showPay = includePayment || advance > 0;
  const verifyUrl = verifyUrlForSlip({
    shareToken: order.shareToken,
    orderId: code,
    trackingNumber: tracking,
    code: tracking || code,
  });

  return printThermalSlip({
    company,
    title: documentFileName({ docType: 'OrderSlip', customerName: order.customerName, orderNumber: code || tracking }),
    heading: showPay ? 'ORDER + ADVANCE' : 'ORDER BOOKED',
    tracking: tracking || '—',
    body: [
      slipRows([
        ['Order no.', code || '—'],
        ['Customer', order.customerName || 'Walk-in'],
        ['Phone', order.customerPhone],
        ['Booked', formatDate(order.date || new Date())],
        ['Delivery', formatDate(order.deliveryDate)],
      ]),
      slipItems(products, { showPrices: showPay }),
      showPay ? slipTotal('TOTAL', total) + slipRows([['Advance received', `Rs ${slipMoney(advance)}`]]) + slipDue(balance) : '',
      paymentQrBlockHtml(company, balance, { jazzCashLogo }),
    ].join(''),
    qrs: await buildSlipQrs({ company, verifyUrl }),
    barcode: tracking || code || 'AMZ',
    thanks: 'Scan the QR to track this order',
    footer: 'Please bring this slip at collection',
  });
}
