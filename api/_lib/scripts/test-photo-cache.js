/** Runs the real API routes and Supabase client against a made-up REST server, and counts what is read. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PHOTO = `data:image/png;base64,${'A'.repeat(100000)}`;
const OTHER = `data:image/png;base64,${'B'.repeat(100000)}`;
const product = (id) => ({ id, name: `Card ${id}`, description: 'Good card', images: [PHOTO], show_on_website: true, stock: 5, status: 'Active', created_at: '2026-12-01' });
const tables = {
  products: Array.from({ length: 30 }, (_, i) => product(`p${i}`)),
  customers: [{ id: 'c1', name: 'Shop', phone: '0300', photo: PHOTO, notes: 'Regular' }],
  users: [{ id: 'u1', username: 'boss', password: 'secret-1', role: 'Admin', status: 'Active' }],
  settings: [{ key: 'company', value: { name: 'AMZ' } }],
};
let sent = 0;
let down = false;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const table = url.pathname.split('/').pop();
  let text = '';
  req.on('data', (part) => { text += part; });
  req.on('end', () => {
    const reply = (status, value) => {
      const body = JSON.stringify(value);
      sent += body.length;
      res.writeHead(status, { 'content-type': 'application/json' }).end(body);
    };
    if (down) return reply(402, { message: 'exceed_egress_quota' });
    const rows = tables[table] || (tables[table] = []);
    const id = url.searchParams.get('id') || '';
    const match = rows.filter((row) => (id.startsWith('eq.') ? row.id === id.slice(3)
      : !id.startsWith('in.') || id.slice(4, -1).split(',').includes(row.id)));
    const body = text ? JSON.parse(text) : null;
    if (req.method === 'PATCH') match.forEach((row) => Object.assign(row, body));
    if (req.method === 'POST') rows.push(...[].concat(body));
    if (req.method === 'DELETE') tables[table] = rows.filter((row) => !match.includes(row));
    const columns = (url.searchParams.get('select') || '*').split(',');
    // The live table lacks columns the code knows, as has happened before.
    const unknown = table === 'products' && ['image', 'track_inventory'].find((c) => columns.includes(c));
    if (unknown) return reply(400, { code: '42703', message: `column products.${unknown} does not exist` });
    // Supabase never answers with more than 1000 rows.
    const from = Number(url.searchParams.get('offset') || 0);
    const page = match.slice(from, from + Math.min(1000, Number(url.searchParams.get('limit') || 1000)));
    const out = req.method === 'DELETE' ? [] : (req.method === 'POST' ? [].concat(body) : page);
    return reply(200, columns[0] === '*' ? out : out.map((row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))));
  });
});

async function run() {
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-test-'));
  Object.assign(process.env, { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_API_KEY: 'k', ERP_CACHE_DIR: dir });

  /** A server that was just started: nothing in memory, only the files. */
  const start = () => {
    Object.keys(require.cache).filter((file) => file.includes(`${path.sep}_lib${path.sep}`) && file !== __filename)
      .forEach((file) => delete require.cache[file]);
    const { dispatch } = require('../routes/dispatch');
    const memory = require('../lib/memoCache');
    let token = '';
    const call = async (method, apiPath, body = {}) => {
      const headers = {};
      let answer;
      const res = { statusCode: 200, headersSent: false, setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, json(v) { answer = v; return this; }, end(v) { answer = v; return this; }, send(v) { answer = v; return this; } };
      await dispatch({ method, query: { path: apiPath, token }, headers: {}, body, path: '/' }, res);
      return { ...answer, list: Array.isArray(answer) ? answer : answer?.products, headers };
    };
    return { call, memory, login: async () => { token = (await call('POST', '/auth/login', { username: 'boss', password: 'secret-1' })).token; assert.ok(token); } };
  };
  const measure = async (work) => { const before = sent; const value = await work(); return [sent - before, value]; };

  let api = start();
  await api.login();
  const [first, shop] = await measure(() => api.call('GET', '/public/products'));
  assert.equal(shop.list.length, 30);
  assert.equal(shop.list[0].image, PHOTO);
  assert.ok(first > 3e6);

  // Later page views, and a restart, read no photo again.
  api.memory.clearCache();
  const [later, again] = await measure(() => api.call('GET', '/public/products'));
  assert.ok(later < 60000, `read ${later} bytes`);
  assert.deepEqual(again.list, shop.list);
  api = start();
  await api.login();
  const [restarted] = await measure(() => api.call('GET', '/public/products'));
  assert.ok(restarted < 60000, `read ${restarted} bytes`);

  // A changed photo shows at once and only that product is read.
  const [edit] = await measure(async () => {
    await api.call('PUT', '/products/p3', { name: 'Card p3', description: 'Good card', image: OTHER, images: [OTHER], showOnWebsite: true });
    const list = (await api.call('GET', '/products')).list;
    assert.equal(list.find((p) => p.id === 'p3').image, OTHER);
    assert.equal(list.find((p) => p.id === 'p4').image, PHOTO);
  });
  assert.ok(edit < 1e6, `read ${edit} bytes`);
  await api.call('DELETE', '/products/p5');
  assert.equal((await api.call('GET', '/products')).list.length, 29);
  await api.call('POST', '/products', { id: 'p99', name: 'New', description: 'New card', image: OTHER, images: [OTHER], showOnWebsite: true });
  assert.equal((await api.call('GET', '/products')).list.find((p) => p.id === 'p99').image, OTHER);
  assert.ok(tables.products.every((row) => row.show_on_website !== false), 'no product may be hidden by a missing photo');

  // Customers: photo and notes stay right.
  assert.equal((await api.call('GET', '/customers')).list[0].photo, PHOTO);
  await api.call('PUT', '/customers/c1', { name: 'Shop', phone: '0300', notes: 'Changed' });
  api.memory.clearCache();
  assert.equal((await api.call('GET', '/customers')).list[0].notes, 'Changed');

  // Purchase orders: the list never carries pictures, and reads them once.
  tables.purchases = Array.from({ length: 5 }, (_, i) => ({ id: `u${i}`, purchase_no: `PO-${i}`, status: 'Draft', items: [{ name: 'Paper', quantity: 2, rate: 5, imageId: 'img1', image: PHOTO }] }));
  assert.equal((await api.call('GET', '/purchases')).list[4].items[0].imageId, 'img1');
  assert.ok((await measure(() => api.call('GET', '/purchases')))[0] < 10000);
  await api.call('PUT', '/purchases/u1', { poNumber: 'PO-1', status: 'Draft', items: [{ name: 'Card', quantity: 3, rate: 5, imageId: 'img1' }] });
  assert.equal((await api.call('GET', '/purchases')).list.find((p) => p.id === 'u1').items[0].name, 'Card');
  assert.equal(tables.purchases[1].items[0].image, PHOTO);

  // Settings are kept, but a save shows at once.
  await api.call('GET', '/settings');
  assert.equal((await measure(() => api.call('GET', '/public/branding')))[0], 0);

  // Past 1000 products every one still has its photo, so none is hidden from the website.
  const few = tables.products;
  tables.products = [...few, ...Array.from({ length: 1200 }, (_, i) => ({ ...product(`q${i}`), images: ['https://x.test/q.png'] }))];
  api.memory.clearCache();
  const many = await api.call('GET', '/public/products');
  assert.equal(many.list.length, 1230);
  assert.ok(many.list.every((row) => row.image));
  assert.ok(tables.products.every((row) => row.show_on_website));
  tables.products = few;
  api.memory.clearCache();

  // Database refuses everything: the shop stays open on the last good list, and the answer is not kept.
  await api.call('GET', '/public/products');
  down = true;
  api = start();
  const closed = await api.call('GET', '/public/products');
  assert.equal(closed.list.length, 30);
  assert.equal(closed.headers['cache-control'], undefined);
  assert.equal(tables.products.length, 30);

  server.close();
  server.closeAllConnections();
  fs.rmSync(dir, { recursive: true });
  console.log('photo cache ok');
}
run().catch((error) => { console.error(error); process.exit(1); });
