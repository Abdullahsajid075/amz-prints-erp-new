/** Wording shared by every WhatsApp message, and the messages that are not editable in Settings. */
import { formatDate } from './helpers.js';
import { purchaseLineName, purchaseQuantity } from './purchaseOrder.js';
import { slipMoney } from './slipMoney.js';

const COMPANY = 'Amazon Printing Services';
const ADDRESS_LINES = 'King Road, Mandi Bahauddin\namzprints.com';

/** Longest text the WhatsApp channel sends without shortening it. */
export const MAX_MESSAGE = 1750;

export const rupees = (value) => `Rs ${slipMoney(value)}`;

export const signature = (companyName) => `Regards,\n*${companyName || COMPANY}*\n${ADDRESS_LINES}`;

/** Puts an extra paragraph above "Regards", or at the end when the text has no such line. */
export function addBeforeSignature(text, paragraph) {
  const at = text.lastIndexOf('\n\nRegards,\n');
  if (at < 0) return `${text}\n\n${paragraph}`;
  return `${text.slice(0, at)}\n\n${paragraph}${text.slice(at)}`;
}

/** Paragraphs are strings, or lists of lines. Empty lines and paragraphs are left out. */
function compose(name, paragraphs, companyName) {
  return [`Dear *${name}*,`, ...paragraphs, signature(companyName)]
    .map((part) => (Array.isArray(part) ? part.filter(Boolean).join('\n') : part))
    .filter(Boolean)
    .join('\n\n');
}

/** As many lines as fit in `room` characters. `fromEnd` keeps the newest lines of a statement. */
function fitLines(lines, room, fromEnd = false) {
  const kept = [];
  let used = 0;
  for (const line of fromEnd ? [...lines].reverse() : lines) {
    used += line.length + 1;
    if (used > room) break;
    kept.push(line);
  }
  return fromEnd ? kept.reverse() : kept;
}

/** Internal database ids mean nothing to a customer. */
function publicCode(code) {
  const text = String(code || '').trim();
  return text === '—' || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(text) ? '' : text;
}

export function welcomeMessage({ name, code } = {}) {
  const id = publicCode(code);
  return compose(name || 'Customer', [
    `Welcome to *${COMPANY}*. Your customer account has been created.`,
    id && `Customer ID: *${id}*`,
    id && 'Please keep this ID and mention it when you place an order or make a payment.',
  ]);
}

export function balanceMessage({ name, code, outstanding, reference } = {}) {
  const id = publicCode(code);
  return compose(name || 'Customer', [
    'This is a reminder that a balance is outstanding on your account.',
    [
      `Balance due: *${rupees(outstanding)}*`,
      reference && `Order / Invoice No: ${reference}`,
      id && `Customer ID: ${id}`,
    ],
    'Kindly arrange payment at your earliest convenience. If you have already paid, please share the payment receipt with us.',
  ]);
}

export function ledgerMessage({ name, code, billed, paid, credit, outstanding, statement } = {}) {
  const id = publicCode(code);
  const entries = (statement || []).slice(-18).map((row) => [
    `• ${formatDate(row.date) || row.date || ''}`,
    String(row.particular || '').replace(/\s+/g, ' ').trim(),
    Number(row.debit) > 0 && `Billed ${rupees(row.debit)}`,
    Number(row.credit) > 0 && `Paid ${rupees(row.credit)}`,
    row.balance != null && `Balance ${rupees(row.balance)}`,
  ].filter(Boolean).join(' | '));
  const build = (lines) => compose(name || 'Customer', [
    'Please find your account statement below.',
    [
      '*Account summary*',
      id && `Customer ID: ${id}`,
      `Total billed: ${rupees(billed)}`,
      `Total paid: ${rupees(paid)}`,
      Number(credit) > 0 && `Advance credit: ${rupees(credit)}`,
      `Balance due: *${rupees(outstanding)}*`,
    ],
    lines.length > 0 && ['*Recent entries*', ...lines],
    'If you find any difference, please let us know.',
  ]);
  return build(fitLines(entries, MAX_MESSAGE - build([]).length - 30, true));
}

export function quotationFollowUpMessage({ name, quoteNo, total, companyName } = {}) {
  return compose(name || 'Customer', [
    'We are following up on the quotation we shared with you.',
    [
      quoteNo && `Quotation No: *${quoteNo}*`,
      Number(total) > 0 && `Total: *${rupees(total)}*`,
    ],
    'Please let us know if you would like to proceed or need any changes. We will start work as soon as you confirm.',
  ], companyName);
}

