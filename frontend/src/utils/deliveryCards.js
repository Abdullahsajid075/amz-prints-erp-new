import { documentFileName, printOnLoadScript } from './printHelpers.js';
import { formatDate } from './helpers.js';

/** Visiting-card sized delivery slips on A4: 2 columns of 5, filled down the left column first. */
export const CARD_ROWS = 5;
export const CARDS_PER_SHEET = CARD_ROWS * 2;
const CARD_W = 89;
const CARD_H = 51;
const GAP = 5; // room for the cutter between rows
const HALF_W = 210 / 2; // the page is cut down the middle, so each column is centred in its own half
const LEFT = (HALF_W - CARD_W) / 2;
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
    left: LEFT + column * HALF_W,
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

/** Few items are printed large so the card looks full; many are printed as tight rows. */
function layoutOf(items, address) {
  const lines = items.reduce((sum, item) => sum + item.lines, 0);
  if (items.length === 1 && lines <= 2) return 'one';
  return items.length <= 2 && lines <= (address ? 2 : 3) ? 'few' : 'many';
}

function itemHtml(item, layout) {
  const quantity = escapeHtml(item.quantity);
  if (layout === 'many') {
    return `<li><span class="item${item.lines > 1 ? ' long' : ''}"${item.lines > 1 ? ` style="-webkit-line-clamp:${item.lines}"` : ''} dir="auto"><b>${escapeHtml(item.name)}</b>${
      item.details ? ` · ${escapeHtml(item.details)}` : ''}</span><b class="qty">${quantity}</b></li>`;
  }
  return `<li><div class="item" dir="auto"><b class="title">${escapeHtml(item.name)}</b>${
    item.details ? `<span class="details">${escapeHtml(item.details)}</span>` : ''}</div>
    <div class="count"><small>Qty</small><b class="qty">${quantity}</b></div></li>`;
}

function cardHtml({ order, address, customerCode, qr, items, part }, index, company) {
  const { left, top } = cardPosition(index);
  const layout = layoutOf(items, address);
  const contact = [order.customerPhone && `<b>${escapeHtml(order.customerPhone)}</b>`, customerCode && `ID: <b>${escapeHtml(customerCode)}</b>`].filter(Boolean);
  const dates = [
    order.date && `Booked <b>${formatDate(order.date)}</b>`,
    order.deliveryDate && `Delivery <b>${formatDate(order.deliveryDate)}</b>`,
  ].filter(Boolean).map((date) => `<span>${date}</span>`).join('');
  return `<article class="card" style="left:${mm(left)};top:${mm(top)}">
    <div class="band">
      <span class="company" dir="auto">${escapeHtml(company.name || 'Amazon Printing Services')}</span>
      <span class="order">${escapeHtml(order.orderId || order.trackingNumber || order.id)}${part ? `<small>Card ${part}</small>` : ''}</span>
    </div>
    <div class="body">
      <div class="head">
        <div class="who">
          <div class="label">Deliver to</div>
          <div class="name" dir="auto">${escapeHtml(order.customerName || 'Customer')}</div>
          ${(address ? [contact.join(' &nbsp; ')] : contact).map((line) => `<div class="line">${line}</div>`).join('')}
        </div>
        ${qr ? `<img class="qr" src="${qr}" alt="Scan to verify">` : ''}
      </div>
      ${address ? `<div class="address" dir="auto">${escapeHtml(address)}</div>` : ''}
      ${layout === 'many' ? '<div class="cols"><span>Order detail</span><span>Qty</span></div>' : ''}
      <ul class="${layout}${address ? ' short' : ''}">${items.map((item) => itemHtml(item, layout)).join('') || '<li><span class="item">No items</span></li>'}</ul>
    </div>
    <div class="foot">${dates}${company.phone ? `<span class="shop">${escapeHtml(company.phone)}</span>` : ''}</div>
  </article>`;
}

