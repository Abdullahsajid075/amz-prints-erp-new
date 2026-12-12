import { barcodeBlock, printHtml, printOnLoadScript, documentFileName, SLIP_QR_CSS } from '@/utils/printHelpers';
import { buildSlipQrs, slipWebsiteUrl, verifyUrlForSlip } from '@/utils/slipQr';
import { paymentQrBlockHtml, PAY_QR_CSS } from '@/utils/paymentQr';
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
      @page { size: 80mm auto; margin: 2.5mm; }
      * { box-sizing: border-box; }
      body {
        font-family: Arial, Helvetica, sans-serif;
        width: 72mm;
        margin: 0 auto;
        color: #111;
        font-size: 13px;
        background: #fff;
      }
      .hero { text-align: center; border-top: 2px solid #111; padding: 9px 0 8px; }
      .hero h1 { margin: 0; font-size: 16px; font-weight: 800; }
      .hero p { margin: 3px 0 0; font-size: 10px; overflow-wrap: anywhere; }
      .banner {
        text-align: center;
        border-top: 1px solid #111;
        border-bottom: 1px solid #111;
        font-weight: 800;
        letter-spacing: 0.12em;
        font-size: 11px;
        padding: 5px 0;
      }
      .track { text-align: center; border: 1px solid #111; padding: 6px 4px; margin: 8px 0; }
      .track .lbl { font-size: 9px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; }
      .track .val { font: 800 19px/1.2 monospace; margin-top: 2px; overflow-wrap: anywhere; }
      .meta { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; margin: 3px 0; }
      .meta strong { font-weight: 700; text-align: right; overflow-wrap: anywhere; min-width: 0; }
      table { width: 100%; border-collapse: collapse; margin: 8px 0; }
      th { text-align: left; font-size: 10px; text-transform: uppercase; border-block: 1px solid #111; }
      th, td { padding: 4px 0; }
      td { font-size: 11px; vertical-align: top; border-bottom: 1px dashed #777; }
      td:first-child { overflow-wrap: anywhere; max-width: 35mm; }
      .r { text-align: right; white-space: nowrap; padding-left: 5px; font-variant-numeric: tabular-nums; }
      .extra { font-size: 10px; margin-top: 2px; }
      .totals { break-inside: avoid; }
      .balance { border: 1px solid #111; padding: 5px; font-size: 13px; font-weight: 800; }
      ${SLIP_QR_CSS}
      ${PAY_QR_CSS}
      .pay-qr-box { width: 100%; border-radius: 0; }
      .pay-qr-row, .qr-row, .barcode-wrap { break-inside: avoid; }
      .barcode-wrap { text-align: center; margin-top: 8px; }
      .foot { text-align: center; font-size: 11px; font-weight: 800; color: #111; margin-top: 6px; }
      .thanks { text-align: center; font-size: 12px; font-weight: 800; color: #111; margin-top: 8px; }
    </style></head><body>
    <div class="hero">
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
      <div class="meta"><span>Order:</span><strong>${escapeHtml(code || '—')}</strong></div>
      <div class="meta"><span>Customer:</span><strong>${escapeHtml(order.customerName || 'Walk-in')}</strong></div>
      ${order.customerPhone ? `<div class="meta"><span>Phone:</span><strong>${escapeHtml(order.customerPhone)}</strong></div>` : ''}
      <div class="meta"><span>Booked:</span><strong>${escapeHtml(order.date || new Date().toISOString().slice(0, 10))}</strong></div>
      ${order.deliveryDate ? `<div class="meta"><span>Delivery:</span><strong>${escapeHtml(order.deliveryDate)}</strong></div>` : ''}
      <table>
        <thead><tr><th>Item</th><th class="r">Qty</th>${showPay ? '<th class="r">Rate</th><th class="r">Amt</th>' : ''}</tr></thead>
        <tbody>${rows || `<tr><td colspan="${showPay ? 4 : 2}">No items</td></tr>`}</tbody>
      </table>
      ${showPay ? `<div class="totals"><div class="meta"><span>Total:</span><strong>Rs ${escapeHtml(total.toFixed(0))}</strong></div>
      <div class="meta"><span>Advance received:</span><strong>Rs ${escapeHtml(advance.toFixed(0))}</strong></div>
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
