/** Runs the real API routes against an in-memory database with made-up data. */
const assert = require('node:assert/strict');

let tables = {};
let failInsert = null;

function from(name) {
  const filters = [];
  let action = 'select';
  let values;
  let single = false;
  let window = null;
  const query = {
    select: () => query,
    insert(row) { action = 'insert'; values = row; return query; },
    upsert(row) { action = 'upsert'; values = row; return query; },
    update(row) { action = 'update'; values = row; return query; },
    delete() { action = 'delete'; return query; },
    eq(key, value) { filters.push((row) => row[key] != null && String(row[key]) === String(value)); return query; },
    is(key, value) { filters.push((row) => (row[key] ?? null) === value); return query; },
    gte(key, value) { filters.push((row) => row[key] != null && String(row[key]) >= String(value)); return query; },
    in(key, list) { filters.push((row) => list.map(String).includes(String(row[key]))); return query; },
    ilike(key, value) { filters.push((row) => String(row[key] || '').toLowerCase() === String(value).toLowerCase()); return query; },
    order: () => query,
    limit(count) { window = [0, count - 1]; return query; },
    range(first, last) { window = [first, last]; return query; },
    maybeSingle() { single = true; return query; },
    single() { single = true; return query; },
    then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
  };
  function run() {
    const rows = tables[name] || (tables[name] = []);
    if (action === 'insert') {
      if (failInsert === name) return { data: null, error: { message: 'simulated failure' } };
      if (rows.some((row) => row.id === values.id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      rows.push({ created_at: new Date().toISOString(), ...structuredClone(values) });
      return { data: [values], error: null };
    }
    if (action === 'upsert') {
      const key = name === 'settings' ? 'key' : 'id';
      const found = rows.find((row) => row[key] === values[key]);
      if (found) Object.assign(found, structuredClone(values)); else rows.push(structuredClone(values));
      return { data: [values], error: null };
    }
    let match = rows.filter((row) => filters.every((test) => test(row)));
    if (action === 'update') match.forEach((row) => Object.assign(row, structuredClone(values)));
    if (action === 'delete') tables[name] = rows.filter((row) => !match.includes(row));
    if (window) match = match.slice(window[0], window[1] + 1);
    match = structuredClone(match);
    return { data: single ? match[0] || null : match, error: null };
  }
  return query;
}

const dbPath = require.resolve('../db');
require.cache[dbPath] = {
  id: dbPath, filename: dbPath, loaded: true,
  exports: { supabase: { from, rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'missing' } }) } },
};
const { dispatch } = require('../routes/dispatch');
const { clearCache } = require('../lib/memoCache');

const tokenFor = (id) => Buffer.from(JSON.stringify({ id })).toString('base64url');

async function call(method, path, body = {}, user = 'boss') {
  let answer;
  const res = { headersSent: false, setHeader() {}, status() { return this; }, json(value) { answer = value; return value; } };
  await dispatch({ method, query: { path, token: tokenFor(user) }, headers: {}, body: structuredClone(body) }, res);
  return answer;
}

async function ok(...args) {
  const answer = await call(...args);
  assert.ok(!(answer._status >= 400), `${args[0]} ${args[1]}: ${answer.message}`);
  return answer;
}

async function refused(status, ...args) {
  const answer = await call(...args);
  assert.equal(answer._status, status, `${args[0]} ${args[1]} should be refused: ${JSON.stringify(answer).slice(0, 200)}`);
  return answer;
}

function reset() {
  failInsert = null;
  tables = {
    users: [
      { id: 'boss', username: 'boss', name: 'Boss', role: 'Super Admin', status: 'Active', permissions: [] },
      { id: 'sales', username: 'sales', name: 'Sales', role: 'Sales', status: 'Active', permissions: ['orders', 'payments'] },
    ],
    customers: [{ id: 'c1', name: 'Test', phone: '03000000001', credit_balance: 0 }],
    orders: [], invoices: [], payments: [], settings: [], products: [], expenses: [], purchases: [], counters: [],
  };
}

