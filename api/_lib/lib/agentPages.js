/**
 * What api.amzprints.com shows to people, search engines and AI agents:
 * the homepage (HTML and Markdown), robots.txt, sitemap.xml, llms.txt,
 * the MCP server card, and a small read-only MCP server at /mcp.
 *
 * None of this touches the ERP contract: any request with `?path=` skips
 * this router and goes to dispatch, exactly as before.
 */
const fs = require('fs');
const express = require('express');
const { isAllowedOrigin, parseOrigins } = require('./corsOrigins');

const API = 'https://api.amzprints.com';
const SITE = 'https://amzprints.com';
const VERSION = '1.0.0';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'];

/** Hosting writes this file on every deploy, so its date is the date the pages last changed. */
const UPDATED = fs.statSync(__filename).mtime.toISOString().slice(0, 10);

/** Same details as amzprints.com/contact/. Change both together. */
const BUSINESS = {
  name: 'Amazon Printings',
  legalName: 'Amazon Printings (Pvt) Ltd',
  phone: '+923276650001',
  phoneText: '+92 327 6650001',
  email: 'info@amzprints.com',
  profiles: [
    'https://www.facebook.com/amazonprintings/',
    'https://www.instagram.com/amazonprintings/',
    'https://www.tiktok.com/@amazonprintings',
  ],
};

const TITLE = 'Amazon Printings API: product catalogue and order tracking';
const DESCRIPTION = 'Public API of Amazon Printings, a printing and advertising company in Mandi Bahauddin, Pakistan. Search products and prices, or track an order.';
const ABOUT = 'Amazon Printings is a printing and advertising company on King Road, Mandi Bahauddin, with a branch in Johar Town, Lahore. We print visiting cards, banners, sign boards, stamps, photo prints, T-shirts, packaging and personalised gifts.';
const PURPOSE = 'This address is the API behind our website and our staff system. Two things here are open to everyone: the product catalogue and order tracking. Everything else needs a staff or customer login. To place an order, use the shop or contact us.';

const ENDPOINTS = [
  ['Product catalogue', '/?path=/public/products', 'every product listed on our website, with prices in Pakistani rupees (JSON)'],
  ['Track an order', '/?path=/public/track/YOUR-TRACKING-ID', 'order status and progress, using the tracking ID on your slip or message (JSON)'],
  ['MCP server', '/mcp', 'the same two lookups as tools for AI agents (Streamable HTTP, POST only, no login)'],
];

const LINKS = [
  ['Shop', '/products/', 'browse and order products'],
  ['Pricing', '/pricing/', 'price list'],
  ['Services', '/services/', 'what we print and make'],
  ['Track order', '/track-order/', 'order tracking page'],
  ['About', '/about/', 'who we are'],
  ['Contact', '/contact/', 'phone, WhatsApp, email, address and opening hours'],
  ['Privacy policy', '/privacy/', 'how we handle personal data'],
  ['Our policy', '/our-policy/', 'terms for orders'],
];

const TOOLS = [
  {
    name: 'search_products',
    description: 'Search the Amazon Printings product catalogue. Returns names, categories, units and prices in Pakistani rupees (PKR).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for in the product name, category or description. Leave out to list all products.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Most products to return.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'track_order',
    description: 'Get the status and progress of an Amazon Printings order from its tracking ID.',
    inputSchema: {
      type: 'object',
      properties: {
        tracking_id: { type: 'string', pattern: '^[A-Za-z0-9-]{1,80}$', description: 'The tracking ID printed on the slip or sent in the order message.' },
      },
      required: ['tracking_id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** JSON that is safe inside a <script> element. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': ['Organization', 'LocalBusiness'],
      '@id': `${SITE}/#organization`,
      name: BUSINESS.name,
      legalName: BUSINESS.legalName,
      url: `${SITE}/`,
      description: ABOUT,
      telephone: BUSINESS.phone,
      email: BUSINESS.email,
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'King Road',
        addressLocality: 'Mandi Bahauddin',
        addressRegion: 'Punjab',
        addressCountry: 'PK',
      },
      openingHoursSpecification: {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        opens: '09:00',
        closes: '20:00',
      },
      sameAs: BUSINESS.profiles,
    },
    {
      '@type': 'WebSite',
      '@id': `${API}/#website`,
      name: 'Amazon Printings API',
      url: `${API}/`,
      publisher: { '@id': `${SITE}/#organization` },
    },
    {
      '@type': 'WebAPI',
      '@id': `${API}/#api`,
      name: 'Amazon Printings API',
      description: DESCRIPTION,
      url: `${API}/`,
      documentation: `${API}/llms.txt`,
      provider: { '@id': `${SITE}/#organization` },
    },
  ],
};

