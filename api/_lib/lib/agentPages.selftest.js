const assert = require('node:assert/strict');
const http = require('node:http');

// Never the real database.
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_API_KEY = 'test';
process.env.ERP_CACHE_DIR = 'off';
process.env.CORS_ORIGINS = 'https://erp.amzprints.com';

const express = require('express');
const { agentPages } = require('./agentPages');
const app = require('../app');

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve([server, `http://127.0.0.1:${server.address().port}`]));
});

const PRODUCTS = [
  { id: 'p1', name: ' Flex Banner', category: 'Banners', effectivePrice: 125, unit: 'per sq ft', designer: 'secret' },
  { id: 'p2', name: 'Rubber Stamp', category: 'Stamps', effectivePrice: 0 },
];
async function readPublic(path) {
  if (path === '/public/products') return { products: PRODUCTS };
  if (path === '/public/track/24ABC-1') return { id: 'order_1', trackingNumber: '24ABC-1', status: 'Printing', customerName: 'Private Person', products: [], timeline: [] };
  if (path === '/public/track/BROKEN') throw new Error('table orders exploded');
  throw Object.assign(new Error('Order not found'), { statusCode: 404 });
}

(async () => {
  const [real, base] = await listen(app);
  const get = (path, headers = {}, more = {}) => fetch(base + path, { headers, ...more });

  // The ERP contract is unchanged.
  const erp = await get('/?path=/orders', { Accept: 'text/html' });
  assert.equal(erp.status, 200);
  assert.equal((await erp.json())._status, 401);
  for (const path of ['/robots.txt?path=/health', '/mcp?path=/health', '/health', '/api/health', '/api']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.equal((await res.json()).service, 'amz-erp-api', path);
  }
  const health = await get('/', { Accept: 'application/json, text/plain, */*' });
  assert.equal((await health.json()).ok, true, 'JSON clients still get the health answer at /');

  // Homepage.
  for (const accept of ['*/*', 'text/html,application/xhtml+xml,*/*;q=0.8']) {
    const home = await get('/', { Accept: accept });
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(home.headers.get('link'), /llms\.txt/);
    assert.match(home.headers.get('vary'), /Accept(,|$)/);
    const html = await home.text();
    assert.equal(html.match(/<h1[ >]/g).length, 1);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]+">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/api\.amzprints\.com\/">/);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
    const org = graph[0];
    assert.ok(org.name && org.url && org.telephone && org.address && org.sameAs.length);
  }
  const markdown = await get('/', { Accept: 'text/markdown, text/plain;q=0.5' });
  assert.match(markdown.headers.get('content-type'), /text\/markdown/);
  assert.match(await markdown.text(), /^# /);

  // Files for crawlers, and real 404s.
  const robots = await (await get('/robots.txt')).text();
  assert.match(robots, /^Content-Signal: /m);
  assert.match(robots, /^Sitemap: https:\/\/api\.amzprints\.com\/sitemap\.xml$/m);
  assert.match(await (await get('/sitemap.xml')).text(), /<urlset[\s\S]*<loc>https:\/\/api\.amzprints\.com\/<\/loc><lastmod>\d{4}-\d\d-\d\d</);
  assert.match(await (await get('/llms.txt')).text(), /^# [\s\S]*\n> [\s\S]*\]\(https:\/\//);
  assert.equal((await get('/no-such-page')).status, 404);

  // MCP over the real app: the card's endpoint exists, and foreign websites are refused.
  const card = await (await get('/.well-known/mcp/server-card.json')).json();
  assert.ok(card.name && card.version && card.capabilities.tools);
  assert.equal(card.transport.endpoint, 'https://api.amzprints.com/mcp');
  const post = (url, body, headers = {}) => fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await get('/mcp')).status, 405);
  assert.equal((await post(base, { jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://evil.example' })).status, 403);
  real.close();

  // MCP tools over made-up data.
  const fake = express().use(express.json()).use(agentPages(readPublic));
  const [stub, url] = await listen(fake);
  const rpc = async (method, params) => (await post(url, { jsonrpc: '2.0', id: 7, method, params })).json();
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  assert.equal((await post(url, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.deepEqual((await rpc('tools/list')).result.tools.map((t) => t.name), ['search_products', 'track_order']);
  assert.equal((await rpc('nope')).error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'nope' })).error.code, -32602);

  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
  const banners = JSON.parse((await tool('search_products', { query: 'BANNER flex' })).content[0].text);
  assert.equal(banners.total, 1);
  assert.equal(banners.products[0].price, 125);
  assert.ok(!('designer' in banners.products[0]), 'only the listed fields leave');
  const all = JSON.parse((await tool('search_products', { limit: 1 })).content[0].text);
  assert.deepEqual([all.total, all.products.length], [2, 1]);

  const order = (await tool('track_order', { tracking_id: '24ABC-1' })).content[0].text;
  assert.match(order, /Printing/);
  assert.doesNotMatch(order, /Private Person|order_1/);
  assert.equal((await tool('track_order', { tracking_id: 'missing' })).isError, true);
  assert.equal((await tool('track_order', { tracking_id: '../orders' })).isError, true);
  const logged = console.error;
  console.error = () => {};
  const broken = await tool('track_order', { tracking_id: 'BROKEN' });
  console.error = logged;
  assert.equal(broken.isError, true);
  assert.doesNotMatch(broken.content[0].text, /orders exploded/);
  stub.close();

  console.log('agentPages ok');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
