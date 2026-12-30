/** Runs the real API routes against an in-memory database with made-up data. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let tables = {};
let failInsert = null;
// Tables the database does not have yet, because the migration has not run.
let missingTables = [];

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
    neq(key, value) { filters.push((row) => row[key] != null && String(row[key]) !== String(value)); return query; },
    is(key, value) { filters.push((row) => (row[key] ?? null) === value); return query; },
    gte(key, value) { filters.push((row) => row[key] != null && String(row[key]) >= String(value)); return query; },
    in(key, list) { filters.push((row) => list.map(String).includes(String(row[key]))); return query; },
    ilike(key, value) { filters.push((row) => String(row[key] || '').toLowerCase() === String(value).replace(/\\([\\%_])/g, '$1').toLowerCase()); return query; },
    not(key, op, value) {
      assert.equal(op, 'like');
      const start = value.replace(/%$/, '').replace(/\\_/g, '_');
      filters.push((row) => row[key] != null && !String(row[key]).startsWith(start));
      return query;
    },
    like(key, value) { filters.push((row) => String(row[key] ?? '').startsWith(value.replace(/%$/, ''))); return query; },
    order: () => query,
    limit(count) { window = [0, count - 1]; return query; },
    range(first, last) { window = [first, last]; return query; },
    maybeSingle() { single = true; return query; },
    single() { single = true; return query; },
    then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
  };
  function run() {
    if (missingTables.includes(name)) return { data: null, error: { code: 'PGRST205', message: `Could not find the table ${name}` } };
    const rows = tables[name] || (tables[name] = []);
    if (action === 'insert') {
      if (failInsert === name) return { data: null, error: { message: 'simulated failure' } };
      if (rows.some((row) => (name === 'settings' ? row.key === values.key : row.id === values.id))) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      rows.push({ created_at: new Date().toISOString(), ...structuredClone(values) });
      return { data: [values], error: null };
    }
    if (action === 'upsert') {
      const key = name === 'settings' ? 'key' : 'id';
      [values].flat().forEach((sent) => {
        const found = rows.find((row) => row[key] === sent[key]);
        if (found) Object.assign(found, structuredClone(sent)); else rows.push(structuredClone(sent));
      });
      return { data: [values], error: null };
    }
    let match = rows.filter((row) => filters.every((test) => test(row)));
    if (action === 'update') match.forEach((row) => Object.assign(row, structuredClone(values)));
    if (action === 'delete') tables[name] = rows.filter((row) => !match.includes(row));
    // Supabase never returns more than 1000 rows at once.
    match = window ? match.slice(window[0], Math.min(window[1] + 1, window[0] + 1000)) : match.slice(0, 1000);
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

// Emails go to this list, never to a mail server.
let emails = [];
let failEmail = null;
const mailerPath = require.resolve('nodemailer');
require.cache[mailerPath] = {
  id: mailerPath, filename: mailerPath, loaded: true,
  exports: { createTransport: () => ({ async sendMail(mail) { if (failEmail) throw failEmail; emails.push(mail); } }) },
};
process.env.ORDER_EMAIL_DELAY_MS = '40';
process.env.ERP_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-test-'));
process.on('exit', () => fs.rmSync(process.env.ERP_CACHE_DIR, { recursive: true, force: true }));

// Record ids are the time plus one of 1000 random numbers. Counting up keeps two of them from being the same here.
let randomCalls = 0;
Math.random = () => { randomCalls += 1; return ((randomCalls % 1000) + 0.5) / 1000; };

const { dispatch } = require('../routes/dispatch');
const { clearCache } = require('../lib/memoCache');
const { billDate } = require('../lib/spending');
const { resetGuard, startTry, addressOf } = require('../lib/loginGuard');

const { makeToken } = require('../lib/auth');
// Most tests use staff without an HR record. The rule that stops those has its own test.
const staffGate = require('../lib/staffGate');
const { stoppedLogins } = staffGate;
let onlyEmployees = false;
staffGate.stoppedLogins = async (users) => (onlyEmployees ? stoppedLogins(users) : new Set());
const { issueToken } = require('../lib/signedToken');

const tokenFor = (id) => makeToken({ id });

let address = '';
async function call(method, path, body = {}, user = 'boss', token = user ? tokenFor(user) : '') {
  let answer;
  const res = { headersSent: false, setHeader() {}, status() { return this; }, json(value) { answer = value; return value; } };
  await dispatch({ method, query: { path, token }, headers: address ? { 'x-forwarded-for': address } : {}, body: structuredClone(body) }, res);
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
  resetGuard();
  address = '';
  onlyEmployees = false;
  failInsert = null;
  missingTables = [];
  failEmail = null;
  emails = [];
  process.env.SMTP_USER = '';
  process.env.SMTP_PASSWORD = '';
  tables = {
    users: [
      { id: 'boss', username: 'boss', name: 'Boss', role: 'Super Admin', status: 'Active', permissions: [] },
      { id: 'sales', username: 'sales', name: 'Sales', role: 'Sales', status: 'Active', permissions: ['orders', 'payments'] },
    ],
    customers: [{ id: 'c1', name: 'Test', phone: '03000000001', credit_balance: 0 }],
    orders: [], invoices: [], payments: [], settings: [], products: [], expenses: [], purchases: [], counters: [],
  };
}

function mailOn() {
  process.env.SMTP_USER = 'shop@example.com';
  process.env.SMTP_PASSWORD = 'abcd efgh';
}

const shirt = () => ({
  name: 'Shirt', category: 'Shirts', description: 'Cotton shirt', images: ['https://example.com/shirt.jpg'],
  basePrice: 600, salePrice: 500, costPrice: 300, unit: 'per piece', trackInventory: false, showOnWebsite: true,
  optionGroups: [
    { id: 'size', name: 'Size', type: 'buttons', required: true, full: false, stock: false, choices: [{ id: 'm', name: 'M', price: 50 }, { id: 'xl', name: 'XL', price: 150 }] },
    { id: 'extras', name: 'Extras', type: 'check', required: false, full: false, stock: false, choices: [{ id: 'logo', name: 'Logo', price: 200 }, { id: 'bag', name: 'Gift bag', price: 80 }] },
  ],
});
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

const EMAIL = 'buyer@example.com';
const emailOrder = (extra = {}) => newOrder(1000, 0, { status: 'Order Received', customerEmail: EMAIL, ...extra });
const setStage = (order, status) => ok('PATCH', `/orders/${order.id}/status`, { status });
const settle = () => new Promise((resolve) => { setTimeout(resolve, 120); });
const subjects = () => emails.splice(0).map((mail) => mail.subject.split(' - ')[0]);

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const tokenIn = (mail) => mail.text.match(/#(\S+)/)[1];
const letter = (token) => call('POST', '/public/agreement', { token }, '');
const sign = async (token, extra = {}) => call('POST', '/public/agreement/sign', {
  token, mark: (await letter(token)).mark, accepted: true, signedName: 'Asad Raza', signature: PNG, ...extra,
}, '');
const signedAlready = (employeeId) => tables.settings.push({ key: `agreement:${employeeId}`, value: { signedAt: '2026-01-01' } });

function jobShop() {
  tables.products = [{ id: 'paper', name: 'Photo paper 200g', stock: 3, rate: 1200, product_type: 'Product', track_inventory: true, variations: [] }];
}
const job = ({ quantity = 5, sheetsPerPack = 100, sheetsPerPiece = 20, extraSheets = 10, basis = 'piece', outside = true, vendorId = 'v1', taken } = {}) => ({
  productId: 'calc_1', name: 'Customized book printing', size: 'A4', notes: '20 pages', quantity, rate: 2000 / quantity,
  costing: {
    materials: [{ productId: 'paper', name: 'Photo paper 200g', sheetsPerPack, sheetsPerPiece, extraSheets, rate: 12, cost: 8, taken }],
    services: [
      { name: 'Printing', basis: 'sheet', rate: 5, outside: false },
      { name: 'Binding', basis, rate: 100, outside, vendorId: outside ? vendorId : '', vendorName: 'Binder', vendorRate: 60 },
    ],
  },
});
const bookJob = () => ok('POST', '/orders', { ...customer, products: [job()], totalAmount: 2000, status: 'Order Received', docType: 'Order' });

const mugs = (quantity, rate = 100) => [{ productId: 'mug', name: 'Mug', quantity, rate }];
async function mugOrder(quantity, extra = {}) {
  tables.products = [{ id: 'mug', name: 'Mug', stock: 50, rate: 100, status: 'Active', product_type: 'Product', track_inventory: true, variations: [] }];
  const order = await newOrder(quantity * 100, 0, { products: mugs(quantity), ...extra });
  return { order, stock: () => row('products', 'mug').stock };
}

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const OTHER_PICTURE = 'data:image/jpeg;base64,/9j/4AAQ';

const PAPER = { productId: 'paper', name: 'Photo paper 200g', quantity: 10, rate: 1000, unit: 'pack' };
function paperShop() {
  jobShop();
  tables.vendors = [{ id: 'v1', name: 'Paper House', phone: '0300' }, { id: 'v2', name: 'Spare' }];
}
const buy = (extra = {}) => ok('POST', '/purchases', { vendorId: 'v1', vendorName: 'Paper House', status: 'Submitted', items: [PAPER], total: 10000, ...extra });
const owed = (bill) => { const p = row('purchases', bill.id); return [p.total, p.paid_amount]; };
/** A shirt that counts stock for each size: 1 small and 5 large. */
function sizedShirt() {
  const size = { groupId: 'size', groupName: 'Size', groupType: 'buttons', required: true, full: false, stockGroup: true, price: 0 };
  tables.products = [{ id: 'tee', name: 'Tee', stock: 6, rate: 100, product_type: 'Product', track_inventory: true, variations: [{ ...size, id: 's', name: 'S', stock: 1 }, { ...size, id: 'l', name: 'L', stock: 5 }] }];
}

const stockNow = () => row('products', 'paper').stock;

