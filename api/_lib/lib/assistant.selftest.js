/** The assistant against a stand-in for Claude: what is sent, what is checked, and that nothing is saved. */
const assert = require('node:assert/strict');
const http = require('node:http');

const asked = [];
let answers = [];
const claude = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    asked.push(JSON.parse(raw));
    const { status = 200, ...answer } = answers.shift();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { id: 'msg', type: 'message', role: 'assistant', model: 'test', usage: {}, ...answer } : answer));
  });
});
const call = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: `call_${name}`, name, input }] });
const say = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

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
  '/orders': [],
};
let countAllowed = false;
const context = { read: async (path) => DATA[path], stockCountAllowed: async () => countAllowed };
const admin = { name: 'Owner', role: 'Admin', permissions: [] };

(async () => {
  await new Promise((resolve) => { claude.listen(0, '127.0.0.1', resolve); });
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${claude.address().port}`;
  delete process.env.ANTHROPIC_API_KEY;
  const { assistantStep, assistantStatus, toolsFor } = require('./assistant');

  assert.deepEqual(assistantStatus(admin), { configured: false, allowed: true });
  await assert.rejects(assistantStep({ message: 'hi' }, admin, context), /not set up/);
  process.env.ANTHROPIC_API_KEY = 'test-key';
  await assert.rejects(assistantStep({ message: 'hi' }, { role: 'Staff', permissions: ['orders'] }, context), (e) => e.statusCode === 403);

  // Staff are offered only the tools of the screens they may open.
  assert.deepEqual(toolsFor({ role: 'Staff', permissions: ['assistant', 'orders'] }).map((t) => t.name), ['find_products', 'find_customers', 'find_orders', 'prepare_order']);

  const card = async (name, input, user = admin) => {
    answers = [call(name, input)];
    const step = await assistantStep({ message: 'x' }, user, context);
    assert.equal(step.done, false);
    return { card: step.cards[0], told: step.append[2].content[0], step };
  };
  const refused = async (name, input, why, user) => {
    const { card: none, told } = await card(name, input, user);
    assert.equal(none, undefined);
    assert.equal(told.is_error, true);
    assert.match(told.content, why);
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
  assert.ok(!order.told.content.includes('"save"'), 'Claude is told what the card shows, not the saved row');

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

  await refused('prepare_stock_count', { items: [{ product_id: 'p1', new_quantity: 3 }] }, /Inventory Mode/);
  countAllowed = true;
  assert.deepEqual((await card('prepare_stock_count', { items: [{ product_id: 'p1', new_quantity: 0 }] })).card.save, { items: [{ productId: 'p1', stock: 0 }] });
  await refused('prepare_products', { items: [{ name: 'a4 paper', type: 'Product', price: 1 }] }, /already in the catalogue/);
  assert.equal((await card('prepare_products', { items: [{ name: 'Mug', type: 'Product', price: 450 }] })).card.save.items[0].body.showOnWebsite, false);

  // The next request repeats the conversation exactly, so Claude's earlier thinking stays valid.
  answers = [call('find_customers', { query: '03001234567' }), say('Rs 900')];
  const first = await assistantStep({ message: 'udhaar?', images: ['data:image/png;base64,AAAA'], saved: ['Order ORD-1 was saved.'] }, admin, context);
  assert.equal(JSON.parse(first.append[2].content[0].content).customers[0].owes, 900);
  const second = await assistantStep({ history: first.append }, admin, context);
  assert.deepEqual([second.done, second.reply], [true, 'Rs 900']);
  const [a, b] = asked.slice(-2);
  assert.deepEqual(b.messages.slice(0, a.messages.length), a.messages);
  assert.deepEqual([b.system, b.tools], [a.system, a.tools]);
  assert.match(JSON.stringify(a.messages), /\[ERP\] Order ORD-1 was saved/);

  // Thinking from before an ERP update is refused by the API: it is asked again without it.
  answers = [{ status: 400, type: 'error', error: { type: 'invalid_request_error', message: 'Invalid `signature` in `thinking` block.' } }, say('ok')];
  assert.equal((await assistantStep({ history: first.append }, admin, context)).reply, 'ok');
  assert.ok(!JSON.stringify(asked.at(-1).messages).includes('"thinking"'));

  // A wrong key must not look like the staff member's own session ending.
  answers = [{ status: 401, type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }];
  await assert.rejects(assistantStep({ message: 'x' }, admin, context), (e) => e.statusCode === 503 && /API key/.test(e.message));
  // A call cut off half way is not run and not kept.
  answers = [{ ...call('prepare_order', {}), stop_reason: 'max_tokens' }];
  await assert.rejects(assistantStep({ message: 'x' }, admin, context), /no answer/);

  claude.close();
  console.log('assistant ok');
})().catch((err) => { console.error(err); process.exit(1); });