const lines = (rate) => [{ name: 'Card', quantity: 1, rate }];
const customer = { customerId: 'c1', customerName: 'Test', customerPhone: '03000000001' };
const newOrder = (total, advance = 0, extra = {}) => ok('POST', '/orders', {
  ...customer, products: lines(total), totalAmount: total, advancePayment: advance, status: 'Printing', docType: 'Order', ...extra,
});
const reprice = (order, price, advance) => call('PUT', `/orders/${order.id}`, {
  ...customer, products: lines(price), totalAmount: price, advancePayment: advance, status: 'Printing', docType: 'Order',
});
const row = (table, id) => tables[table].find((item) => item.id === id);
const money = (order) => { const o = row('orders', order.id); return [o.total_amount, o.advance_payment, o.balance_amount]; };
const bill = (index = 0) => { const i = tables.invoices[index]; return [i.total, i.paid, i.status]; };
const credit = () => row('customers', 'c1').credit_balance;
const receipts = () => tables.payments.filter((p) => p.type === 'inflow').map((p) => p.amount);
const active = (amount) => tables.payments.find((p) => p.type === 'inflow' && p.amount === amount && !row('payments', `cancel_${p.id}`));
async function ledger() {
  const { outstanding, creditBalance } = await ok('GET', '/customers/c1/ledger');
  return [outstanding, creditBalance];
}

