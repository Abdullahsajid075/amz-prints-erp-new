/** Default WhatsApp / email templates — Amazon Printing Services. */
import { formatDate } from '../../utils/helpers.js';
import { addBeforeSignature, rupees, signature } from '../../utils/whatsappMessages.js';

const REGARDS = signature();

const orderReceived = `Dear *{CustomerName}*,

Thank you for choosing *Amazon Printing Services*. We have received your order.

Order No: *{OrderNo}*
Track your order: {TrackUrl}

We will update you at each stage until your order is complete.

${REGARDS}`;

const invoiceReady = `Dear *{CustomerName}*,

Your invoice is ready.

Invoice No: *{invoice_number}*
Date: {invoice_date}
View or download: {invoice_url}

*Payment summary*
Invoice total: {Amount}
Previous balance: {previous_balance}
Paid: {payment_amount}
Balance due: *{balance_due}*

{balance_note}

${REGARDS}`;

/** A line whose placeholders are all empty is left out of the message. */
export const DEFAULT_WHATSAPP_TEMPLATES = {
  payment_details: `*How to pay*
Balance due: *{unshown_balance}*
Bank and wallet details: {payment_details_url}
Please share the payment receipt after the transfer.`,

  quotation: `Dear *{CustomerName}*,

Thank you for your enquiry. Your quotation is ready.

Quotation No: *{OrderNo}*
Total: *{Amount}*

Please confirm if you would like to proceed, or let us know if you need any changes.

${REGARDS}`,

  created: orderReceived,

  website_confirmed: `Dear *{CustomerName}*,

Thank you for ordering from amzprints.com. Your order is confirmed.

Order No: *{OrderNo}*
Tracking No: {Tracking Number}
Track your order: {TrackUrl}

We will update you at each stage until your order is complete.

${REGARDS}`,

  'Order Received': orderReceived,

  Designing: `Dear *{CustomerName}*,

Our design team has started working on your order.

Order No: *{OrderNo}*
Status: *Designing*
Track your order: {TrackUrl}

We will share the design proof with you for approval as soon as it is ready.

${REGARDS}`,

  'Proof Approval': `Dear *{CustomerName}*,

The design proof for your order is ready for your approval.

Order No: *{OrderNo}*
Status: *Proof Approval*
Track your order: {TrackUrl}

Please check the spelling, contact details, size and colours carefully. Reply *Approved* to start printing, or send us your changes.

${REGARDS}`,

  Printing: `Dear *{CustomerName}*,

Your order is now in printing.

Order No: *{OrderNo}*
Status: *Printing*
Track your order: {TrackUrl}

We will inform you as soon as it is ready.

${REGARDS}`,

  Finishing: `Dear *{CustomerName}*,

Your order has been printed and is now in finishing and quality check.

Order No: *{OrderNo}*
Status: *Finishing*
Track your order: {TrackUrl}

We will inform you as soon as it is ready.

${REGARDS}`,

  Packing: `Dear *{CustomerName}*,

Your order is complete and is now being packed.

Order No: *{OrderNo}*
Status: *Packing*
Track your order: {TrackUrl}

We will inform you as soon as it is ready.

${REGARDS}`,

  Ready: `Dear *{CustomerName}*,

Your order is ready for delivery.

Order No: *{OrderNo}*
Tracking No: {Tracking Number}

*Payment summary*
Order total: {order_total}
Paid: {order_paid}
Balance due: *{order_pending}*

${REGARDS}`,

  Delivered: `Dear *{CustomerName}*,

Your order has been delivered.

Order No: *{OrderNo}*

Thank you for choosing *Amazon Printing Services*. If anything needs our attention, please reply to this message. We look forward to serving you again.

${REGARDS}`,

  Cancelled: `Dear *{CustomerName}*,

Your order has been cancelled.

Order No: *{OrderNo}*

If you did not request this or would like to place the order again, please reply to this message.

${REGARDS}`,

  status: `Dear *{CustomerName}*,

Here is the latest update on your order.

Order No: *{OrderNo}*
Status: *{Status}*
Track your order: {TrackUrl}

${REGARDS}`,

  invoice: invoiceReady,

  invoice_generated: invoiceReady,

  payment_reminder: `Dear *{CustomerName}*,

This is a reminder that payment is pending on your invoice.

Invoice No: *{invoice_number}*
View invoice: {invoice_url}

Invoice total: {Amount}
Previous balance: {previous_balance}
Paid: {payment_amount}
Balance due: *{balance_due}*

Kindly arrange payment at your earliest convenience. If you have already paid, please share the payment receipt with us.

${REGARDS}`,

  balance_reminder: `Dear *{CustomerName}*,

This is a reminder that a balance is outstanding on your account.

Balance due: *{balance_due}*

Kindly arrange payment at your earliest convenience. If you have already paid, please share the payment receipt with us.

${REGARDS}`,

  payment_received: `Dear *{CustomerName}*,

We have received your payment. Thank you.

Amount received: *{payment_amount}*
Payment method: {payment_method}
Order No: {OrderNo}
Reference: {payment_reference}

Bill total: {bill_total}
Balance due: *{bill_balance}*

{payment_note}

${REGARDS}`,

  payment_sent: `Dear *{CustomerName}*,

We have sent you a payment. The details are below.

Amount: *{payment_amount}*
Payment method: {payment_method}
Reference: {payment_reference}

Kindly confirm once you have received it.

${REGARDS}`,

  token_booked: `Dear *{CustomerName}*,

Your token has been booked.

Token No: *{OrderNo}*

Please wait until your token is called.

${REGARDS}`,

  token_called: `Dear *{CustomerName}*,

It is your turn now.

Token No: *{OrderNo}*

Please come to the counter.

${REGARDS}`,
};

