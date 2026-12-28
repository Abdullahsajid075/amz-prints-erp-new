/** The assistant against a stand-in for Gemini: what is sent, what is checked, and that nothing is saved. */
const assert = require('node:assert/strict');
const http = require('node:http');

const asked = [];
let answers = [];
const gemini = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    asked.push({ url: req.url, key: req.headers['x-goog-api-key'], ...JSON.parse(raw) });
    const { status = 200, ...answer } = answers.shift();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer));
  });
});
const answer = (finishReason, ...parts) => ({ candidates: [{ finishReason, content: { role: 'model', parts } }] });
const call = (name, args) => answer('STOP', { functionCall: { id: `call_${name}`, name, args }, thoughtSignature: 'signed' });
const say = (text) => answer('STOP', { text });

const PRODUCTS = [
  { id: 'p1', name: 'A4 Paper', category: 'Paper', productType: 'Product', active: true, trackInventory: true, stock: 5, rate: 1800, salePrice: 0, effectivePrice: 1800, costPrice: 1500, unit: 'pack', optionGroups: [] },
  { id: 'p2', name: 'T-Shirt', productType: 'Product', active: true, trackInventory: true, stock: 9, rate: 600, salePrice: 0, effectivePrice: 600, optionGroups: [{ id: 'g', name: 'Size', type: 'select', required: true, full: false, stock: true, choices: [{ id: 'm', name: 'M', price: 0, stock: 4 }, { id: 'l', name: 'L', price: 50, stock: 5 }] }] },
  { id: 's1', name: 'Binding', productType: 'Service', active: true, stock: 0, rate: 200, salePrice: 0, effectivePrice: 200, optionGroups: [] },
];
const DATA = {
  '/products': PRODUCTS,
  '/customers': [{ id: 'c1', name: 'Ali Traders', phone: '0300-1234567', outstanding: 900, creditBalance: 0 }, { id: 'c2', name: 'Blocked Co', phone: '0300-7654321', blocked: true, outstanding: 0 }],
  '/vendors': [{ id: 'v1', name: 'Paper House', phone: '0321-1111111' }],
  '/purchases': [{ vendorId: 'v1', vendorInvoiceNumber: 'B-7', poNumber: 'PO-1', status: 'Received', isBill: true, items: [] }],
  '/orders': [
    { id: 'o1', orderId: 'ORD-0012ONL', customerName: 'Ali Traders', customerPhone: '0300-1234567', status: 'Ready', docType: 'Order', products: [], totalAmount: 100 },
    { id: 'o2', orderId: 'ORD-0013ONL', customerName: 'Ali Traders', customerPhone: '0300-1234567', status: 'Closed', docType: 'Order', products: [], totalAmount: 100 },
    { id: 'o3', orderId: 'ORD-0014ONL', customerName: 'Sana', customerPhone: '0321-1212121', customerEmail: 'sana@example.com', status: 'Designing', docType: 'Order', products: [], totalAmount: 100 },
  ],
};
let countAllowed = false;
let lessons = [];
const context = { lessons: async () => lessons, read: async (path) => DATA[path], stockCountAllowed: async () => countAllowed };
const admin = { name: 'Owner', role: 'Admin', permissions: [] };