export function buildDeliveryCardsHtml(cards, { company = {}, print = true } = {}) {
  const sheets = [];
  cards.forEach((card, index) => {
    const { sheet } = cardPosition(index);
    (sheets[sheet] ||= []).push(cardHtml(card, index, company));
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
  .card { position:absolute; width:${CARD_W}mm; height:${CARD_H}mm; overflow:hidden; border:.2mm solid #c84208; border-radius:0;
    display:flex; flex-direction:column; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  [dir] { text-align:left; }
  .band { flex:none; display:flex; align-items:center; justify-content:space-between; gap:3mm; height:6.6mm; padding:0 3mm;
    background:#c84208; color:#fff; font-weight:700; white-space:nowrap; }
  .company { min-width:0; overflow:hidden; text-overflow:ellipsis; font-size:8.5pt; }
  .order { flex:none; font-size:9pt; }
  .order small { margin-left:1.5mm; font-size:6.5pt; font-weight:400; }
  .body { flex:1; min-height:0; display:flex; flex-direction:column; padding:1.2mm 3mm 0; }
  .head { flex:none; display:flex; justify-content:space-between; gap:2mm; }
  .who { flex:1; min-width:0; }
  .who > div { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .label { font-size:6pt; line-height:1.1; color:#a73206; }
  .name { font-size:11pt; font-weight:700; line-height:1.15; }
  .line { font-size:7.5pt; line-height:1.2; }
  .qr { width:14mm; height:14mm; margin-right:-1mm; flex:none; }
  .address { flex:none; max-height:2.4em; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; font-size:7pt; line-height:1.2; }
  .cols { flex:none; display:flex; justify-content:space-between; margin-top:.5mm; padding-bottom:.3mm; border-bottom:.25mm solid #c84208;
    font-size:6.5pt; line-height:1.1; color:#666; }
  ul { flex:1; min-height:0; list-style:none; }
  li { display:flex; justify-content:space-between; gap:2mm; }
  .item { flex:1; min-width:0; }
  .many li { padding-top:.3mm; line-height:1.2; }
  .many .item { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .many .item.long { white-space:normal; display:-webkit-box; -webkit-box-orient:vertical; }
  .many .qty { font-size:8.5pt; line-height:1; }
  .one, .few { display:flex; flex-direction:column; gap:1mm; margin:1mm 0 1.4mm; }
  .one li, .few li { flex:1; min-height:0; align-items:stretch; gap:0; background:#fdf1e8; border-left:1mm solid #c84208; }
  .one .item, .few .item { display:flex; flex-direction:column; justify-content:center; padding:0 2mm; overflow:hidden; }
  .title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; line-height:1.15; }
  .details { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:#555; }
  .one .title { -webkit-line-clamp:3; font-size:10.5pt; }
  .one .details { margin-top:.6mm; font-size:9pt; }
  .one.short .title { font-size:9pt; }
  .one.short .details { margin-top:.3mm; font-size:8pt; }
  .few .title { font-size:8pt; }
  .few .details { font-size:7pt; }
  .count { flex:none; min-width:16mm; padding:0 1.5mm; display:flex; flex-direction:column; align-items:center; justify-content:center; background:#f9dcc8; }
  .count small { font-size:6pt; line-height:1.1; color:#7a2604; }
  .one .count .qty { font-size:17pt; line-height:1.05; }
  .few .count .qty { font-size:10.5pt; line-height:1.05; }
  .foot { flex:none; display:flex; gap:4mm; padding:.7mm 3mm; border-top:.2mm solid #f0c9b0; font-size:6.5pt; line-height:1.2; color:#555; white-space:nowrap; overflow:hidden; }
  .shop { margin-left:auto; }
</style></head><body>
${sheets.map((sheet) => `<section class="sheet">${sheet.join('')}</section>`).join('')}
${print ? printOnLoadScript(60) : ''}
</body></html>`;
}