export const DEFAULT_EMAIL_SUBJECTS = {
  quotation: 'Quotation {OrderNo} | Amazon Printing Services',
  created: 'Order Received — {OrderNo} | Amazon Printing Services',
  website_confirmed: 'Website order confirmed — {OrderNo} | Amazon Printing Services',
  'Order Received': 'Order Received — {OrderNo} | Amazon Printing Services',
  status: 'Order Update — {OrderNo} is now {Status}',
  Ready: 'Ready for Collection — {OrderNo}',
  Delivered: 'Delivered — {OrderNo} | Amazon Printing Services',
  invoice: 'Invoice {invoice_number} | Amazon Printing Services',
  invoice_generated: 'Invoice {invoice_number} | Amazon Printing Services',
  payment_reminder: 'Payment Reminder — {invoice_number}',
  balance_reminder: 'Outstanding Balance — {CustomerName}',
  payment_received: 'Payment Received — {payment_amount} | Amazon Printing Services',
  payment_sent: 'Payment Sent — {payment_amount} | Amazon Printing Services',
  token_booked: 'Token Booked — {OrderNo} | Amazon Printing Services',
  token_called: 'Token Called — {OrderNo} | Amazon Printing Services',
};

export function fillTemplate(template, vars = {}) {
  const values = new Map();
  Object.entries(vars).forEach(([key, value]) => {
    // "Amount" (formatted) comes before the raw "amount", and the first one counts.
    const name = key.toLowerCase();
    if (!values.has(name)) values.set(name, value == null ? '' : String(value));
  });
  const lines = String(template || '').split('\n');
  const filled = [];
  lines.forEach((line) => {
    let known = 0;
    let withValue = 0;
    const text = line.replace(/\{([^{}]+)\}/g, (whole, name) => {
      const value = values.get(name.toLowerCase());
      if (value === undefined) return whole;
      known += 1;
      if (value.trim()) withValue += 1;
      return value;
    });
    // "Reference:" with nothing after it looks unfinished.
    if (lines.length > 1 && known && !withValue) return;
    filled.push(text);
  });
  return filled.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Adds the bank and wallet details link when the message does not have it yet. */
export function addPaymentDetails(text, templates, vars = {}) {
  const url = vars.payment_details_url;
  if (!text || !url || text.includes(url)) return text;
  const custom = String(templates?.payment_details || '').trim();
  const details = fillTemplate(custom || DEFAULT_WHATSAPP_TEMPLATES.payment_details, {
    ...vars,
    // Order updates do not mention the amount, so it is given here.
    unshown_balance: text.includes(vars.balance_due) ? '' : vars.balance_due,
  });
  return addBeforeSignature(text, details.includes(url) ? details : `${details}\n${url}`);
}

function money(v) {
  if (v == null || v === '') return '';
  return Number.isNaN(Number(v)) ? String(v) : rupees(v);
}

export function buildTemplateVars(order = {}, company = {}, extras = {}) {
  const customerName = order.customerName || extras.customerName || extras.CustomerName || 'Customer';
  const orderNo = order.orderId || order.id || extras.orderNo || extras.OrderNo || '';
  const companyName = company.name || 'Amazon Printing Services';
  const companyAddress = company.address || 'King Road, Mandi Bahauddin';
  const companyWebsite = company.website || 'amzprints.com';
  const invoiceNumber = extras.invoice_number || extras.invoiceNumber || extras['Invoice Number'] || '';
  const rawInvoiceDate = extras.invoice_date || extras.invoiceDate || '';
  const invoiceDate = formatDate(rawInvoiceDate) || rawInvoiceDate;
  const invoiceUrl = extras.invoice_url || extras.invoiceUrl || extras['Invoice Link'] || '';
  const trackingNumber = order.trackingNumber || extras.trackingNumber || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://erp.amzprints.com';
  const trackUrl = extras.trackUrl
    || extras.TrackUrl
    || (trackingNumber ? `${origin}/track/${encodeURIComponent(trackingNumber)}` : '');
  const paymentAmount = extras.payment_amount != null
    ? extras.payment_amount
    : (extras.paidAmount != null ? extras.paidAmount
      : (extras.amount != null ? extras.amount : order.totalAmount));
  const balanceDue = extras.balance_due != null
    ? extras.balance_due
    : (extras.balanceDue != null ? extras.balanceDue : order.balanceAmount);
  const amountStr = money(extras.amount != null ? extras.amount : (order.totalAmount ?? paymentAmount));
  const paymentAmountStr = money(paymentAmount);
  const balanceDueStr = money(balanceDue);
  let balanceNote = '';
  if (balanceDueStr) {
    balanceNote = Number(balanceDue) > 0
      ? 'Kindly arrange payment of the balance at your earliest convenience.'
      : 'This invoice is fully paid. Thank you.';
  }
  const orderTotal = Number(order.totalAmount) || 0;
  const orderPending = Math.max(0, Number(order.balanceAmount ?? (orderTotal - (Number(order.advancePayment) || 0))) || 0);
  const orderPaid = Math.max(0, orderTotal - orderPending);

  return {
    'Customer Name': customerName,
    CustomerName: customerName,
    'Order Number': orderNo,
    OrderNo: orderNo,
    'Tracking Number': trackingNumber,
    TrackUrl: trackUrl,
    'Track Url': trackUrl,
    trackUrl,
    Status: order.status || extras.status || '',
    'Company Name': companyName,
    CompanyName: companyName,
    'Company Address': companyAddress,
    'Company Website': companyWebsite,
    'Invoice Number': invoiceNumber,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    invoice_url: invoiceUrl,
    'Invoice Link': invoiceUrl,
    Amount: amountStr,
    payment_amount: paymentAmountStr,
    payment_method: extras.payment_method || extras.paymentMethod || '',
    payment_type: extras.payment_type || extras.paymentType || '',
    balance_due: balanceDueStr,
    // Filled by the caller only when they apply; empty ones drop their line.
    previous_balance: '',
    payment_reference: '',
    bill_total: '',
    bill_balance: '',
    payment_note: '',
    transaction_number: extras.transaction_number || extras.transactionNumber || extras.reference || '',
    ...extras,
    order_total: money(orderTotal),
    order_paid: money(orderPaid),
    order_pending: money(orderPending),
    // Keep formatted money / track after extras spread
    Amount: amountStr,
    payment_amount: paymentAmountStr,
    balance_due: balanceDueStr,
    balance_note: balanceNote,
    invoice_date: invoiceDate,
    invoice_url: invoiceUrl || extras.invoice_url || '',
    'Invoice Link': invoiceUrl || extras.invoice_url || '',
    'Customer Name': customerName,
    CustomerName: customerName,
    'Order Number': orderNo,
    OrderNo: orderNo,
    'Company Name': companyName,
    TrackUrl: trackUrl || extras.TrackUrl || '',
    'Track Url': trackUrl || extras.TrackUrl || '',
    trackUrl: trackUrl || extras.trackUrl || '',
    'Tracking Number': trackingNumber,
  };
}

export function resolveWhatsAppTemplate(templates, event, status) {
  if (event === 'status' && /^(ready|ready for delivery)$/i.test(String(status || '').trim())) {
    return DEFAULT_WHATSAPP_TEMPLATES.Ready;
  }
  const t = templates && typeof templates === 'object' ? templates : {};
  const pick = (...keys) => {
    for (const k of keys) {
      const v = String(t[k] || '').trim();
      if (v) return v;
    }
    return '';
  };
  let found = '';
  if (event === 'quotation') found = pick('quotation');
  else if (event === 'created') found = pick('created', 'Order Received');
  else if (event === 'website_confirmed') found = pick('website_confirmed', 'created', 'Order Received');
  else if (event === 'invoice' || event === 'invoice_generated') found = pick('invoice_generated', 'invoice');
  else if (event === 'payment_reminder' || event === 'reminder') found = pick('payment_reminder', 'balance_reminder');
  else if (event === 'balance_reminder') found = pick('balance_reminder', 'payment_reminder');
  else if (event === 'payment_received') found = pick('payment_received');
  else if (event === 'payment_sent') found = pick('payment_sent');
  else if (event === 'token_booked') found = pick('token_booked');
  else if (event === 'token_called') found = pick('token_called');
  else if (status) found = pick(status);
  if (!found && event) found = pick(event);
  // The saved general update is for order stages only, not for invoices or payments.
  if (!found && event === 'status') found = pick('status');
  const fallback = (event === 'status' ? DEFAULT_WHATSAPP_TEMPLATES[status] : '')
    || DEFAULT_WHATSAPP_TEMPLATES[event]
    || DEFAULT_WHATSAPP_TEMPLATES[status]
    || '';
  return found || fallback;
}