(async () => {
  await new Promise((resolve) => { gemini.listen(0, '127.0.0.1', resolve); });
  process.env.GEMINI_API_URL = `http://127.0.0.1:${gemini.address().port}`;
  delete process.env.GEMINI_API_KEY;
  const { assistantStep, assistantStatus, toolsFor } = require('./assistant');
  const { changeLessons } = require('./assistantLessons');
  const { calculate } = require('./calculate');

  assert.deepEqual(assistantStatus(admin), { configured: false, allowed: true });
  await assert.rejects(assistantStep({ message: 'hi' }, admin, context), /not set up/);
  process.env.GEMINI_API_KEY = 'test-key';
  await assert.rejects(assistantStep({ message: 'hi' }, { role: 'Staff', permissions: ['orders'] }, context), (e) => e.statusCode === 403);

  await assert.rejects(assistantStep({ message: 'hi' }, { role: 'Staff', permissions: ['all'] }, context), (e) => e.statusCode === 403);

  // Staff are offered only the tools of the screens they may open.
  assert.deepEqual(toolsFor({ role: 'Staff', permissions: ['assistant', 'orders'] }).map((t) => t.name), ['find_products', 'find_customers', 'find_orders', 'find_records', 'make_document', 'calculate', 'prepare_order', 'prepare_order_status', 'prepare_order_edit', 'prepare_invoice']);

  const card = async (name, input, user = admin) => {
    answers = [call(name, input)];
    const step = await assistantStep({ message: 'x' }, user, context);
    assert.equal(step.done, false);
    // As the browser gets it.
    return { card: step.cards[0] && JSON.parse(JSON.stringify(step.cards[0])), told: step.append[2].parts[0].functionResponse, step };
  };
  const refused = async (name, input, why, user) => {
    const { card: none, told } = await card(name, input, user);
    assert.equal(none, undefined);
    assert.match(told.response.error, why);
  };

  const order = await card('prepare_order', {
    customer_id: 'c1', advance: 500,
    lines: [
      { type: 'direct', product_id: 'p1', quantity: 2 },
      { type: 'direct', product_id: 'p2', choice_ids: ['l'], quantity: 2, rate: 600 },
      { type: 'direct', product_id: 's1', quantity: 3 },
      { type: 'job', note: 'Book printing', quantity: 5, size: 'A4', discount: 100, parts: [{ product_id: 'p1', quantity: 1, rate: 1 }, { product_id: 's1', quantity: 5 }] },
    ],
  });
  const { save } = order.card;
  assert.equal(order.card.total, 3600 + 1200 + 600 + 2700);
  assert.equal(save.totalAmount, 8100);
  assert.equal(save.products[1].variationId, 'l');
  assert.equal(order.card.lines[1].savedRate, 650);
  assert.deepEqual([save.products[2].quantity, save.products[2].rate], [1, 600]);
  assert.equal(save.products[3].costing.materials[0].rate, 1800, 'a saved rate is not typed over in a job');
  assert.equal(save.products[3].rate * 5, 2700);
  assert.ok(!('save' in order.told.response.output.card), 'the AI is told what the card shows, not the saved row');

  const line = [{ type: 'direct', product_id: 'p1', quantity: 1 }];
  await refused('prepare_order', { customer_id: 'c2', lines: line }, /blocked/);
  await refused('prepare_order', { customer_id: 'made-up', lines: line }, /no customer/);
  await refused('prepare_order', { customer_id: 'c1', lines: [{ type: 'direct', product_id: 'made-up', quantity: 1 }] }, /no product/);
  await refused('prepare_order', { customer_id: 'c1', lines: [{ type: 'direct', product_id: 'p1', quantity: -1 }] }, /above 0/);
  await refused('prepare_order', { customer_id: 'c1', advance: 5000, lines: line }, /advance/);
  await refused('prepare_order', { new_customer: { name: 'Someone', phone: '0300 1234567' }, lines: line }, /already saved: Ali Traders/);
  await refused('prepare_order', { new_customer: { name: 'New' }, lines: line }, /phone/);
  await refused('prepare_order', { customer_id: 'c1', lines: line }, /no access/, { role: 'Staff', permissions: ['assistant', 'warehouse'] });

  const goods = await card('prepare_stock_in', { vendor_id: 'v1', bill_number: 'B-8', items: [{ product_id: 'p1', quantity: 10, rate: 1500 }, { product_id: 'p2', choice_id: 'm', quantity: 6, rate: 400 }] });
  assert.equal(goods.card.save.status, 'Received');
  assert.equal(goods.card.total, 17400);
  assert.deepEqual(goods.card.lines.map((l) => [l.before, l.after]), [[5, 15], [4, 10]]);
  await refused('prepare_stock_in', { vendor_id: 'v1', bill_number: 'b7', items: [{ product_id: 'p1', quantity: 1, rate: 1 }] }, /already saved as PO-1/);
  await refused('prepare_stock_in', { vendor_id: 'v1', items: [{ product_id: 'p2', quantity: 1, rate: 1 }] }, /choice_id/);

  // Buying: an order is only expected, receiving it makes the bill for what came.
  const saved = DATA['/purchases'];
  const ordered = await card('prepare_purchase_order', { vendor_id: 'v1', expected_date: '2099-01-05', items: [{ product_id: 'p1', quantity: 10 }, { name: 'Lamination', quantity: 1, rate: 700 }] });
  assert.deepEqual([ordered.card.save.status, ordered.card.total, ordered.card.save.items[1].productType], ['Submitted', 15700, 'Service']);
  await refused('prepare_purchase_order', { vendor_id: 'v1', items: [{ name: 'a4 paper', quantity: 1 }] }, /product_id p1/);
  await refused('prepare_purchase_order', { items: [{ product_id: 'p1', quantity: 1 }] }, /vendor/);
  const po = { ...ordered.card.save, poNumber: 'PO-9', isBill: false, paidAmount: 1000, outstanding: 0, vendorInvoiceNumber: '', linkedOrderId: '' };
  DATA['/purchases'] = [...saved, po, { ...po, id: 'jobbill_o1_v1', poNumber: 'SRV-1', isBill: true, linkedOrderId: 'ORD-1' }, { ...po, id: 'free', poNumber: 'PO-10', paidAmount: 0 }];
  answers = [call('find_purchase_orders', { query: 'paper', state: 'upcoming' })];
  assert.deepEqual((await assistantStep({ message: 'x' }, admin, context)).append[2].parts[0].functionResponse.response.output.orders.map((o) => o.order), ['PO-9', 'PO-10']);
  const orderEdit = await card('prepare_purchase_edit', { order: 'po-9', changes: [{ line: 1, quantity: 12 }, { line: 2, remove: true }], add_items: [{ product_id: 'p2', choice_id: 'm', quantity: 2, rate: 400 }] });
  assert.deepEqual([orderEdit.card.total, orderEdit.card.lines.map((l) => l.change), orderEdit.card.save.change.items.length], [18800, ['Changed', 'Removed', 'New'], 2]);
  const came = await card('prepare_purchase_received', { order: 'PO-9', bill_number: 'B-9', items: [{ line: 1, received: 8, rate: 1600 }] });
  assert.deepEqual([came.card.total, came.card.save.change.status, came.card.save.change.items[0].orderedQuantity, came.card.save.change.items[0].quantity], [13500, 'Received', 10, 8]);
  await refused('prepare_purchase_received', { order: 'PO-9', items: [{ line: 1, received: 0 }, { line: 2, received: 0 }] }, /Nothing arrived/);
  await refused('prepare_purchase_received', { order: 'PO-9', items: [{ line: 1, received: 0 }] }, /already paid/);
  await refused('prepare_purchase_received', { order: 'PO-1' }, /already received/);
  await refused('prepare_purchase_cancel', { order: 'PO-9' }, /already paid/);
  assert.equal((await card('prepare_purchase_cancel', { order: 'PO-10' })).card.save.change.status, 'Cancelled');
  await refused('prepare_purchase_edit', { order: 'SRV-1', bill_number: '1' }, /changed in that order/);
  DATA['/purchases'] = saved;
  const market = await card('prepare_stock_in', { shop: 'Urdu Bazar', items: [{ name: 'Tape', quantity: 2, rate: 150 }], paid: 300 });
  assert.deepEqual([market.card.save.vendorId, market.card.save.vendorName, market.card.payment.amount, market.card.payment.method], ['', 'Urdu Bazar', 300, 'Cash']);
  await refused('prepare_stock_in', { items: [{ name: 'Tape', quantity: 2, rate: 150 }], paid: 100 }, /needs a vendor/);

  // Orders are found by number or name, whatever filler words come along, and by today's names of the stages.
  const find = async (query, status) => {
    answers = [call('find_orders', { query, status })];
    return (await assistantStep({ message: 'x' }, admin, context)).append[2].parts[0].functionResponse.response.output.orders;
  };
  assert.deepEqual((await find('order 12')).map((o) => o.order), ['ORD-0012ONL']);
  assert.deepEqual((await find('Ali ka order')).map((o) => o.status), ['Ready for Delivery', 'Delivered']);
  assert.deepEqual((await find('0300 1234567'.replace(' ', ''), 'Open')).map((o) => o.order), ['ORD-0012ONL']);
  assert.equal((await find()).length, 3);
  const moved = await card('prepare_order_status', { order: 'ord-0014onl', status: 'Printing' });
  assert.deepEqual(moved.card.save, { orderId: 'o3', status: 'Printing', confirmsWebsiteOrder: false });
  assert.match(moved.card.note, /email/);
  assert.match((await card('prepare_order_status', { order: 'ORD-0012ONL', status: 'Cancelled' })).card.note, /invoice/);
  await refused('prepare_order_status', { order: 'ORD-0012ONL', status: 'Ready for Delivery' }, /already at/);
  const delivered = await card('prepare_order_status', { order: 'ORD-0012ONL', status: 'Delivered' });
  assert.equal(delivered.card.save.needsInvoice, true);
  assert.match(delivered.card.note, /on one first/);
  await refused('prepare_order_status', { order: 'ORD-0013ONL', status: 'Printing' }, /is Delivered/);
  await refused('prepare_order_status', { order: 'Ali', status: 'Printing' }, /no order/);
  await refused('prepare_order_status', { order: 'ORD-0014ONL', status: 'Printing' }, /no access/, { role: 'Staff', permissions: ['assistant', 'warehouse'] });

  // Changes to a saved order keep the lines that are not named, and a job's price comes from its parts.
  const bill = { id: 'inv1', invoiceNumber: 'INV-2026-00012', customerId: 'c5', customerName: 'Hamid', customerPhone: '0333-5555555', orderIds: ['ORD-0021ONL'], date: '2026-12-01', dueDate: '', items: [{ name: 'A4 Paper', quantity: 2, rate: 1800, sourceOrderId: 'ORD-0021ONL' }, { name: 'Delivery', quantity: 1, rate: 300, productType: 'Service' }], subtotal: 3900, taxRate: 0, tax: 0, discount: 0, previousBalance: 0, totalAmount: 3900, paidAmount: 3800, balanceAmount: 100, status: 'Partial', notes: '' };
  const job = { productId: 'calc_1', name: 'Books', quantity: 10, rate: 200, size: 'A5', costing: { version: 2, materials: [{ productId: 'p1', name: 'A4 Paper', unit: 'own', sheetsPerPiece: 1, sheets: 1, rate: 1800 }], services: [{ productId: 's1', name: 'Binding', basis: 'job', quantity: 1, rate: 200, outside: false }], discount: 0, finalPrice: null } };
  const person = { customerId: 'c5', customerName: 'Hamid', customerPhone: '03335555555', docType: 'Order', status: 'Printing', remarks: '', deliveryDate: '' };
  const savedOrders = DATA['/orders'];
  DATA['/orders'] = [
    ...savedOrders,
    { ...person, id: 'o21', orderId: 'ORD-0021ONL', invoiceNumber: 'INV-2026-00012', products: [{ productId: 'p1', name: 'A4 Paper', quantity: 2, rate: 1800 }], totalAmount: 3600, advancePayment: 3600 },
    { ...person, id: 'o22', orderId: 'ORD-0022ONL', products: [{ productId: 'p1', name: 'A4 Paper', quantity: 2, rate: 1800 }, job], totalAmount: 5600, advancePayment: 500 },
    { ...person, id: 'o23', orderId: 'ORD-0023ONL', customerId: 'c6', customerPhone: '03448888888', products: [{ productId: 's1', name: 'Binding', productType: 'Service', quantity: 1, rate: 400 }], totalAmount: 400, advancePayment: 0 },
    { ...person, id: 'o24', orderId: 'ORD-0024ONL', status: 'Cancelled', products: [], totalAmount: 0 },
  ];
  DATA['/invoices'] = [bill, { ...bill, id: 'inv0', invoiceNumber: 'INV-2026-00011', status: 'Cancelled' }];

  const edited = (await card('prepare_order_edit', { order: 'ORD-0022ONL', changes: [{ line: 1, quantity: 3, rate: 1700 }, { line: 2, discount: 100 }], add_lines: [{ type: 'direct', product_id: 's1', quantity: 2 }], delivery_date: '2099-01-01' })).card;
  assert.equal(edited.total, 5100 + 1900 + 400);
  assert.deepEqual(edited.save.now, [['A4 Paper', 3, 1700, ''], ['Books', 10, 190, 'A5'], ['Binding', 1, 400, '']]);
  assert.deepEqual(edited.lines.map((l) => l.change), ['Changed', 'Changed', 'New']);
  assert.equal(edited.save.change.deliveryDate, '2099-01-01');
  assert.ok(!('advancePayment' in edited.save.change) && !('status' in edited.save.change));
  const bigger = (await card('prepare_order_edit', { order: 'ORD-0022ONL', changes: [{ line: 1, remove: true }, { line: 2, quantity: 20, parts: [{ product_id: 'p1', quantity: 2 }] }] })).card;
  assert.deepEqual([bigger.total, bigger.save.change.products.length, bigger.save.change.products[0].productId], [3600, 1, 'calc_1']);
  assert.deepEqual((await card('prepare_order_edit', { order: 'ORD-0022ONL', remarks: 'Urgent' })).card.save, { orderId: 'o22', change: { remarks: 'Urgent' } });
  const lowered = (await card('prepare_order_edit', { order: 'ORD-0021ONL', changes: [{ line: 1, quantity: 1 }] })).card;
  assert.match(lowered.note, /INV-2026-00012 is corrected.*Rs 1,800 more/);
  await refused('prepare_order_edit', { order: 'ORD-0022ONL', changes: [{ line: 2, quantity: 20 }] }, /also give parts.*product_id p1/);
  await refused('prepare_order_edit', { order: 'ORD-0022ONL', changes: [{ line: 2, rate: 5 }] }, /parts and discount/);
  await refused('prepare_order_edit', { order: 'ORD-0022ONL', changes: [{ line: 3, quantity: 1 }] }, /no line 3.*1\) A4 Paper/);
  await refused('prepare_order_edit', { order: 'ORD-0023ONL', changes: [{ line: 1, quantity: 2 }] }, /whole price of Rs 400/);
  await refused('prepare_order_edit', { order: 'ORD-0023ONL', changes: [{ line: 1, remove: true }] }, /at least one/);
  await refused('prepare_order_edit', { order: 'ORD-0013ONL', remarks: 'x' }, /is Delivered/);
  await refused('prepare_order_edit', { order: 'ORD-0022ONL' }, /changes nothing/);

  // Invoices: from an order, on the bill that is still open, or without any order.
  const fresh = (await card('prepare_invoice', { orders: ['ORD-0023ONL'], discount: 50, due_date: '2099-01-01' })).card;
  assert.deepEqual([fresh.title, fresh.total, fresh.save.orderIds, fresh.save.change.discount], ['New invoice', 350, ['o23'], 50]);
  const joined = (await card('prepare_invoice', { orders: ['ORD-0022ONL'] })).card;
  assert.deepEqual(joined.save, { orderIds: ['o22'] });
  assert.match(joined.note, /INV-2026-00012 becomes Rs 9,500/);
  await refused('prepare_invoice', { orders: ['ORD-0022ONL'], discount: 50 }, /prepare_invoice_edit/);
  await refused('prepare_invoice', { orders: ['ORD-0021ONL'] }, /already on invoice INV-2026-00012/);
  await refused('prepare_invoice', { orders: ['ORD-0024ONL'] }, /cancelled/);
  await refused('prepare_invoice', { orders: ['ORD-0022ONL', 'ORD-0023ONL'] }, /different customers/);
  const loose = { customer_id: 'c1', lines: [{ product_id: 'p1', quantity: 2 }, { name: 'Board fitting', quantity: 1, rate: 1000 }], tax_percent: 10, discount: 60 };
  const bare = (await card('prepare_invoice', loose)).card;
  assert.deepEqual([bare.total, bare.save.body.tax, bare.save.body.subtotal, bare.save.body.paidAmount], [5000, 460, 4600, 0]);
  await refused('prepare_invoice', loose, /no access/, { role: 'Staff', permissions: ['assistant', 'orders'] });
  await refused('prepare_invoice', { ...loose, customer_id: 'c2' }, /blocked/);

  const changed = (await card('prepare_invoice_edit', { invoice: 'inv-2026-00012', changes: [{ line: 2, rate: 200 }], discount: 100, due_date: '2027-01-10' })).card;
  assert.deepEqual([changed.total, changed.paid, changed.save.change.dueDate, changed.save.change.items.length], [3700, 3800, '2027-01-10', 2]);
  assert.match(changed.note, /Rs 100 more/);
  assert.ok(!('paidAmount' in changed.save.change));
  assert.deepEqual((await card('prepare_invoice_edit', { invoice: 'INV-2026-00012', notes: 'Thanks' })).card.save, { invoiceId: 'inv1', change: { notes: 'Thanks' } });
  await refused('prepare_invoice_edit', { invoice: 'INV-2026-00012', changes: [{ line: 1, quantity: 1 }] }, /belongs to order ORD-0021ONL/);
  await refused('prepare_invoice_edit', { invoice: 'INV-2026-00012', discount: 5000 }, /cannot be more/);
  await refused('prepare_invoice_edit', { invoice: 'INV-2026-00011', notes: 'x' }, /cancelled/);
  await refused('prepare_invoice_edit', { invoice: 'INV-9', notes: 'x' }, /no invoice/);
  const bills = async (query, status) => {
    answers = [call('find_invoices', { query, status })];
    return (await assistantStep({ message: 'x' }, admin, context)).append[2].parts[0].functionResponse.response.output.invoices.map((inv) => inv.invoice);
  };
  assert.deepEqual(await bills('invoice 12'), ['INV-2026-00012']);
  assert.deepEqual(await bills('ORD-0021ONL', 'Open'), ['INV-2026-00012']);
  DATA['/orders'] = savedOrders;

  // An admin's word is done at once; staff check a card first.
  const staff = { name: 'Sana', role: 'Staff', permissions: ['assistant', 'orders'] };
  assert.equal((await card('prepare_order', { customer_id: 'c1', lines: line })).step.saveNow, true);
  assert.match(asked.at(-1).systemInstruction.parts[0].text, /your boss.*Being asked is the permission/s);
  assert.equal((await card('prepare_order', { customer_id: 'c1', lines: line }, staff)).step.saveNow, false);
  assert.doesNotMatch(asked.at(-1).systemInstruction.parts[0].text, /Being asked is the permission/);

  // Documents hold the ERP's figures; the AI is told only the totals.
  Object.assign(DATA, {
    '/payments': [{ date: '2026-12-02', customerName: 'Hamid', type: 'inflow', category: 'Invoice Payment', amount: 500 }, { date: '2026-12-03', customerName: 'Paper House', type: 'outflow', category: 'Purchase Payment', amount: 200 }, { date: '2026-12-03', type: 'adjustment', amount: 999 }],
    '/expenses': [{ date: '2026-12-04', category: 'Tea', amount: 50, approved: true, status: 'Approved' }, { date: '2026-11-04', category: 'Rent', amount: 900, approved: true, status: 'Approved' }],
    '/dashboard/stats': { totalOrders: 3, revenue: 300, cashIn: 500, cashOut: 200, expenses: 50, payables: 0, receivables: 900 },
    '/customers/c1/ledger': { statement: [{ date: '2026-11-01', particular: 'Invoice 1', debit: 1000, credit: 0, balance: 1000 }, { date: '2026-12-05', particular: 'Payment', debit: 0, credit: 100, balance: 900 }] },
  });
  const paper = async (input, user) => (await card('make_document', input, user)).card.save.doc;
  const totals = (doc) => Object.fromEntries(doc.totals.map((row) => [row.label, row.value]));
  assert.deepEqual(totals(await paper({ type: 'payments' })), { Entries: 2, Received: 500, 'Paid out': 200 });
  assert.deepEqual(totals(await paper({ type: 'expenses', from: '2026-12-01', to: '2026-12-31' })), { Entries: 1, Amount: 50 });
  assert.deepEqual(totals(await paper({ type: 'customer_statement', customer_id: 'c1', from: '2026-12-01' })), { Billed: 0, Paid: 100, 'Balance due': 900 });
  assert.equal((await paper({ type: 'customer_statement', customer_id: 'c1', from: '2026-12-01' })).sections[0].rows[0][4], 1000);
  assert.deepEqual(totals(await paper({ type: 'invoice', number: 'INV-2026-00012' })), { Total: 3900, Paid: 3800, 'Balance due': 100 });
  assert.deepEqual(totals(await paper({ type: 'stock' })).Value, 7500);
  assert.equal(totals(await paper({ type: 'business_report', from: '2026-12-01', to: '2026-12-31' })).Sales, 300);
  assert.equal((await paper({ type: 'letter', title: 'Notice', text: 'Office band rahega.' })).body, 'Office band rahega.');
  assert.ok(!JSON.stringify((await card('make_document', { type: 'payments' })).told).includes('Paper House'));
  DATA['/vendors/v1/statement'] = { statement: [{ date: '2026-11-01', particular: 'Bill PO-1', billed: 1000, paid: 0, balance: 1000 }, { date: '2026-12-05', particular: 'Payment for PO-1', billed: 0, paid: 400, balance: 600 }] };
  assert.deepEqual(totals(await paper({ type: 'vendor_statement', vendor_id: 'v1', from: '2026-12-01' })), { Purchases: 0, Paid: 400, 'We owe': 600 });
  await refused('make_document', { type: 'payments' }, /no access/, staff);
  await refused('make_document', { type: 'employees' }, /no access/, staff);
  await refused('make_document', { type: 'invoice', number: 'INV-1' }, /no invoice/);
  await refused('make_document', { type: 'expenses', query: 'nothing like it' }, /Nothing matches/);
  await refused('find_records', { kind: 'expenses' }, /no access/, staff);
  answers = [call('find_records', { kind: 'expenses', query: 'rent' })];
  assert.deepEqual((await assistantStep({ message: 'x' }, admin, context)).append[2].parts[0].functionResponse.response.output.totals, { Amount: 900 });

  // What an admin teaches is prepared as a card, and goes along with every later question.
  const taught = await card('prepare_lessons', { save: [{ topic: 'Offset printing', text: 'Plate Rs 700 each' }] });
  assert.deepEqual(taught.card.details, [{ label: 'Offset printing', value: 'Plate Rs 700 each' }]);
  lessons = changeLessons(lessons, taught.card.save, 'Owner');
  assert.equal(changeLessons(lessons, taught.card.save).length, 1, 'pressing Save twice keeps one');
  assert.match(JSON.stringify(asked.at(-1).systemInstruction), /None yet/);
  const better = await card('prepare_lessons', { save: [{ id: lessons[0].id, topic: 'Offset printing', text: 'Plate Rs 800 each' }] });
  assert.match(asked.at(-1).systemInstruction.parts[0].text, /Offset printing: Plate Rs 700 each/);
  assert.equal(changeLessons(lessons, better.card.save)[0].text, 'Plate Rs 800 each');
  assert.deepEqual(changeLessons(lessons, (await card('prepare_lessons', { forget: [lessons[0].id] })).card.save), []);
  await refused('prepare_lessons', { save: [{ id: 'made-up', topic: 'x', text: 'y' }] }, /no lesson/);
  await refused('prepare_lessons', { save: [{ topic: 'x', text: 'y'.repeat(1501) }] }, /Split/);
  await refused('prepare_lessons', { save: [{ topic: 'x', text: 'y' }] }, /no access/, { role: 'Staff', permissions: ['assistant', 'all'] });
  assert.throws(() => changeLessons([], { save: Array.from({ length: 50 }, (_, i) => ({ id: `l${i}`, topic: 'x', text: 'y'.repeat(1500) })) }), /full/);

  // An offset job is priced with the rates of the Cost Calculator; what the person states goes first.
  const calculator = { paper: [{ type: 'Paper Sheet', size: '20x30', gsm: '80', quality: 'normal', rate: 7600 }, { type: 'Paper Sheet', size: '20x30', gsm: '68', quality: 'good', rate: 3700 }], plates: { 1: 1200, 2: 2000, 4: 3000 }, profitPct: 0 };
  const price = async (change, rates = calculator, user = admin) => {
    answers = [call('prepare_costing', { job: 'Flyer', quantity: 1000, width: 5, height: 7.5, unit: 'inch', paper_type: 'Paper Sheet', sheet_size: '20 x 30', gsm: '80 GSM', colours: '4', sides: '1', ...change })];
    const step = await assistantStep({ message: 'x', calculator: rates }, user, context);
    return { card: step.cards[0], error: step.append[2].parts[0].functionResponse.response.error };
  };
  // 63 + 4 sheets of Rs 15.2, and plates.
  assert.deepEqual((await price({})).card.price, { cost: 4018.4, profitPct: undefined, customerRate: undefined, customerPerPiece: undefined });
  assert.deepEqual((await price({ profit_percent: 25 })).card.price, { cost: 4018.4, profitPct: 25, customerRate: 5023, customerPerPiece: 5.02 });
  assert.equal((await price({}, { ...calculator, profitPct: 25 })).card.price.customerRate, 5023);
  assert.equal((await price({ gsm: '68' })).card.save.form.paperQuality, 'good');
  assert.equal((await price({ gsm: '130', ream_rate: 10000, plate_cost: 2800, finishing: [{ process: 'lamination', basis: 'perPiece', amount: 2 }] })).card.price.cost, 1340 + 2800 + 2000);
  assert.match((await price({ gsm: '130' })).error, /no saved rate.*20x30 80 normal/);
  assert.match((await price({ width: 40 })).error, /does not fit/);
  assert.match((await price({}, null)).error, /Saved: none/);
  assert.match((await price({}, calculator, { role: 'Staff', permissions: ['assistant', 'orders'] })).error, /no access/);

  assert.equal(calculate('ceil(1000 / 8) * 1.05 * 12 + (4 * 700)'), 4375);
  assert.equal(calculate('ceil(1.1 * 10) - -2 × 3'), 17);
  for (const wrong of ['', '2 +', '1 / 0', '(2', '2 3', 'process.exit(1)', 'constructor(1)', '1.2.3']) assert.throws(() => calculate(wrong), undefined, wrong);
  await refused('calculate', { expression: '2 +' }, /could not be worked out/);

  // Tasks of everyone, for admins only. Every new one has a deadline that is still to come.
  Object.assign(DATA, {
    '/lab/people': [{ id: 'u1', name: 'Ahmed', role: 'Designer' }, { id: 'u2', name: 'Bilal' }],
    '/tasks': [
      { id: 't1', title: 'Logo', assigneeId: 'u1', assigneeName: 'Ahmed', status: 'Pending', priority: 'Medium', deadline: '2026-01-01' },
      { id: 't2', title: 'Banner', assigneeId: '', assigneeName: '', status: 'Pending', priority: 'Medium', deadline: '' },
      { id: 't3', title: 'Old', assigneeId: 'u1', assigneeName: 'Ahmed', status: 'Completed', priority: 'Medium', deadline: '2026-01-01' },
    ],
  });
  const tasksOf = async (input) => {
    answers = [call('find_tasks', input)];
    return (await assistantStep({ message: 'x' }, admin, context)).append[2].parts[0].functionResponse.response.output;
  };
  assert.deepEqual((await tasksOf({ state: 'late' })).tasks.map((t) => t.id), ['t1']);
  assert.deepEqual((await tasksOf({ state: 'without_deadline' })).tasks.map((t) => t.id), ['t2']);
  assert.deepEqual((await tasksOf({})).people[0], { id: 'u1', name: 'Ahmed', role: 'Designer', open_tasks: 1, late_tasks: 1 });
  const given = await card('prepare_tasks', { tasks: [{ title: 'Flex design', person: 'u1', deadline: '2099-01-05', time: '17:00' }, { title: 'Call paper house', deadline: '2099-01-06', priority: 'Urgent' }] });
  assert.deepEqual(given.card.save.items.map((t) => [t.assigneeName, t.deadline, t.priority]), [['Ahmed', '2099-01-05T17:00', 'Medium'], ['', '2099-01-06', 'Urgent']]);
  assert.ok(given.card.save.items.every((t) => /^task_\d+_\d+_\d+$/.test(t.id)), 'the server keeps this id');
  assert.notEqual(given.card.save.items[0].id, given.card.save.items[1].id);
  const retimed = await card('prepare_task_edit', { changes: [{ task: 't1', deadline: '2099-01-05' }, { task: 't2', person: 'u2', deadline: '2099-01-05', time: '09:30' }] });
  assert.deepEqual(retimed.card.save.items, [{ id: 't1', change: { deadline: '2099-01-05' } }, { id: 't2', change: { assigneeId: 'u2', assigneeName: 'Bilal', deadline: '2099-01-05T09:30' } }]);
  await refused('prepare_tasks', { tasks: [{ title: 'x', deadline: '2026-01-01' }] }, /already passed/);
  await refused('prepare_tasks', { tasks: [{ title: 'x' }] }, /YYYY-MM-DD/);
  await refused('prepare_tasks', { tasks: [{ title: 'x', deadline: '2099-01-01', time: '5pm' }] }, /HH:MM/);
  await refused('prepare_tasks', { tasks: [{ title: 'x', person: 'Ahmed', deadline: '2099-01-01' }] }, /no person/);
  await refused('prepare_task_edit', { changes: [{ task: 't1' }] }, /what changes/);
  for (const tool of ['find_tasks', 'prepare_tasks', 'prepare_task_edit']) await refused(tool, {}, /no access/, { role: 'Staff', permissions: ['assistant', 'all', 'tasks'] });

  // The boss hears of late work with the first question of a chat, staff never.
  const lateContext = { ...context, lateTasks: async () => [DATA['/tasks'][0]] };
  for (const [who, hears] of [[admin, true], [{ role: 'Staff', permissions: ['assistant'] }, false]]) {
    answers = [say('ok')];
    await assistantStep({ message: 'x' }, who, lateContext);
    assert.equal(/past their deadline: 1. .{1,3}Logo/.test(JSON.stringify(asked.at(-1).contents)), hears);
  }

  await refused('prepare_stock_count', { items: [{ product_id: 'p1', new_quantity: 3 }] }, /Inventory Mode/);
  countAllowed = true;
  assert.deepEqual((await card('prepare_stock_count', { items: [{ product_id: 'p1', new_quantity: 0 }] })).card.save, { items: [{ productId: 'p1', stock: 0 }] });
  await refused('prepare_products', { items: [{ name: 'a4 paper', type: 'Product', price: 1 }] }, /already in the catalogue/);
  assert.equal((await card('prepare_products', { items: [{ name: 'Mug', type: 'Product', price: 450 }] })).card.save.items[0].body.showOnWebsite, false);

  // Two calls in one answer are answered together, in order, each with its own card.
  answers = [answer('STOP', ...['Cup', 'Pen'].map((name) => ({ functionCall: { name: 'prepare_products', args: { items: [{ name, type: 'Product', price: 1 }] } } })))];
  const two = await assistantStep({ message: 'x' }, admin, context);
  assert.deepEqual(two.append[2].parts.map((p) => p.functionResponse.response.output.card.lines[0].name), ['Cup', 'Pen']);
  assert.notEqual(two.cards[0].id, two.cards[1].id);

  // Gemini's signed turn and the id of its call go back exactly as they came.
  answers = [call('find_customers', { query: '03001234567' }), say('Rs 900')];
  const first = await assistantStep({ message: 'udhaar?', images: ['data:image/png;base64,AAAA'], saved: ['Order ORD-1 was saved.'] }, admin, context);
  assert.equal(first.append[2].parts[0].functionResponse.response.output.customers[0].owes, 900);
  const second = await assistantStep({ history: first.append }, admin, context);
  assert.deepEqual([second.done, second.reply], [true, 'Rs 900']);
  const [a, b] = asked.slice(-2);
  assert.deepEqual(b.contents.slice(0, a.contents.length), a.contents);
  assert.deepEqual(b.contents[1].parts, [{ functionCall: { id: 'call_find_customers', name: 'find_customers', args: { query: '03001234567' } }, thoughtSignature: 'signed' }]);
  assert.deepEqual([b.contents[2].role, b.contents[2].parts[0].functionResponse.id], ['user', 'call_find_customers']);
  assert.deepEqual(a.contents[0].parts[0], { inlineData: { mimeType: 'image/png', data: 'AAAA' } });
  assert.match(JSON.stringify(a.contents), /\[ERP\] Order ORD-1 was saved/);
  assert.equal(a.url, '/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(a.key, 'test-key');
  await assert.rejects(assistantStep({ history: [{ role: 'assistant', content: [] }] }, admin, context), /new chat/);

  // A busy moment, a broken call and an empty answer are each asked once more.
  for (const bad of [{ status: 503, error: { message: 'overloaded' } }, answer('MALFORMED_FUNCTION_CALL'), answer('STOP')]) {
    answers = [bad, say('ok')];
    assert.equal((await assistantStep({ message: 'x' }, admin, context)).reply, 'ok');
  }

  // A wrong key must not look like the staff member's own session ending.
  const problem = async (reply, why) => {
    answers = [reply];
    await assert.rejects(assistantStep({ message: 'x' }, admin, context), (e) => e.statusCode === 503 && why.test(e.message));
  };
  await problem({ status: 401, error: { message: 'no' } }, /API key/);
  await problem({ status: 400, error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } }, /API key/);
  await problem({ status: 402, error: { message: 'no credit' } }, /credit/);
  await problem({ status: 429, error: { message: 'quota' } }, /limit/);
  answers = [{ promptFeedback: { blockReason: 'SAFETY' } }];
  await assert.rejects(assistantStep({ message: 'x' }, admin, context), /could not help/);
  // A call cut off half way is not run and not kept.
  answers = [answer('MAX_TOKENS', { functionCall: { name: 'prepare_order', args: {} } })];
  await assert.rejects(assistantStep({ message: 'x' }, admin, context), /no answer/);

  gemini.close();
  console.log('assistant ok');
})().catch((err) => { console.error(err); process.exit(1); });
