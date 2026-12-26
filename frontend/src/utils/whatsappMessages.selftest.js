import {
  DEFAULT_WHATSAPP_TEMPLATES, addPaymentDetails, buildTemplateVars, fillTemplate, resolveWhatsAppTemplate,
} from '../services/notifications/templates.js';
import { MAX_APP_URL } from './whatsappLaunch.js';
import {
  MAX_MESSAGE, addBeforeSignature, balanceMessage, ledgerMessage, orderReminderMessage, posReceiptMessage,
  purchaseOrderMessage, quotationFollowUpMessage, vendorPaymentMessage, welcomeMessage,
} from './whatsappMessages.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function checkText(text, label) {
  assert(text.startsWith('Dear *'), `${label}: greeting`);
  assert(/\n\nRegards,\n\*Amazon Printing Services\*\nKing Road, Mandi Bahauddin\namzprints\.com$/.test(text), `${label}: signature`);
  assert(!/[{}]|undefined|null|NaN/.test(text), `${label}: unfilled value\n${text}`);
  assert(!/:[ *]*$/m.test(text), `${label}: label without a value\n${text}`);
  assert(!/\n{3}/.test(text), `${label}: extra blank lines`);
  assert((text.match(/\*/g) || []).length % 2 === 0, `${label}: unclosed bold`);
}

const order = {
  customerName: 'Muhammad Ali Traders', orderId: 'ORD-2026-0142', status: 'Printing',
  trackingNumber: 'AMZ-TRK-88213', totalAmount: 12500, balanceAmount: 7500, advancePayment: 5000,
};
const full = buildTemplateVars(order, {}, {
  invoice_number: 'INV-2026-0142', invoice_date: '2026-12-25',
  invoice_url: 'https://erp.amzprints.com/invoice/0b9f6d1c5a7e4f0e8d2b7c3a9e1f5d60',
  amount: 12500, paidAmount: 5000, payment_method: 'JazzCash', payment_reference: 'TX-991', bill_total: 'Rs 12,500', bill_balance: 'Rs 7,500',
});
full.payment_details_url = 'https://erp.amzprints.com/payment-details';
const bare = buildTemplateVars({ customerName: 'Ali', orderId: 'ORD-1' }, {}, {});

Object.entries(DEFAULT_WHATSAPP_TEMPLATES).forEach(([key, template]) => {
  if (key === 'payment_details') return;
  checkText(fillTemplate(template, bare), `${key} (few details)`);
  const text = addPaymentDetails(fillTemplate(template, full), {}, full);
  checkText(text, key);
  assert(text.indexOf('*How to pay*') < text.indexOf('Regards,'), `${key}: payment details above the signature`);
  assert(text.split('Rs 7,500').length === 2, `${key}: balance is given once\n${text}`);
  assert(encodeURIComponent(text).length + 50 < MAX_APP_URL, `${key}: too long for the app link`);
});

const invoice = fillTemplate(DEFAULT_WHATSAPP_TEMPLATES.invoice_generated, full);
assert(invoice.includes('Date: 25 Dec 2026'), 'readable date');
assert(invoice.includes('Invoice total: Rs 12,500'), 'the formatted amount is used, not the raw number');
assert(invoice.includes('Kindly arrange payment'), 'unpaid invoice asks for payment');
const paid = fillTemplate(DEFAULT_WHATSAPP_TEMPLATES.invoice_generated, buildTemplateVars({ ...order, balanceAmount: 0 }, {}, { paidAmount: 12500 }));
assert(paid.includes('fully paid') && !paid.includes('Kindly arrange'), 'paid invoice does not ask for payment');

assert(fillTemplate('Order {OrderNo}', { OrderNo: '' }) === 'Order', 'a one-line text keeps its line');
assert(fillTemplate('Hi {x}', { x: '$& {y}', y: 'no' }) === 'Hi $& {y}', 'values are used as they are');
assert(fillTemplate('Hi {unknown}', {}) === 'Hi {unknown}', 'unknown placeholder stays visible');

