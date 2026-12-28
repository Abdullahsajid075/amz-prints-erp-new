/**
 * Express app — used by local server.js and Vercel serverless (api/index.js).
 * Frontend gasClient: GET/POST {API_URL}?path=/orders&token=...
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { dispatch, readRoute } = require('./routes/dispatch');
const { agentPages } = require('./lib/agentPages');
const { backupIfDue } = require('./lib/onlineBackup');
const { remindIfDue } = require('./lib/taskDeadlines');
const { isAllowedOrigin, parseOrigins } = require('./lib/corsOrigins');

const app = express();
const origins = parseOrigins(process.env.CORS_ORIGINS);

app.use(cors({
  origin: (origin, cb) => cb(null, isAllowedOrigin(origin, origins) ? origin || true : false),
  credentials: true,
}));

app.use(express.json({ limit: '4mb', type: ['application/json', 'text/plain'] }));
app.use(express.text({ limit: '4mb', type: 'text/plain' }));

app.use((req, _res, next) => {
  if (typeof req.body === 'string' && req.body.trim()) {
    try { req.body = JSON.parse(req.body); } catch { /* keep string */ }
  }
  if (!req.body || typeof req.body !== 'object') req.body = {};
  next();
});

app.use((_req, _res, next) => { backupIfDue(); remindIfDue(); next(); });

function sendHealth(_req, res) {
  res.json({
    ok: true,
    backend: 'supabase',
    service: 'amz-erp-api',
    features: ['vendor-account-payments', 'vendor-payment-whatsapp', 'pos-queue-retired', 'product-media-links-8', 'checked-invoice-delete', 'invoice-delete-admin-password'],
  });
}

// Homepage, robots.txt, sitemap, llms.txt and the MCP server. Never handles `?path=` requests.
app.use(agentPages((path) => readRoute('', path)));

// Vercel may mount this app at /, /api, or /api/index
app.all('*', (req, res) => {
  const p = String(req.path || '/').replace(/\/+$/, '') || '/';
  const gasPath = String(req.query.path || '').trim();
  const isHealth = p === '/health' || p === '/api/health' || p.endsWith('/health');
  if (isHealth || (!gasPath && (p === '/' || p === '/api' || p === '/api/index'))) {
    return sendHealth(req, res);
  }
  // ERP calls always carry `?path=` and report errors as `_status` in a 200.
  // Any other address is simply not a page here, so say so with a real 404.
  if (!gasPath) return res.status(404).json({ message: `Not found: ${p}`, _status: 404 });
  // `dispatch` is async and Express never awaits or catches what a route
  // handler returns, so a rejection here — even one dispatch's own
  // try/catch didn't anticipate — would otherwise become an unhandled
  // promise rejection. On the long-running Hostinger process that crashes
  // the whole Node process (every tenant's request, not just this one)
  // instead of just failing this single request.
  return Promise.resolve(dispatch(req, res)).catch((err) => {
    console.error('Unhandled dispatch error', err);
    if (!res.headersSent) {
      res.status(200).json({ message: err && err.message ? err.message : String(err), _status: 500 });
    }
  });
});

module.exports = app;