const tests = {
  async 'advance is one receipt and follows the order onto its invoice'() {
    const order = await newOrder(10000, 3000);
    assert.deepEqual(receipts(), [3000]);
    assert.deepEqual(await ledger(), [7000, 0]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual(bill(), [10000, 3000, 'Partial']);
    assert.deepEqual(money(order), [10000, 3000, 7000]);
    assert.deepEqual(receipts(), [3000]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual(receipts(), [3000]);
  },
  async 'price change updates both, extra goes to credit and comes back'() {
    const order = await newOrder(10000, 3000);
    await ok('POST', `/orders/${order.id}/invoice`);
    await reprice(order, 9000, 3000);
    assert.deepEqual([bill(), money(order), credit()], [[9000, 3000, 'Partial'], [9000, 3000, 6000], 0]);
    await reprice(order, 2500, 3000);
    assert.deepEqual([bill(), money(order), credit()], [[2500, 2500, 'Paid'], [2500, 2500, 0], 500]);
    await reprice(order, 9000, 2500);
    assert.deepEqual([bill(), money(order), credit()], [[9000, 3000, 'Partial'], [9000, 3000, 6000], 0]);
  },
  async 'price change before the invoice follows the same rule'() {
    const order = await newOrder(10000, 3000);
    await reprice(order, 2500, 3000);
    assert.deepEqual([money(order), credit()], [[2500, 2500, 0], 500]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(), credit()], [[2500, 2500, 'Paid'], 500]);
    await reprice(order, 4000, 2500);
    assert.deepEqual([bill(), money(order), credit()], [[4000, 2500, 'Partial'], [4000, 2500, 1500], 500]);
  },
  async 'payment on an order without an invoice'() {
    const order = await newOrder(1000);
    const paid = await ok('POST', `/orders/${order.id}/payment`, { amount: 400 }, 'sales');
    assert.equal(paid.order.balanceAmount, 600);
    await ok('POST', `/orders/${order.id}/payment`, { amount: 700 });
    assert.deepEqual([money(order), credit(), receipts()], [[1000, 1000, 0], 100, [400, 700]]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(), credit(), receipts()], [[1000, 1000, 'Paid'], 100, [400, 700]]);
  },
  async 'two orders on one invoice keep their own advances'() {
    const first = await newOrder(1000, 600);
    await ok('POST', `/orders/${first.id}/invoice`);
    const second = await newOrder(800, 300);
    await ok('POST', `/orders/${second.id}/invoice`);
    assert.equal(tables.invoices.length, 1);
    assert.deepEqual([bill(), money(first), money(second)], [[1800, 900, 'Partial'], [1000, 600, 400], [800, 300, 500]]);
    await ok('POST', `/orders/${second.id}/payment`, { amount: 100 });
    assert.deepEqual([money(first), money(second)], [[1000, 600, 400], [800, 400, 400]]);
    assert.deepEqual(await ledger(), [800, 0]);
    await reprice(second, 350, 400);
    assert.deepEqual([bill(), money(first), money(second), credit()], [[1350, 1000, 'Partial'], [1000, 650, 350], [350, 350, 0], 0]);
  },
  async 'wrong payment is cancelled and entered again'() {
    const order = await newOrder(10000, 3000);
    await ok('POST', `/orders/${order.id}/invoice`);
    const id = active(3000).id;
    await refused(409, 'DELETE', `/payments/${id}`);
    await refused(409, 'PUT', `/payments/${id}`, { amount: 2000 });
    await refused(403, 'POST', `/payments/${id}/cancel`, { reason: 'wrong amount' }, 'sales');
    await refused(400, 'POST', `/payments/${id}/cancel`, { reason: ' ' });
    await ok('POST', `/payments/${id}/cancel`, { reason: 'wrong amount' });
    assert.deepEqual([bill(), money(order)], [[10000, 0, 'Unpaid'], [10000, 0, 10000]]);
    assert.match(row('payments', id).notes, /by Boss: wrong amount/);
    await refused(409, 'POST', `/payments/${id}/cancel`, { reason: 'again' });
    await refused(409, 'POST', `/payments/cancel_${id}/cancel`, { reason: 'again' });
    await ok('POST', `/orders/${order.id}/payment`, { amount: 2000 });
    assert.deepEqual([bill(), money(order)], [[10000, 2000, 'Partial'], [10000, 2000, 8000]]);
    assert.deepEqual(await ledger(), [8000, 0]);
    clearCache();
    const stats = await ok('GET', '/dashboard/stats');
    assert.deepEqual([stats.cashIn, stats.cashOut], [2000, 0]);
  },
  async 'cancelling an advance before the invoice'() {
    const order = await newOrder(5000, 1000);
    await refused(409, 'DELETE', `/orders/${order.id}`);
    await ok('POST', `/payments/${active(1000).id}/cancel`, { reason: 'typed twice' });
    assert.deepEqual(money(order), [5000, 0, 5000]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual(bill(), [5000, 0, 'Unpaid']);
    const other = await newOrder(700, 200);
    await ok('POST', `/payments/${active(200).id}/cancel`, { reason: 'typed twice' });
    await ok('DELETE', `/orders/${other.id}`);
  },
  async 'cancel takes back moved credit, and is refused once it is spent'() {
    const order = await newOrder(3000, 3000);
    await ok('POST', `/orders/${order.id}/invoice`);
    await reprice(order, 2500, 3000);
    assert.equal(credit(), 500);
    const id = active(3000).id;
    const saved = structuredClone(tables);
    await ok('POST', `/payments/${id}/cancel`, { reason: 'bounced cheque' });
    assert.deepEqual([bill(), money(order), credit()], [[2500, 0, 'Unpaid'], [2500, 0, 2500], 0]);
    tables = saved;
    await newOrder(500, 0, { applyCredit: 500 });
    assert.equal(credit(), 0);
    const before = structuredClone(tables);
    await refused(409, 'POST', `/payments/${id}/cancel`, { reason: 'bounced cheque' });
    assert.deepEqual(tables, before);
  },
  async 'order made with customer credit is not counted twice'() {
    row('customers', 'c1').credit_balance = 1000;
    const order = await newOrder(3000, 500, { applyCredit: 1000 });
    assert.deepEqual([money(order), credit()], [[3000, 1500, 1500], 0]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(), tables.payments.length], [[3000, 1500, 'Partial'], 2]);
    clearCache();
    assert.equal((await ok('GET', '/dashboard/stats')).cashIn, 500);
  },
  async 'invoice form: order payments plus new cash'() {
    const order = await newOrder(2000, 500);
    const invoice = await ok('POST', '/invoices', {
      ...customer, orderIds: [order.orderId], items: lines(2000), subtotal: 2000, totalAmount: 2000, paidAmount: 800, invoiceNumber: 'INV-T',
    });
    assert.deepEqual([invoice.paidAmount, receipts(), money(order)], [800, [500, 300], [2000, 800, 1200]]);
    await refused(409, 'PUT', `/invoices/${invoice.id}`, { paidAmount: 900 });
    await ok('PUT', `/invoices/${invoice.id}`, { items: lines(1500), subtotal: 1500, totalAmount: 1500, paidAmount: 800 });
    assert.deepEqual([bill(), money(order)], [[1500, 800, 'Partial'], [2000, 800, 700]]);
    const second = await newOrder(400, 100);
    await ok('PUT', `/invoices/${invoice.id}`, {
      orderIds: [order.orderId, second.orderId], totalAmount: 1900, subtotal: 1900, paidAmount: 900,
    });
    assert.deepEqual([bill(), money(second), receipts()], [[1900, 900, 'Partial'], [400, 100, 300], [500, 300, 100]]);
    await refused(409, 'PUT', `/invoices/${invoice.id}`, { orderIds: [order.orderId], totalAmount: 1500 });
  },
  async 'invoice paid with credit records it once'() {
    row('customers', 'c1').credit_balance = 300;
    const order = await newOrder(1000);
    await ok('POST', '/invoices', { ...customer, orderIds: [order.orderId], items: lines(1000), subtotal: 1000, totalAmount: 1000, applyCredit: 300 });
    assert.deepEqual([bill(), money(order), credit()], [[1000, 300, 'Partial'], [1000, 300, 700], 0]);
  },
  async 'POS sale put on an invoice is not counted twice'() {
    const sale = await newOrder(900, 900, { docType: 'pos' });
    assert.deepEqual(receipts(), [900]);
    await ok('POST', `/orders/${sale.id}/invoice`);
    assert.deepEqual([bill(), receipts()], [[900, 900, 'Paid'], [900]]);
  },
  async 'POS balance goes on the customer account, never on a walk-in'() {
    const sale = await newOrder(1000, 400, { docType: 'pos', status: 'Delivered' });
    assert.deepEqual([money(sale), receipts(), await ledger()], [[1000, 400, 600], [400], [600, 0]]);
    await ok('POST', `/orders/${sale.id}/payment`, { amount: 600 });
    assert.deepEqual([money(sale), receipts(), await ledger()], [[1000, 1000, 0], [400, 600], [0, 0]]);
    await newOrder(500, 0, { docType: 'pos' });
    assert.deepEqual([receipts(), await ledger()], [[400, 600], [500, 0]]);
    const walkIn = { docType: 'pos', customerId: 'cust_walkin' };
    const refusedSale = { products: lines(100), totalAmount: 100, advancePayment: 60, ...walkIn };
    await refused(400, 'POST', '/orders', refusedSale);
    await refused(400, 'POST', '/orders', { ...refusedSale, advancePayment: 150 });
    assert.equal(tables.orders.length, 2);
  },
  async 'the same POS sale sent twice is saved once'() {
    const first = await newOrder(300, 300, { docType: 'pos', id: 'order_till_1' });
    const again = await newOrder(300, 300, { docType: 'pos', id: 'order_till_1' });
    assert.equal(again.orderId, first.orderId);
    assert.deepEqual([tables.orders.length, receipts()], [1, [300]]);
  },
  async 'a POS sale whose payment entry fails says so'() {
    failInsert = 'payments';
    const sale = await newOrder(300, 300, { docType: 'pos' });
    assert.match(sale._paymentError, /payment entry was not/);
  },
  async 'each shift counts only its own sales and the cash collected'() {
    const pause = () => new Promise((resolve) => { setTimeout(resolve, 5); });
    const pos = (total, paid, method) => newOrder(total, paid, { docType: 'pos', paymentMethod: method });
    await ok('POST', '/pos/register/open', { openingFloat: 1000 });
    await pos(500, 500, 'Cash');
    await pause();
    await refused(400, 'POST', '/pos/register/close', { countedCash: '' });
    const first = await ok('POST', '/pos/register/close', { countedCash: 1500 });
    assert.equal(first.closed.variance, 0);
    await pause();
    await ok('POST', '/pos/register/open', { openingFloat: 1500 });
    await pos(800, 300, 'Cash');
    await pos(200, 200, 'Card');
    await newOrder(900, 900);
    const { totals } = await ok('GET', '/pos/register');
    assert.deepEqual([totals.count, totals.sales, totals.cashSales, totals.due], [2, 1000, 300, 500]);
    assert.deepEqual(totals.byMethod, { Cash: 300, Card: 200 });
    await refused(400, 'POST', '/pos/register/cash-out', { amount: 1801, reason: 'too much' });
    const second = await ok('POST', '/pos/register/close', { countedCash: 1700 });
    assert.deepEqual([second.closed.expectedCash, second.closed.variance], [1800, -100]);
  },
  async 'stale form and copied order'() {
    const order = await newOrder(1000, 200);
    await ok('POST', `/orders/${order.id}/payment`, { amount: 300 });
    assert.equal((await reprice(order, 900, 200))._status, 409);
    assert.deepEqual(money(order), [1000, 500, 500]);
    await ok('PUT', `/orders/${order.id}`, { deliveryAddress: 'New street' });
    assert.deepEqual(money(order), [1000, 500, 500]);
    const copy = await ok('POST', `/orders/${order.id}/duplicate`);
    assert.deepEqual([copy.advancePayment, copy.balanceAmount], [0, 1000]);
    await refused(400, 'POST', '/orders', { ...customer, products: lines(100), totalAmount: 100, advancePayment: 200 });
  },
  async 'old order whose advance has no receipt'() {
    const order = await newOrder(1000);
    Object.assign(row('orders', order.id), { advance_payment: 400, balance_amount: 600 });
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(), receipts()], [[1000, 400, 'Partial'], [400]]);
  },
  async 'old rows with empty paid, status and advance'() {
    row('customers', 'c1').credit_balance = null;
    const order = await newOrder(1000);
    Object.assign(row('orders', order.id), { advance_payment: null });
    await ok('POST', `/orders/${order.id}/payment`, { amount: 100 });
    await ok('POST', `/orders/${order.id}/invoice`);
    Object.assign(tables.invoices[0], { status: null });
    await ok('POST', `/orders/${order.id}/payment`, { amount: 950 });
    assert.deepEqual([bill(), money(order), credit()], [[1000, 1000, 'Paid'], [1000, 1000, 0], 50]);
  },
  async 'reopened order brings its payment to the new invoice'() {
    const order = await newOrder(1000);
    await ok('POST', `/orders/${order.id}/invoice`);
    await ok('POST', `/orders/${order.id}/payment`, { amount: 250 });
    await ok('PATCH', `/orders/${order.id}/status`, { status: 'Cancelled' });
    await ok('PATCH', `/orders/${order.id}/status`, { status: 'Printing' });
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(1), receipts()], [[1000, 250, 'Partial'], [250]]);
    await ok('POST', `/payments/${active(250).id}/cancel`, { reason: 'wrong customer' });
    assert.deepEqual([bill(1), money(order)], [[1000, 0, 'Unpaid'], [1000, 0, 1000]]);
  },
  async 'old differences are listed, kept and corrected by an administrator'() {
    const first = await newOrder(1000);
    const second = await newOrder(800);
    await ok('POST', `/orders/${first.id}/invoice`);
    await ok('POST', `/orders/${second.id}/invoice`);
    await ok('POST', `/orders/${first.id}/payment`, { amount: 600 });
    assert.deepEqual(await ok('GET', '/payments/mismatches').then((r) => r.data || r), []);
    Object.assign(row('orders', second.id), { advance_payment: 300, balance_amount: 500 });
    await refused(403, 'GET', '/payments/mismatches', {}, 'sales');
    const [item] = await ok('GET', '/payments/mismatches').then((r) => r.data || r);
    assert.deepEqual([item.invoicePaid, item.ordersPaid], [600, 900]);
    await ok('POST', `/orders/${first.id}/payment`, { amount: 100 });
    assert.deepEqual([money(first), money(second)], [[1000, 700, 300], [800, 300, 500]]);
    const path = `/invoices/${item.invoiceId}/correct-paid`;
    await refused(403, 'POST', path, { amount: 1000, reason: 'checked book' }, 'sales');
    await refused(400, 'POST', path, { amount: 5000, reason: 'checked book' });
    await ok('POST', path, { amount: 1000, reason: 'checked book' });
    assert.deepEqual([bill(), money(first), money(second)], [[1800, 1000, 'Partial'], [1000, 700, 300], [800, 300, 500]]);
    assert.deepEqual(await ok('GET', '/payments/mismatches').then((r) => r.data || r), []);
    await refused(409, 'POST', path, { amount: 500, reason: 'again' });
  },
  async 'credit is returned in cash and the return can be undone'() {
    await ok('POST', '/customers/c1/payment', { amount: 700 });
    assert.equal(credit(), 700);
    await refused(403, 'POST', '/customers/c1/refund', { amount: 200 }, 'sales');
    await refused(400, 'POST', '/customers/c1/refund', { amount: 900 });
    const { payment } = await ok('POST', '/customers/c1/refund', { amount: 200 });
    assert.equal(credit(), 500);
    await ok('POST', `/payments/${payment.id}/cancel`, { reason: 'not given' });
    assert.equal(credit(), 700);
  },
  async 'waiting customer payment is cancelled, a general entry stays editable'() {
    const { payment } = await ok('POST', '/customers/c1/payment', { amount: 700 });
    await ok('POST', `/payments/${payment.id}/cancel`, { reason: 'wrong customer' });
    assert.equal(credit(), 0);
    const general = await ok('POST', '/payments', { type: 'inflow', category: 'Other Income', amount: 50, party: 'X' });
    await ok('PUT', `/payments/${general.id}`, { type: 'inflow', category: 'Other Income', amount: 60, party: 'X' });
    await ok('DELETE', `/payments/${general.id}`);
  },
  async 'a failed receipt leaves the invoice as it was'() {
    const order = await newOrder(1000);
    await ok('POST', `/orders/${order.id}/invoice`);
    failInsert = 'payments';
    await refused(500, 'POST', `/orders/${order.id}/payment`, { amount: 100 });
    failInsert = null;
    assert.deepEqual([bill(), money(order)], [[1000, 0, 'Unpaid'], [1000, 0, 1000]]);
  },
};

(async () => {
  const { error } = console;
  console.error = () => {};
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    reset();
    clearCache();
    try {
      await test();
    } catch (err) {
      failed += 1;
      error(`FAILED ${name}\n${err.stack}`);
    }
  }
  if (failed) process.exit(1);
  console.log(`order payment tests ok (${Object.keys(tests).length})`);
})();
