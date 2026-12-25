/** Shared layout for every slip printed on the 80mm thermal roll. */
import { barcodeBlock, printHtml, printOnLoadScript, SLIP_QR_CSS } from '@/utils/printHelpers';
import { slipWebsiteUrl } from '@/utils/slipQr';
import { PAY_QR_CSS } from '@/utils/paymentQr';
import { THERMAL_SLIP_STYLE } from '@/utils/thermalSlipStyle';
import { slipMoney } from '@/utils/slipMoney';

export { slipMoney };

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** e.g. 23 Dec 2026, 6:05 pm — the raw text when it is not a date. */
export function slipDateTime(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || '');
  return date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

/** Label and value lines; lines without a value are left out. */
export function slipRows(rows) {
  return `<div class="rows">${rows
    .filter(([, value]) => value != null && value !== '')
    .map(([label, value]) => `<div class="row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join('')}</div>`;
}

export function slipItems(products = [], { showPrices = true } = {}) {
  if (!products.length) return '';
  return `<div class="items">${products.map((p) => {
    const details = [p.variationName, p.size, p.material].filter(Boolean)
      .filter((detail) => !String(p.name || '').includes(detail)).join(' · ');
    const quantity = Number(p.quantity) || 0;
    const rate = Number(p.rate) || 0;
    // A print job is one note line for the customer, so "1 pcs" under it says nothing.
    const oneJob = quantity === 1 && String(p.productId || '').startsWith('calc_');
    if (oneJob && !showPrices) return `<div class="item"><b>${escapeHtml(p.name)}</b></div>`;
    return `<div class="item"><b>${escapeHtml(p.name)}</b>${details ? `<small>${escapeHtml(details)}</small>` : ''}
      <div class="row"><span>${quantity.toLocaleString('en-US')}${showPrices ? ` × ${slipMoney(rate)}` : ' pcs'}</span>${
        showPrices ? `<strong>${slipMoney(quantity * rate)}</strong>` : ''}</div></div>`;
  }).join('')}</div>`;
}

export const slipTotal = (label, amount) =>
  `<div class="grand"><span>${escapeHtml(label)}</span><strong>Rs ${slipMoney(amount)}</strong></div>`;

export const slipDue = (amount) => (Number(amount) > 0.009
  ? `<div class="due"><span>BALANCE DUE</span><span>Rs ${slipMoney(amount)}</span></div>` : '');

/** Builds the page, sends it to the printer and reports whether printing could start. */
export function printThermalSlip({
  title, heading, copy = '', tracking = '', body, company = {}, qrs = {}, barcode = '', thanks = '', services = [], footer = '',
}) {
  const website = slipWebsiteUrl(company).replace(/^https?:\/\//, '').replace(/\/$/, '');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>${SLIP_QR_CSS}${PAY_QR_CSS}${THERMAL_SLIP_STYLE}</style></head><body>
    <div class="hero">
      <img src="${escapeHtml(company.logo || '/amz-erp-icon.png')}" alt="" />
      <h1>${escapeHtml(company.name || 'Amazon Printing Services')}</h1>
      <p>${escapeHtml(company.address || 'King Road, Mandi Bahauddin')}</p>
      <p>${escapeHtml([company.phone, website].filter(Boolean).join(' · '))}</p>
    </div>
    <div class="banner">${escapeHtml(heading)}</div>
    ${copy ? `<div class="copy">${escapeHtml(copy)}</div>` : ''}
    ${tracking ? `<div class="track"><span>Tracking number</span><strong>${escapeHtml(tracking)}</strong></div>` : ''}
    ${body}
    ${qrs.html || ''}
    ${barcode ? barcodeBlock(barcode, { height: 34 }) : ''}
    ${thanks ? `<div class="thanks">${escapeHtml(thanks)}</div>` : ''}
    ${services.length ? `<div class="services">${services.map(escapeHtml).join(' · ')}</div>` : ''}
    ${footer ? `<div class="powered">${escapeHtml(footer)}</div>` : ''}
    ${printOnLoadScript(60)}
    </body></html>`;
  return printHtml(html, { width: 360, height: 860, fallbackPopup: true });
}