const tests = {
  async 'a vendor bill is paid only by payment entries'() {
    paperShop();
    const po = await buy({ paidAmount: 4000 });
    assert.deepEqual([owed(po), tables.payments.length], [[10000, 0], 0]);
    // The form of an older page: it saves the order first, then sends the payment.
    await ok('POST', '/payments', { type: 'outflow', vendorBill: true, category: 'Purchase Payment', amount: 4000, refId: po.id, method: 'Cash' });
    assert.deepEqual(owed(po), [10000, 4000]);
    const paid = await ok('POST', `/purchases/${po.id}/pay`, { amount: 1000, method: 'Cash' });
    assert.deepEqual([owed(po), paid.payment.balanceDue], [[10000, 5000], 5000]);
    // A page opened before those payments still shows 0 paid. Saving it must not lose them.
    await ok('PUT', `/purchases/${po.id}`, { ...po, paidAmount: 0, status: 'Received' });
    assert.deepEqual(owed(po), [10000, 5000]);
    await refused(409, 'POST', `/purchases/${po.id}/pay`, { amount: 5001, method: 'Cash' });
    await refused(409, 'PUT', `/purchases/${po.id}`, { ...po, items: [{ ...PAPER, quantity: 4 }], total: 4000 });
    await refused(409, 'PUT', `/purchases/${po.id}`, { ...po, status: 'Cancelled' });
    await refused(409, 'DELETE', `/purchases/${po.id}`);
    assert.deepEqual([owed(po), stockNow()], [[10000, 5000], 13]);
  },
  async 'a wrong vendor payment is cancelled and the bill is due again'() {
    paperShop();
    const po = await buy();
    const { payment } = await ok('POST', `/purchases/${po.id}/pay`, { amount: 3000, method: 'Cash' });
    await refused(409, 'DELETE', `/payments/${payment.id}`);
    await refused(409, 'PUT', `/payments/${payment.id}`, { ...payment, amount: 100 });
    await ok('POST', `/payments/${payment.id}/cancel`, { reason: 'wrong bill' });
    assert.deepEqual(owed(po), [10000, 0]);
    await refused(409, 'POST', `/payments/${payment.id}/cancel`, { reason: 'wrong bill' });

    // One payment that was spread over two bills.
    const second = await buy({ total: 2000 });
    row('purchases', po.id).paid_amount = 10000;
    row('purchases', second.id).paid_amount = 500;
    tables.payments.push({ id: 'vpay_1', type: 'outflow', category: 'Vendor Payment', ref_id: 'vpay_1', customer_id: 'v1', amount: 10500, vendor_allocations: [{ id: po.id, amountCents: 1000000 }, { id: second.id, amountCents: 50000 }] });
    await refused(409, 'DELETE', '/payments/vpay_1');
    await ok('POST', '/payments/vpay_1/cancel', { reason: 'cheque returned' });
    assert.deepEqual([owed(po), owed(second)], [[10000, 0], [2000, 0]]);
    await ok('DELETE', `/purchases/${po.id}`);
  },
  async 'stock follows a received purchase when it is corrected'() {
    paperShop();
    const po = await buy({ status: 'Received' });
    assert.equal(stockNow(), 13);
    await ok('PUT', `/purchases/${po.id}`, { ...po, status: 'Received', items: [{ ...PAPER, quantity: 6 }], total: 6000 });
    assert.equal(stockNow(), 9);
    const back = await ok('PUT', `/purchases/${po.id}`, { ...po, status: 'Submitted', items: [{ ...PAPER, quantity: 6 }], total: 6000, actualDeliveryDate: '2026-12-27' });
    assert.deepEqual([stockNow(), back.actualDeliveryDate], [3, '']);
    await ok('PUT', `/purchases/${po.id}`, { ...po, status: 'Received', items: [{ ...PAPER, quantity: 6 }], total: 6000 });
    await ok('DELETE', `/purchases/${po.id}`);
    assert.equal(stockNow(), 3);
    // Nothing enters stock when the order itself could not be saved.
    failInsert = 'purchases';
    await call('POST', '/purchases', { status: 'Received', vendorId: 'v1', items: [PAPER], total: 1 });
    assert.equal(stockNow(), 3);
  },
  async 'a customer order becomes ready only when what it sells has arrived'() {
    paperShop();
    const linked = async (products, buyLines = [PAPER], more = {}) => {
      const order = await newOrder(1000, 0, { products, status: 'Order Received', ...more });
      const po = await buy({ status: 'Received', linkedOrderId: order.orderId, items: buyLines });
      return [row('orders', order.id).status, po.linkedOrderReady];
    };
    const sold = [{ productId: 'paper', name: 'Photo paper 200g', quantity: 5, rate: 200 }];
    assert.deepEqual(await linked(sold), ['Ready for Delivery', true]);
    // Paper for a job, or for something still to be printed, does not finish the order.
    assert.deepEqual(await linked([job()]), ['Order Received', false]);
    assert.deepEqual(await linked([{ name: 'Business cards', quantity: 1, rate: 1000 }]), ['Order Received', false]);
    // Another order for the same customer order is still on its way.
    const order = await newOrder(1000, 0, { products: sold, status: 'Order Received' });
    const other = await buy({ linkedOrderId: order.orderId });
    await buy({ status: 'Received', linkedOrderId: order.orderId });
    assert.equal(row('orders', order.id).status, 'Order Received');
    await ok('PUT', `/purchases/${other.id}`, { ...other, status: 'Received' });
    assert.equal(row('orders', order.id).status, 'Ready for Delivery');
  },
  async 'goods that arrive set the purchase price and never the sale price'() {
    paperShop();
    const paper = async () => (await ok('GET', '/products')).find((p) => p.id === 'paper');
    const before = await paper();
    const saleSide = (p) => [p.rate, p.basePrice, p.salePrice, p.effectivePrice];
    const po = await buy();
    assert.equal((await paper()).costPrice, null);
    await ok('PUT', `/purchases/${po.id}`, { ...po, status: 'Received' });
    assert.equal((await paper()).costPrice, 1000);

    // The same goods again at another price: the newest purchase counts.
    const later = await buy({ status: 'Received', items: [{ ...PAPER, quantity: 2, rate: 1250 }, { ...PAPER, quantity: 2, rate: 1350 }], total: 5200 });
    assert.equal((await paper()).costPrice, 1300);
    // Correcting the older purchase leaves the newer price, correcting the newer one follows.
    await ok('PUT', `/purchases/${po.id}`, { ...po, status: 'Received', items: [{ ...PAPER, rate: 900 }], total: 9000 });
    assert.equal((await paper()).costPrice, 1300);
    await ok('PUT', `/purchases/${later.id}`, { ...later, items: [{ ...PAPER, quantity: 4, rate: 1200 }], total: 4800 });
    assert.equal((await paper()).costPrice, 1200);
    assert.deepEqual(saleSide(await paper()), saleSide(before));

    // Products bought before this existed can be filled in once. A price that is there stays.
    tables.product_purchase_prices = [];
    clearCache();
    assert.equal((await ok('POST', '/products/fill-purchase-prices')).filled, 1);
    assert.ok([900, 1200].includes((await paper()).costPrice));
    assert.equal((await ok('POST', '/products/fill-purchase-prices')).filled, 0);
  },
  async 'a purchase is one expense and a sale counts in full'() {
    paperShop();
    tables.expenses = [
      { id: 'rent', date: '2026-12-02', category: 'Rent', amount: 500 },
      { id: 'mirror', date: '2026-12-02', category: 'Purchase Payment', amount: 300, description: 'Payment Out · Paper House · Ref ' },
      { id: 'other', date: '2026-12-02', category: 'Purchase Payment', amount: 40, description: 'Payment Out · Someone else · Ref ' },
    ];
    tables.purchases = [{ id: 'gone', date: '2026-12-03', vendor_name: 'Paper House', total: 9999, status: 'Cancelled' }];
    tables.orders = [{ id: 'o1', order_id: 'ORD-1', date: '2026-12-04', total_amount: 25000, status: 'Delivered' }];
    const po = await buy({ status: 'Received' });
    const expect = async () => {
      const { summary } = await ok('GET', '/reports');
      assert.deepEqual([summary.revenue, summary.expenses, summary.purchases, summary.profit], [25000, 540, 10000, 14460]);
      assert.equal((await ok('GET', '/dashboard/stats')).expenses, 10540);
    };
    await expect();
    // Paying the vendor is not a second expense.
    await ok('POST', `/purchases/${po.id}/pay`, { amount: 10000, method: 'Cash' });
    await expect();
  },
  async 'an order costs nothing until it is received, then the bill is what arrived'() {
    paperShop();
    tables.payments = [];
    const figures = async () => {
      clearCache();
      const { summary } = await ok('GET', '/reports');
      const stats = await ok('GET', '/dashboard/stats');
      const vendor = (await ok('GET', '/vendors')).find((v) => v.id === 'v1');
      return [summary.purchases, stats.expenses, stats.vendorPayables, vendor.outstandingBalance];
    };
    const typed = { productId: '', name: 'Photo paper 200g', productType: 'Service', quantity: 1, rate: 500 };
    const po = await buy({ purchaseDate: '2026-11-20', items: [PAPER, typed], total: 10500 });
    assert.deepEqual([await figures(), po.isBill, po.outstanding], [[0, 0, 0, 0], false, 0]);
    // 8 of 10 packs came, dearer than ordered. The service has the name of a product and still moves no stock.
    const bill = await ok('PUT', `/purchases/${po.id}`, {
      ...po, status: 'Received', actualDeliveryDate: '2026-12-05', vendorInvoiceNumber: 'B-7', total: 9300,
      items: [{ ...PAPER, quantity: 8, orderedQuantity: 10, rate: 1100 }, typed],
    });
    assert.deepEqual([bill.isBill, bill.total, bill.items[0].orderedQuantity, stockNow()], [true, 9300, 10, 11]);
    assert.deepEqual(await figures(), [9300, 9300, 9300, 9300]);
    // The bill counts in the month the goods came.
    assert.equal(billDate(row('purchases', po.id)), '2026-12-05');
    // A cancelled order never becomes a bill, and a cancelled bill gives the stock back.
    const other = await buy();
    await ok('PUT', `/purchases/${other.id}`, { ...other, status: 'Cancelled' });
    await ok('PUT', `/purchases/${po.id}`, { ...bill, status: 'Cancelled' });
    assert.deepEqual([await figures(), stockNow()], [[0, 0, 0, 0], 3]);
  },
  async 'a vendor account reads like a bank statement'() {
    paperShop();
    const bill = (date, total, extra = {}) => buy({ poNumber: `PO-${total}`, status: 'Received', purchaseDate: date, actualDeliveryDate: date, total, ...extra });
    const first = await bill('2026-12-01', 10000);
    const second = await bill('2026-12-03', 4000);
    const waiting = await buy({ poNumber: 'PO-7000', purchaseDate: '2026-11-01', total: 7000 });
    const ofOther = await bill('2026-12-02', 900, { vendorId: 'v2', vendorName: 'Spare' });
    await ok('POST', `/purchases/${first.id}/pay`, { amount: 3000, method: 'Cash', date: '2026-12-02' });
    const wrong = await ok('POST', `/purchases/${second.id}/pay`, { amount: 50, method: 'Cash', date: '2026-12-03' });
    await ok('POST', `/payments/${wrong.payment.id}/cancel`, { reason: 'wrong bill' });

    // Only received goods can be paid from the account, although the waiting order is older.
    const { purchases } = await ok('GET', '/vendors/v1/payables');
    assert.deepEqual(purchases.map((p) => [p.id, p.dueCents]), [[first.id, 700000], [second.id, 400000]]);
    const request = {
      requestId: '11111111-1111-4111-8111-111111111111', amountCents: 900000, date: '2026-12-04', method: 'Bank Transfer',
      allocations: [{ id: first.id, amountCents: 700000 }, { id: second.id, amountCents: 200000 }],
    };
    await refused(409, 'POST', '/vendors/v1/pay', { ...request, amountCents: 1100001 });
    await refused(409, 'POST', '/vendors/v1/pay', { ...request, allocations: [{ id: second.id, amountCents: 900000 }] });
    failInsert = 'payments';
    await call('POST', '/vendors/v1/pay', request);
    failInsert = null;
    assert.deepEqual([owed(first), owed(second)], [[10000, 3000], [4000, 0]]);
    await ok('POST', '/vendors/v1/pay', request);
    await ok('POST', '/vendors/v1/pay', request);
    assert.deepEqual([owed(first), owed(second), owed(waiting), owed(ofOther)], [[10000, 10000], [4000, 2000], [7000, 0], [900, 0]]);

    let account = await ok('GET', '/vendors/v1/statement');
    assert.deepEqual(account.statement.map((l) => [l.date, l.billed, l.paid, l.balance]), [
      ['2026-12-01', 10000, 0, 10000], ['2026-12-02', 0, 3000, 7000], ['2026-12-03', 4000, 0, 11000], ['2026-12-04', 0, 9000, 2000],
    ]);
    assert.deepEqual([account.billed, account.paid, account.balance, account.payable, account.upcomingValue], [14000, 12000, 2000, 2000, 7000]);

    // An advance on an order that is on its way, and an old bill whose paid amount has no entry.
    await ok('POST', `/purchases/${waiting.id}/pay`, { amount: 2500, method: 'Cash', date: '2026-12-05' });
    tables.purchases.push({ id: 'old', purchase_no: 'PO-OLD', date: '2026-10-01', vendor_id: '', vendor_name: 'paper house', total: 600, paid_amount: 400, status: 'Fully Paid', notes: '[STOCK_APPLIED]', items: [] });
    account = await ok('GET', '/vendors/v1/statement');
    assert.deepEqual(account.statement.slice(0, 2).map((l) => [l.particular, l.balance]), [['Bill PO-OLD', 600], ['Paid earlier on PO-OLD', 0]]);
    assert.equal(account.statement.at(-1).particular, `Advance for ${waiting.poNumber}`);
    assert.deepEqual([account.balance, account.payable, account.advance], [-500, 2000, 2500]);

    await ok('POST', '/payments/vpay_11111111-1111-4111-8111-111111111111/cancel', { reason: 'cheque returned' });
    assert.equal((await ok('GET', '/vendors/v1/statement')).payable, 11000);
    tables.users.push({ id: 'nobody', username: 'nobody', name: 'Nobody', role: 'Designer', status: 'Active', permissions: ['orders'] });
    clearCache();
    await refused(403, 'GET', '/vendors/v1/statement', {}, 'nobody');
    await refused(404, 'GET', '/vendors/none/statement');
  },
  async 'a market bill needs no vendor and no order'() {
    paperShop();
    const bill = await ok('POST', '/purchases', { vendorId: '', vendorName: 'Market purchase', status: 'Received', items: [{ name: 'Tape', productType: 'Service', quantity: 2, rate: 150 }], total: 300 });
    assert.deepEqual([bill.isBill, bill.outstanding], [true, 300]);
    const { payment } = await ok('POST', `/purchases/${bill.id}/pay`, { amount: 300, method: 'Cash' });
    assert.deepEqual([owed(bill), payment.category], [[300, 300], 'Vendor Payment']);
    assert.equal((await ok('GET', '/reports')).summary.purchases, 300);
  },
  async 'a vendor with bills or payments cannot be deleted'() {
    paperShop();
    await buy();
    await refused(409, 'DELETE', '/vendors/v1');
    await ok('DELETE', '/vendors/v2');
  },
  async 'a purchase order keeps its pictures and the vendor sees only their copy'() {
    tables.vendors = [{ id: 'v1', name: 'Paper House', phone: '0300', address: 'Lahore', notes: 'pays late' }];
    const line = { productId: 'p1', name: 'Art paper', quantity: 20, rate: 50, unit: 'pack' };
    const made = await ok('POST', '/purchases', {
      vendorId: 'v1', vendorName: 'Paper House', status: 'Submitted', paidAmount: 100, linkedOrderId: 'ORD-9',
      expectedDeliveryDate: '2027-01-02', notes: 'Pack well', items: [{ ...line, image: PICTURE }, line],
    });
    const { imageId } = made.items[0];
    assert.ok(imageId && made.items[0].image === undefined && !made.items[1].imageId);
    assert.equal(JSON.stringify(await ok('GET', '/purchases')).includes('base64'), false);
    const full = await ok('GET', `/purchases/${made.id}`);
    assert.deepEqual([full.items[0].image, full.vendorAddress], [PICTURE, 'Lahore']);

    // Saving what a list gives, as "Mark received" does, keeps the picture.
    await ok('PUT', `/purchases/${made.id}`, { ...made, status: 'Received' });
    assert.equal(row('purchases', made.id).items[0].image, PICTURE);
    const copy = await call('GET', `/public/purchase/${made.shareToken}`, {}, '');
    assert.deepEqual([copy.items[0].image, copy.items[0].quantity, copy.expectedDeliveryDate, copy.notes], [PICTURE, 20, '2027-01-02', 'Pack well']);
    assert.equal(/ORD-9|paid|pays late/i.test(JSON.stringify(copy)), false);
    for (const bad of [made.id, `${made.id}-${'0'.repeat(16)}`, `x${made.shareToken}`, '']) {
      assert.equal((await call('GET', `/public/purchase/${bad}`, {}, ''))._status, 404, bad);
    }

    // A new picture replaces the old one, and a removed one is gone.
    const changed = await ok('PUT', `/purchases/${made.id}`, { ...made, items: [{ ...line, imageId, image: OTHER_PICTURE }] });
    assert.notEqual(changed.items[0].imageId, imageId);
    assert.equal(row('purchases', made.id).items[0].image, OTHER_PICTURE);
    await ok('PUT', `/purchases/${made.id}`, { ...made, items: [line] });
    assert.equal(row('purchases', made.id).items[0].image, undefined);
    await refused(400, 'PUT', `/purchases/${made.id}`, { ...made, items: [{ ...line, image: 'data:image/svg+xml;base64,PHN2Zz4=' }] });
  },
  async 'only a session signed by this server is accepted'() {
    const [text, signature] = tokenFor('boss').split('.');
    const forged = Buffer.from(JSON.stringify({ id: 'boss', exp: Date.now() + 1e6 })).toString('base64url');
    for (const bad of [text, forged, `${forged}.${signature}`, `${text}.`, `${text}.${signature}x`, '', 'x.y.z']) {
      assert.equal((await call('GET', '/orders', {}, '', bad))._status, 401, bad);
    }
    assert.equal((await call('GET', '/auth/me')).id, 'boss');
    const { issueCustomerToken } = require('../lib/helpers');
    assert.equal((await call('GET', '/orders', {}, '', issueCustomerToken({ id: 'boss' })))._status, 401);
    assert.equal((await call('POST', '/public/customer/me', { token: tokenFor('c1') }, ''))._status, 401);
    assert.equal((await call('POST', '/public/customer/me', { token: issueCustomerToken({ id: 'c1' }) }, '')).customer.id, 'c1');
  },
  async 'staff passwords are hashed, hidden and still work'() {
    Object.assign(row('users', 'boss'), { password: 'old-pass' });
    const login = (username, password) => call('POST', '/auth/login', { username, password }, '');
    assert.equal((await login('boss', 'wrong'))._status, 401);
    assert.equal((await login('boss', 'old-pass')).user.id, 'boss');
    assert.match(row('users', 'boss').password, /^scrypt\$/);
    const again = await login('boss', 'old-pass');
    assert.equal((await call('GET', '/auth/me', {}, '', again.token)).id, 'boss');
    assert.equal((await login('boss', row('users', 'boss').password))._status, 401);
    const made = await ok('POST', '/users', { username: 'new', password: 'secret1', role: 'Admin' });
    assert.equal(made.password, undefined);
    assert.equal((await ok('GET', '/users')).some((item) => 'password' in item), false);
    assert.equal((await login('new', 'secret1')).user.id, made.id);
    await ok('PUT', `/users/${made.id}`, { password: 'secret2' });
    assert.equal((await login('new', 'secret1'))._status, 401);
    assert.equal((await login('new', 'secret2')).user.id, made.id);
    await refused(403, 'GET', '/users', {}, 'sales');
    await refused(403, 'PUT', '/users/sales', { role: 'Super Admin' }, 'sales');
    await refused(409, 'DELETE', '/users/boss');
    await refused(409, 'PUT', '/users/boss', { role: 'Sales' });
  },
  async 'staff get a login only through HR and only by email'() {
    tables.employees = [
      { id: 'e1', name: 'Asad', role: 'Designer', department: 'Design', email: 'asad@example.com', status: 'Active' },
      { id: 'e2', name: 'Bilal', role: 'Sales', email: '', status: 'Active' },
      { id: 'e3', name: 'Left', role: 'Sales', email: 'left@example.com', status: 'Inactive' },
    ];
    signedAlready('e1');
    const give = (employeeId, extra = {}) => ['POST', '/users', { employeeId, role: 'Sales', permissions: ['orders'], ...extra }];
    const login = (username, password) => call('POST', '/auth/login', { username, password }, '');
    const linkOf = (mail) => mail.text.match(/\/invite#(\S+)/)[1];
    const open = (token) => call('POST', '/public/staff-link', { token }, '');
    const accept = (token, password) => call('POST', '/public/staff-link/accept', { token, password }, '');

    await refused(409, ...give('e1'));
    assert.equal(tables.users.length, 2);
    mailOn();
    await refused(400, 'POST', '/users', { username: 'x', password: 'secret1', role: 'Sales' });
    assert.match((await refused(409, ...give('e2'))).message, /no email/);
    await refused(409, ...give('e3'));
    await refused(403, ...give('e1'), 'sales');

    const made = await ok(...give('e1', { password: 'typed-by-admin', username: 'other' }));
    assert.deepEqual([made.status, made.username, made.emailSent, made.password], ['Invited', 'asad@example.com', true, undefined]);
    assert.equal(emails[0].to.address, 'asad@example.com');
    await refused(409, ...give('e1'));
    assert.equal((await login('asad@example.com', 'typed-by-admin'))._status, 401);
    assert.equal((await call('GET', '/auth/me', {}, made.id))._status, 401);

    const token = linkOf(emails[0]);
    assert.equal((await open(`${token}x`))._status, 410);
    assert.equal((await open(tokenFor(made.id)))._status, 410);
    assert.deepEqual(await open(token), { _status: 200, name: 'Asad', email: 'asad@example.com', isNew: true });
    assert.equal((await accept(token, '123'))._status, 400);
    const entered = await accept(token, 'my-own-1');
    assert.deepEqual([entered.user.role, entered.user.permissions], ['Sales', ['orders']]);
    assert.equal((await call('GET', '/auth/me', {}, '', entered.token)).id, made.id);
    assert.equal((await accept(token, 'again-2'))._status, 410);
    assert.equal((await login('ASAD@example.com', 'my-own-1')).user.id, made.id);

    // Access can change later, and the password stays theirs.
    await ok('PUT', `/users/${made.id}`, { permissions: ['orders', 'pos'], role: 'Cashier' });
    assert.deepEqual((await login('asad@example.com', 'my-own-1')).user.permissions, ['orders', 'pos']);
    await refused(400, 'PUT', `/users/${made.id}`, { password: 'admin-picks' });
    await refused(400, 'PUT', `/users/${made.id}`, { employeeId: '' });

    // A new password by email: the old one works until then.
    assert.equal((await ok('POST', `/users/${made.id}/link`)).emailSent, true);
    const reset = linkOf(emails.at(-1));
    assert.equal((await open(reset)).isNew, false);
    assert.equal((await login('asad@example.com', 'my-own-1')).user.id, made.id);

    // HR changes the email: the login follows, and a link sent to the old address is dead.
    const asad = { name: 'Asad', department: 'Design', status: 'Active' };
    await refused(409, 'PUT', '/employees/e1', { ...asad, email: '' });
    await ok('PUT', '/employees/e1', { ...asad, email: 'new@example.com' });
    assert.equal((await open(reset))._status, 410);
    assert.equal((await login('new@example.com', 'my-own-1')).user.id, made.id);

    await ok('PUT', `/users/${made.id}`, { status: 'Inactive' });
    assert.equal((await login('new@example.com', 'my-own-1'))._status, 401);
    await refused(409, 'POST', `/users/${made.id}/link`);
    const count = emails.length;
    assert.equal((await ok('PUT', `/users/${made.id}`, { status: 'Active' })).status, 'Active');
    assert.equal(emails.length, count);
  },
  async 'a request that was not answered can be sent again or taken back'() {
    mailOn();
    failEmail = Object.assign(new Error('refused'), { code: 'EENVELOPE' });
    tables.employees = [{ id: 'e1', name: 'Asad', email: 'asad@example.com', status: 'Active' }];
    signedAlready('e1');
    const made = await ok('POST', '/users', { employeeId: 'e1', role: 'Sales' });
    assert.deepEqual([made.emailSent, made.emailError], [false, 'This email address was refused.']);
    failEmail = null;
    await ok('POST', `/users/${made.id}/link`);
    const token = emails[0].text.match(/\/invite#(\S+)/)[1];
    assert.equal((await ok('PUT', `/users/${made.id}`, { status: 'Active' })).status, 'Invited');
    await ok('PUT', `/users/${made.id}`, { status: 'Inactive' });
    assert.equal((await call('POST', '/public/staff-link/accept', { token, password: 'my-own-1' }, ''))._status, 410);
    const on = await ok('PUT', `/users/${made.id}`, { status: 'Active' });
    assert.deepEqual([on.status, on.emailSent, emails.length], ['Invited', true, 2]);
  },
  async 'a new employee signs the agreement first, then gets the access request'() {
    mailOn();
    tables.employees = [];
    const asad = { name: 'Asad Raza', designation: 'Designer', department: 'Design', cnic: '35202', email: 'asad@example.com', status: 'Active' };
    const added = await ok('POST', '/employees', asad);
    assert.equal(added.agreement.emailSent, true);
    assert.match(emails[0].subject, /sign your agreement/);
    const token = tokenIn(emails[0]);
    const shown = await letter(token);
    assert.equal(shown.signed, false);
    assert.match(shown.text, /Asad Raza, CNIC 35202[^]*Designer in the Designing department/);
    assert.equal((await letter(`${token}x`))._status, 410);

    // An admin may choose the access already, but it does not start before the letter is signed.
    const made = await ok('POST', '/users', { employeeId: added.id, role: 'Designer', permissions: ['orders'] });
    assert.deepEqual([made.status, made.waitsForAgreement, made.emailSent], ['Invited', true, undefined]);

    assert.equal((await sign(token, { signature: '' }))._status, 400);
    assert.equal((await sign(token, { accepted: false }))._status, 400);
    assert.equal((await sign(token, { mark: 'older text' }))._status, 409);
    const signed = await sign(token);
    assert.deepEqual([signed.signed, signed.accessEmailSent, emails.length], [true, true, 2]);
    assert.match(emails[1].subject, /given access/);
    assert.equal((await sign(token))._status, 409);
    const entered = await call('POST', '/public/staff-link/accept', { token: tokenIn(emails[1]), password: 'my-own-1' }, '');
    assert.equal(entered.user.id, made.id);

    // The signed copy stays as it was, also when the text changes, and only HR sees it.
    await ok('PUT', '/agreements/letter', { text: 'New text for {name}' });
    const copy = await ok('GET', `/agreements/${added.id}`);
    assert.deepEqual([copy.text, copy.signature], [shown.text, PNG]);
    await refused(403, 'GET', `/agreements/${added.id}`, {}, 'sales');
    await refused(403, 'GET', '/agreements', {}, 'sales');
    assert.doesNotMatch(JSON.stringify([await ok('GET', '/settings'), await ok('GET', '/agreements')]), /iVBOR/);
    await call('PUT', '/settings', { [`agreement-copy:${added.id}`]: {} });
    assert.equal((await ok('GET', `/agreements/${added.id}`)).signature, PNG);
    await refused(409, 'POST', `/agreements/${added.id}/send`);

    // Saving the employee again sends nothing.
    await ok('PUT', `/employees/${added.id}`, { ...asad, phone: '0300' });
    assert.equal(emails.length, 2);
  },
  async 'access can wait for the admin after the letter is signed'() {
    mailOn();
    tables.employees = [];
    const added = await ok('POST', '/employees', { name: 'Asad Raza', email: '', status: 'Active' });
    assert.deepEqual([added.agreement, emails.length], [null, 0]);
    await ok('PUT', `/employees/${added.id}`, { name: 'Asad Raza', email: 'asad@example.com', status: 'Active' });
    const old = tokenIn(emails[0]);
    await ok('PUT', `/employees/${added.id}`, { name: 'Asad Raza', email: 'new@example.com', status: 'Active' });
    assert.deepEqual([emails.length, (await letter(old))._status], [2, 410]);
    assert.equal((await sign(tokenIn(emails[1]))).accessEmailSent, false);
    assert.deepEqual([emails[2].to.address, /has signed/.test(emails[2].subject)], ['shop@example.com', true]);
    const made = await ok('POST', '/users', { employeeId: added.id, role: 'Sales' });
    assert.deepEqual([made.emailSent, made.waitsForAgreement], [true, undefined]);
    assert.match(emails[3].subject, /given access/);
    failEmail = new Error('down');
    assert.equal((await ok('POST', '/employees', { name: 'Bilal', email: 'b@example.com' })).agreement.emailSent, false);
  },
  async 'an old login without an employee is stopped until it is connected'() {
    mailOn();
    onlyEmployees = true;
    tables.employees = [{ id: 'e1', name: 'Sales', email: 's@example.com', status: 'Active' }];
    row('users', 'sales').password = 'old-pass';
    const login = (username) => call('POST', '/auth/login', { username, password: 'old-pass' }, '');
    assert.match((await login('sales')).message, /stopped/);
    await refused(401, 'GET', '/auth/me', {}, 'sales');
    assert.equal((await ok('GET', '/auth/me')).id, 'boss');
    await refused(400, 'PUT', '/users/sales', { permissions: ['orders', 'payments', 'pos'] });
    await ok('PUT', '/users/sales', { permissions: ['orders'] });
    const linked = await ok('PUT', '/users/sales', { employeeId: 'e1', permissions: ['orders', 'pos'] });
    assert.deepEqual([linked.email, linked.status, emails.length], ['s@example.com', 'Active', 0]);
    assert.equal((await login('sales')).user.id, 'sales');
    assert.equal((await login('s@example.com')).user.id, 'sales');
    assert.equal((await ok('GET', '/auth/me', {}, 'sales')).id, 'sales');
    row('employees', 'e1').email = '';
    assert.match((await login('sales')).message, /stopped/);
    row('employees', 'e1').email = 's@example.com';
    await ok('PUT', '/users/sales', { status: 'Inactive' });
    assert.equal((await login('sales'))._status, 401);
    await refused(409, 'PUT', '/users/boss', { status: 'Inactive' });
  },
  async 'an admin deactivates and activates an employee, and their login follows'() {
    mailOn();
    onlyEmployees = true;
    tables.employees = [{ id: 'e1', name: 'Sales', email: 's@example.com', phone: '0300', status: 'Active' }, { id: 'e2', name: 'New', email: 'n@example.com', status: 'Active' }];
    Object.assign(row('users', 'sales'), { password: 'old-pass', employee_id: 'e1', email: 's@example.com', permissions: ['orders', 'hr'] });
    const login = () => call('POST', '/auth/login', { username: 'sales', password: 'old-pass' }, '');
    const active = (value, who) => ['PUT', '/employees/e1/active', { active: value }, who];

    await refused(403, ...active(false, 'sales'));
    await refused(403, 'PUT', '/employees/e1', { name: 'Sales', email: 's@example.com', status: 'Inactive' }, 'sales');
    assert.equal((await ok(...active(false))).status, 'Inactive');
    assert.deepEqual([row('employees', 'e1').phone, row('users', 'sales').status || 'Active'], ['0300', 'Active']);
    assert.match((await login()).message, /stopped/);
    await refused(401, 'GET', '/auth/me', {}, 'sales');
    await ok(...active(true));
    assert.deepEqual((await login()).user.permissions, ['orders', 'hr']);

    // A user the admin turned off stays off when the employee is activated.
    await ok('PUT', '/users/sales', { status: 'Inactive' });
    await ok(...active(false));
    await ok(...active(true));
    assert.equal((await login())._status, 401);

    // A request nobody accepted never becomes an active user, also not when an admin turns it on.
    const made = await ok('POST', '/users', { employeeId: 'e2', role: 'Sales', permissions: ['orders'] });
    await ok('PUT', `/users/${made.id}`, { status: 'Inactive' });
    assert.equal((await ok('PUT', `/users/${made.id}`, { status: 'Active' })).status, 'Invited');

    row('users', 'boss').employee_id = 'e2';
    tables.users = tables.users.filter((user) => user.id !== made.id);
    await refused(409, 'PUT', '/employees/e2/active', { active: false });
  },
  async 'staff who forgot the password get a link by email, and nobody learns who has a login'() {
    const forgot = (email) => call('POST', '/public/forgot-password', { email }, '');
    const sent = () => new Promise((resolve) => { setTimeout(resolve, 20); });
    tables.employees = [
      { id: 'e1', name: 'Sales', email: 's@example.com', status: 'Active' },
      { id: 'e2', name: 'Gone', email: 'gone@example.com', status: 'Inactive' },
      { id: 'e3', name: 'New', email: 'n@example.com', status: 'Active' },
    ];
    Object.assign(row('users', 'sales'), { password: 'old-pass', employee_id: 'e1', email: 'before@example.com' });
    row('users', 'boss').email = 'boss@example.com';
    tables.users.push({ id: 'gone', username: 'gone', email: 'gone@example.com', role: 'Sales', status: 'Active', password: 'x', employee_id: 'e2' });
    tables.users.push({ id: 'new', username: 'n@example.com', email: 'n@example.com', role: 'Sales', status: 'Invited', password: '', employee_id: 'e3' });
    assert.equal((await forgot('s@example.com'))._status, 409);
    mailOn();
    assert.equal((await forgot(' '))._status, 400);

    const same = { _status: 200, success: true };
    for (const email of ['nobody@example.com', 'boss@example.com', 'gone@example.com', 'n@example.com']) assert.deepEqual(await forgot(email), same);
    await sent();
    assert.equal(emails.length, 0);

    assert.deepEqual(await forgot('S@Example.com'), same);
    await sent();
    assert.deepEqual(await forgot('s@example.com'), same);
    await sent();
    assert.deepEqual(emails.map((mail) => mail.to.address), ['s@example.com']);
    assert.match(emails[0].text, /60 minutes/);
    const token = emails[0].text.match(/\/invite#(\S+)/)[1];
    await ok('POST', '/public/staff-link/accept', { token, password: 'new-pass' });
    assert.equal((await call('POST', '/public/staff-link/accept', { token, password: 'again-1' }, ''))._status, 410);
    assert.equal((await call('POST', '/auth/login', { username: 'sales', password: 'old-pass' }, ''))._status, 401);
    assert.equal((await call('POST', '/auth/login', { username: 'sales', password: 'new-pass' }, '')).user.id, 'sales');
  },
  async 'a new order offers only the Designing department'() {
    tables.employees = [
      { id: 'e1', name: 'Asad', role: 'Staff', department: 'Design', status: 'Active' },
      { id: 'e2', name: 'Bilal', role: 'Designer', department: 'General', status: 'Active' },
      { id: 'e3', name: 'Old', role: 'Designer', department: 'Design', status: 'Inactive' },
    ];
    assert.deepEqual((await ok('GET', '/designers')).map((d) => d.id), ['e1']);
    assert.deepEqual((await ok('GET', '/lab/people')).filter((p) => p.designer).map((p) => p.id), ['e1']);
    const body = { ...customer, products: lines(100), totalAmount: 100, status: 'Printing', docType: 'Order' };
    const order = await ok('POST', '/orders', { ...body, assignees: ['e1', 'e2'] });
    assert.equal(row('orders', order.id).assigned_designer, 'Asad');
  },
  async 'the first password opens only an empty system'() {
    const login = (password) => call('POST', '/auth/login', { username: 'admin', password }, '');
    assert.equal((await login('admin123'))._status, 401);
    tables.users.push({ id: 'user_admin', username: 'admin', role: 'Super Admin', status: 'Active', password: 'own-pass' });
    assert.equal((await login('admin123'))._status, 401);
    assert.equal((await login('own-pass')).user.id, 'user_admin');
    process.env.DEFAULT_ADMIN_PASSWORD = 'way-back-in';
    try {
      assert.equal((await login('way-back-in')).user.id, 'user_admin');
    } finally {
      delete process.env.DEFAULT_ADMIN_PASSWORD;
    }
    tables.users = [];
    assert.equal((await login('admin123')).user.id, 'user_admin');
  },
  async 'website forms cannot take over or rewrite a saved customer'() {
    await newOrder(5000);
    const saved = structuredClone(row('customers', 'c1'));
    const join = { name: 'Someone', phone: '+92 300 0000001', email: 'x@example.com', password: 'secret1' };
    const visitor = await ok('POST', '/public/customer/register', { ...join, address: 'Typed street' }, '');
    assert.equal(visitor.orderOnly, true);
    assert.deepEqual(visitor.customer, { name: 'Someone', phone: '+92 300 0000001', email: 'x@example.com', address: 'Typed street' });
    await refused(401, 'POST', '/public/customer/me', { token: visitor.token }, '');
    await refused(401, 'GET', '/orders', {}, '', visitor.token);
    await refused(401, 'POST', '/public/customer/login', { phone: '03000000001', password: 'secret1' }, '');
    await ok('POST', '/public/lead', { name: 'Someone', phone: '03000000001', details: 'Need cards' }, '');
    const now = row('customers', 'c1');
    assert.deepEqual([now.name, now.notes, now.portal_password], [saved.name, saved.notes, saved.portal_password]);
    assert.equal(tables.crm_notes.length, 1);
    await refused(403, 'POST', '/customers/c1/portal-password', { password: 'given-by-shop' }, 'sales');
    await ok('POST', '/customers/c1/portal-password', { password: 'given-by-shop' });
    const inside = await ok('POST', '/public/customer/login', { phone: '0300-0000001', password: 'given-by-shop' }, '');
    assert.equal(inside.customer.id, 'c1');
    const fresh = await ok('POST', '/public/customer/register', { ...join, phone: '03110000000' }, '');
    assert.equal((await ok('POST', '/public/customer/me', { token: fresh.token }, '')).orders.length, 0);
    // The same phone with another email may order, but does not get into that account.
    const other = await ok('POST', '/public/customer/register', { ...join, phone: '03110000000', email: 'y@example.com' }, '');
    assert.equal(other.orderOnly, true);
    await refused(401, 'POST', '/public/customer/me', { token: other.token }, '');
  },
  async 'an old customer orders on the website without a login'() {
    await newOrder(5000);
    Object.assign(row('customers', 'c1'), { email: 'real@example.com', address: 'Saved street', portal_password: 'own-pass' });
    tables.products.push({ id: 'web1', name: 'Web Card', rate: 100, status: 'Active' });
    const saved = structuredClone(row('customers', 'c1'));
    const people = tables.customers.length;
    const join = { name: 'Typed Name', phone: '0300 0000001', email: 'typed@example.com', password: 'secret1', address: 'Typed street' };
    const { token } = await ok('POST', '/public/customer/register', join, '');
    const basket = { token, items: [{ productId: 'web1', quantity: 3 }], acceptPolicy: true, notes: 'Matt' };
    const { order } = await ok('POST', '/public/orders', basket, '');
    assert.ok(order.orderId && order.trackingNumber);
    assert.doesNotMatch(JSON.stringify(order), /real@example|Saved street|c1"/);
    const inErp = tables.orders.find((item) => item.order_id === order.orderId);
    assert.deepEqual([inErp.customer_id, inErp.customer_name, inErp.customer_email, inErp.delivery_address, inErp.total_amount, inErp.status],
      ['c1', 'Typed Name', 'typed@example.com', 'Typed street', 300, 'Pending']);
    assert.match(inErp.remarks, /without login.*Matt/);
    assert.deepEqual(row('customers', 'c1'), saved);
    assert.equal(tables.customers.length, people);
    // Someone who has a login still signs in with it.
    await refused(400, 'POST', '/public/customer/register', { ...join, email: 'real@example.com' }, '');
    row('customers', 'c1').blocked = true;
    row('customers', 'c1').block_reason = 'Secret reason';
    assert.doesNotMatch((await refused(403, 'POST', '/public/orders', basket, '')).message, /Secret/);
  },
  async 'the stamp and signature are only for staff and for the holder of a document link'() {
    tables.settings = [
      { key: 'company', value: { name: 'AMZ', stamp: 'OLD-STAMP', signature: 'OLD-SIGN' } },
      { key: 'companyLogo', value: 'LOGO' }, { key: 'companyStamp', value: 'STAMP' }, { key: 'companySignature', value: 'SIGN' },
    ];
    clearCache();
    const open = await ok('GET', '/public/branding', {}, '');
    assert.deepEqual([open.company.name, open.companyLogo], ['AMZ', 'LOGO']);
    assert.doesNotMatch(JSON.stringify(open), /STAMP|SIGN/);
    await refused(401, 'GET', '/branding', {}, '');
    const inside = await ok('GET', '/branding', {}, 'sales');
    assert.deepEqual([inside.companyLogo, inside.companyStamp, inside.companySignature], ['LOGO', 'STAMP', 'SIGN']);
    tables.invoices.push({ id: 'inv-s', invoice_no: 'INV-S', share_token: 'private-code' });
    const bill = await ok('GET', '/public/invoice/private-code', {}, '');
    assert.deepEqual([bill.companyStamp, bill.companySignature], ['STAMP', 'SIGN']);
    assert.doesNotMatch(JSON.stringify(await refused(404, 'GET', '/public/invoice/INV-S', {}, '')), /STAMP|SIGN/);
    tables.settings.push({ key: 'invoice', value: { showStamp: false } });
    clearCache();
    assert.equal((await ok('GET', '/public/invoice/private-code', {}, '')).companyStamp, '');
    clearCache();
  },
  async 'wrong staff passwords are limited without locking the real person out'() {
    row('users', 'boss').password = 'right-pass';
    row('users', 'boss').email = 'boss@example.com';
    const login = (password, username = 'boss') => call('POST', '/auth/login', { username, password }, '');
    address = '203.0.113.5';
    assert.equal((await login('right-pass')).success, true);
    // All at once, and under any of the account's names.
    const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => login(`wrong-${i}`, i % 2 ? 'boss' : 'boss@example.com')));
    assert.deepEqual([401, 429].map((code) => tries.filter((answer) => answer._status === code).length), [8, 4]);
    assert.match((await login('right-pass')).message, /Try again in 15 minutes/);
    assert.equal((await call('POST', '/auth/login', { username: 'sales', password: 'x' }, ''))._status, 401);
    address = '203.0.113.6';
    assert.equal((await login('right-pass')).success, true);
    // Guessing from many addresses stops, and the person's own address still gets in.
    for (let i = 0; i < 120; i += 1) { address = `198.51.100.${i}`; await login('wrong'); }
    assert.equal((await login('right-pass'))._status, 429);
    address = '203.0.113.6';
    assert.equal((await login('right-pass')).success, true);
    // A name that does not exist gets the same answers.
    address = '203.0.113.7';
    for (let i = 0; i < 8; i += 1) assert.equal((await login('wrong', 'nobody'))._status, 401);
    assert.equal((await login('wrong', 'nobody'))._status, 429);
    const later = Date.now() + 16 * 60 * 1000;
    assert.equal(startTry('name:nobody', address, later).minutes, 0);
    assert.equal(addressOf({ headers: { 'x-forwarded-for': '10.0.0.1' } }), '');
    assert.equal(addressOf({ headers: {}, socket: { remoteAddress: '::ffff:127.0.0.1' } }), '');
  },
  async 'every website lead shows in the CRM with its request'() {
    const board = async () => (await ok('GET', '/customers')).filter((c) => c.inCrm);
    assert.equal((await board()).length, 0);
    const request = { name: 'New Person', phone: '03110000000', product: 'Cards', quantity: '1000', neededBy: 'Friday', details: 'Matt' };
    const fresh = await ok('POST', '/public/lead', request, '');
    assert.deepEqual((await board()).map((c) => [c.id, c.name, c.stage]), [[fresh.customerId, 'New Person', 'lead']]);
    const [note] = await ok('GET', `/customers/${fresh.customerId}/notes`);
    for (const text of ['New Person', '03110000000', 'Cards', '1000', 'Friday', 'Matt']) assert.ok(note.note.includes(text), text);

    // A saved customer who was not in the CRM, then one whose earlier query was closed.
    const known = { name: 'Someone', phone: '+92 300 0000001', email: 'x@example.com', address: 'Elsewhere' };
    assert.equal((await ok('POST', '/public/lead', known, '')).customerId, 'c1');
    assert.equal((await board()).length, 2);
    await ok('PUT', '/customers/c1/stage', { stage: 'won' });
    await ok('POST', '/public/lead', { ...known, details: 'Again' }, '');
    const now = row('customers', 'c1');
    assert.deepEqual([now.name, now.phone, now.email, now.address, now.stage], ['Test', '03000000001', undefined, undefined, 'lead']);
    const notes = await ok('GET', '/customers/c1/notes');
    assert.equal(notes.length, 2);
    assert.ok(notes.some((n) => n.note.includes('Again') && n.note.includes('Stage before this request: won')));
    assert.equal(tables.customers.length, 2);
  },
  async 'a new invoice leaves older dues on their own bill'() {
    await ok('POST', '/invoices', { ...customer, items: lines(1000), totalAmount: 1000 });
    await ok('POST', '/invoices', { ...customer, items: lines(500), totalAmount: 500, previousBalance: 1000 });
    assert.deepEqual(await ledger(), [1500, 0]);
    const [first, second] = tables.invoices;
    assert.match(first.invoice_no, /^INV-\d{4}-\d{5}$/);
    assert.notEqual(first.invoice_no, second.invoice_no);
    await refused(409, 'POST', '/invoices', { ...customer, items: lines(5), totalAmount: 5, invoiceNumber: first.invoice_no });
  },
  async 'an old balance on two bills is listed and corrected once'() {
    const old = { customer_id: 'c1', customer_name: 'Test', paid: 0, status: 'Unpaid', payment_history: [], order_ids: [] };
    tables.invoices = [
      { ...old, id: 'i1', invoice_no: 'A', total: 1000, previous_balance: 0, created_at: '2026-01-01' },
      { ...old, id: 'i2', invoice_no: 'B', total: 500, previous_balance: 1000, created_at: '2026-01-02' },
      { ...old, id: 'i3', invoice_no: 'C', total: 200, previous_balance: 2500, created_at: '2026-01-03' },
    ];
    assert.deepEqual(await ledger(), [5200, 0]);
    let list = await ok('GET', '/payments/mismatches');
    assert.deepEqual(list.map((item) => [item.invoiceNumber, item.counted]), [['C', 2500], ['B', 1000]]);
    for (const item of list) await ok('PUT', `/invoices/${item.invoiceId}`, { previousBalance: item.previousBalance - item.counted });
    list = await ok('GET', '/payments/mismatches');
    assert.deepEqual([list.length, await ledger()], [0, [1700, 0]]);
  },
  async 'a payment covers the older balance printed on its invoice'() {
    tables.invoices = [{
      id: 'i1', invoice_no: 'A', customer_id: 'c1', total: 500, previous_balance: 300, paid: 0, status: 'Unpaid', payment_history: [], order_ids: [],
    }];
    await ok('POST', '/customers/c1/payment', { amount: 800 });
    assert.deepEqual([bill(), credit(), await ledger()], [[500, 800, 'Paid'], 0, [0, 0]]);
  },
  async 'a customer payment naming an order goes to that order'() {
    await newOrder(700);
    const order = await newOrder(1000);
    const saved = await ok('POST', '/customers/c1/payment', { amount: 400, linkedOrderId: order.orderId });
    assert.equal(saved.allocations[0].allocated, 400);
    assert.deepEqual([money(order), credit(), await ledger()], [[1000, 400, 600], 0, [1300, 0]]);
  },
  async 'using saved credit does not count as new money in the statement'() {
    await ok('POST', '/customers/c1/payment', { amount: 1000 });
    await ok('POST', '/invoices', { ...customer, items: lines(1500), totalAmount: 1500, applyCredit: 1000 });
    const { statement, outstanding } = await ok('GET', '/customers/c1/ledger');
    assert.equal(outstanding, 500);
    assert.equal(statement.at(-1).balance, 500);
  },
  async 'totals stay right after 1000 rows'() {
    for (let i = 0; i < 1205; i += 1) {
      tables.orders.push({ id: `o${i}`, order_id: `ORD-${i}`, customer_id: 'c1', total_amount: 10, advance_payment: 0, balance_amount: 10, status: 'Printing', doc_type: 'Order', date: '2026-01-01' });
    }
    assert.deepEqual(await ledger(), [12050, 0]);
    assert.equal((await ok('GET', '/orders')).length, 1205);
    assert.equal((await ok('GET', '/reports')).summary.receivables, 12050);
  },
  async 'a billed order or an active customer cannot be deleted'() {
    const order = await newOrder(900);
    await ok('POST', `/orders/${order.id}/invoice`);
    await refused(409, 'DELETE', `/orders/${order.id}`);
    await refused(409, 'DELETE', '/customers/c1');
  },
  async 'a guessed invoice number shows no customer'() {
    await ok('POST', '/invoices', { ...customer, items: lines(1000), totalAmount: 1000 });
    const { invoice_no: no, share_token: share } = tables.invoices[0];
    const shown = await ok('GET', `/public/verify/${no}`, {}, '');
    assert.deepEqual([shown.verified, shown.customerName, shown.shareToken], [true, undefined, undefined]);
    assert.equal((await ok('GET', `/public/verify/${share}`, {}, '')).customerName, 'Test');
  },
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
  async 'a cancelled order that is opened again is owed again'() {
    const order = await newOrder(1000, 300);
    await setStage(order, 'Cancelled');
    assert.deepEqual([money(order), await ledger()], [[1000, 0, 0], [0, 300]]);
    await setStage(order, 'Printing');
    assert.deepEqual([money(order), await ledger()], [[1000, 300, 700], [700, 0]]);
    await setStage(order, 'Cancelled');
    await ok('PUT', `/orders/${order.id}`, { status: 'Printing' });
    assert.deepEqual(money(order), [1000, 300, 700]);
  },
  async 'money left on a shared invoice is not counted twice when the order is opened again'() {
    const one = await newOrder(1000);
    await ok('POST', `/orders/${one.id}/invoice`);
    const two = await newOrder(500);
    await ok('POST', `/invoices/${tables.invoices[0].id}/add-order`, { orderId: two.orderId });
    await ok('POST', `/orders/${two.id}/payment`, { amount: 200 });
    await setStage(two, 'Cancelled');
    assert.equal(tables.invoices[0].paid, 200);
    await setStage(two, 'Printing');
    assert.deepEqual(money(two), [500, 0, 500]);
  },
  async 'what was paid on a cancelled order becomes customer credit, once'() {
    const order = await newOrder(1000, 300);
    const answer = await setStage(order, 'Cancelled');
    assert.match(answer.invoiceSync.message, /Rs 300 that the customer paid is now in their credit/);
    await setStage(order, 'Cancelled');
    await ok('PUT', `/orders/${order.id}`, { status: 'Cancelled', remarks: 'closed' });
    assert.deepEqual([money(order), await ledger(), receipts()], [[1000, 0, 0], [0, 300], [300]]);
    await ok('POST', '/customers/c1/refund', { amount: 300 });
    assert.deepEqual(await ledger(), [0, 0]);
    await setStage(order, 'Printing');
    assert.deepEqual([money(order), await ledger()], [[1000, 0, 1000], [1000, 0]], 'the money was given back');
  },
  async 'cancelling an order with its invoice moves the whole payment, also from the form'() {
    const order = await newOrder(1000, 200);
    await ok('POST', `/orders/${order.id}/invoice`);
    await ok('POST', `/invoices/${tables.invoices[0].id}/payment`, { amount: 500 });
    await ok('PUT', `/orders/${order.id}`, { status: 'Cancelled' });
    assert.deepEqual([bill(), money(order), await ledger()], [[1000, 0, 'Cancelled'], [1000, 0, 0], [0, 700]]);
    await ok('PUT', `/orders/${order.id}`, { status: 'Printing' });
    assert.deepEqual([money(order), await ledger()], [[1000, 700, 300], [300, 0]]);
    await ok('POST', `/payments/${active(500).id}/cancel`, { reason: 'typed twice' });
    assert.deepEqual([money(order), await ledger()], [[1000, 200, 800], [800, 0]]);
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.deepEqual([bill(1), receipts().length], [[1000, 200, 'Partial'], 2], 'no payment is made up');
  },
  async 'a wrong payment can still be cancelled after its order was cancelled'() {
    const order = await newOrder(1000, 300);
    await setStage(order, 'Cancelled');
    await ok('POST', `/payments/${active(300).id}/cancel`, { reason: 'never received' });
    assert.deepEqual([money(order), await ledger()], [[1000, 0, 0], [0, 0]]);
    const two = await newOrder(1000);
    await ok('POST', `/orders/${two.id}/invoice`);
    await ok('POST', `/orders/${two.id}/payment`, { amount: 250 });
    await setStage(two, 'Cancelled');
    await ok('POST', `/payments/${active(250).id}/cancel`, { reason: 'never received' });
    assert.deepEqual([bill(), await ledger()], [[1000, 0, 'Cancelled'], [0, 0]]);
  },
  async 'an order cancelled on a shared invoice gives credit only above the smaller bill'() {
    const one = await newOrder(1000);
    await ok('POST', `/orders/${one.id}/invoice`);
    const two = await newOrder(500);
    await ok('POST', `/invoices/${tables.invoices[0].id}/add-order`, { orderId: two.orderId });
    await ok('POST', `/invoices/${tables.invoices[0].id}/payment`, { amount: 1200 });
    const answer = await setStage(one, 'Cancelled');
    assert.deepEqual([bill(), money(one), money(two), await ledger()], [[500, 500, 'Paid'], [1000, 0, 0], [500, 500, 0], [0, 700]]);
    assert.match(answer.invoiceSync.message, /Rs 700/);
  },
  async 'a cancelled counter sale: a named customer gets credit, a walk-in sale only a reminder'() {
    const { order: sale } = await mugOrder(5, { docType: 'POS', status: 'Delivered', advancePayment: 500 });
    await setStage(sale, 'Cancelled');
    assert.deepEqual([money(sale), credit()], [[500, 0, 0], 500]);
    await setStage(sale, 'Delivered');
    assert.deepEqual([money(sale), credit()], [[500, 500, 0], 0]);
    const walkIn = await ok('POST', '/orders', { docType: 'POS', status: 'Delivered', products: mugs(1), totalAmount: 100, advancePayment: 100 });
    assert.match((await setStage(walkIn, 'Cancelled')).invoiceSync.message, /add it as Money Out/);
    assert.equal(credit(), 0);
    tables.payments = [];
    await setStage(sale, 'Cancelled');
    assert.equal(credit(), 0, 'its payment entry was deleted, so there is no money');
  },
  async 'an order cancelled before this rule gives no credit when it is opened again'() {
    const order = await newOrder(1000, 300);
    Object.assign(row('orders', order.id), { status: 'Cancelled', balance_amount: 0 });
    row('customers', 'c1').credit_balance = 50;
    await setStage(order, 'Printing');
    assert.deepEqual([money(order), credit()], [[1000, 300, 700], 50]);
  },
  async 'an invoice without an order takes its items out of stock and gives them back'() {
    const { order, stock } = await mugOrder(5);
    const make = (items, extra = {}) => ({ ...customer, items, subtotal: 300, totalAmount: 300, ...extra });
    const { id } = await ok('POST', '/invoices', make(mugs(3), { paidAmount: 100 }));
    assert.equal(stock(), 47);
    await ok('PUT', `/invoices/${id}`, { items: mugs(4), subtotal: 400, totalAmount: 400 });
    assert.equal(stock(), 46);
    await ok('PUT', `/invoices/${id}`, { notes: 'thanks' });
    await refused(400, 'PUT', `/invoices/${id}`, { items: mugs(400), subtotal: 40000, totalAmount: 40000 });
    await refused(400, 'POST', '/invoices', make(mugs(400)));
    assert.deepEqual([stock(), tables.invoices.length, tables.invoices[0].total], [46, 1, 400]);
    await refused(403, 'POST', `/invoices/${id}/cancel`, {}, 'sales');
    const answer = await ok('POST', `/invoices/${id}/cancel`);
    assert.match(answer.message, /back in stock. Rs 100/);
    assert.deepEqual([stock(), bill(), credit()], [50, [400, 0, 'Cancelled'], 100]);
    await refused(409, 'POST', `/invoices/${id}/cancel`);
    await ok('PUT', `/invoices/${id}`, { items: mugs(1) });
    assert.equal(stock(), 50, 'a cancelled invoice holds nothing');
    // The order's own items leave stock on delivery, not with the invoice.
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.equal(stock(), 50);
    await refused(409, 'POST', `/invoices/${tables.invoices[1].id}/cancel`);
  },
  async 'an extra item on the invoice of an order takes stock and stays when the order is cancelled'() {
    const { order, stock } = await mugOrder(5);
    const orderItems = mugs(5).map((line) => ({ ...line, sourceOrderId: order.orderId }));
    const { id } = await ok('POST', '/invoices', { ...customer, orderIds: [order.orderId], items: [...orderItems, ...mugs(2)], subtotal: 700, totalAmount: 700 });
    assert.equal(stock(), 48);
    await setStage(order, 'Cancelled');
    assert.deepEqual([stock(), bill(), tables.invoices[0].items.length], [48, [200, 0, 'Unpaid'], 1]);
    await ok('POST', `/invoices/${id}/cancel`);
    assert.equal(stock(), 50);
  },
  async 'an invoice made before this rule does not move stock when it is changed'() {
    const { stock } = await mugOrder(1);
    const { id } = await ok('POST', '/invoices', { ...customer, items: mugs(3), subtotal: 300, totalAmount: 300 });
    tables.invoices[0].items = mugs(3);
    Object.assign(row('products', 'mug'), { stock: 50 });
    await ok('PUT', `/invoices/${id}`, { items: mugs(1), subtotal: 100, totalAmount: 100 });
    assert.equal(stock(), 50);
    await ok('POST', `/invoices/${id}/cancel`);
    assert.equal(stock(), 50);
  },
  async 'stock follows a delivered order that is opened, edited, cancelled or deleted'() {
    const { order, stock } = await mugOrder(5);
    await ok('POST', `/orders/${order.id}/invoice`);
    await setStage(order, 'Delivered');
    assert.equal(stock(), 45);
    await setStage(order, 'Printing');
    assert.equal(stock(), 50, 'back in the shop');
    await setStage(order, 'Delivered');
    assert.equal(stock(), 45, 'cut once, not twice');
    await ok('PUT', `/orders/${order.id}`, { products: mugs(2), totalAmount: 200 });
    assert.deepEqual([stock(), money(order), bill()], [48, [200, 0, 200], [200, 0, 'Unpaid']]);
    await refused(400, 'PUT', `/orders/${order.id}`, { products: mugs(80), totalAmount: 8000 });
    assert.deepEqual([stock(), money(order)[0]], [48, 200]);
    await ok('PUT', `/orders/${order.id}`, { status: 'Printing' });
    assert.equal(stock(), 50);
    await ok('PUT', `/orders/${order.id}`, { status: 'Delivered' });
    assert.equal(stock(), 48);
    await setStage(order, 'Cancelled');
    assert.equal(stock(), 50);
    await ok('DELETE', `/orders/${order.id}`);
    assert.equal(stock(), 50);
  },
  async 'a counter sale edited on the order form stays a counter sale'() {
    const { order: sale, stock } = await mugOrder(5, { docType: 'POS', status: 'Delivered', advancePayment: 500 });
    assert.equal(stock(), 45);
    await ok('PUT', `/orders/${sale.id}`, { docType: 'Order', status: 'Delivered', products: mugs(3), totalAmount: 300 });
    assert.deepEqual([row('orders', sale.id).doc_type, stock(), money(sale), tables.customers[0].credit_balance], ['POS', 47, [300, 300, 0], 200]);
    await setStage(sale, 'Cancelled');
    assert.equal(stock(), 50);
    await setStage(sale, 'Delivered');
    assert.deepEqual([stock(), row('orders', sale.id).status, money(sale)], [47, 'Delivered', [300, 300, 0]]);
    const walkIn = await ok('POST', '/orders', { docType: 'POS', status: 'Delivered', products: mugs(1), totalAmount: 100, advancePayment: 100 });
    await refused(409, 'PUT', `/orders/${walkIn.id}`, { products: mugs(2), totalAmount: 200 });
    assert.equal(stock(), 46);
  },
  async 'a refused sale takes nothing from stock'() {
    const { stock } = await mugOrder(1);
    tables.products.push({ id: 'cup', name: 'Cup', rate: 10, status: 'Active', product_type: 'Product', track_inventory: true, stock: 1, variations: [] });
    const answer = await call('POST', '/orders', {
      ...customer, docType: 'POS', products: [...mugs(5), { productId: 'cup', name: 'Cup', quantity: 3, rate: 10 }], totalAmount: 530, advancePayment: 530,
    });
    assert.match(answer.message, /Insufficient stock for Cup/);
    assert.deepEqual([stock(), tables.orders.length], [50, 1]);
  },
  async 'a copied order starts fresh'() {
    const { order } = await mugOrder(2, { date: '2026-01-05', deliveryDate: '2026-01-09', remarks: 'Blue box | Advance applied 50' });
    await setStage(order, 'Designing');
    const copy = row('orders', (await ok('POST', `/orders/${order.id}/duplicate`)).id);
    assert.deepEqual([copy.status, copy.delivery_date, copy.remarks, copy.status_history.length, copy.total_amount, copy.advance_payment, copy.balance_amount],
      ['Order Received', '', 'Blue box', 1, 200, 0, 200]);
    assert.notEqual(copy.date, '2026-01-05');
    assert.notEqual(copy.order_id, order.orderId);
    const { order: sale, stock } = await mugOrder(2, { docType: 'POS', status: 'Delivered', advancePayment: 200, remarks: 'POS Sale' });
    const before = stock();
    const again = row('orders', (await ok('POST', `/orders/${sale.id}/duplicate`)).id);
    assert.deepEqual([again.doc_type, again.status, again.remarks, stock()], ['Order', 'Order Received', '', before]);
  },
  async 'a note or date taken off an order is gone, and an unsent one stays'() {
    const order = await newOrder(100, 0, { remarks: 'Old note', deliveryDate: '2026-12-30', assignedDesigner: 'Ali' });
    await ok('PUT', `/orders/${order.id}`, { status: 'Printing' });
    assert.deepEqual([row('orders', order.id).remarks, row('orders', order.id).assigned_designer], ['Old note', 'Ali']);
    await ok('PUT', `/orders/${order.id}`, { remarks: '', deliveryDate: '', assignedDesigner: '' });
    const saved = row('orders', order.id);
    assert.deepEqual([saved.remarks, saved.delivery_date, saved.assigned_designer, saved.customer_name], ['', '', 'Ali', 'Test']);
  },
  async 'items changed on an invoice change the order too'() {
    const { order, stock } = await mugOrder(5);
    await ok('POST', `/orders/${order.id}/invoice`);
    await ok('POST', `/orders/${order.id}/payment`, { amount: 450 });
    await setStage(order, 'Delivered');
    const saveInvoice = async (change, extra = []) => {
      const full = await ok('GET', `/invoices/${tables.invoices[0].id}`);
      const items = [...full.items.map((item) => ({ ...item, ...change })), ...extra];
      const total = items.reduce((sum, item) => sum + item.quantity * item.rate, 0);
      return call('PUT', `/invoices/${full.id}`, { items, subtotal: total, totalAmount: total, orderIds: full.orderIds });
    };
    await saveInvoice({ rate: 80 });
    assert.deepEqual([money(order), bill(), row('orders', order.id).products[0].rate, tables.customers[0].credit_balance],
      [[400, 400, 0], [400, 400, 'Paid'], 80, 50]);
    await saveInvoice({ quantity: 6, rate: 100 });
    assert.deepEqual([money(order), bill(), stock(), tables.customers[0].credit_balance], [[600, 450, 150], [600, 450, 'Partial'], 44, 0]);
    await saveInvoice({}, [{ name: 'Delivery', quantity: 1, rate: 50 }]);
    assert.deepEqual([money(order)[0], bill()[0]], [600, 650], 'a line of the invoice alone stays off the order');
    assert.match((await saveInvoice({ sourceOrderId: '' }))?.message, /Take the order off the invoice/);
    assert.equal(bill()[0], 650);
  },
  async 'a print job is changed on its order, not on the invoice'() {
    paperShop();
    const order = await bookJob();
    await ok('POST', `/orders/${order.id}/invoice`);
    const full = await ok('GET', `/invoices/${tables.invoices[0].id}`);
    const items = full.items.map((item) => ({ ...item, rate: item.rate / 2 }));
    assert.match((await refused(409, 'PUT', `/invoices/${full.id}`, { items, subtotal: 1000, totalAmount: 1000 })).message, /print job/);
    assert.equal(bill()[0], full.totalAmount);
    await ok('PUT', `/invoices/${full.id}`, { items: full.items, notes: 'Thanks', subtotal: full.subtotal, totalAmount: full.totalAmount });
    assert.ok(row('orders', order.id).products[0].costing);
  },
  async 'the quotation pages touch quotations only'() {
    const order = await newOrder(100);
    await refused(404, 'PUT', `/quotations/${order.id}`, { remarks: 'x' });
    await refused(404, 'DELETE', `/quotations/${order.id}`);
    assert.equal(row('orders', order.id).doc_type, 'Order');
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
  async 'a customer payment without an order number still lowers what is owed'() {
    const billed = await newOrder(300);
    await ok('POST', `/orders/${billed.id}/invoice`);
    const open = await newOrder(500);
    const saved = await ok('POST', '/payments', { type: 'inflow', category: 'Invoice Payment', customerId: 'c1', party: 'Test', reference: 'TXN-1', amount: 400 });
    assert.deepEqual([saved.amount, saved.extra, money(billed), money(open), await ledger()], [400, 100, [300, 300, 0], [500, 0, 500], [400, 100]]);
    assert.deepEqual(receipts(), [300, 100]);
    await ok('POST', '/payments', { type: 'inflow', category: 'Other Income', customerId: 'c1', party: 'Test', amount: 50 });
    assert.deepEqual(await ledger(), [400, 100]);
    await refused(400, 'POST', '/payments', { type: 'inflow', category: 'Other Income', amount: -5 });
  },
  async 'a Money Out entry and its expense change together'() {
    const out = { type: 'outflow', category: 'Expense Payment', party: 'Shop', reference: 'R1', date: '2026-12-02', amount: 70 };
    const paid = await ok('POST', '/payments', { ...out, recordExpense: true });
    const expense = () => tables.expenses.map((e) => [e.amount, e.category, e.approved]);
    assert.deepEqual(expense(), [[70, 'Expense Payment', true]]);
    await refused(409, 'PUT', `/expenses/${tables.expenses[0].id}`, { amount: 1 });
    await ok('PUT', `/payments/${paid.id}`, { ...out, amount: 90 });
    assert.deepEqual(expense(), [[90, 'Expense Payment', true]]);
    await ok('DELETE', `/payments/${paid.id}`);
    assert.deepEqual([expense(), tables.payments.length], [[], 0]);
    // Entries from before kept no link and are found by their text.
    const old = await ok('POST', '/payments', out);
    await ok('POST', '/expenses', { date: out.date, category: out.category, amount: 70, description: 'Payment Out · Shop · Ref R1' });
    await ok('POST', '/expenses', { date: out.date, category: 'Office', amount: 70, description: 'Paper' });
    await ok('DELETE', `/payments/${old.id}`);
    assert.deepEqual(tables.expenses.map((e) => e.description), ['Paper']);
    await ok('POST', '/payments', { ...out, category: 'Owner Withdrawal', recordExpense: true });
    assert.equal(tables.expenses.length, 1);
  },
  async 'an approved expense is changed by an administrator only'() {
    tables.users[1].permissions.push('expenses', 'accounts');
    const waiting = await ok('POST', '/expenses', { amount: 30, category: 'Office' }, 'sales');
    assert.equal(waiting.status, 'Pending');
    await ok('PUT', `/expenses/${waiting.id}`, { amount: 40, category: 'Office' }, 'sales');
    await ok('POST', `/expenses/${waiting.id}/approve`, { approved: true });
    await refused(403, 'PUT', `/expenses/${waiting.id}`, { amount: 400, category: 'Office' }, 'sales');
    await refused(403, 'DELETE', `/expenses/${waiting.id}`, {}, 'sales');
    await refused(400, 'POST', '/expenses', { amount: 0, category: 'Office' });
    assert.equal(tables.expenses[0].amount, 40);
  },
  async 'a failed receipt leaves the invoice as it was'() {
    const order = await newOrder(1000);
    await ok('POST', `/orders/${order.id}/invoice`);
    failInsert = 'payments';
    await refused(500, 'POST', `/orders/${order.id}/payment`, { amount: 100 });
    failInsert = null;
    assert.deepEqual([bill(), money(order)], [[1000, 0, 'Unpaid'], [1000, 0, 1000]]);
  },
  async 'a new stage emails the customer once, only for the chosen stages'() {
    mailOn();
    const order = await emailOrder();
    assert.deepEqual(order.emailNotice, { to: EMAIL, stage: 'Order Received' });
    await settle();
    assert.deepEqual([emails[0].to.address, emails[0].from.address], [EMAIL, 'shop@example.com']);
    assert.deepEqual(subjects(), ['We have received your order']);
    assert.equal((await setStage(order, 'Designing')).emailNotice, null);
    await settle();
    await setStage(order, 'Proof Approval');
    await settle();
    await ok('PUT', `/orders/${order.id}`, { status: 'Printing', advancePayment: 0 });
    await settle();
    await ok('PUT', `/orders/${order.id}`, { status: 'Ready for Delivery', advancePayment: 0 });
    await settle();
    await ok('PUT', `/orders/${order.id}`, { status: 'Ready for Delivery', advancePayment: 0, remarks: 'call first' });
    await settle();
    assert.deepEqual(subjects(), ['Your design is ready for approval', 'Your order is ready']);
    await ok('POST', `/orders/${order.id}/invoice`);
    await ok('POST', `/orders/${order.id}/deliver`);
    await settle();
    assert.deepEqual(subjects(), ['Your order has been delivered']);
    const { recent, from } = await ok('GET', '/notifications/email-status');
    assert.deepEqual([recent[0].stage, recent[0].ok, from], ['Delivered', true, 'shop@example.com']);
  },
  async 'a mistake put back at once, or a move back, emails nobody'() {
    mailOn();
    const order = await emailOrder({ status: 'Designing' });
    await settle();
    await setStage(order, 'Ready for Delivery');
    await setStage(order, 'Designing');
    await settle();
    await setStage(order, 'Order Received');
    await settle();
    assert.deepEqual(subjects(), []);
    await setStage(order, 'Ready for Delivery');
    await settle();
    subjects();
    await setStage(order, 'Printing');
    await setStage(order, 'Ready for Delivery');
    await settle();
    await setStage(order, 'Cancelled');
    await settle();
    assert.deepEqual(subjects(), []);
  },
  async 'a quick move on keeps the email of the stage before it'() {
    mailOn();
    const order = await emailOrder();
    await setStage(order, 'Designing');
    await settle();
    assert.deepEqual(subjects(), ['We have received your order']);
    await setStage(order, 'Proof Approval');
    await setStage(order, 'Cancelled');
    await settle();
    assert.deepEqual(subjects(), []);
  },
  async 'no email without an address, for POS sales, quotations, opted-out customers or when off'() {
    await emailOrder();
    mailOn();
    await emailOrder({ customerEmail: 'not an email' });
    await emailOrder({ customerEmail: 'a@example.com,b@example.com' });
    await ok('POST', '/orders', { ...customer, customerEmail: EMAIL, products: lines(10), totalAmount: 10, advancePayment: 10, status: 'Delivered', docType: 'POS' });
    await ok('POST', '/quotations', { ...customer, customerEmail: EMAIL, products: lines(10), totalAmount: 10 });
    row('customers', 'c1').notify_email = false;
    await emailOrder();
    row('customers', 'c1').notify_email = true;
    await ok('PUT', '/settings', { notifications: { emailStages: ['Delivered'] } });
    await emailOrder();
    await ok('PUT', '/settings', { notifications: { emailOrderStatus: false } });
    await emailOrder();
    await settle();
    assert.deepEqual(subjects(), []);
  },
  async 'a website order is emailed when it is confirmed'() {
    mailOn();
    const order = await emailOrder({ status: 'Pending' });
    await settle();
    await setStage(order, 'Order Received');
    await settle();
    assert.deepEqual(subjects(), ['Your order is confirmed']);
  },
  async 'a failed email is kept and shown, and the order still saves'() {
    mailOn();
    failEmail = Object.assign(new Error('535 bad login'), { code: 'EAUTH' });
    const order = await emailOrder();
    await settle();
    const { recent } = await ok('GET', '/notifications/email-status');
    assert.deepEqual([recent[0].order, recent[0].ok, recent[0].again], [order.orderId, false, true]);
    assert.match(recent[0].error, /Gmail refused the login/);
    assert.equal((await call('POST', '/notifications/test', { channel: 'email' })).message, recent[0].error);
    await refused(403, 'POST', '/notifications/test', { channel: 'email' }, 'sales');
    failEmail = null;
    await ok('POST', '/notifications/test', { channel: 'email', to: EMAIL });
    assert.equal(emails[0].to.address, 'shop@example.com');
  },
  async 'text typed by a customer cannot add markup to an email'() {
    const { composeEmail } = require('../lib/orderEmail');
    const { html } = composeEmail({ id: 'o1', customer_name: '<img src=x onerror=alert(1)>' }, 'Delivered', {});
    assert.ok(!html.includes('<img'));
  },
  async 'a custom job cuts sheets, bills the vendor and hides its costing from the customer'() {
    jobShop();
    const order = await bookJob();
    // 5 books of 20 sheets and 10 spare = 110 of 100 per pack.
    assert.equal(row('products', 'paper').stock, 1.9);
    const saved = row('orders', order.id).products[0];
    assert.equal(saved.costing.materials[0].sheets, 110);
    assert.equal(saved.costing.materials[0].taken, 110);
    const [vendorBill] = tables.purchases;
    assert.deepEqual([vendorBill.vendor_id, vendorBill.total, vendorBill.status, vendorBill.purchase_no], ['v1', 300, 'Received', `SRV-${order.orderId}`]);
    await refused(409, 'PUT', `/purchases/${vendorBill.id}`, { total: 1 });
    await refused(409, 'DELETE', `/purchases/${vendorBill.id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
    // The first job fills in the pack size for the next one.
    assert.deepEqual((await ok('GET', '/job-materials')).paper, { sheetsPerPack: 100, rate: 0, packCost: 800 });
    await ok('POST', `/orders/${order.id}/invoice`);
    assert.equal(tables.invoices[0].items[0].name, 'Customized book printing');
    assert.ok(!JSON.stringify(tables.invoices).match(/costing|vendor|Photo paper/i));
    const { issueCustomerToken } = require('../lib/helpers');
    const portal = await call('POST', '/public/customer/me', { token: issueCustomerToken({ id: 'c1' }) }, '');
    assert.equal(portal.orders[0].products[0].name, 'Customized book printing');
    assert.ok(!JSON.stringify(portal).match(/costing|Photo paper|Binder/));
  },
  async 'editing, cancelling and deleting a custom job keep stock and vendor bill right'() {
    jobShop();
    const order = await bookJob();
    const edit = (change) => call('PUT', `/orders/${order.id}`, { ...customer, products: [job(change)], totalAmount: 2000, docType: 'Order' });
    // A browser cannot claim that sheets were or were not taken.
    await edit({ quantity: 10, taken: 0 });
    assert.equal(row('products', 'paper').stock, 0.9);
    assert.equal(tables.purchases[0].total, 600);
    await edit({ quantity: 10, taken: 9999 });
    assert.equal(row('products', 'paper').stock, 0.9);
    await edit({ quantity: 1, outside: false });
    assert.equal(row('products', 'paper').stock, 2.7);
    assert.equal(tables.purchases.length, 0);
    await edit({ quantity: 5 });
    await setStage(order, 'Cancelled');
    assert.equal(row('products', 'paper').stock, 3);
    assert.equal(tables.purchases[0].status, 'Cancelled');
    await setStage(order, 'Order Received');
    assert.equal(row('products', 'paper').stock, 1.9);
    assert.equal(tables.purchases[0].status, 'Received');
    // Printed paper does not come back, and the binder is still owed.
    await setStage(order, 'Printing');
    await setStage(order, 'Cancelled');
    assert.equal(row('products', 'paper').stock, 1.9);
    assert.equal(tables.purchases[0].status, 'Received');
    await ok('DELETE', `/orders/${order.id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
    // With its order gone, the bill can be handled in Purchases.
    await ok('DELETE', `/purchases/${tables.purchases[0].id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
    const other = await bookJob();
    await ok('DELETE', `/orders/${other.id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
    assert.ok(!tables.purchases.some((p) => p.linked_order_id === other.orderId));
  },
  async 'a paid vendor bill blocks removing the service'() {
    jobShop();
    const order = await bookJob();
    tables.purchases[0].paid_amount = 100;
    await refused(409, 'PUT', `/orders/${order.id}`, { ...customer, products: [job({ outside: false })], totalAmount: 2000, docType: 'Order' });
    await refused(409, 'DELETE', `/orders/${order.id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
    assert.match((await setStage(order, 'Cancelled')).jobNotice, /already paid/);
    assert.equal(tables.purchases[0].status, 'Received');
  },
  async 'a job short on paper is booked, waits for stock, then takes the rest at delivery'() {
    jobShop();
    row('products', 'paper').stock = 0.5;
    const order = await bookJob();
    assert.equal(row('products', 'paper').stock, 0);
    assert.equal(row('orders', order.id).products[0].costing.materials[0].taken, 50);
    await ok('POST', `/orders/${order.id}/invoice`);
    const deliver = () => call('PUT', `/orders/${order.id}`, { ...customer, products: [job()], totalAmount: 2000, status: 'Delivered', docType: 'Order' });
    assert.equal((await deliver())._status, 400);
    await refused(400, 'POST', `/orders/${order.id}/deliver`);
    assert.equal(row('orders', order.id).products[0].costing.materials[0].taken, 50);
    row('products', 'paper').stock = 1;
    assert.equal((await deliver()).status, 'Delivered');
    assert.equal(row('products', 'paper').stock, 0.4);
    assert.equal(row('orders', order.id).products[0].costing.materials[0].taken, 110);
    assert.equal(tables.purchases.length, 1);
    assert.equal(tables.purchases[0].total, 300);
  },
  async 'a job that cannot be saved changes no stock'() {
    jobShop();
    failInsert = 'orders';
    await refused(500, 'POST', '/orders', { ...customer, products: [job()], totalAmount: 2000, docType: 'Order' });
    failInsert = null;
    assert.equal(row('products', 'paper').stock, 3);
    assert.equal(tables.purchases.length, 0);
    await refused(400, 'POST', '/orders', { ...customer, products: [job({ sheetsPerPack: '' })], totalAmount: 2000, docType: 'Order' });
    await refused(400, 'POST', '/orders', { ...customer, products: [job({ vendorId: '' })], totalAmount: 2000, docType: 'Order' });
    assert.equal(row('products', 'paper').stock, 3);
    const order = await bookJob();
    const copy = await ok('POST', `/orders/${order.id}/duplicate`);
    assert.equal(row('products', 'paper').stock, 0.8);
    assert.equal(row('orders', copy.id).products[0].costing.materials[0].taken, 110);
    assert.equal(tables.purchases.length, 2);
  },
  async 'each job of an order is approved on its own, and tracking shows jobs without rates'() {
    jobShop();
    const products = [job(), { ...job({ outside: false }), productId: 'calc_2', name: 'Wedding cards', approval: { by: 'typed in' } }];
    const body = { ...customer, products, totalAmount: 4000, docType: 'Order' };
    const order = await ok('POST', '/orders', { ...body, status: 'Proof Approval' });
    const approved = () => row('orders', order.id).products.map((line) => line.approval?.by || '');
    assert.deepEqual(approved(), ['', '']);
    await ok('PATCH', `/orders/${order.id}/job-approval`, { productId: 'calc_1' });
    assert.deepEqual(approved(), ['Boss', '']);
    await refused(404, 'PATCH', `/orders/${order.id}/job-approval`, { productId: 'calc_9' });
    // Saving the form, which sends no approvals, keeps them.
    await ok('PUT', `/orders/${order.id}`, { ...body, status: 'Proof Approval' });
    assert.deepEqual(approved(), ['Boss', '']);
    const printing = await setStage(order, 'Printing');
    assert.match(printing.jobNotice, /Not approved by the customer yet: Wedding cards$/);
    await ok('PATCH', `/orders/${order.id}/job-approval`, { productId: 'calc_2' });
    await ok('PATCH', `/orders/${order.id}/job-approval`, { productId: 'calc_1', approved: false });
    assert.deepEqual(approved(), ['', 'Boss']);

    const copy = await ok('POST', `/orders/${order.id}/duplicate`);
    assert.ok(row('orders', copy.id).products.every((line) => !line.approval));

    const track = await call('GET', `/public/track/${row('orders', order.id).tracking_number}`, {}, '');
    assert.deepEqual(track.products, [
      { name: 'Customized book printing', quantity: 5, size: 'A4' },
      { name: 'Wedding cards', quantity: 5, size: 'A4' },
    ]);
    assert.doesNotMatch(JSON.stringify(track), /"rate"|costing|Binding|paper|"approval"/i);
    await setStage(order, 'Cancelled');
    await refused(409, 'PATCH', `/orders/${order.id}/job-approval`, { productId: 'calc_1' });
  },
  async 'a print job counts products in their own unit and services by quantity'() {
    jobShop();
    tables.products.push({ id: 'print', name: 'Color print', stock: 0, rate: 25, product_type: 'Product', track_inventory: false, variations: [] });
    const { jobForSave, emptyJob, jobTotals } = await import('../../../frontend/src/utils/jobCosting.js');
    const line = (packs) => jobForSave({
      ...emptyJob(),
      name: 'Photo album',
      quantity: 2,
      costing: {
        version: 2,
        discount: 100,
        materials: [
          { productId: 'paper', name: 'Photo paper 200g', unit: 'own', unitLabel: 'pack', sheetsPerPack: 1, sheetsPerPiece: packs, rate: 1200 },
          { productId: 'print', name: 'Color print', unit: 'own', unitLabel: 'page', stocked: false, sheetsPerPack: 1, sheetsPerPiece: 40, rate: 25 },
        ],
        services: [{ name: 'Binding', basis: 'job', quantity: 3, rate: 100, outside: true, vendorId: 'v1', vendorName: 'Binder', vendorRate: 60 }],
      },
    });
    assert.equal(jobTotals(line(1.5).costing, 1).price, 3000);
    const order = await ok('POST', '/orders', { ...customer, products: [line(1.5)], totalAmount: 3000, status: 'Order Received', docType: 'Order' });
    assert.equal(row('products', 'paper').stock, 1.5);
    assert.equal(tables.purchases[0].total, 180);
    const kept = row('orders', order.id).products[0].costing;
    assert.deepEqual([kept.version, kept.discount, kept.materials[0].taken, kept.materials[1].taken, kept.services[0].quantity], [2, 100, 1.5, 0, 3]);
    assert.equal((await ok('GET', '/job-materials')).paper, undefined);
    await ok('PUT', `/orders/${order.id}`, { ...row('orders', order.id), products: [line(5)], totalAmount: 7200 });
    assert.equal(row('products', 'paper').stock, 0);
    await ok('PATCH', `/orders/${order.id}/status`, { status: 'Cancelled' });
    assert.equal(row('products', 'paper').stock, 3);
  },
  async 'a print job in a quotation uses no stock until the order is made from it, once'() {
    jobShop();
    const sent = job();
    sent.costing.materials[0].taken = 50;
    const quote = await ok('POST', '/quotations', { ...customer, products: [sent], totalAmount: 2000, status: 'Sent' });
    const costing = () => row('orders', quote.id).products[0].costing;
    assert.deepEqual([costing().materials[0].sheets, costing().materials[0].taken, costing().services[1].vendorTotal], [110, 0, 300]);
    await ok('PUT', `/quotations/${quote.id}`, { ...quote, remarks: 'Changed' });
    // Even through the order routes a quotation stays an estimate.
    await ok('PATCH', `/orders/${quote.id}/status`, { status: 'Sent' });
    assert.equal(row('products', 'paper').stock, 3);
    assert.equal(tables.purchases.length, 0);
    assert.equal((await ok('GET', `/quotations/${quote.id}`)).madeOrder, null);

    const make = () => ok('POST', '/orders', { ...customer, products: quote.products, totalAmount: 2000, status: 'Order Received', docType: 'Order', quotationId: quote.id });
    const order = await make();
    assert.equal(row('orders', order.id).products[0].costing.materials[0].taken, 110);
    assert.equal(row('products', 'paper').stock, 1.9);
    assert.equal(tables.purchases[0].total, 300);
    assert.equal(row('orders', quote.id).status, 'Accepted');
    assert.equal(costing().materials[0].taken, 0);

    const again = await make();
    assert.deepEqual([again.id, again.alreadyMade], [order.id, true]);
    assert.equal(row('products', 'paper').stock, 1.9);
    const made = { id: order.id, orderId: order.orderId };
    assert.deepEqual((await ok('GET', `/quotations/${quote.id}`)).madeOrder, made);
    assert.deepEqual((await ok('GET', '/quotations'))[0].madeOrder, made);

    await ok('PATCH', `/orders/${order.id}/status`, { status: 'Cancelled' });
    assert.equal((await ok('GET', '/quotations'))[0].madeOrder, null);
    assert.notEqual((await make()).id, order.id);
    await ok('DELETE', `/quotations/${quote.id}`);
    assert.equal(row('products', 'paper').stock, 1.9);
  },
  async 'saved jobs are kept by name, and the settings page cannot change them'() {
    const saved = { name: 'Brochure', note: 'Brochure, 8 pages', size: 'A5', quantity: 500, materials: [{ productId: 'paper', name: 'Paper', unit: 'own', quantity: 10, rate: 900 }], services: [{ name: 'Design', quantity: 1, rate: 1500, fixed: true }] };
    await refused(400, 'POST', '/job-templates', { ...saved, name: ' ' });
    await refused(400, 'POST', '/job-templates', { ...saved, materials: [], services: [] });
    const [first] = await ok('POST', '/job-templates', saved, 'sales');
    assert.deepEqual([first.materials[0].quantity, first.materials[0].fixed, first.services[0].fixed, first.by], [10, false, true, 'Sales']);
    await refused(409, 'POST', '/job-templates', { ...saved, name: 'brochure' });
    const replaced = await ok('POST', '/job-templates', { ...saved, quantity: 1000, replace: true });
    assert.deepEqual([replaced.length, replaced[0].id, replaced[0].quantity], [1, first.id, 1000]);
    assert.equal((await ok('GET', '/settings')).job_templates, undefined);
    await ok('PUT', '/settings', { job_templates: [] });
    assert.equal((await ok('GET', '/job-templates')).length, 1);
    assert.equal((await ok('DELETE', `/job-templates/${first.id}`)).length, 0);
  },
  async 'the screen and the server work out the same sheets and vendor bill'() {
    const { jobTotals, jobForSave } = await import('../../../frontend/src/utils/jobCosting.js');
    const { prepareJobLines } = require('../lib/jobCosting');
    for (const basis of ['job', 'piece', 'sheet']) {
      for (const [quantity, perPiece, extra] of [[5, 20, 10], [100, 0.25, 0], [100, 1 / 3, 3], [7, 0.1, 0]]) {
        const line = jobForSave(job({ quantity, basis, sheetsPerPiece: perPiece, extraSheets: extra }));
        const [server] = prepareJobLines([line]);
        const screen = jobTotals(line.costing, quantity);
        assert.equal(server.costing.materials[0].sheets, screen.sheets);
        assert.equal(server.costing.services[1].vendorTotal, screen.vendorCost);
      }
    }
  },
  // ---------- Products with variations ----------

  'variations and the purchase price are saved, and customers never get the purchase price': async () => {
    const made = await ok('POST', '/products', shirt());
    assert.equal(made.costPrice, 300);
    assert.equal(made.effectivePrice, 550, 'the first size is added to the discount price');
    assert.equal(made.regularPrice, 650);
    assert.deepEqual(made.optionGroups.map((g) => [g.name, g.type, g.required, g.choices.length]), [['Size', 'buttons', true, 2], ['Extras', 'check', false, 2]]);
    assert.equal((await ok('GET', '/products'))[0].costPrice, 300);
    const feed = JSON.stringify([await ok('GET', '/public/products', {}, ''), await ok('GET', '/public/settings', {}, '').catch(() => '')]);
    assert.ok(feed.includes('optionGroups'));
    assert.ok(!/costPrice|product_costs/.test(feed));
  },

  'a page still open on the older form keeps the variations and the purchase price': async () => {
    const { id } = await ok('POST', '/products', shirt());
    const { optionGroups, costPrice, ...older } = shirt();
    const saved = await ok('PUT', `/products/${id}`, { ...older, name: 'New name', variations: [] });
    assert.deepEqual([saved.name, saved.optionGroups.length, saved.costPrice], ['New name', 2, 300]);
  },

  'the settings page cannot put back older purchase prices': async () => {
    const { id } = await ok('POST', '/products', shirt());
    const before = await ok('GET', '/settings');
    await ok('PUT', `/products/${id}`, { ...shirt(), costPrice: 350 });
    clearCache();
    await ok('PUT', '/settings', before);
    clearCache();
    assert.equal((await ok('GET', `/products/${id}`)).costPrice, 350);
  },

  'a product with a wrong variation is refused': async () => {
    const product = shirt();
    product.optionGroups[0].choices = [];
    assert.match((await refused(400, 'POST', '/products', product)).message, /Size/);
    assert.equal(tables.products.length, 0);
  },

  'a website order is priced by the chosen variations': async () => {
    const { id } = await ok('POST', '/products', shirt());
    const token = issueToken('customer', { id: 'c1', exp: Date.now() + 60000 });
    const order = (productId, status = 200) => call('POST', '/public/orders', {
      token, acceptPolicy: true, products: [{ productId, quantity: 2, rate: 1 }],
    }, '').then((answer) => { assert.equal(answer._status || 200, status, answer.message); return answer.order?.products[0]; });
    const line = await order(`${id}~xl~logo`);
    assert.deepEqual([line.name, line.rate, line.amount, line.variationName], ['Shirt — XL, Logo', 850, 1700, 'XL, Logo']);
    assert.equal((await order(id)).rate, 550, 'a quick add takes the first size');
    await order(`${id}~logo`, 400);
    await order(`${id}~gone`, 400);
  },
  // ---------- Products, stock and the till ----------

  async 'a counter sale moves the stock of every choice sold, and never more than a choice has'() {
    sizedShirt();
    const sell = (lines) => ({
      ...customer, docType: 'POS', status: 'Delivered',
      products: lines.map(([variationId, quantity]) => ({ productId: 'tee', variationId, name: 'Tee', quantity, rate: 100 })),
      totalAmount: 100, advancePayment: 100,
    });
    const stock = () => [row('products', 'tee').stock, ...row('products', 'tee').variations.map((v) => v.stock)];
    assert.match((await refused(400, 'POST', '/orders', sell([['s', 3]]))).message, /Tee S: available 1, required 3/);
    assert.deepEqual([stock(), tables.orders.length], [[6, 1, 5], 0]);
    const sale = await ok('POST', '/orders', sell([['s', 1], ['l', 2]]));
    assert.deepEqual(stock(), [3, 0, 3]);
    await setStage(sale, 'Cancelled');
    assert.deepEqual(stock(), [6, 1, 5]);
  },

  async 'correcting a quantity leaves the rest of the product alone'() {
    sizedShirt();
    tables.products.push({ id: 'mug', name: 'Mug', rate: 100, description: 'White mug', stock: 1.9, product_type: 'Product', track_inventory: true, variations: [], images: ['https://x.test/mug.jpg'] });
    tables.settings.push({ key: 'inventory', value: { inventoryMode: { active: true, endsAt: new Date(Date.now() + 1e7).toISOString() } } });
    const { stock, ...before } = structuredClone(row('products', 'mug'));
    await ok('PUT', '/products/mug', { stock: 7.5 });
    const after = row('products', 'mug');
    assert.equal(after.stock, 7.5);
    for (const key of Object.keys(before)) assert.deepEqual(after[key], before[key], key);
    await ok('PUT', '/products/mug', { name: 'Big mug', basePrice: 120 });
    assert.deepEqual([after.stock, row('products', 'mug').stock, row('products', 'mug').rate, row('products', 'mug').description], [7.5, 7.5, 120, 'White mug']);
    // The total of a product that counts each choice is the sum of its choices.
    const tee = await ok('GET', '/products/tee');
    const [size] = tee.optionGroups;
    const saved = await ok('PUT', '/products/tee', { optionGroups: [{ ...size, choices: size.choices.map((c) => ({ ...c, stock: 4 })) }] });
    assert.deepEqual([saved.stock, saved.variations.map((v) => v.stock)], [8, [4, 4]]);
  },

  async 'a product on an unfinished order or purchase cannot be deleted'() {
    const { order } = await mugOrder(5);
    assert.match((await refused(409, 'DELETE', '/products/mug')).message, /not finished yet/);
    await setStage(order, 'Cancelled');
    tables.purchases.push({ id: 'po', purchase_no: 'PO-1', status: 'Ordered', items: [{ productId: 'mug', quantity: 2 }] });
    assert.match((await refused(409, 'DELETE', '/products/mug')).message, /purchase PO-1/);
    row('purchases', 'po').status = 'Received';
    await ok('DELETE', '/products/mug');
    assert.equal(tables.products.length, 0);
  },

  async 'saving settings from a page left open does not undo the till, paper setup or notices'() {
    const open = await ok('POST', '/pos/register/open', { openingFloat: 100 });
    clearCache();
    const older = { ...await ok('GET', '/settings'), job_materials: {}, broadcasts: { items: [] } };
    await ok('POST', '/pos/register/cash-in', { amount: 50, reason: 'Change' });
    tables.settings.push({ key: 'job_materials', value: { paper: { sheetsPerPack: 100 } } });
    clearCache();
    await ok('PUT', '/settings', { ...older, pos: { autoPrint: false } });
    clearCache();
    const till = await ok('GET', '/pos/register');
    assert.deepEqual([till.current.id, till.cashMovements.cashIn], [open.current.id, 50]);
    const settings = await ok('GET', '/settings');
    assert.deepEqual([tables.settings.find((s) => s.key === 'job_materials').value, settings.broadcasts, settings.pos], [{ paper: { sheetsPerPack: 100 } }, undefined, { autoPrint: false }]);
  },

  // ---------- Customers, CRM and the customer portal ----------

  async 'two customers cannot share one phone number'() {
    const second = await ok('POST', '/customers', { name: 'Second', phone: '0300 9999999' });
    await refused(409, 'POST', '/customers', { name: 'Third', phone: '+92 300 9999999' });
    assert.match((await refused(409, 'PUT', `/customers/${second.id}`, { ...second, phone: tables.customers[0].phone })).message, /already saved for Test/);
    const saved = await ok('PUT', `/customers/${second.id}`, { ...second, phone: '+92 300 9999999', city: 'Lahore' });
    assert.deepEqual([saved.phone, saved.city], ['+92 300 9999999', 'Lahore']);
  },

  async 'a CRM change for a customer who is gone is refused'() {
    await refused(404, 'PUT', '/customers/gone/stage', { stage: 'won' });
    await refused(404, 'PUT', '/customers/gone/crm', { inCrm: true });
    await refused(404, 'POST', '/customers/gone/notes', { note: 'Call back' });
    const note = await ok('POST', '/customers/c1/notes', { note: 'Call back', createdBy: 'Someone else' });
    assert.equal(note.createdBy, 'Boss');
  },

  async 'the portal shows a customer their own records, without office notes'() {
    const { order } = await mugOrder(5);
    tables.customers.push({ id: 'c9', name: 'No number', phone: '-' });
    tables.orders.push({ ...structuredClone(row('orders', order.id)), id: 'other', order_id: 'ORD-OTHER', customer_id: 'c5', customer_phone: '' });
    const portal = (id) => call('POST', '/public/customer/me', { token: issueToken('customer', { id, exp: Date.now() + 60000 }) }, '');
    assert.deepEqual((await portal('c9')).orders, []);
    await ok('POST', '/customers/c1/payment', { amount: 50, method: 'Cash' });
    await ok('POST', `/payments/${tables.payments.at(-1).id}/cancel`, { reason: 'typed twice' });
    const mine = await portal('c1');
    assert.deepEqual(mine.orders.map((o) => o.orderId), [row('orders', order.id).order_id]);
    assert.doesNotMatch(JSON.stringify(mine), /Boss|typed twice|soldBy|assignedDesigner|costing/);
  },

  // ---------- Employees and settings ----------

  async 'staff change only the settings of their own modules, and only HR sees employee records'() {
    tables.users.push({ id: 'u2', username: 'till', name: 'Till', role: 'Cashier', status: 'Active', permissions: ['pos'] });
    tables.employees = [{ id: 'e1', name: 'Asad', role: 'Designer', status: 'Active', salary: 50000, cnic: '35201', valid_until: require('../lib/util').today() }];
    const as = (method, path, body = {}) => call(method, path, body, 'u2');
    assert.equal((await as('PUT', '/settings', { company: { name: 'X' } }))._status, 403);
    await as('PUT', '/settings', { company: { name: 'X' }, pos: { autoPrint: false } });
    const saved = await ok('GET', '/settings');
    assert.deepEqual([saved.company, saved.pos], [undefined, { autoPrint: false }]);
    const seen = JSON.stringify(await as('GET', '/employees'));
    assert.match(seen, /Asad/);
    assert.doesNotMatch(seen, /50000|35201/);
    assert.equal((await as('DELETE', '/employees/e1'))._status, 403);
    assert.equal((await ok('GET', '/employees'))[0].salary, 50000);
    // A card is good through its last day.
    assert.equal((await call('GET', '/public/employee/e1', {}, '')).active, true);
  },

  async 'the printing lab shows each person only the orders given to them'() {
    tables.employees = [
      { id: 'e1', name: 'Ali Raza', role: 'Designer', status: 'Active' },
      { id: 'e2', name: 'Bilal', role: 'Production', status: 'Active' },
      { id: 'e3', name: 'Gone', role: 'Production', status: 'Inactive' },
    ];
    tables.users.push(
      { id: 'ali', username: 'ali', name: 'Ali', role: 'Designer', status: 'Active', permissions: [], employee_id: 'e1' },
      { id: 'bilal', username: 'bilal', name: 'bilal', role: 'Production', status: 'Active', permissions: [] },
    );
    const lab = async (user) => (await ok('GET', '/lab', {}, user)).jobs.map((job) => job.id);
    const order = await newOrder(100, 0, { remarks: 'Blue | Advance applied 50' });
    const other = await newOrder(200);
    assert.deepEqual([(await lab('boss')).length, await lab('ali'), await lab('sales')], [2, [], []]);
    assert.deepEqual((await ok('GET', '/lab/people')).map((p) => [p.id, p.login]), [['boss', true], ['sales', true], ['e1', true], ['e2', true]]);
    assert.equal((await ok('GET', '/lab/people', {}, 'ali')).length, 1);
    assert.equal((await ok('GET', '/lab/counts')).jobs, 2);

    // Only an admin gives an order to someone.
    await refused(403, 'POST', '/lab/assign', { orderIds: [order.id], assignees: ['e1'] }, 'ali');
    await refused(409, 'POST', '/lab/assign', { orderIds: [order.id], assignees: ['e3'] });
    await ok('POST', '/lab/assign', { orderIds: [order.id], assignees: ['e1', 'e2'], note: 'Use red', priority: 'Urgent' });
    assert.equal(row('orders', order.id).assigned_designer, 'Ali, bilal');
    assert.deepEqual([await lab('ali'), await lab('bilal'), await lab('sales')], [[order.id], [order.id], []]);
    const seen = (await ok('GET', '/lab', {}, 'ali')).jobs[0];
    assert.deepEqual([seen.mine.note, seen.mine.priority, seen.mine.status, seen.remarks], ['Use red', 'Urgent', 'Pending', 'Blue']);
    assert.doesNotMatch(JSON.stringify(seen), /rate|amount|cost|phone|keys|rowId/i);

    // Progress is each person's own, and stays when the order also goes to someone else.
    await refused(403, 'POST', `/lab/${other.id}/work`, { status: 'Completed' }, 'ali');
    await ok('POST', `/lab/${order.id}/work`, { status: 'Completed' }, 'ali');
    assert.deepEqual([(await ok('GET', '/lab/counts', {}, 'ali')).jobs, (await ok('GET', '/lab/counts', {}, 'bilal')).jobs], [0, 1]);
    await ok('POST', '/lab/assign', { orderIds: [order.id, other.id], assignees: ['ali'] });
    assert.equal((await ok('GET', '/lab', {}, 'ali')).jobs.find((job) => job.id === order.id).mine.status, 'Completed');
    assert.deepEqual([(await lab('ali')).length, await lab('bilal')], [2, []]);
    await ok('PUT', `/orders/${order.id}`, { assignedDesigner: 'bilal', status: 'Printing' });
    assert.equal(row('orders', order.id).assigned_designer, 'Ali');
    await ok('POST', '/lab/assign', { orderIds: [order.id], assignees: [] });
    assert.deepEqual([await lab('ali'), row('orders', order.id).assigned_designer], [[other.id], '']);

    // A closed order leaves the lab, and a deleted one leaves nothing behind.
    await ok('PATCH', `/orders/${order.id}/status`, { status: 'Cancelled' });
    assert.deepEqual(await lab('boss'), [other.id]);
    await refused(409, 'POST', '/lab/assign', { orderIds: [order.id], assignees: ['e1'] });
    await ok('DELETE', `/orders/${other.id}`);
    assert.equal(tables.internal_tasks.length, 0);
  },
  async 'staff keep the orders they book, and an admin can choose while booking'() {
    tables.employees = [{ id: 'e1', name: 'Ali', department: 'Design', status: 'Active' }];
    tables.users.push({ id: 'ali', username: 'ali', name: 'Ali', role: 'Designer', status: 'Active', permissions: [] });
    const body = { ...customer, docType: 'Order', products: [{ name: 'Card', quantity: 1, rate: 100 }], totalAmount: 100 };
    const mine = await ok('POST', '/orders', { ...body, assignees: ['ali'] }, 'sales');
    assert.equal(mine.assignedDesigner, 'Sales');
    const given = await ok('POST', '/orders', { ...body, assignees: ['ali'] });
    const waiting = await ok('POST', '/orders', body);
    const jobs = async (user) => (await ok('GET', '/lab', {}, user)).jobs.map((job) => job.id);
    assert.deepEqual([await jobs('sales'), await jobs('ali')], [[mine.id], [given.id]]);
    assert.equal((await ok('GET', '/lab/counts')).jobs, 1);
    const copy = await ok('POST', `/orders/${waiting.id}/duplicate`, {}, 'sales');
    assert.deepEqual((await jobs('sales')).sort(), [mine.id, copy.id].sort());
    // A counter sale is no lab work.
    await ok('POST', '/orders', { ...body, docType: 'POS', advancePayment: 100 }, 'sales');
    assert.equal((await jobs('boss')).length, 4);
  },
  async 'an order that had a designer before the lab is already theirs'() {
    tables.users.push({ id: 'ali', username: 'ali', name: 'Ali', role: 'Designer', status: 'Active', permissions: [] });
    const order = await newOrder(100, 0, { assignedDesigner: 'ali' });
    assert.deepEqual((await ok('GET', '/lab', {}, 'ali')).jobs.map((job) => job.mine.status), ['Pending']);
    await ok('POST', `/lab/${order.id}/work`, { status: 'In Progress' }, 'ali');
    assert.deepEqual((await ok('GET', '/lab', {}, 'ali')).jobs.map((job) => job.mine.status), ['In Progress']);
  },
  async 'staff see and change only their own tasks'() {
    tables.users.push({ id: 'ali', username: 'ali', name: 'Ali', role: 'Designer', status: 'Active', permissions: [] });
    const given = await ok('POST', '/tasks', { title: 'Logo', assigneeId: 'ali', assigneeName: 'Ali' });
    const own = await ok('POST', '/tasks', { title: 'Mine', assigneeId: 'ali', assigneeName: 'Ali' }, 'sales');
    assert.deepEqual([own.assigneeId, own.createdBy], ['sales', 'sales']);
    const order = await newOrder(100);
    await ok('POST', '/lab/assign', { orderIds: [order.id], assignees: ['ali'] });
    const titles = async (user) => (await ok('GET', '/tasks', {}, user)).map((task) => task.title).sort();
    assert.deepEqual([await titles('ali'), await titles('sales'), await titles('boss')], [['Logo'], ['Mine'], ['Logo', 'Mine']]);
    const counts = await ok('GET', '/lab/counts', {}, 'ali');
    assert.deepEqual([counts.jobs, counts.tasks], [1, 1]);
    await refused(404, 'PATCH', `/tasks/${given.id}/status`, { status: 'Completed' }, 'sales');
    await refused(403, 'PUT', `/tasks/${given.id}`, { title: 'Other' }, 'ali');
    await refused(403, 'DELETE', `/tasks/${given.id}`, {}, 'ali');
    await ok('PATCH', `/tasks/${given.id}/status`, { status: 'Completed' }, 'ali');
    await ok('PUT', `/tasks/${own.id}`, { title: 'Mine 2', assigneeId: 'ali' }, 'sales');
    assert.deepEqual([await titles('ali'), await titles('sales')], [['Logo'], ['Mine 2']]);
    const labRow = tables.internal_tasks.find((task) => task.id.startsWith('lab_'));
    await refused(404, 'DELETE', `/tasks/${labRow.id}`);
  },

  async 'an order billed on two invoices is cleared to one, with the payments entered twice'() {
    const entry = (id, amount, extra = {}) => ({ id, date: '2026-12-17', amount, applied: amount, extra: 0, method: 'Cash', notes: '', ...extra });
    const pay = (id, amount, invoice, notes = '') => ({ id, date: '2026-12-17', type: 'inflow', category: 'Invoice Payment', ref_id: invoice, customer_id: 'c1', amount, method: 'Cash', notes });
    const invoice = (id, total, paid, history) => ({
      id, invoice_no: id.toUpperCase(), date: '2026-12-10', customer_id: 'c1', customer_name: 'Test', order_id: 'ORD-1', order_ids: ['ORD-1'],
      items: [], total, subtotal: total, previous_balance: 0, paid, status: paid >= total ? 'Paid' : paid ? 'Partial' : 'Unpaid', payment_history: history,
    });
    const set = (total, invoices, payments, creditBalance = 0) => {
      reset();
      clearCache();
      tables.customers[0].credit_balance = creditBalance;
      tables.orders = [{ id: 'o1', order_id: 'ORD-1', doc_type: 'Order', status: 'Delivered', customer_id: 'c1', total_amount: total, advance_payment: total, balance_amount: 0, products: [] }];
      Object.assign(tables, { invoices, payments });
    };
    const row = async () => { const list = await ok('GET', '/payments/mismatches'); return (list.data || list).find((item) => item.kind === 'duplicate'); };
    const clear = async () => {
      const { choices: [first] } = await row();
      assert.equal(first.problem, '');
      await ok('POST', `/invoices/${first.keep.id}/clear-duplicate`, { duplicateId: first.cancel.id });
      return first.keep.id;
    };
    const account = async () => {
      const answer = await ok('GET', '/customers/c1/ledger');
      return [answer.outstanding, answer.totalBilled, answer.totalPaid, answer.statement.length, answer.statement[answer.statement.length - 1].balance];
    };

    // Paid in full on one, part of it entered again on the other.
    set(17400, [invoice('a', 17400, 17400, [entry('p3', 17400)]), invoice('b', 17400, 10000, [entry('p1', 100), entry('p2', 9900)])],
      [pay('p1', 100, 'B'), pay('p2', 9900, 'B'), pay('p3', 17400, 'A')]);
    assert.equal((await account())[0], 7400);
    await refused(409, 'POST', '/invoices/b/payment', { amount: 7400 });
    await refused(403, 'POST', '/invoices/a/clear-duplicate', { duplicateId: 'b' }, 'sales');
    await refused(409, 'POST', '/invoices/b/clear-duplicate', { duplicateId: 'a' });
    assert.equal(await clear(), 'a');
    assert.deepEqual(await account(), [0, 17400, 17400, 2, 0]);
    assert.deepEqual([tables.invoices.map((i) => [i.status, i.paid]), tables.orders[0].advance_payment, credit(), await row()],
      [[['Paid', 17400], ['Cancelled', 0]], 17400, 0, undefined]);
    await refused(409, 'POST', '/invoices/a/clear-duplicate', { duplicateId: 'b' });

    // An unpaid older invoice with an old price.
    set(2000, [invoice('a', 1200, 0, []), invoice('b', 2000, 2000, [entry('p1', 2000)])], [pay('p1', 2000, 'B')]);
    assert.equal(await clear(), 'b');
    assert.deepEqual(await account(), [0, 2000, 2000, 2, 0]);

    // One advance saved three times, once without any invoice.
    set(1700, [invoice('a', 1700, 1700, [entry('p2', 1000, { notes: 'Advance' }), entry('p4', 700)]), invoice('b', 1700, 1000, [entry('p3', 1000)])],
      [pay('p1', 1000, 'A', 'Advance'), pay('p2', 1000, 'A', 'Advance'), pay('p3', 1000, 'B'), pay('p4', 700, 'A')]);
    assert.equal(await clear(), 'a');
    assert.deepEqual(await account(), [0, 1700, 1700, 3, 0]);

    // Credit spent on the extra invoice goes back; a paid amount without any receipt is not money.
    set(500, [invoice('a', 500, 500, [entry('p1', 500)]), invoice('b', 500, 500, [entry('x', 200, { method: 'Advance' })])], [pay('p1', 500, 'A')], 30);
    assert.equal(await clear(), 'a');
    assert.deepEqual([credit(), tables.invoices[1].paid], [230, 0]);
  },

  async 'an employee who can still sign in is not removed'() {
    tables.employees = [{ id: 'e1', name: 'Asad', role: 'Designer', status: 'Active' }];
    tables.users.push({ id: 'u2', username: 'asad', role: 'Designer', status: 'Active', employee_id: 'e1' });
    assert.match((await refused(409, 'DELETE', '/employees/e1')).message, /asad/);
    await ok('PUT', '/employees/e1', { name: 'Asad', status: 'On Leave' });
    row('users', 'u2').status = 'Inactive';
    await ok('DELETE', '/employees/e1');
    assert.equal(tables.employees.length, 0);
  },

  // ---------- What things cost us is for admins only ----------

  async 'only an admin is sent purchase prices, buying costs and profit'() {
    const COSTS = /"(costPrice|packCost|product_costs|job_materials|calculator_rates|profit)":|[:[]"?777\b/;
    tables.users[1].permissions = ['*'];
    tables.products = [{ id: 'paper', name: 'Paper', rate: 1000, stock: 50, product_type: 'Product', status: 'Active', variations: [] }];
    tables.settings = [
      { key: 'product_costs', value: { paper: 777 } },
      { key: 'job_materials', value: { paper: { sheetsPerPack: 100, rate: 12, packCost: 777 } } },
      { key: 'calculator_rates', value: { paper: { a: 777 } } },
    ];
    const line = (cost) => ({
      productId: 'calc_1', productType: 'Product', name: 'Flyer job', quantity: 1, rate: 2000,
      costing: { version: 2, materials: [{ productId: 'paper', name: 'Paper', unit: 'own', sheetsPerPiece: 2, rate: 1000, cost }], services: [] },
    });
    const send = { customerId: 'c1', customerName: 'Test', customerPhone: '03000000001', totalAmount: 2000 };
    const byBoss = await ok('POST', '/orders', { ...send, products: [line(777)] });
    // The browser of a staff login has no cost to send, and one it makes up is not believed.
    const byStaff = await ok('POST', '/orders', { ...send, products: [line(1)] }, 'sales');
    const quote = await ok('POST', '/quotations', { ...send, products: [line(undefined)] }, 'sales');
    const costOf = (id) => row('orders', id).products[0].costing.materials[0].cost;
    assert.deepEqual([byBoss, byStaff, quote].map((o) => costOf(o.id)), [777, 777, 777]);

    const pages = ['/products', '/products/paper', '/products/inventory', '/settings', '/job-materials', '/orders', `/orders/${byBoss.id}`,
      '/quotations', `/quotations/${quote.id}`, '/dashboard/bootstrap', '/lab', '/reports', '/job-templates'];
    for (const page of pages) {
      const seen = JSON.stringify(await ok('GET', page, {}, 'sales'));
      assert.ok(!COSTS.test(seen), `${page} shows a cost to staff: ${seen.match(COSTS)}`);
    }
    assert.ok(!COSTS.test(JSON.stringify(byStaff)));
    assert.equal((await ok('GET', '/products'))[0].costPrice, 777);
    assert.equal((await ok('GET', `/orders/${byBoss.id}`)).products[0].costing.materials[0].cost, 777);
    assert.equal(typeof (await ok('GET', '/reports')).summary.profit, 'number');

    // A later price does not change what an order already cost, also when staff save it again.
    await ok('PUT', '/products/paper', { costPrice: 900 });
    await ok('PUT', `/orders/${byBoss.id}`, { ...await ok('GET', `/orders/${byBoss.id}`, {}, 'sales'), remarks: 'Changed' }, 'sales');
    assert.deepEqual([row('orders', byBoss.id).remarks, costOf(byBoss.id)], ['Changed', 777]);
    const made = await ok('POST', '/orders', { ...send, quotationId: quote.id, products: [line(undefined)] }, 'sales');
    assert.equal(costOf(made.id), 777, 'the order keeps the cost of its quotation');

    // Staff can still change a product or a paper, but not what it was bought for.
    await ok('PUT', '/products/paper', { name: 'Paper A4', costPrice: 1 }, 'sales');
    await ok('PUT', '/job-materials/paper', { sheetsPerPack: 200, rate: 10 }, 'sales');
    assert.deepEqual([(await ok('GET', '/products'))[0].costPrice, (await ok('GET', '/job-materials')).paper], [900, { sheetsPerPack: 200, rate: 10, packCost: 777 }]);
    await refused(403, 'POST', '/products/fill-purchase-prices', {}, 'sales');
    assert.equal((await ok('POST', '/products/price-check', { productId: 'paper', price: 900 }, 'sales')).tooLow, true);
    assert.equal((await ok('POST', '/products/price-check', { productId: 'paper', price: 901 }, 'sales')).tooLow, false);
  },

  async 'purchase prices work before the migration and are not lost by it'() {
    tables.products = [{ id: 'a', name: 'A', rate: 10, variations: [] }, { id: 'b', name: 'B', rate: 10, variations: [] }];
    const prices = async () => {
      clearCache();
      return Object.fromEntries((await ok('GET', '/products')).map((p) => [p.id, p.costPrice]));
    };
    const old = () => tables.settings.find((s) => s.key === 'product_costs');
    missingTables = ['product_purchase_prices', 'cost_materials', 'cost_printing_rates', 'cost_finishing_rates'];
    await ok('PUT', '/products/a', { costPrice: 5 });
    assert.deepEqual([await prices(), old().value], [{ a: 5, b: null }, { a: 5 }]);
    assert.equal((await ok('GET', '/cost-rates')).ready, false);
    assert.match((await refused(409, 'POST', '/cost-rates/finishing', { name: 'Cutting', chargedPer: 'order', rate: '300' })).message, /migration/);

    // The migration copies the list. The server still running the older version changes it once more.
    tables.product_purchase_prices = [{ id: 'a', price: 5, updated_at: old().updated_at }];
    missingTables = [];
    Object.assign(old(), { value: { a: 6, b: 7 }, updated_at: new Date(Date.now() + 5).toISOString() });
    assert.deepEqual(await prices(), { a: 6, b: 7 });
    await new Promise((done) => { setTimeout(done, 10); });
    await ok('PUT', '/products/a', { costPrice: 8 });
    await ok('PUT', '/products/b', { costPrice: '' });
    assert.deepEqual(await prices(), { a: 8, b: null }, 'a removed price does not come back from the old list');
    assert.deepEqual(old().value, { a: 6, b: 7 }, 'the old list stays as it was');
  },

  async 'a new product name is written on its orders and invoices'() {
    tables.products = [
      { id: 'p1', name: 'Shirt', rate: 500, product_type: 'Product', stock: 0 },
      { id: 'p2', name: 'Shirt Box', rate: 50, product_type: 'Product', stock: 0 },
    ];
    const lines = [
      { productId: 'p1', name: 'Shirt', quantity: 2, rate: 450, discount: 100 },
      { productId: 'p1', name: 'Shirt — XL', variationName: 'XL', quantity: 1, rate: 500 },
      { productId: 'p2', name: 'Shirt Box', quantity: 1, rate: 50 },
      { name: 'shirt', quantity: 1, rate: 500 },
      { productId: 'job_1', name: 'Shirt', quantity: 1, rate: 900, costing: { materials: [{ productId: 'p1', name: 'Shirt', taken: 3 }, { productId: 'p2', name: 'Shirt Box' }], services: [{ name: 'Shirt' }] } },
    ];
    tables.orders = [
      { id: 'o1', order_id: 'ORD-1', status: 'Printing', products: lines, total_amount: 2850 },
      { id: 'o2', order_id: 'ORD-2', status: 'Printing', products: [lines[2]], total_amount: 50 },
    ];
    tables.invoices = [{ id: 'i1', order_id: 'ORD-1', total: 2850, paid: 0, items: [{ productId: 'p1', name: 'Shirt — XL', quantity: 1, rate: 500, sourceOrderId: 'ORD-1' }] }];
    const untouched = structuredClone(tables.orders[1]);

    assert.deepEqual((await ok('PUT', '/products/p1', { rate: 600 })).renamed, { orders: 0, invoices: 0 });
    assert.deepEqual((await ok('PUT', '/products/p1', { name: 'Polo Shirt' })).renamed, { orders: 1, invoices: 1 });
    const [order] = tables.orders;
    assert.deepEqual(order.products.map((line) => line.name), ['Polo Shirt', 'Polo Shirt — XL', 'Shirt Box', 'Polo Shirt', 'Shirt']);
    assert.deepEqual(order.products[0], { ...lines[0], name: 'Polo Shirt' }, 'price, quantity and discount stay');
    assert.deepEqual(order.products[4].costing, { materials: [{ productId: 'p1', name: 'Polo Shirt', taken: 3 }, { productId: 'p2', name: 'Shirt Box' }], services: [{ name: 'Shirt' }] });
    assert.deepEqual([order.total_amount, order.status], [2850, 'Printing']);
    assert.equal(tables.invoices[0].items[0].name, 'Polo Shirt — XL');
    assert.deepEqual(tables.orders[1], untouched);
  },

  async 'company worth is the assets plus the stock at purchase price, for admins'() {
    tables.products = [
      { id: 'a', name: 'Paper', category: 'Paper', product_type: 'Product', stock: 2.5 },
      { id: 'b', name: 'Card', category: 'Paper', product_type: 'Product', stock: 10 },
      { id: 'c', name: 'Frame', category: 'Frames', product_type: 'Product', stock: 4 },
      { id: 'd', name: 'Empty', category: 'Frames', product_type: 'Product', stock: 0 },
      { id: 'e', name: 'Not counted', product_type: 'Product', stock: 9, track_inventory: false },
      { id: 'f', name: 'Design', product_type: 'Service', stock: 9 },
    ];
    tables.product_purchase_prices = [['a', 100], ['b', 30.5], ['d', 5], ['e', 5], ['f', 5]].map(([id, price]) => ({ id, price, updated_at: '2026-12-30T00:00:00Z' }));
    // The cost of an asset is for its whole quantity.
    tables.company_assets = [
      { id: 'asset_1', category: 'Furniture', quantity: 4, purchase_cost: 20000 },
      { id: 'asset_2', category: 'Printing Equipment', quantity: 1, purchase_cost: '150000.50' },
    ];
    await refused(403, 'GET', '/company-worth', {}, 'sales');
    await refused(401, 'GET', '/company-worth', {}, null);
    const { _status, ...worth } = await ok('GET', '/company-worth');
    assert.deepEqual(worth, {
      total: 170555.5,
      assets: { value: 170000.5, count: 2, groups: [{ name: 'Printing Equipment', value: 150000.5, count: 1 }, { name: 'Furniture', value: 20000, count: 1 }] },
      inventory: { value: 555, count: 2, groups: [{ name: 'Paper', value: 555, count: 2 }], unpriced: ['Frame'] },
    });
  },

  async 'cost rates are checked, and only an admin can open them'() {
    tables.products = [{ id: 'paper', name: 'Paper', product_type: 'Product' }, { id: 'design', name: 'Design', product_type: 'Service' }];
    tables.users[1].permissions = ['*'];
    for (const [method, path] of [['GET', '/cost-rates'], ['POST', '/cost-rates/materials'], ['PUT', '/cost-rates/materials/x']]) {
      await refused(403, method, path, {}, 'sales');
      await refused(401, method, path, {}, null);
    }
    const paper = { name: ' Art  paper ', gsm: '113', sheetSize: '12 X 18', sheetPrice: '4.1250', stockProductId: 'paper' };
    const saved = await ok('POST', '/cost-rates/materials', paper);
    assert.deepEqual([saved.name, saved.gsm, saved.sheetSize, saved.sheetPrice, saved.active, saved.updatedBy], ['Art paper', '113', '12x18', '4.1250', true, 'Boss']);
    const printing = await ok('POST', '/cost-rates/printing', { machine: 'Digital', sheetSize: 'a4', colorMode: 'Full color', ratePerSide: '3', setupCharge: '' });
    assert.deepEqual([printing.sheetSize, printing.setupCharge], ['A4', '0']);
    await ok('POST', '/cost-rates/finishing', { name: 'Cutting', chargedPer: 'order', rate: '300' });
    assert.equal((await ok('PUT', `/cost-rates/materials/${saved.id}`, { ...paper, sheetPrice: '5', active: false })).active, false);
    const { ready, materials, finishing } = await ok('GET', '/cost-rates');
    assert.deepEqual([ready, materials[0].sheetPrice, finishing.length], [true, '5', 1]);
    // A rate that is missing or 0 is never saved.
    for (const wrong of [{ sheetPrice: '' }, { sheetPrice: '0' }, { sheetPrice: '0.00' }, { sheetPrice: '-1' }, { sheetPrice: '1e3' }, { sheetPrice: '1.23456' }, { name: ' ' }, { sheetSize: '' }, { gsm: 'thick' }, { stockProductId: 'design' }]) {
      await refused(400, 'POST', '/cost-rates/materials', { ...paper, ...wrong });
    }
    await refused(400, 'POST', '/cost-rates/finishing', { name: 'Cutting', chargedPer: 'metre', rate: '1' });
    await refused(404, 'PUT', '/cost-rates/materials/gone', paper);
    await refused(404, 'POST', '/cost-rates/toString', paper);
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
