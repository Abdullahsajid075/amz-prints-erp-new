/** Shared POS sale helpers — statement, till, and slip. */

/** Payments ledger reference for a POS sale: POSR- + order number. */
export function posReceiptRef(orderId) {
  const raw = String(orderId || '').trim();
  const core = raw.replace(/^POSR[-_]?/i, '').trim();
  return core ? `POSR-${core}` : 'POSR';
}

export function isPosPayment(payment = {}) {
  const cat = String(payment.category || '').toLowerCase();
  const notes = String(payment.notes || '');
  const ref = String(payment.reference || payment.refId || payment.refid || '');
  if (/^posr\b/i.test(ref) || cat === 'pos sale' || /pos\s*sale/i.test(notes)) return true;
  return false;
}

export function displayPaymentRef(payment = {}) {
  const raw = String(payment.reference || payment.refId || payment.refid || '').trim();
  if (/^POSR[-_]?/i.test(raw)) return posReceiptRef(raw);
  if (!isPosPayment(payment)) return raw;
  const notes = String(payment.notes || '');
  const fromNotes = notes.match(/\b(?:order|sale)\s+([A-Z0-9][A-Z0-9/_-]*)/i);
  return posReceiptRef(fromNotes ? fromNotes[1] : raw);
}


export function isPosOrder(o) {
  const dt = String(o?.docType || o?.doctype || '').toLowerCase();
  if (dt === 'pos') return true;
  return /pos\s*sale/i.test(String(o?.remarks || o?.notes || ''));
}

export function orderAmount(o) {
  const direct = Number(o?.totalAmount || o?.total || 0);
  if (direct > 0) return direct;
  return (o?.products || []).reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.rate) || 0), 0);
}

export function parsePosCashier(order = {}) {
  const direct = String(order.soldBy || order.cashier || order.openedBy || '').trim();
  if (direct) return direct;
  const m = String(order.remarks || order.notes || '').match(/\bBy\s+([^·|,]+)/i);
  return m ? m[1].trim() : '';
}

export function parsePosMethod(order = {}) {
  if (order.paymentMethod) return order.paymentMethod;
  const remarks = String(order.remarks || '');
  const chunk = remarks.split('·')[1];
  if (chunk && !/^by\b/i.test(chunk.trim()) && !/^disc/i.test(chunk.trim()) && !/^recv/i.test(chunk.trim())) {
    return chunk.trim();
  }
  if (/card/i.test(remarks)) return 'Card';
  if (/cash/i.test(remarks)) return 'Cash';
  return 'Cash';
}

/** Discount and tax of a saved sale; the order row keeps them only in its remarks. */
export function parsePosAdjustments(order = {}) {
  const remarks = String(order.remarks || order.notes || '');
  const amount = (pattern) => Number(remarks.match(pattern)?.[1]) || 0;
  return {
    discount: Number(order.discount) || amount(/\bDisc\b[^·]*?Rs\s+([\d.]+)/i),
    tax: Number(order.tax) || amount(/\bTax\s+([\d.]+)/i),
  };
}

export function posItemSummary(order = {}, limit = 3) {
  const names = (order.products || [])
    .map((p) => String(p.name || '').trim())
    .filter(Boolean);
  if (!names.length) return '—';
  const head = names.slice(0, limit).join(', ');
  return names.length > limit ? `${head} +${names.length - limit}` : head;
}

/** Notes a customer is likely to hand over for this bill: the next 100, 500, 1000 and 5000. */
export function tenderSuggestions(payable) {
  const bill = Number(payable) || 0;
  if (bill <= 0) return [];
  return [...new Set([100, 500, 1000, 5000].map((note) => Math.ceil(bill / note) * note))]
    .filter((amount) => amount > bill)
    .sort((a, b) => a - b);
}

export function isWalkIn(customer = {}) {
  return customer.id === 'cust_walkin'
    || /^walk(in|ing)$/.test(String(customer.name || '').toLowerCase().replace(/[\s_-]+/g, ''));
}

/** What a sale collects now, gives back, and leaves on the customer's account. */
export function settleTender({ payable, received, method, customer }) {
  const typed = String(received ?? '').trim();
  const amount = typed === '' ? payable : Math.max(0, Number(typed) || 0);
  const round = (n) => Math.round(n * 100) / 100;
  const due = Math.max(0, round(payable - amount));
  const change = Math.max(0, round(amount - payable));
  let problem = '';
  if (due > 0.009 && isWalkIn(customer)) problem = 'Walk-in must pay in full. Select a customer to leave a balance.';
  if (change > 0.009 && method !== 'Cash') problem = `${method} payment cannot be more than the bill.`;
  return { received: amount, due, change, collected: round(amount - change), problem };
}
