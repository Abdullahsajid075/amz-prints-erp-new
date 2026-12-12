import { barcodeBlock, printHtml, printOnLoadScript, documentFileName, SLIP_QR_CSS } from '@/utils/printHelpers';
import { buildSlipQrs, slipWebsiteUrl, verifyUrlForSlip } from '@/utils/slipQr';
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

/**
 * 80mm thermal slip for a booked order, with optional advance payment details.
 */
export async function printOrderBookSlip(order = {}, { company = {}, includePayment = false } = {}) {
  const website = slipWebsiteUrl(company);
  const code = order.orderId || order.id || '';
  const tracking = order.trackingNumber || code;
  const printTitle = documentFileName({
    docType: 'OrderSlip',
    customerName: order.customerName,
    orderNumber: code || tracking,
  });
  const verifyUrl = verifyUrlForSlip({
    shareToken: order.shareToken,
    orderId: code,
    trackingNumber: tracking,
    code: tracking || code,
  });
  const qrs = await buildSlipQrs({ company, verifyUrl });
  const products = Array.isArray(order.products) ? order.products : [];
  const total = products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.rate) || 0), 0)
    || Number(order.totalAmount || 0);
  const advance = Number(order.advancePayment || 0);
  const balance = Math.max(0, Number(order.balanceAmount != null ? order.balanceAmount : (total - advance)));
  const showPay = includePayment || advance > 0;
  const payQrHtml = paymentQrBlockHtml(company, balance, { jazzCashLogo });
  const rows = products
    .map((p) => {
      const extra = [p.variationName, p.size, p.material].filter(Boolean).join(' · ');
      const amount = (Number(p.quantity) || 0) * (Number(p.rate) || 0);
      return `<tr>
        <td>${escapeHtml(p.name || '')}${extra ? `<div class="extra">${escapeHtml(extra)}</div>` : ''}</td>
        <td class="r">${escapeHtml(p.quantity || 0)}</td>
        ${showPay ? `<td class="r">${escapeHtml(Number(p.rate || 0).toFixed(0))}</td><td class="r">${escapeHtml(amount.toFixed(0))}</td>` : ''}
      </tr>`;
    })
    .join('');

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
    <div class="banner">${showPay ? 'ORDER + ADVANCE' : 'ORDER BOOKED'}</div>
    <main>
      <div class="track">
        <div class="lbl">Tracking number</div>
        <div class="val">${escapeHtml(tracking || '—')}</div>
      </div>
      <div class="meta-group">
      <div class="meta"><span>Order:</span><strong>${escapeHtml(code || '—')}</strong></div>
      <div class="meta"><span>Customer:</span><strong>${escapeHtml(order.customerName || 'Walk-in')}</strong></div>
      ${order.customerPhone ? `<div class="meta"><span>Phone:</span><strong>${escapeHtml(order.customerPhone)}</strong></div>` : ''}
      <div class="meta"><span>Booked:</span><strong>${escapeHtml(order.date || new Date().toISOString().slice(0, 10))}</strong></div>
      ${order.deliveryDate ? `<div class="meta delivery-date"><span>Delivery:</span><strong>${escapeHtml(order.deliveryDate)}</strong></div>` : ''}
      </div>
      <table>
        <thead><tr><th>Item</th><th class="r">Qty</th>${showPay ? '<th class="r">Rate</th><th class="r">Amt</th>' : ''}</tr></thead>
        <tbody>${rows || `<tr><td colspan="${showPay ? 4 : 2}">No items</td></tr>`}</tbody>
      </table>
      ${showPay ? `<div class="totals"><div class="meta"><span>Total:</span><strong>Rs ${escapeHtml(total.toFixed(0))}</strong></div>
      <div class="meta received"><span>Advance received:</span><strong>Rs ${escapeHtml(advance.toFixed(0))}</strong></div>
      <div class="meta balance"><span>Balance due</span><strong>Rs ${escapeHtml(balance.toFixed(0))}</strong></div></div>` : ''}
      ${payQrHtml}
      ${qrs.html}
      ${barcodeBlock(tracking || code || 'AMZ', { height: 34 })}
      <div class="thanks">Scan QR to track this order</div>
      <div class="foot">${showPay ? 'Customer copy · Combined order + payment' : 'Customer copy'}</div>
    </main>
    ${printOnLoadScript(700)}
    </body></html>`;

  return printHtml(html, { width: 360, height: 860, fallbackPopup: true });
}