/** Runs in the browser. Offers the MCP tools to an in-browser agent, where the browser supports it. */
function registerWebTools(tools) {
  const context = document.modelContext || navigator.modelContext;
  if (!context || typeof context.registerTool !== 'function') return;
  tools.forEach((tool) => {
    context.registerTool({
      ...tool,
      async execute(input) {
        const response = await fetch('/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool.name, arguments: input || {} } }),
        });
        const answer = await response.json();
        if (answer.error) throw new Error(answer.error.message);
        return answer.result;
      },
    });
  });
}

function homeHtml() {
  const list = (rows, base) => rows
    .map(([name, path, note]) => `<li><a href="${escapeHtml(base + path)}">${escapeHtml(name)}</a>: ${escapeHtml(note)}</li>`)
    .join('\n');
  const endpoints = ENDPOINTS
    .map(([name, path, note]) => `<li><strong>${escapeHtml(name)}</strong>: ${escapeHtml(note)}<br><code>${escapeHtml(API + path)}</code></li>`)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(TITLE)}</title>
<meta name="description" content="${escapeHtml(DESCRIPTION)}">
<link rel="canonical" href="${API}/">
<link rel="alternate" type="text/markdown" href="${API}/index.md">
<script type="application/ld+json">${scriptJson(STRUCTURED_DATA)}</script>
<style>
body{font:16px/1.6 system-ui,sans-serif;max-width:44rem;margin:0 auto;padding:2rem 1rem;color:#1c1c1c;background:#fff}
code{overflow-wrap:anywhere}
a{color:#0b57a4}
li{margin:.4rem 0}
</style>
</head>
<body>
<main>
<h1>Amazon Printings API</h1>
<p>${escapeHtml(ABOUT)}</p>
<p>${escapeHtml(PURPOSE)}</p>
<h2>Open endpoints</h2>
<ul>
${endpoints}
</ul>
<h2>Our website</h2>
<ul>
${list(LINKS, SITE)}
</ul>
<h2>Contact</h2>
<address>
<p>${escapeHtml(BUSINESS.legalName)}<br>King Road, Mandi Bahauddin, Punjab, Pakistan</p>
<p>Phone and WhatsApp: <a href="tel:${BUSINESS.phone}">${BUSINESS.phoneText}</a><br>
Email: <a href="mailto:${BUSINESS.email}">${BUSINESS.email}</a><br>
Open Monday to Saturday, 9:00 am to 8:00 pm</p>
</address>
</main>
<script>(${registerWebTools})(${scriptJson(TOOLS)});</script>
</body>
</html>
`;
}

/** The homepage as Markdown. It also serves as llms.txt, which has the same shape. */
function homeMarkdown() {
  return `# Amazon Printings API

> ${DESCRIPTION}

${ABOUT}

${PURPOSE}

## Open endpoints

${ENDPOINTS.map(([name, path, note]) => `- [${name}](${API}${path}): ${note}`).join('\n')}

## Our website

${LINKS.map(([name, path, note]) => `- [${name}](${SITE}${path}): ${note}`).join('\n')}

## Contact

- Phone and WhatsApp: [${BUSINESS.phoneText}](tel:${BUSINESS.phone})
- Email: [${BUSINESS.email}](mailto:${BUSINESS.email})
- Address: King Road, Mandi Bahauddin, Punjab, Pakistan
- Open Monday to Saturday, 9:00 am to 8:00 pm
`;
}

const ROBOTS = `User-agent: *
Content-Signal: search=yes, ai-train=no
Allow: /

Sitemap: ${API}/sitemap.xml
`;

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${API}/</loc><lastmod>${UPDATED}</lastmod></url>
  <url><loc>${API}/llms.txt</loc><lastmod>${UPDATED}</lastmod></url>
</urlset>
`;

const SERVER_INFO = { name: 'amazon-printings', title: 'Amazon Printings', version: VERSION };

const SERVER_CARD = {
  ...SERVER_INFO,
  serverInfo: SERVER_INFO,
  description: 'Read-only tools: search the product catalogue and track an order.',
  protocolVersion: PROTOCOLS[0],
  documentationUrl: `${API}/llms.txt`,
  transport: { type: 'streamable-http', endpoint: `${API}/mcp` },
  capabilities: { tools: {} },
  authentication: { required: false },
  tools: TOOLS,
};

/** Tool answers. `readPublic(path)` returns the JSON body of a public route, or throws with its statusCode. */
async function callTool(name, args, readPublic) {
  if (name === 'search_products') {
    const words = String(args.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const limit = Math.min(50, Math.max(1, Math.trunc(Number(args.limit)) || 10));
    const answer = await readPublic('/public/products');
    const found = answer.products.filter((p) => {
      const text = `${p.name} ${p.category} ${p.description}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    return {
      total: found.length,
      currency: 'PKR',
      products: found.slice(0, limit).map((p) => ({
        id: p.id,
        name: String(p.name || '').trim(),
        category: p.category || '',
        price: Number(p.effectivePrice) > 0 ? Number(p.effectivePrice) : null,
        unit: p.unit || '',
        minQuantity: p.minQuantity || null,
        description: p.description || '',
      })),
    };
  }

  const code = String(args.tracking_id ?? '').trim();
  if (!/^[a-z0-9-]{1,80}$/i.test(code)) return { refused: 'Give the tracking ID from the slip or message: letters, numbers and dashes only.' };
  let order;
  try {
    order = await readPublic(`/public/track/${encodeURIComponent(code)}`);
  } catch (err) {
    if (err.statusCode === 404) return { refused: `No order found for tracking ID ${code}.` };
    throw err;
  }
  // Never the customer's name or internal order details.
  return {
    trackingId: order.trackingNumber,
    status: order.status,
    cancelled: order.cancelled,
    products: order.products,
    timeline: order.timeline,
  };
}

/** Answers one JSON-RPC message. Returns null for a notification, which gets no answer. */
async function answerMcp(message, readPublic) {
  const { id, method, params } = message;
  const fail = (code, text) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });
  const ok = (result) => ({ jsonrpc: '2.0', id, result });

  if (message.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid request');
  if (id === undefined) return null;
  if (method === 'ping') return ok({});
  if (method === 'initialize') {
    return ok({
      protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
    });
  }
  if (method === 'tools/list') return ok({ tools: TOOLS });
  if (method !== 'tools/call') return fail(-32601, `Method not found: ${method}`);

  if (!TOOLS.some((tool) => tool.name === params?.name)) return fail(-32602, `Unknown tool: ${params?.name}`);
  const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
  const say = (text, isError) => ok({ content: [{ type: 'text', text }], isError });
  try {
    const answer = await callTool(params.name, args, readPublic);
    return answer.refused ? say(answer.refused, true) : say(JSON.stringify(answer), false);
  } catch (err) {
    // The cause may name tables or keys, so it stays in the log.
    console.error('MCP tool failed', params.name, err);
    return say('This lookup is not available right now. Try again later, or contact ' + BUSINESS.email + '.', true);
  }
}

function agentPages(readPublic) {
  const router = express.Router();
  const origins = parseOrigins(process.env.CORS_ORIGINS);

  // `?path=` is the ERP API. Leave the whole router.
  router.use((req, _res, next) => next(String(req.query.path || '').trim() ? 'router' : undefined));

  const page = (type, body) => (_req, res) => res.set('Cache-Control', 'public, max-age=300').type(type).send(body);
  const html = homeHtml();
  const markdown = homeMarkdown();

  router.get('/', (req, res, next) => {
    res.vary('Accept');
    // One address, three formats: a shared cache must not hand one to everybody.
    res.set('Cache-Control', 'private, no-cache');
    res.set('Link', [
      '</llms.txt>; rel="describedby"; type="text/plain"',
      '</index.md>; rel="alternate"; type="text/markdown"',
      '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
    ].join(', '));
    const wanted = req.accepts(['text/html', 'text/markdown', 'application/json']);
    if (wanted === 'application/json') return next(); // the health answer, as before
    return wanted === 'text/markdown'
      ? res.type('text/markdown').send(markdown)
      : res.type('html').send(html);
  });
  router.get('/index.md', page('text/markdown', markdown));
  router.get('/llms.txt', page('text/plain', markdown));
  router.get('/robots.txt', page('text/plain', ROBOTS));
  router.get('/sitemap.xml', page('application/xml', SITEMAP));
  router.get('/.well-known/mcp/server-card.json', (_req, res) => {
    res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'public, max-age=300').json(SERVER_CARD);
  });

  router.post('/mcp', (req, res, next) => {
    if (!isAllowedOrigin(req.get('origin'), origins)) return res.status(403).json({ message: 'Origin not allowed' });
    return answerMcp(req.body, readPublic)
      .then((answer) => (answer ? res.json(answer) : res.status(202).end()))
      .catch(next);
  });
  router.all('/mcp', (_req, res) => res.status(405).set('Allow', 'POST').json({ message: 'Send MCP messages with POST' }));

  return router;
}

module.exports = { agentPages };
