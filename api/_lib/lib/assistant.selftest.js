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
  '/purchases': [{ vendorId: 'v1', vendorInvoiceNumber: 'B-7', poNumber: 'PO-1', status: 'Received' }],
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
  assert.deepEqual(toolsFor({ role: 'Staff', permissions: ['assistant', 'orders'] }).map((t) => t.name), ['find_products', 'find_customers', 'find_orders', 'calculate', 'prepare_order', 'prepare_order_status']);

  const card = async (name, input, user = admin) => {
    answers = [call(name, input)];
    const step = await assistantStep({ message: 'x' }, user, context);
    assert.equal(step.done, false);
    return { card: step.cards[0], told: step.append[2].parts[0].functionResponse, step };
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
  await refused('prepare_order_status', { order: 'ORD-0012ONL', status: 'Delivered' }, /no invoice/);
  await refused('prepare_order_status', { order: 'ORD-0013ONL', status: 'Printing' }, /is Delivered/);
  await refused('prepare_order_status', { order: 'Ali', status: 'Printing' }, /no order/);
  await refused('prepare_order_status', { order: 'ORD-0014ONL', status: 'Printing' }, /no access/, { role: 'Staff', permissions: ['assistant', 'warehouse'] });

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