export function orderReminderMessage(type, { name, orderNo, total, balance, companyName, jobs = [] } = {}) {
  const order = `Order No: *${orderNo}*`;
  const paragraphs = {
    approval: [
      'Your order is waiting for your approval.',
      order,
      jobs.length > 0 && ['*Waiting for approval*', ...fitLines(jobs.map((job, i) => (
        `${i + 1}. ${[job.name, Number(job.quantity) > 0 && `quantity ${job.quantity}`, job.size && `size ${job.size}`].filter(Boolean).join(', ')}`
      )), 1200)],
      jobs.length > 1 ? 'Please review the design proof of each one and reply *Approved* with its number, or send us your changes. We will start printing each one after your confirmation.'
        : 'Please review the design proof and reply *Approved*, or send us your changes. We will start printing after your confirmation.',
    ],
    documents: [
      'We need some files or information from you to continue your order.',
      order,
      'Please share the pending files or details at your earliest convenience.',
    ],
    advance: [
      'Your order is on hold until we receive the advance payment.',
      [
        order,
        Number(total) > 0 && `Order total: ${rupees(total)}`,
        Number(total) > 0 && `Balance due: *${rupees(balance)}*`,
      ],
      'Kindly send the advance payment and share the receipt with us. We will start work as soon as it is received.',
    ],
  }[type];
  return paragraphs ? compose(name || 'Customer', paragraphs, companyName) : '';
}

export function purchaseOrderMessage(purchase, { reminder = false, companyName, link = '' } = {}) {
  const list = purchase.items || [];
  const items = list.slice(0, 8).map((item, i) => `${i + 1}. ${purchaseLineName(item)} × *${purchaseQuantity(item)}*`);
  if (list.length > 8) items.push(`and ${list.length - 8} more`);
  const orderedOn = formatDate(purchase.date);
  const dueOn = formatDate(purchase.expectedDeliveryDate);
  const number = purchase.poNumber;
  return compose(purchase.vendorName || 'Vendor', [
    reminder
      ? 'This is a reminder about the delivery of our purchase order.'
      : 'Please find our purchase order below.',
    [
      number && `PO No: *${number}*`,
      !reminder && orderedOn && `PO date: ${orderedOn}`,
      dueOn && `Expected arrival: *${dueOn}*`,
      Number(purchase.totalAmount) > 0 && `Total: ${rupees(purchase.totalAmount)}`,
    ],
    items.length > 0 && ['*Items*', ...items],
    !reminder && purchase.notes && `Message: ${purchase.notes}`,
    link && `${list.some((item) => item.imageId || item.image) ? 'Purchase order with pictures' : 'Purchase order'}: ${link}`,
    reminder
      ? 'Kindly confirm the delivery status.'
      : 'Kindly confirm availability and the delivery date.',
  ], companyName);
}

export function vendorPaymentMessage({ name, amount, date, reference, companyName } = {}) {
  return compose(name || 'Vendor', [
    'We have sent you a payment. The details are below.',
    [
      `Amount: *${rupees(amount)}*`,
      date && `Date: ${formatDate(date) || date}`,
      reference && `Reference: ${reference}`,
    ],
    'Kindly confirm once you have received it.',
  ], companyName);
}

export function posReceiptMessage(sale, companyName) {
  const walkIn = !sale.customerName || /^walk-?in/i.test(sale.customerName);
  const lines = (sale.products || []).map((p) => (
    `• ${p.name} × ${p.quantity}: ${rupees((Number(p.quantity) || 0) * (Number(p.rate) || 0))}`
  ));
  const build = (items) => compose(walkIn ? 'Customer' : sale.customerName, [
    'Thank you for your purchase. Your receipt is below.',
    `Receipt No: *${sale.orderId || sale.id}*`,
    items.length > 0 && ['*Items*', ...items],
    [
      Number(sale.discount) > 0 && `Discount: ${rupees(sale.discount)}`,
      `Total: *${rupees(sale.totalAmount)}*`,
      `Received: ${rupees(sale.receivedAmount ?? sale.totalAmount)}`,
      Number(sale.changeBack) > 0 && `Change: ${rupees(sale.changeBack)}`,
      Number(sale.balanceAmount) > 0 && `Balance due: *${rupees(sale.balanceAmount)}*`,
      `Payment method: ${sale.paymentMethod || 'Cash'}`,
    ],
  ], companyName);
  const items = fitLines(lines, MAX_MESSAGE - build([]).length - 40);
  if (items.length < lines.length) items.push(`and ${lines.length - items.length} more`);
  return build(items);
}
