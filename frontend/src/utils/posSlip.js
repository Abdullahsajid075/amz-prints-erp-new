import { formatCurrency } from '@/utils/helpers';
import { barcodeBlock, printHtml, printOnLoadScript, POS_MAJOR_SERVICES, documentFileName, SLIP_QR_CSS } from '@/utils/printHelpers';
import { buildSlipQrs, slipWebsiteUrl, verifyUrlForSlip } from '@/utils/slipQr';
import { mergePosSettings } from '@/utils/moduleSettings';
import { parsePosCashier } from '@/utils/posSale';
import { paymentQrBlockHtml, PAY_QR_CSS } from '@/utils/paymentQr';
import { THERMAL_SLIP_STYLE } from '@/utils/thermalSlipStyle';
import jazzCashLogo from '@/assets/jazzcash.png?inline';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
    subtotal: Number(order.subtotal) || total,
    discount: Number(order.discount) || 0,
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
    + `Change: ${formatCurrency(sale.changeBack != null ? sale.changeBack : 0)}\n`
    + `Pay: ${sale.paymentMethod || 'Cash'}\n`
    + `\nThank you!`
  );
}

/**
 * 80mm POS thermal slip with website and verification QRs,
 * sent to the default printer via hidden iframe + window.print().
 */
export async function printPosSlip(sale, { company = {}, posCfg } = {}) {
  const cfg = posCfg || mergePosSettings({});
  const website = slipWebsiteUrl(company);
  const code = sale.orderId || sale.id || `POS-${Date.now().toString().slice(-6)}`;
  const publicInvoice = String(sale.invoiceUrl || '').includes('/invoice/')
    ? sale.invoiceUrl
    : '';
  const invoiceUrl = sale.shareToken
    ? verifyUrlForSlip({ shareToken: sale.shareToken })
    : (publicInvoice || verifyUrlForSlip({
      orderId: code,
      trackingNumber: sale.trackingNumber,
      reference: sale.reference,
      code,
    }));
  const printTitle = documentFileName({
    docType: 'POS',
    customerName: sale.customerName,
    orderNumber: code,
  });
  const rows = (sale.products || [])
    .map(
      (p) =>
        `<tr><td>${escapeHtml(p.name)}</td><td class="r">${escapeHtml(p.quantity)}</td><td class="r">${formatCurrency(p.rate)}</td><td class="r">${formatCurrency((Number(p.quantity) || 0) * (Number(p.rate) || 0))}</td></tr>`
    )
    .join('');
  const services = (cfg.slipServices || POS_MAJOR_SERVICES)
    .map((s) => `<div class="svc-card">${escapeHtml(s)}</div>`)
    .join('');
  const qrs = await buildSlipQrs({ company, verifyUrl: invoiceUrl });
  const received = Number(sale.receivedAmount ?? sale.totalAmount ?? 0);
  const balance = Number(sale.balanceAmount ?? (Number(sale.totalAmount || 0) - received));
  const payQrHtml = paymentQrBlockHtml(company, balance, { jazzCashLogo });
  const html = `<!DOCTYPE html><html><head><title>${escapeHtml(printTitle)}</title>
      <style>
        ${SLIP_QR_CSS}
        ${THERMAL_SLIP_STYLE}
        ${PAY_QR_CSS}
      </style></head><body>
      <div class="hero">
        <img class="brand-mark" src="${escapeHtml(company.logo || '/amz-erp-icon.png')}" alt="" />
        <h1>${escapeHtml(company.name || 'Amazon Printing Services')}</h1>
        <p>${escapeHtml(company.address || 'King Road, Mandi Bahauddin')}</p>
        <p>${escapeHtml(company.phone || '')} · ${escapeHtml(website.replace(/^https?:\/\//, ''))}</p>
      </div>
      <div class="banner">POS RECEIPT</div>
      ${sale.trackingNumber ? `<div class="track"><div class="lbl">Tracking number</div><div class="val">${escapeHtml(sale.trackingNumber)}</div></div>` : ''}
      <div class="meta-group">
      <div class="meta"><span>Sale</span><strong>${escapeHtml(code)}</strong></div>
      <div class="meta"><span>Customer</span><strong>${escapeHtml(sale.customerName || 'Walk-in')}</strong></div>
      <div class="meta"><span>Phone</span><strong>${escapeHtml(sale.customerPhone || '—')}</strong></div>
      <div class="meta"><span>Pay</span><strong>${escapeHtml(sale.paymentMethod || 'Cash')}</strong></div>
      <div class="meta"><span>Cashier</span><strong>${escapeHtml(parsePosCashier(sale) || sale.cashier || sale.soldBy || 'Cashier')}</strong></div>
      <div class="meta"><span>Date</span><strong>${escapeHtml(sale.date || new Date().toLocaleString())}</strong></div>
      </div>
      <table>
        <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amt</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${Number(sale.subtotal) > 0 && Number(sale.discount) > 0
        ? `<div class="total" style="font-size:13px;font-weight:700"><span>SUBTOTAL</span><span>${formatCurrency(sale.subtotal)}</span></div>
           <div class="total" style="font-size:13px;font-weight:700"><span>DISCOUNT</span><span>-${formatCurrency(sale.discount)}</span></div>`
        : ''}
      <div class="total sale-total"><span>TOTAL</span><span>${formatCurrency(sale.totalAmount)}</span></div>
      <div class="total received"><span>RECEIVED</span><span>${formatCurrency(sale.receivedAmount != null ? sale.receivedAmount : sale.totalAmount)}</span></div>
      <div class="total" style="font-size:13px;margin-top:3px"><span>CHANGE</span><span>${formatCurrency(sale.changeBack != null ? sale.changeBack : 0)}</span></div>
      ${balance > 0 ? `<div class="meta balance"><span>Balance due</span><strong>${formatCurrency(balance)}</strong></div>` : ''}
      ${payQrHtml}
      ${qrs.html}
      ${barcodeBlock(code, { height: 36 })}
      <div class="thanks">Scan QR to verify this receipt</div>
      <div class="foot">Customer copy · Thank you for your business</div>
      ${services ? `<div class="svc-grid">${services}</div>` : ''}
      <div class="powered">${escapeHtml(cfg.poweredBy || 'Powered By Amazon ERP')}</div>
      ${printOnLoadScript(700)}
      </body></html>`;
  return printHtml(html, { width: 360, height: 900, fallbackPopup: true });
}