assert(resolveWhatsAppTemplate({ status: 'mine' }, 'status', 'Printing') === 'mine', 'saved general update');
assert(resolveWhatsAppTemplate({ status: 'mine' }, 'quotation', '') === DEFAULT_WHATSAPP_TEMPLATES.quotation, 'general update is not a quotation');
assert(resolveWhatsAppTemplate({ status: 'mine' }, 'invoice_generated', 'Printing') === DEFAULT_WHATSAPP_TEMPLATES.invoice_generated, 'nor an invoice');
assert(resolveWhatsAppTemplate({ Printing: 'mine' }, 'status', 'Printing') === 'mine', 'saved stage text');
assert(resolveWhatsAppTemplate({}, 'status', 'Printing') === DEFAULT_WHATSAPP_TEMPLATES.Printing, 'standard stage text');
assert(resolveWhatsAppTemplate({}, 'status', 'On hold') === DEFAULT_WHATSAPP_TEMPLATES.status, 'other stage');

assert(addBeforeSignature('My own text', 'Extra') === 'My own text\n\nExtra', 'own text without a signature');

const uuid = '0b9f6d1c-5a7e-4f0e-8d2b-7c3a9e1f5d60';
checkText(welcomeMessage({ name: 'Ali', code: 'C-101' }), 'welcome');
checkText(welcomeMessage({ name: 'Ali', code: '—' }), 'welcome without a code');
assert(!welcomeMessage({ name: 'Ali', code: uuid }).includes(uuid), 'internal id is hidden');
checkText(balanceMessage({ name: 'Ali', outstanding: 500, reference: 'ORD-1' }), 'balance');
['approval', 'documents', 'advance'].forEach((type) => {
  checkText(orderReminderMessage(type, { name: 'Ali', orderNo: 'ORD-1', total: 900, balance: 900 }), type);
});
const jobsMessage = orderReminderMessage('approval', {
  name: 'Ali', orderNo: 'ORD-1', jobs: [{ name: 'Book printing', quantity: 7, size: 'A4', rate: 990 }, { name: 'Wedding cards', quantity: 200 }],
});
checkText(jobsMessage, 'approval of each job');
assert(jobsMessage.includes('1. Book printing, quantity 7, size A4\n2. Wedding cards, quantity 200'), 'jobs waiting for approval');
assert(!jobsMessage.includes('990'), 'no rate in the approval message');
assert(orderReminderMessage('other', {}) === '', 'unknown reminder');
checkText(quotationFollowUpMessage({ name: 'Ali', quoteNo: 'Q-1', total: 0 }), 'follow-up');
checkText(vendorPaymentMessage({ name: 'Paper House', amount: 1500, date: '2026-12-25' }), 'vendor payment');

const many = Array.from({ length: 60 }, (_, i) => ({
  name: `Visiting card matt lamination ${i + 1}`, quantity: 1000, rate: 2,
  date: '2026-12-25', particular: `Invoice INV-2026-${i + 1}`, debit: 2000, balance: 2000 * (i + 1),
}));
const po = { vendorName: 'Paper House', poNumber: 'PO-7', items: many, totalAmount: 5000, expectedDeliveryDate: '2026-12-28' };
checkText(purchaseOrderMessage(po), 'purchase order');
checkText(purchaseOrderMessage(po, { reminder: true }), 'delivery reminder');
assert(purchaseOrderMessage(po).includes('and 52 more'), 'long purchase order');
const pictured = purchaseOrderMessage({ ...po, items: [{ name: 'Art paper', variationName: 'A4', quantity: 1200, unit: 'pack', imageId: 'img_1' }] }, { link: 'https://erp.amzprints.com/po/x-1' });
checkText(pictured, 'purchase order with a picture');
assert(pictured.includes('1. Art paper (A4) × *1,200 pack*') && pictured.includes('with pictures: https://erp.amzprints.com/po/x-1'), 'quantity and link');

const ledger = ledgerMessage({ name: 'Ali', billed: 1, paid: 0, outstanding: 1, statement: many });
checkText(ledger, 'ledger');
assert(ledger.length <= MAX_MESSAGE && ledger.includes('INV-2026-60') && !ledger.includes('INV-2026-1 '), 'ledger keeps the newest entries');
const receipt = posReceiptMessage({ orderId: 'POS-1', customerName: 'Walk-in', products: many, totalAmount: 120000 });
checkText(receipt, 'receipt');
assert(receipt.length <= MAX_MESSAGE && /and \d+ more/.test(receipt), 'long receipt fits');

console.log('whatsapp messages self-test passed');
