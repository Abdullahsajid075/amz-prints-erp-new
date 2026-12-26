import { documentFileName, printOnLoadScript } from './printHelpers.js';
import { formatDate } from './helpers.js';

/** Visiting-card sized delivery slips on A4: 2 columns of 5, filled down the left column first. */
export const CARD_ROWS = 5;
export const CARDS_PER_SHEET = CARD_ROWS * 2;
const CARD_W = 89;
const CARD_H = 51;
const GAP = 5; // room for the cutter between cards
const LEFT = (210 - CARD_W * 2 - GAP) / 2;
const TOP = (297 - CARD_H * CARD_ROWS - GAP * (CARD_ROWS - 1)) / 2;

const LINES_PER_CARD = 5;
const CHARS_PER_LINE = 48;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const mm = (value) => `${Number(value.toFixed(2))}mm`;

/** Where card number `index` (from 0) goes. */
export function cardPosition(index) {
  const slot = index % CARDS_PER_SHEET;
  const row = slot % CARD_ROWS;
  const column = Math.floor(slot / CARD_ROWS);
  return {
    sheet: Math.floor(index / CARDS_PER_SHEET),
    left: LEFT + column * (CARD_W + GAP),
    top: TOP + row * (CARD_H + GAP),
  };
}

function itemOf(product) {
  const name = String(product?.name || 'Item').trim();
  const details = [product?.variationName, product?.size, product?.material]
    .map((part) => String(part || '').trim())
    .filter((part, i, all) => part && part !== name && all.indexOf(part) === i)
    .join(' · ');
  const length = name.length + (details ? details.length + 3 : 0);
  return { name, details, quantity: product?.quantity ?? 0, lines: Math.min(LINES_PER_CARD, Math.max(1, Math.ceil(length / CHARS_PER_LINE))) };
}

/** One order's items, split so that no card is overfilled and no item is left out. */
export function splitItems(products) {
  const parts = [[]];
  let used = 0;
  (Array.isArray(products) ? products : []).map(itemOf).forEach((item) => {
    if (used + item.lines > LINES_PER_CARD) {
      parts.push([]);
      used = 0;
    }
    parts[parts.length - 1].push(item);
    used += item.lines;
  });
  return parts;
}

/**
 * Cards in print order. Each entry: { order, address, customerCode, qr, copies }.
 * An order with many items takes more than one card, marked 1/2, 2/2.
 */
export function deliveryCards(entries) {
  return entries.flatMap(({ copies = 1, order, ...rest }) => {
    const parts = splitItems(order.products);
    const set = parts.map((items, i) => ({ ...rest, order, items, part: parts.length > 1 ? `${i + 1}/${parts.length}` : '' }));
    return Array.from({ length: Math.max(1, Math.floor(Number(copies) || 1)) }, () => set).flat();
  });
}

function cardHtml({ order, address, customerCode, qr, items, part }, index, companyName) {
  const { left, top } = cardPosition(index);
  const phone = order.customerPhone || '';
  const dates = [
    order.date && `Booked ${formatDate(order.date)}`,
    order.deliveryDate && `Delivery ${formatDate(order.deliveryDate)}`,
  ].filter(Boolean).join(' · ');
  const rows = items.map((item) => `<li><span class="item${item.lines > 1 ? ' long' : ''}"${item.lines > 1 ? ` style="-webkit-line-clamp:${item.lines}"` : ''} dir="auto"><b>${escapeHtml(item.name)}</b>${
    item.details ? ` · ${escapeHtml(item.details)}` : ''}</span><b class="qty">${escapeHtml(item.quantity)}</b></li>`).join('');
  return `<article class="card" style="left:${mm(left)};top:${mm(top)}">
    <div class="head">
      <div class="who">
        <div class="order">${escapeHtml(order.orderId || order.trackingNumber || order.id)}${part ? `<small>Card ${part}</small>` : ''}</div>
        <div class="name" dir="auto">${escapeHtml(order.customerName || 'Customer')}</div>
        ${customerCode ? `<div class="line">ID: <b>${escapeHtml(customerCode)}</b></div>` : ''}
        ${phone ? `<div class="line">${escapeHtml(phone)}</div>` : ''}
      </div>
      ${qr ? `<img class="qr" src="${qr}" alt="Scan to verify">` : ''}
    </div>
    <div class="address" dir="auto">${escapeHtml(address)}</div>
    <div class="cols"><span>Order detail</span><span>Qty</span></div>
    <ul>${rows || '<li><span class="item">No items</span></li>'}</ul>
    <div class="foot"><span>${escapeHtml(companyName)}</span><span>${escapeHtml(dates)}</span></div>
  </article>`;
}

export function buildDeliveryCardsHtml(cards, { company = {}, print = true } = {}) {
  const companyName = company.name || 'Amazon Printing Services';
  const sheets = [];
  cards.forEach((card, index) => {
    const { sheet } = cardPosition(index);
    (sheets[sheet] ||= []).push(cardHtml(card, index, companyName));
  });
  const orders = [...new Set(cards.map((card) => card.order))];
  const title = orders.length === 1
    ? documentFileName({ docType: 'Delivery Slip', customerName: orders[0].customerName, orderNumber: orders[0].orderId || orders[0].id })
    : `Delivery-Slips-${orders.length}-orders`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size:A4 portrait; margin:0; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font:7.5pt/1.25 Arial,Helvetica,sans-serif; color:#333; background:#fff; text-align:left; }
  .sheet { position:relative; width:210mm; height:297mm; overflow:hidden; break-after:page; }
  .sheet:last-of-type { break-after:auto; }
  .card { position:absolute; width:${CARD_W}mm; height:${CARD_H}mm; padding:2.6mm 3mm 2.2mm; overflow:hidden;
    border:.2mm solid #b5b5b5; border-radius:0; display:flex; flex-direction:column; }
  .head { display:flex; justify-content:space-between; gap:2mm; }
  .who { flex:1; min-width:0; }
  [dir] { text-align:left; }
  .who > div { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .order { font-size:8pt; font-weight:700; color:#c84208; }
  .order small { margin-left:1.5mm; font-size:6.5pt; color:#555; }
  .name { font-size:10.5pt; font-weight:700; line-height:1.2; }
  .line { font-size:7.5pt; }
  .qr { width:15mm; height:15mm; margin:-1mm -1mm 0 0; flex:none; }
  .address { min-height:0; max-height:2.5em; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; font-size:7pt; }
  .cols { display:flex; justify-content:space-between; margin-top:.8mm; padding-bottom:.4mm; border-bottom:.25mm solid #c84208;
    font-size:6.5pt; color:#666; }
  ul { flex:1; list-style:none; }
  li { display:flex; justify-content:space-between; gap:2mm; padding-top:.35mm; line-height:1.2; }
  .item { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .item.long { white-space:normal; display:-webkit-box; -webkit-box-orient:vertical; }
  .qty { font-size:8.5pt; line-height:1; }
  .foot { display:flex; justify-content:space-between; gap:2mm; font-size:6pt; color:#666; white-space:nowrap; }
</style></head><body>
${sheets.map((sheet) => `<section class="sheet">${sheet.join('')}</section>`).join('')}
${print ? printOnLoadScript(60) : ''}
</body></html>`;
}
